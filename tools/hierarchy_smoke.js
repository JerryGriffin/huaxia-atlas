/*
 * Browser smoke test for the default administrative depth of the drill-down.
 * Run through tools/cdp_run.js, e.g.:
 *   node tools/cdp_run.js . tools/hierarchy_smoke.js .build/hierarchy-smoke.png 9000 1440,900
 *
 * Rules:
 *   - a unified dynasty (one main polity, no rival/vassal) opens at its
 *     high-level units (郡/州/道/路/省) instead of the regime polygon;
 *   - coexisting regimes (main + rival/vassal) open at the polity level;
 *   - clicking a province reveals its prefectures, clicking a prefecture
 *     reveals counties; "天下" returns to the top;
 *   - expanding a unit exposes exactly one administrative tier: a 道/路/省
 *     shows only its 府州, and a 府州 shows only its 县; parentless county
 *     seats stay in the data tree but are never promoted into the 道 view;
 *   - a year/period change returns to the default depth for that year.
 */
(async function () {
  const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  await sleep(1200);
  const A = window.__atlas;
  if (!A) throw new Error('window.__atlas is not available');
  if (typeof A.frontier !== 'function') throw new Error('drill-down frontier API is not available');
  const checks = [];
  function check(ok, label) { checks.push((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) throw new Error('FAIL: ' + label); }
  function names() { return A.state.drillPath.map(function (n) { return n.n; }); }
  function frontier() { return A.frontier(); }
  function rolesInFrontier() {
    return frontier().filter(function (n) { return n.kind === 'polity'; }).map(function (n) { return n.role; });
  }
  async function go(y) { await A.setYear(y); await sleep(250); return A; }

  // Focus years for the 20 active periods.  The unified periods must open at
  // high-level units; the multi-regime periods must open at the polity level.
  const UNIFIED = { qin: -221, donghan: 140, xijin: 280, yuan: 1300, ming: 1420, qing: 1755 };
  const MULTI = { xizhou: -1000, chunqiu: -632, zhanguo: -260, chuhan: -205, xihan: -141, xin: 23,
    sanguo: 234, dongjin: 383, nanbei: 500, sui: 589, tang: 742, wudai: 940, beisong: 1078, nansong: 1140 };
  for (const id of Object.keys(UNIFIED)) {
    await go(UNIFIED[id]);
    const f = frontier();
    check(A.state.drillPath.length === 1 && A.state.drillPath[0].role === 'main', id + ' opens on its single sovereign');
    check(f.some(function (n) { return n.kind === 'region'; }), id + ' shows high-level regions at the default depth');
    check(!f.some(function (n) { return n.kind === 'polity' && n.role === 'main'; }), id + ' hides the regime polygon while its regions are open');
  }
  for (const id of Object.keys(MULTI)) {
    await go(MULTI[id]);
    const f = frontier();
    check(A.state.drillPath.length === 0, id + ' opens at the top (no default expansion)');
    check(f.length > 0 && f.every(function (n) { return n.kind === 'polity'; }), id + ' shows polities only at the default depth');
    const sovereign = f.filter(function (n) { return n.role === 'main' || n.role === 'rival' || n.role === 'vassal'; });
    check(sovereign.length > 1, id + ' has more than one coexisting polity');
  }

  // Click-through: Ming → province → prefecture → county.
  await go(1420);
  let f = frontier();
  const region = f.filter(function (n) { return n.kind === 'region' && n.n === '山东'; })[0];
  check(!!region, 'Ming default frontier contains 山东');
  let pos = A.screenOfLonLat(region.anchor[0], region.anchor[1]);
  let hit = A.hitTest(pos[0], pos[1]);
  check(hit && hit.node === region, '山东 is clickable at its anchor');
  A.handleClickAt(pos[0], pos[1]);
  await sleep(350);
  check(A.state.drillPath.length === 2 && names()[1] === '山东', 'clicking 山东 opens its prefectures');
  check(document.getElementById('drillCrumbs').textContent.indexOf('山东') !== -1, 'breadcrumb shows 山东');
  f = frontier();
  const pref = f.filter(function (n) { return n.kind === 'pref' && n.children && n.children.length && n.anchor; })[0];
  check(!!pref, '山东 has at least one prefecture with detailed children');
  pos = A.screenOfLonLat(pref.anchor[0], pref.anchor[1]);
  hit = A.hitTest(pos[0], pos[1]);
  check(hit && hit.node === pref, 'a prefecture is clickable');
  A.handleClickAt(pos[0], pos[1]);
  await sleep(350);
  check(A.state.drillPath.length === 3 && names()[2] === pref.n, 'clicking ' + pref.n + ' opens counties');
  f = frontier();
  check(f.some(function (n) { return n.kind === 'county' || n.kind === 'parcel' || n.kind === 'early'; }), 'county-level units are shown after a prefecture click');

  // "天下" returns to the top and shows the regime polygon again.
  const home = document.querySelector('#drillCrumbs .drill-crumb[data-depth="-1"]');
  check(!!home, 'breadcrumb has a 天下 reset');
  home.click();
  await sleep(350);
  check(A.state.drillPath.length === 0, '天下 returns to the top level');
  check(frontier().some(function (n) { return n.kind === 'polity' && n.role === 'main'; }), 'the Ming regime polygon is shown at the top level');

  // A year change must recompute the default depth.
  await go(1755);
  check(A.state.drillPath.length === 1 && names()[0] === '清', 'changing to 1755 opens at Qing provinces');
  await go(742);
  check(A.state.drillPath.length === 0, 'changing to 742 (Tang + 吐蕃/南诏) opens at regimes');

  // v1.22 strict tiers: expanding a 道 exposes only its prefecture tier.
  // Source county seats without a prefecture parent remain in the data tree
  // but must never be promoted into the 道 view.
  const tangRoot = frontier().filter(function (n) { return n.kind === 'polity' && n.n === '唐'; })[0];
  check(!!tangRoot, '742 top frontier has the Tang polity');
  A.expandNode(tangRoot); await sleep(350);
  const henan = frontier().filter(function (n) { return n.kind === 'region' && n.n === '河南道'; })[0];
  check(!!henan, 'Tang opens its high-level 道 units');
  A.expandNode(henan); await sleep(350);
  const henanBranch = frontier().filter(function (n) { return n.parent === henan; });
  check(henanBranch.length > 0 && henanBranch.every(function (n) { return n.kind === 'pref'; }),
    '河南道 exposes only its prefecture tier (no promoted county seats)');
  const henanCountyCount = function (node) {
    let n = 0;
    (function walk(cur) {
      cur.children.forEach(function (c) {
        if (c.kind === 'county') n++;
        if (c.children && c.children.length) walk(c);
      });
    })(node);
    return n;
  };
  check(henanCountyCount(henan) > 0 && henan.children.some(function (n) { return n.kind === 'pref' && n._synthetic; }),
    '河南道 keeps every parentless county seat in the data tree under a 府州未详 group');
  check(henan.children.every(function (n) { return n.kind === 'pref'; }),
    'parentless county seats are exposed through the 府州未详 wrapper, not as promoted 道-level children');
  const prefWithKids = henan.children.filter(function (n) {
    return n.kind === 'pref' && n.children.some(function (c) { return c.kind === 'county'; });
  })[0];
  check(!!prefWithKids, '河南道 has a prefecture with county children');
  A.expandNode(prefWithKids); await sleep(350);
  const prefBranch = frontier().filter(function (n) { return n.parent === prefWithKids; });
  check(prefBranch.length > 0 && prefBranch.every(function (n) {
    return n.kind === 'county' || n.kind === 'parcel' || n.kind === 'fallback';
  }), 'a prefecture exposes only its county tier');

  return { ok: true, checks: checks };
})()
