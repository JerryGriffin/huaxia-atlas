/*
 * Browser smoke test for the unified polity colour scheme.
 *
 * Run through tools/cdp_run.js, e.g.:
 *   node tools/cdp_run.js . tools/style_smoke.js .build/style-smoke.png 8000 1440,900
 *
 * Checks: one stable colour per major regime across phases/periods, Ming
 * protectorates inheriting the Ming base colour and getting lighter with
 * weaker control, and Ming xuanwei / tusi prefecture cells rendered as light
 * jimi patches.  The actual rendering is also exercised by drawing the map.
 */
(async function () {
  const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  await sleep(1000);
  const A = window.__atlas;
  if (!A) throw new Error('window.__atlas is not available');
  const C = window.AtlasColors;
  if (!C) throw new Error('data/colors.js was not loaded');
  const checks = [];
  function check(ok, label) { checks.push((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) throw new Error('FAIL: ' + label); }
  function find(phase, role, name) {
    return phase.po.filter(function (f) { return f.r === role && f.n === name; })[0] || null;
  }
  function rgb(hex) {
    const h = String(hex || '').replace('#', '');
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  function luminance(hex) {
    const c = rgb(hex);
    return (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
  }
  async function go(y) { await A.setYear(y); await sleep(100); return A.state; }

  // 1. Ming / 1420: one base colour, control-strength tiers and Ming xuanwei.
  let st = await go(1420);
  const ming = find(st.phase, 'main', '明');
  check(ming && ming._baseColor === C.regimes.ming, 'Ming uses the canonical Ming colour');
  const nurgan = find(st.phase, 'protectorate', '奴儿干都司');
  const jiaozhi = find(st.phase, 'protectorate', '交趾布政司');
  const hami = find(st.phase, 'protectorate', '哈密卫');
  check(nurgan && nurgan._baseColor === ming._baseColor, 'Nurgan inherits the Ming base colour');
  check(jiaozhi && jiaozhi._baseColor === ming._baseColor, 'Jiaozhi inherits the Ming base colour');
  check(hami && hami._baseColor === ming._baseColor, 'Hami inherits the Ming base colour');
  check(jiaozhi._controlLevel === 'high' && hami._controlLevel === 'medium' && nurgan._controlLevel === 'loose',
    'Jiaozhi / Hami / Nurgan have high / medium / loose control tiers');
  const lMain = luminance(ming._fillColor), lHigh = luminance(jiaozhi._fillColor),
    lMed = luminance(hami._fillColor), lLoose = luminance(nurgan._fillColor);
  check(lMain < lHigh && lHigh < lMed && lMed < lLoose,
    'protectorate fills get progressively lighter as control weakens');

  const xuanwei = ['永宁宣慰司', '播州宣慰司', '顺元宣慰司', '车里宣慰司', '永顺军民宣慰司', '保靖州军民宣慰司', '麓川平缅司'];
  xuanwei.forEach(function (n) {
    const info = A.colorInfoForPref(n);
    check(!!info, 'Ming xuanwei cell exists: ' + n);
    check(info.jimi && info.level === 'medium', n + ' is classified as a medium-control jimi cell');
    check(info.base === C.regimes.ming, n + ' uses the Ming base colour, not a random regime colour');
  });
  const anfu = A.colorInfoForPref('黎州安抚司');
  check(anfu && anfu.jimi && anfu.level === 'loose', 'Ming anfu office is a loose-control jimi cell');
  const zhangguan = A.colorInfoForPref('干崖长官司');
  check(zhangguan && zhangguan.jimi && zhangguan.level === 'loose', 'Ming zhangguan office is a loose-control jimi cell');
  ['者乐甸司', '马龙他郎甸司', '大侯司', '孟琏司', '上林长官司', '安隆长官司'].forEach(function (n) {
    const info = A.colorInfoForPref(n);
    check(info && info.jimi && info.level === 'loose' && info.base === C.regimes.ming,
      n + ' (zhangguan office) is a loose-control Ming jimi cell');
  });
  const lujiang = A.colorInfoForPref('潞江安抚司');
  check(lujiang && lujiang.jimi && lujiang.level === 'loose', 'Lujiang anfu office is a loose-control jimi cell');
  const chengdu = A.colorInfoForPref('成都府');
  check(chengdu && !chengdu.jimi && chengdu.base === C.regimes.ming, 'ordinary Ming prefecture stays in the Ming colour family');
  // The live map now paints the hierarchy frontier.  Its child fills must obey
  // the same regime colour and jimi lightening rules as the legacy cell path.
  xuanwei.forEach(function (n) {
    const hv = A.hierColorForPref(n);
    check(hv && hv.jimi === 'medium' && luminance(hv.fill) > luminance(ming._fillColor),
      n + ' stays a light medium-control unit in the hierarchy view');
  });
  const hMc = A.hierColorForPref('成都府');
  const hBozhou = A.hierColorForPref('播州宣慰司');
  check(hMc && !hMc.jimi && luminance(hMc.fill) < luminance(hBozhou.fill),
    'ordinary Ming prefecture stays darker than its xuanwei neighbour in the hierarchy view');
  const swatch = document.getElementById('legendRegimeSwatch');
  const jimiSwatch = document.getElementById('legendJimiSwatch');
  check(!!swatch && !!jimiSwatch, 'legend has dynamic regime and jimi swatches');
  check(swatch.style.background.replace(/\s/g, '').indexOf(rgb(C.regimes.ming).join(',')) !== -1, 'legend regime swatch follows the current main colour');
  const mingCard = document.querySelector('.regime-card');
  check(mingCard && mingCard.style.getPropertyValue('--rc').toLowerCase() === C.regimes.ming.toLowerCase(),
    'right-hand regime card uses the same Ming colour as the map');

  // 2. The same identity keeps one colour across periods/phases.
  await go(1078);
  check(find(A.state.phase, 'main', '宋')._baseColor === C.regimes.song, 'Northern Song uses the Song colour');
  await go(1140);
  check(find(A.state.phase, 'main', '南宋')._baseColor === C.regimes.song, 'Southern Song reuses the same Song colour');
  await go(1617);
  check(find(A.state.phase, 'rival', '后金')._baseColor === C.regimes.qing, 'Later Jin uses the Qing colour');
  await go(1637);
  check(find(A.state.phase, 'rival', '清')._baseColor === C.regimes.qing, 'pre-1644 Qing reuses the Qing colour');
  await go(1755);
  check(find(A.state.phase, 'main', '清')._baseColor === C.regimes.qing, 'Qing uses the same Qing colour');
  check(document.querySelector('.regime-card').style.getPropertyValue('--rc').toLowerCase() === C.regimes.qing.toLowerCase(),
    'Qing regime card matches the Qing map colour');
  await go(1300);
  check(find(A.state.phase, 'main', '元')._baseColor === C.regimes.yuan, 'Yuan uses the Yuan colour');
  await go(1368);
  check(find(A.state.phase, 'rival', '北元')._baseColor === C.regimes.yuan, 'Northern Yuan reuses the Yuan colour');
  await go(-205);
  check(find(A.state.phase, 'main', '汉')._baseColor === C.regimes.han, 'Han uses the Han colour');
  await go(140);
  check(find(A.state.phase, 'main', '东汉')._baseColor === C.regimes.han, 'Eastern Han reuses the Han colour');
  await go(920);
  const houliang = find(A.state.phase, 'main', '后梁');
  const houliangCard = Array.prototype.slice.call(document.querySelectorAll('.regime-card')).filter(function (c) {
    return c.querySelector('.regime-name').textContent === '后梁';
  })[0];
  check(houliang && houliangCard && houliangCard.style.getPropertyValue('--rc').toLowerCase() === houliang._baseColor.toLowerCase(),
    'a Wudai main regime card reuses the same colour as its map polygon');
  await go(190);
  const lateMains = A.state.phase.po.filter(function (f) { return f.r === 'main'; });
  check(new Set(lateMains.map(function (f) { return f._baseColor; })).size > 1,
    'late-Han main warlords do not collapse onto one colour');
  check(find(A.state.phase, 'main', '曹操')._baseColor === C.regimes.wei,
    'Cao Cao keeps the Wei colour; a multi-main phase is not painted with the first main colour only');

  // 3. Draw the final state to make sure the colour path does not throw.
  await A.setYear(1420); await sleep(100);
  A.draw();
  return { ok: true, checks: checks };
})()
