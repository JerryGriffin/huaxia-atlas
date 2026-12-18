/*
 * Click-through smoke for every menu block in representative years.
 * Run through tools/cdp_run.js:
 *   node tools/cdp_run.js . tools/block_clicks_smoke.js .build/block-clicks-smoke.png 9000 1440,900
 *
 * blocks_smoke.js proves tree-wide reachability and paint data for all 2,957
 * selectable years.  This test adds real pointer hit-testing for the hard
 * cases found during that audit:
 *   - every non-neighbour block that has visible children (all tiers) is hit
 *     at a real pixel and expands to exactly its visible child tier;
 *   - every polygonal leaf block is hit and opens its place card;
 *   - navigation-only 省道/府州未详 groups are clickable even when real
 *     siblings cover their inherited outline (398/400 后燕/南燕), and their
 *     card identifies them as fallback groups, not historical units;
 *   - 1911 offshore blocks 定海厅 and 南澳厅 (islands omitted by Natural Earth
 *     and/or outside their parent province) are clickable and open cards.
 */
(async function () {
  const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  await sleep(1200);
  const A = window.__atlas;
  if (!A) throw new Error('window.__atlas is not available');
  const checks = [];
  function check(ok, label) { checks.push((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) throw new Error('FAIL: ' + label); }
  const LEVEL = { polity: 0, region: 1, pref: 2, county: 3, parcel: 3, fallback: 3, early: 3 };
  function levelOf(n) { const lv = LEVEL[n.kind]; return typeof lv === 'number' ? lv : 99; }
  function visibleInLayers(n, layers) {
    if (n.role === 'neighbor') return !!layers.neighbors && A.scopedNeighborNames().indexOf(n.n) !== -1;
    if (n.kind === 'pref') return !!layers.prefectures;
    if (n.kind === 'county' || n.kind === 'parcel' || n.kind === 'fallback' || n.kind === 'early') return !!layers.counties;
    return true;
  }
  function visibleChildrenOf(node, layers) {
    const kids = node.children.filter(function (ch) { return visibleInLayers(ch, layers); });
    if (kids.length < 2) return kids;
    let min = Infinity;
    for (let i = 0; i < kids.length; i++) { const lv = levelOf(kids[i]); if (lv < min) min = lv; }
    return kids.filter(function (ch) { return levelOf(ch) === min; });
  }
  function fitViewToFeature(f, pad) {
    const bp = f._bp, w = A.state.w, h = A.state.h;
    const bw = Math.max(1e-6, bp[2] - bp[0]), bh = Math.max(1e-6, bp[3] - bp[1]);
    const maxScale = (A.state.refScale || 1) * 60;
    const scale = Math.min((w - pad * 2) / bw, (h - pad * 2) / bh, maxScale);
    A.state.view = { cx: (bp[0] + bp[2]) / 2, cy: (bp[1] + bp[3]) / 2, scale: Math.max(1, scale) };
  }
  function hitPointFor(node) {
    const a = node.anchor;
    if (a) {
      const s = A.screenOfLonLat(a[0], a[1]);
      if (s[0] >= 0 && s[0] <= A.state.w && s[1] >= 0 && s[1] <= A.state.h) {
        const hit = A.hitTest(s[0], s[1]);
        if (hit && hit.node === node) return s;
      }
    }
    if (node.point) return null;
    const f = node.feature, bp = f._bp, v = A.state.view, w = A.state.w, h = A.state.h;
    let x0 = (bp[0] - v.cx) * v.scale + w / 2, x1 = (bp[2] - v.cx) * v.scale + w / 2;
    let y0 = h / 2 - (bp[3] - v.cy) * v.scale, y1 = h / 2 - (bp[1] - v.cy) * v.scale;
    x0 = Math.max(1, Math.floor(x0)); x1 = Math.min(w - 1, Math.ceil(x1));
    y0 = Math.max(1, Math.floor(y0)); y1 = Math.min(h - 1, Math.ceil(y1));
    const step = 7, xs = [], ys = [];
    for (let x = (x0 + x1) / 2; x >= x0; x -= step) xs.push(x);
    for (let x = (x0 + x1) / 2 + step; x <= x1; x += step) xs.push(x);
    for (let y = (y0 + y1) / 2; y >= y0; y -= step) ys.push(y);
    for (let y = (y0 + y1) / 2 + step; y <= y1; y += step) ys.push(y);
    for (let i = 0; i < xs.length; i++) {
      for (let j = 0; j < ys.length; j++) {
        const hit = A.hitTest(xs[i], ys[j]);
        if (hit && hit.node === node) return [xs[i], ys[j]];
      }
    }
    return null;
  }
  // A 1911 parcel has a companion county-seat point drawn above it.  At the
  // maximum zoom a very small parcel can be almost entirely covered by that
  // 10px point marker; clicking the marker opens the same county's card, so
  // it is valid access to the parcel's data.  Both routes are accepted.
  function isLinkedSeatHit(node, hit) {
    return !!(node.kind === 'parcel' && hit && hit.kind === 'county' && hit.node &&
      hit.node.kind === 'county' && hit.node.n === node.n && hit.node.parent === node.parent);
  }
  function leafHitPointFor(node) {
    const a = node.anchor;
    if (a) {
      const s = A.screenOfLonLat(a[0], a[1]);
      if (s[0] >= 0 && s[0] <= A.state.w && s[1] >= 0 && s[1] <= A.state.h) {
        const hit = A.hitTest(s[0], s[1]);
        if (hit && (hit.node === node || isLinkedSeatHit(node, hit))) return s;
      }
    }
    if (node.point) return null;
    const f = node.feature, bp = f._bp, v = A.state.view, w = A.state.w, h = A.state.h;
    let x0 = Math.max(1, Math.floor((bp[0] - v.cx) * v.scale + w / 2)), x1 = Math.min(w - 1, Math.ceil((bp[2] - v.cx) * v.scale + w / 2));
    let y0 = Math.max(1, Math.floor(h / 2 - (bp[3] - v.cy) * v.scale)), y1 = Math.min(h - 1, Math.ceil(h / 2 - (bp[1] - v.cy) * v.scale));
    let linked = null;
    for (let x = x0; x <= x1; x += 7) for (let y = y0; y <= y1; y += 7) {
      const hit = A.hitTest(x, y);
      if (!hit) continue;
      if (hit.node === node) return [x, y];
      if (!linked && isLinkedSeatHit(node, hit)) linked = [x, y];
    }
    return linked;
  }
  function openAncestors(node) {
    if (node.parent) A.expandNode(node.parent); else A.drillHome();
  }

  // Years deliberately include: Qin (郡→县 wrappers), 398/400 (fallback group
  // completely hidden beneath real siblings), Tang 742 (Hartwell fills plus
  // parentless counties), Song/Yuan/Ming/Qing, and 1911 (offshore 定海/南澳).
  const YEARS = [-221, 398, 400, 742, 980, 1200, 1300, 1420, 1755, 1820, 1911];
  const stats = { internalTested: 0, internalPassed: 0, leafPolysTested: 0, leafPolysPassed: 0, synthTested: 0 };
  const failures = [];
  const oldRAF = window.requestAnimationFrame;
  window.requestAnimationFrame = function () { return 0; };
  try {
    for (let yi = 0; yi < YEARS.length; yi++) {
      const year = YEARS[yi];
      await A.setYear(year);
      const h = A.state.hierarchy, layers = A.state.layers;
      const nodes = h.nodes.slice();
      for (let ni = 0; ni < nodes.length; ni++) {
        const node = nodes[ni];
        if (node.role === 'neighbor') continue;
        const kids = visibleChildrenOf(node, layers);
        const isInternal = kids.length > 0;
        const isLeafPoly = !isInternal && !node.point;
        if (!isInternal && !isLeafPoly) continue;
        openAncestors(node);
        fitViewToFeature(node.feature, 24);
        const pt = isInternal ? hitPointFor(node) : leafHitPointFor(node);
        if (!pt) {
          failures.push([year, node.kind, node.n, node._synthetic ? 'synthetic' : (isInternal ? 'internal' : 'leaf-poly'), 'no-hit-point']);
          continue;
        }
        A.handleClickAt(pt[0], pt[1]);
        if (isInternal) {
          stats.internalTested++;
          if (node._synthetic) stats.synthTested++;
          const path = A.state.drillPath;
          const frontier = A.frontier();
          const expanded = path.length && path[path.length - 1] === node;
          const kidsShown = kids.every(function (c) { return frontier.indexOf(c) !== -1; });
          if (expanded && kidsShown) stats.internalPassed++;
          else failures.push([year, node.kind, node.n, node._synthetic ? 'synthetic' : 'internal', expanded ? 'children-not-in-frontier' : 'click-did-not-expand']);
        } else {
          stats.leafPolysTested++;
          const sel = A.state.selected;
          const card = document.querySelector('.place-card');
          const title = card && card.querySelector('.pc-title');
          const ok = !!(sel && (sel.node === node || isLinkedSeatHit(node, sel)) && card && !card.hidden && title && title.textContent);
          if (ok) stats.leafPolysPassed++;
          else failures.push([year, node.kind, node.n, 'leaf-poly', 'click-did-not-open-card']);
        }
      }
    }
  } finally {
    window.requestAnimationFrame = oldRAF;
    A.requestDraw();
  }
  check(failures.length === 0, 'every tested block/menu click succeeds'
    + (failures.length ? ' (' + failures.length + ' failures, e.g. ' + JSON.stringify(failures.slice(0, 6)) + ')' : ''));
  check(stats.internalTested > 1500 && stats.internalPassed === stats.internalTested,
    'all menu blocks with children expand to their visible child tier (' + stats.internalPassed + '/' + stats.internalTested + ')');
  check(stats.leafPolysTested > 300 && stats.leafPolysPassed === stats.leafPolysTested,
    'every tested polygonal leaf opens its place card (' + stats.leafPolysPassed + '/' + stats.leafPolysTested + ')');
  check(stats.synthTested > 100, '省道/府州未详 navigation groups are exercised at all (' + stats.synthTested + ')');

  // Explicit regression assertions for the two click failures the audit found.
  await A.setYear(1911);
  for (const name of ['定海厅', '南澳厅']) {
    const node = A.state.hierarchy.nodes.filter(function (n) { return n.kind === 'pref' && n.n === name; })[0];
    check(!!node && (node._outsideParent || node._offLand), name + ' is flagged as an offshore/detached sourced unit');
    if (node) {
      openAncestors(node); fitViewToFeature(node.feature, 24);
      const pt = hitPointFor(node);
      check(!!pt, name + ' has a clickable pixel at high zoom');
      if (pt) {
        A.handleClickAt(pt[0], pt[1]);
        const kids = visibleChildrenOf(node, A.state.layers);
        check(A.state.drillPath[A.state.drillPath.length - 1] === node &&
          kids.length > 0 && kids.every(function (c) { return A.frontier().indexOf(c) !== -1; }),
          name + ' click opens its sourced county tier');
      }
    }
  }
  await A.setYear(398);
  const synth = A.state.hierarchy.nodes.filter(function (n) { return n._synthetic && n.parent && n.parent.n === '后燕'; })[0];
  check(!!synth, '398 后燕 has a synthetic fallback group');
  if (synth) {
    openAncestors(synth); fitViewToFeature(synth.feature, 24);
    const pt = hitPointFor(synth);
    check(!!pt, '398 后燕 fallback group is clickable even when real siblings cover its outline');
    if (pt) {
      A.handleClickAt(pt[0], pt[1]);
      check(A.state.drillPath[A.state.drillPath.length - 1] === synth, 'clicking the fully-covered fallback group opens its child tier');
    }
  }

  await A.setYear(1820);
  const jilinTing = A.state.hierarchy.nodes.filter(function (n) { return n.kind === 'pref' && n.n === '吉林厅'; })[0];
  check(!!jilinTing, '1820 has the small 吉林厅 prefecture block');
  if (jilinTing) {
    openAncestors(jilinTing); fitViewToFeature(jilinTing.feature, 24);
    const pt = hitPointFor(jilinTing);
    check(!!pt, '1820 吉林厅 is clickable although it sits inside the larger 吉林副都统辖区');
    if (pt) {
      A.handleClickAt(pt[0], pt[1]);
      check(A.state.drillPath[A.state.drillPath.length - 1] === jilinTing,
        'clicking 吉林厅 expands its own child tier (smaller overlapping block wins hit testing)');
    }
  }

  // Recheck regression: a fallback anchor can sit within 0.001° of a real
  // prefecture seat (here 317 年 秦州府州未详 vs the real 秦州 point).  Real
  // sourced markers must win at that overlap, while the group still has its
  // own uncovered polygon pixels to click.
  await A.setYear(317);
  const synth317 = A.state.hierarchy.nodes.filter(function (n) { return n._synthetic && n.kind === 'pref' && n.parent && n.parent.n === '秦州'; })[0];
  const real317 = synth317 && synth317.parent.children.filter(function (n) { return n.point && n.kind === 'pref' && n.n === '秦州'; })[0];
  check(!!synth317 && !!real317, '317 秦州 has both a 府州未详 group and a real 秦州 seat');
  if (synth317 && real317) {
    openAncestors(synth317);
    fitViewToFeature(synth317.parent.feature, 100);
    const sp = A.screenOfLonLat(real317.anchor[0], real317.anchor[1]);
    const realHit = A.hitTest(sp[0], sp[1]);
    check(!!realHit && realHit.node === real317, 'real 317 秦州 seat wins over the almost-coincident fallback marker');
    check(!!hitPointFor(synth317), 'the 317 秦州 fallback group still has its own clickable polygon pixels');
  }

  return { ok: true, checks: checks, stats: stats, failures: failures };
})()
