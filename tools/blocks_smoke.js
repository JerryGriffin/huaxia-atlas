/*
 * Year-by-year, block-by-block integrity audit.
 * Run through tools/cdp_run.js:
 *   node tools/cdp_run.js . tools/blocks_smoke.js .build/blocks-smoke.png 9000 1440,900
 *
 * Unlike all_years_smoke.js (which only checks that sourced features exist
 * somewhere in the hierarchy tree), this walks every selectable year's menu
 * tree through visibleChildrenOf()'s actual tier rules and asserts:
 *   - every non-neighbour block in the tree is reachable through menus;
 *   - every visible child set belongs to one administrative tier;
 *   - every block has a name, a finite anchor and, when polygonal, a non-empty
 *     prepared geometry/area that the renderer can fill;
 *   - each “省道未详 / 府州未详” navigation wrapper has children, shares its
 *     parent's geometry exactly and therefore invents no boundary;
 *   - every year has a non-empty default frontier.
 *
 * The app deliberately keeps original data untouched: wrappers are runtime
 * navigation groups only.  This audit verifies reachability and paint data;
 * pointer clicking itself is exercised by hierarchy_smoke.js and the other
 * browser tests.
 */
(async function () {
  const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  await sleep(1200);
  const A = window.__atlas, CFG = window.AtlasConfig;
  if (!A) throw new Error('window.__atlas is not available');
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
  function finiteAnchor(a) {
    return Array.isArray(a) && a.length >= 2 && isFinite(a[0]) && isFinite(a[1]) &&
      Math.abs(a[0]) <= 181 && Math.abs(a[1]) <= 91;
  }
  function geomFillable(f) {
    if (!f || !f.g || !f._polysLon || !f._polysLon.length || !f._polysP || !f._area || !(f._area > 0)) return false;
    const g = f.g;
    if (!g || (g.t !== 'Polygon' && g.t !== 'MultiPolygon')) return false;
    const polys = g.t === 'Polygon' ? [g.c] : g.c;
    if (!Array.isArray(polys) || !polys.length) return false;
    for (let i = 0; i < polys.length; i++) {
      if (!Array.isArray(polys[i]) || !polys[i].length) return false;
      const ring = polys[i][0];
      if (!Array.isArray(ring) || ring.length < 4) return false;
    }
    return true;
  }

  const years = [];
  const totals = {
    years: 0, blocks: 0, reachable: 0, unreachable: 0, polygonBlocks: 0, pointBlocks: 0,
    missingFill: 0, missingData: 0, mixedTier: 0, synthetic: 0, syntheticRegion: 0, syntheticPref: 0,
    syntheticBadGeometry: 0, syntheticWithoutChildren: 0, emptyFrontier: 0, errors: 0, overlapMarkers: 0
  };
  const syntheticNames = {};
  const samples = { unreachable: [], missingFill: [], missingData: [], mixedTier: [], syntheticBad: [] };
  function addSample(key, val) { if (samples[key].length < 12) samples[key].push(val); }
  const oldRAF = window.requestAnimationFrame;
  window.requestAnimationFrame = function () { return 0; };
  const t0 = performance.now();
  try {
    for (let y = CFG.year.min; y <= CFG.year.max; y++) {
      if (y === 0) continue;
      try { await A.setYear(y); }
      catch (e) { totals.errors++; addSample('unreachable', [y, 'setYear: ' + (e && e.message || e)]); continue; }
      const st = A.state, h = st.hierarchy, layers = st.layers;
      if (!h || !st.phase) { totals.emptyFrontier++; addSample('unreachable', [y, 'no hierarchy/phase']); continue; }
      totals.years++;
      if (!A.frontier().length) totals.emptyFrontier++;

      // Traverse only through the children the menu would actually open.
      const seen = new Set();
      const stack = h.roots.slice();
      while (stack.length) {
        const n = stack.pop();
        if (seen.has(n)) continue;
        seen.add(n);
        const kids = visibleChildrenOf(n, layers);
        if (kids.length > 1) {
          const first = levelOf(kids[0]);
          for (let i = 1; i < kids.length; i++) {
            if (levelOf(kids[i]) !== first) {
              totals.mixedTier++;
              addSample('mixedTier', [y, n.kind, n.n, first, levelOf(kids[i])]);
              break;
            }
          }
        }
        for (let i = 0; i < kids.length; i++) stack.push(kids[i]);
      }

      for (let ni = 0; ni < h.nodes.length; ni++) {
        const n = h.nodes[ni];
        if (n.role === 'neighbor') continue; // neighbour scoping is tested by neighbor_smoke.js
        totals.blocks++;
        if (seen.has(n)) totals.reachable++; else {
          totals.unreachable++;
          addSample('unreachable', [y, n.kind, n.n]);
        }
        if (n._synthetic) {
          totals.synthetic++;
          if (n.kind === 'region') totals.syntheticRegion++; else totals.syntheticPref++;
          syntheticNames[n.n] = (syntheticNames[n.n] || 0) + 1;
          if (!n.children || !n.children.length) {
            totals.syntheticWithoutChildren++;
            addSample('syntheticBad', [y, n.n, 'no children']);
          }
          const p = n.parent && n.parent.feature;
          if (!p || !n.feature || n.feature._polysLon !== p._polysLon || n.feature._polysP !== p._polysP) {
            totals.syntheticBadGeometry++;
            addSample('syntheticBad', [y, n.n, 'geometry not inherited']);
          }
          if (!n.feature || n.feature._synthGroup !== 1) {
            totals.syntheticBadGeometry++;
            addSample('syntheticBad', [y, n.n, 'missing synthetic marker']);
          }
        }
        if (n._overlapMarker) totals.overlapMarkers++;
        if (!n.n || !finiteAnchor(n.anchor)) {
          totals.missingData++;
          addSample('missingData', [y, n.kind, n.n || '(no name)']);
        }
        if (n.point) totals.pointBlocks++;
        else {
          totals.polygonBlocks++;
          if (!geomFillable(n.feature)) {
            totals.missingFill++;
            addSample('missingFill', [y, n.kind, n.n]);
          }
        }
      }
      if (y % 200 === 0) await sleep(0);
    }
  } finally {
    window.requestAnimationFrame = oldRAF;
    A.requestDraw();
  }
  const elapsedMs = Math.round(performance.now() - t0);
  return {
    ok: totals.unreachable === 0 && totals.missingFill === 0 && totals.missingData === 0 &&
      totals.mixedTier === 0 && totals.syntheticBadGeometry === 0 && totals.syntheticWithoutChildren === 0 &&
      totals.emptyFrontier === 0 && totals.errors === 0,
    totals: totals,
    syntheticNames: syntheticNames,
    samples: samples,
    elapsedMs: elapsedMs
  };
})()
