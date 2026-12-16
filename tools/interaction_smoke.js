/*
 * Browser regression test for map interaction stability and hit accuracy.
 * Run through tools/cdp_run.js, e.g.:
 *   node tools/cdp_run.js . tools/interaction_smoke.js .build/interaction-smoke.png 8000 1440,900
 *
 * Covers the v1.14 fixes:
 *   - Escape in search/year input closes only that field, never the drill-down;
 *   - typing a year then clicking 跳转 (or leaving the field) commits it;
 *   - pointercancel / lostpointercapture abort a gesture instead of clicking;
 *   - stale hover/tooltips do not survive a year change;
 *   - double-click zooms without accidentally drilling two extra levels;
 *   - sea areas hidden by the Natural Earth clip are not hit-testable;
 *   - Ctrl+F remains a browser shortcut;
 *   - a failed map-data load rolls back to the last displayed year.
 */
(async function () {
  const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  await sleep(1200);
  const A = window.__atlas;
  if (!A) throw new Error('window.__atlas is not available');
  const checks = [];
  function check(ok, label) { checks.push((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) throw new Error('FAIL: ' + label); }
  async function waitFor(fn, ms) {
    const until = performance.now() + (ms || 2500);
    while (performance.now() < until) { if (fn()) return true; await sleep(30); }
    return !!fn();
  }
  const search = document.getElementById('searchInput');
  const yearInput = document.getElementById('yearInput');
  const yearGo = document.getElementById('yearGo');
  const canvas = document.getElementById('mapCanvas');
  function rect() { return canvas.getBoundingClientRect(); }
  function key(el, keyName, extra) {
    const ev = new KeyboardEvent('keydown', Object.assign({ key: keyName, bubbles: true, cancelable: true }, extra || {}));
    el.dispatchEvent(ev);
    return ev;
  }
  function pointer(type, px, py, id) {
    const r = rect();
    return new PointerEvent(type, {
      bubbles: true, cancelable: true, pointerId: id || 1, pointerType: 'mouse', button: 0,
      buttons: type === 'pointerup' || type === 'pointercancel' ? 0 : 1,
      clientX: r.left + px, clientY: r.top + py
    });
  }
  async function showYear(y, fit) {
    await A.setYear(y);
    if (fit) { A.fitCurrentPeriod(); await sleep(760); }
    else await sleep(100);
  }
  function region(name) {
    const n = A.frontier().find(function (x) { return x.kind === 'region' && x.n === name; });
    if (!n) throw new Error('region not in frontier: ' + name);
    return n;
  }
  function screenAnchor(n) {
    return A.screenOfLonLat(n.anchor[0], n.anchor[1]);
  }

  // 1-2. Escape in a field must not also trigger the global drill-up shortcut.
  await showYear(1420, true);
  const drill0 = A.state.drillPath.length;
  search.focus(); search.value = '天宝'; search.dispatchEvent(new Event('input', { bubbles: true }));
  key(search, 'Escape'); await sleep(80);
  check(A.state.drillPath.length === drill0, 'Escape in search closes only the search box');
  check(document.getElementById('searchResults').hidden, 'search results are hidden after Escape');

  await showYear(1420, true);
  yearInput.focus(); yearInput.value = '742';
  key(yearInput, 'Escape'); await sleep(80);
  check(A.state.drillPath.length === drill0, 'Escape in the year field does not collapse the drill path');
  check(yearInput.value === '1420', 'Escape restores the displayed year');

  // 3. Typing then clicking 跳转 must commit the typed year, not blur-reset it.
  await showYear(1755, false);
  yearInput.focus(); yearInput.value = '742';
  yearGo.dispatchEvent(pointer('pointerdown', 600, 860, 1));
  yearGo.focus(); yearGo.click();
  check(await waitFor(function () { return A.state.year === 742; }), 'clicking 跳转 commits the typed year 742');
  check(A.state.periodId === 'tang', 'the period follows the committed year');

  // 4. A valid changed year also commits when focus simply leaves the field.
  await showYear(742, false);
  yearInput.focus(); yearInput.value = '1755'; yearInput.blur();
  check(await waitFor(function () { return A.state.year === 1755; }), 'blurring a valid changed year commits it');

  // 5. pointercancel / lostpointercapture are aborted gestures, never taps.
  await showYear(1420, true);
  const sd = region('山东');
  let p = screenAnchor(sd);
  canvas.dispatchEvent(pointer('pointerdown', p[0], p[1], 7));
  canvas.dispatchEvent(pointer('pointercancel', p[0], p[1], 7));
  await sleep(400);
  check(A.state.drillPath.length === drill0, 'pointercancel does not expand a region');
  check(!A.state.drag, 'pointercancel ends the drag state');

  canvas.dispatchEvent(pointer('pointerdown', 300, 300, 8));
  canvas.dispatchEvent(new PointerEvent('lostpointercapture', { bubbles: true, pointerId: 8, pointerType: 'mouse' }));
  await sleep(40);
  check(!A.state.drag && !document.getElementById('mapStage').classList.contains('is-dragging'),
    'lostpointercapture releases the drag state');
  canvas.dispatchEvent(pointer('pointerup', 300, 300, 8));

  // 6. Hover/tooltip must not keep pointing at the previous year's feature.
  await showYear(1420, true);
  const sd2 = region('山东');
  p = screenAnchor(sd2);
  canvas.dispatchEvent(pointer('pointermove', p[0], p[1], 1));
  await sleep(120);
  check(!!A.state.hover && A.state.hover.kind === 'region', 'hovering a region creates a hit');
  await showYear(1755, false);
  check(!A.state.hover, 'a year change clears the previous hover target');
  check(document.getElementById('hoverTip').hidden, 'a year change hides the previous tooltip');

  // 7. Ctrl+F is the browser's find shortcut, not the map's fit shortcut.
  A.zoomBy(1.1);
  const scaleBefore = A.state.view.scale;
  const ctrlF = key(document.body, 'f', { ctrlKey: true });
  check(!ctrlF.defaultPrevented, 'Ctrl+F is not prevented by the map shortcut handler');
  await sleep(700);
  check(Math.abs(A.state.view.scale - scaleBefore) < 1e-9, 'Ctrl+F does not refit the map');

  // 8. A double-click must zoom without running two click drill-downs first.
  await showYear(1420, true);
  const sd3 = region('山东');
  p = screenAnchor(sd3);
  const drillBefore = A.state.drillPath.map(function (n) { return n.n; }).join('/');
  const zoomBefore = A.state.view.scale;
  canvas.dispatchEvent(pointer('pointerdown', p[0], p[1], 1));
  canvas.dispatchEvent(pointer('pointerup', p[0], p[1], 1));
  await sleep(40);
  canvas.dispatchEvent(pointer('pointerdown', p[0], p[1], 2));
  canvas.dispatchEvent(pointer('pointerup', p[0], p[1], 2));
  const r = rect();
  canvas.dispatchEvent(new MouseEvent('dblclick', {
    bubbles: true, cancelable: true, button: 0, clientX: r.left + p[0], clientY: r.top + p[1]
  }));
  await sleep(850);
  check(A.state.drillPath.map(function (n) { return n.n; }).join('/') === drillBefore,
    'double-click rolls back the single-click drill actions');
  check(A.state.view.scale > zoomBefore * 1.2, 'double-click still zooms in');

  // 9. Polygons are drawn through the land mask, so open water has no hit.
  await showYear(1911, false);
  A.fitEurasia(); await sleep(900);
  const sea = A.screenOfLonLat(113.5, 23);
  check(A.hitTest(sea[0], sea[1]) === null, 'open water is not clickable through a clipped polity polygon');
  const land = A.screenOfLonLat(100, 40);
  check(!!A.hitTest(land[0], land[1]), 'land remains clickable (sea check is not vacuous)');

  // 10. If a map-data script fails, roll back to the last displayed year and
  //     do not leave state.year pointing at an unloaded period.
  await showYear(1911, false);
  const head = document.head, origAppend = head.appendChild;
  const savedSanguo = window.AtlasData.polities.sanguo;
  let blocked = false;
  head.appendChild = function (node) {
    if (node && node.tagName === 'SCRIPT' && /\/data\/polities\/sanguo\.js$/.test(node.src || '')) {
      blocked = true;
      setTimeout(function () { if (typeof node.onerror === 'function') node.onerror(new Event('error')); }, 0);
      return node;
    }
    return origAppend.call(this, node);
  };
  try {
    delete window.AtlasData.polities.sanguo;
    await A.setYear(234);
    await sleep(150);
  } finally {
    head.appendChild = origAppend;
    if (savedSanguo) window.AtlasData.polities.sanguo = savedSanguo;
  }
  check(blocked, 'the failed-load probe actually intercepted the sanguo script');
  check(A.state.year === 1911 && A.state.periodId === 'qing',
    'a failed data load rolls state.year / period back to the displayed year');
  check(yearInput.value === '1911', 'the visible year field is restored after a failed load');

  return { ok: true, checks: checks };
})()
