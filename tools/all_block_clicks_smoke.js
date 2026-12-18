/*
 * Exhaustive click-through smoke for every year's menu blocks.
 * Run through tools/cdp_run.js (takes a few minutes):
 *   node tools/cdp_run.js . tools/all_block_clicks_smoke.js .build/all-block-clicks-smoke.png 9000 1440,900
 *
 * For every selectable year (-1046..1911, skipping year 0), every non-neighbour
 * block that has visible children is:
 *   - exposed by expanding its real parent chain (or Home for a root),
 *   - framed at its own geometry, and
 *   - hit at a real screen pixel (anchor marker first, then a grid scan of its
 *     prepared polygon at no more than the normal 60x zoom limit).
 * The click must expand exactly that node and place all of its visible child
 * tier in the frontier.  This is the full-year counterpart to the smaller
 * block_clicks_smoke.js; blocks_smoke.js covers all nodes (including leaves)
 * structurally in ~10 s.
 */
(async function () {
  const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  await sleep(1200);
  const A = window.__atlas, CFG = window.AtlasConfig;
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
    let x0 = Math.max(1, Math.floor((bp[0] - v.cx) * v.scale + w / 2));
    let x1 = Math.min(w - 1, Math.ceil((bp[2] - v.cx) * v.scale + w / 2));
    let y0 = Math.max(1, Math.floor(h / 2 - (bp[3] - v.cy) * v.scale));
    let y1 = Math.min(h - 1, Math.ceil(h / 2 - (bp[1] - v.cy) * v.scale));
    const step = 7, xs = [], ys = [];
    for (let x = (x0 + x1) / 2; x >= x0; x -= step) xs.push(x);
    for (let x = (x0 + x1) / 2 + step; x <= x1; x += step) xs.push(x);
    for (let y = (y0 + y1) / 2; y >= y0; y -= step) ys.push(y);
    for (let y = (y0 + y1) / 2 + step; y <= y1; y += step) ys.push(y);
    for (let i = 0; i < xs.length; i++) for (let j = 0; j < ys.length; j++) {
      const hit = A.hitTest(xs[i], ys[j]);
      if (hit && hit.node === node) return [xs[i], ys[j]];
    }
    return null;
  }
  let tested = 0, expanded = 0, skippedNeighbor = 0;
  const failures = [];
  const oldRAF = window.requestAnimationFrame;
  window.requestAnimationFrame = function () { return 0; };
  const started = performance.now();
  try {
    for (let year = CFG.year.min; year <= CFG.year.max; year++) {
      if (year === 0) continue;
      await A.setYear(year);
      const nodes = A.state.hierarchy.nodes.slice(), layers = A.state.layers;
      for (let ni = 0; ni < nodes.length; ni++) {
        const node = nodes[ni];
        if (node.role === 'neighbor') { skippedNeighbor++; continue; }
        const kids = visibleChildrenOf(node, layers);
        if (!kids.length) continue;
        tested++;
        if (node.parent) A.expandNode(node.parent); else A.drillHome();
        fitViewToFeature(node.feature, 24);
        const pt = hitPointFor(node);
        if (!pt) {
          failures.push([year, node.kind, node.n, node._synthetic ? 'synthetic' : '', 'no-hit-point']);
          continue;
        }
        A.handleClickAt(pt[0], pt[1]);
        const path = A.state.drillPath, frontier = A.frontier();
        const expandedNode = path.length && path[path.length - 1] === node;
        const kidsShown = kids.every(function (c) { return frontier.indexOf(c) !== -1; });
        if (expandedNode && kidsShown) expanded++;
        else failures.push([year, node.kind, node.n, node._synthetic ? 'synthetic' : '', expandedNode ? 'children-not-in-frontier' : 'click-did-not-expand']);
      }
      if (year % 250 === 0) await sleep(0);
    }
  } finally {
    window.requestAnimationFrame = oldRAF;
    A.requestDraw();
  }
  const elapsedMs = Math.round(performance.now() - started);
  check(failures.length === 0, 'every internal block in every year opens its visible child tier'
    + (failures.length ? ' (' + failures.length + ' failures, e.g. ' + JSON.stringify(failures.slice(0, 6)) + ')' : ''));
  check(tested > 300000 && expanded === tested, 'clicked all internal menu blocks (' + expanded + '/' + tested + ')');
  return { ok: true, checks: checks, tested: tested, expanded: expanded, skippedNeighbor: skippedNeighbor, failures: failures, elapsedMs: elapsedMs };
})()
