/*
 * Browser smoke test for the atlas rendering/layout algorithm optimisations
 * (v1.27).  Run through tools/cdp_run.js, e.g.:
 *   node tools/cdp_run.js . tools/algorithm_smoke.js .build/algorithm-smoke.png 9000 1440,900
 *
 * Checks:
 *   - a same-state redraw reuses the cached base + label layers, does not
 *     rerun label placement, and composites pixel-identically;
 *   - hover/selection highlight changes reuse the cached layers;
 *   - year, view, layer and drill-path changes invalidate the cache;
 *   - point-in-polygon bbox indexing keeps hit tests on the same feature
 *     (spot checks on known 742/1911 samples).
 */
(async function () {
  const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  await sleep(1200);
  const A = window.__atlas;
  if (!A) throw new Error('window.__atlas is not available');
  const checks = [];
  function check(ok, label) { checks.push((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) throw new Error('FAIL: ' + label); }
  const canvas = document.getElementById('mapCanvas');
  function frameHash() {
    const c = canvas.getContext('2d');
    const d = c.getImageData(0, 0, canvas.width, canvas.height).data;
    let h = 2166136261 >>> 0;
    for (let i = 0; i < d.length; i += 4) {
      h ^= d[i]; h = Math.imul(h, 16777619) >>> 0;
      h ^= d[i + 1]; h = Math.imul(h, 16777619) >>> 0;
      h ^= d[i + 2]; h = Math.imul(h, 16777619) >>> 0;
      h ^= d[i + 3]; h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }

  /* 1. Same-state redraw: cache hit, layout untouched, identical pixels. */
  await A.setYear(742); await sleep(60);
  A.draw();
  const full = A.state._renderStats;
  check(full && full.cached === false && full.labelsRecomputed === true && full.labelMs > 0,
    'full draw recomputes base and labels (' + full.baseMs + ' ms + ' + full.labelMs + ' ms)');
  const layout1 = JSON.stringify(A.state._labelLayout);
  const hashFull = frameHash();
  A.drawCached();
  const hitStats = A.state._renderStats;
  check(hitStats.cached === true && hitStats.labelsRecomputed === false && hitStats.baseMs === 0 && hitStats.labelMs === 0,
    'same-state redraw reuses cached base and label layers without relayout');
  check(JSON.stringify(A.state._labelLayout) === layout1, 'cached redraw preserves the label layout statistics');
  check(frameHash() === hashFull, 'cached composite is pixel-identical to the full render');

  /* 2. Hover/selection highlight is not part of the cached inputs. */
  let hit = null;
  const fr = A.frontier();
  for (let i = 0; i < fr.length && !hit; i++) {
    const n = fr[i];
    if (n.point || !n.anchor) continue;
    const p = A.screenOfLonLat(n.anchor[0], n.anchor[1]);
    if (p[0] < 4 || p[0] > A.state.w - 4 || p[1] < 4 || p[1] > A.state.h - 4) continue;
    hit = A.hitTest(p[0], p[1]);
  }
  check(!!hit, 'a frontier polygon is hittable at its anchor');
  A.state.hover = hit;
  A.drawCached();
  check(A.state._renderStats.cached === true, 'hover highlight reuses cached base/label layers');
  A.state.hover = null;

  /* 3. Every render input invalidates the cache. */
  const root = A.state.hierarchy.roots.filter(function (n) { return n.role === 'main'; })[0];
  const region = A.state.hierarchy.nodes.filter(function (n) { return n.kind === 'region' && n.parent === root; })[0];
  check(!!root && !!region, '742 hierarchy has a main root and a region child');
  A.expandNode(region);
  A.drawCached();
  check(A.state._renderStats.cached === false && A.state._renderStats.labelsRecomputed === true,
    'drill-path expansion invalidates the render cache');
  A.drawCached();
  check(A.state._renderStats.cached === true, 'post-expansion redraw is cached again');

  const v0 = A.state.view;
  A.state.view = { cx: v0.cx, cy: v0.cy, scale: v0.scale * 1.4 };
  A.state.autoView = false;
  A.drawCached();
  check(A.state._renderStats.cached === false, 'view zoom invalidates the render cache');
  A.drawCached();
  check(A.state._renderStats.cached === true, 'same new view is cached');

  const rivers0 = A.state.layers.rivers;
  A.state.layers.rivers = !rivers0;
  A.drawCached();
  check(A.state._renderStats.cached === false, 'layer toggle invalidates the render cache');
  A.state.layers.rivers = rivers0;

  await A.setYear(743);
  A.drawCached();
  check(A.state._renderStats.cached === false, 'year change invalidates the render cache');
  A.drawCached();
  check(A.state._renderStats.cached === true, 'same-year redraw after year change is cached');

  /* 4. Sample hit tests still resolve to the expected containing feature. */
  await A.setYear(742); await sleep(30);
  A.fitCurrentPeriod(); await sleep(800);
  const tang = A.state.hierarchy.roots.filter(function (n) { return n.n === '唐'; })[0];
  const tAnchor = tang && tang.anchor;
  const tScreen = A.screenOfLonLat(tAnchor[0], tAnchor[1]);
  const tHit = A.hitTest(tScreen[0], tScreen[1]);
  check(!!tHit && tHit.kind === 'polity' && tHit.feature && tHit.feature.n === '唐',
    'bbox-indexed point-in-polygon still hits 唐 at its 742 anchor');
  const sea = A.screenOfLonLat(160, 10);
  check(A.hitTest(sea[0], sea[1]) === null, 'open Pacific water remains empty in hit testing');

  return { ok: true, checks: checks };
})()
