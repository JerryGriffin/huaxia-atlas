/*
 * Browser smoke test for the annual historical layer.
 *
 * Run through tools/cdp_run.js, e.g.:
 *   node tools/cdp_run.js . tools/annual_smoke.js .build/smoke.png 8000 1440,900
 *
 * The expression returns a result object; cdp_run prints it.  Throwing on a
 * failed check makes the probe visibly fail.
 */
(async function () {
  const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  await sleep(1200);
  const A = window.__atlas;
  if (!A) throw new Error('window.__atlas is not available');
  if (!window.AtlasData || !window.AtlasData.annualIndex) throw new Error('annual-index.js was not loaded');
  const initialChunks = Object.keys(window.AtlasData.annualChunks || {});
  if (initialChunks.length !== 1 || initialChunks[0] !== 'b9') {
    throw new Error('initial load should fetch only the 679..778 bucket, got ' + initialChunks.join(','));
  }

  async function go(y) { await A.setYear(y); await sleep(80); return A.state; }
  const checks = [];
  function check(ok, label) { checks.push((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) throw new Error('FAIL: ' + label); }

  const y742 = await go(742);
  const n742 = y742.countyData.counties.length;
  check(n742 === 1493, '742 has 1493 county seats');
  check(y742.countyData.counties.every(function (c) { return !c.g; }), '742 county records are point-only');
  check(y742.countyMeta.prefBounds === 121, '742 has 121 CHGIS prefecture polygons');

  const y743 = await go(743);
  check(y743.countyData.counties.length === 1491, '743 has 1491 county seats (year-by-year filtering)');
  check(y743.countyData.counties.length !== n742, '742 and 743 differ');

  const y1820 = await go(1820);
  check(y1820.countyData.counties.length === 1858, '1820 official slice: 1858 de-duplicated seats');
  check(y1820.countyMeta.prefBounds === 332, '1820 has 332 CHGIS prefecture polygons');
  const prefNodes1820 = y1820.hierarchy.nodes.filter(function (n) { return n.kind === 'pref'; });
  check(['吉林', '张家口厅', '独石口厅'].every(function (name) {
    return prefNodes1820.filter(function (n) { return n.n === name; }).length === 1;
  }), '1820 official slice and polygon seats do not create duplicate prefecture nodes');
  function nearDegree(a, b) {
    if (!a || !b) return Infinity;
    const mid = ((a[1] + b[1]) / 2) * Math.PI / 180;
    return Math.hypot((a[0] - b[0]) * Math.cos(mid), a[1] - b[1]);
  }
  const nearDuplicatePrefs1820 = [];
  for (let i = 0; i < prefNodes1820.length; i++) {
    for (let j = i + 1; j < prefNodes1820.length; j++) {
      const a = prefNodes1820[i], b = prefNodes1820[j];
      if (a.n !== b.n) continue;
      if (nearDegree(a.anchor, b.anchor) <= 0.5) nearDuplicatePrefs1820.push(a.n);
    }
  }
  check(nearDuplicatePrefs1820.length === 0,
    '1820 has no near-identical duplicate prefecture nodes (' + nearDuplicatePrefs1820.slice(0, 5).join('、') + ')');

  const y1850 = await go(1850);
  check(y1850.countyData.counties.length === 1463, '1850 time series: 1463 seats');

  const y1911 = await go(1911);
  check(y1911.countyData.counties.length === 2153, '1911 official slice: 2153 seats');
  check(y1911.countyData.bounds.length === 1971, '1911 has 1971 cleaned county parcels');
  check(y1911.countyData.prefCells && y1911.countyData.prefCells.length === 386, '1911 has 386 canonical prefecture cells');
  check(y1911.countyData.counties.every(function (c) { return !c.g; }), '1911 county records are point-only');

  const YMAX = window.AtlasConfig.year.max;
  if (YMAX >= 2026) {
    const y1912 = await go(1912);
    check(y1912.countyMeta.baseline === true, '1912 is marked as a 1911 baseline year');
    check(y1912.countyData.counties.some(function (c) { return c.n === '盐城县' && c.p === '淮安府'; }), '1911 baseline county keeps official parent field');

    const y2026 = await go(2026);
    check(y2026.countyKey === 'modern' && y2026.countyData.counties.length === 2907, '2026 uses modern subdivisions');
    check(y2026.countyData.counties.some(function (c) { return !!c.g; }), 'modern counties retain real polygons');
  } else {
    // Current temporary cutoff is 1911: later years must clamp instead of
    // loading the dormant ROC/PRC layers.
    const y1912 = await go(1912);
    check(y1912.year === YMAX && y1912.period.id === 'qing' && y1912.countyMeta.lookupYear === 1911,
      '1912 is clamped to the 1911 cutoff');
    check(y1912.countyData.counties.some(function (c) { return c.n === '盐城县' && c.p === '淮安府'; }),
      '1911 cutoff keeps official county parent field');
    const y2026 = await go(2026);
    check(y2026.year === YMAX && y2026.period.id === 'qing', '2026 is clamped to the 1911 cutoff');
    check(y2026.countyKey === '1911' && y2026.countyData.counties.length === 2153 && !window.AtlasData.counties.modern,
      'modern layer remains unloaded while the cutoff is 1911');
  }

  return { ok: true, yearMax: YMAX, checks: checks };
})()
