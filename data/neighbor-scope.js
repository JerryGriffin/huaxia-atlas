/* 周边政权显示范围（人工审定的展示配置，不改动源数据）
 *
 * 页面只绘制「当前朝代交流较多的邻近文明」。分组按地域命名（西域、大漠、
 * 东北、东南亚、青藏、岭南），时期表决定各朝代开放哪些地域；未列入任何
 * 分组的周边政权（南亚的印度诸邦、北亚林中诸部、西亚的大食/波斯、欧洲的
 * 莫斯科大公国、以及流求/夷洲等海岛）不会绘制，也不会出现在标签与点击
 * 命中中。名称与 data/polities/*.js 中的 neighbor 名称完全一致。
 *
 * 修改时保持：
 *   1. 同一个名称只出现在一个分组里；
 *   2. 时期表里的键必须是分组 id 或 'all'；
 *   3. 新加名称必须能在当期 polities 数据里找到，否则只是无效配置。
 */
(function () {
  'use strict';
  var groups = {
    west: [
      '西域诸国', '西域诸国（役属北匈奴）', '龟兹 · 西域诸国', '高昌 · 西域诸国',
      '高昌回鹘', '归义军、甘州回鹘', '乌孙', '悦般', '月氏', '大月氏 · 大夏',
      '大夏（巴克特里亚）', '巴克特里亚（塞琉古）', '塞种诸国', '贵霜帝国', '贵霜诸侯',
      '西突厥', '西突厥故地', '迦毕试', '漕矩吒', '葛逻禄', '喀喇汗王朝', '西辽',
      '察合台汗国', '伊利汗国', '伊利汗国故地（札剌亦儿等）',
      '布哈拉汗国', '希瓦汗国', '哈萨克汗国', '哈萨克、浩罕'
    ],
    steppe: [
      '匈奴', '东胡', '鲜卑', '北匈奴', '柔然', '突厥', '东突厥', '回鹘', '黠戛斯',
      '蒙古诸部', '蒙古属地', '蒙古诸部、东察合台',
      '准噶尔汗国', '喀尔喀蒙古、准噶尔', '青海蒙古'
    ],
    northeast: [
      '夫余、秽貊', '高句丽', '百济', '新罗', '辰国（三韩）', '三韩', '卫氏朝鲜',
      '朝鲜', '高丽', '大韩帝国',
      '大和（日本）', '日本', '日本（奈良）', '日本（平安）', '日本（镰仓幕府）',
      '日本（南北朝）', '日本（室町幕府）', '日本（江户幕府）', '日本帝国', '倭（弥生）',
      '渤海', '震国', '女真诸部', '沙皇俄国', '俄罗斯帝国'
    ],
    southeast: [
      '占城', '扶南', '真腊', '高棉（真腊）', '泰人诸邦', '堕罗钵底', '罗涡', '骠国',
      '孟人国', '孟族诸邦', '缅甸诸邦', '蒲甘', '阿瓦', '缅甸', '阿拉干', '掸邦',
      '马来诸国', '马来诸邦', '马来诸苏丹国', '满剌加', '单马锡', '三佛齐',
      '室利佛逝', '亚齐', '素可泰', '哈利奔猜', '兰纳', '柬埔寨', '暹罗',
      '暹罗（阿瑜陀耶）', '勃固', '老挝（澜沧）', '老挝诸邦', '大越（安南）',
      '大越（后黎朝）', '大瞿越（安南）', '安南', '交趾支那', '越南（阮朝）', '菲律宾'
    ],
    tibet: [
      '吐蕃诸部', '象雄', '青藏诸部', '西羌', '乌思藏', '西藏'
    ],
    south: [
      '南越', '闽越'
    ]
  };
  var regionLabels = {
    west: '西域', steppe: '大漠', northeast: '东北', southeast: '东南亚',
    tibet: '青藏', south: '岭南'
  };
  // 仅保留与该时期有较多官方往来、朝贡、贸易或军事互动的方向。
  // 'all' 仅供尚未启用的民国/当代保留原「全部邻国」显示方式。
  var periods = {
    xizhou: [], chunqiu: [], zhanguo: ['steppe', 'northeast'],
    qin: ['steppe', 'northeast', 'south'],
    chuhan: ['steppe', 'northeast', 'south'],
    xihan: ['steppe', 'west', 'northeast', 'tibet', 'south'],
    xin: ['steppe', 'west', 'northeast', 'tibet'],
    donghan: ['steppe', 'west', 'northeast', 'tibet'],
    sanguo: ['steppe', 'west', 'northeast', 'tibet'],
    xijin: ['steppe', 'west', 'northeast', 'tibet'],
    dongjin: ['steppe', 'west', 'northeast', 'tibet'],
    nanbei: ['steppe', 'west', 'northeast', 'southeast', 'tibet'],
    sui: ['steppe', 'west', 'northeast', 'southeast', 'tibet'],
    tang: ['west', 'steppe', 'northeast'],
    wudai: ['steppe', 'west', 'northeast', 'southeast'],
    beisong: ['west', 'northeast', 'southeast', 'tibet'],
    nansong: ['west', 'northeast', 'southeast', 'tibet'],
    yuan: ['steppe', 'west', 'northeast', 'southeast'],
    ming: ['southeast'],
    qing: ['steppe', 'west', 'northeast', 'southeast'],
    roc: 'all', prc: 'all'
  };
  var regionOf = Object.create(null);
  Object.keys(groups).forEach(function (id) {
    groups[id].forEach(function (name) {
      if (regionOf[name]) {
        throw new Error('AtlasNeighborScope: duplicate name ' + name + ' in ' + id + ' and ' + regionOf[name]);
      }
      regionOf[name] = id;
    });
  });
  window.AtlasNeighborScope = {
    groups: groups,
    regionLabels: regionLabels,
    periods: periods,
    regionOf: regionOf
  };
})();
