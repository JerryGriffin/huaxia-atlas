/* =========================================================
   禹迹 · 华夏历代舆图  —  application
   ========================================================= */
(function () {
  'use strict';

  const CFG = window.AtlasConfig;
  const NSCOPE = window.AtlasNeighborScope || null;
  const GEO = window.AtlasGeo;
  const RUL = window.AtlasRulers;
  const CULTURE = window.AtlasCulture = window.AtlasCulture || {};
  const DATA = window.AtlasData = window.AtlasData || {};
  DATA.polities = DATA.polities || {};
  DATA.counties = DATA.counties || {};
  DATA.countyMeta = DATA.countyMeta || {};
  DATA.annualIndex = DATA.annualIndex || null;
  DATA.annualChunks = DATA.annualChunks || {};
  DATA.hartwellFills = DATA.hartwellFills || {};
  DATA.annualSlices = DATA.annualSlices || null;
  DATA.parcels1911 = DATA.parcels1911 || null;
  const $ = function (sel, root) { return (root || document).querySelector(sel); };
  const $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  const YMIN = CFG.year.min, YMAX = CFG.year.max;
  const BCE_COUNT = -YMIN;
  const AXIS_COUNT = YMAX - YMIN;
  const AXIS_MAX = AXIS_COUNT - 1;
  const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isMobile = function () { return window.matchMedia('(max-width: 960px)').matches; };

  const FOCUS = {
    xizhou: -1000, chunqiu: -632, zhanguo: -260, qin: -221, chuhan: -205, xihan: -141, xin: 23, donghan: 140,
    sanguo: 234, xijin: 280, dongjin: 383, nanbei: 500, sui: 589, tang: 742, wudai: 940, beisong: 1078,
    nansong: 1140, yuan: 1300, ming: 1420, qing: 1755, roc: 1937, prc: 2026
  };
  const HEADINGS = {
    xizhou: '西周', chunqiu: '春秋', zhanguo: '战国', qin: '秦朝', chuhan: '楚汉', xihan: '西汉', xin: '新朝',
    donghan: '东汉', sanguo: '三国', xijin: '西晋', dongjin: '东晋十六国', nanbei: '南北朝', sui: '隋朝', tang: '唐朝',
    wudai: '五代十国', beisong: '北宋', nansong: '南宋', yuan: '元朝', ming: '明朝', qing: '清朝', roc: '中华民国', prc: '中华人民共和国'
  };
  const LEAD = {
    xizhou: ['zhou'], chunqiu: ['zhou'], zhanguo: ['qin', 'zhou'], qin: ['qin'], chuhan: ['xihan', 'xichu'], xihan: ['xihan'],
    xin: ['xin', 'gengshi'], donghan: ['donghan'], sanguo: ['wei', 'shu', 'wu'], xijin: ['xijin'], dongjin: ['dongjin'],
    nanbei: ['liu_song', 'nanqi', 'nanliang', 'nanchen'], sui: ['sui'], tang: ['tang', 'wu_zhou'],
    wudai: ['houliang', 'houtang', 'houjin', 'houhan', 'houzhou'], beisong: ['beisong'], nansong: ['nansong'], yuan: ['yuan'],
    ming: ['ming'], qing: ['qing'], roc: ['roc'], prc: ['prc']
  };
  const ROLE_LABELS = { main: '王朝', vassal: '诸侯国', rival: '并立政权', protectorate: '羁縻 · 都护', neighbor: '周边政权' };
  const KIND_LABELS = { dynasty: '王朝', kingdom: '并立政权', republic: '共和政权', puppet: '傀儡政权' };
  const EAST_BOUNDS = [72, 8, 143, 54];
  const EURASIA_BOUNDS = [-32, -15, 191, 86];
  const ERA_BAND_BASE_TICKS = [[-1000, '前1000年'], [-500, '前500年'], [1, '公元元年'], [500, '500'], [1000, '1000'], [1500, '1500'], [2000, '2000']];

  CFG.periods.forEach(function (p) { if (p.focus === undefined) p.focus = FOCUS[p.id] || p.from; });
  const ALL_PERIODS = CFG.periods.slice().sort(function (a, b) { return a.from - b.from; });
  // The timeline end is controlled by CFG.year.max.  Periods starting after
  // the cutoff stay in config/data for later restoration but are not active.
  const PERIODS = ALL_PERIODS.filter(function (p) { return p.from <= YMAX; });
  const PERIOD_BY_ID = {};
  PERIODS.forEach(function (p) { PERIOD_BY_ID[p.id] = p; });

  const state = {
    year: CFG.year.initial, periodId: null, period: null, periodData: null, phase: null,
    countyKey: undefined, countyData: null, countyMeta: null,
    activeRegimes: [], primary: null, hover: null, selected: null,
    // CK3-style hierarchical drill-down: drillPath holds the expanded
    // ancestors from the top-level polity down to the deepest expanded unit.
    // Only frontier units are painted/clickable; nothing below them is shown
    // until the user clicks to expand.
    drillPath: [], hierarchy: null, hierView: null,
    dragging: false, playing: false, speed: 1, reqSeq: 0, playPos: 0, playRaf: 0, playLast: 0,
    layers: { culture: true, counties: true, prefectures: true, neighbors: true, rivers: true },
    view: { cx: 0, cy: 0, scale: 0 }, viewW: 0, viewH: 0, dpr: 1, refScale: 1, minScale: 0, fitTarget: null, autoView: true,
    anim: null, w: 0, h: 0, drag: null, pointer: { x: 0, y: 0 }, pointerInside: false,
    hoverRaf: 0, drawRaf: 0, clickHistory: [],
    // Last successfully displayed year/period.  A failed data load rolls back
    // to these instead of leaving state.year pointing at an unloaded map.
    shownYear: null, shownPeriod: null,
    geoPrepared: false, loaded: false
  };
  let dom = {};
  let searchIndex = [], searchView = [], searchSel = -1, aboutReturnFocus = null;

  /* ---------------- date helpers ---------------- */
  const CN_DIGITS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
  function chineseNumber(n) {
    n = Math.round(Number(n) || 0);
    if (n <= 0) return String(n);
    if (n <= 10) return n === 10 ? '十' : CN_DIGITS[n];
    if (n < 20) return '十' + CN_DIGITS[n - 10];
    if (n < 100) { const t = Math.floor(n / 10), o = n % 10; return CN_DIGITS[t] + '十' + (o ? CN_DIGITS[o] : ''); }
    return String(n);
  }
  function yearToAxis(y) { return y < 0 ? y - YMIN : (y - YMIN - 1); }
  function axisToYear(a) { return a < BCE_COUNT ? a + YMIN : a + YMIN + 1; }
  function axisPct(y) { return Math.max(0, Math.min(100, (yearToAxis(y) / AXIS_MAX) * 100)); }
  function eraUnit(era, y) { return (era.n === '天宝' && y < 744) ? '年' : era.u; }
  function eraOrdinalText(n) { return n === 1 ? '元' : chineseNumber(n); }
  function eraDisplay(era, y) { return era.n + eraOrdinalText(y - era.s + 1) + eraUnit(era, y); }
  function formatYear(y) { return y < 0 ? '前' + Math.abs(y) : String(y); }
  function formatYearCN(y) { return y < 0 ? '公元前 ' + Math.abs(y) + ' 年' : '公元 ' + y + ' 年'; }
  function formatYearRange(a, b) { return a === b ? formatYear(a) : formatYear(a) + '—' + formatYear(b); }
  function periodRangeLabel(p) { return formatYearRange(p.from, p.to); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function escapeHtml(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function periodForYear(y) {
    let found = null;
    for (let i = 0; i < PERIODS.length; i++) { const p = PERIODS[i]; if (y >= p.from && y <= p.to) found = p; }
    return found || (y < YMIN ? PERIODS[0] : PERIODS[PERIODS.length - 1]);
  }
  function parseYearInput(raw) {
    let s = String(raw == null ? '' : raw).trim().replace(/[\s年]/g, '');
    if (!s) return null;
    let sign = 1;
    if (/^(公元前|西元前|前|bc|bce)/i.test(s)) { sign = -1; s = s.replace(/^(公元前|西元前|前|bc|bce)/i, ''); }
    else if (/^(公元|西元|ad|ce)/i.test(s)) { s = s.replace(/^(公元|西元|ad|ce)/i, ''); }
    if (/^[-−]/.test(s)) { sign = -sign; s = s.slice(1); }
    if (!/^\d{1,4}$/.test(s)) return null;
    const n = parseInt(s, 10);
    if (!n) return null;
    const y = sign * n;
    if (y < YMIN || y > YMAX) return null;
    return y;
  }
  // Read and normalize the year field.  Also accepts typographic minus/dash
  // characters typed through some mobile keyboards.
  function parseYearField() {
    if (!dom.yearInput) return null;
    let y = parseYearInput(dom.yearInput.value);
    if (y === null) y = parseYearInput(String(dom.yearInput.value).replace(/[−—–]/g, '-'));
    return y;
  }
  function hexToRgb(hex) {
    if (!hex || typeof hex !== 'string') return [150, 120, 70];
    let h = hex.replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    const n = parseInt(h, 16);
    if (Number.isNaN(n)) return [150, 120, 70];
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgba(hex, a) { const c = hexToRgb(hex); return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }
  const PALETTE = ['#5d7f7a', '#8a6a4f', '#7b6a92', '#9a7a45', '#5f7b55', '#93675d', '#4f6f8d', '#7f7d5e', '#8a5b78'];
  function fallbackColor(str) {
    let h = 0; for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
    return PALETTE[h % PALETTE.length];
  }

  /* ---------------- political colour scheme ---------------- */
  // data/colors.js is the single source of truth for regime colours.  Features
  // are colourised once per phase: main/rival features keep one stable colour
  // for their whole identity, while protectorates inherit their suzerain's
  // colour and are lightened according to the strength of control.
  const COLOR = window.AtlasColors || {};
  const COLOR_LEVELS = COLOR.levels || {};
  const COLOR_CONTROL_BY_NAME = COLOR.controlByName || {};
  const COLOR_CONTROL_RULES = COLOR.controlRules || [];
  const COLOR_JIMI_RULES = COLOR.jimiTitleRules || [];
  const COLOR_REGIMES = COLOR.regimes || {};
  const COLOR_IDENTITY = COLOR.identity || {};
  const COLOR_PAPER = COLOR.paper || '#f1e9d8';
  const colorTokenCache = Object.create(null);
  const NEUTRAL_CELL_COLOR = '#8e816c';

  function colorToken(periodId, name) {
    const key = periodId + '|' + name;
    return Object.prototype.hasOwnProperty.call(COLOR_IDENTITY, key) ? COLOR_IDENTITY[key] : key;
  }
  function colorForToken(token, fallback) {
    if (Object.prototype.hasOwnProperty.call(COLOR_REGIMES, token)) return COLOR_REGIMES[token];
    if (!colorTokenCache[token]) {
      colorTokenCache[token] = /^#[0-9a-fA-F]{6}$/.test(fallback || '') ? fallback : fallbackColor(token);
    }
    return colorTokenCache[token];
  }
  function mixHex(a, b, t) {
    const ca = hexToRgb(a), cb = hexToRgb(b);
    const f = clamp(Number(t) || 0, 0, 1);
    return '#' + [0, 1, 2].map(function (i) {
      return Math.round(ca[i] + (cb[i] - ca[i]) * f).toString(16).padStart(2, '0');
    }).join('');
  }
  function lightenRegimeColor(hex, amount) { return mixHex(hex, COLOR_PAPER, amount); }
  function controlLevelFor(f) {
    const name = f.n || '';
    if (Object.prototype.hasOwnProperty.call(COLOR_CONTROL_BY_NAME, name)) return COLOR_CONTROL_BY_NAME[name];
    const hay = name + ' ' + (f.k || '');
    for (let i = 0; i < COLOR_CONTROL_RULES.length; i++) {
      if (COLOR_CONTROL_RULES[i].re.test(hay)) return COLOR_CONTROL_RULES[i].level;
    }
    return 'medium';
  }
  function jimiLevelForCell(f) {
    const hay = (f.n || '') + ' ' + (f.k || '');
    for (let i = 0; i < COLOR_JIMI_RULES.length; i++) {
      if (COLOR_JIMI_RULES[i].re.test(hay)) return COLOR_JIMI_RULES[i].level;
    }
    return null;
  }
  function levelOrder(level) {
    const lv = COLOR_LEVELS[level];
    return lv && typeof lv.order === 'number' ? lv.order : 0;
  }
  function levelLighten(level) {
    const lv = COLOR_LEVELS[level];
    return lv && typeof lv.lighten === 'number' ? lv.lighten : 0.4;
  }
  function rulerCardColor(reg, phase) {
    const ids = COLOR.rulerIdentity || {};
    const token = reg && (ids[reg.id] || (reg.name && ids[reg.name]));
    if (token && COLOR_REGIMES[token]) return COLOR_REGIMES[token];
    // For regimes that do not need an explicit cross-period token, use the
    // colour of the same-named polity in the phase currently on the map.
    const byName = phase && phase._colorByName;
    if (byName && reg) {
      const fullBase = reg.full ? String(reg.full).replace(/[（(].*?[)）]/g, '').trim() : '';
      const keys = [reg.name, reg.full, fullBase];
      for (let i = 0; i < keys.length; i++) {
        if (keys[i] && byName[keys[i]]) return byName[keys[i]];
      }
    }
    return (reg && reg.color) || '#b8862b';
  }
  function colorizePhase(phase, period) {
    if (!phase || phase._colorized) return phase;
    const main = phase.po.filter(function (f) { return f.r === 'main'; })[0];
    const mainBase = main
      ? colorForToken(colorToken(period.id, main.n), main.t || period.tint)
      : (period.tint || '#b8862b');
    phase._mainColor = mainBase;
    phase.po.forEach(function (f) {
      const role = f.r || 'neighbor';
      if (role === 'neighbor') return;
      if (role === 'protectorate') {
        f._colorToken = 'suzerain:' + (main ? main.n : period.id);
        f._baseColor = mainBase;
        f._controlLevel = controlLevelFor(f);
        f._fillColor = lightenRegimeColor(mainBase, levelLighten(f._controlLevel));
        f._jimi = true;
      } else {
        f._colorToken = colorToken(period.id, f.n);
        f._baseColor = colorForToken(f._colorToken, f.t || fallbackColor(f.n || ''));
        f._controlLevel = 'direct';
        f._fillColor = f._baseColor;
        f._jimi = false;
      }
    });
    phase._colorByName = Object.create(null);
    phase.po.forEach(function (f) {
      if (f._baseColor && !phase._colorByName[f.n]) phase._colorByName[f.n] = f._baseColor;
    });
    phase._colorized = true;
    return phase;
  }
  function polityPaint(f, period) {
    const role = f.r || 'neighbor';
    const base = f._baseColor || f.t || period.tint || '#b8862b';
    if (role === 'neighbor') {
      return { fill: 'rgba(124,137,121,1)', alpha: period.id === 'prc' ? 0.27 : 0.24, stroke: 'rgba(49,59,53,.23)', lw: 0.8, dash: null };
    }
    if (role === 'protectorate') {
      return {
        fill: f._fillColor || lightenRegimeColor(base, levelLighten(f._controlLevel || 'medium')),
        alpha: 0.88, stroke: rgba(base, 0.55), lw: 1.0, dash: [4, 3]
      };
    }
    if (role === 'vassal') {
      return { fill: base, alpha: 0.7, stroke: 'rgba(38,44,38,.58)', lw: 1.15, dash: null };
    }
    if (role === 'rival') {
      return { fill: base, alpha: 0.73, stroke: 'rgba(38,44,38,.52)', lw: 1.15, dash: null };
    }
    return { fill: base, alpha: period.id === 'prc' ? 0.58 : 0.84, stroke: 'rgba(31,39,33,.62)', lw: 1.35, dash: null };
  }

  /* ---------------- projection ---------------- */
  // Equal Earth, centred on the middle of Europe+Asia.  The previous Albers
  // conic was tuned for China (central meridian 105E); once the basemap spans
  // Europe to Chukotka, it rotated and squeezed Europe badly.  Equal Earth is
  // equal-area, keeps both ends of Eurasia recognisable, and still looks normal
  // for the China-focused views.  The inverse is solved numerically (only used
  // for hover/hit-testing and the scale bar).
  const D2R = Math.PI / 180;
  const R2D = 180 / Math.PI;
  const EE = (function () {
    return {
      lon0: 80 * D2R,
      A1: 1.340264, A2: -0.081106, A3: 0.000893, A4: 0.003796,
      m: Math.sqrt(3) / 2
    };
  })();
  function project(lon, lat) {
    const phi = clamp(lat, -90, 90) * D2R;
    let lam = lon * D2R - EE.lon0;
    lam = ((lam + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
    const th = Math.asin(clamp(EE.m * Math.sin(phi), -1, 1));
    const th2 = th * th, th6 = th2 * th2 * th2;
    const x = 2 * Math.sqrt(3) * lam * Math.cos(th) /
      (3 * (EE.A1 + 3 * EE.A2 * th2 + th6 * (7 * EE.A3 + 9 * EE.A4 * th2)));
    const y = th * (EE.A1 + EE.A2 * th2 + th6 * (EE.A3 + EE.A4 * th2));
    return [x, y];
  }
  function unproject(x, y) {
    // Invert y(theta) by bisection then Newton, both cheap and stable.
    const fy = function (t) {
      const t2 = t * t, t6 = t2 * t2 * t2;
      return t * (EE.A1 + EE.A2 * t2 + t6 * (EE.A3 + EE.A4 * t2));
    };
    let lo = -Math.PI / 3, hi = Math.PI / 3, th = 0;
    for (let i = 0; i < 24; i++) {
      th = (lo + hi) / 2;
      if (fy(th) < y) lo = th; else hi = th;
    }
    const th2 = th * th, th6 = th2 * th2 * th2;
    const cos = Math.max(1e-9, Math.cos(th));
    const lam = x * 3 * (EE.A1 + 3 * EE.A2 * th2 + th6 * (7 * EE.A3 + 9 * EE.A4 * th2)) /
      (2 * Math.sqrt(3) * cos);
    const lat = Math.asin(clamp((2 * Math.sin(th)) / Math.sqrt(3), -1, 1));
    // Keep longitude continuous around the central meridian.  Wrapping here
    // would turn Chukotka's 180–191°E back into −180…−169°, so hover/click
    // tests could not match the unwrapped eastern basemap and labels.
    return [(EE.lon0 + lam) * R2D, lat * R2D];
  }
  function projectedBounds(b) {
    const w = b[0], s = b[1], e = b[2], n = b[3];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    function add(lon, lat) { const p = project(lon, lat); if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
    const steps = 12;
    for (let i = 0; i <= steps; i++) {
      const lon = w + (e - w) * i / steps, lat = s + (n - s) * i / steps;
      add(lon, s); add(lon, n); add(w, lat); add(e, lat);
    }
    return [x0, y0, x1, y1];
  }
  function computeFit(bounds, padding, w, h) {
    const b = projectedBounds(bounds);
    const availW = Math.max(60, w - padding * 2), availH = Math.max(60, h - padding * 2);
    const scale = Math.min(availW / Math.max(1e-5, b[2] - b[0]), availH / Math.max(1e-5, b[3] - b[1]));
    return { cx: (b[0] + b[2]) / 2, cy: (b[1] + b[3]) / 2, scale: scale };
  }

  /* ---------------- geometry preparation ---------------- */
  function boundsOfPoints(pts) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < pts.length; i++) { const p = pts[i]; if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
    return [x0, y0, x1, y1];
  }
  function polygonArea(d) {
    let s = 0; for (let i = 0; i < d.length; i++) { const a = d[i], b = d[(i + 1) % d.length]; s += a[0] * b[1] - b[0] * a[1]; }
    return Math.abs(s) / 2;
  }
  function featureGeometryOf(f, g) {
    let polys = [];
    if (Array.isArray(g)) {
      polys = g.map(function (ring) { return [ring]; });
    } else if (g) {
      if (g.t === 'Polygon') polys = [g.c];
      else if (g.t === 'MultiPolygon') polys = g.c;
    }
    const P = [];
    // Per-polygon and per-ring bounds (lon/lat and projected).  A coastline
    // polity or a 1911 parcel is often a MultiPolygon with dozens of island /
    // enclave rings; hit tests, hierarchy containment and label placement can
    // reject whole parts in O(1) before the O(vertices) ray-cast instead of
    // re-scanning every ring for every candidate point.
    const pbl = [], pbp = [], rbl = [], rbp = [];
    let bl = [Infinity, Infinity, -Infinity, -Infinity];
    let bp = [Infinity, Infinity, -Infinity, -Infinity];
    let areaLon = 0, maxSeg = 0;
    for (let pi = 0; pi < polys.length; pi++) {
      const poly = polys[pi], pp = [];
      const polyBl = [Infinity, Infinity, -Infinity, -Infinity];
      const polyBp = [Infinity, Infinity, -Infinity, -Infinity];
      const ringBl = [], ringBp = [];
      for (let ri = 0; ri < poly.length; ri++) {
        const ring = poly[ri], rr = [];
        const rL = [Infinity, Infinity, -Infinity, -Infinity];
        const rP = [Infinity, Infinity, -Infinity, -Infinity];
        for (let k = 0; k < ring.length; k++) {
          const pt = ring[k], lon = pt[0], lat = pt[1];
          if (lon < rL[0]) rL[0] = lon; if (lon > rL[2]) rL[2] = lon; if (lat < rL[1]) rL[1] = lat; if (lat > rL[3]) rL[3] = lat;
          if (lon < bl[0]) bl[0] = lon; if (lon > bl[2]) bl[2] = lon; if (lat < bl[1]) bl[1] = lat; if (lat > bl[3]) bl[3] = lat;
          if (lon < polyBl[0]) polyBl[0] = lon; if (lon > polyBl[2]) polyBl[2] = lon; if (lat < polyBl[1]) polyBl[1] = lat; if (lat > polyBl[3]) polyBl[3] = lat;
          const q = project(lon, lat);
          if (q[0] < rP[0]) rP[0] = q[0]; if (q[0] > rP[2]) rP[2] = q[0]; if (q[1] < rP[1]) rP[1] = q[1]; if (q[1] > rP[3]) rP[3] = q[1];
          if (q[0] < bp[0]) bp[0] = q[0]; if (q[0] > bp[2]) bp[2] = q[0]; if (q[1] < bp[1]) bp[1] = q[1]; if (q[1] > bp[3]) bp[3] = q[1];
          if (q[0] < polyBp[0]) polyBp[0] = q[0]; if (q[0] > polyBp[2]) polyBp[2] = q[0]; if (q[1] < polyBp[1]) polyBp[1] = q[1]; if (q[1] > polyBp[3]) polyBp[3] = q[1];
          if (k > 0) {
            const dx = ring[k][0] - ring[k - 1][0], dy = ring[k][1] - ring[k - 1][1];
            const seg = Math.hypot(dx, dy);
            if (seg > maxSeg) maxSeg = seg;
          }
          rr.push(q);
        }
        if (ri === 0) areaLon += polygonArea(ring);
        pp.push(rr);
        ringBl.push(rL); ringBp.push(rP);
      }
      P.push(pp);
      pbl.push(polyBl); pbp.push(polyBp);
      rbl.push(ringBl); rbp.push(ringBp);
    }
    return { polys: polys, P: P, bl: bl, bp: bp, pbl: pbl, pbp: pbp, rbl: rbl, rbp: rbp, area: areaLon, maxSeg: maxSeg };
  }
  function adoptFeatureGeometry(f, d) {
    f._polysLon = d.polys; f._polysP = d.P; f._bl = d.bl; f._bp = d.bp;
    f._pbl = d.pbl; f._pbp = d.pbp; f._rbl = d.rbl; f._rbp = d.rbp;
    f._area = d.area; f._maxSeg = d.maxSeg;
  }
  function prepareFeature(f) {
    if (!f || f._prepared) return f;
    let anchor = f.a || f.c || f.xy;
    if (f.g) {
      // 1911 parcels carry a dense, topology-clean 20% copy in `gd`; the base
      // 5% copy is kept for overview frames.  Both are prepared once here and
      // swapped without rebuilding the hierarchy when the zoom level crosses
      // PARCEL_DETAIL_MIN_ZOOM.
      f._geomBase = featureGeometryOf(f, f.g);
      if (f.gd) f._geomDetail = featureGeometryOf(f, f.gd);
      adoptFeatureGeometry(f, f._geomBase);
      if (!anchor && isFinite(f._bl[0])) {
        anchor = [(f._bl[0] + f._bl[2]) / 2, (f._bl[1] + f._bl[3]) / 2];
      }
    } else {
      // Point-only historical features carry no polygon. Give them a usable
      // bounding box so view culling and label placement work unchanged.
      const bl = [Infinity, Infinity, -Infinity, -Infinity];
      const bp = [Infinity, Infinity, -Infinity, -Infinity];
      if (anchor) {
        const q = project(anchor[0], anchor[1]);
        bl[0] = bl[2] = anchor[0]; bl[1] = bl[3] = anchor[1];
        bp[0] = bp[2] = q[0]; bp[1] = bp[3] = q[1];
      }
      f._geomBase = { polys: [], P: [], bl: bl, bp: bp, area: 0, maxSeg: 0 };
      adoptFeatureGeometry(f, f._geomBase);
    }
    f._anchor = anchor || null;
    f._prepared = true;
    return f;
  }
  // 1911 only: at closer zooms the 5% shared-boundary simplification becomes
  // visibly angular.  Swap in the 20% topology-clean copy of every parcel
  // (both copies were simplified together by mapshaper, so shared borders still
  // coincide at every zoom and no gap opens up while changing LOD).
  const PARCEL_DETAIL_MIN_ZOOM = 4.5;
  function applyParcelDetail(zoom) {
    const cd = state.countyData;
    if (!cd || !cd.bounds || !cd.bounds.length) return;
    const useDetail = zoom >= PARCEL_DETAIL_MIN_ZOOM;
    if (state._parcelDetailOn === useDetail) return;
    state._parcelDetailOn = useDetail;
    for (let i = 0; i < cd.bounds.length; i++) {
      const b = cd.bounds[i];
      if (b._geomDetail) adoptFeatureGeometry(b, useDetail ? b._geomDetail : b._geomBase);
    }
    // The v1.20 unassigned cells are clipped from the same two LOD layers as
    // their county siblings; switch them together so shared edges never tear.
    const extra = cd.fallbackCells || [];
    for (let i = 0; i < extra.length; i++) {
      const b = extra[i];
      if (b._geomDetail) adoptFeatureGeometry(b, useDetail ? b._geomDetail : b._geomBase);
    }
  }

  function preparePhase(ph) {
    if (!ph) return ph;
    if (ph._prepared) return ph;
    for (let i = 0; i < ph.po.length; i++) prepareFeature(ph.po[i]);
    if (!ph.rg) ph.rg = [];
    for (let i = 0; i < ph.rg.length; i++) prepareFeature(ph.rg[i]);
    ph._prepared = true;
    return ph;
  }
  // Merge precomputed hole-repair patches into their target polities before
  // geometry preparation.  Patches are keyed by target index + name + role so
  // a stale index can never silently paint the wrong polity.
  // Precomputed labels for real polity-coloured pockets that have no sourced
  // high-level region polygon.  Only an anchor + parent name is stored; the
  // player paints the ordinary parent colour underneath, so this makes the
  // pocket identifiable without inventing a boundary or an administrative unit.
  function attachRegionGapLabels(phase, period) {
    if (!phase || !period) return phase;
    const all = window.AtlasRegionGaps && window.AtlasRegionGaps[period.id];
    const recs = all && all[phase.key + '@' + phase.f];
    phase._rgapLabels = Array.isArray(recs) ? recs : [];
    return phase;
  }

  function attachGapFixes(phase, period) {
    if (!phase || !period || phase._gapfixed) return phase;
    phase._gapfixed = true;
    const all = window.AtlasGapfix && window.AtlasGapfix[period.id];
    const patches = all && all[phase.key + '@' + phase.f];
    if (!patches || !patches.length) return phase;
    for (let pi = 0; pi < patches.length; pi++) {
      const p = patches[pi];
      let target = phase.po[p.i];
      if (!target || (p.n && target.n !== p.n) || (p.r && target.r !== p.r)) {
        target = null;
        for (let k = 0; k < phase.po.length; k++) {
          if (phase.po[k].n === p.n && phase.po[k].r === p.r) { target = phase.po[k]; break; }
        }
      }
      if (!target || !target.g || !p.g) continue;
      if (target.g.t === 'Polygon') target.g = { t: 'MultiPolygon', c: [target.g.c] };
      if (target.g.t !== 'MultiPolygon') continue;
      const add = p.g.t === 'Polygon' ? [p.g.c] : (p.g.t === 'MultiPolygon' ? p.g.c : []);
      if (!add.length) continue;
      target.g = { t: 'MultiPolygon', c: target.g.c.slice().concat(add) };
      // The repair patch is concatenated rather than polygon-union'ed here.
      // Its boundary (and the original hole ring it fills) is therefore an
      // internal seam, not an administrative border.  Mark the feature so the
      // stroke pass can draw only its outer envelope and leave no orphan line.
      target._gapPatched = true;
    }
    return phase;
  }
  // Attach the pre-dissolved cultural sphere for this exact phase.  The key
  // includes the starting year because a handful of distinct phases share a
  // name in the source data.
  function attachCultureGeometry(phase, period) {
    if (!phase || !period || phase.cul) return phase;
    const store = CULTURE[period.id];
    const rec = store && store[phase.key + '@' + phase.f];
    if (!rec || !rec.g) return phase;
    phase.cul = prepareFeature({ n: '华夏文化圈', g: rec.g });
    phase.culMembers = rec.m || [];
    return phase;
  }
  // Used for hit testing / labels only where older data does not have the
  // pre-dissolved sphere.  These are exactly the polities the build script
  // dissolves: main dynasties, concurrent Chinese regimes and protectorates.
  function cultureMemberFeatures(phase) {
    if (!phase) return [];
    const out = [];
    for (let i = 0; i < phase.po.length; i++) {
      const f = phase.po[i];
      if (f.r === 'main' || f.r === 'vassal' || f.r === 'rival' || f.r === 'protectorate') out.push(f);
    }
    return out;
  }
  function cultureFeatures(phase, period) {
    if (!phase) return [];
    if (phase.cul) return [phase.cul];
    return cultureMemberFeatures(phase);
  }
  // Canvas clipping keeps fills and strokes on the Natural Earth land mask.
  // Natural Earth's 1:50m coastline is the common shoreline for every layer,
  // so the political/cultural geometry can no longer paint over bays or seas.
  function clipToLand(ctx) {
    const gc = state.geo, v = state.view, w = state.w, h = state.h;
    if (!gc || !gc.land || !gc.land.length) return false;
    const s = v.scale, cx = v.cx, cy = v.cy;
    let any = false;
    ctx.beginPath();
    for (let i = 0; i < gc.land.length; i++) {
      const L = gc.land[i], bb = L.bb;
      if ((bb[2] - cx) * s + w / 2 < -24 || (bb[0] - cx) * s + w / 2 > w + 24) continue;
      if (h / 2 - (bb[3] - cy) * s > h + 24 || h / 2 - (bb[1] - cy) * s < -24) continue;
      const p = L.p;
      if (!p || !p.length) continue;
      any = true;
      for (let k = 0; k < p.length; k++) {
        const x = (p[k][0] - cx) * s + w / 2, y = h / 2 - (p[k][1] - cy) * s;
        if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
    }
    // Small sourced offshore units omitted by the generalized NE coastline
    // are part of the allowed land mask for this frame (see buildHierarchy).
    const hier = state.hierarchy;
    if (hier) {
      for (let i = 0; i < hier.nodes.length; i++) {
        const node = hier.nodes[i];
        if (!node._offLand || !node.feature) continue;
        const f = node.feature;
        if (!f._polysP || !f._polysP.length) continue;
        any = true;
        pathForFeature(ctx, f);
      }
    }
    if (!any) return false;
    ctx.clip('nonzero');
    return true;
  }
  function clipToFeature(ctx, f) {
    if (!f || !f._polysP || !f._polysP.length) return;
    ctx.beginPath();
    for (let pi = 0; pi < f._polysP.length; pi++) tracePolyPath(ctx, f._polysP[pi]);
    ctx.clip('evenodd');
  }
  function prepareCountySet(cd) {
    if (!cd || cd._prepared) return cd;
    cd.counties.forEach(prepareFeature);
    cd.prefs.forEach(prepareFeature);
    if (cd.bounds) cd.bounds.forEach(prepareFeature);
    if (cd.prefCells) cd.prefCells.forEach(prepareFeature);
    cd._prepared = true;
    return cd;
  }
  // Natural Earth land has hundreds of coast/island rings.  A coarse grid over
  // projected bounds turns the per-cell land-mask test used by label placement
  // from "scan every ring's bbox" into one cell lookup.
  function buildLandIndex(land) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < land.length; i++) {
      const b = land[i].bb;
      if (b[0] < minX) minX = b[0]; if (b[2] > maxX) maxX = b[2];
      if (b[1] < minY) minY = b[1]; if (b[3] > maxY) maxY = b[3];
    }
    if (!isFinite(minX) || !isFinite(minY)) return null;
    const spanX = Math.max(1e-9, maxX - minX), spanY = Math.max(1e-9, maxY - minY);
    const nx = 48, ny = 24, cells = new Array(nx * ny);
    for (let i = 0; i < land.length; i++) {
      const L = land[i], b = L.bb;
      const ix0 = clamp(Math.floor((b[0] - minX) / spanX * nx), 0, nx - 1);
      const ix1 = clamp(Math.floor((b[2] - minX) / spanX * nx), 0, nx - 1);
      const iy0 = clamp(Math.floor((b[1] - minY) / spanY * ny), 0, ny - 1);
      const iy1 = clamp(Math.floor((b[3] - minY) / spanY * ny), 0, ny - 1);
      for (let iy = iy0; iy <= iy1; iy++) {
        for (let ix = ix0; ix <= ix1; ix++) {
          const k = iy * nx + ix;
          (cells[k] || (cells[k] = [])).push(L);
        }
      }
    }
    return { minX: minX, minY: minY, maxX: maxX, maxY: maxY, spanX: spanX, spanY: spanY, nx: nx, ny: ny, cells: cells };
  }
  function prepareGeo() {
    if (state.geoPrepared) return;
    state.geoPrepared = true;
    const gc = state.geo = { land: [], lakes: [], rivers: [], riverLabels: [], divide: [] };
    (GEO.land || []).forEach(function (ring) {
      const p = ring.map(function (pt) { return project(pt[0], pt[1]); });
      gc.land.push({ p: p, bb: boundsOfPoints(p) });
    });
    (GEO.lakes || []).forEach(function (lk) {
      const p = lk.r.map(function (pt) { return project(pt[0], pt[1]); });
      gc.lakes.push({ n: lk.n, p: p, bb: boundsOfPoints(p) });
    });
    const bestRiver = {};
    (GEO.rivers || []).forEach(function (rv) {
      const lines = rv.l.map(function (ln) { return ln.map(function (pt) { return project(pt[0], pt[1]); }); }).filter(function (ln) { return ln.length > 1; });
      if (!lines.length) return;
      gc.rivers.push({ n: rv.n, s: rv.s, lines: lines });
      const zh = CFG.riverNames[rv.n];
      if (zh) {
        lines.forEach(function (ln) {
          if (ln.length < 8) return;
          let len = 0; for (let i = 1; i < ln.length; i++) len += Math.hypot(ln[i][0] - ln[i - 1][0], ln[i][1] - ln[i - 1][1]);
          if (!bestRiver[zh] || len > bestRiver[zh].len) {
            const mid = ln[Math.floor(ln.length / 2)];
            bestRiver[zh] = { len: len, n: zh, p: mid };
          }
        });
      }
    });
    gc.riverLabels = Object.keys(bestRiver).map(function (k) { return bestRiver[k]; }).sort(function (a, b) { return b.len - a.len; }).slice(0, 18);
    if (GEO.divide && GEO.divide.length > 1) {
      gc.divide = GEO.divide.map(function (pt) { return project(pt[0], pt[1]); });
    }
    gc.landIndex = buildLandIndex(gc.land);
  }

  /* ---------------- dynamic loading ---------------- */
  const scriptPromises = {};
  function loadScriptOnce(src, ready) {
    if (ready()) return Promise.resolve();
    if (scriptPromises[src]) return scriptPromises[src];
    const p = new Promise(function (resolve, reject) {
      const s = document.createElement('script');
      s.src = src; s.async = true;
      s.onload = function () { if (ready()) resolve(); else reject(new Error('数据未就绪：' + src)); };
      s.onerror = function () { reject(new Error('无法载入：' + src)); };
      document.head.appendChild(s);
    });
    scriptPromises[src] = p;
    p.catch(function () { delete scriptPromises[src]; });
    return p;
  }
  // Historical county/prefecture data is annual, not benchmark-year sampled:
  // seats and prefecture polygons carry CHGIS BEG_YR/END_YR and are filtered
  // to the exact calendar year.  The official 1820 and 1911 slices override
  // the time series in those years.  ROC years 1912-1948 have no CHGIS county
  // time series, so they keep the 1911 slice explicitly as a baseline.
  const ANNUAL_FIRST = -221, ANNUAL_LAST = 1911, MODERN_FIRST = 1949;
  function countyModeForYear(y) {
    if (y >= MODERN_FIRST) return { type: 'modern', key: 'modern' };
    if (y < ANNUAL_FIRST) return null;
    const lookup = y >= ANNUAL_LAST ? ANNUAL_LAST : y;
    return { type: 'annual', lookup: lookup, key: String(lookup), baseline: lookup !== y };
  }
  function annualBucketForYear(lookup) {
    const idx = DATA.annualIndex;
    if (!idx || !idx.buckets || !idx.buckets.length) return null;
    if (lookup < idx.range[0] || lookup > idx.range[1]) return null;
    const i = Math.floor((lookup - idx.start) / idx.bucket);
    let b = idx.buckets[i];
    if (!b || lookup < b.from || lookup > b.to) {
      for (let k = 0; k < idx.buckets.length; k++) {
        if (lookup >= idx.buckets[k].from && lookup <= idx.buckets[k].to) return idx.buckets[k];
      }
      return null;
    }
    return b;
  }
  function annualChunkFor(lookup) {
    const b = annualBucketForYear(lookup);
    return (b && DATA.annualChunks) ? DATA.annualChunks[b.id] : null;
  }
  function prepareParcels1911() {
    const P = DATA.parcels1911;
    if (!P) return null;
    if (P._prepared) return P;
    P.parcels.forEach(prepareFeature);
    P.prefCells.forEach(prepareFeature);
    (P.fallbackCells || []).forEach(prepareFeature);
    P._prepared = true;
    return P;
  }
  function dedupeAnnualSeats(list) {
    const seen = Object.create(null), out = [];
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      const key = (f.n || '') + '|' + (f.k || '') + '|' + f.xy[0].toFixed(4) + '|' + f.xy[1].toFixed(4);
      if (seen[key]) continue;
      seen[key] = 1; out.push(f);
    }
    return out;
  }
  function annualSeatsFor(A, lookup) {
    if (lookup === 1820 || lookup === 1911) {
      const slices = DATA.annualSlices;
      const slice = slices && slices[String(lookup)];
      return slice ? (slice.counties || []) : [];
    }
    return A.seats.filter(function (s) { return s.b <= lookup && s.e >= lookup; });
  }
  function lonLatDistanceDeg(a, b) {
    if (!a || !b || !isFinite(a[0]) || !isFinite(b[0])) return Infinity;
    const mid = ((a[1] + b[1]) / 2) * Math.PI / 180;
    const dx = (a[0] - b[0]) * Math.cos(mid), dy = a[1] - b[1];
    return Math.hypot(dx, dy);
  }
  // Near-identical CHGIS records for the same prefecture seat (same name,
  // same type, <0.5°) are source duplicates, not two different prefectures.
  // An official 1820/1911 slice point always wins over a time-series record.
  function dedupePrefSeats(list) {
    const rank = function (p) { return /slice/.test(p && p.src || '') ? 0 : 1; };
    const order = list.map(function (p, i) { return { p: p, i: i }; });
    order.sort(function (a, b) { return rank(a.p) - rank(b.p) || a.i - b.i; });
    const keptByName = Object.create(null), drop = new Set();
    for (let oi = 0; oi < order.length; oi++) {
      const item = order[oi], p = item.p;
      if (!p || !p.xy) continue;
      const group = keptByName[p.n] || (keptByName[p.n] = []);
      let duplicate = false;
      for (let k = 0; k < group.length; k++) {
        const q = group[k];
        if (lonLatDistanceDeg(p.xy, q.xy) > 0.5) continue;
        const pSlice = rank(p) === 0, qSlice = rank(q) === 0;
        if (pSlice || qSlice || (p.k || '') === (q.k || '')) { duplicate = true; break; }
      }
      if (duplicate) drop.add(item.i); else group.push(p);
    }
    if (!drop.size) return list;
    return list.filter(function (p, i) { return !drop.has(i); });
  }
  // CHGIS has a handful of active records with the same name and effectively
  // the same seat but a different rank (for example 沁州 州 1368–1911 vs
  // 直隶州 1604–1911, plus a few nested/duplicate polygons).  The source
  // records stay intact; the display keeps the higher-rank record, then the
  // longer interval, so a prefecture is not painted and labelled twice.
  function prefTypeRank(k) {
    k = String(k || '');
    if (/^直隶/.test(k)) return 0;
    if (k === '府') return 1;
    if (/[州厅軍军路郡国]/.test(k)) return 2;
    return 3;
  }
  function dedupePrefPolys(list) {
    const order = list.map(function (p, i) { return { p: p, i: i }; });
    order.sort(function (a, b) {
      // Sourced CHGIS polygons win over supplemental Hartwell polygons for
      // the same name/anchor.
      return (a.p.hartwell ? 1 : 0) - (b.p.hartwell ? 1 : 0) ||
        prefTypeRank(a.p.k) - prefTypeRank(b.p.k) ||
        ((b.p.e - b.p.b) - (a.p.e - a.p.b)) ||
        (b.p.b - a.p.b) || (a.i - b.i);
    });
    const keptByName = Object.create(null), drop = new Set();
    for (let oi = 0; oi < order.length; oi++) {
      const item = order[oi], p = item.p;
      const pa = p.xy || p._anchor || p.c;
      const group = keptByName[p.n] || (keptByName[p.n] = []);
      let duplicate = false;
      for (let k = 0; k < group.length; k++) {
        const q = group[k];
        const qa = q.xy || q._anchor || q.c;
        if (lonLatDistanceDeg(pa, qa) <= 0.5) { duplicate = true; break; }
      }
      if (duplicate) drop.add(item.i); else group.push(p);
    }
    if (!drop.size) return list;
    return list.filter(function (p, i) { return !drop.has(i); });
  }
  function prefCoveredBySameName(point, polys, byName) {
    const group = byName[point.n];
    if (!group) return false;
    for (let i = 0; i < group.length; i++) {
      const p = group[i];
      if (pointInFeature(p, point.xy)) return true;
      // A source polygon and a point for the same seat can be drawn from
      // separate CHGIS layers with a small coordinate offset (for example the
      // 1820 张家口厅/独石口厅 pairs).  Same name + same type within 0.5° is the
      // same unit, not a second prefecture.
      if (p.k && point.k && p.k === point.k) {
        const c = p.xy || p._anchor || p.c;
        if (c && lonLatDistanceDeg(point.xy, c) <= 0.5) return true;
      }
    }
    return false;
  }
  function buildAnnualView(year) {
    const lookup = year >= ANNUAL_LAST ? ANNUAL_LAST : year;
    const A = annualChunkFor(lookup);
    if (!A) return null;
    const counties = dedupeAnnualSeats(annualSeatsFor(A, lookup));
    counties.forEach(prepareFeature);
    const realSourcePolys = A.prefPolys.filter(function (p) { return p.b <= lookup && p.e >= lookup; });
    // Published Hartwell GIS v5 polygons supplement CHGIS only where CHGIS has
    // no active prefecture polygon.  They are a separate, sourced fill layer
    // (data/hartwell-fills/<bucket>.js), never invented geometry.
    const bucket = annualBucketForYear(lookup);
    const harts = (bucket && DATA.hartwellFills && DATA.hartwellFills[bucket.id]) || [];
    const activeHarts = harts.filter(function (p) { return p.b <= lookup && p.e >= lookup; });
    const sourcePolys = realSourcePolys.concat(activeHarts);
    const polys = dedupePrefPolys(sourcePolys);
    polys.forEach(prepareFeature);
    const byName = Object.create(null);
    for (let i = 0; i < polys.length; i++) {
      const n = polys[i].n;
      (byName[n] = byName[n] || []).push(polys[i]);
    }
    const prefs = polys.slice();
    const prefSeats = dedupePrefSeats(A.prefSeats.filter(function (p) { return p.b <= lookup && p.e >= lookup; }));
    prefSeats.forEach(prepareFeature);
    for (let i = 0; i < prefSeats.length; i++) {
      if (!prefCoveredBySameName(prefSeats[i], polys, byName)) prefs.push(prefSeats[i]);
    }
    // Series years get their parent by real containment in an active CHGIS
    // prefecture polygon.  parent candidates are precomputed at build time
    // (`pp` indexes into this chunk's prefPolys, smallest area first); the
    // point-in-polygon fallback keeps older chunks working.
    if (lookup !== 1820 && lookup !== 1911) {
      for (let ci = 0; ci < counties.length; ci++) {
        const c = counties[ci];
        c.p = '';
        if (c.pp && c.pp.length) {
          for (let pi = 0; pi < c.pp.length; pi++) {
            const p = A.prefPolys[c.pp[pi]];
            if (p && p.b <= lookup && p.e >= lookup) { c.p = p.n; break; }
          }
          continue;
        }
        let best = null;
        for (let pi = 0; pi < polys.length; pi++) {
          // Hartwell is a supplemental prefecture boundary source, not a CHGIS
          // county-parent record; do not let it invent a county's parent.
          if (polys[pi].hartwell) continue;
          const p = polys[pi], bl = p._bl;
          if (!c.xy) continue;
          if (bl && (c.xy[0] < bl[0] || c.xy[0] > bl[2] || c.xy[1] < bl[1] || c.xy[1] > bl[3])) continue;
          if (pointInFeature(p, c.xy) && (!best || (p._area || 0) < (best._area || 0))) best = p;
        }
        if (best) c.p = best.n;
      }
    }
    const parcelData = lookup === 1911 ? prepareParcels1911() : null;
    const bounds = parcelData ? parcelData.parcels : [];
    const prefCells = parcelData ? parcelData.prefCells : null;
    const fallbackCells = parcelData ? (parcelData.fallbackCells || []) : [];
    return {
      year: year, lookupYear: lookup, counties: counties, prefs: prefs, bounds: bounds,
      prefCells: prefCells, fallbackCells: fallbackCells,
      prefHit: (prefCells && prefCells.length) ? prefCells : polys,
      exact: lookup === year, baseline: lookup !== year,
      meta: {
        counties: counties.length, prefs: prefs.length, prefBounds: realSourcePolys.length,
        hartwellFills: activeHarts.length,
        bounds: bounds.length, prefCells: prefCells ? prefCells.length : 0,
        fallbackCells: fallbackCells.length,
        lookupYear: lookup, exact: lookup === year,
        baseline: lookup !== year, source: activeHarts.length ? 'CHGIS V6 + Hartwell GIS v5' : 'CHGIS V6'
      }
    };
  }
  function pickPhase(pdata, y) {
    const phases = pdata && pdata.phases;
    if (!phases || !phases.length) return null;
    for (let i = 0; i < phases.length; i++) {
      const p = phases[i];
      if (y >= p.f && y <= p.u) return p;
      if (y < p.f) return phases[Math.max(0, i - 1)];
    }
    return phases[phases.length - 1];
  }

  /* ---------------- hierarchical drill-down (CK3-style) ---------------- */
  // The map only ever paints the current frontier: top-level polities start as
  // one flat colour each; clicking one swaps it for its direct children (道/
  // 路/省 etc.), clicking a child reveals 府州, then 县.  The tree is derived
  // from real containment in the active year's data; no borders are invented.
  const HIER_COLOR_VARIANTS = 12;
  // Child units stay in the root regime's colour family: the hue shift is
  // deliberately tiny and is applied from the root colour (never accumulated
  // down the tree), while lightness supplies most of the sibling contrast.
  const HIER_SHIFTS = [
    [0, 0, 0], [1, 2, 4], [-1, -2, -2], [2, 3, 7], [-2, -3, 0], [0, -4, 3],
    [3, 1, 9], [-3, 0, -4], [1, -5, 5], [-1, 4, 2], [4, -1, 1], [-4, -1, -1]
  ];
  // Parent matching asks for the same handful of prefecture names for every
  // county/parcel; strip suffixes once per distinct name instead of rebuilding
  // the regex chain for thousands of nodes on every year switch.
  const UNIT_BASE_ALIASES = Object.assign(Object.create(null), { '雅安': '雅州', '阿尔泰': '阿尔泰地区' });
  const unitBaseNameCache = new Map();
  function unitBaseName(name) {
    const raw = name == null ? '' : String(name);
    if (unitBaseNameCache.has(raw)) return unitBaseNameCache.get(raw);
    let s = raw.replace(/\s+/g, '').replace(/（[^）]*）|\([^)]*\)/g, '');
    let prev;
    do {
      prev = s;
      s = s.replace(/(直隶州|直隶厅|军民府|宣慰司|宣抚司|安抚司|招讨司|长官司|府|州|厅|县|军|监)$/, '');
    } while (s && s !== prev);
    const out = s || raw.trim();
    // 1911 source spelling aliases: the official pref seat layer has 雅州府 and
    // 阿尔泰地区, while two county records still say 雅安府 / 阿尔泰.  Map them
    // to the authoritative parent instead of letting those children fall into
    // an unrelated containing prefecture.
    const mapped = UNIT_BASE_ALIASES[out] || out;
    unitBaseNameCache.set(raw, mapped);
    return mapped;
  }
  function featureHasPolygon(f) { return !!(f && f.g && f._polysP && f._polysP.length); }
  function featureAnchorOf(f) {
    if (!f) return null;
    return f.xy || f.c || f.a || f._anchor || null;
  }
  function buildPrefUnitFeatures() {
    const cd = state.countyData, out = [];
    if (!cd) return out;
    if (cd.prefCells && cd.prefCells.length) {
      cd.prefCells.forEach(function (f) { out.push(f); });
      const bases = Object.create(null);
      out.forEach(function (f) { bases[unitBaseName(f.n)] = 1; });
      (cd.prefs || []).forEach(function (f) {
        // Polygon prefectures are already represented by the cleaned
        // prefCells in this year; only point-only prefectures can add units.
        if (featureHasPolygon(f) || !f.xy) return;
        const b = unitBaseName(f.n);
        if (bases[b]) return;
        for (let i = 0; i < cd.prefCells.length; i++) {
          if (pointInFeature(cd.prefCells[i], f.xy)) return;
        }
        out.push(f); bases[b] = 1;
      });
    } else {
      (cd.prefs || []).forEach(function (f) { out.push(f); });
    }
    return out;
  }
  function buildCountyUnitFeatures(period, year) {
    const out = [], cd = state.countyData;
    if (cd) {
      if (cd.bounds && cd.bounds.length) {
        cd.bounds.forEach(function (b) {
          out.push({ kind: 'parcel', feature: b, n: b.n, k: b.k || '', p: b.p || '' });
        });
      }
      (cd.counties || []).forEach(function (c) {
        out.push({ kind: 'county', feature: c, n: c.n, k: c.k || '', p: c.p || '' });
      });
    }
    // Warring States county seats (the annual CHGIS point layer starts at
    // 221 BCE; the zhanguo snapshot points are a separate dataset).
    if (period && period.id === 'zhanguo' && year >= -403 && year < -221) {
      const pts = (DATA.earlyCounties && DATA.earlyCounties[CFG.earlyCountySnapshot]) || [];
      pts.forEach(function (p) { out.push({ kind: 'early', feature: p, n: p.n, k: p.k || '', p: '' }); });
    }
    return out;
  }
  function buildHierarchy(period, year, phase) {
    const h = { roots: [], nodes: [], counts: {} };
    if (!phase) return h;
    function makeNode(kind, feature, extra) {
      const anchor = featureAnchorOf(feature);
      const node = {
        kind: kind, feature: feature, n: (extra && extra.n) || feature.n || '',
        k: (extra && extra.k) || feature.k || '', role: (extra && extra.role) || feature.r || '',
        p: (extra && extra.p) || feature.p || '', anchor: anchor,
        point: kind === 'county' || kind === 'early' || !featureHasPolygon(feature),
        parent: null, children: [], depth: 0, _colorIndex: 0, _fillColor: null
      };
      return node;
    }
    function attach(parent, node) {
      node.parent = parent || null;
      if (parent) parent.children.push(node); else h.roots.push(node);
      h.nodes.push(node); h.counts[node.kind] = (h.counts[node.kind] || 0) + 1;
      return node;
    }
    // Containment queries dominate hierarchy construction: a county without
    // an official parent used to ray-cast every prefecture polygon.  A small
    // uniform grid over each candidate list's lon/lat bounding boxes keeps the
    // per-query candidate set to the few polygons whose bbox actually contains
    // the anchor, while preserving the original list order / smallest-area tie
    // rule.  Indices are memoised per list for this hierarchy build only.
    const containIndexCache = new WeakMap();
    function buildContainIndex(list) {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, count = 0;
      for (let i = 0; i < list.length; i++) {
        const f = list[i] && list[i].feature;
        if (!f || !f._polysLon || !f._polysLon.length || !f._bl) continue;
        const b = f._bl;
        if (!isFinite(b[0]) || !isFinite(b[1]) || !isFinite(b[2]) || !isFinite(b[3])) continue;
        if (b[0] < minX) minX = b[0]; if (b[0] > maxX) maxX = b[0];
        if (b[2] < minX) minX = b[2]; if (b[2] > maxX) maxX = b[2];
        if (b[1] < minY) minY = b[1]; if (b[1] > maxY) maxY = b[1];
        if (b[3] < minY) minY = b[3]; if (b[3] > maxY) maxY = b[3];
        count++;
      }
      if (!count) return null;
      const spanX = Math.max(1e-6, maxX - minX), spanY = Math.max(1e-6, maxY - minY);
      const nx = clamp(Math.ceil(Math.sqrt(count) * 2), 4, 48);
      const ny = clamp(Math.ceil(nx * spanY / spanX), 4, 32);
      const cells = new Array(nx * ny);
      for (let i = 0; i < list.length; i++) {
        const node = list[i], f = node && node.feature;
        if (!f || !f._polysLon || !f._polysLon.length || !f._bl) continue;
        const b = f._bl;
        if (!isFinite(b[0]) || !isFinite(b[1]) || !isFinite(b[2]) || !isFinite(b[3])) continue;
        const ix0 = clamp(Math.floor((b[0] - minX) / spanX * nx), 0, nx - 1);
        const ix1 = clamp(Math.floor((b[2] - minX) / spanX * nx), 0, nx - 1);
        const iy0 = clamp(Math.floor((b[1] - minY) / spanY * ny), 0, ny - 1);
        const iy1 = clamp(Math.floor((b[3] - minY) / spanY * ny), 0, ny - 1);
        for (let iy = iy0; iy <= iy1; iy++) {
          for (let ix = ix0; ix <= ix1; ix++) {
            const k = iy * nx + ix;
            (cells[k] || (cells[k] = [])).push(node);
          }
        }
      }
      return { minX: minX, minY: minY, maxX: maxX, maxY: maxY, spanX: spanX, spanY: spanY, nx: nx, ny: ny, cells: cells };
    }
    function pickContaining(list, pt) {
      if (!pt) return null;
      let index = containIndexCache.get(list);
      if (index === undefined) { index = buildContainIndex(list); containIndexCache.set(list, index); }
      if (!index) return null;
      const x = pt[0], y = pt[1];
      if (x < index.minX || x > index.maxX || y < index.minY || y > index.maxY) return null;
      const ix = clamp(Math.floor((x - index.minX) / index.spanX * index.nx), 0, index.nx - 1);
      const iy = clamp(Math.floor((y - index.minY) / index.spanY * index.ny), 0, index.ny - 1);
      const cell = index.cells[iy * index.nx + ix];
      if (!cell) return null;
      let best = null, bestArea = Infinity;
      for (let i = 0; i < cell.length; i++) {
        const node = cell[i], f = node.feature;
        if (!f || !f._polysLon || !f._polysLon.length) continue;
        const area = f._area || 0;
        if (area >= bestArea) continue;
        if (pointInFeature(f, pt)) { best = node; bestArea = area; }
      }
      return best;
    }
    function byAreaAsc(a, b) { return (a.feature._area || Infinity) - (b.feature._area || Infinity); }
    // v1.19: some historical polygons fall just outside the simplified outer
    // polity outline (offshore prefectures such as 定海厅/南澳厅, frontier
    // commands, or a prefecture whose seat anchor was simplified away).  Those
    // used to be dropped from the tree entirely.  For polygon units, fall back
    // to the nearest polygon of the right parent layer instead of silently
    // deleting the sourced unit.  "非政区国土/辖地" is explicitly non-admin
    // land (e.g. Taiwan under Japanese rule, 流求) and must not be adopted by a
    // Chinese polity through this nearest fallback.
    function distanceToRingDeg(ring, lon, lat) {
      let best = Infinity;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const ax = ring[j][0], ay = ring[j][1], bx = ring[i][0], by = ring[i][1];
        const dx = bx - ax, dy = by - ay;
        const len2 = dx * dx + dy * dy;
        let t = len2 ? ((lon - ax) * dx + (lat - ay) * dy) / len2 : 0;
        if (t < 0) t = 0; else if (t > 1) t = 1;
        const qx = ax + t * dx, qy = ay + t * dy;
        const d = Math.hypot(lon - qx, lat - qy);
        if (d < best) best = d;
      }
      return best;
    }
    function distanceToFeatureDeg(f, pt) {
      if (!f || !f._polysLon || !f._polysLon.length || !pt) return Infinity;
      if (pointInFeature(f, pt)) return 0;
      const bl = f._bl;
      if (bl && isFinite(bl[0])) {
        const dx = pt[0] < bl[0] ? bl[0] - pt[0] : (pt[0] > bl[2] ? pt[0] - bl[2] : 0);
        const dy = pt[1] < bl[1] ? bl[1] - pt[1] : (pt[1] > bl[3] ? pt[1] - bl[3] : 0);
        if (Math.hypot(dx, dy) > 4.5) return Infinity;
      }
      let best = Infinity;
      const pbb = f._pbl, rbb = f._rbl;
      for (let pi = 0; pi < f._polysLon.length; pi++) {
        const poly = f._polysLon[pi];
        if (pbb && pbb[pi]) {
          const b = pbb[pi];
          const dx = pt[0] < b[0] ? b[0] - pt[0] : (pt[0] > b[2] ? pt[0] - b[2] : 0);
          const dy = pt[1] < b[1] ? b[1] - pt[1] : (pt[1] > b[3] ? pt[1] - b[3] : 0);
          if (dx * dx + dy * dy > 20.25) continue;
        }
        for (let ri = 0; ri < poly.length; ri++) {
          if (rbb && rbb[pi] && rbb[pi][ri]) {
            const b = rbb[pi][ri];
            const dx = pt[0] < b[0] ? b[0] - pt[0] : (pt[0] > b[2] ? pt[0] - b[2] : 0);
            const dy = pt[1] < b[1] ? b[1] - pt[1] : (pt[1] > b[3] ? pt[1] - b[3] : 0);
            if (dx * dx + dy * dy > 20.25) continue;
          }
          const d = distanceToRingDeg(poly[ri], pt[0], pt[1]);
          if (d < best) best = d;
        }
      }
      return best;
    }
    function nearestPolyNode(list, pt, maxDeg) {
      let best = null, bestD = maxDeg;
      for (let i = 0; i < list.length; i++) {
        const node = list[i];
        if (node.point || !node.feature || !node.feature._polysLon || !node.feature._polysLon.length) continue;
        const d = distanceToFeatureDeg(node.feature, pt);
        if (d < bestD) { bestD = d; best = node; }
      }
      return best;
    }
    function isNonAdminK(k) { return k === '非政区国土' || k === '非政区辖地'; }

    // 1. Top level: every polity is a root (neighbours stay grey leaves).
    const polityNodes = phase.po.map(function (f) {
      return attach(null, makeNode('polity', f, { n: f.n, k: f.k || '', role: f.r || 'neighbor' }));
    });
    const drivable = polityNodes.filter(function (n) { return n.role !== 'neighbor'; }).sort(byAreaAsc);

    // 2. High-level units (道/路/省/州/郡 etc.) belong to the smallest polity
    //    whose polygon contains their seat anchor.
    const regionNodes = [];
    (phase.rg || []).forEach(function (r) {
      const anchor = featureAnchorOf(r);
      if (!anchor) return;
      const parent = pickContaining(drivable, anchor) || nearestPolyNode(drivable, anchor, 4.5);
      if (!parent) return;
      const node = attach(parent, makeNode('region', r, { n: r.n, k: r.k || '' }));
      regionNodes.push(node);
    });

    // 3. Prefectures: inside their containing high-level unit, otherwise
    //    direct children of the polity (e.g. frontier prefectures outside any
    //    道/省 polygon).
    const prefNodes = [];
    buildPrefUnitFeatures().forEach(function (f) {
      const node = makeNode('pref', f, { n: f.n, k: f.k || '' });
      if (!node.anchor) return;
      let parent = pickContaining(regionNodes, node.anchor) || pickContaining(drivable, node.anchor);
      if (!parent && !node.point && !isNonAdminK(node.k)) {
        const pol = nearestPolyNode(drivable, node.anchor, 4.5);
        if (pol) {
          const samePolityRegions = regionNodes.filter(function (rn) { return rn.parent === pol; });
          parent = nearestPolyNode(samePolityRegions, node.anchor, 2.5) || pol;
        }
      }
      if (!parent) return;
      attach(parent, node); prefNodes.push(node);
    });
    const prefByBase = Object.create(null);
    prefNodes.forEach(function (n) {
      const b = unitBaseName(n.n);
      (prefByBase[b] = prefByBase[b] || []).push(n);
    });
    const prefPolys = prefNodes.filter(function (n) { return !n.point; }).sort(byAreaAsc);
    // Hartwell-completed polygons are real sourced geometry for display, but
    // they are not CHGIS records and must not adopt parentless CHGIS county
    // seats in the geometric fallback below.
    const sourcedPrefPolys = prefPolys.filter(function (n) { return !(n.feature && n.feature.hartwell); });
    // v1.20: 1911 parcel -> parent links are precomputed from the intersection
    // area at build time.  The official CHGIS `p` field and the polygon layer
    // disagree for 23 parcels (e.g. the 崖州 parcel is attributed to 琼州府);
    // the map uses the geometric parent so a child can never open under a
    // prefecture whose territory lies elsewhere.  `p` stays untouched as the
    // official provenance field.  Unassigned territory (banners/native offices
    // and frontier prefectures without county polygons) gets an explicit
    // `未分县` fallback child derived from the same official prefCell outline.
    const hasPrefCells = !!(state.countyData && state.countyData.prefCells && state.countyData.prefCells.length);
    const prefNodeByFeature = new Map();
    prefNodes.forEach(function (n) { if (n.feature) prefNodeByFeature.set(n.feature, n); });
    if (hasPrefCells) {
      (state.countyData.fallbackCells || []).forEach(function (fb) {
        const pidx = typeof fb.pi === 'number' ? fb.pi : -1;
        const parent = prefNodeByFeature.get(state.countyData.prefCells[pidx]);
        if (!parent) return;
        const node = makeNode('fallback', fb, { n: fb.n || parent.n, k: '未分县', p: parent.n });
        attach(parent, node);
      });
    }

    // 4. Counties/parcels: matched to a prefecture by the official parent
    //    name first (tolerating 府/州/厅 suffixes), then by real containment;
    //    anything without a prefecture parent attaches to its high-level
    //    unit or polity so no sourced unit becomes unreachable.
    buildCountyUnitFeatures(period, year).forEach(function (u) {
      const node = makeNode(u.kind, u.feature, { n: u.n, k: u.k, p: u.p });
      if (!node.anchor) return;
      let parent = null;
      if (hasPrefCells && u.kind === 'parcel') {
        const pidx = typeof u.feature.pi === 'number' ? u.feature.pi : -1;
        parent = prefNodeByFeature.get(state.countyData.prefCells[pidx]) || null;
      }
      if (!parent && u.p) {
        const cands = prefByBase[unitBaseName(u.p)];
        if (cands && cands.length) {
          if (cands.length === 1) parent = cands[0];
          else {
            for (let i = 0; i < cands.length; i++) {
              if (!cands[i].point && pointInFeature(cands[i].feature, node.anchor)) { parent = cands[i]; break; }
            }
            if (!parent) parent = cands[0];
          }
        }
      }
      if (!parent) parent = pickContaining(sourcedPrefPolys, node.anchor);
      if (!parent) parent = pickContaining(regionNodes, node.anchor);
      if (!parent) parent = pickContaining(drivable, node.anchor);
      if (!parent) return;
      attach(parent, node);
    });

    // 5b. Offshore / detached sourced units.  A small prefecture such as
    //     1911 定海厅 or 南澳厅 can be attached to the correct province after
    //     a nearest-region fallback, or carry islands outside the simplified
    //     province outline.  Clipping those children to the parent erased the
    //     island geometry completely.  Flag them so paint, labels and hit
    //     testing use the sourced polygon itself instead of the parent mask.
    for (let i = 0; i < h.nodes.length; i++) {
      const n = h.nodes[i];
      if (n.point || !n.parent || !n.parent.feature || !n.feature || !n.anchor) continue;
      if (!n.parent.feature._polysLon || !n.parent.feature._polysLon.length) continue;
      let outside = !pointInFeature(n.parent.feature, n.anchor);
      if (!outside && n.kind === 'pref' && (n.feature._area || Infinity) < 0.5) {
        const b = n.feature._bl, pb = n.parent.feature._bl;
        if (b && pb && (b[0] < pb[0] - 0.02 || b[2] > pb[2] + 0.02 || b[1] < pb[1] - 0.02 || b[3] > pb[3] + 0.02)) outside = true;
      }
      if (outside) n._outsideParent = true;
    }

    // 6. Strict-tier wrapper groups.  CHGIS has many county seats whose
    //    prefecture polygon is missing, and some prefecture polygons that sit
    //    outside every 道/路/省.  They used to be attached directly to a region
    //    or polity, where visibleChildrenOf() correctly refused to mix tiers
    //    and the whole subtree became unreachable from the map.  Rather than
    //    dropping or promoting those real units, or inventing a prefecture
    //    boundary, add an explicit navigation-only group at the missing tier.
    //    The group merely reuses its parent's polygon as a click target and
    //    is labelled “省道未详 / 府州未详”; it adds no place name, no border
    //    and no historical parentage.  Every original node stays reachable in
    //    country -> province -> prefecture -> county click order.
    function syntheticFeature(parentFeature, name, kindLabel) {
      const src = parentFeature || {};
      const f = { n: name, k: kindLabel, synth: 1, _synthGroup: 1, _prepared: true };
      const anchor = featureAnchorOf(src);
      if (anchor) f.xy = anchor;
      const shared = ['g', '_polysLon', '_polysP', '_bl', '_bp', '_pbl', '_pbp', '_rbl', '_rbp',
        '_area', '_maxSeg', '_geomBase', '_geomDetail', '_anchor'];
      for (let i = 0; i < shared.length; i++) {
        if (src[shared[i]] !== undefined) f[shared[i]] = src[shared[i]];
      }
      return f;
    }
    function syntheticChildNode(parent, level) {
      const kind = level === 1 ? 'region' : 'pref';
      const name = kind === 'region' ? '省道未详' : '府州未详';
      const feat = syntheticFeature(parent.feature, name, kind === 'region' ? '省道待考' : '府州待考');
      const node = makeNode(kind, feat, { n: name, k: feat.k });
      node._synthetic = true;
      node.parent = parent;
      h.nodes.push(node);
      h.counts[kind] = (h.counts[kind] || 0) + 1;
      return node;
    }
    function normalizeTierChildren(parent) {
      if (!parent || !parent.children.length) return;
      const parentLevel = HIER_LEVEL[parent.kind];
      if (typeof parentLevel !== 'number' || parentLevel >= 3) return;
      const wanted = parentLevel + 1;
      let minLevel = Infinity;
      for (let i = 0; i < parent.children.length; i++) {
        const lv = nodeHierLevel(parent.children[i]);
        if (lv < minLevel) minLevel = lv;
      }
      if (minLevel === Infinity) return;
      if (minLevel > wanted) {
        const group = syntheticChildNode(parent, wanted);
        group.children = parent.children;
        for (let i = 0; i < group.children.length; i++) group.children[i].parent = group;
        parent.children = [group];
        normalizeTierChildren(group);
        return;
      }
      const same = [], deeper = [];
      for (let i = 0; i < parent.children.length; i++) {
        const child = parent.children[i];
        if (nodeHierLevel(child) > wanted) deeper.push(child); else same.push(child);
      }
      if (deeper.length) {
        const group = syntheticChildNode(parent, wanted);
        group.children = deeper;
        for (let i = 0; i < deeper.length; i++) deeper[i].parent = group;
        // Put the fallback group first: its polygon reuses the parent shape,
        // so real sibling blocks (later in draw/hit order) always win where
        // they exist.  The group is only hit in the otherwise empty gap.
        parent.children = [group].concat(same);
        normalizeTierChildren(group);
      }
      for (let i = 0; i < parent.children.length; i++) {
        const child = parent.children[i];
        if (child.kind === 'region' || child.kind === 'pref' || child.kind === 'polity') normalizeTierChildren(child);
      }
    }
    for (let i = 0; i < h.roots.length; i++) normalizeTierChildren(h.roots[i]);

    // 6b. Small offshore units omitted by the Natural Earth 1:50m land mask
    //     (e.g. 1911 定海厅 on Zhoushan and 南澳厅 on Nan'ao).  Without this
    //     they were present in the tree but clipped out of every paint pass,
    //     so they had no fill, no label and no clickable pixel.  Mark only
    //     small polygons whose seat anchor is outside NE land; clipToLand()
    //     and the hit-test land mask then admit exactly those sourced shapes.
    if (state.geo && state.geo.land && state.geo.land.length) {
      for (let i = 0; i < h.nodes.length; i++) {
        const n = h.nodes[i];
        if (!n.feature || n.point || !n.anchor || !n.feature._polysLon || !n.feature._polysLon.length) continue;
        if ((n.feature._area || 0) >= 0.5) continue;
        const q = project(n.anchor[0], n.anchor[1]);
        if (!pointInNeLand(q)) n._offLand = true;
      }
    }

    // 6c. Some sourced polygons overlap a same-tier sibling heavily enough
    //     that the node has no visible pixel left (e.g. 1420 永宁府 is covered
    //     by smaller 澜沧卫/丽江府 etc.).  Sorting by area rescues nested
    //     smaller units, but a union of smaller siblings can still hide a
    //     larger one.  If a polygon's own anchor is inside a sibling that is
    //     painted/tested after it, give it the same anchor marker as a
    //     navigation group so its card remains reachable; the sourced polygon
    //     itself is unchanged and stays in the tree/paint pass.
    for (let i = 0; i < h.nodes.length; i++) {
      const parent = h.nodes[i];
      if (!parent.children || parent.children.length < 2) continue;
      const ordered = parent.children.slice().sort(compareTierNodes);
      for (let a = 0; a < ordered.length; a++) {
        const node = ordered[a];
        if (node.point || node._synthetic || !node.anchor || !node.feature || !node.feature._polysLon) continue;
        const ax = node.anchor[0], ay = node.anchor[1];
        for (let b = a + 1; b < ordered.length; b++) {
          const sib = ordered[b];
          if (sib.point || !sib.feature || !sib.feature._polysLon) continue;
          const bb = sib.feature._bl;
          if (bb && (ax < bb[0] || ax > bb[2] || ay < bb[1] || ay > bb[3])) continue;
          if (pointInFeature(sib.feature, node.anchor)) { node._overlapMarker = true; break; }
        }
      }
    }

    // 7. Stable sibling colour indices (coprime step so adjacent entries in
    //    data order always differ) and depths.
    function walk(node, depth) {
      node.depth = depth;
      for (let i = 0; i < node.children.length; i++) {
        const ch = node.children[i];
        ch._colorIndex = (i * 5) % HIER_COLOR_VARIANTS;
        walk(ch, depth + 1);
      }
    }
    h.roots.sort(function (a, b) { return roleOrder(a.feature) - roleOrder(b.feature); });
    h.roots.forEach(function (n) { walk(n, 0); });
    return h;
  }
  function nodeVisibleInLayers(node, layers) {
    if (node.role === 'neighbor') return !!layers.neighbors && neighborInScope(node.feature, state.period);
    if (node.kind === 'pref') return !!layers.prefectures;
    if (node.kind === 'county' || node.kind === 'parcel' || node.kind === 'fallback' || node.kind === 'early') return !!layers.counties;
    return true;
  }
  function nodeHasVisibleChildren(node, layers) {
    if (!node || !node.children || !node.children.length) return false;
    for (let i = 0; i < node.children.length; i++) if (nodeVisibleInLayers(node.children[i], layers)) return true;
    return false;
  }
  // Sideways-only drill-down: expanding a unit exposes exactly one
  // administrative tier.  Some source years lack the intermediate CHGIS
  // polygon (e.g. a Tang county whose prefecture has no polygon, or a frontier
  // prefecture outside every 道/路/省).  buildHierarchy keeps those nodes in
  // the data tree for provenance, but the view must not promote grandchildren
  // into their grandparent's frontier: a 道/路/省 shows only its 州/郡, and a
  // 州/郡 shows only its 县.  When a parent has no data at the nearer tier at
  // all, the deeper tier remains visible so the source is still reachable.
  const HIER_LEVEL = { polity: 0, region: 1, pref: 2, county: 3, parcel: 3, fallback: 3, early: 3 };
  function nodeHierLevel(node) {
    const lv = node && HIER_LEVEL[node.kind];
    return typeof lv === 'number' ? lv : 99;
  }
  // Fallback/navigation groups paint first and are hit last; real polygons
  // paint largest -> smallest so a smaller nested unit wins over its larger
  // sibling; point markers come last in the array but hitTest() tests them
  // before polygons.
  function compareTierNodes(a, b) {
    const ag = (a._synthetic || a.kind === 'fallback') ? 0 : 1;
    const bg = (b._synthetic || b.kind === 'fallback') ? 0 : 1;
    if (ag !== bg) return ag - bg;
    if (a.point !== b.point) return a.point ? 1 : -1;
    if (!a.point && !b.point) return (b.feature._area || 0) - (a.feature._area || 0);
    return 0;
  }
  function visibleChildrenOf(node, layers) {
    const kids = node.children.filter(function (ch) { return nodeVisibleInLayers(ch, layers); });
    if (kids.length < 2) return kids;
    let minLevel = Infinity;
    for (let i = 0; i < kids.length; i++) {
      const lv = nodeHierLevel(kids[i]);
      if (lv < minLevel) minLevel = lv;
    }
    const tier = kids.filter(function (ch) { return nodeHierLevel(ch) === minLevel; });
    // Paint larger polygons first and smaller polygons last: a small sourced
    // unit nested inside a larger overlapping sibling (e.g. 1820 吉林厅 inside
    // 吉林副都统辖区) then remains visible/clickable instead of being erased
    // by the larger block painted after it.
    tier.sort(compareTierNodes);
    return tier;
  }
  // 初始层级（用户已确认）：
  //   1) 统一王朝（只有一个主权政权 main，没有 rival/vassal 并立）不显示王朝
  //      本身，打开页面/切换年份时直接展开到最高一级政区（郡/道/州/路/省等），
  //      各县/府再点击逐层展开。
  //   2) 并立政权时期先停留在政权层，只显示各政权（每个政权一种平涂色）以及
  //      羁縻/都护等独立单元；点击某个政权后显示它的高级政区，再逐层深入。
  // 藩属/都护（protectorate）不作为并立政权，也不触发自动展开。
  function defaultDrillPath(h) {
    if (!h) return [];
    const sovereign = h.roots.filter(function (n) {
      return n.role === 'main' || n.role === 'rival' || n.role === 'vassal';
    });
    if (sovereign.length !== 1) return [];
    const main = sovereign[0];
    if (main.role !== 'main' || !main.children || !main.children.length) return [];
    // Navigation-only 省道/府州未详 wrappers keep the click order complete but
    // must not change the familiar default depth: auto-open a wrapper only
    // when it is the sole child, landing where the old default landed.
    const path = [main];
    while (path[path.length - 1].children.length === 1 && path[path.length - 1].children[0]._synthetic) {
      path.push(path[path.length - 1].children[0]);
    }
    return path;
  }
  function invalidateHierView() { state.hierView = null; }
  function getHierView() {
    if (state.hierView) return state.hierView;
    const h = state.hierarchy;
    if (!h) { state.hierView = { frontier: [], expanded: [] }; return state.hierView; }
    const path = state.drillPath, layers = state.layers;
    const expandedSet = new Set();
    path.forEach(function (n, i) { if (n && (i === 0 || path[i - 1] === n.parent)) expandedSet.add(n); });
    const frontier = [];
    function visit(node) {
      const kids = expandedSet.has(node) ? visibleChildrenOf(node, layers) : [];
      if (kids.length) { for (let i = 0; i < kids.length; i++) visit(kids[i]); }
      else frontier.push(node);
    }
    h.roots.forEach(function (root) {
      if (!nodeVisibleInLayers(root, layers)) return;
      visit(root);
    });
    state.hierView = { frontier: frontier, expanded: expandedSet };
    return state.hierView;
  }

  /* ---------------- UI helpers ---------------- */
  let toastTimer = 0;
  function showToast(msg) {
    if (!dom.mapToast) return;
    dom.mapToast.textContent = msg; dom.mapToast.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { dom.mapToast.hidden = true; }, 2600);
  }
  function setMapStatus(text) {
    if (!dom.mapStatus) return;
    if (text) { dom.mapStatusText.textContent = text; dom.mapStatus.hidden = false; } else dom.mapStatus.hidden = true;
  }
  function kindLabel(reg) {
    if (reg.id === 'zhou') return '王室';
    if (reg.id === 'manzhouguo') return '傀儡政权';
    if (reg.kind === 'dynasty') return '王朝';
    if (reg.kind === 'kingdom') {
      if (state.periodId === 'xizhou' || state.periodId === 'chunqiu' || state.periodId === 'zhanguo') return '诸侯国';
      return reg.rank <= 3 ? '并立王国' : '并立政权';
    }
    if (reg.kind === 'republic') return '共和政权';
    if (reg.kind === 'puppet') return '傀儡政权';
    return '政权';
  }
  function sortActive(list, period) {
    const order = (LEAD[period.id] || []);
    return list.slice().sort(function (a, b) {
      const ia = order.indexOf(a.id), ib = order.indexOf(b.id);
      if (ia !== -1 || ib !== -1) {
        if (ia === -1) return 1; if (ib === -1) return -1; return ia - ib;
      }
      const ar = a.regime.rank || 50, br = b.regime.rank || 50;
      if (ar !== br) return ar - br;
      return a.regime.from - b.regime.from;
    });
  }
  function shortEraLabel(item, y) {
    if (!item) return formatYearCN(y);
    const reg = item.regime, era = item.era;
    if (reg.id === 'roc') {
      let s = '民国' + eraOrdinalText(y - 1911) + '年';
      if (era.state === 'era') s += ' · ' + eraDisplay(era.era, y);
      return s;
    }
    if (reg.id === 'prc') return '公元 ' + y + ' 年';
    if (era.state === 'era') return eraDisplay(era.era, y);
    if (era.state === 'omitted') return '年号从略';
    return '无年号';
  }
  function eraLineHTML(item, y) {
    const reg = item.regime, era = item.era;
    const ycn = formatYearCN(y);
    if (reg.id === 'roc') {
      let html = '<span class="era-badge is-modern">民国' + eraOrdinalText(y - 1911) + '年</span>';
      if (era.state === 'era') html += '<span class="era-badge">' + escapeHtml(eraDisplay(era.era, y)) + '</span>';
      html += '<span class="era-meta">' + ycn + '</span>';
      return html;
    }
    if (reg.id === 'prc') {
      return '<span class="era-badge is-modern">公元 ' + y + ' 年</span><span class="era-meta">不设年号</span>';
    }
    if (era.state === 'era') {
      return '<span class="era-badge">' + escapeHtml(eraDisplay(era.era, y)) + '</span><span class="era-meta">' + ycn + '</span>';
    }
    if (era.state === 'omitted') {
      return '<span class="era-badge is-soft">年号从略</span><span class="era-meta">' + ycn + '</span>';
    }
    return '<span class="era-badge is-soft">无年号</span><span class="era-meta">' + ycn + '</span>';
  }
  function regimeCardHTML(item, y, leadId) {
    const reg = item.regime, r = item.reign, kind = reg.kind;
    const isLead = reg.id === leadId;
    const minor = !isLead && (reg.rank || 5) >= 4;
    const cls = 'regime-card' + (isLead ? ' is-lead' : '') + (minor ? ' is-minor' : '');
    const ord = (kind === 'dynasty' || kind === 'kingdom' || kind === 'puppet') ? '<span class="reign-ord">在位第' + chineseNumber(y - r.start + 1) + '年</span>' : '';
    const titleAttr = escapeHtml((reg.note || '').replace(/\s+/g, ' '));
    const cap = reg.capital ? '<span class="dot"></span><span class="cap">' + escapeHtml(reg.capital) + '</span>' : '';
    const flag = (reg.id === 'manzhouguo') ? '<span class="regime-flag">并立 · 傀儡</span>' : (isLead ? '<span class="regime-flag">主位</span>' : '');
    const iconTitle = r.title && r.title !== '皇帝' ? '<span class="ruler-title">' + escapeHtml(r.title) + '</span>' : (kind === 'republic' || kind === 'puppet' || r.title ? '<span class="ruler-title">' + escapeHtml(r.title || '') + '</span>' : '');
    return '<article class="' + cls + '" style="--rc:' + escapeHtml(rulerCardColor(reg, state.phase)) + '" title="' + titleAttr + '">' +
      '<div class="regime-head"><span class="regime-name">' + escapeHtml(reg.name) + '</span><span class="regime-kind">' + kindLabel(reg) + '</span>' + flag + '</div>' +
      '<div class="ruler-line"><span class="ruler-name">' + escapeHtml(r.name) + '</span>' + (r.personal ? '<span class="ruler-personal">' + escapeHtml(r.personal) + '</span>' : '') + iconTitle + '</div>' +
      '<div class="era-line">' + eraLineHTML(item, y) + ord + '</div>' +
      '<div class="regime-foot"><span>在位 ' + formatYearRange(r.start, r.end) + '</span>' + cap + '</div>' +
      '</article>';
  }
  function updateRegimeCount() {
    dom.regimeCount.textContent = state.activeRegimes.length + ' 个政权';
  }
  function updateRegimes() {
    const period = state.period;
    let list = RUL.active(state.year);
    list = sortActive(list, period);
    state.activeRegimes = list;
    state.primary = list.length ? list[0] : null;
    updateRegimeCount();
    if (!list.length) {
      dom.regimeList.innerHTML = '<div class="empty-state">此年暂无收录的帝王纪年。<br>可尝试拖动时间轴或查阅邻近时期。</div>';
      return;
    }
    const leadId = state.primary.id;
    dom.regimeList.innerHTML = list.map(function (it) { return regimeCardHTML(it, state.year, leadId); }).join('');
  }
  function updateCulture(period, phase) {
    const c = period.culture || { members: [], desc: '' };
    const raw = (phase && phase.culMembers && phase.culMembers.length) ? phase.culMembers : (c.members || []);
    // Show the cultural region rather than the incidental occupation label:
    // "台湾（日占）" -> "台湾", "西藏（驻藏大臣）" -> "西藏".
    const units = [], seen = Object.create(null);
    raw.forEach(function (name) {
      const full = String(name || '').trim();
      if (!full) return;
      const short = full.replace(/（[^）]*）/g, '').trim() || full;
      if (seen[short]) return;
      seen[short] = 1;
      units.push({ name: short, full: full });
    });
    const shown = units.slice(0, 10);
    dom.cultureChips.innerHTML = shown.map(function (u) {
      return '<span class="culture-chip" title="' + escapeHtml(u.full) + '">' + escapeHtml(u.name) + '</span>';
    }).join('') + (units.length > shown.length ? '<span class="culture-chip culture-chip-more" title="' + escapeHtml(units.map(function (u) { return u.full; }).join('、')) + '">+' + (units.length - shown.length) + '</span>' : '');
    dom.cultureDesc.textContent = c.desc || '';
    dom.cultureCount.textContent = units.length ? units.length + ' 个文化单元' : '—';
  }
  function mappingLabels(period, phase) {
    if (period.id === 'prc') return DATA.modernTops || [];
    if (phase && phase.rg && phase.rg.length) {
      return phase.rg.map(function (r) { return { n: r.n, k: r.k || '', a: r._anchor || r.a, _feature: r }; });
    }
    return [];
  }
  function updateMapHeader() {
    const period = state.period;
    const primary = state.primary;
    const shortEra = shortEraLabel(primary, state.year);
    dom.mapEyebrow.textContent = period.name + ' · ' + shortEra;
    const heading = HEADINGS[period.id] || period.full || period.name;
    dom.mapHeading.textContent = heading;
    dom.mapHeading.classList.toggle('is-long', heading.length >= 4 && heading.length <= 5);
    dom.mapHeading.classList.toggle('is-xlong', heading.length >= 6);
    const caption = (state.phase && state.phase.cap) ? state.phase.cap : period.summary;
    dom.phaseCaption.textContent = caption;
  }
  function updateLegendMeta() {
    const period = state.period;
    const prc = period.id === 'prc';
    const mainColor = (state.phase && state.phase._mainColor) || period.tint;
    const primaryRegime = state.primary && state.primary.regime;
    const legendColor = primaryRegime ? rulerCardColor(primaryRegime, state.phase) : mainColor;
    if (dom.legendRegimeSwatch) dom.legendRegimeSwatch.style.background = legendColor;
    if (dom.legendJimiSwatch) dom.legendJimiSwatch.style.background = lightenRegimeColor(legendColor, 0.48);
    const hasCountyCells = !!(state.layers.counties && state.countyData && state.countyData.bounds && state.countyData.bounds.length);
    const countyTitle = '县级政区';
    if (dom.countyLayerTitle) dom.countyLayerTitle.textContent = countyTitle;
    if (dom.countyLayerSub) {
      if (prc) dom.countyLayerSub.textContent = '现行省级、地级、县级真实边界';
      else if (state.year < -221) dom.countyLayerSub.textContent = (period.id === 'zhanguo' && state.year >= -403) ? '战国：仅显示可考县邑点' : (period.id === 'zhanguo' ? '战国初期：诸侯国并立，无县级地块' : '分封制，无县级政区');
      else if (hasCountyCells) dom.countyLayerSub.textContent = '逐层展开：点击府州后显示县级地块 + 县治点';
      else dom.countyLayerSub.textContent = '逐层展开：点击府州显示可考县治';
    }
    if (dom.prefLayerTitle) dom.prefLayerTitle.textContent = prc ? '府州界线与名称' : '府州地块与界线';
    if (dom.prefLayerSub) {
      if (prc) dom.prefLayerSub.textContent = '现行地级政区界线';
      else if (hasCountyCells) dom.prefLayerSub.textContent = '逐层展开：点击省级单位显示府州真实多边形';
      else dom.prefLayerSub.textContent = 'CHGIS 真实面；缺处用 Hartwell v5 补全并标明来源';
    }
    if (dom.neighborLayerSub) dom.neighborLayerSub.textContent = neighborScopeText(period);
    if (dom.legendCountyLabel) dom.legendCountyLabel.textContent = countyTitle;
    if (dom.legendPrefLabel) dom.legendPrefLabel.textContent = prc ? '府州界线' : '府州地块';
    if (dom.legendBounds) dom.legendBounds.hidden = !hasCountyCells;
    if (dom.legendFallback) dom.legendFallback.hidden = !hasCountyCells;
    if (period.id === 'prc') {
      const c = state.countyMeta && state.countyMeta.counties;
      dom.legendMeta.textContent = '现行县级政区' + (c ? ' · ' + c + ' 个' : '') + ' · 含台湾地区';
    } else if (state.year < -221) {
      const n = DATA.earlyMeta && DATA.earlyMeta[CFG.earlyCountySnapshot];
      if (period.id === 'zhanguo' && state.year >= -403) dom.legendMeta.textContent = '可考县邑 ' + (n || 0) + ' 处 · 约前300年';
      else if (period.id === 'zhanguo') dom.legendMeta.textContent = '战国初期 · 约前475—前404';
      else dom.legendMeta.textContent = '分封制 · 无郡县';
    } else if (state.countyData) {
      const meta = state.countyMeta || {};
      let txt = '县治 ' + (meta.counties || '0');
      const prefCount = meta.prefCells || meta.prefBounds;
      if (prefCount && state.layers.prefectures) txt += ' · 府州 ' + prefCount;
      if (meta.hartwellFills && state.layers.prefectures) txt += ' · Hartwell 补全 ' + meta.hartwellFills;
      if (hasCountyCells && meta.bounds) txt += ' · 县级地块 ' + meta.bounds;
      if (meta.baseline) txt += ' · 1911（民国暂用）';
      else txt += ' · 该年 ' + formatYear(meta.lookupYear || state.countyKey);
      txt += ' · CHGIS V6';
      dom.legendMeta.textContent = txt;
    } else {
      dom.legendMeta.textContent = 'CHGIS V6 · 县级政区与府州地块';
    }
  }
  function updateYearUI(period) {
    const y = state.year, primary = state.primary;
    dom.tbPeriod.textContent = period.name + ' · ' + periodRangeLabel(period);
    dom.tbPrefix.textContent = y < 0 ? '公元前' : '公元';
    dom.tbYear.textContent = String(Math.abs(y));
    dom.tbEraShort.textContent = shortEraLabel(primary, y);
    if (primary) {
      const r = primary.reign;
      dom.tbFoot.textContent = period.name + ' · ' + r.name + (r.personal ? ' ' + r.personal : '');
    } else {
      dom.tbFoot.textContent = period.summary.slice(0, 26) + '…';
    }
    if (document.activeElement !== dom.yearInput) dom.yearInput.value = formatYear(y);
    const axis = yearToAxis(y);
    dom.yearSlider.value = String(axis);
    dom.yearSlider.style.setProperty('--pct', (axis / AXIS_MAX * 100).toFixed(3) + '%');
    $$('.chip').forEach(function (btn) {
      const cy = Number(btn.dataset.year);
      btn.classList.toggle('is-current', cy === y && btn.closest('.period-card') && btn.closest('.period-card').dataset.id === period.id);
    });
  }
  function activatePeriodUI(period) {
    $$('.period-card').forEach(function (el) { el.classList.toggle('is-active', el.dataset.id === period.id); });
    $$('.era-seg').forEach(function (el) { el.classList.toggle('is-active', el.dataset.id === period.id); });
    if (!state.playing && !state.dragging && !isMobile()) {
      const active = $('.period-card.is-active');
      if (active && active.scrollIntoView) active.scrollIntoView({ block: 'nearest', behavior: REDUCED ? 'auto' : 'smooth' });
    }
  }

  /* ---------------- building the static interface ---------------- */
  function buildDynastyRail() {
    let html = '';
    CFG.groups.forEach(function (g) {
      if (!g.ids.some(function (id) { return !!PERIOD_BY_ID[id]; })) return;
      html += '<div class="rail-group-title">' + escapeHtml(g.title) + '</div>';
      g.ids.forEach(function (id) {
        const p = PERIOD_BY_ID[id]; if (!p) return;
        const hier = p.hierarchy.map(function (h) { return '<span class="h-step">' + escapeHtml(h) + '</span>'; }).join('<span class="h-arrow">›</span>');
        const chips = (p.chips || []).map(function (c) {
          return '<button type="button" class="chip" data-year="' + c[0] + '"><span class="cy">' + formatYear(c[0]) + '</span><span>' + escapeHtml(c[1]) + '</span></button>';
        }).join('');
        html += '<article class="period-card" data-id="' + p.id + '" style="--tint:' + p.tint + '">' +
          '<button type="button" class="period-head" data-period="' + p.id + '" aria-expanded="false" title="进入' + escapeHtml(p.full) + '">' +
          '<span class="period-bar"></span>' +
          '<span class="period-main"><span class="period-name">' + escapeHtml(p.name) + '</span><span class="period-years">' + periodRangeLabel(p) + '</span></span>' +
          '<span class="period-chev">›</span></button>' +
          '<div class="period-detail">' +
          '<p class="period-summary">' + escapeHtml(p.summary) + '</p>' +
          '<div class="period-hier"><span class="h-label">层级</span>' + hier + '</div>' +
          '<div class="chips">' + chips + '</div>' +
          '<p class="period-county-note">' + escapeHtml(p.countyNote || '') + '</p>' +
          '</div></article>';
      });
    });
    dom.dynastyList.innerHTML = html;
  }
  function buildEraBand() {
    let html = '';
    PERIODS.forEach(function (p, i) {
      const next = PERIODS[i + 1];
      const startY = p.from;
      const endY = next ? Math.min(p.to, next.from - 1) : p.to;
      if (endY < startY) return;
      const a0 = yearToAxis(startY), a1 = yearToAxis(endY);
      const left = a0 / AXIS_COUNT * 100, width = (a1 - a0 + 1) / AXIS_COUNT * 100;
      html += '<div class="era-seg" data-id="' + p.id + '" title="' + escapeHtml(p.name + ' ' + periodRangeLabel(p)) + '" style="left:calc(' + left.toFixed(4) + '% + 0.5px);width:calc(' + width.toFixed(4) + '% - 1px);background:' + p.tint + '">' +
        (width >= 4.2 ? '<span>' + escapeHtml(p.name.replace('·', '')) + '</span>' : '') + '</div>';
    });
    dom.eraBand.innerHTML = html;
    let ticks = '';
    const tickList = ERA_BAND_BASE_TICKS.filter(function (t) { return t[0] < YMAX; });
    tickList.push([YMAX, YMAX >= 2026 ? '2026 今' : formatYear(YMAX)]);
    tickList.forEach(function (t, i) {
      const pct = yearToAxis(t[0]) / AXIS_MAX * 100;
      const cls = 'track-tick' + (i === 0 ? ' tick-start' : '') + (i === tickList.length - 1 ? ' tick-end' : '');
      ticks += '<span class="' + cls + '" style="left:' + pct.toFixed(3) + '%">' + t[1] + '</span>';
    });
    dom.trackTicks.innerHTML = ticks;
  }
  function bindStaticUI() {
    dom.yearSlider.min = '0'; dom.yearSlider.max = String(AXIS_MAX);
    dom.yearSlider.addEventListener('input', function () {
      state.dragging = true;
      const y = axisToYear(clamp(Number(dom.yearSlider.value), 0, AXIS_MAX));
      setYear(y, { source: 'slider', dragging: true });
    });
    const endDrag = function () { if (state.dragging) { state.dragging = false; syncPeriodScroll(); } };
    dom.yearSlider.addEventListener('change', endDrag);
    dom.yearSlider.addEventListener('pointerup', endDrag);
    dom.yearSlider.addEventListener('pointercancel', endDrag);
    dom.yearInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); commitYearInput(); dom.yearInput.blur(); }
      else if (e.key === 'Escape') { e.preventDefault(); dom.yearInput.value = formatYear(state.year); dom.yearInput.blur(); }
    });
    // Blur must not discard a valid year the user typed.  In particular,
    // clicking 「跳转」 moves focus out of the field before its click event,
    // so the old handler reset the value to the previous year first.
    dom.yearInput.addEventListener('blur', function () {
      const typed = parseYearField();
      if (typed !== null && typed !== state.year) { commitYearInput(); return; }
      dom.yearInput.value = formatYear(state.year);
    });
    dom.yearGo.addEventListener('click', function () { commitYearInput(); });
    // Commit before the button takes focus, so even an invalid entry is
    // validated (rather than silently reverted) when 「跳转」 is pressed.
    dom.yearGo.addEventListener('pointerdown', function () {
      if (document.activeElement === dom.yearInput) commitYearInput();
    });
    dom.yearInput.addEventListener('focus', function () { dom.yearInput.select(); });
    dom.yearBack.addEventListener('click', function () { stepYear(-1); });
    dom.yearFwd.addEventListener('click', function () { stepYear(1); });
    dom.playBtn.addEventListener('click', togglePlay);
    $$('#speedSeg button').forEach(function (b) {
      b.addEventListener('click', function () {
        state.speed = Number(b.dataset.speed) || 1;
        $$('#speedSeg button').forEach(function (x) { x.classList.toggle('is-on', x === b); });
      });
    });
    dom.prevPeriod.addEventListener('click', function () { gotoAdjacentPeriod(-1); });
    dom.nextPeriod.addEventListener('click', function () { gotoAdjacentPeriod(1); });
    dom.todayBtn.addEventListener('click', function () { stopPlay(); setYear(YMAX, { source: 'today', fit: true }); });
    dom.brandBtn.addEventListener('click', function () { stopPlay(); goToPeriod(PERIOD_BY_ID[CFG.year.focusPeriod], { year: CFG.year.initial, fit: true }); });

    dom.dynastyList.addEventListener('click', function (e) {
      const chip = e.target.closest('.chip');
      if (chip) {
        e.preventDefault(); e.stopPropagation();
        const y = Number(chip.dataset.year);
        stopPlay(); setYear(y, { source: 'chip' });
        return;
      }
      const head = e.target.closest('.period-head');
      if (head) {
        const p = PERIOD_BY_ID[head.dataset.period];
        if (!p) return;
        stopPlay();
        if (p.id === state.periodId) {
          const active = $('.period-card.is-active');
          if (active && active.scrollIntoView) active.scrollIntoView({ block: 'nearest', behavior: REDUCED ? 'auto' : 'smooth' });
        } else {
          goToPeriod(p, { fit: true });
        }
      }
    });
    dom.eraBand.addEventListener('click', function (e) {
      const seg = e.target.closest('.era-seg'); if (!seg) return;
      const p = PERIOD_BY_ID[seg.dataset.id]; if (!p) return;
      stopPlay(); goToPeriod(p, { fit: true });
    });

    // map controls
    dom.zoomInBtn.addEventListener('click', function () { zoomBy(1.35); });
    dom.zoomOutBtn.addEventListener('click', function () { zoomBy(1 / 1.35); });
    dom.fitBtn.addEventListener('click', fitCurrentPeriod);
    if (dom.eurasiaBtn) dom.eurasiaBtn.addEventListener('click', fitEurasia);
    dom.layersBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      const show = dom.layerPanel.hidden;
      dom.layerPanel.hidden = !show;
      dom.layersBtn.classList.toggle('is-on', show);
      dom.layersBtn.setAttribute('aria-expanded', String(show));
    });
    document.addEventListener('click', function (e) {
      if (!dom.layerPanel.hidden && !e.target.closest('#layerPanel') && !e.target.closest('#layersBtn')) {
        dom.layerPanel.hidden = true; dom.layersBtn.classList.remove('is-on'); dom.layersBtn.setAttribute('aria-expanded', 'false');
      }
    });
    dom.layerPanel.addEventListener('change', function (e) {
      const input = e.target.closest('input[data-layer]'); if (!input) return;
      state.layers[input.dataset.layer] = input.checked;
      state.clickHistory.length = 0;
      if (!input.checked) {
        if (input.dataset.layer === 'counties' && state.selected && (state.selected.kind === 'county' || state.selected.kind === 'parcel' || state.selected.kind === 'fallback' || state.selected.kind === 'early')) closePlaceCard();
        if (input.dataset.layer === 'prefectures' && state.selected && state.selected.kind === 'pref') closePlaceCard();
      }
      updateLegendMeta();
      invalidateHierView();
      forgetHover(); requestDraw();
    });
    if (dom.drillBack) dom.drillBack.addEventListener('click', function () { collapseDrill(); });
    if (dom.drillCrumbs) dom.drillCrumbs.addEventListener('click', function (e) {
      const btn = e.target.closest('.drill-crumb'); if (!btn) return;
      drillToDepth(Number(btn.dataset.depth));
    });

    // modal
    dom.aboutBtn.addEventListener('click', openAbout);
    dom.aboutClose.addEventListener('click', closeAbout);
    dom.aboutModal.addEventListener('click', function (e) { if (e.target === dom.aboutModal) closeAbout(); });

    // global keys
    document.addEventListener('keydown', onGlobalKey);

    // resize
    if (window.ResizeObserver) {
      const ro = new ResizeObserver(function () { handleResize(); });
      ro.observe(dom.mapStage);
    }
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', function () { setTimeout(handleResize, 120); });
    document.addEventListener('visibilitychange', function () { if (document.hidden) stopPlay(); });
  }
  function commitYearInput() {
    const y = parseYearField();
    if (y === null) {
      dom.yearInput.classList.add('is-error');
      showToast('请输入 ' + formatYear(YMIN) + ' 至 ' + formatYear(YMAX) + ' 之间的年份；西历无公元 0 年');
      dom.yearInput.value = formatYear(state.year);
      setTimeout(function () { dom.yearInput.classList.remove('is-error'); }, 500);
      return;
    }
    stopPlay();
    // The field's blur event and the Go button can both call this for the
    // same entry; do not rebuild the map twice.
    if (y === state.year) { dom.yearInput.value = formatYear(y); return; }
    setYear(y, { source: 'input' });
  }
  function stepYear(delta) {
    stopPlay();
    const axis = clamp(yearToAxis(state.year) + delta, 0, AXIS_MAX);
    setYear(axisToYear(axis), { source: 'step' });
  }
  function gotoAdjacentPeriod(dir) {
    const idx = PERIODS.findIndex(function (p) { return p.id === state.periodId; });
    const target = PERIODS[clamp(idx + dir, 0, PERIODS.length - 1)];
    if (!target || target.id === state.periodId) return;
    stopPlay(); goToPeriod(target, { fit: true });
  }
  function goToPeriod(period, opts) {
    opts = opts || {};
    if (!period) return;
    stopPlay();
    const y = opts.year !== undefined ? opts.year : (period.focus !== undefined ? period.focus : period.from);
    setYear(y, { source: 'period', fit: opts.fit !== false });
    activePeriodScroll(period);
  }
  function activePeriodScroll(period) {
    if (isMobile()) return;
    setTimeout(function () {
      const el = document.querySelector('.period-card[data-id="' + period.id + '"]');
      if (el && el.scrollIntoView) {
        try { el.scrollIntoView({ block: 'nearest', behavior: REDUCED ? 'auto' : 'smooth' }); } catch (e) { el.scrollIntoView(); }
      }
    }, 60);
  }
  function syncPeriodScroll() { if (!state.dragging) { /* scrolling is managed by activatePeriodUI */ } }
  function fitCurrentPeriod() {
    if (!state.phase) return;
    stopPlay();
    state.clickHistory.length = 0;
    fitToPeriodContent(state.period, state.phase, { animate: true });
  }
  function fitEurasia() {
    stopPlay();
    state.clickHistory.length = 0;
    const padding = isMobile() ? 18 : 24;
    state.fitTarget = { bounds: EURASIA_BOUNDS, padding: padding };
    state.autoView = true;
    animateView(computeFit(EURASIA_BOUNDS, padding, state.w, state.h), 620);
  }

  /* ---------------- playing ---------------- */
  function updatePlayUI() {
    if (!dom.playBtn) return;
    dom.playBtn.classList.toggle('is-playing', state.playing);
    dom.playBtn.querySelector('.play-icon').textContent = state.playing ? '❚❚' : '▶';
    dom.playBtn.querySelector('.play-label').textContent = state.playing ? '暂停演进' : '自动演进';
    dom.playBtn.title = state.playing ? '暂停自动演进（空格）' : '自动演进（空格）';
  }
  function startPlay() {
    if (state.playing) return;
    if (state.year >= YMAX) setYear(YMIN, { source: 'play' });
    state.playing = true; state.playPos = yearToAxis(state.year); state.playLast = performance.now();
    updatePlayUI();
    cancelAnimationFrame(state.playRaf);
    state.playRaf = requestAnimationFrame(playTick);
  }
  function stopPlay() {
    if (!state.playing) { cancelAnimationFrame(state.playRaf); return; }
    state.playing = false; cancelAnimationFrame(state.playRaf); updatePlayUI();
  }
  function togglePlay() { if (state.playing) stopPlay(); else startPlay(); }
  function playTick(ts) {
    if (!state.playing) return;
    const dt = Math.min(120, Math.max(0, ts - state.playLast));
    state.playLast = ts;
    const rate = 6.2 * state.speed; // years per second
    state.playPos = Math.min(AXIS_MAX, state.playPos + rate * dt / 1000);
    const targetAxis = Math.floor(state.playPos);
    const targetYear = axisToYear(targetAxis);
    if (targetYear !== state.year) setYear(targetYear, { source: 'play' });
    if (targetAxis >= AXIS_MAX) { state.playing = false; updatePlayUI(); return; }
    state.playRaf = requestAnimationFrame(playTick);
  }

  /* ---------------- search ---------------- */
  function buildSearchIndex() {
    searchIndex = [];
    PERIODS.forEach(function (p) {
      searchIndex.push({ kind: 'period', type: '朝代', cls: 'is-period', label: p.full, sub: p.from + '—' + p.to + ' · ' + p.name + '：' + p.summary.slice(0, 44) + '…', year: p.focus, keywords: [p.name, p.full, p.id, p.summary] });
    });
    Object.keys(RUL.regimes).forEach(function (id) {
      const reg = RUL.regimes[id];
      reg.reigns.forEach(function (reign) {
        if (reign.start > YMAX) return; // dormant periods after the current cutoff
        const name = reign.name + (reign.personal ? ' · ' + reign.personal : '');
        searchIndex.push({
          kind: 'year', type: '帝王', cls: '', label: name, year: reign.start,
          sub: (reg.full || reg.name) + ' · ' + (reign.title || '') + ' · ' + formatYearRange(reign.start, reign.end),
          keywords: [reign.name, reign.personal, reg.name, reg.full, reign.title]
        });
        if (reign.eras) {
          reign.eras.forEach(function (era) {
            if (era.s > YMAX) return;
            searchIndex.push({
              kind: 'year', type: '年号', cls: '', label: era.n, year: era.s,
              sub: (reg.full || reg.name) + ' · ' + reign.name + (reign.personal ? ' ' + reign.personal : '') + ' · ' + formatYear(era.s) + '—' + formatYear(era.e),
              keywords: [era.n, reg.name, reg.full, reign.name, reign.personal]
            });
          });
        }
      });
    });
  }
  function suggestionEntries() {
    const wanted = ['贞观', '开元', '天宝', '康熙', '乾隆', '永乐', '洪武', '绍兴'];
    const out = [];
    wanted.forEach(function (n) {
      const e = searchIndex.find(function (x) { return x.type === '年号' && x.label === n; });
      if (e) out.push(e);
    });
    if (out.length < 8) searchIndex.filter(function (x) { return x.kind === 'period'; }).slice(0, 5).forEach(function (x) { out.push(x); });
    return out;
  }
  function searchEntries(q) {
    const query = q.trim().toLowerCase();
    if (!query) return { list: suggestionEntries(), hint: '热门年号与时期' };
    const parsed = parseYearInput(q);
    const numericLike = /^(公元前?|前|公元|西元|[-−])?\s*\d{1,4}\s*年?$/.test(q.trim());
    if (parsed !== null) {
      const list = [{ kind: 'year', type: '年份', cls: 'is-year', label: formatYearCN(parsed), sub: '跳至 ' + formatYear(parsed) + ' 年 · 查看彼时舆图与帝王', year: parsed }];
      const exact = searchIndex.filter(function (e) { return e.label.toLowerCase() === query && e.kind === 'year'; }).slice(0, 4);
      return { list: list.concat(exact), hint: '' };
    }
    if (numericLike) {
      return { list: [], empty: '请输入 ' + formatYear(YMIN) + ' 至 ' + formatYear(YMAX) + ' 之间的年份。西历无公元 0 年。' };
    }
    const seen = new Set(), scored = [];
    for (let i = 0; i < searchIndex.length; i++) {
      const e = searchIndex[i];
      const label = e.label.toLowerCase();
      let score = 0;
      if (label === query) score = 100;
      else if (label.indexOf(query) === 0) score = 86;
      else if (label.indexOf(query) !== -1) score = 68;
      else if ((e.keywords || []).some(function (k) { return k && String(k).toLowerCase().indexOf(query) !== -1; })) score = 44;
      else if (e.sub && e.sub.toLowerCase().indexOf(query) !== -1) score = 24;
      if (score > 0) {
        const key = e.type + '|' + e.label + '|' + e.year;
        if (!seen.has(key)) { seen.add(key); scored.push({ e: e, score: score, i: i }); }
      }
    }
    scored.sort(function (a, b) { return b.score - a.score || a.e.year - b.e.year || a.i - b.i; });
    const list = scored.slice(0, 20).map(function (x) { return x.e; });
    return { list: list };
  }
  function updateSearch(show) {
    const q = dom.searchInput.value;
    const res = searchEntries(q);
    searchView = res.list || []; searchSel = searchView.length ? 0 : -1;
    let html = '';
    if (res.hint) html += '<div class="sr-hint">' + escapeHtml(res.hint) + '</div>';
    if (res.empty) html += '<div class="sr-empty">' + escapeHtml(res.empty) + '</div>';
    if (searchView.length) {
      html += searchView.map(function (e, i) {
        return '<button type="button" class="sr-item' + (i === searchSel ? ' is-sel' : '') + '" data-i="' + i + '" role="option">' +
          '<span class="sr-type ' + e.cls + '">' + escapeHtml(e.type) + '</span>' +
          '<span class="sr-body"><span class="sr-label">' + escapeHtml(e.label) + '</span><span class="sr-sub">' + escapeHtml(e.sub || '') + '</span></span></button>';
      }).join('');
    }
    if (!res.hint && !res.empty && !searchView.length) html = '<div class="sr-empty">没有找到匹配的年号或朝代。<br>可试试「贞观」「康熙」「开元」或直接输入年份。</div>';
    dom.searchResults.innerHTML = html;
    dom.searchResults.hidden = !(show === true);
    dom.searchInput.setAttribute('aria-expanded', String(show === true));
  }
  function selectSearch(i) {
    const e = searchView[i]; if (!e) return;
    closeSearch(true);
    dom.searchInput.blur();
    stopPlay();
    setYear(e.year, { source: 'search', fit: true });
  }
  function closeSearch(keepText) {
    dom.searchResults.hidden = true;
    dom.searchInput.setAttribute('aria-expanded', 'false');
    if (!keepText) dom.searchInput.value = '';
    searchSel = -1;
  }
  function bindSearch() {
    dom.searchInput.addEventListener('focus', function () { updateSearch(true); });
    dom.searchInput.addEventListener('input', function () { updateSearch(true); });
    dom.searchInput.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown' && searchView.length) { e.preventDefault(); searchSel = (searchSel + 1) % searchView.length; updateSearch(true); }
      else if (e.key === 'ArrowUp' && searchView.length) { e.preventDefault(); searchSel = (searchSel - 1 + searchView.length) % searchView.length; updateSearch(true); }
      else if (e.key === 'Enter') { e.preventDefault(); if (searchView.length) selectSearch(searchSel >= 0 ? searchSel : 0); }
      else if (e.key === 'Escape') { e.preventDefault(); closeSearch(); dom.searchInput.blur(); }
    });
    dom.searchResults.addEventListener('mousedown', function (e) {
      const item = e.target.closest('.sr-item'); if (!item) return;
      e.preventDefault();
      selectSearch(Number(item.dataset.i));
    });
    dom.searchResults.addEventListener('mousemove', function (e) {
      const item = e.target.closest('.sr-item'); if (!item) return;
      const i = Number(item.dataset.i);
      if (i !== searchSel) { searchSel = i; $$('.sr-item', dom.searchResults).forEach(function (x) { x.classList.toggle('is-sel', Number(x.dataset.i) === i); }); }
    });
    document.addEventListener('pointerdown', function (e) {
      if (dom.searchResults.hidden) return;
      if (!e.target.closest('#searchBox')) { dom.searchResults.hidden = true; dom.searchInput.setAttribute('aria-expanded', 'false'); }
    });
  }

  /* ---------------- modal & keys ---------------- */
  function openAbout() {
    aboutReturnFocus = document.activeElement;
    dom.aboutModal.hidden = false;
    document.body.style.overflow = 'hidden';
    if (dom.aboutClose) dom.aboutClose.focus();
  }
  function closeAbout() {
    dom.aboutModal.hidden = true;
    document.body.style.overflow = '';
    if (aboutReturnFocus && aboutReturnFocus.focus) { try { aboutReturnFocus.focus(); } catch (e) {} }
  }
  function onGlobalKey(e) {
    // Inputs and the search box handle their own keys; never act on the same
    // keydown twice (e.g. Escape closing search must not also drill up).
    if (e.defaultPrevented) return;
    // Leave browser shortcuts (Ctrl+F find, Ctrl+±, Ctrl/⌘+G, …) alone.
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target, tag = (t && t.tagName || '').toLowerCase(), typing = tag === 'input' || tag === 'textarea' || tag === 'select' || (t && t.isContentEditable);
    if (e.key === 'Escape') {
      if (!dom.aboutModal.hidden) { closeAbout(); return; }
      if (!dom.layerPanel.hidden) { dom.layerPanel.hidden = true; dom.layersBtn.classList.remove('is-on'); dom.layersBtn.setAttribute('aria-expanded', 'false'); return; }
      if (!dom.placeCard.hidden) { closePlaceCard(); return; }
      if (state.drillPath && state.drillPath.length) { collapseDrill(); return; }
    }
    if (!dom.aboutModal.hidden) return;
    if (typing) return;
    if (e.key === 'Backspace' && state.drillPath && state.drillPath.length) { e.preventDefault(); collapseDrill(); return; }
    if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); dom.searchInput.focus(); dom.searchInput.select(); return; }
    if (e.code === 'Space') {
      if (tag === 'button' || tag === 'a' || (t && t.getAttribute && t.getAttribute('role') === 'button')) return;
      e.preventDefault();
      if (e.repeat) return;
      togglePlay(); return;
    }
    if (e.key === 'ArrowLeft') { e.preventDefault(); stepYear(e.shiftKey ? -10 : -1); return; }
    if (e.key === 'ArrowRight') { e.preventDefault(); stepYear(e.shiftKey ? 10 : 1); return; }
    if (e.key === 'PageUp') { e.preventDefault(); gotoAdjacentPeriod(-1); return; }
    if (e.key === 'PageDown') { e.preventDefault(); gotoAdjacentPeriod(1); return; }
    if (e.key === 'f' || e.key === 'F') { e.preventDefault(); fitCurrentPeriod(); return; }
    if (e.key === 'g' || e.key === 'G') { e.preventDefault(); fitEurasia(); return; }
    if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomBy(1.3); return; }
    if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomBy(1 / 1.3); return; }
  }

  /* ---------------- map engine ---------------- */
  function mapSize() {
    const r = dom.mapStage.getBoundingClientRect();
    return { w: Math.max(1, Math.round(r.width)), h: Math.max(1, Math.round(r.height)) };
  }
  function handleResize() {
    if (!dom.mapCanvas) return;
    const size = mapSize();
    if (size.w < 2 || size.h < 2) return;
    const changed = size.w !== state.w || size.h !== state.h;
    if (changed) {
      // A pending fit animation was computed for the old viewport; cancel it
      // before recomputing, otherwise it would overwrite the new fit.
      stopAnim();
      if (state.drag) { state.drag = null; dom.mapStage.classList.remove('is-dragging'); }
      state.w = size.w; state.h = size.h;
    }
    const cw = Math.round(state.w * state.dpr), ch = Math.round(state.h * state.dpr);
    const bufferChanged = dom.mapCanvas.width !== cw || dom.mapCanvas.height !== ch;
    if (bufferChanged) { dom.mapCanvas.width = cw; dom.mapCanvas.height = ch; }
    if (!changed && !bufferChanged) return;
    state.refScale = computeFit(EAST_BOUNDS, 26, state.w, state.h).scale;
    // The basemap is now Eurasia only.  Let the user zoom out far enough to
    // see the complete Europe+Asia outline without the old rectangular cuts.
    state.minScale = Math.min(state.refScale * 0.62, computeFit(EURASIA_BOUNDS, 24, state.w, state.h).scale);
    if (changed) {
      if (state.autoView && state.fitTarget && state.fitTarget.bounds) {
        state.view = computeFit(state.fitTarget.bounds, state.fitTarget.padding, state.w, state.h);
        state.viewW = state.w; state.viewH = state.h;
      } else if (!state.view.scale) {
        state.view = computeFit(EAST_BOUNDS, 26, state.w, state.h); state.viewW = state.w; state.viewH = state.h;
      } else {
        // keep the geographic center while the viewport changes
        const oldW = state.viewW || state.w, oldH = state.viewH || state.h;
        state.view = { cx: state.view.cx, cy: state.view.cy, scale: state.view.scale * Math.min(state.w / oldW, state.h / oldH) };
        state.viewW = state.w; state.viewH = state.h;
      }
      forgetHover();
    }
    if (!state.view.scale) state.view = computeFit(EAST_BOUNDS, 26, state.w, state.h);
    requestDraw();
    refreshHoverAfterView();
  }
  function initMapEngine() {
    dom.mapCanvas = $('#mapCanvas'); dom.ctx = dom.mapCanvas.getContext('2d');
    dom.mapStage = $('#mapStage');
    state.dpr = Math.min(window.devicePixelRatio || 1, 2.2);
    try { state.dpr = Math.max(state.dpr, 1); } catch (e) {}
    makePatterns();
    bindMapEvents();
    handleResize();
    prepareGeo();
  }
  function makePatterns() {
    // water ripples
    const wc = document.createElement('canvas'); wc.width = 96; wc.height = 56;
    const w = wc.getContext('2d');
    w.strokeStyle = 'rgba(70,96,89,.11)'; w.lineWidth = 1; w.lineCap = 'round';
    for (let row = 0; row < 3; row++) {
      const y = 12 + row * 18;
      for (let x = -12; x < 110; x += 32) {
        w.beginPath(); w.moveTo(x + 8, y + 3);
        w.bezierCurveTo(x + 14, y - 4, x + 20, y - 4, x + 25, y + 1);
        w.stroke();
      }
    }
    state.waterPattern = wc;
    // culture hatch
    const cc = document.createElement('canvas'); cc.width = 12; cc.height = 12;
    const c = cc.getContext('2d');
    c.strokeStyle = 'rgba(192,146,62,.62)'; c.lineWidth = 1.15; c.lineCap = 'square';
    for (let k = -12; k < 24; k += 6) {
      c.beginPath(); c.moveTo(k, 12); c.lineTo(k + 12, 0); c.stroke();
    }
    state.culturePattern = cc;
  }
  function bindMapEvents() {
    const canvas = dom.mapCanvas;
    canvas.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      // A second finger/secondary pointer must not replace an active drag.
      if (state.drag) return;
      stopAnim();
      hideTooltip();
      closeLayerPanel();
      const r = canvas.getBoundingClientRect();
      state.pointerInside = true;
      state.pointer.x = e.clientX - r.left; state.pointer.y = e.clientY - r.top;
      state.autoView = false;
      state.drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, cx: state.view.cx, cy: state.view.cy, scale: state.view.scale, moved: false };
      try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
      dom.mapStage.classList.add('is-dragging');
      updateHoverCursor();
    });
    canvas.addEventListener('pointermove', function (e) {
      const r = canvas.getBoundingClientRect();
      state.pointerInside = true;
      state.pointer.x = e.clientX - r.left; state.pointer.y = e.clientY - r.top;
      if (state.drag && e.pointerId === state.drag.id) {
        const dx = e.clientX - state.drag.sx, dy = e.clientY - state.drag.sy;
        if (!state.drag.moved && Math.abs(dx) + Math.abs(dy) > 3) {
          state.drag.moved = true; state.clickHistory.length = 0; hideTooltip(); forgetHover();
        }
        if (state.drag.moved) {
          const v = state.view;
          state.view.cx = state.drag.cx - dx / state.drag.scale;
          state.view.cy = state.drag.cy + dy / state.drag.scale;
          requestDraw();
        }
        return;
      }
      if (e.pointerType === 'touch') return;
      scheduleHover();
    });
    const endDrag = function (e) {
      if (!state.drag || e.pointerId !== state.drag.id) return;
      const d = state.drag; state.drag = null;
      dom.mapStage.classList.remove('is-dragging');
      try { canvas.releasePointerCapture(e.pointerId); } catch (err) {}
      if (!d.moved) {
        const r = canvas.getBoundingClientRect();
        const px = e.clientX - r.left, py = e.clientY - r.top;
        // Remember the state just before this click.  If the browser turns
        // the next click into a double-click zoom, the pair is rolled back so
        // a double-click can never expand two drill levels by accident.
        recordMapClick(px, py);
        handleMapClick(px, py, e);
      } else {
        state.autoView = false;
      }
      requestDraw();
      // An expansion starts a view animation; that animation refreshes hover
      // when it finishes, so avoid showing a tooltip mid-flight.
      if (!state.anim) scheduleHover();
    };
    const cancelDrag = function (e) {
      if (!state.drag) return;
      if (e && e.pointerId !== undefined && e.pointerId !== state.drag.id) return;
      const id = state.drag.id;
      state.drag = null;
      dom.mapStage.classList.remove('is-dragging');
      try { canvas.releasePointerCapture(id); } catch (err) {}
      state.clickHistory.length = 0;
      hideTooltip(); forgetHover();
      requestDraw();
      if (state.pointerInside) scheduleHover();
    };
    canvas.addEventListener('pointerup', endDrag);
    // pointercancel / lostpointercapture mean the gesture was aborted; they
    // must never be treated as a tap (which could expand a unit).
    canvas.addEventListener('pointercancel', cancelDrag);
    canvas.addEventListener('lostpointercapture', function (e) {
      if (state.drag && e.pointerId === state.drag.id) cancelDrag(e);
    });
    canvas.addEventListener('pointerleave', function () {
      state.pointerInside = false;
      if (!state.drag) { hideTooltip(); forgetHover(); }
    });
    canvas.addEventListener('wheel', function (e) {
      e.preventDefault();
      const r = canvas.getBoundingClientRect();
      state.pointerInside = true;
      state.pointer.x = e.clientX - r.left; state.pointer.y = e.clientY - r.top;
      if (!e.deltaY) return;
      // Normalize line/page wheel modes and bound the per-event jump so one
      // high-resolution wheel notch cannot teleport across the whole map.
      const unit = e.deltaMode === 1 ? 16 : (e.deltaMode === 2 ? Math.max(1, state.h) : 1);
      const factor = clamp(Math.exp(-e.deltaY * unit * 0.0013), 0.55, 1.8);
      zoomAt(e.clientX, e.clientY, factor);
    }, { passive: false });
    canvas.addEventListener('dblclick', function (e) {
      e.preventDefault();
      restoreClickPair();
      zoomAt(e.clientX, e.clientY, 1.7);
    });
    canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  }
  // Double-click zoom shares the same pointer with the single-click drill-down.
  // Keep a short rollback record per tap so the dblclick handler can undo the
  // two click actions before zooming, keeping single clicks instantaneous.
  function clickSnapshot() {
    return {
      drillPath: state.drillPath ? state.drillPath.slice() : [],
      selected: state.selected || null,
      placeHidden: !!(dom.placeCard && dom.placeCard.hidden),
      view: { cx: state.view.cx, cy: state.view.cy, scale: state.view.scale },
      autoView: state.autoView,
      fitTarget: state.fitTarget ? { bounds: state.fitTarget.bounds ? state.fitTarget.bounds.slice() : null, padding: state.fitTarget.padding } : null
    };
  }
  function recordMapClick(px, py) {
    state.clickHistory.push({ t: performance.now(), x: px, y: py, snap: clickSnapshot() });
    if (state.clickHistory.length > 4) state.clickHistory.shift();
  }
  function restoreClickSnapshot(snap) {
    if (!snap) return;
    stopAnim();
    state.drillPath = snap.drillPath.slice();
    state.selected = snap.selected;
    if (dom.placeCard) {
      if (!snap.placeHidden && snap.selected) renderPlaceCard(snap.selected);
      else dom.placeCard.hidden = true;
    }
    state.view = { cx: snap.view.cx, cy: snap.view.cy, scale: snap.view.scale };
    state.autoView = snap.autoView;
    state.fitTarget = snap.fitTarget ? { bounds: snap.fitTarget.bounds ? snap.fitTarget.bounds.slice() : null, padding: snap.fitTarget.padding } : null;
    state.hover = null; hideTooltip();
    invalidateHierView();
    updateDrillUI();
    requestDraw();
  }
  function restoreClickPair() {
    const history = state.clickHistory;
    if (history.length < 2) { history.length = 0; return false; }
    const first = history[history.length - 2], second = history[history.length - 1];
    const paired = (second.t - first.t) <= 1000 && Math.abs(first.x - second.x) <= 14 && Math.abs(first.y - second.y) <= 14;
    history.length = 0;
    if (!paired) return false;
    restoreClickSnapshot(first.snap);
    return true;
  }
  function closeLayerPanel() {
    if (!dom.layerPanel.hidden) { dom.layerPanel.hidden = true; dom.layersBtn.classList.remove('is-on'); dom.layersBtn.setAttribute('aria-expanded', 'false'); }
  }
  function stopAnim() { if (state.anim) { cancelAnimationFrame(state.anim.raf); state.anim = null; } }
  // Hover depends on the projected view; refresh it once a view animation has
  // settled instead of leaving a tooltip/highlight from the old transform.
  function refreshHoverAfterView() {
    if (state.pointerInside && !state.drag) scheduleHover();
  }
  function animateView(target, duration) {
    stopAnim();
    if (!target) return;
    forgetHover();
    if (REDUCED || !duration) {
      state.view = { cx: target.cx, cy: target.cy, scale: target.scale };
      requestDraw();
      refreshHoverAfterView();
      return;
    }
    const from = { cx: state.view.cx, cy: state.view.cy, scale: state.view.scale };
    // Zoom feels constant-rate when the scale changes geometrically; linear
    // scale interpolation makes the last portion of a zoom-in rush.
    const scaleRatio = (from.scale > 0 && target.scale > 0) ? target.scale / from.scale : 1;
    const start = performance.now();
    const a = { raf: 0 };
    state.anim = a;
    function tick(ts) {
      if (state.anim !== a) return;
      const t = clamp((ts - start) / duration, 0, 1), e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      state.view = {
        cx: from.cx + (target.cx - from.cx) * e,
        cy: from.cy + (target.cy - from.cy) * e,
        scale: from.scale * Math.pow(scaleRatio, e)
      };
      requestDraw();
      if (t < 1) a.raf = requestAnimationFrame(tick);
      else { state.anim = null; refreshHoverAfterView(); }
    }
    a.raf = requestAnimationFrame(tick);
  }
  function fitToPeriodContent(period, ph, opts) {
    opts = opts || {};
    if (!period) return;
    let bounds;
    if (period.id === 'prc') {
      bounds = [72, 14.5, 135.5, 54.5];
    } else {
      // Fit to the Chinese polities of the current phase (main + concurrent
      // regimes + protectorates).  Neighbouring countries no longer enlarge
      // the viewport just because they are present on the map.
      let feats = [];
      if (ph) {
        if (ph.cul && ph.cul._polysP && ph.cul._polysP.length) {
          feats.push(ph.cul);
        } else {
          ph.po.forEach(function (f) {
            if (f.r === 'neighbor') return;
            if (!f._polysP || !f._polysP.length) return;
            feats.push(f);
          });
        }
      }
      if (!feats.length && ph) feats = ph.po.slice();
      if (feats.length) {
        let b = [Infinity, Infinity, -Infinity, -Infinity];
        feats.forEach(function (f) {
          const bl = f._bl; if (!bl || !isFinite(bl[0])) return;
          b[0] = Math.min(b[0], bl[0]); b[1] = Math.min(b[1], bl[1]); b[2] = Math.max(b[2], bl[2]); b[3] = Math.max(b[3], bl[3]);
        });
        if (!isFinite(b[0])) bounds = EAST_BOUNDS;
        else bounds = [Math.max(60, b[0] - 2), Math.max(-3, b[1] - 2), Math.min(152, b[2] + 2), Math.min(58, b[3] + 2)];
      } else bounds = EAST_BOUNDS;
      if (period.id === 'qing' || period.id === 'yuan') bounds = [Math.max(60, bounds[0]), Math.max(-3, bounds[1]), Math.min(148, bounds[2]), Math.min(56, bounds[3])];
    }
    const padding = opts.padding !== undefined ? opts.padding : (isMobile() ? 22 : 38);
    state.fitTarget = { bounds: bounds, padding: padding };
    const target = computeFit(bounds, padding, state.w, state.h);
    state.autoView = true;
    animateView(target, opts.animate === false || opts.initial ? 0 : 620);
  }
  function zoomAt(clientX, clientY, factor) {
    stopAnim();
    const r = dom.mapCanvas.getBoundingClientRect();
    const px = clientX - r.left, py = clientY - r.top;
    const v = state.view, w = state.w, h = state.h;
    const wx = v.cx + (px - w / 2) / v.scale, wy = v.cy - (py - h / 2) / v.scale;
    const minScale = state.minScale || state.refScale * 0.62, maxScale = state.refScale * 60;
    const ns = clamp(v.scale * factor, minScale, maxScale);
    const ncx = wx - (px - w / 2) / ns, ncy = wy + (py - h / 2) / ns;
    state.view = { cx: ncx, cy: ncy, scale: ns }; state.autoView = false; state.fitTarget = null;
    state.clickHistory.length = 0;
    forgetHover(); requestDraw(); refreshHoverAfterView();
  }
  function zoomBy(factor) {
    stopAnim();
    const v = state.view;
    const minScale = state.minScale || state.refScale * 0.62, maxScale = state.refScale * 60;
    state.view = { cx: v.cx, cy: v.cy, scale: clamp(v.scale * factor, minScale, maxScale) };
    state.autoView = false; state.fitTarget = null; state.clickHistory.length = 0;
    forgetHover(); requestDraw(); refreshHoverAfterView();
  }
  function getZoomFactor() { return state.refScale ? state.view.scale / state.refScale : 1; }
  function worldAt(px, py) {
    const v = state.view;
    return [v.cx + (px - state.w / 2) / v.scale, v.cy - (py - state.h / 2) / v.scale];
  }
  function screenOfProjected(x, y) {
    const v = state.view;
    return [(x - v.cx) * v.scale + state.w / 2, state.h / 2 - (y - v.cy) * v.scale];
  }
  function screenOfLonLat(lon, lat) { const p = project(lon, lat); return screenOfProjected(p[0], p[1]); }
  function screenBBox(f) {
    const bp = f._bp, v = state.view;
    return [(bp[0] - v.cx) * v.scale + state.w / 2, state.h / 2 - (bp[3] - v.cy) * v.scale, (bp[2] - v.cx) * v.scale + state.w / 2, state.h / 2 - (bp[1] - v.cy) * v.scale];
  }
  function visibleFeature(f, margin) {
    const b = screenBBox(f); const m = margin === undefined ? 70 : margin;
    return !(b[2] < -m || b[0] > state.w + m || b[3] < -m || b[1] > state.h + m);
  }

  function requestDraw() {
    if (state.drawRaf) return;
    state.drawRaf = requestAnimationFrame(function () { state.drawRaf = 0; draw(); });
  }
  function pathForFeature(ctx, f) {
    const P = f._polysP, v = state.view, s = v.scale, cx = v.cx, cy = v.cy, ox = state.w / 2, oy = state.h / 2;
    for (let pi = 0; pi < P.length; pi++) {
      const poly = P[pi];
      for (let ri = 0; ri < poly.length; ri++) {
        const ring = poly[ri];
        for (let i = 0; i < ring.length; i++) {
          const x = (ring[i][0] - cx) * s + ox, y = oy - (ring[i][1] - cy) * s;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.closePath();
      }
    }
  }
  function tracePolyPath(ctx, poly) {
    const v = state.view, s = v.scale, cx = v.cx, cy = v.cy, ox = state.w / 2, oy = state.h / 2;
    for (let ri = 0; ri < poly.length; ri++) {
      const ring = poly[ri];
      for (let i = 0; i < ring.length; i++) {
        const x = (ring[i][0] - cx) * s + ox, y = oy - (ring[i][1] - cy) * s;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
    }
  }
  function fillFeature(ctx, f, style, alpha) {
    if (!f._polysP) return;
    ctx.save(); ctx.fillStyle = style; ctx.globalAlpha = alpha;
    for (let pi = 0; pi < f._polysP.length; pi++) {
      ctx.beginPath(); tracePolyPath(ctx, f._polysP[pi]); ctx.fill('evenodd');
    }
    ctx.restore();
  }
  function roleOrder(f) { return f.r === 'neighbor' ? 0 : (f.r === 'protectorate' ? 1 : (f.r === 'vassal' || f.r === 'rival' ? 2 : 3)); }
  // 周边政权按人工审定的时期/地域范围筛选。数据本身仍保留全部邻居，
  // 这里只改变绘制、标签与点击命中，便于以后增补或恢复某些方向。
  function neighborInScope(f, period) {
    if (!NSCOPE) return true;
    const scope = NSCOPE.periods[period && period.id];
    if (scope === 'all') return true;
    if (!scope || !scope.length) return false;
    const region = NSCOPE.regionOf[f && f.n];
    return !!region && scope.indexOf(region) !== -1;
  }
  function neighborScopeText(period) {
    if (!NSCOPE || !period) return '只显示本期交流较多的邻近文明';
    const scope = NSCOPE.periods[period.id];
    if (scope === 'all') return '全部邻近政权（本期不做筛选）';
    if (!scope || !scope.length) return '本期不显示周边政权';
    return '只显示：' + scope.map(function (r) { return NSCOPE.regionLabels[r] || r; }).join('、');
  }
  function scopedNeighborNames() {
    if (!state.phase) return [];
    return state.phase.po.filter(function (f) {
      return (f.r || 'neighbor') === 'neighbor' && neighborInScope(f, state.period);
    }).map(function (f) { return f.n; });
  }

  // The base map and its labels only change when the view, year, layer set or
  // drill path changes.  Hover / selection redraws used to rebuild every path,
  // run the label layout and re-rasterise the whole atlas just to move one
  // highlight outline.  They now composite two cached off-screen layers and
  // draw only the cheap highlight pass on top; cache keys are derived from
  // the actual render inputs so every mutation path invalidates safely.
  const renderObjIds = new WeakMap();
  let renderObjSeq = 0;
  function renderObjId(o) {
    if (!o) return 0;
    let id = renderObjIds.get(o);
    if (!id) { id = ++renderObjSeq; renderObjIds.set(o, id); }
    return id;
  }
  function renderCacheKey() {
    const v = state.view, l = state.layers || {}, path = state.drillPath || [];
    let pk = '';
    for (let i = 0; i < path.length; i++) pk += (path[i] ? renderObjId(path[i]) : 0) + '.';
    return [
      state.year, state.periodId || '', state.countyKey || '',
      state.phase ? (state.phase.key || '') + '@' + state.phase.f : '',
      renderObjId(state.hierarchy), state.hierarchy ? state.hierarchy.nodes.length : 0,
      pk,
      l.counties ? 1 : 0, l.prefectures ? 1 : 0, l.neighbors ? 1 : 0, l.culture ? 1 : 0, l.rivers ? 1 : 0,
      v.cx, v.cy, v.scale, state.w, state.h, state.dpr, state.refScale,
      state._parcelDetailOn ? 1 : 0
    ].join('|');
  }
  function renderLayerCanvases() {
    let rl = state.renderLayers;
    const cw = Math.max(1, Math.round(state.w * state.dpr));
    const ch = Math.max(1, Math.round(state.h * state.dpr));
    if (!rl) {
      const base = document.createElement('canvas');
      const labels = document.createElement('canvas');
      rl = state.renderLayers = {
        base: base, labels: labels, baseCtx: base.getContext('2d'), labelCtx: labels.getContext('2d'),
        key: null, cw: 0, ch: 0
      };
    }
    if (rl.cw !== cw || rl.ch !== ch) {
      rl.base.width = cw; rl.base.height = ch;
      rl.labels.width = cw; rl.labels.height = ch;
      rl.cw = cw; rl.ch = ch; rl.key = null;
    }
    return rl;
  }
  function paintBase(ctx, zoom, phase, period, layers) {
    const w = state.w, h = state.h, v = state.view;
    const gc = state.geo;

    // water
    ctx.fillStyle = '#d9d5c6'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = ctx.createPattern(state.waterPattern, 'repeat'); ctx.fillRect(0, 0, w, h);

    // land base
    if (gc && gc.land) {
      ctx.beginPath();
      for (let i = 0; i < gc.land.length; i++) {
        const L = gc.land[i], bb = L.bb;
        if ((bb[2] - v.cx) * v.scale + w / 2 < -40 || (bb[0] - v.cx) * v.scale + w / 2 > w + 40 || h / 2 - (bb[3] - v.cy) * v.scale > h + 40 || h / 2 - (bb[1] - v.cy) * v.scale < -40) continue;
        const p = L.p;
        for (let k = 0; k < p.length; k++) {
          const x = (p[k][0] - v.cx) * v.scale + w / 2, y = h / 2 - (p[k][1] - v.cy) * v.scale;
          if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.closePath();
      }
      ctx.fillStyle = '#e9e1cf'; ctx.fill('nonzero');
      ctx.strokeStyle = 'rgba(43,54,47,.24)'; ctx.lineWidth = 0.8; ctx.stroke();
    }

    // lakes
    if (gc && gc.lakes && gc.lakes.length) {
      ctx.beginPath();
      for (let i = 0; i < gc.lakes.length; i++) {
        const L = gc.lakes[i], bb = L.bb, p = L.p;
        if ((bb[2] - v.cx) * v.scale + w / 2 < -20 || (bb[0] - v.cx) * v.scale + w / 2 > w + 20 || h / 2 - (bb[3] - v.cy) * v.scale > h + 20 || h / 2 - (bb[1] - v.cy) * v.scale < -20) continue;
        for (let k = 0; k < p.length; k++) { const x = (p[k][0] - v.cx) * v.scale + w / 2, y = h / 2 - (p[k][1] - v.cy) * v.scale; if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
        ctx.closePath();
      }
      ctx.fillStyle = 'rgba(130,158,160,.22)'; ctx.fill('nonzero');
      ctx.strokeStyle = 'rgba(74,105,110,.24)'; ctx.lineWidth = 0.6; ctx.stroke();
    }

    // Every historical fill/border below shares Natural Earth's land mask.
    // This removes the old sea incursions (Bohai, coastal shelves, etc.).
    ctx.save();
    clipToLand(ctx);

    if (state.hierarchy) drawHierarchy(ctx, phase, period, zoom, layers);
    else drawPolities(ctx, phase, period, zoom, layers);

    // Cultural sphere: one pre-dissolved geometry per phase, so internal
    // borders between its member polities vanish instead of producing
    // overlapping or doubling hatch lines.
    const cfeat = (layers.culture && phase) ? cultureFeatures(phase, period) : [];
    if (cfeat.length) {
      const pattern = ctx.createPattern(state.culturePattern, 'repeat');
      const hatchAlpha = period.id === 'prc' ? 0.44 : 0.36;
      ctx.save();
      for (let ci = 0; ci < cfeat.length; ci++) {
        const cf = cfeat[ci];
        if (!visibleFeature(cf, 90)) continue;
        // Very light gold wash + hatch makes the sphere legible over both
        // warm and cool polity tints without masking their identity.
        fillFeature(ctx, cf, 'rgba(196,151,67,.055)', 1);
        fillFeature(ctx, cf, pattern, hatchAlpha);
      }
      ctx.restore();
    }

    // rivers
    if (layers.rivers && gc && gc.rivers) {
      ctx.save();
      ctx.beginPath();
      for (let i = 0; i < gc.rivers.length; i++) {
        const rv = gc.rivers[i], lines = rv.lines;
        for (let li = 0; li < lines.length; li++) {
          const ln = lines[li];
          let started = false;
          for (let k = 0; k < ln.length; k++) {
            const x = (ln[k][0] - v.cx) * v.scale + w / 2, y = h / 2 - (ln[k][1] - v.cy) * v.scale;
            if (x < -80 || x > w + 80 || y < -80 || y > h + 80) { started = false; continue; }
            if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
          }
        }
      }
      ctx.strokeStyle = 'rgba(68,111,122,.36)'; ctx.lineWidth = zoom > 2.6 ? 1.15 : 0.8; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
      ctx.restore();
    }

    // Region boundaries from the atlas hand-drawn high-level polygons.  They
    // are clipped to the current cultural union as well as to land, so they
    // stop at the same outer border instead of crossing it or running out to
    // sea.  A solid inner stroke also avoids dashed edges accumulating where
    // two regions share the same boundary.
    // These schematic region lines are only drawn when no CHGIS cell layer is
    // on screen.  With cells visible, their independently simplified borders
    // would cross the real prefecture/county polygon edges (the "boundaries do
    // not coincide" artefact); the province labels stay, and the cell mosaic
    // supplies the actual internal boundaries.
    const cellLayerOn = !!(state.countyData && (layers.counties || layers.prefectures));
    if (!state.hierarchy && phase && phase.rg && phase.rg.length && period.id !== 'prc' && !cellLayerOn) {
      ctx.save();
      if (phase.cul) clipToFeature(ctx, phase.cul);
      ctx.beginPath();
      phase.rg.forEach(function (r) { if (visibleFeature(r, 80)) pathForFeature(ctx, r); });
      ctx.strokeStyle = 'rgba(246,241,229,.52)'; ctx.lineWidth = 2.4; ctx.stroke();
      ctx.strokeStyle = 'rgba(53,59,49,.34)'; ctx.lineWidth = 0.9; ctx.setLineDash([]); ctx.stroke();
      ctx.restore();
    }

    ctx.restore();

    // Europe–Asia continental divide.  It crosses both land and the Caspian /
    // Black Sea, so it is drawn outside the land clip.  A pale under-stroke
    // keeps the dashed line readable over dark polity fills.
    drawContinentalDivide(ctx, zoom);

    // county / prefecture cells and boundaries.  Cell polygons are clipped
    // to land + the active cultural sphere inside drawCounties, while county
    // seats stay unclipped.  The sphere outline is drawn afterwards so cell
    // fills and borders can never cover or double it.
    if (!state.hierarchy && state.countyData && (layers.counties || layers.prefectures)) drawCounties(ctx, zoom, layers, period);
    if (!state.hierarchy && state.period && state.period.id === 'zhanguo' && state.year >= -403 && state.year < -221) drawEarlyPoints(ctx, zoom);

    if (cfeat.length) {
      ctx.save();
      ctx.globalAlpha = 0.28; ctx.strokeStyle = 'rgba(255,250,236,.92)'; ctx.lineWidth = 3.2; ctx.setLineDash([]);
      ctx.beginPath();
      cfeat.forEach(function (f) { if (visibleFeature(f, 90)) pathForFeature(ctx, f); });
      ctx.stroke();
      ctx.globalAlpha = 0.9; ctx.strokeStyle = 'rgba(145,101,27,.86)'; ctx.lineWidth = 1.55; ctx.setLineDash([7, 4]);
      ctx.beginPath();
      cfeat.forEach(function (f) { if (visibleFeature(f, 90)) pathForFeature(ctx, f); });
      ctx.stroke();
      ctx.restore();
    }
  }

  function draw() {
    if (!dom.ctx || !state.w) return;
    const ctx = dom.ctx, w = state.w, h = state.h, v = state.view;
    if (!v.scale) return;
    const t0 = performance.now();
    ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
    const zoom = getZoomFactor();
    const phase = state.phase, period = state.period, layers = state.layers;
    applyParcelDetail(zoom);
    const key = renderCacheKey();
    const rl = renderLayerCanvases();
    const cached = rl.key === key;
    let baseMs = 0, labelMs = 0;
    if (!cached) {
      const bctx = rl.baseCtx, lctx = rl.labelCtx, d = state.dpr;
      const tb = performance.now();
      bctx.setTransform(d, 0, 0, d, 0, 0);
      bctx.clearRect(0, 0, w, h);
      paintBase(bctx, zoom, phase, period, layers);
      baseMs = +(performance.now() - tb).toFixed(2);
      const tl = performance.now();
      lctx.setTransform(d, 0, 0, d, 0, 0);
      lctx.clearRect(0, 0, w, h);
      drawLabels(lctx, zoom, layers, phase, period);
      labelMs = +(performance.now() - tl).toFixed(2);
      rl.key = key;
    }
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(rl.base, 0, 0, w, h);
    // highlight selected & hovered county (cheap; reused layers stay cached)
    drawHighlights(ctx);
    ctx.drawImage(rl.labels, 0, 0, w, h);
    updateScaleBar();
    if (dom.mapHint) dom.mapHint.classList.toggle('is-hidden', zoom >= 1.75);
    updateHoverCursor();
    state._renderStats = { cached: cached, labelsRecomputed: !cached, key: key, baseMs: baseMs, labelMs: labelMs, drawMs: +(performance.now() - t0).toFixed(2) };
  }

  function drawContinentalDivide(ctx, zoom) {
    const gc = state.geo, v = state.view, w = state.w, h = state.h;
    if (!gc || !gc.divide || gc.divide.length < 2) return;
    const pts = gc.divide;
    ctx.save();
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < pts.length; i++) {
      const x = (pts[i][0] - v.cx) * v.scale + w / 2;
      const y = h / 2 - (pts[i][1] - v.cy) * v.scale;
      if (i === 0) { ctx.moveTo(x, y); started = true; } else { ctx.lineTo(x, y); }
    }
    if (!started) { ctx.restore(); return; }
    ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(250,246,237,.62)';
    ctx.lineWidth = zoom > 1.6 ? 3.2 : 2.6;
    ctx.stroke();
    ctx.setLineDash([7, 5]);
    ctx.strokeStyle = 'rgba(105,72,34,.62)';
    ctx.lineWidth = zoom > 1.6 ? 1.35 : 1.05;
    ctx.stroke();
    ctx.restore();
  }

  function hslaToHex(h, s, l) {
    h = ((h % 360) + 360) % 360; s = clamp(s, 0, 100) / 100; l = clamp(l, 0, 100) / 100;
    const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
    let r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; } else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; } else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; } else { r = c; b = x; }
    return '#' + [r, g, b].map(function (v) {
      return Math.round((v + m) * 255).toString(16).padStart(2, '0');
    }).join('');
  }
  function rootNodeOf(node) {
    let r = node;
    while (r && r.parent) r = r.parent;
    return r;
  }
  function rootUnitBaseHex(node) {
    let r = node;
    while (r.parent) r = r.parent;
    const f = r.feature || {};
    if (f._baseColor && /^#[0-9a-fA-F]{6}$/.test(f._baseColor)) return f._baseColor;
    if (state.period && /^#[0-9a-fA-F]{6}$/.test(state.period.tint || '')) return state.period.tint;
    return '#b8862b';
  }
  function hierarchyJimiLevel(node) {
    let level = null;
    for (let cur = node; cur; cur = cur.parent) {
      if (cur.kind !== 'pref' && cur.kind !== 'parcel' && cur.kind !== 'county') continue;
      const lv = jimiLevelForCell(cur.feature || {});
      if (lv && levelOrder(lv) > levelOrder(level)) level = lv;
    }
    return level;
  }
  function rootPolityFillHex(node) {
    const r = rootNodeOf(node);
    if (r && r.feature && r.feature.r === 'neighbor') return '#7c8979';
    if (r && r.kind === 'polity') {
      const p = polityPaint(r.feature, state.period);
      if (/^#[0-9a-fA-F]{6}$/.test(p.fill)) return p.fill;
    }
    return rootUnitBaseHex(node);
  }
  function nodeFillHex(node) {
    if (node._fillColor) return node._fillColor;
    if (!node.parent) { node._fillColor = rootUnitBaseHex(node); return node._fillColor; }
    // Every descendant is derived from the ROOT colour (not from its parent's
    // already-shifted tint), so repeated drill-downs never drift into neon
    // yellows/greens.  A xuanwei / native-office prefecture (and everything
    // beneath it) inherits the lighter control-tier tone of the root colour.
    let rootFill = rootPolityFillHex(node);
    const jimiLevel = hierarchyJimiLevel(node);
    if (jimiLevel) rootFill = lightenRegimeColor(rootFill, levelLighten(jimiLevel));
    const base = hexToHsl(rootFill);
    const depth = node.depth || 1;
    const sh = HIER_SHIFTS[(node._colorIndex + depth * 3) % HIER_SHIFTS.length];
    node._fillColor = hslaToHex(base.h + sh[0], clamp(base.s + sh[1], 18, 74),
      clamp(base.l + sh[2], 30, jimiLevel ? 82 : 70));
    return node._fillColor;
  }
  function nodePaint(node) {
    // A navigation-only wrapper must not look like a new historical
    // prefecture/province: inherit the parent fill exactly and draw no
    // boundary of its own.  Its label explains that this is an unassigned
    // gap group, not a sourced polygon.
    if (node && node._synthetic && node.parent) {
      const base = nodePaint(node.parent);
      return { fill: base.fill, alpha: base.alpha, stroke: base.stroke, lw: 0, dash: null };
    }
    if (!node.parent && node.kind === 'polity') {
      const p = polityPaint(node.feature, state.period);
      return { fill: p.fill, alpha: p.alpha, stroke: p.stroke, lw: p.lw, dash: p.dash };
    }
    const hex = nodeFillHex(node);
    const kind = node.kind;
    if (kind === 'fallback') {
      // Clearly distinguishable from a real county polygon: a pale parchment
      // wash plus dashed edge of the same authoritative parent outline.
      return {
        fill: '#e7d8bd', alpha: 0.52,
        stroke: 'rgba(92,71,40,.66)', lw: 0.9, dash: [5, 3]
      };
    }
    const alpha = kind === 'region' ? 0.84 : (kind === 'pref' ? 0.82 : 0.86);
    return {
      fill: hex, alpha: alpha,
      stroke: kind === 'pref' || kind === 'parcel' ? 'rgba(42,34,23,.62)' : 'rgba(38,44,38,.56)',
      lw: kind === 'region' ? 1.1 : (kind === 'pref' ? 0.95 : 0.72), dash: null
    };
  }
  function drawHierarchy(ctx, phase, period, zoom, layers) {
    const h = state.hierarchy; if (!h) return;
    const expandedSet = getHierView().expanded;
    const v = state.view, w = state.w, hh = state.h;
    const points = [];
    const polys = [];
    // v1.20: collect the frontier first, then paint all fills, all strokes,
    // and only then the points.  Filling/stroking one node at a time let a
    // child's fill hide the shared edge of the next sibling and let a
    // prefecture outline disappear under its own counties.  The reverse stroke
    // pass draws children before parents, so the opened parent outline is
    // always the last line on top.
    function withNodeClip(node, fn) {
      const par = node.parent;
      // Every hierarchical child is painted through its parent's polygon.  The
      // parent is the visible administrative container, so a sourced child
      // (a 道, a CHGIS prefecture, or a 1911 county parcel) must never spill
      // outside it and draw a boundary across a neighbouring polity.  This is
      // the same geometric rule used for 1911 parcels under a prefCell; the
      // source geometry itself is left untouched.
      if (par && par.feature && par.feature._polysP && par.feature._polysP.length && !node._outsideParent) {
        ctx.save();
        ctx.beginPath(); pathForFeature(ctx, par.feature);
        ctx.clip('evenodd');
        fn();
        ctx.restore();
      } else fn();
    }
    function drawPolygonFill(node) {
      const f = node.feature;
      if (!f || !f._polysP || !f._polysP.length) return;
      const paint = nodePaint(node);
      const outsideCulture = node.kind === 'polity' && node.role === 'neighbor' && phase.cul;
      function paintFill() { fillFeature(ctx, f, paint.fill, paint.alpha); }
      if (outsideCulture) {
        ctx.save();
        ctx.beginPath(); pathForFeature(ctx, phase.cul);
        ctx.rect(-10000, -10000, w + 20000, hh + 20000);
        ctx.clip('evenodd');
        withNodeClip(node, paintFill);
        ctx.restore();
      } else {
        withNodeClip(node, paintFill);
      }
    }
    function drawPolygonStroke(node) {
      const f = node.feature;
      if (!f || !f._polysP || !f._polysP.length) return;
      if (f._synthGroup) return; // navigation-only fallback, never a sourced border
      const paint = nodePaint(node);
      const outsideCulture = node.kind === 'polity' && node.role === 'neighbor' && phase.cul;
      function paintStroke() {
        // A gapfix patch is appended as another polygon, not dissolved into
        // the target outline.  Both the filled original hole ring and the
        // patch's own ring would otherwise be stroked as an administrative
        // border inside the polity.  Clip the stroke to the outside of the
        // feature's complete geometry and use a doubled line width: only the
        // outer half of the line remains, and every internal seam disappears.
        if (f._gapPatched) {
          ctx.save();
          ctx.beginPath(); pathForFeature(ctx, f);
          ctx.rect(-10000, -10000, w + 20000, hh + 20000);
          ctx.clip('evenodd');
          ctx.beginPath(); pathForFeature(ctx, f);
          ctx.globalAlpha = 1; ctx.strokeStyle = paint.stroke; ctx.lineWidth = paint.lw * 2;
          ctx.setLineDash(paint.dash || []); ctx.lineJoin = 'round'; ctx.stroke(); ctx.setLineDash([]);
          ctx.restore();
          return;
        }
        ctx.beginPath(); pathForFeature(ctx, f);
        ctx.globalAlpha = 1; ctx.strokeStyle = paint.stroke; ctx.lineWidth = paint.lw;
        ctx.setLineDash(paint.dash || []); ctx.lineJoin = 'round'; ctx.stroke(); ctx.setLineDash([]);
      }
      if (outsideCulture) {
        ctx.save();
        ctx.beginPath(); pathForFeature(ctx, phase.cul);
        ctx.rect(-10000, -10000, w + 20000, hh + 20000);
        ctx.clip('evenodd');
        withNodeClip(node, paintStroke);
        ctx.restore();
      } else {
        withNodeClip(node, paintStroke);
      }
    }
    function visit(node) {
      const kids = expandedSet.has(node) ? visibleChildrenOf(node, layers) : [];
      if (!node.point) polys.push(node);
      if (kids.length) {
        // `未分县` cells are the base of a prefecture's subdivision, so they
        // must paint before the real county parcels that overlay them.
        const ordered = kids.slice().sort(function (a, b) {
          const av = a.kind === 'fallback' ? 0 : 1, bv = b.kind === 'fallback' ? 0 : 1;
          return av - bv;
        });
        for (let i = 0; i < ordered.length; i++) visit(ordered[i]);
      } else if (node.point) points.push(node);
    }
    for (let i = 0; i < h.roots.length; i++) {
      const root = h.roots[i];
      if (!nodeVisibleInLayers(root, layers)) continue;
      visit(root);
    }
    for (let i = 0; i < polys.length; i++) drawPolygonFill(polys[i]);
    for (let i = polys.length - 1; i >= 0; i--) drawPolygonStroke(polys[i]);
    // Point units are drawn above polygons, as before (county seats above
    // their parcels).
    for (let i = 0; i < points.length; i++) {
      const node = points[i], a = node.anchor;
      if (!a) continue;
      const q = project(a[0], a[1]);
      const x = (q[0] - v.cx) * v.scale + w / 2, y = hh / 2 - (q[1] - v.cy) * v.scale;
      if (x < -8 || x > w + 8 || y < -8 || y > hh + 8) continue;
      if (node.kind === 'county') {
        const r = zoom >= 6 ? 3.0 : zoom >= 3 ? 2.45 : zoom >= 1.6 ? 1.85 : 1.15;
        const fillA = zoom >= 2.75 ? 0.85 : zoom >= 1.6 ? 0.72 : 0.5;
        const strokeA = zoom >= 2.75 ? 0.82 : zoom >= 1.6 ? 0.65 : 0.5;
        ctx.save();
        ctx.beginPath(); drawSeatDot(ctx, x, y, r);
        ctx.fillStyle = 'rgba(84,57,32,' + fillA + ')';
        ctx.strokeStyle = 'rgba(252,247,236,' + strokeA + ')'; ctx.lineWidth = zoom >= 2.75 ? 0.85 : 0.45;
        ctx.fill(); ctx.stroke(); ctx.restore();
      } else if (node.kind === 'early') {
        ctx.save();
        ctx.fillStyle = 'rgba(108,74,44,.85)'; ctx.strokeStyle = 'rgba(250,246,236,.85)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(x, y, zoom > 2 ? 3.2 : 2.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.restore();
      } else if (node.kind === 'pref') {
        ctx.save(); ctx.translate(x, y); ctx.rotate(Math.PI / 4);
        ctx.fillStyle = 'rgba(253,249,240,.95)'; ctx.strokeStyle = 'rgba(120,78,32,.9)'; ctx.lineWidth = 1.2;
        ctx.fillRect(-2.8, -2.8, 5.6, 5.6); ctx.strokeRect(-2.8, -2.8, 5.6, 5.6); ctx.restore();
      } else {
        ctx.save(); ctx.fillStyle = 'rgba(60,58,46,.8)';
        ctx.beginPath(); ctx.arc(x, y, 2, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      }
    }
    // Navigation-only 省道/府州未详 groups carry a small dashed diamond at
    // their anchor.  It is separate from sourced place markers, always
    // clickable even when real sibling polygons cover the inherited outline,
    // and the matching hover/card text says this is a fallback menu group.
    const front = getHierView().frontier;
    for (let i = 0; i < front.length; i++) {
      const node = front[i];
      if (!(node._synthetic || node._overlapMarker) || !node.anchor) continue;
      const q = project(node.anchor[0], node.anchor[1]);
      const x = (q[0] - v.cx) * v.scale + w / 2, y = hh / 2 - (q[1] - v.cy) * v.scale;
      if (x < -8 || x > w + 8 || y < -8 || y > hh + 8) continue;
      ctx.save(); ctx.translate(x, y); ctx.rotate(Math.PI / 4);
      ctx.fillStyle = 'rgba(253,249,240,.9)'; ctx.strokeStyle = 'rgba(120,85,42,.82)';
      ctx.lineWidth = 1; ctx.setLineDash([2.2, 1.6]);
      ctx.fillRect(-4.2, -4.2, 8.4, 8.4); ctx.strokeRect(-4.2, -4.2, 8.4, 8.4);
      ctx.setLineDash([]); ctx.restore();
    }
  }

  function drawPolities(ctx, phase, period, zoom, layers) {
    if (!phase) return;
    const arr = phase.po.slice().sort(function (a, b) { return roleOrder(a) - roleOrder(b); });
    const v = state.view, w = state.w, h = state.h;
    for (let i = 0; i < arr.length; i++) {
      const f = arr[i];
      const role = f.r || 'neighbor';
      if (role === 'neighbor' && (!layers.neighbors || !neighborInScope(f, period))) continue;
      if (!visibleFeature(f, 110)) continue;
      const paint = polityPaint(f, period);
      // External neighbours are painted only outside the cultural sphere, so
      // their fill/border can never tint or double the common outer boundary.
      const outsideCulture = role === 'neighbor' && phase.cul;
      if (outsideCulture) {
        ctx.save();
        ctx.beginPath(); pathForFeature(ctx, phase.cul);
        ctx.rect(-10000, -10000, w + 20000, h + 20000);
        ctx.clip('evenodd');
      }
      fillFeature(ctx, f, paint.fill, paint.alpha);
      ctx.beginPath(); pathForFeature(ctx, f);
      ctx.globalAlpha = 1; ctx.strokeStyle = paint.stroke; ctx.lineWidth = paint.lw;
      ctx.setLineDash(paint.dash || []);
      ctx.stroke(); ctx.setLineDash([]);
      if (outsideCulture) ctx.restore();
    }
  }

  function drawSeatDot(ctx, x, y, r) {
    ctx.moveTo(x + r, y);
    ctx.arc(x, y, r, 0, Math.PI * 2);
  }

  // CK3-like historical cells: the polygons are real CHGIS geometry, never a
  // synthesized Voronoi tiling. Small translucent parchment overlays give the
  // subdivisions a readable, coherent patchwork without inventing borders.
  const COUNTY_CELL_MIN_ZOOM = 4.5;
  // Subdivisions stay inside the colour family of the regime that owns them.
  // Only a very small hue/lightness shift remains, so prefacture cells read as
  // one polity colour rather than as a rainbow mosaic.
  const CELL_SHIFTS = [
    [0, 0, 1.5], [2, 1.5, 3.5], [-2, -1.5, -0.5],
    [4, 2, 5.5], [-4, -2, 0.5], [0, -3, 2.5],
  ];
  const cellPaletteCache = Object.create(null);
  function hexToHsl(hex) {
    let s = String(hex || '#b8862b').replace('#', '');
    if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
    const r = parseInt(s.slice(0, 2), 16) / 255, g = parseInt(s.slice(2, 4), 16) / 255, b = parseInt(s.slice(4, 6), 16) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
    let h = 0, sat = 0;
    if (max !== min) {
      const d = max - min;
      sat = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
    }
    return { h: h, s: sat * 100, l: l * 100 };
  }
  function getCellPalette(baseColor) {
    const hex = baseColor || '#b8862b';
    if (cellPaletteCache[hex]) return cellPaletteCache[hex];
    const base = hexToHsl(hex);
    const palette = CELL_SHIFTS.map(function (sh) {
      const h = (base.h + sh[0] + 360) % 360;
      const s = Math.max(0, Math.min(100, base.s + sh[1]));
      const l = Math.max(0, Math.min(100, base.l + sh[2]));
      return 'hsla(' + h.toFixed(1) + ',' + s.toFixed(1) + '%,' + l.toFixed(1) + '%,0.36)';
    });
    cellPaletteCache[hex] = palette;
    return palette;
  }
  function cellHashLevel(s) {
    let h = 2166136261;
    s = String(s || '');
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0) % CELL_SHIFTS.length;
  }
  function cellLevel(f, key) {
    if (f._cellLevel === undefined) f._cellLevel = cellHashLevel(key);
    return f._cellLevel;
  }
  function cellFill(f, key, palette) {
    return palette[cellLevel(f, key)];
  }
  function fillCell(ctx, f, style) {
    ctx.beginPath(); pathForFeature(ctx, f); ctx.fillStyle = style; ctx.fill('evenodd');
  }
  function cellRegimeAt(f) {
    const key = (state.phase ? state.phase.key + '@' + state.phase.f : '') + ':' + state.year;
    if (f._regimeCacheKey === key) return f._regimeCache;
    let anchor = f.xy || f.c || null;
    if (!anchor && f._bl && isFinite(f._bl[0])) anchor = [(f._bl[0] + f._bl[2]) / 2, (f._bl[1] + f._bl[3]) / 2];
    let best = null, bestRank = -1;
    if (anchor && state.phase && state.phase._colorized) {
      for (let i = 0; i < state.phase.po.length; i++) {
        const p = state.phase.po[i], role = p.r || 'neighbor';
        if (role === 'neighbor') continue;
        const rank = role === 'protectorate' ? 4 : (role === 'rival' ? 3 : (role === 'vassal' ? 2 : 1));
        if (rank <= bestRank) continue;
        if (p._bl && (anchor[0] < p._bl[0] || anchor[0] > p._bl[2] || anchor[1] < p._bl[1] || anchor[1] > p._bl[3])) continue;
        if (pointInFeature(p, anchor)) { best = p; bestRank = rank; }
      }
    }
    f._regimeCacheKey = key; f._regimeCache = best;
    return best;
  }
  function cellPaintInfo(f) {
    const key = (state.phase ? state.phase.key + '@' + state.phase.f : '') + ':' + state.year;
    if (f._paintCacheKey === key) return f._paintCache;
    const hit = cellRegimeAt(f);
    const jimi = jimiLevelForCell(f);
    let base = hit ? hit._baseColor : NEUTRAL_CELL_COLOR;
    let level = hit ? (hit._controlLevel || 'direct') : 'direct';
    if (jimi && levelOrder(jimi) > levelOrder(level)) level = jimi;
    const limb = COLOR_LEVELS[level];
    const jimiLike = level !== 'direct' || !!limb && levelOrder(level) > 0;
    let style;
    if (jimiLike) {
      const c = hexToRgb(lightenRegimeColor(base, levelLighten(level)));
      style = 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',0.92)';
    } else {
      style = getCellPalette(base)[cellLevel(f, f.p || f.n || '')];
    }
    const info = { style: style, base: base, level: level, jimi: jimiLike, hit: hit };
    f._paintCacheKey = key; f._paintCache = info;
    return info;
  }
  function fillCellsByStyle(ctx, list, margin) {
    const groups = new Map();
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      if (!f.g || !f._polysP || !f._polysP.length) continue;
      if (!visibleFeature(f, margin)) continue;
      const style = cellPaintInfo(f).style;
      let group = groups.get(style);
      if (!group) { group = []; groups.set(style, group); }
      group.push(f);
    }
    groups.forEach(function (arr, style) {
      ctx.beginPath();
      for (let i = 0; i < arr.length; i++) pathForFeature(ctx, arr[i]);
      ctx.fillStyle = style;
      ctx.fill('evenodd');
    });
  }
  function prefHitList(cd) {
    if (!cd) return [];
    if (cd.prefHit) return cd.prefHit;
    const list = (cd.prefCells && cd.prefCells.length) ? cd.prefCells : ((cd.prefs || []).filter(function (f) { return f.g; }));
    cd.prefHit = list;
    return list;
  }
  function countCountySeatsIn(f) {
    if (!state.countyData || !state.countyData.counties) return 0;
    let n = 0, cs = state.countyData.counties;
    for (let i = 0; i < cs.length; i++) {
      const c = cs[i];
      if (c.xy && pointInFeature(f, c.xy)) n++;
    }
    return n;
  }
  function seatForParcel(b, cd) {
    if (b._seat && cd.counties && cd.counties.indexOf(b._seat) !== -1) return b._seat;
    if (!cd.counties || !cd.counties.length) return null;
    let any = null, near = null, nearD = 0.09;
    const bx = b.xy ? b.xy[0] : (b._anchor ? b._anchor[0] : null);
    const by = b.xy ? b.xy[1] : (b._anchor ? b._anchor[1] : null);
    for (let i = 0; i < cd.counties.length; i++) {
      const c = cd.counties[i]; if (!c.xy) continue;
      const inside = pointInFeature(b, c.xy);
      if (inside) {
        if (c.n === b.n) { b._seat = c; return c; }
        if (!any) any = c;
      }
      if (bx !== null && c.n === b.n) {
        const dx = c.xy[0] - bx, dy = c.xy[1] - by, d = dx * dx + dy * dy;
        if (d < nearD) { nearD = d; near = c; }
      }
    }
    if (near) { b._seat = near; return near; }
    if (any) { b._seat = any; return any; }
    return null;
  }

  function clipCellPolygons(ctx) {
    // Every cell polygon shares the same territory mask as the polity fill:
    // Natural Earth land plus the active cultural sphere.  Seat dots are drawn
    // later, outside this clip, so genuine county seats are never hidden.
    const cul = state.phase && state.phase.cul;
    if (cul) clipToFeature(ctx, cul);
    else clipToLand(ctx);
  }

  function drawCounties(ctx, zoom, layers, period) {
    const cd = state.countyData, v = state.view, w = state.w, h = state.h;
    const modern = state.countyKey === 'modern';
    const showCounties = layers.counties;
    const hasCountyCells = !modern && showCounties && zoom >= COUNTY_CELL_MIN_ZOOM && cd.bounds && cd.bounds.length > 0;
    const prefCells = !modern ? cd.prefCells : null;
    const mainTint = (state.phase && state.phase._mainColor) || period.tint;

    if (modern) {
      // Modern subdivisions are a real, current administrative layer.
      ctx.save();
      clipCellPolygons(ctx);
      if (showCounties) {
        ctx.beginPath();
        for (let i = 0; i < cd.counties.length; i++) {
          const f = cd.counties[i]; if (!visibleFeature(f, 20)) continue; pathForFeature(ctx, f);
        }
        ctx.fillStyle = rgba(mainTint, 0.075); ctx.fill('evenodd');
        ctx.save();
        ctx.strokeStyle = 'rgba(44,52,45,.33)';
        ctx.lineWidth = zoom > 5 ? 0.9 : (zoom > 2.6 ? 0.62 : 0.48);
        ctx.lineJoin = 'round';
        for (let i = 0; i < cd.counties.length; i++) {
          const f = cd.counties[i]; if (!visibleFeature(f, 10)) continue;
          ctx.beginPath(); pathForFeature(ctx, f); ctx.stroke();
        }
        ctx.restore();
      }
      if (layers.prefectures && cd.prefs) {
        ctx.save();
        ctx.beginPath();
        for (let i = 0; i < cd.prefs.length; i++) {
          const f = cd.prefs[i]; if (!f.g || !f._polysP || !f._polysP.length) continue;
          if (!visibleFeature(f, 20)) continue;
          pathForFeature(ctx, f);
        }
        ctx.strokeStyle = 'rgba(38,47,40,.5)'; ctx.lineWidth = zoom > 3.2 ? 1.55 : 1.1; ctx.lineJoin = 'round'; ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
      return;
    }

    // All historical cell polygons (prefecture fills/strokes and 1911 county
    // parcels) stay inside the territory mask.  The save is closed before
    // step 4 so county seats remain visible even just outside a simplified
    // cultural outline.
    ctx.save();
    clipCellPolygons(ctx);

    // 1. Prefecture cells, under the finer county cells.  They are filled only
    //    when the layer is on; lines are handled in step 3.
    if (layers.prefectures) {
      const fillSource = prefCells && prefCells.length ? prefCells : cd.prefs;
      if (fillSource && fillSource.length) {
        if (prefCells && hasCountyCells) {
          // At 1911 the county cells already form the main mosaic.  A uniform,
          // very light base wash fills the prefecture gaps without adding an
          // independently simplified prefecture line that could cross them.
          ctx.save();
          ctx.beginPath();
          for (let i = 0; i < prefCells.length; i++) {
            const p = prefCells[i]; if (!p.g || !visibleFeature(p, 20)) continue;
            pathForFeature(ctx, p);
          }
          ctx.fillStyle = 'rgba(255,248,235,0.026)'; ctx.fill('evenodd');
          ctx.restore();
        } else {
          ctx.save();
          fillCellsByStyle(ctx, fillSource, 20);
          ctx.restore();
        }
      }
    }

    // 2. 1911 county cells: real CHGIS polygons, cleaned/simplified with
    //    topology awareness.  They are clickable and never generated from
    //    county seats.
    if (hasCountyCells) {
      ctx.save();
      // The cleaned 1911 coverage is non-overlapping, so cells are grouped by
      // their (regime-aware) fill style and filled in a few large paths.  This
      // keeps the 1,971-cell mosaic draggable while staying inside the colour
      // family of the regime that owns each parcel.
      fillCellsByStyle(ctx, cd.bounds, 30);
      // stroke all cells in one path; shared topology was cleaned offline
      ctx.beginPath();
      for (let i = 0; i < cd.bounds.length; i++) {
        const b = cd.bounds[i]; if (!visibleFeature(b, 30)) continue;
        pathForFeature(ctx, b);
      }
      ctx.strokeStyle = 'rgba(58,41,23,.46)';
      ctx.lineWidth = zoom > 5 ? 0.95 : zoom > 2.4 ? 0.65 : 0.45;
      ctx.lineJoin = 'round'; ctx.stroke();
      ctx.restore();
    }

    // 3. Prefecture outlines.  At 1911, when county cells are visible, the
    //    boundary is implicit in the parent-coloured mosaic; skipping the
    //    independent prefecture stroke avoids the old "two layers do not
    //    coincide" visual problem.  With county cells hidden, prefecture
    //    cells remain available as a coarser interactive fallback.
    if (layers.prefectures) {
      const strokeSource = prefCells && prefCells.length ? prefCells : cd.prefs;
      const skipPrefStroke = !!(prefCells && hasCountyCells);
      if (strokeSource && strokeSource.length && !skipPrefStroke) {
        ctx.save();
        ctx.beginPath();
        for (let i = 0; i < strokeSource.length; i++) {
          const f = strokeSource[i]; if (!f.g || !f._polysP || !f._polysP.length) continue;
          if (!visibleFeature(f, 20)) continue;
          pathForFeature(ctx, f);
        }
        ctx.strokeStyle = 'rgba(38,47,40,.5)';
        ctx.lineWidth = zoom > 3.2 ? 1.55 : 1.1; ctx.lineJoin = 'round'; ctx.stroke();
        ctx.restore();
      }
    }
    ctx.restore();

    // 4. County seats (real CHGIS point records).
    if (showCounties) {
      const r = zoom >= 6 ? 3.0 : zoom >= 3 ? 2.45 : zoom >= 1.6 ? 1.85 : 1.15;
      const fillA = zoom >= 2.75 ? 0.85 : zoom >= 1.6 ? 0.72 : 0.5;
      const strokeA = zoom >= 2.75 ? 0.82 : zoom >= 1.6 ? 0.65 : 0.5;
      ctx.save();
      ctx.beginPath();
      for (let i = 0; i < cd.counties.length; i++) {
        const f = cd.counties[i]; if (!f.xy) continue;
        const q = project(f.xy[0], f.xy[1]);
        const x = (q[0] - v.cx) * v.scale + w / 2, y = h / 2 - (q[1] - v.cy) * v.scale;
        if (x < -6 || x > w + 6 || y < -6 || y > h + 6) continue;
        drawSeatDot(ctx, x, y, r);
      }
      ctx.fillStyle = 'rgba(84,57,32,' + fillA + ')';
      ctx.strokeStyle = 'rgba(252,247,236,' + strokeA + ')'; ctx.lineWidth = zoom >= 2.75 ? 0.85 : 0.45;
      ctx.fill(); ctx.stroke();
      ctx.restore();
    }
  }

  function drawEarlyPoints(ctx, zoom) {
    const pts = DATA.earlyCounties && DATA.earlyCounties[CFG.earlyCountySnapshot];
    if (!pts) return;
    const v = state.view, w = state.w, h = state.h;
    ctx.save();
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], xy = p.xy; const q = project(xy[0], xy[1]);
      const x = (q[0] - v.cx) * v.scale + w / 2, y = h / 2 - (q[1] - v.cy) * v.scale;
      if (x < -20 || x > w + 20 || y < -20 || y > h + 20) continue;
      ctx.fillStyle = 'rgba(108,74,44,.85)'; ctx.strokeStyle = 'rgba(250,246,236,.85)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(x, y, zoom > 2 ? 3.2 : 2.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  }

  function drawHighlights(ctx) {
    const v = state.view, w = state.w, h = state.h;
    function outline(f, fill, stroke, width, clipCul, clipNode) {
      if (!f) return;
      if (!f._polysP || !f._polysP.length) {
        if (!f.xy) return;
        const q = project(f.xy[0], f.xy[1]);
        const x = (q[0] - v.cx) * v.scale + w / 2, y = h / 2 - (q[1] - v.cy) * v.scale;
        ctx.save(); ctx.beginPath(); ctx.arc(x, y, 6.2 + width * 1.15, 0, Math.PI * 2);
        if (fill) { ctx.fillStyle = fill; ctx.fill(); }
        ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.setLineDash([]); ctx.stroke(); ctx.restore();
        return;
      }
      ctx.save();
      if (clipCul && state.phase && state.phase.cul) clipToFeature(ctx, state.phase.cul);
      if (clipNode && clipNode.feature && clipNode.feature._polysP && clipNode.feature._polysP.length) {
        ctx.beginPath(); pathForFeature(ctx, clipNode.feature); ctx.clip('evenodd');
      }
      ctx.beginPath(); pathForFeature(ctx, f);
      if (fill) { ctx.fillStyle = fill; ctx.fill('evenodd'); }
      if (f._gapPatched) {
        // Same outer-envelope rule as the normal stroke pass: a gapfix patch
        // must not appear as an extra highlight outline inside the polity.
        ctx.save();
        ctx.beginPath(); pathForFeature(ctx, f);
        ctx.rect(-10000, -10000, w + 20000, h + 20000);
        ctx.clip('evenodd');
        ctx.beginPath(); pathForFeature(ctx, f);
        ctx.strokeStyle = stroke; ctx.lineWidth = width * 2; ctx.setLineDash([]); ctx.lineJoin = 'round'; ctx.stroke();
        ctx.restore();
      } else {
        ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.setLineDash([]); ctx.lineJoin = 'round'; ctx.stroke();
      }
      ctx.restore();
    }
    const tint = state.period ? state.period.tint : '#b8862b';
    if (state.selected) {
      if (state.selected.kind === 'county' && state.selected.layer === 'county') {
        if (state.selected.parcel) {
          const pclip = state.selected.node && state.selected.node.parent;
          outline(state.selected.parcel, rgba(tint, 0.20), 'rgba(251,243,226,.98)', 3.0, true, pclip);
          outline(state.selected.parcel, null, rgba(tint, 0.95), 1.8, true, pclip);
          outline(state.selected.feature, null, 'rgba(253,247,234,.95)', 2.2, true);
        } else {
          outline(state.selected.feature, rgba(tint, 0.22), 'rgba(251,243,226,.96)', 3.2, true);
          outline(state.selected.feature, null, rgba(tint, 0.95), 1.8, true);
        }
      } else if (state.selected.kind === 'pref' || state.selected.kind === 'parcel' || state.selected.kind === 'fallback') {
        const pclip = state.selected.node && state.selected.node.parent;
        outline(state.selected.feature, rgba(tint, 0.16), 'rgba(251,243,226,.96)', 2.8, true, pclip);
        outline(state.selected.feature, null, rgba(tint, 0.92), 1.6, true, pclip);
      } else if (state.selected.kind === 'polity' || state.selected.kind === 'region') {
        outline(state.selected.feature, rgba(tint, 0.12), 'rgba(251,243,226,.96)', 2.8, true);
        outline(state.selected.feature, null, rgba(tint, 0.92), 1.6, true);
      }
    }
    if (state.hover) {
      if (state.hover.kind === 'county' && state.hover.layer === 'county') {
        if (state.hover.parcel) outline(state.hover.parcel, rgba(tint, 0.10), 'rgba(253,247,234,.92)', 2.2, true, state.hover.node && state.hover.node.parent);
        else outline(state.hover.feature, rgba(tint, 0.13), 'rgba(253,247,234,.95)', 2.8, true);
      }
      else if (state.hover.kind === 'pref' || state.hover.kind === 'parcel' || state.hover.kind === 'fallback') outline(state.hover.feature, rgba(tint, 0.11), 'rgba(253,247,234,.92)', 2.0, true, state.hover.node && state.hover.node.parent);
      else if (state.hover.kind === 'county') outline(state.hover.feature, null, 'rgba(253,247,234,.9)', 2.3);
      else if (state.hover.kind === 'region') outline(state.hover.feature, rgba(184,134,43,.07), 'rgba(184,134,43,.6)', 1.4, true);
      else if (state.hover.kind === 'polity') outline(state.hover.feature, null, 'rgba(250,245,232,.55)', 1.5);
    }
  }

  function addCand(list, o) {
    if (!o || !o.text || !o.anchor) return;
    list.push(o);
  }
  // Screen-space helpers shared by the label layout.  Polygons are labelled at
  // an interior point of their *visible* part (not merely at a precomputed
  // anchor that may be off-screen, covered by a neighbour or inside the common
  // cultural-sphere mask).  Point features fan out around their marker with a
  // short leader line so dense county clusters still show every name.
  // Projected-space counterparts of pointInFeature.  Label scans test many
  // screen cells per polygon; doing them in projected coordinates avoids an
  // inverse Equal Earth projection (iterative Newton solve) for every cell.
  function pointInFeatureProjected(f, pt) {
    if (!f || !f._polysP) return false;
    const bp = f._bp;
    if (bp && (pt[0] < bp[0] || pt[0] > bp[2] || pt[1] < bp[1] || pt[1] > bp[3])) return false;
    const polys = f._polysP, pbb = f._pbp, rbb = f._rbp;
    const x = pt[0], y = pt[1];
    for (let i = 0; i < polys.length; i++) {
      const poly = polys[i];
      if (!poly.length) continue;
      if (pbb && pbb[i]) { const b = pbb[i]; if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue; }
      if (rbb && rbb[i]) { const b = rbb[i][0]; if (b && (x < b[0] || x > b[2] || y < b[1] || y > b[3])) continue; }
      if (pointInRing(pt, poly[0])) {
        let inHole = false;
        for (let h = 1; h < poly.length; h++) {
          if (rbb && rbb[i]) { const b = rbb[i][h]; if (b && (x < b[0] || x > b[2] || y < b[1] || y > b[3])) continue; }
          if (pointInRing(pt, poly[h])) { inHole = true; break; }
        }
        if (!inHole) return true;
      }
    }
    return false;
  }
  function labelPolyCoversProjected(entry, pt, cul) {
    const f = entry && entry.feature;
    if (!f || !pointInFeatureProjected(f, pt)) return false;
    const role = entry.role || f.r || '';
    if (role === 'neighbor' && cul && pointInFeatureProjected(cul, pt)) return false;
    return true;
  }
  function labelFontStacks() {
    return {
      serif: '"Songti SC","STSong","Noto Serif CJK SC","Source Han Serif SC","SimSun",serif',
      ui: '"Microsoft YaHei UI","Microsoft YaHei","PingFang SC","Noto Sans SC",sans-serif'
    };
  }
  // Clockwise-ish order in screen coordinates: right, left, up, down, then
  // diagonals and the intermediate 22.5-degree rays.  Horizontal labels are
  // wider than tall, so the support distance below accounts for the box shape.
  const LABEL_RING_DIRS = (function () {
    const angles = [0, 180, -90, 90, -45, -135, 45, 135, -22.5, -157.5, 22.5, 157.5, -67.5, -112.5, 67.5, 112.5];
    const out = [];
    for (let i = 0; i < angles.length; i++) {
      const a = angles[i] * Math.PI / 180;
      out.push([Math.cos(a), Math.sin(a)]);
    }
    return out;
  })();
  function labelRingGaps(maxGap) {
    const gaps = [];
    let g = 4, d = 6;
    while (g <= maxGap) { gaps.push(g); g += d; d += 2; }
    return gaps;
  }
  function drawLabels(ctx, zoom, layers, phase, period) {
    const w = state.w, h = state.h, v = state.view;
    const cands = [];
    const isModernLike = period.id === 'prc';
    const hierarchical = !!state.hierarchy;
    const polyOrder = [];
    const polyIndex = new Map();
    if (hierarchical) {
      // Hierarchical mode: only the current frontier is labelled.  Hidden
      // children get no labels, so the top view reads as flat polities.
      const hv = getHierView();
      const isModern = state.countyKey === 'modern';
      const cul = phase && phase.cul;
      // v1.18: a 1911 county has both a polygon node (`parcel`) and a seat
      // point node (`county`) with the same name under the same prefecture.
      // Labelling both put two identical place names next to each other at
      // high zoom.  The polygon already carries the name; suppress the point's
      // text (its seat marker is still drawn) whenever its parcel is present.
      const parcelLabelKeys = new Set();
      hv.frontier.forEach(function (node) {
        if (node.kind === 'parcel' && node.feature) {
          parcelLabelKeys.add(((node.parent && node.parent.n) || '') + '|' + unitBaseName(node.n));
        }
      });
      hv.frontier.forEach(function (node) {
        if (node.kind === 'fallback') return;
        if (!node.point && node.feature && node.feature._polysP && node.feature._polysP.length) {
          polyIndex.set(node, polyOrder.length);
          polyOrder.push({ feature: node.feature, role: node.role || node.feature.r || 'neighbor', anchor: node.anchor || node.feature._anchor, node: node });
        }
      });
      hv.frontier.forEach(function (node) {
        const pidx = polyIndex.has(node) ? polyIndex.get(node) : -1;
        if (node.kind === 'polity') {
          const f = node.feature, role = node.role || f.r || 'neighbor';
          if (!f._anchor) return;
          let size, priority, weight, color, halo, spacing = 0;
          if (role === 'main' && f._area && f._area < 1.0) { size = 15.2 + Math.min(2, zoom * 0.5); priority = 98; weight = 700; color = 'rgba(26,34,29,.94)'; halo = 'rgba(248,243,233,.8)'; spacing = 0.6; }
          else if (role === 'main') { size = 21 + Math.min(6, zoom * 1.6); priority = 100; weight = 700; color = 'rgba(26,34,29,.94)'; halo = 'rgba(248,243,233,.8)'; spacing = size > 24 ? 2 : 1; }
          else if (role === 'vassal') { size = 12.6 + Math.min(2.4, zoom * 0.6); priority = 76; weight = 600; color = 'rgba(35,43,37,.9)'; halo = 'rgba(248,243,233,.76)'; spacing = 0.6; }
          else if (role === 'rival') { size = 13.5 + Math.min(3.5, zoom * 0.9); priority = 80; weight = 650; color = 'rgba(35,43,37,.88)'; halo = 'rgba(248,243,233,.72)'; spacing = 0.6; }
          else if (role === 'protectorate') { size = 11.5; priority = 66; weight = 500; color = 'rgba(55,57,48,.7)'; halo = 'rgba(248,243,233,.65)'; }
          else { size = 11 + Math.min(2, zoom * 0.4); priority = 52; weight = 500; color = 'rgba(48,62,55,.7)'; halo = 'rgba(248,243,233,.62)'; }
          addCand(cands, { text: node.n, anchor: f._anchor, size: size, priority: priority, weight: weight, font: 'serif', color: color, halo: halo, spacing: spacing, isLabel: true, kind: 'polity', role: role, feature: f, node: node, polyIndex: pidx });
        } else if (node.kind === 'region') {
          if (!node.anchor) return;
          // A fallback group that shares space with real sibling provinces is
          // deliberately unlabelled: its geometry is only the parent outline
          // and its anchor would otherwise print "省道未详" over a real one.
          // Hover/click still resolves the uncovered gap to this group.
          if (node._synthetic && node.parent && node.parent.children.some(function (c) { return c !== node && !c._synthetic && c.kind === 'region'; })) return;
          addCand(cands, { text: node.n, anchor: node.anchor, size: isModernLike ? 13.8 : 14.6, priority: 92, weight: 600, font: 'serif', color: 'rgba(59,54,41,.66)', halo: 'rgba(249,245,235,.8)', spacing: 1.4, isLabel: true, kind: 'region', role: 'region', feature: node.feature, node: node, polyIndex: pidx });
        } else if (node.kind === 'pref') {
          const f = node.feature, anchor = node.anchor; if (!anchor) return;
          if (node._synthetic && node.parent && node.parent.children.some(function (c) { return c !== node && !c._synthetic && c.kind === 'pref'; })) return;
          const jimi = jimiLevelForCell(f);
          addCand(cands, {
            text: node.n, anchor: anchor, size: isModern ? 10.4 : 10.8,
            priority: jimi ? 62 : 57, weight: jimi ? 600 : 500, font: 'ui',
            color: jimi ? 'rgba(63,45,29,.82)' : 'rgba(47,56,48,.7)',
            halo: jimi ? 'rgba(251,247,238,.84)' : 'rgba(249,245,235,.7)',
            spacing: 0, isLabel: true, kind: 'pref', role: node.role || '', feature: f, node: node, polyIndex: pidx
          });
        } else if (node.kind === 'county' || node.kind === 'parcel') {
          if (zoom < (isModern ? 2.55 : 2.75)) return;
          if (node.kind === 'county' &&
              parcelLabelKeys.has(((node.parent && node.parent.n) || '') + '|' + unitBaseName(node.n))) return;
          const f = node.feature, anchor = node.anchor;
          if (!anchor) return;
          let sw = Infinity, sh = Infinity;
          if (!node.point) {
            const sb = screenBBox(f); sw = sb[2] - sb[0]; sh = sb[3] - sb[1];
            if (sw < 12 || sh < 10) return;
          }
          addCand(cands, { text: node.n, anchor: anchor, size: zoom > 7 ? 11.6 : 10.5, priority: 40, weight: 500, font: 'ui', color: 'rgba(38,47,41,.86)', halo: 'rgba(250,246,237,.82)', spacing: 0, isLabel: true, kind: node.kind, role: node.role || '', feature: f, node: node, polyIndex: pidx, importance: f._area || 0, screenW: sw, screenH: sh });
        } else if (node.kind === 'fallback') {
          // A large unassigned block (e.g. all of 察哈尔, where CHGIS has
          // banners/points but no county polygons) is explicitly marked so the
          // opened prefecture does not read as a missing subdivision.
          if (state.countyKey === 'modern') return;
          const par = node.parent;
          const parArea = par && par.feature ? (par.feature._area || 0) : 0;
          if (zoom < 2.75 || !parArea || (node.feature._area || 0) < parArea * 0.18) return;
          if (!node.anchor) return;
          addCand(cands, { text: '未分县', anchor: node.anchor, size: 10.2, priority: 28, weight: 500, font: 'ui', color: 'rgba(92,67,33,.82)', halo: 'rgba(252,246,231,.86)', spacing: 1.2, isLabel: true, kind: 'fallback', role: '', feature: node.feature, node: node, polyIndex: pidx, noCover: true, importance: node.feature._area || 0 });
        } else if (node.kind === 'early') {
          addCand(cands, { text: node.n, anchor: node.anchor, size: 9.8, priority: 66, weight: 500, font: 'ui', color: 'rgba(84,56,31,.86)', halo: 'rgba(250,246,237,.82)', spacing: 0, isLabel: true, kind: 'earlypoint', role: node.role || '', feature: node.feature, node: node, polyIndex: pidx });
        }
      });
      // Source-coverage gaps inside an expanded polity: keep the painted
      // parent colour (the parent remains drawn under its children) and mark
      // it with the parent's own name.  No region polygon or boundary is
      // fabricated; the label's anchor comes from the largest piece of the
      // source gap, clipped to land.  Labels are withheld at overview zoom.
      if (zoom >= 1.6 && phase && phase._rgapLabels && phase._rgapLabels.length) {
        const nodeByFeature = new Map();
        state.hierarchy.roots.forEach(function (n) {
          if (n.feature) nodeByFeature.set(n.feature, n);
        });
        phase._rgapLabels.forEach(function (g) {
          const pf = phase.po[g.i];
          const node = pf && nodeByFeature.get(pf);
          if (!node || !hv.expanded.has(node)) return;
          addCand(cands, {
            text: g.n, anchor: g.a, size: 12.0, priority: 29, weight: 600,
            font: 'serif', color: 'rgba(35,43,37,.66)', halo: 'rgba(248,243,233,.72)',
            spacing: 0.6, isLabel: true, kind: 'gap', role: 'gap', feature: null, node: null
          });
        });
      }
    } else {
      if (phase) {
        const sortedPo = phase.po.slice().sort(function (a, b) { return roleOrder(a) - roleOrder(b); });
        sortedPo.forEach(function (f) {
          if (f._polysP && f._polysP.length) {
            polyIndex.set(f, polyOrder.length);
            polyOrder.push({ feature: f, role: f.r || 'neighbor', anchor: f._anchor || f.a, node: null });
          }
        });
        // polities
        sortedPo.forEach(function (f) {
          const role = f.r || 'neighbor';
          if (role === 'neighbor' && (!layers.neighbors || !neighborInScope(f, period))) return;
          if (!f._anchor) return;
          let size, priority, weight, color, halo, spacing = 0;
          if (role === 'main' && f._area && f._area < 1.0) { size = 15.2 + Math.min(2, zoom * 0.5); priority = 98; weight = 700; color = 'rgba(26,34,29,.94)'; halo = 'rgba(248,243,233,.8)'; spacing = 0.6; }
          else if (role === 'main') { size = 21 + Math.min(6, zoom * 1.6); priority = 100; weight = 700; color = 'rgba(26,34,29,.94)'; halo = 'rgba(248,243,233,.8)'; spacing = size > 24 ? 2 : 1; }
          else if (role === 'vassal') { size = 12.6 + Math.min(2.4, zoom * 0.6); priority = 76; weight = 600; color = 'rgba(35,43,37,.9)'; halo = 'rgba(248,243,233,.76)'; spacing = 0.6; }
          else if (role === 'rival') { size = 13.5 + Math.min(3.5, zoom * 0.9); priority = 80; weight = 650; color = 'rgba(35,43,37,.88)'; halo = 'rgba(248,243,233,.72)'; spacing = 0.6; }
          else if (role === 'protectorate') { size = 11.5; priority = 66; weight = 500; color = 'rgba(55,57,48,.7)'; halo = 'rgba(248,243,233,.65)'; }
          else { size = 11 + Math.min(2, zoom * 0.4); priority = 52; weight = 500; color = 'rgba(48,62,55,.7)'; halo = 'rgba(248,243,233,.62)'; }
          addCand(cands, { text: f.n, anchor: f._anchor, size: size, priority: priority, weight: weight, font: 'serif', color: color, halo: halo, spacing: spacing, isLabel: true, kind: 'polity', role: role, feature: f, node: null, polyIndex: polyIndex.has(f) ? polyIndex.get(f) : -1 });
        });
      }
      // top-level labels
      const tops = mappingLabels(period, phase);
      if (tops.length) {
        tops.forEach(function (t) {
          const anchor = t.a || t.c || t.xy || (t._feature && t._feature._anchor);
          if (!anchor) return;
          const isModern = isModernLike;
          addCand(cands, { text: t.n, anchor: anchor, size: isModern ? 13.8 : 14.6, priority: 92, weight: 600, font: 'serif', color: 'rgba(59,54,41,.66)', halo: 'rgba(249,245,235,.8)', spacing: 1.4, isLabel: true, kind: 'region', role: 'region', feature: t._feature, node: null, polyIndex: -1, noCover: true });
        });
      }
      // prefectures
      if (layers.prefectures && zoom >= 1.6 && state.countyData && state.countyData.prefs) {
        const isModern = state.countyKey === 'modern';
        state.countyData.prefs.forEach(function (f) {
          const anchor = f.xy || f.c; if (!anchor) return;
          const jimi = jimiLevelForCell(f);
          const hasPoly = !!(f._polysP && f._polysP.length);
          addCand(cands, {
            text: f.n, anchor: anchor, size: isModern ? 10.4 : 10.8,
            priority: jimi ? 62 : 57, weight: jimi ? 600 : 500, font: 'ui',
            color: jimi ? 'rgba(63,45,29,.82)' : 'rgba(47,56,48,.7)',
            halo: jimi ? 'rgba(251,247,238,.84)' : 'rgba(249,245,235,.7)',
            spacing: 0, isLabel: true, kind: 'pref', role: '', feature: f, node: null, polyIndex: -1, noCover: true, isPolyFeature: hasPoly
          });
        });
      }
      // counties
      if (layers.counties && state.countyData && zoom >= (state.countyKey === 'modern' ? 2.55 : 2.75)) {
        state.countyData.counties.forEach(function (f) {
          const anchor = f.c || f.xy; if (!anchor) return;
          const isPoint = !(f._polysP && f._polysP.length);
          const sb = screenBBox(f); const sw = sb[2] - sb[0], sh = sb[3] - sb[1];
          if (!isPoint && (sw < 12 || sh < 10)) return;
          addCand(cands, { text: f.n, anchor: anchor, size: zoom > 7 ? 11.6 : 10.5, priority: 40, weight: 500, font: 'ui', color: 'rgba(38,47,41,.86)', halo: 'rgba(250,246,237,.82)', spacing: 0, isLabel: true, kind: 'county', role: '', feature: f, node: null, polyIndex: -1, noCover: true, isPolyFeature: !isPoint, importance: f._area || 0, screenW: sw, screenH: sh });
        });
      }
      // early county points
      if (period.id === 'zhanguo' && state.year >= -403 && state.year < -221) {
        const pts = DATA.earlyCounties && DATA.earlyCounties[CFG.earlyCountySnapshot] || [];
        pts.forEach(function (p) {
          addCand(cands, { text: p.n, anchor: p.xy, size: 9.8, priority: 66, weight: 500, font: 'ui', color: 'rgba(84,56,31,.86)', halo: 'rgba(250,246,237,.82)', spacing: 0, isLabel: true, kind: 'earlypoint' });
        });
      }
    }
    // places (a phase may carry its own capitals, e.g. the pre-Qin phases)
    const places = (phase && phase.places) || (period && period.places) || [];
    places.forEach(function (pl) {
      addCand(cands, { text: pl.n, anchor: pl.xy, size: 11.4, priority: 72, weight: 600, font: 'serif', color: 'rgba(93,57,29,.92)', halo: 'rgba(250,245,234,.85)', spacing: 0.6, isLabel: true, kind: 'place', sub: pl.t });
    });
    // rivers labels
    if (layers.rivers && state.geo && state.geo.riverLabels && zoom >= 1.25) {
      state.geo.riverLabels.forEach(function (rl) {
        const ll = unproject(rl.p[0], rl.p[1]);
        addCand(cands, { text: rl.n, anchor: ll, size: zoom > 4 ? 10 : 9.4, priority: 25, weight: 500, font: 'ui', color: 'rgba(58,102,111,.62)', halo: 'rgba(249,245,235,.55)', spacing: 0, isLabel: true, kind: 'river' });
      });
    }
    // sea labels
    (CFG.seaLabels || []).forEach(function (s) {
      addCand(cands, { text: s.n, anchor: s.xy, size: zoom > 3 ? 12 : 11, priority: 18, weight: 500, font: 'serif', color: 'rgba(49,82,91,.5)', halo: 'rgba(226,226,214,.35)', spacing: 3, isLabel: true, kind: 'sea' });
    });

    // sort by priority; importance (polity/county polygon area) breaks ties.
    cands.forEach(function (c, i) { c._order = i; });
    cands.sort(function (a, b) {
      if (b.priority !== a.priority) return b.priority - a.priority;
      const di = (b.importance || 0) - (a.importance || 0);
      if (di) return di;
      return a._order - b._order;
    });

    // draw place markers first and register every visible point marker so text
    // does not cover a neighbouring dot (which would read as an unlabelled dot).
    const markerObstacles = [];
    const markerR = zoom >= 6 ? 3.4 : zoom >= 3 ? 2.8 : 2.0;
    function addMarkerObstacle(ax, ay) {
      const q = project(ax, ay), sx = (q[0] - v.cx) * v.scale + w / 2, sy = h / 2 - (q[1] - v.cy) * v.scale;
      if (sx < -12 || sx > w + 12 || sy < -12 || sy > h + 12) return;
      markerObstacles.push({ x: sx, y: sy, r: markerR });
    }
    if (places.length) {
      ctx.save();
      places.forEach(function (pl) {
        const q = project(pl.xy[0], pl.xy[1]); const x = (q[0] - v.cx) * v.scale + w / 2, y = h / 2 - (q[1] - v.cy) * v.scale;
        addMarkerObstacle(pl.xy[0], pl.xy[1]);
        if (x < -20 || x > w + 20 || y < -20 || y > h + 20) return;
        ctx.save(); ctx.translate(x, y); ctx.rotate(Math.PI / 4);
        ctx.fillStyle = 'rgba(253,249,240,.95)'; ctx.strokeStyle = 'rgba(128,83,33,.9)'; ctx.lineWidth = 1.3;
        ctx.fillRect(-3.4, -3.4, 6.8, 6.8); ctx.strokeRect(-3.4, -3.4, 6.8, 6.8); ctx.restore();
      });
      ctx.restore();
    }
    if (hierarchical) {
      const fr = getHierView().frontier;
      for (let i = 0; i < fr.length; i++) {
        const n = fr[i];
        if (!n || !n.point || !n.anchor) continue;
        addMarkerObstacle(n.anchor[0], n.anchor[1]);
      }
    } else {
      // in flat mode the candidate anchors themselves are the visible markers
      for (let i = 0; i < cands.length; i++) {
        const c = cands[i];
        if (c.kind === 'pref' || c.kind === 'county' || c.kind === 'earlypoint') addMarkerObstacle(c.anchor[0], c.anchor[1]);
      }
    }

    const placedBoxes = [];
    function overlapBox(x0, y0, x1, y1, skipOwn, owx, owy) {
      for (let i = 0; i < placedBoxes.length; i++) {
        const p = placedBoxes[i];
        if (x0 < p[2] && x1 > p[0] && y0 < p[3] && y1 > p[1]) return true;
      }
      for (let i = 0; i < markerObstacles.length; i++) {
        const m = markerObstacles[i];
        if (skipOwn && Math.abs(m.x - owx) <= 1.6 && Math.abs(m.y - owy) <= 1.6) continue;
        if (x0 < m.x + m.r && x1 > m.x - m.r && y0 < m.y + m.r && y1 > m.y - m.r) return true;
      }
      return false;
    }

    const fontStacks = labelFontStacks();
    const edge = 3;
    const cul = state.phase && state.phase.cul;
    // context for locating a label inside a polygon's visible portion
    function polyEntryForCandidate(c) {
      if (c.polyIndex !== undefined && c.polyIndex >= 0) return { later: polyOrder.slice(c.polyIndex + 1), indexed: true };
      return { later: [], indexed: false };
    }
    function visiblePolyAt(c, later, px, py, insideKnown) {
      const wpt = worldAt(px, py);
      if (!pointInPreparedLand(wpt)) return false;
      // Grid cells in polygonLabelSpot were already proven inside this
      // candidate's own polygon by the distance pass; skip the duplicate
      // O(vertices) ray cast on every ranked cell.
      if (!insideKnown && !pointInFeatureProjected(c.feature, wpt)) return false;
      // A child label must sit inside the visible (parent-clipped) part of its
      // polygon.  Without this check the label engine could pick a point in a
      // 道/府 sliver that is clipped away at paint time and leave the label
      // floating over the neighbouring polity.
      if (c.node && c.node.parent && c.node.parent.feature && !c.node._outsideParent &&
          !pointInFeatureProjected(c.node.parent.feature, wpt)) return false;
      const role = c.role || (c.feature && c.feature.r) || '';
      if (role === 'neighbor' && cul && pointInFeatureProjected(cul, wpt)) return false;
      for (let i = 0; i < later.length; i++) {
        if (labelPolyCoversProjected(later[i], wpt, cul)) return false;
      }
      return true;
    }
    function polygonLabelSpot(c, later, bw, bh, boxAt) {
      const minX = edge + bw / 2, maxX = w - edge - bw / 2, minY = edge + bh / 2, maxY = h - edge - bh / 2;
      if (minX > maxX || minY > maxY) return null;
      // A polygon wholly outside the viewport must not contribute a label.
      const sbb = screenBBox(c.feature);
      if (sbb[2] < 0 || sbb[0] > w || sbb[3] < 0 || sbb[1] > h) return null;
      const q0 = project(c.anchor[0], c.anchor[1]);
      const ax = (q0[0] - v.cx) * v.scale + w / 2, ay = h / 2 - (q0[1] - v.cy) * v.scale;
      // Prefer the authored anchor while it is fully on-screen and still the
      // top-most visible polygon at that point.
      if (ax >= minX && ax <= maxX && ay >= minY && ay <= maxY) {
        const b = boxAt(ax, ay);
        if (!overlapBox(b[0], b[1], b[2], b[3], false) && visiblePolyAt(c, later, ax, ay)) {
          return { x: ax, y: ay, ax: ax, ay: ay, centered: true };
        }
      }
      // Sample a screen grid over the viewport, keep cells inside this polygon
      // (and on land), then choose the cell farthest from the polygon border
      // that is actually top-most and free of label collisions.
      // Restrict the samples to the polygon's own screen bbox before clipping
      // into the allowed label-centre range; off-screen sibling regions often
      // leave only a narrow sliver in view.
      const gx0 = Math.max(minX, sbb[0]), gx1 = Math.min(maxX, sbb[2]);
      const gy0 = Math.max(minY, sbb[1]), gy1 = Math.min(maxY, sbb[3]);
      if (gx0 > gx1 || gy0 > gy1) return null;
      const spanX = gx1 - gx0, spanY = gy1 - gy0;
﻿      // Two passes keep the common case cheap: an 11x11 coarse grid over the
      // polygon's own screen bbox intersect the allowed label-centre range,
      // then a finer 23x23 pass only when the coarse pass finds no free cell.
      // The grid is ranked by clearance from the polygon border, then closeness
      // to the viewport centre.  This replaces per-pixel inverse projection
      // with projected-space point-in-polygon tests.
      for (let pass = 0; pass < 2; pass++) {
        const step = pass === 0 ? Math.max(8, Math.max(spanX, spanY) / 10) : Math.max(5, Math.max(spanX, spanY) / 22);
        const cols = Math.max(1, Math.round(spanX / step) + 1), rows = Math.max(1, Math.round(spanY / step) + 1);
        const sxStep = cols > 1 ? spanX / (cols - 1) : step, syStep = rows > 1 ? spanY / (rows - 1) : step;
        const N = cols * rows;
        const dist = new Float32Array(N);
        let insideCount = 0;
        for (let r = 0; r < rows; r++) {
          const cy = rows === 1 ? (gy0 + gy1) / 2 : gy0 + r * syStep;
          for (let q = 0; q < cols; q++) {
            const cx = cols === 1 ? (gx0 + gx1) / 2 : gx0 + q * sxStep;
            const idx = r * cols + q;
            // The expensive Natural Earth land mask is checked only for the
            // few ranked candidates below, not for every grid cell.
            const wpt = worldAt(cx, cy);
            if (pointInFeatureProjected(c.feature, wpt)) { dist[idx] = 1e9; insideCount++; }
          }
        }
        if (!insideCount) continue;
        // two-pass chamfer distance transform (pixel units)
        const wH = sxStep, wV = syStep, wD = Math.hypot(sxStep, syStep);
        for (let r = 0; r < rows; r++) {
          for (let q = 0; q < cols; q++) {
            const idx = r * cols + q;
            if (!(dist[idx] > 0)) continue;
            let d = dist[idx];
            if (q > 0) d = Math.min(d, dist[idx - 1] + wH);
            if (r > 0) {
              d = Math.min(d, dist[idx - cols] + wV);
              if (q > 0) d = Math.min(d, dist[idx - cols - 1] + wD);
              if (q + 1 < cols) d = Math.min(d, dist[idx - cols + 1] + wD);
            }
            dist[idx] = d;
          }
        }
        for (let r = rows - 1; r >= 0; r--) {
          for (let q = cols - 1; q >= 0; q--) {
            const idx = r * cols + q;
            if (!(dist[idx] > 0)) continue;
            let d = dist[idx];
            if (q + 1 < cols) d = Math.min(d, dist[idx + 1] + wH);
            if (r + 1 < rows) {
              d = Math.min(d, dist[idx + cols] + wV);
              if (q + 1 < cols) d = Math.min(d, dist[idx + cols + 1] + wD);
              if (q > 0) d = Math.min(d, dist[idx + cols - 1] + wD);
            }
            dist[idx] = d;
          }
        }
        const order = [], scores = new Float64Array(N);
        const mcx = w / 2, mcy = h / 2;
        for (let i = 0; i < N; i++) {
          if (!(dist[i] > 0)) continue;
          const q = i % cols, r = (i - q) / cols;
          const cx = cols === 1 ? (gx0 + gx1) / 2 : gx0 + q * sxStep;
          const cy = rows === 1 ? (gy0 + gy1) / 2 : gy0 + r * syStep;
          const dd = dist[i] > 1e8 ? 100000 : dist[i];
          scores[i] = dd * 1000 - Math.hypot(cx - mcx, cy - mcy);
          order.push(i);
        }
        order.sort(function (a, b) { return scores[b] - scores[a]; });
        for (let oi = 0; oi < order.length; oi++) {
          const idx = order[oi];
          const q = idx % cols, r = (idx - q) / cols;
          const cx = cols === 1 ? (gx0 + gx1) / 2 : gx0 + q * sxStep;
          const cy = rows === 1 ? (gy0 + gy1) / 2 : gy0 + r * syStep;
          const b = boxAt(cx, cy);
          if (overlapBox(b[0], b[1], b[2], b[3], false)) continue;
          if (!visiblePolyAt(c, later, cx, cy, true)) continue;
          return { x: cx, y: cy, ax: cx, ay: cy, centered: true, grid: true };
        }
      }
      return null;
    }
    const chosen = [];
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    const maxRing = Math.hypot(w, h) * 1.05;
    const ringGaps = labelRingGaps(maxRing);
    let forcedFallbacks = 0;
    for (let i = 0; i < cands.length; i++) {
      const c = cands[i];
      const optional = c.kind === 'river' || c.kind === 'sea';
      const font = c.weight + ' ' + c.size + 'px ' + fontStacks[c.font || 'ui'];
      ctx.font = font;
      if ('letterSpacing' in ctx) ctx.letterSpacing = (c.spacing || 0) + 'px';
      const tw = ctx.measureText(c.text).width + (c.spacing || 0) * Math.max(0, c.text.length - 1);
      if (c.kind === 'county' && tw > (c.screenW || 0) * 1.6 && c.screenH < c.size * 1.4) continue;
      const padX = c.priority >= 90 ? 5 : 2, padY = c.priority >= 90 ? 3 : 1.5;
      const bw = tw + padX * 2, bh = c.size * 1.44 + padY * 2;
      const minX = edge + bw / 2, maxX = w - edge - bw / 2, minY = edge + bh / 2, maxY = h - edge - bh / 2;
      if (minX > maxX || minY > maxY) continue;
      const boxAt = function (cx, cy) { return [cx - bw / 2, cy - bh / 2, cx + bw / 2, cy + bh / 2]; };
      const fits = function (cx, cy) { return cx >= minX && cx <= maxX && cy >= minY && cy <= maxY; };
      const polyFeature = c.feature && c.feature._polysP && c.feature._polysP.length && c.polyIndex !== -2;
      // A polygon label is anchored inside its own painted area.  Point labels
      // are anchored at the marker.  Some candidates (the flat-mode region
      // labels) are rendered only as schematic text and keep their authored
      // anchor instead.
          let place = null;
      if (polyFeature) {
        const pi = polyEntryForCandidate(c);
        if (pi.indexed || c.noCover) {
          place = polygonLabelSpot(c, pi.later, bw, bh, boxAt);
        }
      }
      // Polygon labels never float outside their own visible area.  If the
      // authored anchor is covered/off-screen and no interior spot is free, the
      // label is simply not drawn rather than dumped at the viewport centre.
      if (!place && polyFeature) continue;
      const q = project(c.anchor[0], c.anchor[1]);
      const ax = (q[0] - v.cx) * v.scale + w / 2, ay = h / 2 - (q[1] - v.cy) * v.scale;
      if (!place) {
        // Point / text-only labels: centred first, then an increasingly wide
        // search among eight directions around the marker.  Off-screen anchors
        // cannot pull a label in from far outside the view.
        if (!polyFeature && (ax < -80 || ax > w + 80 || ay < -60 || ay > h + 60)) continue;
        let axx = ax, ayy = ay;
        let ownAllowed = true;
        if (polyFeature) {
          if (ax < -80 || ax > w + 80 || ay < -60 || ay > h + 60) { axx = w / 2; ayy = h / 2; }
          ownAllowed = false;
        }
        const ownSx = ownAllowed ? axx : null, ownSy = ownAllowed ? ayy : null;
        // centred slot
        if (fits(axx, ayy)) {
          const b = boxAt(axx, ayy);
          if (!overlapBox(b[0], b[1], b[2], b[3], true, ownSx, ownSy)) {
            place = { x: axx, y: ayy, ax: axx, ay: ayy, centered: true, gap: 0 };
          }
        }
        if (!place && !optional) {
          for (let gi = 0; gi < ringGaps.length && !place; gi++) {
            const gap = ringGaps[gi];
            for (let di = 0; di < LABEL_RING_DIRS.length; di++) {
              const dx = LABEL_RING_DIRS[di][0], dy = LABEL_RING_DIRS[di][1];
              // Distance from the marker to the rectangle edge along this ray;
              // 16 directions let dense clusters use the space between anchors
              // instead of only the eight compass points.
              const sup = Math.abs(dx) * bw / 2 + Math.abs(dy) * bh / 2;
              const cx = axx + dx * (gap + sup), cy = ayy + dy * (gap + sup);
              if (!fits(cx, cy)) continue;
              const b = boxAt(cx, cy);
              if (overlapBox(b[0], b[1], b[2], b[3], true, ownSx, ownSy)) continue;
              place = { x: cx, y: cy, ax: axx, ay: ayy, centered: false, gap: gap };
              break;
            }
          }
        }
        if (!place) {
          if (optional) continue;
          // Last resort: keep the label (never leave a visible unit nameless)
          // by placing it as close as the viewport allows, even if it overlaps.
          const clx = Math.max(minX, Math.min(maxX, axx)), cly = Math.max(minY, Math.min(maxY, ayy));
          place = { x: clx, y: cly, ax: axx, ay: ayy, centered: false, gap: 0, forced: true };
          forcedFallbacks++;
        }
      }
      const b = boxAt(place.x, place.y);
      placedBoxes.push(b);
      const needsLeader = !place.centered && (c.kind === 'pref' || c.kind === 'county' || c.kind === 'parcel' || c.kind === 'earlypoint' || c.kind === 'place');
      chosen.push({ c: c, x: place.x, y: place.y, ax: place.ax, ay: place.ay, tw: tw, bw: bw, bh: bh, font: font, leader: needsLeader, forced: !!place.forced, gap: place.gap || 0 });
    }
    // leaders first (under every text halo)
    for (let i = 0; i < chosen.length; i++) {
      const p = chosen[i];
      if (!p.leader) continue;
      const x = p.x, y = p.y, tx = p.tw / 2, ty = p.c.size * 0.72;
      const ex = Math.max(x - tx, Math.min(x + tx, p.ax));
      const ey = Math.max(y - ty, Math.min(y + ty, p.ay));
      ctx.beginPath(); ctx.moveTo(p.ax, p.ay); ctx.lineTo(ex, ey);
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(250,246,237,.55)'; ctx.lineWidth = 2.2; ctx.stroke();
      ctx.strokeStyle = 'rgba(74,58,38,.58)'; ctx.lineWidth = 0.85; ctx.stroke();
    }
    // text
    for (let i = 0; i < chosen.length; i++) {
      const p = chosen[i], c = p.c, x = p.x, y = p.y;
      ctx.font = p.font;
      if ('letterSpacing' in ctx) ctx.letterSpacing = (c.spacing || 0) + 'px';
      if (c.kind === 'region' || c.kind === 'pref' || c.kind === 'county' || c.kind === 'parcel' || c.kind === 'river' || c.kind === 'sea' || c.kind === 'earlypoint') {
        ctx.strokeStyle = c.halo; ctx.lineWidth = c.priority >= 90 ? 3.2 : 2.6; ctx.strokeText(c.text, x, y);
      } else if (c.kind === 'place') {
        ctx.strokeStyle = c.halo; ctx.lineWidth = 3; ctx.strokeText(c.text, x, y + 1);
      } else {
        ctx.strokeStyle = c.halo; ctx.lineWidth = c.priority >= 90 ? 4.2 : 3; ctx.strokeText(c.text, x, y);
      }
      ctx.fillStyle = c.color; ctx.fillText(c.text, x, y);
    }
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    ctx.restore();
    state._labelLayout = { placed: chosen.length, forced: forcedFallbacks, total: cands.length };
  }


  function updateScaleBar() {
    if (!dom.mapScale) return;
    try {
      const center = unproject(state.view.cx, state.view.cy);
      const lat = center[1];
      const p1 = project(center[0], lat), p2 = project(center[0] + 1, lat);
      const pxPerDegLon = Math.abs(p2[0] - p1[0]) * state.view.scale;
      const kmPerDegLon = 111.32 * Math.max(0.15, Math.cos(lat * D2R));
      const kmPerPx = kmPerDegLon / Math.max(1e-9, pxPerDegLon);
      const nice = [50, 100, 200, 250, 500, 1000, 1500, 2000];
      let km = nice[nice.length - 1];
      for (let i = 0; i < nice.length; i++) { const wd = nice[i] / kmPerPx; if (wd >= 48 && wd <= 130) { km = nice[i]; break; } }
      let wd = km / kmPerPx; if (wd > 150) wd = 150; if (wd < 36) wd = 36;
      dom.scaleBar.style.width = wd.toFixed(0) + 'px';
      dom.scaleText.textContent = km >= 1000 ? (km / 1000) + ' 千 km' : km + ' km';
    } catch (e) {}
  }

  /* ---------------- hover & hit testing ---------------- */
  function pointInRing(pt, ring) {
    let inside = false; const x = pt[0], y = pt[1];
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }
  function pointInFeature(f, pt) {
    if (!f || !f._polysLon) return false;
    const bl = f._bl;
    if (bl && (pt[0] < bl[0] || pt[0] > bl[2] || pt[1] < bl[1] || pt[1] > bl[3])) return false;
    const polys = f._polysLon, pbb = f._pbl, rbb = f._rbl;
    const x = pt[0], y = pt[1];
    for (let i = 0; i < polys.length; i++) {
      const poly = polys[i];
      if (!poly.length) continue;
      if (pbb && pbb[i]) { const b = pbb[i]; if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue; }
      if (rbb && rbb[i]) { const b = rbb[i][0]; if (b && (x < b[0] || x > b[2] || y < b[1] || y > b[3])) continue; }
      if (pointInRing(pt, poly[0])) {
        let inHole = false;
        for (let h = 1; h < poly.length; h++) {
          if (rbb && rbb[i]) { const b = rbb[i][h]; if (b && (x < b[0] || x > b[2] || y < b[1] || y > b[3])) continue; }
          if (pointInRing(pt, poly[h])) { inHole = true; break; }
        }
        if (!inHole) return true;
      }
    }
    return false;
  }
  function hitForNode(node) {
    if (!node) return null;
    if (node.kind === 'polity') return { kind: 'polity', feature: node.feature, layer: 'polity', node: node };
    if (node.kind === 'region') return { kind: 'region', feature: node.feature, layer: 'region', node: node };
    if (node.kind === 'pref') return { kind: 'pref', feature: node.feature, layer: 'pref', node: node };
    if (node.kind === 'parcel') {
      const seat = seatForParcel(node.feature, state.countyData);
      if (seat) return { kind: 'county', feature: seat, parcel: node.feature, layer: 'county', node: node };
      return { kind: 'parcel', feature: node.feature, layer: 'parcel', node: node };
    }
    if (node.kind === 'county') return { kind: 'county', feature: node.feature, layer: 'county', node: node };
    if (node.kind === 'fallback') return { kind: 'fallback', feature: node.feature, layer: 'fallback', node: node };
    if (node.kind === 'early') return { kind: 'early', point: node.feature, layer: 'early', node: node };
    return null;
  }
  // Raw Natural Earth 1:50m land test.  Small offshore administrative units
  // (for example 1911 定海厅/南澳厅) can sit wholly on islands omitted by that
  // generalized coastline; they are handled by _offLand below instead of
  // being silently clipped into invisibility.
  function pointInNeLand(pt) {
    const gc = state.geo, land = gc && gc.land;
    if (!land || !land.length) return true;
    const idx = gc.landIndex;
    const x = pt[0], y = pt[1];
    if (idx) {
      if (x < idx.minX || x > idx.maxX || y < idx.minY || y > idx.maxY) return false;
      const ix = clamp(Math.floor((x - idx.minX) / idx.spanX * idx.nx), 0, idx.nx - 1);
      const iy = clamp(Math.floor((y - idx.minY) / idx.spanY * idx.ny), 0, idx.ny - 1);
      const cell = idx.cells[iy * idx.nx + ix];
      if (!cell) return false;
      for (let i = 0; i < cell.length; i++) {
        const L = cell[i], bb = L.bb;
        if (x < bb[0] || x > bb[2] || y < bb[1] || y > bb[3]) continue;
        if (pointInRing(pt, L.p)) return true;
      }
      return false;
    }
    for (let i = 0; i < land.length; i++) {
      const L = land[i], bb = L.bb;
      if (x < bb[0] || x > bb[2] || y < bb[1] || y > bb[3]) continue;
      if (pointInRing(pt, L.p)) return true;
    }
    return false;
  }
  function pointInPreparedLand(pt) {
    if (pointInNeLand(pt)) return true;
    // Admit the sourced small-island polygons that the generalized NE land
    // mask omits.  The set is filled in buildHierarchy (anchor outside NE land
    // and small area), so this cannot open arbitrary ocean clicks.
    const h = state.hierarchy;
    if (!h) return false;
    for (let i = 0; i < h.nodes.length; i++) {
      const n = h.nodes[i];
      if (!n._offLand || !n.feature || n.point) continue;
      if (pointInFeatureProjected(n.feature, pt)) return true;
    }
    return false;
  }
  function hitTest(px, py) {
    const hv = getHierView(), frontier = hv.frontier;
    if (!frontier.length) return null;
    const v = state.view, w = state.w, h = state.h;
    // Point units are painted on top of polygons; test the real sourced
    // markers first.  Good county/prefecture seats must never be shadowed by
    // a fallback anchor that happens to sit at almost the same spot.
    for (let i = frontier.length - 1; i >= 0; i--) {
      const node = frontier[i];
      if (!node.point || !node.anchor) continue;
      const a = node.anchor, q = project(a[0], a[1]);
      const x = (q[0] - v.cx) * v.scale + w / 2, y = h / 2 - (q[1] - v.cy) * v.scale;
      const radius = (node.kind === 'county' || node.kind === 'early') ? 10 : 9;
      if ((x - px) * (x - px) + (y - py) * (y - py) <= radius * radius) return hitForNode(node);
    }
    // Navigation-only / overlap-only anchor markers next.  Such a group can be
    // completely overlapped by real sibling blocks (for example 398 年后燕's
    // four real 州 cover its whole polity outline, and 317 年 some 府州未详
    // anchors sit within 0.001° of a real prefecture seat); its marker is
    // still reachable without ever masking that real point marker.
    for (let i = frontier.length - 1; i >= 0; i--) {
      const node = frontier[i];
      if (!(node._synthetic || node._overlapMarker) || !node.anchor) continue;
      const q = project(node.anchor[0], node.anchor[1]);
      const x = (q[0] - v.cx) * v.scale + w / 2, y = h / 2 - (q[1] - v.cy) * v.scale;
      if ((x - px) * (x - px) + (y - py) * (y - py) <= 121) return hitForNode(node);
    }
    const wpt = worldAt(px, py);
    // Polygon layers are painted through the Natural Earth land mask.  If the
    // pointer is over open water, the visible map has nothing to hit there.
    if (!pointInPreparedLand(wpt)) return null;
    const ll = unproject(wpt[0], wpt[1]);
    for (let i = frontier.length - 1; i >= 0; i--) {
      const node = frontier[i];
      if (node.point) continue;
      if (!pointInFeature(node.feature, ll)) continue;
      // Neighbours are painted only outside the cultural sphere; do not let
      // their unsimplified source polygon steal clicks inside that mask.
      const role = node.role || (node.feature && node.feature.r) || '';
      if (role === 'neighbor' && state.phase && state.phase.cul && pointInFeature(state.phase.cul, ll)) continue;
      // Children are clipped to their parent polygon when painted, so the hit
      // test must apply the same mask. Otherwise an invisible sliver of a
      // misaligned 道/府/县 outside its parent would remain clickable and
      // would contradict the boundary that is actually drawn.
      if (node.parent && node.parent.feature && !node._outsideParent && !pointInFeature(node.parent.feature, ll)) continue;
      return hitForNode(node);
    }
    // An expanded ancestor is still painted as the base of its children.  If
    // the source has no higher-level polygon for a piece of it (the Tang
    // circuits do not cover every Tang frontier), that piece used to be blank
    // and unclickable.  Fall back to the nearest expanded ancestor so every
    // painted spot at least belongs to a real, named polity/region.
    const path = state.drillPath || [];
    for (let i = path.length - 1; i >= 0; i--) {
      const node = path[i];
      if (!node || node.point || !node.feature) continue;
      if (!pointInFeature(node.feature, ll)) continue;
      let outside = false;
      for (let a = node.parent; a; a = a.parent) {
        if (a.feature && !pointInFeature(a.feature, ll)) { outside = true; break; }
      }
      if (!outside) {
        const hit = hitForNode(node);
        if (hit) { hit.gap = true; hit.gapLevel = gapLevelName(node.kind); }
        return hit;
      }
    }
    return null;
  }
  // Which administrative tier is absent at a parent-coloured gap?  polity →
  // 道/路/省, region → 府州, pref → 县.  The config labels carry explanatory
  // parentheses (e.g. "省（布政使司）"); those are dropped for the note.
  function gapLevelName(kind) {
    const h = (state.period && state.period.hierarchy) || [];
    const i = kind === 'polity' ? 0 : (kind === 'region' ? 1 : 2);
    return String(h[i] || '高级政区').split('（')[0];
  }
  function drillHintForNode(node) {
    if (!node) return '';
    const hasKids = nodeHasVisibleChildren(node, state.layers);
    const opened = getHierView().expanded.has(node);
    return '<span class="hint">' + (hasKids && !opened ? '点击展开下一级' : '点击查看') + '</span>';
  }
  function hoverLabelFor(hit) {
    if (!hit) return '';
    let html = '';
    if (hit.kind === 'county') {
      const f = hit.feature;
      html = '<b>' + escapeHtml(f.n) + '</b><i>' + escapeHtml(f.k || '县级政区') + '</i>';
      if (f.p) html += '<span>属 ' + escapeHtml(f.p) + '</span>';
      if (f.loc) html += '<span class="loc">' + escapeHtml(f.loc) + '</span>';
    } else if (hit.feature && hit.feature._synthGroup) {
      html = '<b>' + escapeHtml(hit.feature.n) + '</b><i>待考分组 · 导航用</i><span>' + (hit.node && hit.node.children ? hit.node.children.length : 0) + ' 个原有下级单位 · 无独立边界</span>';
    } else if (hit.kind === 'pref') {
      const f = hit.feature;
      const jimi = jimiLevelForCell(f);
      const hnote = f.hartwell ? ' · Hartwell ' + escapeHtml(String(f.hy || '')) + ' 补全' : '';
      html = '<b>' + escapeHtml(f.n) + '</b><i>' + escapeHtml(f.k || '府州') + '</i>' +
        (jimi ? '<span>羁縻 · ' + escapeHtml(f.k || '土司') + hnote + '</span>' : '<span>府州地块' + hnote + '</span>');
    } else if (hit.kind === 'parcel') {
      const f = hit.feature;
      html = '<b>' + escapeHtml(f.n) + '</b><i>' + escapeHtml(f.k || '县级') + '</i><span>县级地块</span>';
    } else if (hit.kind === 'fallback') {
      html = '<b>' + escapeHtml(hit.feature.n) + '</b><i>未分县</i><span>府辖地方 · 无县级多边形</span>';
    } else if (hit.kind === 'region') {
      html = '<b>' + escapeHtml(hit.feature.n) + '</b><i>' + escapeHtml(hit.feature.k || '高级政区') + '</i><span>高级政区</span>';
    } else if (hit.kind === 'polity') {
      const pol = hit.feature;
      html = '<b>' + escapeHtml(pol.n) + '</b><i>' + escapeHtml(pol.k || ROLE_LABELS[pol.r] || '政权') + '</i>';
    } else if (hit.kind === 'early') {
      html = '<b>' + escapeHtml(hit.point.n) + '</b><i>' + escapeHtml(hit.point.k || '县邑') + '</i>' + (hit.point.loc ? '<span class="loc">' + escapeHtml(hit.point.loc) + '</span>' : '');
    }
    if (hit.gap) html += '<span>未绘' + escapeHtml(hit.gapLevel || '高级政区') + '界 · 源数据缺环</span>';
    if (hit.node && hit.node._overlapMarker) html += '<span>与同级地块重叠 · 点击打开</span>';
    return html + (hit.node ? drillHintForNode(hit.node) : '');
  }
  function scheduleHover() {
    if (!state.pointerInside || state.drag || state.hoverRaf) return;
    state.hoverRaf = requestAnimationFrame(function () { state.hoverRaf = 0; doHover(); });
  }
  function doHover() {
    // A scheduled frame may fire after the pointer left the canvas or a drag
    // started; do not resurrect a stale tooltip in that case.
    if (state.drag || !state.pointerInside) return;
    const hit = hitTest(state.pointer.x, state.pointer.y);
    const changed = !sameHit(hit, state.hover);
    state.hover = hit;
    if (hit) showTooltip(hoverLabelFor(hit), state.pointer.x, state.pointer.y);
    else hideTooltip();
    if (changed) requestDraw();
  }
  function sameHit(a, b) {
    if (a === b) return true; if (!a || !b) return false;
    if (a.node && b.node) return a.node === b.node;
    if (a.kind !== b.kind) return false;
    if (a.kind === 'county' || a.kind === 'region' || a.kind === 'polity' || a.kind === 'pref' || a.kind === 'parcel' || a.kind === 'fallback') return a.feature === b.feature;
    if (a.kind === 'early') return a.point === b.point;
    return false;
  }
  function forgetHover() {
    // Also cancel a queued hover rAF: callers that still want a highlight
    // (after a zoom/fit animation, for example) reschedule it explicitly.
    if (state.hoverRaf) { cancelAnimationFrame(state.hoverRaf); state.hoverRaf = 0; }
    hideTooltip();
    if (state.hover) { state.hover = null; requestDraw(); }
  }
  function showTooltip(html, x, y) {
    if (!dom.hoverTip) return;
    dom.hoverTip.innerHTML = html; dom.hoverTip.hidden = false;
    const tw = dom.hoverTip.offsetWidth, th = dom.hoverTip.offsetHeight;
    let nx = x + 16, ny = y + 18;
    if (nx + tw > state.w - 8) nx = x - tw - 14;
    if (ny + th > state.h - 8) ny = y - th - 14;
    nx = Math.max(8, nx); ny = Math.max(8, ny);
    dom.hoverTip.style.left = nx + 'px'; dom.hoverTip.style.top = ny + 'px';
  }
  function hideTooltip() { if (dom.hoverTip) dom.hoverTip.hidden = true; }
  function updateHoverCursor() {
    if (!dom.mapCanvas) return;
    if (state.drag) { dom.mapCanvas.style.cursor = 'grabbing'; return; }
    const clickable = !!state.hover;
    dom.mapCanvas.style.cursor = clickable ? 'pointer' : 'grab';
  }
  function nodeBoundsForFocus(node) {
    if (!node) return null;
    const f = node.feature;
    if (!node.point && f && f._bl && isFinite(f._bl[0])) {
      const bl = f._bl, dx = Math.max(0.8, (bl[2] - bl[0]) * 0.08), dy = Math.max(0.6, (bl[3] - bl[1]) * 0.08);
      return [Math.max(60, bl[0] - dx), Math.max(-4, bl[1] - dy), Math.min(150, bl[2] + dx), Math.min(60, bl[3] + dy)];
    }
    const a = node.anchor;
    return a ? [a[0] - 0.9, a[1] - 0.7, a[0] + 0.9, a[1] + 0.7] : null;
  }
  function fitToNode(node) {
    if (!node || !state.w) return;
    const b = nodeBoundsForFocus(node);
    if (!b) return;
    const pad = isMobile() ? 24 : 58;
    state.fitTarget = { bounds: b, padding: pad };
    state.autoView = true;
    animateView(computeFit(b, pad, state.w, state.h), 560);
  }
  function updateDrillUI() {
    if (!dom.drillCrumbs || !dom.drillBar) return;
    const path = state.drillPath || [];
    let html = '<button type="button" class="drill-crumb' + (!path.length ? ' is-current' : '') + '" data-depth="-1" title="回到最高一级">天下</button>';
    path.forEach(function (node, i) {
      html += '<span class="drill-sep" aria-hidden="true">›</span>' +
        '<button type="button" class="drill-crumb' + (i === path.length - 1 ? ' is-current' : '') + '" data-depth="' + i + '" title="回到' + escapeHtml(node.n) + '">' + escapeHtml(node.n) + '</button>';
    });
    if (!path.length) html += '<span class="drill-hint">点击政权逐层展开</span>';
    else if (path.length === 1 && path[0].kind === 'polity') html += '<span class="drill-hint">点击省 / 道 / 路展开府州</span>';
    else if (path.length === 2 && path[1].kind === 'region') html += '<span class="drill-hint">点击府州展开县级</span>';
    dom.drillCrumbs.innerHTML = html;
    dom.drillBar.classList.toggle('is-deep', path.length > 0);
    if (dom.drillBack) dom.drillBack.disabled = !path.length;
  }
  function applyDrillPath(path, focusNode) {
    state.drillPath = path || [];
    state.selected = null;
    if (dom.placeCard) dom.placeCard.hidden = true;
    forgetHover();
    invalidateHierView();
    updateDrillUI();
    if (focusNode) fitToNode(focusNode);
    else if (state.period && state.phase) {
      fitToPeriodContent(state.period, state.phase, { animate: true });
    }
    requestDraw();
  }
  function expandDrillNode(node) {
    if (!node || !nodeHasVisibleChildren(node, state.layers)) return;
    const chain = [];
    let cur = node;
    while (cur) { chain.unshift(cur); cur = cur.parent; }
    applyDrillPath(chain, node);
  }
  function collapseDrill() {
    if (!state.drillPath || !state.drillPath.length) return;
    state.clickHistory.length = 0;
    const path = state.drillPath.slice(0, -1);
    applyDrillPath(path, path.length ? path[path.length - 1] : null);
  }
  function drillToDepth(depth) {
    state.clickHistory.length = 0;
    const path = depth < 0 ? [] : (state.drillPath || []).slice(0, depth + 1);
    applyDrillPath(path, path.length ? path[path.length - 1] : null);
  }
  function drillHome() { if (state.drillPath && state.drillPath.length) { state.clickHistory.length = 0; applyDrillPath([], null); } }
  function handleMapClick(px, py, ev) {
    const hit = hitTest(px, py);
    if (!hit) {
      if (state.selected) { state.selected = null; requestDraw(); }
      closePlaceCard(true);
      hideTooltip(); forgetHover();
      return;
    }
    if (hit.node && nodeHasVisibleChildren(hit.node, state.layers) && !getHierView().expanded.has(hit.node)) {
      expandDrillNode(hit.node);
      return;
    }
    state.selected = hit;
    renderPlaceCard(hit);
    requestDraw();
  }
  function closePlaceCard(keepSelection) {
    if (!dom.placeCard) return;
    dom.placeCard.hidden = true;
    if (!keepSelection) state.selected = null;
    requestDraw();
  }
  function findRegionForPoint(phase, ll) {
    if (!phase || !phase.rg) return null;
    for (let i = phase.rg.length - 1; i >= 0; i--) { if (pointInFeature(phase.rg[i], ll)) return phase.rg[i]; }
    return null;
  }
  function crumb(text, cls) { return '<span' + (cls ? ' class="' + cls + '"' : '') + '>' + escapeHtml(text) + '</span>'; }
  function crumbsHTML(items) {
    const out = [];
    items.forEach(function (it) {
      if (!it || !it.text) return;
      if (out.length) out.push('<span class="sep">›</span>');
      out.push(crumb(it.text, it.cls));
    });
    return out.join('');
  }
  function renderPlaceCard(hit) {
    const period = state.period;
    dom.placeCard.hidden = false;
    if (hit.kind === 'early') {
      const p = hit.point;
      dom.placeCard.innerHTML = '<div class="pc-top"><div><span class="pc-kicker">战国 · 可考县邑（约前300年）</span><h3 class="pc-title">' + escapeHtml(p.n) + '</h3></div><button type="button" class="pc-close" aria-label="关闭地点卡片">×</button></div>' +
        '<div class="pc-crumbs">' + crumbsHTML([{ text: '战国', cls: 'crumb-top' }, { text: p.k || '县邑' }, { text: p.n, cls: 'crumb-now' }]) + '</div>' +
        '<div class="pc-grid"><div class="pc-cell"><b>类型</b><span>' + escapeHtml(p.k || '县邑') + '</span></div><div class="pc-cell"><b>治所今地</b><span>' + escapeHtml(p.loc || '未详') + '</span></div></div>' +
        '<p class="pc-note">据 CHGIS V6 县治点；战国县邑可考者有限，仅作点位示意，不绘辖区。</p>';
    } else if (hit.feature && hit.feature._synthGroup) {
      const f = hit.feature, node = hit.node;
      const isProvince = hit.kind === 'region';
      const label = isProvince ? '省道待考分组' : '府州待考分组';
      const chain = [];
      for (let cur = node ? node.parent : null; cur; cur = cur.parent) chain.unshift(cur.n);
      chain.push(f.n);
      const childCount = node && node.children ? node.children.length : 0;
      dom.placeCard.innerHTML = '<div class="pc-top"><div><span class="pc-kicker">' + label + '</span><h3 class="pc-title">' + escapeHtml(f.n) + '</h3></div><button type="button" class="pc-close" aria-label="关闭地点卡片">×</button></div>' +
        '<div class="pc-crumbs">' + crumbsHTML(chain.map(function (name, i) { return { text: name, cls: i === chain.length - 1 ? 'crumb-now' : 'crumb-top' }; })) + '</div>' +
        '<div class="pc-grid">' +
          '<div class="pc-cell"><b>用途</b><span>逐层检索的兜底分组，不是新增政区</span></div>' +
          '<div class="pc-cell"><b>下辖条目</b><span>' + childCount + ' 个' + (isProvince ? '府州/县级单位' : '县级单位') + '</span></div>' +
          '<div class="pc-cell"><b>图面轮廓</b><span>沿用父级' + (isProvince ? '政权' : '省道/路') + '轮廓，无独立边界</span></div>' +
        '</div>' +
        '<p class="pc-note">源数据中有 ' + childCount + ' 个' + (isProvince ? '府州' : '县级') + '单位缺少可核对的' + (isProvince ? '省/道/路' : '府/州') + '归属，故按' + (isProvince ? '所属政权' : '所属道/路/省') + '归入本组。它只是让这些原有地块仍能按国→省→郡→县依次点开的导航入口，不新增历史地名、不推断隶属，也不绘制新的历史边界。</p>';
    } else if (hit.kind === 'pref') {
      const f = hit.feature;
      const meta = state.countyMeta || {};
      const top = findRegionForPoint(state.phase, f.xy || f._anchor);
      const yearText = meta.baseline ? '1911 年（民国暂用）' : (formatYear(meta.lookupYear || state.countyKey) + ' 年');
      const seats = countCountySeatsIn(f);
      const isH = !!f.hartwell;
      const hyText = isH ? String(f.hy || '') + ' 年切片' : '';
      dom.placeCard.innerHTML = '<div class="pc-top"><div><span class="pc-kicker">' + (isH ? '府州地块 · Hartwell v5 补全' : '府州地块') + '</span><h3 class="pc-title">' + escapeHtml(f.n) + '</h3></div><button type="button" class="pc-close" aria-label="关闭地点卡片">×</button></div>' +
        '<div class="pc-crumbs">' + crumbsHTML([{ text: top ? top.n : '府州', cls: 'crumb-top' }, f.p ? { text: f.p } : null, { text: f.n, cls: 'crumb-now' }]) + '</div>' +
        '<div class="pc-grid">' +
          '<div class="pc-cell"><b>类型</b><span>' + escapeHtml(f.k || '府州') + '</span></div>' +
          '<div class="pc-cell"><b>境内县治点</b><span>' + seats + ' 处（按点位套合）</span></div>' +
          (isH
            ? '<div class="pc-cell"><b>边界来源</b><span>Hartwell GIS v5 · ' + escapeHtml(hyText) + '</span></div>' +
              '<div class="pc-cell"><b>名称/层级</b><span>CHGIS V6 · ' + escapeHtml(yearText) + '</span></div>'
            : '<div class="pc-cell"><b>数据年份</b><span>CHGIS V6 · ' + escapeHtml(yearText) + '</span></div>') +
        '</div>' +
        (isH
          ? '<p class="pc-note">该府州边界取自 Hartwell GIS v5（' + escapeHtml(hyText) + '）的府级真实多边形，裁到当年高级政区面内并扣除已有 CHGIS 府州面后补齐空缺；名称、类型与归属取其治所对应的 CHGIS V6 当年府治记录。它是外部学术来源，不是 CHGIS V6 时间序列面，也不是人工示意图。</p>'
          : '<p class="pc-note">该府州地块使用 CHGIS V6 的真实历史多边形，不是由县治点生成的算法区块；无多边形数据的府州留白。</p>');
    } else if (hit.kind === 'parcel') {
      const f = hit.feature;
      const meta = state.countyMeta || {};
      const yearText = meta.baseline ? '1911 年（民国暂用）' : (formatYear(meta.lookupYear || state.countyKey) + ' 年');
      const geoParent = hit.node && hit.node.parent && hit.node.parent.kind === 'pref' ? hit.node.parent.n : '';
      const parentConflict = !!(geoParent && f.p && unitBaseName(geoParent) !== unitBaseName(f.p));
      dom.placeCard.innerHTML = '<div class="pc-top"><div><span class="pc-kicker">县级地块</span><h3 class="pc-title">' + escapeHtml(f.n) + '</h3></div><button type="button" class="pc-close" aria-label="关闭地点卡片">×</button></div>' +
        '<div class="pc-crumbs">' + crumbsHTML([f.p ? { text: f.p } : null, { text: f.n, cls: 'crumb-now' }]) + '</div>' +
        '<div class="pc-grid">' +
          '<div class="pc-cell"><b>类型</b><span>' + escapeHtml(f.k || '县级') + '</span></div>' +
          (f.p ? '<div class="pc-cell"><b>官方上级</b><span>' + escapeHtml(f.p) + '</span></div>' : '') +
          (parentConflict ? '<div class="pc-cell"><b>图面归属</b><span>' + escapeHtml(geoParent) + '</span></div>' : '') +
          '<div class="pc-cell"><b>数据年份</b><span>CHGIS V6 · ' + escapeHtml(yearText) + '</span></div>' +
        '</div>' +
        '<p class="pc-note">1911 年官方县级地块，经拓扑清理后填色显示；本块暂时无法与同年县治点一一配对，故不列治所今地。' +
        (parentConflict ? '官方 CHGIS 父名与本块的最大相交府府面不一致，图面按几何父府挂载，官方字段未改写。' : '') + '</p>';
    } else if (hit.kind === 'fallback') {
      const f = hit.feature;
      dom.placeCard.innerHTML = '<div class="pc-top"><div><span class="pc-kicker">府辖未分县区域</span><h3 class="pc-title">' + escapeHtml(f.n) + '</h3></div><button type="button" class="pc-close" aria-label="关闭地点卡片">×</button></div>' +
        '<div class="pc-crumbs">' + crumbsHTML([{ text: f.p || f.n, cls: 'crumb-top' }, { text: '未分县', cls: 'crumb-now' }]) + '</div>' +
        '<div class="pc-grid">' +
          '<div class="pc-cell"><b>类型</b><span>府/厅/州辖地方 · 未分县</span></div>' +
          '<div class="pc-cell"><b>边界来源</b><span>府级官方多边形扣除县级地块后的余域</span></div>' +
          '<div class="pc-cell"><b>数据年份</b><span>CHGIS V6 · 1911 年</span></div>' +
        '</div>' +
        '<p class="pc-note">这片区域在 CHGIS 1911 年图层中没有县级多边形（多为旗、盟、土司或边地府厅），因此以府级官方边界托底，不伪造县界或泰森多边形。</p>';
    } else if (hit.kind === 'polity') {
      const f = hit.feature, role = f.r || 'neighbor';
      const roleText = ROLE_LABELS[role] || '政权';
      const gapNote = hit.gap ? '此处的源数据没有' + escapeHtml(hit.gapLevel || '高级政区') + '多边形，图面沿用该政权底色；没有补造边界。' : '';
      dom.placeCard.innerHTML = '<div class="pc-top"><div><span class="pc-kicker">政权</span><h3 class="pc-title">' + escapeHtml(f.n) + '</h3></div><button type="button" class="pc-close" aria-label="关闭地点卡片">×</button></div>' +
        '<div class="pc-crumbs">' + crumbsHTML([{ text: '天下', cls: 'crumb-top' }, { text: f.n, cls: 'crumb-now' }]) + '</div>' +
        '<div class="pc-grid">' +
          '<div class="pc-cell"><b>类型</b><span>' + escapeHtml(f.k || roleText) + '</span></div>' +
          '<div class="pc-cell"><b>地位</b><span>' + escapeHtml(roleText) + '</span></div>' +
        '</div>' +
        '<p class="pc-note">' + (role === 'neighbor' ? '周边政权，不纳入华夏文化圈；本图未收录其下级政区。' : '该政权在当前时期没有可继续展开的下级政区数据。') + gapNote + '</p>';
    } else if (hit.kind === 'region') {
      const f = hit.feature, parent = hit.node && hit.node.parent;
      const gapNote = hit.gap ? '此处的源数据没有' + escapeHtml(hit.gapLevel || '下级政区') + '多边形，图面沿用该高级政区底色；没有补造边界。' : '';
      dom.placeCard.innerHTML = '<div class="pc-top"><div><span class="pc-kicker">' + escapeHtml(f.k || '高级政区') + '</span><h3 class="pc-title">' + escapeHtml(f.n) + '</h3></div><button type="button" class="pc-close" aria-label="关闭地点卡片">×</button></div>' +
        '<div class="pc-crumbs">' + crumbsHTML([parent ? { text: parent.n, cls: 'crumb-top' } : { text: '天下', cls: 'crumb-top' }, { text: f.n, cls: 'crumb-now' }]) + '</div>' +
        '<div class="pc-grid">' +
          '<div class="pc-cell"><b>层级</b><span>' + escapeHtml(f.k || '高级政区') + '</span></div>' +
          (parent ? '<div class="pc-cell"><b>所属政权</b><span>' + escapeHtml(parent.n) + '</span></div>' : '') +
        '</div>' +
        '<p class="pc-note">该高级政区在当前年份没有可继续展开的下级政区数据。' + gapNote + '</p>';
    } else {
      const f = hit.feature, modern = state.countyKey === 'modern';
      const kindText = modern ? '现行县级政区' : (period.id === 'roc' ? '民国初年县治（1911年基准）' : '县级治所');
      let crumbs = [], cells = '';
      if (modern) {
        if (f.sar || f.top === f.n) crumbs = [{ text: f.top, cls: 'crumb-top' }, { text: f.n, cls: 'crumb-now' }];
        else crumbs = [{ text: f.top, cls: 'crumb-top' }, f.p ? { text: f.p } : null, { text: f.n, cls: 'crumb-now' }];
        cells = '<div class="pc-cell"><b>所属设区市</b><span>' + escapeHtml(f.p || '—') + '</span></div>' +
          '<div class="pc-cell"><b>省级政区</b><span>' + escapeHtml(f.top || '—') + '</span></div>' +
          '<div class="pc-cell"><b>区划代码</b><span>' + escapeHtml(f.code || '—') + '</span></div>' +
          '<div class="pc-cell"><b>图层基准</b><span>现行区划（含台湾地区）</span></div>';
      } else {
        const top = findRegionForPoint(state.phase, f.xy || f.c);
        const meta = state.countyMeta || {};
        const yearText = meta.baseline ? '1911 年（民国暂用）' : (formatYear(meta.lookupYear || state.countyKey) + ' 年');
        crumbs = [{ text: top ? top.n : period.name, cls: 'crumb-top' }, f.p ? { text: f.p } : null, { text: f.n, cls: 'crumb-now' }];
        cells = '<div class="pc-cell"><b>高级政区</b><span>' + escapeHtml(top ? (top.n + (top.k ? '（' + top.k + '）' : '')) : '—') + '</span></div>' +
          (f.p ? '<div class="pc-cell"><b>上级</b><span>' + escapeHtml(f.p) + '</span></div>' : '') +
          '<div class="pc-cell"><b>治所今地</b><span>' + escapeHtml(f.loc || '未详') + '</span></div>' +
          '<div class="pc-cell"><b>数据年份</b><span>CHGIS V6 · ' + escapeHtml(yearText) + '</span></div>';
      }
      dom.placeCard.innerHTML = '<div class="pc-top"><div><span class="pc-kicker">' + escapeHtml(kindText) + '</span><h3 class="pc-title">' + escapeHtml(f.n) + '</h3></div><button type="button" class="pc-close" aria-label="关闭地点卡片">×</button></div>' +
        '<div class="pc-crumbs">' + crumbsHTML(crumbs) + '</div>' +
        '<div class="pc-grid">' + cells + '</div>' +
        '<p class="pc-note">' + (modern ? '现行区划数据来自 DataV.GeoAtlas，并补充台湾地区县市与香港、澳门。' :
          (state.countyMeta && state.countyMeta.baseline ? '本年份暂无逐年纪录，暂用 1911 年基准，不代表该年实际区划。' : '县治为 CHGIS V6 点记录，按当前年份过滤。') +
          '本图不绘制算法生成的县界。' +
          (state.countyKey === '1911' ? '宣统三年（1911）县级地块取自 CHGIS 官方切片，经拓扑清理后随府州逐层展开；点击府州后以县级地块与县治点显示，点击地块或县治点均可定位。' : '')) + '</p>';
    }
    const closeBtn = dom.placeCard.querySelector('.pc-close');
    if (closeBtn) closeBtn.addEventListener('click', function (e) { e.stopPropagation(); closePlaceCard(); });
  }

  /* ---------------- main year orchestration ---------------- */
  async function setYear(rawYear, opts) {
    opts = opts || {};
    let year = clamp(Math.round(rawYear), YMIN, YMAX);
    if (year === 0) year = opts.dir === -1 ? -1 : 1;
    const period = periodForYear(year);
    const seq = ++state.reqSeq;
    const periodChanged = period.id !== state.periodId;
    const mode = countyModeForYear(year);
    state.year = year; state.periodId = period.id; state.period = period;
    state.clickHistory.length = 0;
    if (periodChanged) activatePeriodUI(period);

    let polPromise = null;
    if (!DATA.polities[period.id]) {
      setMapStatus('正在展开舆图…');
      polPromise = loadScriptOnce('data/polities/' + period.map + '.js', function () { return !!DATA.polities[period.id]; });
    }
    let culturePromise = null;
    if (!CULTURE[period.id]) {
      culturePromise = loadScriptOnce('data/culture/' + period.id + '.js', function () { return !!CULTURE[period.id]; });
    }
    let gapfixPromise = null;
    if (!(window.AtlasGapfix && window.AtlasGapfix[period.id])) {
      gapfixPromise = loadScriptOnce('data/gapfix/' + period.id + '.js', function () { return !!(window.AtlasGapfix && window.AtlasGapfix[period.id]); });
    }
    let regionGapPromise = null;
    if (!(window.AtlasRegionGaps && window.AtlasRegionGaps[period.id])) {
      regionGapPromise = loadScriptOnce('data/regiongaps/' + period.id + '.js', function () { return !!(window.AtlasRegionGaps && window.AtlasRegionGaps[period.id]); });
    }
    let countyPromise = null;
    if (mode && mode.type === 'modern' && !DATA.counties.modern) {
      setMapStatus(polPromise ? '正在展开舆图…' : '正在展开州县…');
      countyPromise = loadScriptOnce('data/counties/modern.js', function () { return !!DATA.counties.modern; });
    } else if (mode && mode.type === 'annual') {
      const annualLookup = mode.lookup;
      countyPromise = (async function () {
        if (!DATA.annualIndex) await loadScriptOnce('data/counties/annual-index.js', function () { return !!DATA.annualIndex; });
        const bucket = annualBucketForYear(annualLookup);
        const loads = [];
        if (bucket && !(DATA.annualChunks && DATA.annualChunks[bucket.id])) {
          loads.push(loadScriptOnce(DATA.annualIndex.path + bucket.id + '.js', function () { return !!(DATA.annualChunks && DATA.annualChunks[bucket.id]); }));
        }
        if (bucket && !(DATA.hartwellFills && DATA.hartwellFills[bucket.id])) {
          loads.push(loadScriptOnce('data/hartwell-fills/' + bucket.id + '.js', function () { return !!(DATA.hartwellFills && DATA.hartwellFills[bucket.id]); }));
        }
        if ((annualLookup === 1820 || annualLookup === 1911) && !DATA.annualSlices) {
          loads.push(loadScriptOnce(DATA.annualIndex.slicesFile, function () { return !!DATA.annualSlices; }));
        }
        if (annualLookup === 1911 && !DATA.parcels1911) {
          loads.push(loadScriptOnce('data/counties/parcels-1911.js', function () { return !!DATA.parcels1911; }));
        }
        await Promise.all(loads);
      })();
      setMapStatus(polPromise ? '正在展开舆图…' : '正在展开历年州县…');
    }
    if (culturePromise || gapfixPromise || regionGapPromise) setMapStatus('正在展开舆图…');
    try {
      if (polPromise) await polPromise;
      if (culturePromise) await culturePromise;
      if (gapfixPromise) await gapfixPromise;
      if (regionGapPromise) await regionGapPromise;
      if (seq !== state.reqSeq) return;
      if (countyPromise) await countyPromise;
      if (seq !== state.reqSeq) return;
    } catch (err) {
      console.error(err);
      if (seq === state.reqSeq) {
        // Roll back to the last year that actually finished loading instead
        // of leaving state.year pointing at a map that was never displayed.
        if (state.shownPeriod) {
          state.year = state.shownYear;
          state.periodId = state.shownPeriod.id;
          state.period = state.shownPeriod;
          activatePeriodUI(state.shownPeriod);
          updateYearUI(state.shownPeriod);
        }
        setMapStatus(null);
        showToast('舆图载入失败，请重试');
        if (!state.loaded) {
          const sub = $('.loading-sub');
          if (sub) sub.textContent = '舆图载入失败，请刷新页面重试';
        }
      }
      return;
    }
    const pdata = DATA.polities[period.id];
    state.periodData = pdata;
    const pick = pickPhase(pdata, year);
    attachGapFixes(pick, period);
    attachRegionGapLabels(pick, period);
    const phase = colorizePhase(attachCultureGeometry(preparePhase(pick), period), period);
    state.phase = phase;
    // county layer: modern real polygons, or annual historical seats/boundaries
    if (mode && mode.type === 'modern') {
      const cd = prepareCountySet(DATA.counties.modern);
      state.countyKey = 'modern'; state.countyData = cd;
      state.countyMeta = (DATA.countyMeta && DATA.countyMeta.modern) || { counties: cd.counties.length, prefs: (cd.prefs || []).length };
    } else if (mode && mode.type === 'annual') {
      const cd = prepareCountySet(buildAnnualView(year));
      state.countyKey = mode.key; state.countyData = cd; state.countyMeta = cd.meta;
    } else {
      state.countyKey = null; state.countyData = null; state.countyMeta = null;
    }
    // Rebuild the drill-down tree for this year.  Every open/year change lands
    // on the default drill depth: a unified dynasty opens on its high-level
    // units, while coexisting regimes open on the polity level (one flat
    // colour each).  See defaultDrillPath.
    state.hierarchy = buildHierarchy(period, year, phase);
    state.drillPath = defaultDrillPath(state.hierarchy);
    invalidateHierView();
    state.selected = null;
    if (dom.placeCard) dom.placeCard.hidden = true;
    state.shownYear = year; state.shownPeriod = period;
    state.clickHistory.length = 0;
    forgetHover();
    updateDrillUI();
    updateRegimes();
    updateCulture(period, phase);
    updateMapHeader();
    updateLegendMeta();
    updateYearUI(period);
    setMapStatus(null);
    requestDraw();
    if ((opts.fit || opts.initial) && phase) fitToPeriodContent(period, phase, { animate: !opts.initial, initial: !!opts.initial });
    if (!state.loaded) {
      state.loaded = true;
      const app = $('#app'); if (app) app.classList.remove('is-loading');
      const ls = $('#loadingScreen'); if (ls) ls.classList.add('is-hidden');
      setTimeout(function () { if (ls) ls.style.display = 'none'; }, 650);
    }
  }

  function boot() {
    dom = {
      brandBtn: $('#brandBtn'), searchBox: $('#searchBox'), searchInput: $('#searchInput'), searchResults: $('#searchResults'),
      aboutBtn: $('#aboutBtn'), aboutModal: $('#aboutModal'), aboutClose: $('#aboutClose'),
      dynastyList: $('#dynastyList'), mapStage: $('#mapStage'), mapCanvas: $('#mapCanvas'), mapTitle: $('#mapTitle'),
      mapEyebrow: $('#mapEyebrow'), mapHeading: $('#mapHeading'), phaseCaption: $('#phaseCaption'),
      drillBar: $('#drillBar'), drillBack: $('#drillBack'), drillCrumbs: $('#drillCrumbs'),
      fitBtn: $('#fitBtn'), eurasiaBtn: $('#eurasiaBtn'), layersBtn: $('#layersBtn'), zoomInBtn: $('#zoomInBtn'), zoomOutBtn: $('#zoomOutBtn'),
      neighborLayerSub: $('#neighborLayerSub'),
      layerPanel: $('#layerPanel'), mapStatus: $('#mapStatus'), mapStatusText: $('#mapStatusText'),
      legendMeta: $('#legendMeta'), legendBounds: $('#legendBounds'), legendFallback: $('#legendFallback'), legendRegimeSwatch: $('#legendRegimeSwatch'), legendJimiSwatch: $('#legendJimiSwatch'), countyLayerTitle: $('#countyLayerTitle'), countyLayerSub: $('#countyLayerSub'), prefLayerTitle: $('#prefLayerTitle'), prefLayerSub: $('#prefLayerSub'), legendCountyLabel: $('#legendCountyLabel'), legendPrefLabel: $('#legendPrefLabel'), mapScale: $('#mapScale'), mapToast: $('#mapToast'), placeCard: $('#placeCard'), hoverTip: $('#hoverTip'), mapHint: $('#mapHint'),
      regimeCount: $('#regimeCount'), regimeList: $('#regimeList'), cultureChips: $('#cultureChips'), cultureDesc: $('#cultureDesc'), cultureCount: $('#cultureCount'),
      tbPeriod: $('#tbPeriod'), tbYear: $('#tbYear'), tbPrefix: $('#tbPrefix'), tbEraShort: $('#tbEraShort'), tbFoot: $('#tbFoot'),
      playBtn: $('#playBtn'), yearBack: $('#yearBack'), yearFwd: $('#yearFwd'), yearInput: $('#yearInput'), yearGo: $('#yearGo'),
      prevPeriod: $('#prevPeriod'), nextPeriod: $('#nextPeriod'), todayBtn: $('#todayBtn'), yearSlider: $('#yearSlider'),
      eraBand: $('#eraBand'), trackTicks: $('#trackTicks'), speedSeg: $('#speedSeg'), mapScaleBar: null,
      topRange: $('#topRange'), railFootNote: $('#railFootNote')
    };
    if (dom.topRange) dom.topRange.textContent = '前 ' + Math.abs(YMIN) + ' — ' + YMAX;
    if (dom.railFootNote) dom.railFootNote.textContent = '自' + PERIODS[0].name + '至' + PERIODS[PERIODS.length - 1].name + ' · ' + PERIODS.length + ' 个时期';
    if (dom.todayBtn) {
      dom.todayBtn.textContent = YMAX >= 2026 ? '今' : formatYear(YMAX);
      dom.todayBtn.title = YMAX >= 2026 ? '跳至今日（2026）' : '跳至 ' + YMAX + ' 年（当前截止）';
    }
    dom.scaleBar = dom.mapScale ? dom.mapScale.querySelector('.scale-bar') : null;
    dom.scaleText = dom.mapScale ? dom.mapScale.querySelector('.scale-text') : null;
    if (dom.mapHint && window.matchMedia && window.matchMedia('(pointer: coarse)').matches) {
      dom.mapHint.textContent = '点按政权 / 省 / 府逐层展开 · 右上按钮缩放';
    }
    dom.ctx = dom.mapCanvas.getContext('2d');
    state.dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1), 2.2);
    prepareGeo();
    buildDynastyRail();
    buildEraBand();
    bindStaticUI();
    bindSearch();
    initMapEngine();
    buildSearchIndex();
    dom.yearSlider.min = '0'; dom.yearSlider.max = String(AXIS_MAX);
    window.__atlas = { state: state, setYear: setYear, draw: function () { if (state.renderLayers) state.renderLayers.key = null; draw(); }, drawCached: draw, requestDraw: requestDraw, fitCurrentPeriod: fitCurrentPeriod, fitEurasia: fitEurasia, zoomBy: zoomBy, zoomAt: zoomAt, goToPeriod: goToPeriod, periodForYear: periodForYear, hitTest: hitTest, screenOfLonLat: screenOfLonLat, scopedNeighborNames: scopedNeighborNames, drillBack: collapseDrill, drillHome: drillHome, drillToDepth: drillToDepth, expandNode: expandDrillNode, frontier: function () { return getHierView().frontier; }, handleClickAt: function (px, py) { handleMapClick(px, py); }, active: function () { return RUL.active(state.year); }, colorInfoForPref: function (name) { if (!state.countyData) return null; const prefs = state.countyData.prefs || []; const f = prefs.filter(function (x) { return x.n === name; })[0]; if (!f) return null; const info = cellPaintInfo(f); return { name: f.n, kind: f.k || '', style: info.style, base: info.base, level: info.level, jimi: info.jimi }; }, hierColorForPref: function (name) { if (!state.hierarchy) return null; const node = state.hierarchy.nodes.filter(function (n) { return n.kind === 'pref' && n.n === name; })[0]; if (!node) return null; const lv = hierarchyJimiLevel(node); return { name: node.n, kind: node.k || '', fill: nodeFillHex(node), jimi: lv, parent: node.parent ? node.parent.n : '' }; } };
    setYear(CFG.year.initial, { initial: true, source: 'init', fit: true }).catch(function (err) {
      console.error(err);
      const sub = $('.loading-sub'); if (sub) sub.textContent = '舆图载入失败，请刷新页面重试';
      setMapStatus(null);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

})();


