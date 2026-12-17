/*
 * Export the inputs for the Hartwell GIS v5 prefecture-polygon supplement.
 *
 * Only the phases for which a Hartwell v5 time slice exists are exported:
 *   741  -> Tang s_tang_a5 (739–755) and Tang s_tang_b0b (758–763, nearest
 *           Tang slice; names/levels still come from the active CHGIS seats)
 *   1080 -> Northern Song s_beisong_b1 (1073–1104)
 *   1200 -> Southern Song / Jin s_nansong_a (1142–1206)
 *   1391 -> Ming s_ming_a0 (1389–1407)
 *
 * Hartwell itself has no 1290 prefecture-level national layer, so the Yuan
 * phase is not included.
 *
 * Usage: node tools/export_hartwell_inputs.js . [output.json]
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(process.argv[2] || '.');
const outFile = path.resolve(process.argv[3] || path.join(root, '.build', 'hartwell-input', 'input.json'));
fs.mkdirSync(path.dirname(outFile), { recursive: true });

const TARGETS = [
  { period: 'tang', phase: 's_tang_a5', hartwell: 741 },
  { period: 'tang', phase: 's_tang_b0b', hartwell: 741 },
  { period: 'beisong', phase: 's_beisong_b1', hartwell: 1080 },
  { period: 'nansong', phase: 's_nansong_a', hartwell: 1200 },
  { period: 'ming', phase: 's_ming_a0', hartwell: 1391 }
];

function loadWindow(file) {
  const win = {};
  win.window = win;
  const ctx = { window: win, console: console };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(file, 'utf8'), ctx, { filename: file });
  return win;
}

function geom(g) {
  if (!g) return null;
  if (g.t === 'Polygon') return { t: 'Polygon', c: g.c };
  if (g.t === 'MultiPolygon') return { t: 'MultiPolygon', c: g.c };
  return null;
}

const periods = (function () {
  const win = loadWindow(path.join(root, 'data', 'config.js'));
  const out = {};
  for (const p of win.AtlasConfig.periods) out[p.id] = { map: p.map || p.id };
  return out;
})();

const idx = loadWindow(path.join(root, 'data', 'counties', 'annual-index.js')).AtlasData.annualIndex;
const buckets = idx.buckets.map(function (b) { return { id: b.id, from: b.from, to: b.to }; });
const chunks = {};

function loadChunk(id) {
  if (chunks[id]) return;
  const file = path.join(root, 'data', 'counties', 'annual', id + '.js');
  const win = loadWindow(file);
  const A = win.AtlasData && win.AtlasData.annualChunks && win.AtlasData.annualChunks[id];
  if (!A) throw new Error('缺少年度分片：' + id);
  chunks[id] = { prefSeats: A.prefSeats || [], prefPolys: A.prefPolys || [] };
}

const phases = [];
for (const t of TARGETS) {
  const map = periods[t.period] && periods[t.period].map;
  if (!map) throw new Error('未知时期：' + t.period);
  const pdata = loadWindow(path.join(root, 'data', 'polities', map + '.js')).AtlasData.polities[t.period];
  const ph = pdata && pdata.phases && pdata.phases.find(function (p) { return p.key === t.phase; });
  if (!ph) throw new Error('未找到阶段：' + t.period + ' / ' + t.phase);
  const rg = [];
  for (const r of ph.rg || []) {
    const g = geom(r.g);
    if (g) rg.push({ n: r.n, k: r.k || '', a: r.a || r.c || null, g: g });
  }
  phases.push({ period: t.period, key: ph.key, f: ph.f, u: ph.u, hartwell: t.hartwell, rg: rg });
  for (const b of buckets) {
    if (b.to >= ph.f && b.from <= ph.u) loadChunk(b.id);
  }
}

fs.writeFileSync(outFile, JSON.stringify({ buckets: buckets, phases: phases, chunks: chunks }));
console.log('exported ' + phases.length + ' target phases, ' + Object.keys(chunks).length + ' annual buckets -> ' + outFile);
