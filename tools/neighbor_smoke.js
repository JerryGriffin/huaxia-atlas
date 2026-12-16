/*
 * Browser smoke test for the period-scoped neighbour layer.
 * Run through tools/cdp_run.js, e.g.:
 *   node tools/cdp_run.js . tools/neighbor_smoke.js .build/neighbor-smoke.png 9000 1440,900
 *
 * Rules under test:
 *   - Tang (742) shows only 西域 / 大漠 / 东北 neighbours;
 *   - Ming (1420) shows only 东南亚 neighbours;
 *   - India, the North-Asian forest peoples, West-Asia powers, Europe and
 *     Taiwan/Ryukyu islands are hidden (but their data remains in phase.po);
 *   - the layer panel sub-label follows the current period;
 *   - selecting a later period changes the visible set.
 */
(async function () {
  const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  await sleep(1200);
  const A = window.__atlas;
  if (!A) throw new Error('window.__atlas is not available');
  const NS = window.AtlasNeighborScope;
  if (!NS) throw new Error('data/neighbor-scope.js was not loaded');
  const checks = [];
  function check(ok, label) { checks.push((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) throw new Error('FAIL: ' + label); }
  function has(arr, name) { return arr.indexOf(name) !== -1; }

  // Configuration sanity: every active period has a scope and each group has
  // a display label.  Existence of every configured name in the source data is
  // checked offline by tools/validate_neighbor_scope.js.
  check(Object.keys(NS.periods).length === (window.AtlasConfig.periods || []).length, 'every period has a neighbour scope');
  check(Object.keys(NS.groups).every(function (gid) { return !!NS.regionLabels[gid]; }), 'every group has a display label');
  ['北亚林中诸部', '北亚诸部', '通古斯诸部', '阿伊努', '印度诸邦', '波罗王朝', '狮子国', '大食诸部', '花剌子模', '流求', '夷洲', '莫斯科大公国'].forEach(function (n) {
    check(!NS.regionOf[n], 'hidden name is outside all groups: ' + n);
  });

  async function go(y) { await A.setYear(y); await sleep(250); return A; }
  let visible = [];

  await go(742);
  visible = A.scopedNeighborNames();
  ['日本（奈良）', '突厥', '西突厥故地', '渤海', '新罗'].forEach(function (n) { check(has(visible, n), 'Tang shows ' + n); });
  ['印度诸邦', '波罗王朝', '狮子国', '北亚林中诸部', '通古斯诸部', '阿伊努', '花剌子模', '大食诸部', '流求'].forEach(function (n) {
    check(!has(visible, n), 'Tang hides ' + n);
  });
  check(has(A.state.phase.po.map(function (f) { return f.n; }), '印度诸邦'), 'Tang data still keeps the hidden neighbours');
  check(document.getElementById('neighborLayerSub').textContent === '只显示：西域、大漠、东北', 'Tang layer label lists 西域、大漠、东北');
  check(A.state.layers.neighbors === true, 'neighbour layer is on by default');

  await go(1420);
  visible = A.scopedNeighborNames();
  ['马来诸苏丹国', '柬埔寨', '缅甸诸邦', '暹罗（阿瑜陀耶）', '勃固', '老挝（澜沧）', '满剌加'].forEach(function (n) {
    check(has(visible, n), 'Ming shows ' + n);
  });
  ['德里苏丹国', '锡兰', '北亚林中诸部', '阿伊努', '花剌子模', '朝鲜', '日本（室町幕府）', '乌思藏', '莫斯科大公国', '小琉球'].forEach(function (n) {
    check(!has(visible, n), 'Ming hides ' + n);
  });
  check(document.getElementById('neighborLayerSub').textContent === '只显示：东南亚', 'Ming layer label lists 东南亚 only');

  await go(1755);
  visible = A.scopedNeighborNames();
  ['日本（江户幕府）', '朝鲜', '沙皇俄国', '哈萨克汗国'].forEach(function (n) {
    check(has(visible, n), 'Qing shows ' + n);
  });
  ['印度', '英属印度', '莫卧儿帝国', '波斯', '阿曼', '阿伊努', '楚科奇', '西藏'].forEach(function (n) {
    check(!has(visible, n), 'Qing hides ' + n);
  });

  await go(1078);
  visible = A.scopedNeighborNames();
  ['日本（平安）', '高丽', '高昌回鹘', '大越（安南）', '占城', '三佛齐'].forEach(function (n) { check(has(visible, n), 'Northern Song shows ' + n); });
  ['印度诸邦', '波罗王朝', '北亚林中诸部', '塞尔柱帝国', '阿伊努'].forEach(function (n) { check(!has(visible, n), 'Northern Song hides ' + n); });

  // The neighbour layer toggle must still be honoured.
  A.setYear(742); await sleep(250);
  const input = document.querySelector('#layerPanel input[data-layer="neighbors"]');
  input.checked = false;
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await sleep(150);
  check(A.state.layers.neighbors === false, 'turning the neighbour layer off updates state');
  input.checked = true;
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await sleep(150);

  return { ok: true, checks: checks };
})()
