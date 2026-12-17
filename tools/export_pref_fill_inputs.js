/*
 * Export the inputs needed by build_pref_fills.py:
 *   - every high-level region polygon (phase.rg) with its phase years,
 *   - every CHGIS prefecture seat / prefecture polygon, with BEG_YR/END_YR,
 *   - the annual bucket ranges.
 *
 * These are the same objects the browser sees, after the JS data files have
 * been loaded.  The build-time helper writes one JSON file so the Python
 * geometry step does not have to parse the site's JS wrappers.
 *
 * Usage: node tools/export_pref_fill_inputs.js . [output.json]
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(process.argv[2] || '.');
const outFile = path.resolve(process.argv[3] || path.join(root, '.build', 'pref-fill', 'input.json'));
fs.mkdirSync(path.dirname(outFile), { recursive: true });

function loadWindow(file) {
  const win = {};
  win.window = win;
  const ctx = { window: win, console: console };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(file, 'utf8'), ctx, { filename: file });
  return win;
}

function loadPeriods() {
  const win = loadWindow(path.join(root, 'data', 'config.js'));
  return win.AtlasConfig.periods.map(function (p) {
    return { id: p.id, from: p.from, to: p.to, map: p.map || p.id };
  });
}

function geom(g) {
  if (!g) return null;
  if (g.t === 'Polygon') return { t: 'Polygon', c: g.c };
  if (g.t === 'MultiPolygon') return { t: 'MultiPolygon', c: g.c };
  return null;
}

const periods = loadPeriods();
const phases = [];
for (const period of periods) {
  const file = path.join(root, 'data', 'polities', period.map + '.js');
  if (!fs.existsSync(file)) continue;
  const win = loadWindow(file);
  const data = win.AtlasData && win.AtlasData.polities && win.AtlasData.polities[period.id];
  if (!data || !data.phases) continue;
  for (const ph of data.phases) {
    const rg = [];
    for (const r of ph.rg || []) {
      const g = geom(r.g);
      if (!g) continue;
      rg.push({ n: r.n, k: r.k || '', a: r.a || r.c || null, g: g });
    }
    if (rg.length) phases.push({ period: period.id, key: ph.key, f: ph.f, u: ph.u, rg: rg });
  }
}

const idxWin = loadWindow(path.join(root, 'data', 'counties', 'annual-index.js'));
const idx = idxWin.AtlasData.annualIndex;
const buckets = (idx.buckets || []).map(function (b) {
  return { id: b.id, from: b.from, to: b.to };
});
const chunks = {};
const annualDir = path.join(root, 'data', 'counties', 'annual');
for (const b of buckets) {
  const file = path.join(annualDir, b.id + '.js');
  if (!fs.existsSync(file)) continue;
  const win = loadWindow(file);
  const A = win.AtlasData && win.AtlasData.annualChunks && win.AtlasData.annualChunks[b.id];
  if (!A) continue;
  chunks[b.id] = {
    prefSeats: A.prefSeats || [],
    prefPolys: A.prefPolys || []
  };
}

fs.writeFileSync(outFile, JSON.stringify({
  buckets: buckets,
  phases: phases,
  chunks: chunks
}));
console.log('exported ' + phases.length + ' phases, ' + buckets.length + ' buckets -> ' + outFile);
