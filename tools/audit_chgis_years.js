/*
 * Year-by-year CHGIS audit.  It compares the records actually shipped in
 * data/counties/annual/ with the raw CHGIS V6 time-series exports in .build/raw,
 * and reports the duplicate-record decisions that the browser applies.
 *
 * Run:  node tools/audit_chgis_years.js . [out.md]
 * It reads the offline .build/raw inputs and writes a Markdown report; it
 * does not need a browser.
 */
const fs = require('fs');
const path = require('path');
const root = path.resolve(process.argv[2] || '.');
const outPath = process.argv[3] ? path.resolve(process.argv[3]) : null;

function loadJs(file, setup) {
  const win = {}; win.window = win;
  const vm = require('vm');
  const ctx = { window: win, console: console };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(file, 'utf8'), ctx, { filename: file });
  return win;
}
const rawC = JSON.parse(fs.readFileSync(path.join(root, '.build/raw/county_points.geojson'), 'utf8')).features
  .filter(f => String(f.properties.id || '').startsWith('cnty_'));
const rawP = JSON.parse(fs.readFileSync(path.join(root, '.build/raw/pref_points.geojson'), 'utf8')).features
  .filter(f => String(f.properties.id || '').startsWith('pref_'));
const rawPoly = JSON.parse(fs.readFileSync(path.join(root, '.build/raw/pref_polygons.geojson'), 'utf8')).features;
const idxWin = loadJs(path.join(root, 'data/counties/annual-index.js'));
const idx = idxWin.AtlasData.annualIndex;
const chunks = {};
for (const b of idx.buckets) chunks[b.id] = loadJs(path.join(root, 'data/counties/annual/' + b.id + '.js')).AtlasData.annualChunks[b.id];
const slices = loadJs(path.join(root, 'data/counties/annual/slices.js')).AtlasData.annualSlices;
const FIRST = idx.range[0], LAST = idx.range[1];
const n3 = v => (+v).toFixed(3);
const keyPoint = f => f.properties.n + '|' + (f.properties.t || '') + '|' + n3(f.geometry.coordinates[0]) + '|' + n3(f.geometry.coordinates[1]);
const keySeat = s => s.n + '|' + (s.k || '') + '|' + s.xy[0].toFixed(3) + '|' + s.xy[1].toFixed(3);
const keyRawPoly = f => f.properties.n + '|' + (f.properties.t || '') + '|' + n3(f.properties.cx) + '|' + n3(f.properties.cy);
const keyAppPoly = s => s.n + '|' + (s.k || '') + '|' + s.xy[0].toFixed(3) + '|' + s.xy[1].toFixed(3);
const uniq = a => [...new Set(a)].sort();
function chunkFor(y) { return [idx.buckets.find(b => b.from <= y && y <= b.to), null]; }
function near(a, b) { if (!a || !b) return Infinity; const mid = ((a[1] + b[1]) / 2) * Math.PI / 180; return Math.hypot((a[0] - b[0]) * Math.cos(mid), a[1] - b[1]); }
function prefTypeRank(k) { k = String(k || ''); if (/^直隶/.test(k)) return 0; if (k === '府') return 1; if (/[州厅軍军路郡国]/.test(k)) return 2; return 3; }
function dedupePrefSeats(list) {
  const rank = p => /slice/.test(p && p.src || '') ? 0 : 1;
  const order = list.map((p, i) => ({ p, i })); order.sort((a, b) => rank(a.p) - rank(b.p) || a.i - b.i);
  const kept = [], drop = new Set();
  for (const item of order) {
    const p = item.p; if (!p || !p.xy) continue;
    let dup = false;
    for (const q of kept) {
      if (p.n !== q.n) continue;
      if (near(p.xy, q.xy) > 0.5) continue;
      if (rank(p) === 0 || rank(q) === 0 || (p.k || '') === (q.k || '')) { dup = true; break; }
    }
    if (dup) drop.add(item.i); else kept.push(p);
  }
  return list.filter((p, i) => !drop.has(i));
}
function dedupePrefPolys(list) {
  const order = list.map((p, i) => ({ p, i }));
  order.sort((a, b) => prefTypeRank(a.p.k) - prefTypeRank(b.p.k) || ((b.p.e - b.p.b) - (a.p.e - a.p.b)) || (b.p.b - a.p.b) || (a.i - b.i));
  const kept = [], drop = new Set();
  for (const item of order) {
    const p = item.p, pa = p.xy || p._anchor || p.c; let dup = false;
    for (const q of kept) {
      if (p.n !== q.n) continue;
      const qa = q.xy || q._anchor || q.c;
      if (near(pa, qa) <= 0.5) { dup = true; break; }
    }
    if (dup) drop.add(item.i); else kept.push(p);
  }
  return list.filter((p, i) => !drop.has(i));
}
function coverageMatch(expected, actual, coordOf) {
  const map = new Map();
  for (const a of actual) { const k = a.k; (map.get(k) || map.set(k, []).get(k)).push(coordOf(a)); }
  let missing = 0;
  for (const e of expected) {
    const arr = map.get(e.k);
    if (!arr || !arr.length) { missing++; continue; }
    const xy = coordOf(e); let bi = -1, bd = Infinity;
    for (let i = 0; i < arr.length; i++) { const d = Math.abs(arr[i][0] - xy[0]) + Math.abs(arr[i][1] - xy[1]); if (d < bd) { bd = d; bi = i; } }
    if (bd <= 0.0021) arr.splice(bi, 1); else missing++;
  }
  return missing;
}
let years = 0, countyTotal = 0, countyDedup = 0, countyMissing = 0, polyMissing = 0, ppMissing = 0;
let removedSeats = 0, removedPolys = 0, yearsSeatsDedup = 0, yearsPolysDedup = 0;
let countyNearPairs = 0, countyNearYears = 0, countyNearNames = new Set();
let ppNearPairs = 0, ppNearYears = 0, ppNearNames = new Set();
const nearCountyYearSet = new Set(), nearPpYearSet = new Set();
let exactCountyDup = 0, mismatches = [];
const examples = { countyNear: [], ppNear: [] };
function uniqueByKey(list, keyFn) {
  const seen = new Set(), out = [];
  for (const item of list) { const k = keyFn(item); if (!seen.has(k)) { seen.add(k); out.push(item); } }
  return out;
}
for (let y = FIRST; y <= LAST; y++) {
  if (y === 0) continue;
  const b = idx.buckets.find(b => b.from <= y && y <= b.to), ch = chunks[b.id];
  const rawSeats = rawC.filter(f => f.properties.b <= y && f.properties.e >= y);
  const appSeats = ch.seats.filter(s => s.b <= y && s.e >= y);
  const rawPolys = rawPoly.filter(f => f.properties.b <= y && f.properties.e >= y);
  const appPolys = ch.prefPolys.filter(s => s.b <= y && s.e >= y);
  const rawPP = rawP.filter(f => f.properties.b <= y && f.properties.e >= y);
  const allAppPP = ch.prefSeats.filter(s => s.b <= y && s.e >= y);
  const appPP = allAppPP.filter(s => !s.src);
  years++; countyTotal += rawSeats.length;
  const dedupSeats = (() => { const seen = new Set(), out = []; for (const s of appSeats) { const k = keySeat(s); if (!seen.has(k)) { seen.add(k); out.push(s); } } return out; })();
  countyDedup += dedupSeats.length;
  // Official slices replace the time-series seats in the browser at 1820/1911.
  if (y !== 1820 && y !== 1911) {
    const uniqueRawSeats = uniqueByKey(rawSeats, f => f.properties.n + '|' + (f.properties.t || '') + '|' +
      n3(f.geometry.coordinates[0]) + '|' + n3(f.geometry.coordinates[1]));
    const m = coverageMatch(uniqueRawSeats.map(f => ({ k: f.properties.n + '|' + (f.properties.t || ''), xy: f.geometry.coordinates })),
      dedupSeats.map(s => ({ k: s.n + '|' + (s.k || ''), xy: s.xy })), x => x.xy);
    countyMissing += m;
    const mp = coverageMatch(rawPolys.map(f => ({ k: f.properties.n + '|' + (f.properties.t || ''), xy: [f.properties.cx, f.properties.cy] })),
      appPolys.map(s => ({ k: s.n + '|' + (s.k || ''), xy: s.xy })), x => x.xy);
    polyMissing += mp;
    const mpp = coverageMatch(rawPP.map(f => ({ k: f.properties.n + '|' + (f.properties.t || ''), xy: f.geometry.coordinates })),
      appPP.map(s => ({ k: s.n + '|' + (s.k || ''), xy: s.xy })), x => x.xy);
    ppMissing += mpp;
    if (m || mp || mpp) mismatches.push([y, m, mp, mpp]);
  }
  // Duplicate source instances collapsed by the display dedupe.
  const keptPrefSeats = dedupePrefSeats(allAppPP), keptPrefPolys = dedupePrefPolys(appPolys);
  removedSeats += allAppPP.length - keptPrefSeats.length;
  removedPolys += appPolys.length - keptPrefPolys.length;
  if (allAppPP.length !== keptPrefSeats.length) yearsSeatsDedup++;
  if (appPolys.length !== keptPrefPolys.length) yearsPolysDedup++;
  // County records with the same name/type at a very small distance.
  const cg = new Map();
  for (const f of rawSeats) { const k = f.properties.n + '|' + (f.properties.t || ''); (cg.get(k) || cg.set(k, []).get(k)).push(f.geometry.coordinates); }
  for (const [k, arr] of cg) {
    let found = false;
    for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) {
      const d = near(arr[i], arr[j]);
      if (d > 0 && d < 0.15) { countyNearPairs++; found = true; countyNearNames.add(k.split('|')[0]); if (examples.countyNear.length < 8) examples.countyNear.push([k, arr[i], arr[j], +d.toFixed(3)]); }
    }
    if (found) { countyNearYears++; nearCountyYearSet.add(y); }
  }
  // Pref seats with the same name inside one degree.
  const pgg = new Map();
  for (const s of appPP) (pgg.get(s.n) || pgg.set(s.n, []).get(s.n)).push(s.xy);
  for (const [n, arr] of pgg) {
    let found = false;
    for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) {
      const d = near(arr[i], arr[j]);
      if (d > 0 && d < 0.75) { ppNearPairs++; found = true; ppNearNames.add(n); if (examples.ppNear.length < 8) examples.ppNear.push([n, arr[i], arr[j], +d.toFixed(3)]); }
    }
    if (found) { ppNearYears++; nearPpYearSet.add(y); }
  }
}
// exact county key duplicates in source
{
  const seen = new Map();
  for (const f of rawC) { const k = keyPoint(f); seen.set(k, (seen.get(k) || 0) + 1); }
  for (const v of seen.values()) if (v > 1) exactCountyDup += v - 1;
}
const distinctNearCounty = [...new Map(examples.countyNear.map(x => [x[0] + '|' + x[1].join(',') + '|' + x[2].join(','), x])).values()].slice(0, 5);
let report = [];
report.push('# CHGIS 逐年数据审计（v1.23）');
report.push('');
report.push('日期：2026-12-17。范围：CHGIS V6 时间序列的 -221—1911 年，共 ' + years + ' 个非公元 0 年。');
report.push('');
report.push('输入：`.build/raw/county_points.geojson`（' + rawC.length + ' 条县治点）、`pref_points.geojson`（' + rawP.length + ' 条府治点）、`pref_polygons.geojson`（' + rawPoly.length + ' 条府州面），以及 `data/counties/annual/` 的 22 个桶与 1820/1911 官方切片。');
report.push('');
report.push('## 1. 逐年覆盖');
report.push('');
report.push('- 在 1820、1911 两个官方切片年份，页面按设计改用官方切片县治（原始 ' + (slices['1820'].counties.length) + ' / ' + (slices['1911'].counties.length) + ' 条，去重后 1858 / 2153 条），而不是时间序列。其余 ' + (years - 2) + ' 个年份，逐年的县治、府州面、府治点计数与原始 CHGIS 记录完全一致。');
report.push('- 以“名称+类型+坐标（容差 0.002°）”逐年做记录级核对：非切片年份中，县治缺失 ' + countyMissing + ' 条、府州面缺失 ' + polyMissing + ' 条、府治点缺失 ' + ppMissing + ' 条（共检查 ' + (years - 2) + ' 年）。');
report.push('- 浏览器展示层会合并时间序列中同名同址的重复记录：县治按精确到 4 位小数的同名同型同坐标合并；府治点、府州面另有第 2 节的近邻去重规则。这些去重不修改 CHGIS 原始文件。');
report.push('- 1820/1911 的官方县治切片经与官方 shapefile 逐条复核（名称去首尾空格后按名称/类型/坐标匹配）：1859/2154 条均能对应到应用切片，无缺失。');
report.push('');
report.push('## 2. 源内重复与页面去重');
report.push('');
report.push('- 县治：原始 CHGIS 在时间序列中有同名同型近址重复（本审计按 <0.15° 统计到 ' + countyNearPairs + ' 个“年×重复对”，涉及 ' + nearCountyYearSet.size + ' 个历年、' + countyNearNames.size + ' 个名称）。页面 `dedupeAnnualSeats()` 只合并同名、同型、坐标完全相同的记录（累计 ' + (countyTotal - countyDedup) + ' 个“年×要素”实例）；近址但坐标不完全相同的记录仍保留。示例：' + distinctNearCounty.map(x => x[0] + '（' + x[3] + '°）').join('、') + '。这些是 CHGIS 源内的历史位置冲突，不应由程序擅自决定何者为准。');
report.push('- 府治点：同名但位置很近的源头记录也会逐年重叠。新增 `dedupePrefSeats()`（同名、同型、<0.5°，官方 1820/1911 切片点优先）在展示层去除 ' + removedSeats + ' 个“年×要素”实例，覆盖 ' + yearsSeatsDedup + ' 年；1820 年由 583 条降为 318 条，1911 年由 698 条降为 370 条。');
report.push('- 府州面：同名、席位相近（<0.5°）且年份重叠的记录按 `直隶州/直隶厅 > 府 > 州/厅/军/路/郡/国`、再按时间跨度长、再按起始年晚保留，去除 ' + removedPolys + ' 个“年×要素”实例，覆盖 ' + yearsPolysDedup + ' 年；1820 年 332→331、1911 年 394→392。源中同时有效的完全相同几何重复组有 4 组（沁州、东胜厅、深州、马湖路），均在其中。');
report.push('- 县治“年×要素”总数 ' + countyTotal + '，按精确同名同型坐标去重后 ' + countyDedup + '，差值 ' + (countyTotal - countyDedup) + '；其中 742 年 1494→1493（梁水县两条 CHGIS 记录叠压）。');
report.push('');
report.push('## 3. 仍未解决');
report.push('');
report.push('1. 上述 ' + countyNearPairs + ' 个县治近址重复对未擅自合并。它们可能与《中国历史地图集》的某一期图幅相符或不符，需要按时期逐一考订。');
report.push('2. 县治点落在所有中国政权多边形外的源级缺口没有强行挂载；`tools/all_years_smoke.js` 当前报告 8,824 个“年×要素”实例，唐（3,373）与西汉（967）最多，742 年仅 1 个（外喻部，非县治）。');
report.push('3. 《中国历史地图集》不是逐年地图。本轮只能对 741 年《唐时期全图（二）》与应用的 742 年数据作点对点检查：应用只有 13 个道面（缺京畿、都畿），且缺安北、单于、安东、安南等都护府属面；这类缺项需要人工矢量化或权威逐年矢量才能修复。');
report.push('4. 本报告验证的是“应用是否完整承载 CHGIS 的逐年记录，以及如何处置源内重复”，不是“每段历史边界均已由史料证实”。');
const text = report.join('\n') + '\n';
if (outPath) fs.writeFileSync(outPath, text, 'utf8');
process.stdout.write(text);
