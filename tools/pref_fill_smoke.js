/*
 * Browser smoke test for the v1.23 schematic prefecture fill.
 * Run through tools/cdp_run.js, e.g.:
 *   node tools/cdp_run.js . tools/pref_fill_smoke.js .build/pref-fill-smoke.png 9000 1440,900
 *
 * The fill is a display completion for the big CHGIS gaps, not a sourced
 * historical boundary.  These checks pin the observable contract:
 *   - 760 山南西道 / 742 河南道 expose a full prefecture tier, not parent gaps;
 *   - synthetic cells are marked synthetic:1 and are clickable;
 *   - residual patches are merged into the real CHGIS feature (_gapPatched)
 *     and never become a second prefecture;
 *   - the fill does not invent county parents: parentless county seats remain
 *     direct children of their 道.
 */
(async function () {
  const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  await sleep(1200);
  const A = window.__atlas;
  if (!A) throw new Error('window.__atlas is not available');
  const checks = [];
  function check(ok, label) { checks.push((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) throw new Error('FAIL: ' + label); }
  function frontier() { return A.frontier(); }

  async function go(y) { await A.setYear(y); await sleep(350); }

  // 760: the source has no CHGIS prefecture polygons at all in 山南西道.
  await go(760);
  const tang = A.state.hierarchy.roots.filter(function (n) { return n.n === '唐'; })[0];
  check(!!tang, '760 has the Tang root');
  A.expandNode(tang); await sleep(350);
  const regions = frontier().filter(function (n) { return n.kind === 'region'; });
  check(regions.some(function (n) { return n.n === '山南西道'; }), '760 Tang opens its 道 units');
  const shanxi = regions.filter(function (n) { return n.n === '山南西道'; })[0];
  const henan = regions.filter(function (n) { return n.n === '河南道'; })[0];
  check(!!shanxi && !!henan, '760 has both 山南西道 and 河南道');
  A.expandNode(shanxi); await sleep(400);
  const sxKids = frontier().filter(function (n) { return n.parent === shanxi; });
  check(sxKids.length >= 14, '山南西道 exposes its full prefecture tier (' + sxKids.length + ')');
  check(sxKids.every(function (n) { return n.kind === 'pref' && !n.point && n.feature._polysLon; }),
    'every 山南西道 child is a clickable prefecture polygon');
  check(sxKids.filter(function (n) { return !!n.feature.synthetic; }).length >= 14,
    '山南西道 missing polygons are marked synthetic');
  const sxsample = sxKids.filter(function (n) { return !!n.feature.synthetic; })[0];
  let hit = null;
  if (sxsample) {
    const p = A.screenOfLonLat(sxsample.anchor[0], sxsample.anchor[1]);
    hit = A.hitTest(p[0], p[1]);
  }
  check(!!hit && hit.kind === 'pref' && hit.feature && !!hit.feature.synthetic && !hit.gap,
    'clicking a synthetic 山南西道 prefecture resolves to that pref, not a source-gap fallback');

  // 760 河南道 is partly sourced and partly synthetic.
  A.expandNode(henan); await sleep(400);
  const hnKids = henan.children.filter(function (n) { return n.kind === 'pref'; });
  check(hnKids.length >= 30, '河南道 exposes its full prefecture tier (' + hnKids.length + ')');
  check(hnKids.some(function (n) { return !!n.feature.synthetic; }),
    '河南道 keeps its sourced prefectures and adds synthetic ones');
  const hnPatch = hnKids.filter(function (n) { return !n.feature.synthetic && n.feature._syntheticPatch; })[0];
  check(!!hnPatch && hnPatch.feature._gapPatched === true,
    'a sourced 河南道 prefecture with residual gaps is merged and seam-masked');
  check(A.state.countyData.prefs.filter(function (f) { return f.synthetic; }).length > 0,
    'synthetic cells are present in the active pref list');

  // 742: 关内道 (no sourced prefecture polygons at all) must still keep
  // parentless county seats as direct children of the 道.
  await go(742);
  const tang742 = A.state.hierarchy.roots.filter(function (n) { return n.n === '唐'; })[0];
  A.expandNode(tang742); await sleep(350);
  const guan = frontier().filter(function (n) { return n.kind === 'region' && n.n === '关内道'; })[0];
  check(!!guan, '742 Tang has 关内道');
  A.expandNode(guan); await sleep(350);
  const guanFrontier = frontier().filter(function (n) { return n.parent === guan; });
  check(guanFrontier.length > 0 && guanFrontier.every(function (n) { return n.kind === 'pref'; }),
    '关内道 exposes only prefectures in the frontier');
  check(guan.children.some(function (n) { return n.kind === 'county'; }),
    '关内道 still keeps unmatched county seats in the data tree');
  check(guan.children.some(function (n) { return n.kind === 'pref' && !!n.feature.synthetic; }),
    '关内道 prefectures are filled synthetically');
  const unmatched = guan.children.filter(function (n) { return n.kind === 'county' && !n.p; })[0];
  check(!!unmatched, 'the unmatched county still has no invented parent field');

  return { ok: true, checks: checks, prefCount742: A.state.countyData ? A.state.countyData.prefs.length : 0 };
})()
