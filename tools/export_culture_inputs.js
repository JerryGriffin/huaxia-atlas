/*
 * Export the polity polygons, region polygons and Natural Earth land that
 * build_culture.py needs.  This is a build-time helper; the website never
 * executes it.
 *
 * Usage: node tools/export_culture_inputs.js . [outputDir]
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(process.argv[2] || '.');
const outDir = path.resolve(process.argv[3] || path.join(root, '.build', 'culture-input'));
fs.mkdirSync(outDir, { recursive: true });

function loadWindow(file, setup) {
  const win = {};
  win.window = win;
  const ctx = { window: win, console: console };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(file, 'utf8'), ctx, { filename: file });
  if (setup) setup(win);
  return win;
}

function loadPeriods() {
  const win = loadWindow(path.join(root, 'data', 'config.js'));
  return win.AtlasConfig.periods.map(function (p) {
    return { id: p.id, name: p.name, map: p.map || p.id, from: p.from, to: p.to };
  });
}

function geom(g) {
  if (!g) return null;
  if (g.t === 'Polygon') return { t: 'Polygon', c: g.c };
  if (g.t === 'MultiPolygon') return { t: 'MultiPolygon', c: g.c };
  return null;
}

const periods = loadPeriods();
const phaseRows = [];
const skip = { note: 1, cap: 1, t: 1, key: 1 };

for (const period of periods) {
  const file = path.join(root, 'data', 'polities', period.map + '.js');
  if (!fs.existsSync(file)) throw new Error('缺少政区文件：' + file);
  const win = loadWindow(file);
  const data = win.AtlasData && win.AtlasData.polities && win.AtlasData.polities[period.id];
  if (!data || !data.phases) throw new Error('政区文件未提供 ' + period.id);
  for (const ph of data.phases) {
    const row = {
      period: period.id, from: period.from, key: ph.key, f: ph.f, u: ph.u,
      po: [], rg: []
    };
    for (const f of ph.po || []) {
      const g = geom(f.g);
      if (!g) continue;
      row.po.push({ n: f.n, r: f.r || 'neighbor', a: f.a || f.c || null, g: g });
    }
    for (const f of ph.rg || []) {
      const g = geom(f.g);
      if (!g) continue;
      row.rg.push({ n: f.n, k: f.k || '', a: f.a || f.c || null, g: g });
    }
    phaseRows.push(row);
  }
}

const geo = loadWindow(path.join(root, 'data', 'geo.js'));
const land = { type: 'FeatureCollection', features: [] };
(geo.AtlasGeo.land || []).forEach(function (ring, i) {
  land.features.push({
    type: 'Feature', properties: { id: i },
    geometry: { type: 'Polygon', coordinates: [ring] }
  });
});

fs.writeFileSync(path.join(outDir, 'land.geojson'), JSON.stringify(land));
fs.writeFileSync(path.join(outDir, 'phases.json'), JSON.stringify({ periods: periods, phases: phaseRows }));

// The PRC polity polygon in the atlas source stops short of Taiwan, Hong Kong
// and Macau.  The modern county layer carries their real outlines, so export
// those top-level groups as a supplement for the contemporary cultural
// sphere.  They are merged into the same single PRC sphere; they do not become
// extra member chips.
const modernFile = path.join(root, 'data', 'counties', 'modern.js');
if (fs.existsSync(modernFile)) {
  const mwin = loadWindow(modernFile);
  const md = mwin.AtlasData && mwin.AtlasData.counties && mwin.AtlasData.counties.modern;
  const extra = { type: 'FeatureCollection', features: [] };
  const topNames = { '台湾省': 1, '香港特别行政区': 1, '澳门特别行政区': 1 };
  if (md && Array.isArray(md.counties)) {
    for (const f of md.counties) {
      if (!topNames[f.top] || !Array.isArray(f.g)) continue;
      extra.features.push({
        type: 'Feature', properties: { n: f.n, top: f.top },
        geometry: { type: 'MultiPolygon', coordinates: f.g.map(function (ring) { return [ring]; }) }
      });
    }
  }
  fs.writeFileSync(path.join(outDir, 'modern-extra.geojson'), JSON.stringify(extra));
  console.log('exported ' + extra.features.length + ' modern Taiwan/HK/Macau polygons');
}
console.log('exported ' + phaseRows.length + ' phases, ' + land.features.length + ' land rings -> ' + outDir);
