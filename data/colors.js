/*
 * 地图色彩约定（手工维护）
 *
 * 1. 一个主要华夏政权只使用一种基色；同名/同源政权跨分期沿用同一 token。
 * 2. 都护、都司/卫等政权级辖区，以及府州地块中的宣慰、宣抚、安抚、
 *    招讨、长官、土司等羁縻机构，沿用宗主政权的基色，再按控制力层级
 *    调淡，不再各自取随机色。普通府、州、卫、所仍属直接统治，不因
 *    名称含“卫/所”而被误判。
 * 3. 前后相继的政权（汉/东汉、宋/南宋、元/北元、明/南明等）共用一个 token。
 * 4. 分期专属的 token 不在此表时，沿用该分期数据中第一次出现的政权色，
 *    从而保证同一分期、不同阶段之间颜色不跳变。
 */
(function () {
  'use strict';

  // token -> 基色。这里只列需要跨分期统一的主要政权。
  const regimes = {
    'zhou': '#9a6335',
    // 先秦诸侯：同一诸侯国跨西周、春秋、战国沿用同一色。
    'qi': '#2b7270',
    'chu': '#2d6b3f',
    'yan-state': '#365880',
    'jin-state': '#b04f3e',
    'wu-state': '#3f7fa6',
    'song-state': '#8a5a36',
    'lu': '#c4516c',
    'wei-state': '#6d8a56',
    'zheng': '#1c7eb2',
    'yue': '#7c6a9e',
    'chen': '#b07a45',
    'cai': '#9a6a8a',
    'cao': '#a78c3a',
    'shen': '#8a7a4f',
    'sui-state': '#5d8a80',
    'ju': '#4f8f7a',
    'xi-state': '#996b55',
    'xu-zhou': '#7f7d5e',
    'zhu': '#a8624e',
    'xu-state': '#6c8d86',
    'shu-state': '#8c6239',
    'ba': '#52788a',
    'yiqu': '#c4942b',
    'xianyu': '#4f8f44',
    'zhongshan': '#4f8f44',
    'wei-zhanguo': '#7a4988',
    'zhao-state': '#b54434',
    'dai-state': '#b54434',
    'han-state': '#d46b27',
    'qin': '#5a554f',
    'han': '#b5452f',
    'xin': '#9b5b34',
    'wei': '#4a6fa5',
    'shu': '#c98a2b',
    'wu': '#3f8f6a',
    'jin': '#a0683f',
    'tuyuhun': '#2e7885',
    'tibet': '#a8583b',
    'nanzhao': '#7a5c91',
    'sui': '#8a6d3b',
    'tang': '#c6952b',
    'wu-zhou': '#9b3b4a',
    'song': '#4f8a5f',
    'liao': '#5b7fa6',
    'xixia': '#9b7653',
    'jin-jurchen': '#c9a227',
    'dali': '#7a5c91',
    'mongol': '#4a6984',
    'yuan': '#4b6587',
    'ming': '#b23a3a',
    'qing': '#d4a017',
    'roc': '#4f6d8f',
    'prc': '#c13b2e',
    // 并立或过渡政权
    'xichu': '#2d6b3f',
    'ming-xia': '#c98a2b',
    'yuan-liang': '#6b5b95'
  };

  // "分期|政权名" -> token。未列出的按 "分期|政权名" 自动成组，
  // 这样战国的魏与三国的魏、南北朝的宋与赵宋、五代的晋与两晋不会串色。
  const identity = {
    'xizhou|西周': 'zhou',
    'zhanguo|秦': 'qin',
    'qin|秦': 'qin',
    'chuhan|秦': 'qin',
    'chuhan|汉': 'han',
    'xihan|汉': 'han',
    'xihan|西域都护府': 'han',
    'xin|新朝': 'xin',
    'donghan|东汉': 'han',
    'sanguo|魏': 'wei',
    'sanguo|蜀汉': 'shu',
    'sanguo|吴': 'wu',
    'xijin|晋': 'jin',
    'dongjin|东晋': 'jin',
    'sui|隋': 'sui',
    'tang|唐': 'tang',
    'tang|唐、岐': 'tang',
    'tang|武周': 'wu-zhou',
    'beisong|宋': 'song',
    'nansong|南宋': 'song',
    'yuan|南宋': 'song',
    'yuan|南宋（闽广行朝）': 'song',
    'wudai|辽': 'liao',
    'wudai|契丹': 'liao',
    'beisong|辽': 'liao',
    'wudai|大理': 'dali',
    'beisong|大理': 'dali',
    'nansong|大理': 'dali',
    'beisong|西夏': 'xixia',
    'tang|党项（定难军）': 'xixia',
    'wudai|党项（定难军）': 'xixia',
    'beisong|党项（定难军）': 'xixia',
    'beisong|金': 'jin-jurchen',
    'nansong|金': 'jin-jurchen',
    'nansong|大蒙古国': 'mongol',
    'yuan|元': 'yuan',
    'ming|北元': 'yuan',
    'yuan|明夏': 'ming-xia',
    'yuan|夏（明玉珍）': 'ming-xia',
    'ming|明夏': 'ming-xia',
    'yuan|元梁王': 'yuan-liang',
    'ming|元梁王': 'yuan-liang',
    'ming|明': 'ming',
    'qing|南明': 'ming',
    'qing|明郑': 'ming',
    'ming|清': 'qing',
    'ming|后金': 'qing',
    'qing|清': 'qing',
    'roc|中华民国': 'roc',
    'prc|中华人民共和国': 'prc',
    'tang|吐蕃': 'tibet',
    'tang|南诏': 'nanzhao',
    'tang|吐谷浑': 'tuyuhun',
    'sui|吐谷浑': 'tuyuhun',
    'dongjin|吐谷浑': 'tuyuhun',
    'nanbei|吐谷浑': 'tuyuhun',
    'chuhan|西楚': 'xichu',
    'chuhan|楚（怀王 · 项羽）': 'xichu',
    'donghan|曹操': 'wei',
    'donghan|刘备': 'shu',
    'donghan|孙权': 'wu',
    'donghan|孙策': 'wu',
    'sanguo|刘备': 'shu',
    'sanguo|孙权': 'wu'
  };

  // 先秦诸侯国按国名共用 token（只在西周、春秋、战国三个分期生效）。
  const earlyStates = {
    '周王畿': 'zhou', '周王室': 'zhou', '周': 'zhou',
    '秦': 'qin', '楚': 'chu', '齐': 'qi', '燕': 'yan-state', '晋': 'jin-state',
    '吴': 'wu-state', '宋': 'song-state', '鲁': 'lu', '卫': 'wei-state', '郑': 'zheng',
    '越': 'yue', '陈': 'chen', '蔡': 'cai', '曹': 'cao', '申': 'shen', '随': 'sui-state',
    '莒': 'ju', '息': 'xi-state', '许': 'xu-zhou', '邾': 'zhu', '徐': 'xu-state',
    '蜀': 'shu-state', '巴': 'ba', '义渠': 'yiqu', '鲜虞': 'xianyu', '中山': 'zhongshan',
    '魏': 'wei-zhanguo', '赵': 'zhao-state', '代': 'dai-state', '韩': 'han-state'
  };
  ['xizhou', 'chunqiu', 'zhanguo'].forEach(function (periodId) {
    Object.keys(earlyStates).forEach(function (name) {
      const key = periodId + '|' + name;
      if (!Object.prototype.hasOwnProperty.call(identity, key)) identity[key] = earlyStates[name];
    });
  });

  // 右侧「当时天下」政权卡片 id -> 与地图相同的 token。
  // 未列出的政权保留 rulers 数据里的原色，避免把尚无法与地图一一对应的
  // 小政权强行套色。
  const rulerIdentity = {
    zhou: 'zhou', qin_state: 'qin', qin: 'qin', xichu: 'xichu',
    xihan: 'han', xin: 'xin', donghan: 'han',
    wei: 'wei', shu: 'shu', wu: 'wu', xijin: 'jin', dongjin: 'jin',
    sui: 'sui', tang: 'tang', wu_zhou: 'wu-zhou', tufan: 'tibet', nanzhao: 'nanzhao',
    beisong: 'song', nansong: 'song', liao: 'liao', xixia: 'xixia',
    jin: 'jin-jurchen', menggu: 'mongol', yuan: 'yuan', beiyuan: 'yuan',
    ming: 'ming', houjin_late: 'qing', qing: 'qing', nanming: 'ming', mingzheng: 'ming',
    roc: 'roc', prc: 'prc',
    // 先秦诸侯
    qi_jiang: 'qi', qi_tian: 'qi', chu: 'chu', jin_state: 'jin-state',
    yan: 'yan-state', zhao: 'zhao-state', wei_state: 'wei-zhanguo',
    han_state: 'han-state', wu_state: 'wu-state', yue: 'yue'
  };

  // 控制力层级：lighten 数值越大，基色与羊皮纸底色混合得越多，颜色越淡。
  // gate 为“可视为羁縻/土司地块”的判断依据，用于府州/县级地块的淡色显示。
  const levels = {
    direct: { order: 0, label: '直接统治', lighten: 0 },
    high: { order: 1, label: '布政司 · 军府', lighten: 0.22 },
    strong: { order: 2, label: '都护府 · 都司', lighten: 0.34 },
    medium: { order: 3, label: '宣慰司 · 卫所', lighten: 0.46 },
    loose: { order: 4, label: '宣抚司 · 土司', lighten: 0.58 },
    nominal: { order: 5, label: '羁縻 · 自治', lighten: 0.68 }
  };

  // 政权级 protectorate：按名称/职名判断控制层级。
  const controlByName = {
    '交趾布政司': 'high',
    '西海等四郡': 'high',
    '奴儿干都司': 'loose',
    '黑水都督府': 'medium',
    '哈密卫': 'medium',
    '昆陵、濛池都护府': 'strong',
    '中天竺': 'nominal',
    '西域长史府': 'medium',
    '归义军': 'loose',
    '沙州归义军': 'loose',
    '南匈奴': 'loose',
    '薛延陀': 'loose',
    '吐谷浑': 'loose',
    '党项（定难军）': 'loose',
    '西藏（驻藏大臣）': 'medium',
    '吐蕃（总制院辖）': 'medium',
    '外蒙古（自治）': 'nominal',
    '外蒙古（自治 · 苏控）': 'nominal'
  };

  const controlRules = [
    { re: /布政司/, level: 'high' },
    { re: /四郡/, level: 'high' },
    { re: /都护府/, level: 'strong' },
    { re: /都司/, level: 'strong' },
    { re: /都督府/, level: 'medium' },
    { re: /长史府/, level: 'medium' },
    { re: /宣慰/, level: 'medium' },
    { re: /驻藏大臣/, level: 'medium' },
    { re: /宣抚|安抚|招讨/, level: 'loose' },
    { re: /长官司|土司|土官/, level: 'loose' },
    { re: /归义军|定难军/, level: 'loose' },
    { re: /自治|苏控/, level: 'nominal' }
  ];

  // 府州/县级地块里出现这些职名时，视为该政权色阶中较淡的羁縻/土司部分。
  const jimiTitleRules = [
    { re: /宣慰/, level: 'medium' },
    { re: /宣抚|安抚|招讨/, level: 'loose' },
    { re: /长官司|土司|土官/, level: 'loose' }
  ];

  window.AtlasColors = {
    version: 1,
    paper: '#f1e9d8',
    regimes: regimes,
    identity: identity,
    rulerIdentity: rulerIdentity,
    levels: levels,
    controlByName: controlByName,
    controlRules: controlRules,
    jimiTitleRules: jimiTitleRules
  };
})();
