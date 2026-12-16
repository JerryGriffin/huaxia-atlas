/*
 * Offline validator for data/neighbor-scope.js.
 *
 *   node tools/validate_neighbor_scope.js .
 *
 * Loads every data/polities/*.js and checks that:
 *   - the six groups contain no duplicate names (the scope file throws too);
 *   - every configured neighbour name really exists in a policy/phase;
 *   - every period in the scope table uses only known group ids (or 'all');
 *   - the known irrelevant examples remain outside all groups.
 * Exits non-zero on failure.  The browser-side behaviour is covered by
 * tools/neighbor_smoke.js.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const ctx = { window: { AtlasData: { polities: {} } } };
vm.createContext(ctx);
for (const f of fs.readdirSync(path.join(root, 'data', 'polities'))) {
  if (!f.endsWith('.js')) continue;
  vm.runInContext(fs.readFileSync(path.join(root, 'data', 'polities', f), 'utf8'), ctx, { filename: f });
}
vm.runInContext(fs.readFileSync(path.join(root, 'data', 'neighbor-scope.js'), 'utf8'), ctx, { filename: 'neighbor-scope.js' });
const polities = ctx.window.AtlasData.polities;
const NS = ctx.window.AtlasNeighborScope;
const names = new Set();
const activeNames = new Set();
for (const id of Object.keys(polities)) {
  for (const ph of polities[id].phases) {
    for (const f of ph.po) {
      if ((f.r || 'neighbor') !== 'neighbor') continue;
      names.add(f.n);
      if (id !== 'roc' && id !== 'prc') activeNames.add(f.n);
    }
  }
}
const duplicates = [];
const seen = new Map();
for (const gid of Object.keys(NS.groups)) {
  for (const n of NS.groups[gid]) {
    if (seen.has(n)) duplicates.push(n + ': ' + seen.get(n) + '/' + gid);
    else seen.set(n, gid);
  }
}
const unknown = [];
for (const gid of Object.keys(NS.groups)) {
  for (const n of NS.groups[gid]) if (!names.has(n)) unknown.push(gid + ':' + n);
}
const badScopes = [];
const allowed = Object.keys(NS.groups);
for (const [id, scope] of Object.entries(NS.periods)) {
  if (scope === 'all') continue;
  if (!Array.isArray(scope)) { badScopes.push(id + ': not an array'); continue; }
  for (const r of scope) if (allowed.indexOf(r) === -1) badScopes.push(id + ':' + r);
}
const mustHide = ['北亚林中诸部', '北亚诸部', '通古斯诸部', '阿伊努', '印度诸邦', '波罗王朝', '狮子国',
  '大食诸部', '花剌子模', '流求', '夷洲', '莫斯科大公国'];
const leaked = mustHide.filter(n => !!NS.regionOf[n]);
const configured = Object.keys(NS.groups).reduce((a, k) => a + NS.groups[k].length, 0);
let ok = true;
function report(okFlag, label) { console.log((okFlag ? 'PASS ' : 'FAIL ') + label); if (!okFlag) ok = false; }
report(duplicates.length === 0, 'no duplicate neighbour name across groups' + (duplicates.length ? ': ' + duplicates.join(' | ') : ''));
report(unknown.length === 0, 'all configured neighbour names exist in data/polities (' + configured + ' entries)' + (unknown.length ? ': ' + unknown.join(' | ') : ''));
report(badScopes.length === 0, 'all period scopes use known group ids' + (badScopes.length ? ': ' + badScopes.join(' | ') : ''));
report(leaked.length === 0, 'irrelevant examples stay outside all groups' + (leaked.length ? ': ' + leaked.join(' | ') : ''));
console.log('neighbour names in active periods:', activeNames.size, '(all periods:', names.size + ')');
if (!ok) process.exit(1);
