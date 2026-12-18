/*
 * Browser smoke test for the label layout.
 * Run through tools/cdp_run.js, e.g.:
 *   node tools/cdp_run.js . tools/label_smoke.js .build/label-smoke.png 9000 1440,900
 *
 * Rules under test:
 *   - expanding a unit exposes exactly one administrative tier (a 道 only its
 *     prefectures, a prefecture only its counties), never promoted
 *     grandchildren from the source tree;
 *   - every visible pref/county dot in a drilled cluster still gets its own
 *     drawn name (no silent label dropping);
 *   - label boxes never get clipped by the canvas edge and never overlap;
 *   - a neighbour whose authored anchor is far outside the view (突厥 while
 *     examining Bohai) is labelled inside its own visible polygon, so hovering
 *     there and reading the toponym agree.
 */
(async function () {
  const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  await sleep(1200);
  const A = window.__atlas;
  if (!A) throw new Error('window.__atlas is not available');
  const checks = [];
  function check(ok, label) { checks.push((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) throw new Error('FAIL: ' + label); }

  const proc = CanvasRenderingContext2D.prototype;
  const origFill = proc.fillText;
  function captureLabels() {
    const recs = [];
    proc.fillText = function (text, x, y) {
      if (this.canvas) {
        const m = this.measureText(String(text));
        const fm = /([0-9.]+)px/.exec(this.font || '');
        recs.push({ t: String(text), x: x, y: y, w: m.width, size: fm ? Number(fm[1]) : 10 });
      }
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
    A.state.autoView = false; A.state.fitTarget = null;
    A.requestDraw();
  }
  function assertAllFit(recs, tag) {
    const w = A.state.w, h = A.state.h, eps = 0.75;
    let clipped = 0, overlapping = 0;
    for (let i = 0; i < recs.length; i++) {
      const r = recs[i];
      if (r.x - r.w / 2 < -eps || r.x + r.w / 2 > w + eps || r.y - r.size * 0.72 < -eps || r.y + r.size * 0.72 > h + eps) clipped++;
      for (let j = i + 1; j < recs.length; j++) {
        const b = recs[j];
        if (r.x - r.w / 2 < b.x + b.w / 2 - 0.5 && r.x + r.w / 2 > b.x - b.w / 2 + 0.5 &&
            r.y - r.size * 0.72 < b.y + b.size * 0.72 - 0.5 && r.y + r.size * 0.72 > b.y - b.size * 0.72 + 0.5) overlapping++;
      }
    }
    check(clipped === 0, tag + ': all drawn label boxes stay inside the map canvas (' + clipped + ' clipped)');
    check(overlapping === 0, tag + ': drawn label boxes do not overlap each other (' + overlapping + ' overlaps)');
  }

  // Navigation-only 府州未详 groups that share a view with real prefectures
  // deliberately stay unlabelled: their geometry is just the parent outline,
  // so a label at the parent anchor would print over a real prefecture.
  function labelSkippedFor(n) {
    return !!(n._synthetic && n.parent && n.parent.children.some(function (c) {
      return c !== n && !c._synthetic && c.kind === n.kind;
    }));
  }

  /* 1. 742: strict tiering. 唐 → 关内道 may expose only its prefecture tier;
        source county seats without a prefecture parent remain in the data
        tree for provenance but are not promoted into the 道 view. */
  await A.setYear(742); await sleep(500);
  const tang = A.state.hierarchy.roots.filter(function (n) { return n.n === '唐'; })[0];
  check(!!tang, '742 hierarchy has the Tang root');
  A.expandNode(tang); await sleep(900);
  const guan = A.state.hierarchy.nodes.filter(function (n) { return n.kind === 'region' && n.n === '关内道'; })[0];
  check(!!guan, '742 Tang has the 关内道 region node');
  A.expandNode(guan); await sleep(900);
  const guanFrontier = A.frontier().filter(function (n) { return n.parent === guan; });
  check(guanFrontier.length > 0 && guanFrontier.every(function (n) { return n.kind === 'pref'; }),
    '关内道 exposes only its prefecture tier, not unmatched county seats');
  check(guan.children.some(function (n) { return n.kind === 'pref' && n._synthetic && n.children.some(function (c) { return c.kind === 'county'; }); }),
    '关内道 still carries its unmatched county seats in the data tree under a 府州未详 group');
  setViewAt(107.9, 35.1, 7.0); await sleep(200);
  const recs1 = captureLabels();
  const w1 = A.state.w, h1 = A.state.h;
  const expected = {};
  let expectedTotal = 0;
  A.frontier().forEach(function (n) {
    if (n.kind !== 'pref' && n.kind !== 'county') return;
    if (labelSkippedFor(n)) return;
    if (!n.anchor) return;
    const s = A.screenOfLonLat(n.anchor[0], n.anchor[1]);
    if (s[0] < 2 || s[0] > w1 - 2 || s[1] < 2 || s[1] > h1 - 2) return;
    expected[n.n] = (expected[n.n] || 0) + 1; expectedTotal++;
  });
  check(expectedTotal >= 12, 'Guanzhong view contains the visible prefecture cluster (' + expectedTotal + ')');
  const drawn = {};
  recs1.forEach(function (r) { drawn[r.t] = (drawn[r.t] || 0) + 1; });
  const missing = Object.keys(expected).filter(function (k) { return (drawn[k] || 0) < expected[k]; });
  check(missing.length === 0, 'every visible Guanzhong prefecture dot has a drawn label' + (missing.length ? ': missing ' + missing.join('、') : ''));
  check(A.state._labelLayout && A.state._labelLayout.forced === 0, 'Guanzhong labels were placed without forced overlaps');
  assertAllFit(recs1, 'Guanzhong');

  /* 1b. A prefecture view may expose only county-tier children.  Drill one
        more tier to exercise dense county labels around 博陵郡. */
  await A.setYear(742); await sleep(700);
  const tang2 = A.state.hierarchy.roots.filter(function (n) { return n.n === '唐'; })[0];
  A.expandNode(tang2); await sleep(700);
  const hebei = A.state.hierarchy.nodes.filter(function (n) { return n.kind === 'region' && n.n === '河北道'; })[0];
  check(!!hebei, '742 Tang has the 河北道 region node');
  A.expandNode(hebei); await sleep(700);
  const boling = hebei.children.filter(function (n) { return n.kind === 'pref' && n.n === '博陵郡'; })[0];
  check(!!boling, '河北道 has the 博陵郡 prefecture node');
  A.expandNode(boling); await sleep(700);
  const bolingFrontier = A.frontier().filter(function (n) { return n.parent === boling; });
  check(bolingFrontier.length > 0 && bolingFrontier.every(function (n) {
    return n.kind === 'county' || n.kind === 'parcel' || n.kind === 'fallback';
  }), '博陵郡 exposes only county-tier children');
  setViewAt(114.8, 38.7, 7.0); await sleep(200);
  const recs1b = captureLabels();
  const expectedB = {};
  let expectedBTotal = 0;
  A.frontier().forEach(function (n) {
    if (n.kind !== 'pref' && n.kind !== 'county') return;
    if (labelSkippedFor(n)) return;
    if (!n.anchor) return;
    const s = A.screenOfLonLat(n.anchor[0], n.anchor[1]);
    if (s[0] < 2 || s[0] > w1 - 2 || s[1] < 2 || s[1] > h1 - 2) return;
    expectedB[n.n] = (expectedB[n.n] || 0) + 1; expectedBTotal++;
  });
  check(expectedBTotal >= 8, 'Boling view contains a dense county/prefecture cluster (' + expectedBTotal + ')');
  const drawnB = {};
  recs1b.forEach(function (r) { drawnB[r.t] = (drawnB[r.t] || 0) + 1; });
  const missingB = Object.keys(expectedB).filter(function (k) { return (drawnB[k] || 0) < expectedB[k]; });
  check(missingB.length === 0, 'every visible Boling county/prefecture dot has a drawn label' + (missingB.length ? ': missing ' + missingB.join('、') : ''));
  check(A.state._labelLayout && A.state._labelLayout.forced === 0, 'Boling labels were placed without forced overlaps');
  assertAllFit(recs1b, 'Boling');

  /* 2. 742: neighbour 突厥 is zoomed past its authored anchor near Bohai. */
  await A.setYear(742); await sleep(900);
  setViewAt(120.8, 40.8, 3.03); await sleep(250);
  const recs2 = captureLabels();
  const tu = recs2.filter(function (r) { return r.t === '突厥'; });
  check(tu.length === 1, 'the visible 突厥 territory contributes exactly one label');
  const tuHit = A.hitTest(tu[0].x, tu[0].y);
  check(!!tuHit && tuHit.kind === 'polity' && tuHit.feature && tuHit.feature.n === '突厥', '突厥 label sits inside its own visible, clickable territory near Bohai');
  check(recs2.some(function (r) { return r.t === '渤海' && A.hitTest(r.x, r.y) && A.hitTest(r.x, r.y).feature && A.hitTest(r.x, r.y).feature.n === '渤海'; }), '渤海 label sits inside 渤海 territory');
  assertAllFit(recs2, 'Bohai');

  return { ok: true, checks: checks, guanzhongExpected: expectedTotal, guanzhongDrawn: recs1.length };
})()
