/*
 * Browser smoke test for the Europe+Asia basemap scope and the Equal Earth
 * projection.  Run through tools/cdp_run.js, e.g.:
 *   node tools/cdp_run.js . tools/geo_smoke.js .build/geo-smoke.png 8000 1440,900
 *
 * Checks: no rectangular 20E/180E cut, only Europe+Asia land (Africa, the
 * Americas, Australia and Greenland are absent; Europe, Asia and Sinai are
 * present), the Europe-Asia divide exists, no river/land segment jumps across
 * the antimeridian, and the "欧亚全图" button really fits the whole basemap.
 */
(async function () {
  const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  await sleep(1200);
  const A = window.__atlas;
  if (!A) throw new Error('window.__atlas is not available');
  const G = window.AtlasGeo;
  if (!G) throw new Error('data/geo.js was not loaded');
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
  function hasLand(lon, lat) {
    for (let i = 0; i < G.land.length; i++) if (inRing(lon, lat, G.land[i])) return true;
    return false;
  }

  check(!!(G.land && G.land.length > 400), 'Europe+Asia land rings loaded');
  check(!!(G.lakes && G.lakes.length > 50), 'lakes loaded');
  check(!!(G.rivers && G.rivers.length > 150), 'rivers loaded');
  check(!!(G.divide && G.divide.length > 30), 'Europe-Asia divide loaded');

  // Continents that must be absent (and these points are not tiny islands).
  check(!hasLand(20, 10), 'Africa is not part of the basemap');
  check(!hasLand(-100, 40), 'North America is not part of the basemap');
  check(!hasLand(-60, -10), 'South America is not part of the basemap');
  check(!hasLand(134, -25), 'Australia is not part of the basemap');
  check(!hasLand(-40, 70), 'Greenland is not part of the basemap');
  // Parts of Europe and Asia that the old 20E rectangle / 82N & 180E cuts
  // used to remove or slice.
  check(hasLand(2, 48), 'western Europe (France) is present');
  check(hasLand(-8, 53), 'Ireland is present');
  check(hasLand(-19, 64.5), 'Iceland is present');
  check(hasLand(10, 50), 'central Europe is present');
  check(hasLand(100, 40), 'central Asia / China is present');
  check(hasLand(139, 35), 'Japan is present');
  check(hasLand(33.5, 30.5), 'Sinai (Asian Egypt) is present');
  check(hasLand(186, 66), 'Chukotka east of 180E is present');

  let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
  let maxLandSeg = 0;
  for (let i = 0; i < G.land.length; i++) {
    const r = G.land[i];
    for (let k = 0; k < r.length; k++) {
      const p = r[k], q = r[(k + 1) % r.length];
      if (p[0] < minLon) minLon = p[0]; if (p[0] > maxLon) maxLon = p[0];
      if (p[1] < minLat) minLat = p[1]; if (p[1] > maxLat) maxLat = p[1];
      const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (d > maxLandSeg) maxLandSeg = d;
    }
  }
  check(minLon >= -35 && maxLon <= 192, 'land longitude range covers Europe and unwrapped Chukotka only');
  check(minLat >= -16 && maxLat <= 84, 'land latitude range is Europe/Asia only');
  check(maxLandSeg < 15, 'no land edge jumps across the world');

  let maxRiverSeg = 0;
  for (let i = 0; i < G.rivers.length; i++) {
    const l = G.rivers[i].l;
    for (let j = 0; j < l.length; j++) for (let k = 1; k < l[j].length; k++) {
      const d = Math.hypot(l[j][k][0] - l[j][k - 1][0], l[j][k][1] - l[j][k - 1][1]);
      if (d > maxRiverSeg) maxRiverSeg = d;
    }
  }
  check(maxRiverSeg < 8, 'no river jumps across the world');

  check(!!document.getElementById('eurasiaBtn'), 'Eurasia-wide map button exists');
  check(!!document.getElementById('legend') &&
    document.getElementById('legend').textContent.indexOf('欧亚分界') !== -1, 'legend labels the Europe-Asia divide');

  const before = A.state.view.scale;
  A.fitEurasia();
  await sleep(900);
  check(Math.abs(A.state.view.scale - before) > 1e-6, 'Eurasia button changes the view');
  const w = A.state.w, h = A.state.h;
  const probes = [[-19, 64.5], [2, 48], [33.5, 30.5], [100, 40], [139, 35], [186, 66], [115, -8], [3, 36]];
  for (let i = 0; i < probes.length; i++) {
    const s = A.screenOfLonLat(probes[i][0], probes[i][1]);
    check(s[0] >= -4 && s[0] <= w + 4 && s[1] >= -4 && s[1] <= h + 4,
      'full Eurasia view contains lon/lat ' + probes[i].join(','));
  }

  await A.setYear(742);
  await sleep(200);
  check(A.state.view.scale > 0, 'map still draws after fitting Eurasia');

  return { ok: true, extent: [minLon, minLat, maxLon, maxLat], maxLandSeg: maxLandSeg, maxRiverSeg: maxRiverSeg, checks: checks };
})()
