// Remove non-official intermediate prefecture labels inside the four municipalities
// from data/counties/modern.js (e.g. "北京城区"), so county cards show 北京市 › 东城区.
// Usage: node tools/patch_modern.js .
const fs = require('fs');
const vm = require('vm');
const root = process.argv[2];
const file = root + '/data/counties/modern.js';
const ctx = { window: {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(file, 'utf8'), ctx);
const A = ctx.window.AtlasData;
const d = A.counties['modern'];
const muni = new Set(['北京市', '天津市', '上海市', '重庆市']);
let changed = 0;
for (const c of d.counties) {
  if (muni.has(c.top) && c.p) { c.p = ''; changed++; }
}
d.prefs = d.prefs.filter(function (p) { return !muni.has(p.top); });
const meta = A.countyMeta['modern'];
meta.prefs = d.prefs.length;
const tops = A.modernTops;
const js = '(function(){\n' +
  'window.AtlasData=window.AtlasData||{};window.AtlasData.counties=window.AtlasData.counties||{};\n' +
  'window.AtlasData.counties["modern"]=' + JSON.stringify(d) + ';' +
  'window.AtlasData.countyMeta=window.AtlasData.countyMeta||{};window.AtlasData.countyMeta["modern"]=' + JSON.stringify(meta) + ';' +
  'window.AtlasData.modernTops=' + JSON.stringify(tops) + ';\n})();\n';
fs.writeFileSync(file, js);
console.log('cleared municipality prefecture labels:', changed, 'remaining prefectures:', d.prefs.length);
