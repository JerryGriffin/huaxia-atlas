/*
 * Browser smoke test for v1.18 geometry coverage / smoothness fixes.
 * Run through tools/cdp_run.js, e.g.:
 *   node tools/cdp_run.js . tools/quality_smoke.js .build/quality-smoke.png 9000 1440,900
 *
 * Checks:
 *   - the pre-Qin open-corridor patches are present in data/gapfix and are
 *     merged into the polity that is actually drawn;
 *   - small pre-Qin fiefs are no longer ~12-vertex polygons (>= 22 vertices);
 *   - 1911 parcels expose the dense 20% geometry and switch to it at close
 *     zoom while keeping the 5% copy for overview frames;
 *   - the 1911 prefecture layer has 386 canonical cells, every one has a node,
 *     collapsed aliases are gone, offshore 定海厅/南澳厅 are attached through the
 *     nearest-polity fallback;
 *   - at a drilled county view the same county gets exactly one label (the
 *     parcel and its seat point used to print the name twice);
 *   - v1.20: all 1,971 parcels are filed under the prefCell they overlap most
 *     (23 official-name conflicts are resolved geometrically), 385 explicit
 *     "未分县" fallback children cover the no-county prefectures/holes, the
 *     opened prefecture outline is stroked after its county children, and 察哈尔
 *     (no county polygons) shows a bounded, labelled fallback instead of a
 *     blank area.
 */
(async function () {
  const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  await sleep(1200);
  const A = window.__atlas;
  if (!A) throw new Error('window.__atlas is not available');
  const checks = [];
  function check(ok, label) { checks.push((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) throw new Error('FAIL: ' + label); }

  function inRing(lon, lat, ring) {
    let hit = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if (((yi > lat) !== (yj > lat)) && (lon < (xj - xi) * (lat - yi) / (yj - yi) + xi)) hit = !hit;
    }
    return hit;
  }
  function inGeometry(g, lon, lat) {
    const polys = g.t === 'Polygon' ? [g.c] : g.c;
    for (let p = 0; p < polys.length; p++) {
      const poly = polys[p];
      if (!inRing(lon, lat, poly[0])) continue;
      let hole = false;
      for (let k = 1; k < poly.length; k++) if (inRing(lon, lat, poly[k])) { hole = true; break; }
      if (!hole) return true;
    }
    return false;
  }
  function interiorPoint(g) {
    const polys = g.t === 'Polygon' ? [g.c] : g.c;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    polys.forEach(function (p) {
      p[0].forEach(function (q) {
        if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0];
        if (q[1] < y0) y0 = q[1]; if (q[1] > y1) y1 = q[1];
      });
    });
    for (let i = 1; i < 20; i++) for (let j = 1; j < 20; j++) {
      const lon = x0 + (x1 - x0) * i / 20, lat = y0 + (y1 - y0) * j / 20;
      if (inGeometry(g, lon, lat)) return [lon, lat];
    }
    return null;
  }

  const proc = CanvasRenderingContext2D.prototype;
  const origFill = proc.fillText;
  function captureLabels() {
    const recs = [];
    proc.fillText = function (text, x, y) {
      if (this.canvas) recs.push(String(text));
      return origFill.apply(this, arguments);
    };
    try { A.draw(); } finally { proc.fillText = origFill; }
    return recs;
  }
  function setViewAt(lon, lat, zoomFactor) {
    const w = A.state.w, h = A.state.h, v = A.state.view;
    const s = A.screenOfLonLat(lon, lat);
    const qx = v.cx + (s[0] - w / 2) / v.scale, qy = v.cy - (s[1] - h / 2) / v.scale;
    A.state.view = { cx: qx, cy: qy, scale: A.state.refScale * zoomFactor };
    A.state.autoView = false; A.state.fitTarget = null; A.state.anim = null;
    A.requestDraw();
  }
  function findNode(name, parent) {
    return A.state.hierarchy.nodes.filter(function (n) {
      return n.n === name && (!parent || (n.parent && n.parent.n === parent));
    })[0];
  }
  function vertexCount(feature) {
    return feature._polysLon.reduce(function (sum, poly) {
      return sum + poly.reduce(function (s, ring) { return s + ring.length; }, 0);
    }, 0);
  }

  /* 1. Pre-Qin: open-corridor patches exist and are drawn. */
  await A.setYear(-500); await sleep(600);
  const phase = A.state.periodData.phases.filter(function (p) { return p.f <= -500 && -500 <= p.u; })[0];
  check(!!phase, '500 BCE phase is available');
  const recs = (window.AtlasGapfix && window.AtlasGapfix.chunqiu && window.AtlasGapfix.chunqiu[phase.key + '@' + phase.f]) || [];
  const bridges = recs.filter(function (r) { return r.c === 1; });
  check(bridges.length > 0, 'Spring-and-Autumn open-corridor patches are present (' + bridges.length + ')');
  let bridgeOk = false;
  for (let i = 0; i < bridges.length && !bridgeOk; i++) {
    const r = bridges[i];
    const p = interiorPoint(r.g);
    if (!p) continue;
    const feature = A.state.phase.po[r.i];
    if (!feature || feature.n !== r.n) continue;
    bridgeOk = feature._polysLon.some(function (poly) {
      const g = { t: 'Polygon', c: poly };
      return inGeometry(g, p[0], p[1]);
    });
    if (bridgeOk) bridgeOk = true;
  }
  check(bridgeOk, 'a corridor patch is merged into the polity that is drawn');

  /* 2. Pre-Qin fiefs gained real outline detail (the old blobs had ~12 points). */
  await A.setYear(-1000); await sleep(500);
  const fiefNames = ['曹', '蔡', '陈', '卫'];
  const fiefCounts = fiefNames.map(function (n) {
    const f = A.state.phase.po.filter(function (x) { return x.n === n; })[0];
    return f ? vertexCount(f) : 0;
  });
  check(fiefCounts.every(function (v) { return v >= 22; }), 'small Western Zhou fiefs have smooth outlines (' + fiefCounts.join('/') + ' vertices)');

  /* 3. 1911: dense LOD is present and activated at high zoom. */
  await A.setYear(1911); await sleep(700);
  const parcels = A.state.countyData.bounds;
  check(parcels.length === 1971, '1911 still has 1971 county parcels');
  check(parcels.every(function (p) { return !!(p._geomBase && p._geomDetail); }), 'every 1911 parcel has both overview and detail geometry');
  const cells = A.state.countyData.prefCells || [];
  check(cells.length === 386, '1911 has 386 canonical prefecture cells');
  const nodeFeat = new Set(A.state.hierarchy.nodes.map(function (n) { return n.feature; }));
  const nodeByFeat = new Map(A.state.hierarchy.nodes.map(function (n) { return [n.feature, n]; }));
  check(cells.every(function (f) { return nodeFeat.has(f); }), 'every 1911 canonical prefCell has a hierarchy node');
  const prefNodes = A.state.hierarchy.nodes.filter(function (n) { return n.kind === 'pref'; });
  check(prefNodes.length === 386, '1911 hierarchy contains exactly 386 pref nodes');
  const fallbacks = A.state.countyData.fallbackCells || [];
  check(fallbacks.length === 385, '1911 has 385 derived unassigned (未分县) cells (' + fallbacks.length + ')');
  check(fallbacks.every(function (f) {
    return !!(f._polysLon && f._polysLon.length) && typeof f.pi === 'number' &&
      prefNodes.some(function (n) { return n.feature === cells[f.pi]; });
  }), 'every unassigned cell has geometry and a valid prefCell parent');
  check(fallbacks.every(function (f) {
    const n = nodeByFeat.get(f);
    return n && n.kind === 'fallback' && n.parent && n.parent.feature === cells[f.pi];
  }), 'every unassigned cell is an actual child of its prefCell node');
  check(parcels.every(function (p) {
    const n = nodeByFeat.get(p);
    return n && n.parent && n.parent.feature === cells[p.pi];
  }), 'every 1911 parcel is filed under the prefCell with which it shares the largest area');
  check(['崖州', '淄川县', '莱芜县'].every(function (name) {
    const p = parcels.filter(function (x) { return x.n === name; })[0];
    if (!p) return true;
    const n = nodeByFeat.get(p);
    return n && n.parent && n.parent.feature === cells[p.pi];
  }), 'geometry-linked parcels (崖州/淄川县/莱芜县) sit under the prefecture that contains them');
  const cellNames = new Set(cells.map(function (f) { return f.n; }));
  check(['定海厅', '南澳厅'].every(function (n) { return cellNames.has(n); }),
    'offshore prefectures 定海厅/南澳厅 survive the canonical layer');
  check(['定海厅', '南澳厅'].every(function (n) {
    return prefNodes.some(function (p) { return p.n === n && !!p.parent; });
  }), '定海厅/南澳厅 have a parent via the nearest-polity fallback');
  const aliases = ['嘉定州', '澂江府', '酉阳州', '佛岗厅', '上思州', '西藏康部'];
  const canon = ['嘉定府', '澄江府', '酉阳直隶州', '佛冈厅', '上思厅', '西藏地方', '东胜厅', '沁州'];
  check(aliases.every(function (n) { return !cellNames.has(n); }) &&
        canon.every(function (n) { return cellNames.has(n); }),
    '1911 pref cells use canonical names and no collapsed alias slivers');
  check(cells.every(function (f) { return f._area && f._area >= 0.001; }),
    '1911 canonical pref cells are all non-collapsed');
  const li = parcels.filter(function (p) { return p.n === '历城县'; })[0];
  check(!!li, '1911 parcel 历城县 exists');
  A.expandNode(findNode('清'));
  A.expandNode(findNode('山东', '清'));
  A.expandNode(findNode('济南府', '山东'));
  await sleep(700);
  setViewAt(117.0, 36.7, 12.0); await sleep(350);
  const strokeSeq = [];
  const origStroke = proc.stroke;
  proc.stroke = function () {
    if (this.canvas) strokeSeq.push({ w: this.lineWidth, dash: this.getLineDash().length });
    return origStroke.apply(this, arguments);
  };
  try { A.draw(); } finally { proc.stroke = origStroke; }
  const parcelStrokeIdx = strokeSeq.map(function (s) { return Math.abs(s.w - 0.72) < 0.03 ? 1 : 0; }).lastIndexOf(1);
  const prefStrokeIdx = strokeSeq.map(function (s) { return Math.abs(s.w - 0.95) < 0.03 ? 1 : 0; }).lastIndexOf(1);
  check(parcelStrokeIdx >= 0, 'opened 1911 counties are stroked (' + strokeSeq.length + ' stroke calls)');
  check(prefStrokeIdx > parcelStrokeIdx, 'the opened prefecture outline is drawn after its county children');
  check(A.state._parcelDetailOn === true, 'close zoom switches 1911 parcels to the dense LOD');
  check(vertexCount(li) === li._geomDetail.polys.reduce(function (sum, poly) {
    return sum + poly.reduce(function (s, ring) { return s + ring.length; }, 0);
  }, 0), 'the drawn 历城县 geometry is the dense copy, not the overview copy');

  /* 4. Same county, one label: point + parcel no longer print twice. */
  const labels = captureLabels();
  const liLabels = labels.filter(function (t) { return t === '历城县'; }).length;
  check(liLabels === 1, '历城县 is labelled exactly once at the drilled county view (got ' + liLabels + ')');

  /* 5. Overview frames go back to the 5% copy. */
  setViewAt(117.0, 36.7, 2.8); await sleep(300);
  A.draw();
  check(A.state._parcelDetailOn === false, 'overview zoom switches back to the 5% parcel geometry');
  check(vertexCount(li) === li._geomBase.polys.reduce(function (sum, poly) {
    return sum + poly.reduce(function (s, ring) { return s + ring.length; }, 0);
  }, 0), 'the overview frame draws the lighter 历城县 geometry');

  /* 6. A prefecture with no county polygon (察哈尔, 1911) has an explicit
   *    bounded 未分县 fallback child; opening it no longer leaves a blank
   *    unbounded area under the county layer. */
  await A.setYear(1911); await sleep(500);
  const chahar = A.state.hierarchy.nodes.filter(function (n) { return n.kind === 'pref' && n.n === '察哈尔'; })[0];
  check(!!chahar, '1911 hierarchy contains 察哈尔');
  const anc = [];
  let cur = chahar;
  while (cur) { anc.unshift(cur); cur = cur.parent; }
  anc.forEach(function (n) { A.expandNode(n); });
  await sleep(350);
  const chFallback = chahar.children.filter(function (n) { return n.kind === 'fallback'; })[0];
  check(!!chFallback, '察哈尔 exposes a fallback child although it has no county polygon');
  check(A.frontier().some(function (n) { return n === chFallback; }), 'the fallback child is in the opened frontier');
  setViewAt(chahar.anchor[0], chahar.anchor[1], 6.0); await sleep(300);
  const fallbackLabels = captureLabels();
  check(fallbackLabels.indexOf('未分县') !== -1, 'the opened no-county prefecture is explicitly labelled 未分县');

  /* 7. v1.21/v1.26: hierarchy clipping and gapfix seam masking.
   *    - Gap-fix patches are appended parts, so their outline is not a real
   *      administrative border; the target is marked and stroked only along
   *      its outer envelope.
   *    - High-level regions are now a complete partition of every parent
   *      polity (v1.26): the old parent-colour frontier lobes are filled by
   *      the adjacent sourced 道, so the 742 Tang frontier at (119,41.8) is
   *      河北道 rather than a source-gap fallback.
   *    - A child 道 is clipped to the Tang polygon; a click on the old
   *      河北道 spill-over still lands on the neighbour actually painted there. */
  await A.setYear(742); await sleep(700);
  const tang742 = A.state.hierarchy.roots.filter(function (n) { return n.n === '唐'; })[0];
  check(!!tang742, '742 hierarchy again has the Tang root');
  check(A.state.phase.po.some(function (f) { return f._gapPatched; }),
    '742 gapfix-patched polities are marked for seam-free stroking');
  A.expandNode(tang742); await sleep(400);
  const tangRegions = A.state.phase.rg || [];
  check(tangRegions.length === 13 &&
    tangRegions.every(function (f) { return f._polysLon && f._polysLon.length; }),
    '742 Tang exposes 13 complete region polygons');
  check((A.state.phase._rgapLabels || []).length === 0,
    '742 no longer ships source-gap parent labels after region completion');
  setViewAt(117.0, 39.0, 2.2); await sleep(250);
  const gapLabels = captureLabels();
  check(gapLabels.indexOf('唐') === -1,
    'the painted-parent source-gap label is gone from the Tang frontier');
  const frontierHit = (function () {
    const p = A.screenOfLonLat(119.0, 41.8);
    return A.hitTest(p[0], p[1]);
  })();
  check(!!frontierHit && frontierHit.kind === 'region' && frontierHit.feature &&
    frontierHit.feature.n === '河北道' && frontierHit.gap !== true,
    'the former Tang frontier gap is now the sourced 河北道 region');
  const spill = (function () {
    const p = A.screenOfLonLat(116.8, 40.63);
    return A.hitTest(p[0], p[1]);
  })();
  check(!!spill && spill.feature && spill.feature.n === '突厥',
    'clipped child slivers no longer remain clickable as the child 道');
  check(!tangRegions.some(function (f) {
    return f.n === '河北道' && !f._polysLon;
  }), 'region polygons still expose their geometry for labels');

  return { ok: true, checks: checks, closureBridges: bridges.length, fiefVertices: fiefCounts };
})()
