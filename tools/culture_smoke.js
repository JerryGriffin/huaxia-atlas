/*
 * Browser smoke test for the per-phase cultural-sphere layer.
 *
 * Run through tools/cdp_run.js, e.g.:
 *   node tools/cdp_run.js . tools/culture_smoke.js .build/culture-smoke.png 8000 1440,900
 *
 * The test checks structure, full-territory merging without a High-Qing cap
 * (Ming Jiaozhi), far-neighbour exclusion, phase-specific members
 * (Song/Liao/Xia/Dali, Qing/Tibet), the temporary 1911 timeline cutoff, the
 * dormant PRC Taiwan geometry, and that toggling the layer does not break
 * the draw path.
 */
(async function () {
  const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  await sleep(1000);
  const A = window.__atlas;
  if (!A) throw new Error('window.__atlas is not available');
  const store = window.AtlasCulture || (window.AtlasCulture = {});
  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = function () { reject(new Error('无法载入：' + src)); };
      document.head.appendChild(s);
    });
  }
  // Culture geometry is now split per period; load all of them so this test
  // can still verify the 22-period record contract, including dormant PRC.
  await Promise.all(window.AtlasConfig.periods.filter(function (p) { return !store[p.id]; })
    .map(function (p) { return loadScript('data/culture/' + p.id + '.js'); }));

  const checks = [];
  function check(ok, label) { checks.push((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) throw new Error('FAIL: ' + label); }
  const FAR = ['日本', '朝鲜', '高丽', '百济', '新罗', '大越', '安南', '占城', '琉球', '流求', '天竺', '印度', '波斯',
    '大食', '俄罗斯', '莫卧儿', '暹罗', '缅甸', '真腊', '柬埔寨', '阿拉伯', '奥斯曼', '花剌子模', '马来', '大韩'];

  function inside(lon, lat, rings) {
    let hit = false;
    for (let r = 0; r < rings.length; r++) {
      const ring = rings[r];
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
        if (((yi > lat) !== (yj > lat)) && (lon < (xj - xi) * (lat - yi) / (yj - yi) + xi)) hit = !hit;
      }
    }
    return hit;
  }
  function contains(lon, lat, geom) {
    const polys = geom.t === 'Polygon' ? [geom.c] : geom.c;
    for (let i = 0; i < polys.length; i++) if (inside(lon, lat, polys[i])) return true;
    return false;
  }

  let records = 0;
  Object.keys(store).forEach(function (periodId) {
    Object.keys(store[periodId]).forEach(function (key) {
      const rec = store[periodId][key];
      if (!rec || !rec.g || !Array.isArray(rec.m) || !rec.m.length) throw new Error('bad culture record ' + periodId + ' ' + key);
      records++;
    });
  });
  check(Object.keys(store).length === 22, '22 periods have culture data (including dormant ones)');
  check(records === 233, '233 phase-level culture records exist');

  const YMAX = window.AtlasConfig.year.max;
  const samples = [
    [-1000, ['周王畿', '齐', '晋', '楚', '秦', '卫', '宋'], 'Western Zhou individual fiefs'],
    [-600, ['周王室', '晋', '齐', '楚', '秦', '吴', '越'], 'Spring and Autumn individual states'],
    [-450, ['秦', '晋', '齐', '楚', '燕', '越', '中山'], 'early Warring States states'],
    [649, ['唐', '安西都护府'], 'Tang 649 (foreign 中天竺 excluded)'],
    [742, ['唐', '吐蕃', '南诏', '安西都护府'], 'Tang + Tibet + Nanzhao + Anxi'],
    [1078, ['宋', '辽', '西夏', '大理'], 'Song + Liao + Western Xia + Dali'],
    [1420, ['明', '奴儿干都司', '交趾布政司', '哈密卫'], 'Ming + Jiaozhi/Nurgan/Hami'],
    [1755, ['清', '西藏（驻藏大臣）'], 'High Qing + Tibet protectorate'],
    [1760, ['清'], 'High Qing unified'],
    [1899, ['清', '台湾（日占）', '胶州湾（德租）'], 'late Qing + Taiwan/leased territories']
  ];
  if (YMAX >= 1937) samples.push([1937, ['中华民国', '伪满洲国', '台湾（日占）', '外蒙古（自治 · 苏控）'], 'ROC + Manchuria/Taiwan/Outer Mongolia']);
  if (YMAX >= 2026) samples.push([2026, ['中华人民共和国'], 'PRC']);

  for (let i = 0; i < samples.length; i++) {
    const y = samples[i][0], need = samples[i][1], label = samples[i][2];
    await A.setYear(y); await sleep(80);
    const phase = A.state.phase;
    if (!phase || !phase.cul) throw new Error('no culture geometry at year ' + y);
    const members = phase.culMembers || [];
    const missing = need.filter(function (n) { return members.indexOf(n) === -1; });
    check(missing.length === 0, label + ': culture members include ' + need.join(' / '));
    check(!members.some(function (n) { return FAR.some(function (f) { return n.indexOf(f) !== -1; }); }),
      label + ': no far-neighbour member in culture sphere');
  }

  // Full territory must survive outside the former High-Qing mask: Jiaozhi
  // (northern Vietnam under Ming administration) contains Hanoi.
  await A.setYear(1420); await sleep(80);
  const mingCul = A.state.phase.cul && A.state.phase.cul.g;
  check(!!mingCul && contains(105.85, 21.03, mingCul), 'full territory: Ming cultural sphere includes Jiaozhi/Hanoi');

  // Hole-repair patches: previously blank western Sichuan (220/230), northern
  // Xinjiang (230) and the Hami corridor (1420) must belong to a visible polity.
  function hasFeatureAt(phase, name, lon, lat) {
    const f = phase.po.find(function (x) { return x.n === name; });
    return !!(f && f.g && contains(lon, lat, f.g));
  }
  await A.setYear(220); await sleep(80);
  check(hasFeatureAt(A.state.phase, '刘备', 102, 32), 'gap repair 220: Liu Bei covers the former western Sichuan blank');
  await A.setYear(230); await sleep(80);
  check(hasFeatureAt(A.state.phase, '蜀汉', 102, 32), 'gap repair 230: Shu Han covers the same western Sichuan area');
  check(hasFeatureAt(A.state.phase, '西域长史府', 90, 44.5), 'gap repair 230: Protectorate of the Western Regions covers the northern Xinjiang pocket');
  await A.setYear(1420); await sleep(80);
  check(hasFeatureAt(A.state.phase, '哈密卫', 91, 40), 'gap repair 1420: Hami Guard covers the corridor pocket near 91E/40N');

  // Pre-Qin phases must use individual state polygons and standard period
  // wording, not the retired single-blob / “战国前夜” version.
  await A.setYear(-600); await sleep(80);
  check(A.state.period.id === 'chunqiu' && A.state.phase.po.length >= 20, 'Spring and Autumn phase has individual state features');
  check(A.state.phase.po.some(function (f) { return f.r === 'vassal' && f.n === '晋'; }), 'Spring and Autumn marks vassal polities with the vassal role');
  await A.setYear(-450); await sleep(80);
  check(A.state.period.id === 'zhanguo' && A.state.phase.po.some(function (f) { return f.n === '晋'; }), 'early Warring States phase still shows Jin');
  check(!/战国前夜/.test(A.state.phase.cap), 'pre-Qin captions do not use 战国前夜');
  check(A.state.phase.places.some(function (p) { return p.n === '雍'; }), 'early Warring States phase uses its period-appropriate Qin capital');

  // Moving off and on again must not throw and must keep the culture feature.
  const layerBox = document.querySelector('input[data-layer="culture"]');
  check(!!layerBox, 'culture layer toggle exists');
  layerBox.checked = false; layerBox.dispatchEvent(new Event('change', { bubbles: true })); await sleep(80);
  layerBox.checked = true; layerBox.dispatchEvent(new Event('change', { bubbles: true })); await sleep(80);
  await A.setYear(1760); await sleep(80);
  check(!!A.state.phase.cul, 'culture geometry survives layer toggling');

  // Temporary timeline cutoff: post-1911 periods stay defined in config/data
  // for later restoration but are not rendered or reachable in this build.
  if (YMAX < 2026) {
    const active = window.AtlasConfig.periods.filter(function (p) { return p.from <= YMAX; }).length;
    check(document.querySelectorAll('.period-card').length === active, 'timeline rail shows only the ' + active + ' pre-cutoff periods');
    check(!document.querySelector('.period-card[data-id="roc"]') && !document.querySelector('.period-card[data-id="prc"]'),
      'ROC and PRC cards are hidden at the ' + YMAX + ' cutoff');
    check(window.AtlasConfig.periods.length === 22, 'all 22 period definitions remain in config for restoration');
    await A.setYear(2026); await sleep(80);
    check(A.state.year === YMAX && A.state.period.id === 'qing', 'years beyond the cutoff clamp to ' + YMAX);
    check(A.state.phase && A.state.phase.key === 's_qing_g', 'the clamped year displays the 1911 Qing phase');
  }

  // Dormant PRC culture data must still include Taiwan if the cutoff is
  // restored to 2026 later.
  const prc = store.prc[Object.keys(store.prc)[0]];
  check(contains(120.9, 23.7, prc.g), 'dormant PRC cultural sphere still includes Taiwan');

  return { ok: true, yearMax: YMAX, records: records, checks: checks };
})()
