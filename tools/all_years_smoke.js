/*
 * Year-by-year map integrity smoke test.
 * Run through tools/cdp_run.js, e.g.:
 *   node tools/cdp_run.js . tools/all_years_smoke.js .build/all-years-smoke.png 9000 1440,900
 *
 * It iterates every selectable year (-1046..1911, skipping year 0) and checks:
 *   - setYear never throws and always leaves a usable hierarchy;
 *   - the frontier is never empty;
 *   - every polity, high-level region, active prefecture polygon, 1911 parcel
 *     and 1911 canonical prefCell is present in the hierarchy tree;
 *   - the two official slices (1820 and 1911) expose every official county seat.
 *
 * Drawing is disabled during the loop (requestAnimationFrame is temporarily
 * replaced) because the audit needs the hierarchy, not thousands of frames.
 * Source-level point omissions (county seats outside every Chinese polity,
 * minor point-only 羁縻 prefectures) are reported as warnings; they are not
 * caused by the hierarchy builder and cannot be fixed without inventing a
 * parent.  Non-administrative polygons (非政区国土/辖地) are intentionally not
 * adopted by a Chinese polity and are excluded from the failure conditions.
 */
(async function () {
  const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  await sleep(1200);
  const A = window.__atlas;
  if (!A) throw new Error('window.__atlas is not available');
  const CFG = window.AtlasConfig;
  const checks = [];
  function check(ok, label) { checks.push((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) throw new Error('FAIL: ' + label); }

  const ymin = CFG.year.min, ymax = CFG.year.max;
  const origRAF = window.requestAnimationFrame;
  window.requestAnimationFrame = function () { return 0; };
  const errors = [], empty = [];
  const miss = { polity: 0, region: 0, prefPoly: 0, prefCell: 0, parcel: 0, county: 0,
    prefPoint: 0, nonAdminPref: 0 };
  const examples = [];
  let yearCount = 0, officialCountyGaps = 0;

  try {
    for (let y = ymin; y <= ymax; y++) {
      if (y === 0) continue;
      try { await A.setYear(y); }
      catch (e) { errors.push([y, String(e && e.message || e)]); continue; }
      const st = A.state;
      if (!st.phase || !st.hierarchy) { empty.push(y); continue; }
      const nodes = st.hierarchy.nodes;
      const nodeFeat = new Set(nodes.map(function (n) { return n.feature; }));
      if (!A.frontier().length) empty.push(y);

      for (const f of st.phase.po) if (!nodeFeat.has(f)) miss.polity++;
      for (const f of (st.phase.rg || [])) if (!nodeFeat.has(f)) miss.region++;

      const cd = st.countyData;
      if (cd) {
        for (const f of cd.counties) {
          if (nodeFeat.has(f)) continue;
          miss.county++;
          if (y === 1820 || y === 1911) officialCountyGaps++;
        }
        for (const f of (cd.bounds || [])) if (!nodeFeat.has(f)) miss.parcel++;
        const hasCells = !!(cd.prefCells && cd.prefCells.length);
        if (hasCells) {
          for (const f of cd.prefCells) if (!nodeFeat.has(f)) miss.prefCell++;
        }
        for (const f of (cd.prefs || [])) {
          const isPoly = !!(f._polysLon && f._polysLon.length);
          const nonAdmin = f.k === '非政区国土' || f.k === '非政区辖地';
          if (isPoly) {
            if (hasCells || nodeFeat.has(f)) continue;
            if (nonAdmin) miss.nonAdminPref++;
            else {
              miss.prefPoly++;
              if (examples.length < 12) examples.push([y, 'pref', f.n]);
            }
          } else if (!nodeFeat.has(f)) {
            miss.prefPoint++;
          }
        }
      }
      yearCount++;
      if (y % 300 === 0) await sleep(0);
    }
  } finally {
    window.requestAnimationFrame = origRAF;
    A.requestDraw();
  }

  check(errors.length === 0, 'all selectable years load without setYear errors'
    + (errors.length ? ' (' + errors.slice(0, 4).map(function (e) { return e[0] + ':' + e[1]; }).join('; ') + ')' : ''));
  check(empty.length === 0, 'every year has a phase/hierarchy and a non-empty frontier'
    + (empty.length ? ' (' + empty.slice(0, 10).join(',') + ')' : ''));
  check(miss.polity === 0 && miss.region === 0 && miss.parcel === 0 && miss.prefCell === 0,
    'every polity, high-level region, parcel and 1911 prefCell is in the tree (missing '
    + [miss.polity, miss.region, miss.parcel, miss.prefCell].join('/') + ')');
  check(miss.prefPoly === 0, 'every active Chinese prefecture polygon is in the tree'
    + (miss.prefPoly ? ' (' + miss.prefPoly + ' missing, e.g. ' + JSON.stringify(examples.slice(0, 4)) + ')' : ''));
  check(officialCountyGaps === 0, 'the 1820 and 1911 official county slices expose all seats');

  return {
    ok: true,
    checks: checks,
    years: yearCount,
    warnings: {
      countySeatsWithoutChineseParent: miss.county,
      pointOnlyPrefSeatsOutsideTree: miss.prefPoint,
      nonAdministrativePolygonsIgnored: miss.nonAdminPref
    },
    missingExamples: examples
  };
})()
