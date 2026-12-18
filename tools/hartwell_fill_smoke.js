/*
 * Browser smoke test for the Hartwell GIS v5 prefecture-polygon supplement.
 * Run through tools/cdp_run.js:
 *   node tools/cdp_run.js . tools/hartwell_fill_smoke.js .build/hartwell-fill-smoke.png 9000 1440,900
 *
 * Verifies:
 *   - CHGIS pref counts (prefBounds) stay untouched; Hartwell fills are a
 *     separate sourced layer with hy = the Hartwell slice year;
 *   - at 742 河南道 and 760 山南西道 the formerly missing CHGIS polygons are
 *     supplied by Hartwell polygons, not Voronoi/synthetic cells;
 *   - a Hartwell polygon is clickable/hit-testable and its card names
 *     Hartwell GIS v5, not CHGIS V6 as the boundary source;
 *   - Hartwell fills do not adopt parentless CHGIS county seats;
 *   - the 1080/1200/1391 target phases load their own Hartwell slice layer.
 */
(async function () {
  const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  await sleep(1200);
  const A = window.__atlas;
  if (!A) throw new Error('window.__atlas is not available');
  const checks = [];
  function check(ok, label) { checks.push((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) throw new Error('FAIL: ' + label); }
  function isHart(f) { return !!(f && f.hartwell); }
  function hasPoly(n) { return !!(n && n.kind === 'pref' && !n.point && n.feature && n.feature._polysLon && n.feature._polysLon.length); }

  // ---- 742: the default year, 河南道 had only 5 CHGIS pref polygons ----
  await A.setYear(742); await sleep(600);
  const meta742 = A.state.countyMeta;
  check(meta742.prefBounds === 121, '742 CHGIS prefBounds stays 121');
  check(meta742.hartwellFills > 100 && /Hartwell/.test(meta742.source), '742 loads sourced Hartwell fills');
  check(A.state.countyData.prefs.some(isHart), '742 pref list contains Hartwell-marked polygons');
  const tang = A.state.hierarchy.roots.filter(function (n) { return n.n === '唐'; })[0];
  check(!!tang, '742 has the Tang root');
  A.expandNode(tang); await sleep(300);
  const henan = A.frontier().filter(function (n) { return n.kind === 'region' && n.n === '河南道'; })[0];
  check(!!henan, '742 Tang opens 河南道');
  A.expandNode(henan); await sleep(350);
  const hk = A.frontier().filter(function (n) { return n.parent === henan; });
  const hpolys = hk.filter(hasPoly);
  const hhart = hk.filter(function (n) { return isHart(n.feature); });
  check(hpolys.length >= 30, '742 河南道 exposes its full prefecture polygons (' + hpolys.length + ')');
  check(hhart.length >= 25 && hhart.every(hasPoly), '742 河南道 missing polygons are Hartwell-sourced, not synthetic');
  check(!A.state.countyData.prefs.some(function (f) { return f.synthetic; }), 'no synthetic/Voronoi pref features are loaded');
  const sample = hhart[0];
  let p = A.screenOfLonLat(sample.anchor[0], sample.anchor[1]);
  let hit = A.hitTest(p[0], p[1]);
  check(!!hit && hit.kind === 'pref' && isHart(hit.feature) && !hit.gap,
    'hitting a Hartwell boundary resolves to that pref, not a source-gap fallback');
  A.handleClickAt(p[0], p[1]); await sleep(300);
  p = A.screenOfLonLat(sample.anchor[0], sample.anchor[1]);
  A.handleClickAt(p[0], p[1]); await sleep(300);
  const card = document.querySelector('.place-card');
  const cardText = card ? card.innerText : '';
  check(cardText.indexOf('Hartwell GIS v5') !== -1 && cardText.indexOf('741 年切片') !== -1,
    'Hartwell pref card declares Hartwell GIS v5 (741 slice) as boundary source');

  // 742 关内道: all its CHGIS prefectures were missing; its parentless county
  // seats must remain direct children of the 道 (Hartwell must not adopt them).
  const guan = A.state.hierarchy.nodes.filter(function (n) { return n.kind === 'region' && n.n === '关内道' && n.parent === tang; })[0];
  function countyDescendants(node) {
    const out = [];
    (function walk(cur) {
      cur.children.forEach(function (c) {
        if (c.kind === 'county') out.push(c);
        if (c.children && c.children.length) walk(c);
      });
    })(node);
    return out;
  }
  check(!!guan, '742 关内道 node exists');
  check(countyDescendants(guan).length > 0 &&
    guan.children.some(function (n) { return n.kind === 'pref' && n._synthetic && n.children.some(function (c) { return c.kind === 'county'; }); }),
    '742 关内道 keeps unmatched CHGIS county seats in the tree under a 府州未详 group');
  check(guan.children.some(function (n) { return n.kind === 'pref' && isHart(n.feature) && hasPoly(n); }),
    '742 关内道 gets Hartwell prefecture polygons');
  check(guan.children.every(function (n) { return n.kind === 'pref'; }) &&
    countyDescendants(guan).every(function (n) {
      return !n.parent || n.parent.kind !== 'pref' || !isHart(n.parent.feature);
    }), 'no county seat is adopted by a Hartwell-only prefecture');

  // ---- 760: 山南西道; Hartwell 741 is the nearest Tang slice ----
  await A.setYear(760); await sleep(600);
  const tang760 = A.state.hierarchy.roots.filter(function (n) { return n.n === '唐'; })[0];
  A.expandNode(tang760); await sleep(300);
  const sx = A.frontier().filter(function (n) { return n.kind === 'region' && n.n === '山南西道'; })[0];
  check(!!sx, '760 Tang opens 山南西道');
  A.expandNode(sx); await sleep(350);
  const sxk = A.frontier().filter(function (n) { return n.parent === sx; });
  const sxh = sxk.filter(function (n) { return isHart(n.feature) && hasPoly(n); });
  check(sxh.length >= 12, '760 山南西道 missing polygons are Hartwell-sourced (' + sxh.length + ')');
  check(sxh.every(function (n) { return n.feature.hy === 741; }), '760 Hartwell forms cite the 741 slice explicitly');
  check(sxk.filter(function (n) { return n.kind === 'pref' && !n.point; }).length >= 13,
    '760 山南西道 has a near-complete polygon tier');

  // ---- 1080 / 1200 / 1391: each containing phase uses its own Hartwell year ----
  for (const item of [[1080, 1080], [1200, 1200], [1391, 1391]]) {
    await A.setYear(item[0]); await sleep(500);
    const m = A.state.countyMeta;
    check(m.hartwellFills > 0 && /Hartwell/.test(m.source), item[0] + ' loads its Hartwell slice');
    check(A.state.countyData.prefs.some(function (f) { return isHart(f) && f.hy === item[1]; }),
      item[0] + ' Hartwell features carry hy=' + item[1]);
  }

  return { ok: true, checks: checks, henanPolys742: hpolys.length, henanHartwell742: hhart.length, shanxiHartwell760: sxh.length };
})()
