# tools / 构建与测试脚本说明

这些脚本是项目开发过程中实际使用的脚本，保留用于复核数据来源、重建 `data/` 下的产物以及回归测试。

> **重要：`.build/` 目录没有随项目分发。** 其中包含 CHGIS 的原始数据、第三方原始数据与 Python 依赖包。CHGIS 原始数据按许可以「不得再分发」处理；同时这些文件体积较大。要运行重建脚本，需要按下表自行准备原始数据。**直接使用网站不需要运行这些脚本。**

## 目录与输入约定

脚本假定原始数据都放在项目根目录下的 `.build/` 中：

```
.build/
├─ raw/
│  ├─ pref_polygons.geojson       CHGIS V6 府州多边形（经 chgis_visualization 整理）
│  ├─ county_points.geojson       CHGIS V6 时间序列县治点（经 chgis_visualization 整理）
│  ├─ pref_points.geojson         CHGIS V6 时间序列府治点（经 chgis_visualization 整理）
│  └─ extracted/
│     ├─ 1911_cnty_pts/           v6_1911_cnty_pts_utf.zip
│     ├─ 1911_pref_pts/           v6_1911_pref_pts_utf.zip
│     ├─ 1911_cnty_pgn/           v6_1911_cnty_pgn_utf.zip（Xian80 GK Zone 19）
│     ├─ 1820_cnty_pts/           v6_1820_cnty_pts_utf.zip
│     └─ 1820_pref_pts/           v6_1820_pref_pts_utf.zip
├─ ref/
│  ├─ 1911_counties_full.geojson       1911 年县级多边形，WGS84，供 mapshaper 清理
│  ├─ 1911_counties_clean_5pct.geojson   mapshaper 清理+简化后的 1,971 个县级地块
│  ├─ 1911_prefs.geojson               1911 年活动府州多边形
│  └─ 1911_prefs_clean.geojson         mapshaper 清理后的 392 个府州地块
├─ chgis/                         （旧版构建脚本使用，当前版本可选）
├─ hbm/                           Historical Basemaps 的 world_bc1000/bc500/2010.geojson
├─ ne/                            Natural Earth 1:50m land / rivers / lakes / admin_0_countries（洲别掩膜）
├─ modern/
│  ├─ County_Level/*.geojson、Provinces/*.geojson   （tsycstang/china_geojson）
│  └─ twCounty2010.geo.json                         （LuLuSaBee/TW-County-GeoJson）
├─ out/                           custom_polities.json（由 build_custom_polities.py 生成）
├─ external/                      Hartwell v5 府级切片：hartwell{741,1080,1200,1391}_p.{shp,shx,dbf,prj}（来源见下）
├─ jsm/                           江山时序构建产物 js__atlas_boot.js、js__atlas_snapshots.js、js__map_data.js
└─ pylib/                         Python 依赖：shapely、pyshp
```

`raw/` 下三个 GeoJSON 来自 [xinpzhan/chgis_visualization](https://github.com/xinpzhan/chgis_visualization) 的 `public/data/`。它们是对 CHGIS V6 时间序列的紧凑导出，仍受 CHGIS 原许可约束。1820/1911 的官方切片和 1911 年县级多边形来自 Harvard Dataverse 的 CHGIS V6 数据集（`v6_1911_cnty_pts`、`v6_1911_pref_pts`、`v6_1911_cnty_pgn`、`v6_1820_cnty_pts`、`v6_1820_pref_pts`）。`1911_cnty_pgn` 原文件是 Xian 1980 Gauss-Kruger Zone 19 投影，需先生成 WGS84 的 `ref/1911_counties_full.geojson`，再用 mapshaper 清理。

本版使用的清理命令为（数据目录按 `.build/ref/` 解析）：

```powershell
npm install --prefix .build/tools mapshaper
node .build/tools/node_modules/mapshaper/bin/mapshaper .build/ref/1911_counties_full.geojson -clean -simplify 5% keep-shapes -o .build/ref/1911_counties_clean_5pct.geojson
node .build/tools/node_modules/mapshaper/bin/mapshaper .build/ref/1911_prefs.geojson -clean -o .build/ref/1911_prefs_clean.geojson
```

mapshaper 的 `clean` 会去除重复几何与碎片、修复重叠。v1.19 起 `build_counties.py` 只用 `1911_counties_clean_5pct.geojson` / `1911_counties_clean_20pct.geojson` 作为 1,971 个县级地块；**1911 府级单元不再直接取 `1911_prefs_clean.geojson`**（该文件把官方 1911 切片与活跃时间序列的别名叫法混在一起清理，导致多个 canonical 府被削成近零碎面），而是从 `.build/raw/pref_polygons.geojson` 的活跃记录和 1911 官方府治点按 `canonical_1911_pref_cells()` 的优先级重建（见 `tools/README.md` 下文 `parcels-1911.js` 说明）。`1911_prefs_clean.geojson` 仅作为旧覆盖包络，用来保留 1.02 平方度的边界细条，union 后再并入最近的 canonical 府级单元。v1.20 还会在输出前把 386 个 `prefCells` 之间由独立简化留下的陆上微缝并入共享边最长的邻接单元（水体主导孔洞保留）；县级地块与府级单元用 Shapely 最大相交面积建立几何父级 `pi`，并由府级余域派生「未分县」`fallbackCells`。四组本地源（1911 官方县多边形、县治点、府治点、活跃府多边形）参与交叉核对，但不改写官方 `p`。`1911_counties_full.geojson` 与 `1911_prefs.geojson` 由 1911 官方 shapefile / 时间序列导出按 `gk19_to_wgs84` 反投影生成；该反投影函数保留在 `build_counties.py` 中。

`.build/jsm/` 里的三个文件来自 [江山时序](https://github.com/DeanChensj/jiangshan-map) 仓库的 `js/atlas_boot.js`、`js/atlas_snapshots.js`、`js/map_data.js`；从该仓库下载后请分别重命名为 `js__atlas_boot.js`、`js__atlas_snapshots.js`、`js__map_data.js` 再放入 `.build/jsm/`，以匹配 `build_polities.js` 的读取路径。

## 推荐重建顺序

1. **安装 Python 依赖**：将 `shapely`、`pyshp` 解压到 `.build/pylib/`，或自行准备等价环境并在运行脚本前设置 `PYTHONPATH`。
2. **准备 CHGIS V6 历史政区素材**：
   - 从 Harvard Dataverse 下载 `v6_1911_cnty_pts_utf.zip`、`v6_1911_pref_pts_utf.zip`、`v6_1911_cnty_pgn_utf.zip`、`v6_1820_cnty_pts_utf.zip`、`v6_1820_pref_pts_utf.zip`，解压到 `.build/raw/extracted/` 下的上述目录；
   - 从 `xinpzhan/chgis_visualization` 下载 `pref_polygons.geojson`、`county_points.geojson`、`pref_points.geojson` 到 `.build/raw/`；
   - 准备 `.build/ref/` 下四个 1911 清理输入/输出（见上文说明与 mapshaper 命令）。
3. **准备江山时序、Historical Basemaps、Natural Earth、DataV/现行区划资料**，放入 `.build/jsm/`、`.build/hbm/`、`.build/ne/`、`.build/modern/`。这几项的原始来源见根目录 `README.md` 和 `THIRD_PARTY_NOTICES.md`。另从 Harvard Dataverse 下载 Hartwell GIS v5（`doi:10.7910/DVN/29302` 的 `v5_Hartwell_2010.zip`，约 81 MB），解压 `v5_Hartwell/v5_{0741,1080,1200,1391}_chin_chn_*_p.{shp,shx,dbf,prj}` 并复制到 `.build/external/`，分别命名为 `hartwell{741,1080,1200,1391}_p.*`；该压缩包与 shapefile 不入库。
4. 按顺序运行：

```powershell
py tools/build_custom_polities.py .
node tools/build_polities.js .
py tools/build_preqin_polities.py .
py tools/build_hartwell_territories.py .
py tools/build_counties.py .
py tools/validate_admin_data.py .
py tools/build_modern.py .
node tools/patch_modern.js .
py tools/build_geo.py .
node tools/export_culture_inputs.js .
py tools/build_region_fills.py . --apply
node tools/export_culture_inputs.js .
py tools/build_gapfix.py .
py tools/build_region_gap_labels.py .
py tools/build_culture.py .
node tools/export_hartwell_inputs.js .
py tools/build_hartwell_fills.py .
py tools/validate_hartwell_fills.py .
py tools/audit_territory_boundaries.py . --md docs/TERRITORY_YEAR_AUDIT.md --baseline .build/territory-audit-before.json
```

`export_hartwell_inputs.js` 与 `build_hartwell_fills.py` 只读取已经生成的 `data/polities/*.js`、`data/counties/annual/` 以及 `.build/external/` 中解压出的 Hartwell v5 府级 shapefile。它们为 5 个有合适切片的阶段生成 `data/hartwell-fills/<bucket>.js`：唐 739—755 与 758—763 用 741 切片，北宋 1073—1104 用 1080 切片，南宋/金 1142—1206 用 1200 切片，明 1389—1407 用 1391 切片。Hartwell 原始文件来自 Harvard Dataverse `doi:10.7910/DVN/29302`（`v5_Hartwell_2010.zip` 中的 `v5_Hartwell/v5_{0741,1080,1200,1391}_chin_chn_*_p.{shp,shx,dbf,prj}`，复制为 `.build/external/hartwell{741,1080,1200,1391}_p.*`）；raw 包不入库。重建后运行 `py tools/validate_hartwell_fills.py .` 与 `node tools/cdp_run.js . tools/hartwell_fill_smoke.js .build/hartwell-fill-smoke.png 9000 1440,900`。

`build_region_fills.py`、`build_gapfix.py`、`build_region_gap_labels.py` 与 `build_culture.py` 依赖 `shapely`（2.x）与标准库；输入是上一步导出的 `.build/culture-input/`。它们只读取已经生成的 `data/polities/*.js`、`data/geo.js`、`data/counties/modern.js`，不需要 CHGIS 或江山时序原始文件。`build_region_fills.py --apply` 必须先运行并回写 `data/polities/*.js`，再重新导出/运行 gapfix、culture 与覆盖校验；顺序是先 `build_gapfix.py` 再 `build_culture.py`：已归属到中国境内政权的空洞补片也要并入文化圈几何。`build_region_gap_labels.py` 只输出剩余缺环的政权名锚点，不修改几何，可在 gapfix 后随时重建；v1.26 补全后输出 0 个锚点。重建后运行 `py tools/validate_region_gaps.py .` 与 `py tools/audit_region_coverage.py . docs/REGION_COVERAGE_AUDIT.md`。

> **v1.30 北宋全期重构说明**：`build_hartwell_territories.py` 读取 `.build/external/hartwell1080_p.*` 与 `tools/beisong_hartwell_mapping.json`，重建 `data/polities/beisong.js` 全部 12 个阶段（960—1126）的政权面、路/道界与锚点。必须按上面顺序：`export_culture_inputs.js` → `build_region_fills.py --apply` → **再次** `export_culture_inputs.js`（`validate_region_gaps.py` 与 `build_region_gap_labels.py` 读 `.build/culture-input/phases.json`，不重新导出会校验旧几何）→ `build_gapfix.py` → `build_region_gap_labels.py` → `build_culture.py` → `export_hartwell_inputs.js` → `build_hartwell_fills.py`；否则 `data/hartwell-fills/` 仍按旧路界裁剪，会与新路界错位。归属表 `beisong_hartwell_mapping.json` 记录 301 个宋府州在各阶段的归属与宋路段归属，修改归属需编辑并校验此表。`build_region_fills.py --apply` 会按规范重写所有分期的政区环起点（几何等价）；如需最小化提交差异，可只保留 `data/polities/beisong.js` 的变化（其他时期逐字节恢复），并重新导出后再校验。审计 `audit_territory_boundaries.py` 默认读取 `.build/external/hartwell1080_wgs84.geojson` 作 1080 对照；该文件缺失时跳过 Hartwell 对照，其余指标仍可运行。

> **不要用泰森多边形补县界、府州界或政权面。** 旧版 `build_counties.py` 的 Voronoi 逻辑已删除，`patch_pref_rings.py`（按县级泰森多边形并集重算府州界）已废弃；v1.24 曾尝试的府治点 Voronoi 示意补全也已整批撤回。府州缺环只在 `build_hartwell_fills.py` 中使用 Hartwell GIS v5 已发布的真实府级多边形补齐并明确标注来源；不得以任何形式用算法生成替代边界。`build_counties.py` 输出逐年 CHGIS 县治点、CHGIS 府州真实多边形，以及经 mapshaper 拓扑清理的 1911 年县级/府州地块。

## 各脚本说明

| 脚本 | 输入 | 输出 |
|---|---|---|
| `build_custom_polities.py` | `.build/hbm/` 中的 world_bc1000、world_bc500、world_2010 | `.build/out/custom_polities.json`（周代旧版单块轮廓与当代周边政权；周代部分随后被逐国数据覆盖） |
| `build_preqin_polities.py` | 已生成的 `data/polities/zhanguo.js` 前 403 年诸国轮廓、`data/geo.js` 陆地 | 重写 `data/polities/xizhou.js`（2 期）、`chunqiu.js`（3 期）并替换 `zhanguo.js` 的前 475—前 404 阶段为逐国疆域与分期都邑 |
| `validate_preqin.py` | `data/polities/xizhou.js`、`chunqiu.js`、`zhanguo.js` | 离线复核 23 个先秦阶段、都邑与所属政权的位置关系（容差 0.05°）及关键年份都城年代断言；失败非零退出 |
| `build_polities.js` | `custom_polities.json`、`.build/jsm/*` | `data/polities/*.js`（22 个时期的分阶段政权、并立政权、周边、道/路/省轮廓） |
| `build_hartwell_territories.py` | `.build/external/hartwell1080_p.*`、`data/polities/beisong.js`、`tools/beisong_hartwell_mapping.json` | v1.30：重构 `data/polities/beisong.js` 全部 12 个阶段（960—1126）的宋/辽/金/西夏/大理/党项/十国政权面与宋路、辽/金道界；按 `H_SUP_PROV`/`H_CHINPROV` 并合 Hartwell 1080 真实府级面，按归属表组合各年政权与路段，写回锚点与 `rg`；不新增名称、不用 Voronoi |
| `audit_territory_boundaries.py` | `data/polities/beisong.js`、`data/counties/annual/b*.js`、可选 `.build/external/hartwell1080_wgs84.geojson` 与基线 JSON | 北宋逐年版图审计：对 960—1126 逐年统计政权边界直段/最长边、CHGIS 活动府州面落在中国政权外的面积、1073—1104 的 Hartwell 1080 缺口/外溢，输出 `docs/TERRITORY_YEAR_AUDIT.md` 与可选 JSON；只读 |
| `export_culture_inputs.js` | `data/polities/*.js`、`data/geo.js`、`data/counties/modern.js` | `.build/culture-input/`（分期政权/区域几何、陆地、台港澳现行轮廓） |
| `export_hartwell_inputs.js` | `data/config.js`、`data/polities/*.js`、`data/counties/annual-index.js`、`data/counties/annual/*.js` | `.build/hartwell-input/input.json`（5 个目标阶段的高级政区面及对应年桶的府治点/CHGIS 府州面） |
| `build_hartwell_fills.py` | `.build/hartwell-input/input.json`、`.build/external/hartwell{741,1080,1200,1391}_p.{shp,shx,dbf,prj}`（Hartwell v5，Big5 属性，Xian80 GK Zone 19） | `data/hartwell-fills/<bucket>.js`：只在当年 CHGIS 府治点无 CHGIS 面时，把包含它且距其最近的 Hartwell 真实府级面裁到高级政区余域后补出；要素带 `hartwell:1`、`hy`、`hsrc`；不改写 CHGIS 源几何，不用 Voronoi，不推断县治父级 |
| `validate_hartwell_fills.py` | `.build/hartwell-input/input.json`、`data/hartwell-fills/*.js` | 校验来源字段、几何/环闭合、锚点落在对应高级政区内，以及 742/760/1080/1200/1391 年同一高级政区裁剪后补全面与 CHGIS 真实面、彼此之间的重叠面积 |
| `build_gapfix.py` | `.build/culture-input/`（分期政权几何、陆地） | `data/gapfix/<period>.js`：修补全部源数据空洞（仅限盛清上限内）；按相邻关系择优归属中国境内成员（份额≥50%）或邻国；220 年川西、230 年北疆、1420 年哈密等空洞均补为连续领土 |
| `build_region_fills.py` | `.build/culture-input/`（分期政权几何、高级政区几何、陆地） | v1.26 覆盖补全：按锚点归属、裁到父政权、消解兄弟重叠、把剩余陆上缺口并入共享边界最长（离岛取最近）的相邻源政区，回写 `data/polities/*.js` 的 `rg[].g`；不新增政区名称或独立建制 |
| `audit_region_coverage.py` | `.build/culture-input/`、`data/polities/*.js` | 生成 `docs/REGION_COVERAGE_AUDIT.md`：逐时期/逐分期/逐政权列出政区名、基线缺口、残留缺口、最大片、重叠与越出父面 |
| `build_region_gap_labels.py` | `.build/culture-input/`（分期政权几何、高级政区几何、陆地） | 兼容脚本：对仍缺失高级政区多边形的政权缺口碎片（≥0.5 平方度）写 `data/regiongaps/<period>.js` 标注锚点；v1.26 补全后为 0 个锚点 |
| `build_culture.py` | `.build/culture-input/` 与 `data/gapfix/<period>.js` | `data/culture/<period>.js`（逐分期并合中国境内政权的完整领土与已补空洞、裁到陆地的文化圈几何与成员） |
| `validate_gapfix.py` | 分期输入、`data/gapfix/<period>.js` | 控制台校验补片索引、几何、残留空洞与回归点；失败非零退出 |
| `validate_region_gaps.py` | 分期输入、`data/polities/*.js`、`data/regiongaps/<period>.js` | v1.26 起校验每个带高级政区的分期：政区归属明确、几何有效、兄弟重叠 <0.01、越出父面 <0.01、陆地缺口单片 <0.001 且每父政权总残留 <0.02 平方度，并断言 `data/regiongaps` 为空（0 个旧缺环标注）；失败非零退出 |
| `build_counties.py` | `.build/raw/` 的 CHGIS 时间序列、1820/1911 官方切片与 `.build/ref/` 清理后的 1911 多边形 | `data/counties/annual-index.js` + `data/counties/annual/b*.js`（100 年一桶的逐年县治/府州，含预计算父级候选）、`annual/slices.js`（1820/1911 切片）与 `data/counties/parcels-1911.js`（县级地块、canonical 府级单元、`pi` 几何父级与「未分县」余域） |
| `validate_admin_data.py` | 已生成的 `annual-index.js`、`annual/*.js` 与 `parcels-1911.js` | 控制台校验报告；失败时非零退出 |
| `build_modern.py` | DataV `County_Level`、`Provinces`，台湾 2010 县市 | `data/counties/modern.js` |
| `patch_modern.js` | `data/counties/modern.js` | 清除直辖市内部的「北京城区」等中间层，重新写出现代文件 |
| `build_geo.py` | Natural Earth 1:50m `land`、`rivers_lake_centerlines`、`lakes`、`admin_0_countries` | `data/geo.js`：只含欧洲与亚洲的陆地/湖泊/河流（按洲别裁剪，苏伊士补入亚洲西奈，楚科奇经度展开至 180°—191°E），并带欧亚分界折线 `divide` |
| `geo_smoke.js` | 浏览器中的 `data/geo.js`、`window.__atlas` | 校验底图仅含欧亚、无矩形切边、无跨洲线段、图例与「欧亚全图」按钮可用；失败抛出错误 |
| `neighbor_smoke.js` | 浏览器中的 `data/neighbor-scope.js`、`window.__atlas` | 校验周边政权按时期筛选配置、唐/明/清/北宋的显示与隐藏、图层小字与图层开关 |
| `hierarchy_smoke.js` | 浏览器中的 `window.__atlas`、`state.hierarchy`、`state.drillPath` | 校验默认层级：统一王朝（秦/东汉/西晋/元/明/清）首屏为高级政区，并立政权（唐、北宋等）首屏为政权；检查点击展开省→府→县、返回与「天下」、切换年份重算默认层级；v1.22 起另查 742 年唐「道只列州郡、州郡只列县级」，无府州归属的县治不得越级 |
| `interaction_smoke.js` | 浏览器中的 `window.__atlas`、年份/搜索输入、指针与键盘事件 | 校验输入年份提交、Esc/pointercancel/lostpointercapture、换年后的悬浮清理、双击缩放回滚、海面屏蔽命中、Ctrl+F 不被劫持、数据载入失败回滚到上一个成功年份 |
| `label_smoke.js` | 浏览器中的 `window.__atlas`、Canvas 2D `fillText` 记录 | 校验逐层同层级：742 年关内道只列府级、博陵郡只列县级；可见府/县点全部获得标签、标签框不越界不重叠；校验 742 年渤海视图下突厥与渤海标签位于各自可见可点区域 |
| `algorithm_smoke.js` | 浏览器中的 `window.__atlas`、Canvas 2D 像素读数 | 校验 v1.27 渲染分层缓存（`state._renderStats`）：同状态重绘命中缓存且不重跑标注布局、合成结果与完整重绘逐像素一致、悬浮高亮不失效缓存，换年/缩放/图层开关/逐层展开正确失效；包围盒加速后的 `hitTest` 仍命中 742 年唐并排除太平洋水域 |
| `validate_map_quality.py` | 已生成的先秦政权/补片与 `parcels-1911.js`（Shapely 离线） | 校验先秦补片后政权间无 >0.02 平方度重叠、小封国折点数、1911 双级地块有效性/无重叠、386 个 canonical 府级单元无重叠且陆上微缝闭合、1,971 个县级地块的 `pi` 最大相交性、385 个「未分县」余域有效/不越界/不与本府县块重叠、县块+余域组合空洞 |
| `quality_smoke.js` | 浏览器中的 `window.__atlas`、`window.AtlasGapfix`、`window.AtlasRegionGaps`、Canvas 2D `fillText` | 校验先秦开缝补片已并入绘制政权、小封国至少 22 个折点、1911 的 386 个 canonical 府级单元及定海厅/南澳厅回退、385 个余域子节点、县级 `pi` 父级、展开后的描边顺序、5%/20% LOD 切换、济南府高倍下同一县只标一次、察哈尔「未分县」子节点与标注，以及 742 道面裁剪、洞修补片接缝遮罩、v1.26 覆盖补全后唐 13 道均有几何、原边地缺口命中真实河北道且无旧缺环标注 |
| `all_years_smoke.js` | 浏览器中的 `window.__atlas`、`state.hierarchy`、`state.countyData` | 遍历 -1046..1911 的 2,957 个可选年，校验全部可加载、层级/前沿不空、所有政权/高级政区/活跃中国府州多边形/1911 县级与府级地块都在层级树内、1820/1911 官方县治全在树内 |
| `blocks_smoke.js` | 浏览器中的 `window.__atlas`、`state.hierarchy`（全量 2,957 年） | 按菜单实际的可见子级规则遍历全部年份：核对每个非邻国区块可达（当前 3,240,394 个、0 不可达）、多边形有非空且可填充的几何（407,849 个）、点有有效锚点（2,832,545 个）、每个可见子级集合只属同一层；核对「省道未详/府州未详」分组有子节点且几何严格继承父级，统计被兄弟重叠完全遮住的优先命中标记（当前 57 个年×块） |
| `block_clicks_smoke.js` | 浏览器中的 `window.__atlas`、`state.hierarchy`、Canvas 命中接口 | 对 11 个代表年（含 -221、398、400、742、980、1200、1300、1420、1755、1820、1911）做真实像素点击：2,250 个有下级菜单的区块全部展开到其可见子级，2,872 个叶多边形全部打开资料卡；显式回归 1911 定海厅/南澳厅、398 后燕被遮住的未详分组、1820 吉林厅嵌套重叠、317 秦州真实府治点不被兜底锚点遮住（当前 19 项） |
| `all_block_clicks_smoke.js` | 浏览器中的 `window.__atlas`、`state.hierarchy`（全部 2,957 年） | 逐一点击 335,677 个有下级菜单的非邻国区块：点击必须展开该节点并让其可见子级全部进入前沿；耗时数分钟，用于发布前全量验收 |
| `hartwell_fill_smoke.js` | 浏览器中的 `window.__atlas`、`state.hierarchy`、`state.countyData`、`.place-card` | 校验 Hartwell v5 补全：742 年河南道 33 个府州面（28 个 Hartwell 补全）、760 年山南西道 14 个 Hartwell 补全面、来源字段/卡片标明 Hartwell 切片、CHGIS `prefBounds` 不变、补全面不认领无父县治、1080/1200/1391 使用对应切片（24 项） |
| `audit_chgis_years.js` | `.build/raw/` CHGIS 原始 GeoJSON、`data/counties/annual/`（Node 离线） | 对 -221—1911 共 2,132 个历年做计数与记录级对照，统计县治/府州/府治点的缺失、源内重复与展示层去重结果；写入 `docs/CHGIS_YEAR_AUDIT.md` |
| `validate_neighbor_scope.js` | `data/polities/*.js`、`data/neighbor-scope.js`（Node 离线） | 校验分组无重名、117 个配置名称均在源数据中、时期表仅引用已定义分组、指定无关名称均未归组 |
| `sync_github.py` | 本地工作树 + `gh auth` 登录态 | 通过 GitHub Git Data API 把新增/修改提交到 `main`；`--dry-run` 预览，`--delete PATH` 显式删除；不依赖本机 git |

每次改动验证通过后，用 `py tools/sync_github.py -m "说明"` 同步到 GitHub `JerryGriffin/huaxia-atlas` 的 `main` 分支；它比较 Git blob SHA，只上传变化文件，不需要本机安装 git。删除远程文件必须显式传 `--delete PATH`（例如 `docs/preview-modern.png`），避免误删本地副本中没有的远程文件。详见项目根目录 `AGENTS.md`。

`data/config.js`、`data/colors.js`、`data/neighbor-scope.js`、`data/rulers-*.js`、`assets/js/app.js` 与 `index.html` 为手工维护文件，不由上述脚本生成。`data/config.js` 的 `year.max` 当前暂设为 `1911`：`export_culture_inputs.js` / `build_culture.py` 仍为全部 22 个时期生成数据，`app.js` 在启动时按 `year.max` 过滤活动时期；把 `year.max` 改回 `2026` 即可恢复民国、当代的界面、搜索与时间轴（数据无需重建）。

## 数据契约（逐年历史县治与地块层）

`data/counties/annual-index.js` 的 `window.AtlasData.annualIndex` 记录桶表（`bucket=100`、`start=-221`、22 个 `b0`–`b21` 桶的年份范围与要素数）。每个 `data/counties/annual/b*.js` 把 `window.AtlasData.annualChunks[bucketId]` 设为：

- `seats`：该百年内有效的 CHGIS V6 时间序列县治点，字段 `n`（县名）、`k`（类型）、`b`/`e`（起讫年）、`xy`（治所经纬度）、`loc`（治所今地）。**不含 `g`**；另含 `pp`：构建期预计算的父级候选索引列表（指向本桶 `prefPolys`，按面积从小到大）。同县同名同坐标的重复记录由浏览器按年去重。
- `prefPolys`：该百年内有效的 CHGIS V6 时间序列府州多边形，字段 `n`、`k`、`b`/`e`、`xy`、`g`（真实 `Polygon/MultiPolygon`）、`src`。
- `prefSeats`：府州治所标签记录，字段同 `seats`；浏览器会跳过被同名府州多边形覆盖的标签点。

`data/counties/annual/slices.js` 的 `window.AtlasData.annualSlices['1820']` / `['1911']` 保存 CHGIS 官方 1820/1911 县治点切片，含官方上级字段 `p`。1911 年县级/府州地块不在这个文件中，单独存于 `parcels-1911.js`。跨桶存续的要素会复制进每个覆盖它的桶，浏览器只需加载当前年份所在的一个桶。

- 浏览器在 `app.js` 中按当前年份取对应桶并过滤 `b <= y <= e`；父级取 `pp` 中第一个当年有效的府州（旧数据无 `pp` 时回退到逐点点面判断）。前 221—1911 使用逐年时间序列；1820/1911 用官方切片；1912—1948 暂用 1911 切片并标注基准；1949 年后改用 `modern.js`。当前 `year.max=1911`，因此 1912 年后的分支和数据文件虽保留但不会在页面加载；年份输入框与搜索框对超出范围的年份会提示范围错误，程序接口 `setYear` 与测试则将超界值夹到 1911。
- **展示层重复去重（v1.23）**：`dedupeAnnualSeats()` 只合并同名同型同坐标的精确重复县治点；`dedupePrefSeats()` 对同名、同型、间距 <0.5° 的府治点按“官方 1820/1911 切片点优先”去重；`dedupePrefPolys()` 对同名、近址、年份重叠的府州面按直隶州厅 > 府 > 州厅军路等秩次、较长时段、较晚起始年保留。去重只改变展示，不改写 `seats`/`prefSeats`/`prefPolys` 源数组；`countyMeta.prefBounds` 仍记录当期源府州面数。县治近址但坐标不同的源内冲突不在程序层擅自裁决，保留并在审计报告中逐类列出。
- **CHGIS 逐年审计（v1.23）**：`node tools/audit_chgis_years.js . docs/CHGIS_YEAR_AUDIT.md` 读 `.build/raw/` 原始 GeoJSON 与年度分桶，逐年比较数量与“名称+类型+坐标（容差 0.002°）”，并统计/解释展示层去重。当前结果：非 1820/1911 的 2,130 年县治、府州面、府治点覆盖缺失 0；1820/1911 官方切片 1,859/2,154 条逐条对应官方 shapefile，去重后展示 1,858/2,153；县治近址重复 6,090 个“年×重复对”、涉及 38 个名称，保留待考；府治点、府州面分别去除 6,313、390 个“年×要素”重复实例。审计不证明逐段边界已获史料确证。

`data/counties/parcels-1911.js` 的 `window.AtlasData.parcels1911` 包含：

- `parcels`：1,971 个经拓扑清理的 1911 县级地块，字段 `n`、`k`、`p`、`xy`、`g`、`pi`；`g` 为真实 `Polygon/MultiPolygon`（5% 共享边界简化，概览用）。v1.18 起每项另有 `gd`：同一要素的 20% 共享边界简化副本（高倍用），由 mapshaper 对两版分别做拓扑清理并保持相同要素顺序。v1.20 的 `pi` 是最大相交 `prefCells` 的下标，图面层级按它挂载；`p` 仍是官方 CHGIS 父名，不改写。
- `prefCells`：386 个 canonical 1911 府州底块，字段 `n`、`k`、`xy`、`g`。v1.19 起不再直接使用混合别名清理后的 `1911_prefs_clean.geojson`：`build_counties.py` 对 394 个活跃 1911 府级源多边形按“官方 `pgn_1911_*` 切片（47 个）→官方 1911 府治名称/类型匹配的时间序列→其余活跃补缺”的优先级重建；同组小面优先，后到面被更高优先级覆盖后仅剩 <1.5% 且与已保留面相邻的碎面并入最近 canonical 面（8 个别名/重复面），最后保留旧清理层 1.02 平方度覆盖包络（1462 处细条并入最近单元）。v1.20 再闭合陆上微缝，386 个单元无内部重叠、无坍缩面且府级覆盖不缩小（水体主导孔洞保留）。1911 县级地块并集内仍有 18 处府级空白（察哈尔、哈密厅、松潘厅等只有旗/土司/厅级单位、没有县级多边形），由 `fallbackCells` 显式托底。
- `fallbackCells`（v1.20）：385 个「未分县」余域，字段 `n`、`k:'未分县'`、`p`、`pi`、`xy`、`g`，较大者另有 `gd`。每项几何为同一 `prefCells[pi]` 扣除本府 `pi` 县级地块后的余域（保留最大连通块 ≥0.0005 平方度）；边界继承府/县源边界，不是重造县界。县级地块与余域在父府内分区，浏览器展开时都作为子节点显示。
- 顶层 `lod` 为 `{"overview":"5pct","detail":"20pct"}`。浏览器只在 1911 年及其民国暂用基准年份懒加载此文件；`prepareFeature` 同时准备 `g` 与 `gd` 两套顶点，缩放达到 4.5× 时把地块的显示几何换成 `gd`，缩回时换回 `g`（`applyParcelDetail`）。县级地块没有「由点生成」的几何；它们来自官方多边形并经过 mapshaper 清理。

`data/hartwell-fills/<bucket>.js` 的 `window.AtlasData.hartwellFills[bucketId]` 保存 Hartwell GIS v5 府级补全要素（仅 5 个目标阶段；其余桶为空数组，仍需文件存在）：

- 字段：`n`、`k`（取当年 CHGIS 府治记录）、`b`/`e`（有效年段，含端点）、`xy`（CHGIS 府治点锚）、`g`（WGS84 `Polygon/MultiPolygon`，由 Hartwell v5 府级面裁到 CHGIS 高级政区面、再扣除同区 CHGIS 真实府州面得到）、`hartwell: 1`、`hy`（Hartwell 切片年 741/1080/1200/1391）、`hsrc: 'Hartwell GIS v5'`。跨桶年段复制到每个覆盖桶；构建期按相同几何合并相邻年段，并清除面积 <1e-3 平方度的碎屑部件与针孔（v1.29 重建后：合并前 2,071 → 848 个要素，1,136 条桶副本，约 6.9 MB；v1.25 初版为 2,105 → 854 / 1,142）。
- 目标阶段与切片：`s_tang_a5` 739—755 → 741；`s_tang_b0b` 758—763 → 741（最近的唐切片，卡片明确写 741 年切片）；`s_beisong_b1` 1073—1104 → 1080；`s_nansong_a` 1142—1206 → 1200；`s_ming_a0` 1389—1407 → 1391。没有 1290 年府级切片，元阶段不补。选择规则为：对每个 Hartwell 多边形，取其内部距质心最近的当年有效府治点；仅当该点没有同来源 CHGIS 府州面时，才把该 Hartwell 多边形写入；同一高级政区/年段内后用的 Hartwell 多边形会扣除已用部分（消除 1080 源内约 1.4 平方度的自重叠）。
- 运行期：`ensureYearData` 按桶加载 `data/hartwell-fills/<bucket>.js`；`buildAnnualView` 将其与 CHGIS `prefPolys` 合并、按年段过滤，CHGIS 面在重名时优先；Hartwell 要素不写入 `countyMeta.prefBounds`，另计 `countyMeta.hartwellFills`；卡片/悬停标「Hartwell v5 补全」及 `hy`，资料卡注明来源。`buildHierarchy` 只用非 Hartwell 面做县治父级回退，Hartwell 补全面不认领无父县治。`py tools/validate_hartwell_fills.py .` 校验来源/几何/环/锚点与同区裁剪后重叠。
- **不是逐年精确边界**：Hartwell 是 741/1080/1200/1391 静态学术切片，按现代县界单元近似拼合并简化，且 758—763 用 741 近邻；卡片和文档必须保留切片年份与来源，不把它说成 CHGIS 时间序列。Hartwell 同样没有覆盖或代表点已有 CHGIS 面的区域保持原缺环；道/路/省面缺失与其它阶段不受影响。

`data/culture/<period>.js` 的 `window.AtlasCulture[periodId]` 按 `phase.key + '@' + phase.f` 分期保存：

- `g`：当期文化圈的 `Polygon/MultiPolygon`，已在构建期并合、去碎屑、填微小孔洞、简化、按 0.001° 输出网格做精度归约（`valid_output`），并裁到 Natural Earth 陆地。**不设盛清上限**：王室 / 主王朝、诸侯国、并立政权、都护/羁縻与都司卫所成员按各自完整领土计入（先秦王畿与各封国、唐安西/北庭/黑水、吐蕃、南诏，明交趾布政司等均保留）；日本、朝鲜、越南、印度、波斯等仅以 `neighbor` 角色出现的周边政权不参与求并。源数据中个别仅有朝贡/羁縻名义的域外政权（如唐代“中天竺”）在构建时按名称排除，防止其被误当作领土。
- `m`：提供可见面积的成员名称列表（去重；主王朝总会保留）。完全落在陆地掩膜之外的成员不进入 `g` 也不进入 `m`；明交趾布政司现在正常进入。中华人民共和国另有台湾、香港、澳门现行轮廓参与求并，再统一裁到陆地；台湾地区可保留在 `g` 中，香港、澳门极小、低于 1:50m 陆地掩膜分辨率，最终由现代县级图层呈现。`m` 只保留「中华人民共和国」一个文化单元。
- 浏览器只用这个文件绘制一个合成外缘；各期原始 `rg` 仍留在 `data/polities/*.js` 中供标注与点击，画高级政区线时按陆地与文化圈做裁剪。
- 如需把某个并立政权或名义羁縻也视为域外而排除，把其名称加入 `build_culture.py` 的 `EXCLUDED_MEMBER_NAMES` 后重新运行构建；只改阈值/名单无需改页面代码。
- `build_culture.py` 会读入 `data/gapfix/<period>.js` 中归属 `main/vassal/rival/protectorate` 的补片一并求并；归属 `neighbor` 的补片只用于底图填色，不计入文化圈。

`data/gapfix/<period>.js` 的 `window.AtlasGapfix[periodId]["key@f"]` 保存分期空洞补片：

- 每项含 `i`（目标特征索引）、`n`（目标名称）、`r`（目标角色）与 `g`（`MultiPolygon` 补片）。运行期在 `preparePhase` 之前把补片并入目标政权的原始 `g` 并整体准备，所以填色、点击、悬浮和标注天然连续，不产生第二套地块或重复标签。补片是作为独立部件追加的，并未在运行期做几何并集；v1.21 给目标要素加 `_gapPatched`，描边/高亮时用该要素的完整几何做 evenodd 外侧裁剪并以双线宽绘制，因此原内环和补片外环不会成为政权内部的多余边界线。
- 生成算法先取**所有政权并集在陆地范围内的内环空洞**，但会先减去并集内已有的岛状政权（v1.18 修复：旧版曾把包住鲜虞的 1.30 平方度孔洞整个补进晋，造成重叠）；再把净空洞裁到盛清上限内（域外空洞不动），按补片与周边政权的共享边界长度归属：中国境内角色（`main/vassal/rival/protectorate`）的共享份额达到全体最大值 50% 时优先归它，否则归共享边界最长的邻国。面积低于 0.02 平方度的微碎片忽略；最终几何按 0.0001° 网格做 `valid_output` 精度归约。
- v1.18 起，西周、春秋、战国三个阶段额外做一次“开缝闭合”：对当前政权并集与陆地、盛清上限求交后的结果做半径 0.8° 的形态学闭运算，只把与至少两个政权相邻、面积 ≥0.05 平方度的空白通道记作补片；闭合可能把原本向海敞开的空白围成内环，因此每轮之后再执行一次净空洞补齐并重复，最多四轮。补片带 `c: 1` 时表示开缝闭合来源（供浏览器测试识别），不影响运行期合并。广阔且向域外敞开的未归属地不做填补。
- 重建后运行 `py tools/validate_gapfix.py .` 复查：所有补片索引/名称/角色匹配、几何有效、补片不与任何源政权重叠，盛清上限内面积 ≥0.06 平方度的原空洞应全部消失（当前 2,030 处补片、222 个分期，复查 0 残留；其中先秦开缝闭合 100 处、93.52 平方度），并抽查 220 年川西、230 年北疆与 1420 年哈密回归点。
- 另运行 `py tools/validate_map_quality.py .`：核对先秦补片合并后政权间无 >0.02 平方度重叠、小封国折点数，1911 年双级地块的有效性/无重叠、`prefCells` 无重叠且陆上微缝闭合、县级地块 `pi` 为最大相交父府、`fallbackCells` 不越出父府/不与本府县块重叠，以及县块+余域无 >0.001 平方度组合空洞。

`data/regiongaps/<period>.js` 的 `window.AtlasRegionGaps[periodId]["key@f"]` 保存高级政区缺环的兼容**标注锚点**：

- 每项含 `i`（所属根政权索引，对应分期 `po`）、`n`（政权名）、`r`（角色）、`a`（`[lon, lat]` 代表点）与 `area`（平方度）。它不包含多边形，也没有对应的 `rg` 节点；浏览器只把它当作所属政权缺环的标签输入。
- 计算口径：先按与页面相同的规则把每个高级政区（`rg`）挂到根政权；再对每个根政权计算 `政权面 − 本政权高级政区并集 − 其他根政权并集`，裁到陆地，保留面积 ≥0.5 平方度的碎片。阈值与差集只用于避免把微小缝隙和已被其他根覆盖的地方标成缺环，不会补出任何边界。
- v1.26 起，全部带高级政区的政权已由 `tools/build_region_fills.py` 闭合覆盖（5,257 个政区；残差 0.0158 平方度数值碎片），所以 22 个时期文件的锚点均为空。运行期仍保留惰性加载、缩放 ≥1.6 的名称标注与 `hitTest` 父级 `gap` 回退，作为旧数据/未来改动的兼容兜底；`tools/quality_smoke.js` 以 742 年唐确认不再出现缺环标注且边地命中真实河北道。
- 覆盖闭合是几何补全，不是新史料考订：不新增政区名，也没有把 742 年唐的 13 道扩成带京畿、都畿或都护府道面的 15 道。真正“逐年完全正确”仍需要带起讫年的权威高级政区矢量。

### 先秦逐国疆域（v1.6）

`build_preqin_polities.py` 不依赖 `.build/hbm/`，只需已生成的 `data/polities/zhanguo.js`（其中含前 403 年秦、魏、赵、韩、齐、楚、燕、越、宋、鲁、郑、周、蜀、巴、中山、义渠等轮廓）与 `data/geo.js`。脚本把前 403 年轮廓分合、平滑缩放后得到更早阶段：秦取关中西部与河西、晋由韩赵魏与南阳合并、楚由江汉核心向外扩展、吴越由东南滨海轮廓拆分；再以都邑为中心补出卫、陈、蔡、曹、莒、邾、许、随、申、息、徐等次级封国，并按面积去重叠。结果写入 `xizhou.js`（西周前期 / 晚期）、`chunqiu.js`（春秋初期 / 中期 / 晚期），并以新的“战国初期（前 475—前 404）”阶段替换 `zhanguo.js` 的首段。各阶段自带 `places`（该阶段实际在位政权的都邑），页面优先采用阶段列表；`zhanguo.js` 前 403 年以后的阶段也补了各阶段都城，避免在战国早期标注咸阳、邯郸、大梁等后起都城。

这些轮廓是**示意性复原**：前 403 年以前没有逐国连续边界数据，脚本的裁切、合并与都邑补点只能表达相对方位和大致范围，不等于逐段考订的封疆。页面中的“王畿 / 封国 / 采邑”“诸侯国”“方国”等用于区分统治形态：`main` 为周王畿或战国秦，`vassal` 为诸侯国，`rival` 为方国或并立政权，三类均进入文化圈并合；`neighbor` 仍只作域外参照。重新生成后需运行 `node tools/export_culture_inputs.js .`、`py tools/build_gapfix.py .` 与 `py tools/build_culture.py .` 更新 `data/gapfix/<period>.js` 与 `data/culture/<period>.js`。

`ZG_CAP_BY_ERA` 的年代区间必须与阶段 `f`/`u` 一样使用负数年份。脚本已修正原先“正数 BCE 边界 + 负数阶段年”导致所有战国阶段一直取第一段都城的错误，并为前 225 年后的辽东燕增补襄平；春秋初期秦的轮廓比例与西周晚期一致。重新生成后运行 `py tools/validate_preqin.py .`，核对都邑均落在所属政权内并抽查都城年代切换。

v1.18 起，`blob()` 的起伏改为随角度变化的连续函数并默认采样 48 点，`build_states()` 的中间与最终简化阈值都降到 0.008°，避免小封国在简化后只剩 ~15 个尖折点。西周/春秋的曹、蔡、陈、卫因此分别有 24/31/33/35 个折点；`tools/validate_map_quality.py` 对前两者设有 ≥22 的回归下限。若修改采样或简化阈值，需重新依次运行 `build_preqin_polities.py`、`export_culture_inputs.js`、`build_gapfix.py`、`build_culture.py`，再复查 `validate_preqin.py`、`validate_gapfix.py`、`validate_map_quality.py`。`tools/quality_smoke.js` 在真实 Chrome 中验证开缝补片已并入绘制政权、小封国折点数、1911 年高倍/概览 LOD 切换以及县级标签不再重复。

`validate_admin_data.py` 会检查：

- 任何县治记录（`seats`、切片 `counties`）一律没有 `g`；
- 府州多边形与 1911 地块几何有效、坐标域内、起讫年合法，且带 `src`；
- 1911 切片有 2,154 个县治点；`parcels-1911.js` 有 1,971 个县级地块、386 个 canonical 府州地块与 385 个「未分县」余域（后两者由 `validate_map_quality.py` 进一步复核）；1820 切片有 1,859 个县治点；
- 1911 县级地块覆盖的 Shapely 相交对数为 0（如果环境有 shapely）；
- 精确年视图的县治与府州多边形数量（如 742 年 1,493 个县治，743 年 1,491 个）与参考约束一致；
- 742 与 743 的县治数不能相同，用于防止“最近基准年”取整回归。

> 注：`prefPolys` 是府州真实多边形，渲染时为填色地块；县治点始终是无面的点。

## 浏览器回归测试（可选）

`cdp_run.js` 是一个不依赖第三方包的 Chrome DevTools Protocol 小工具：它会以无头模式启动本机 Chrome、打开 `index.html`、执行一个 JS 表达式、可选截图，然后退出。

```powershell
node tools/cdp_run.js . .build/your_probe.js .build/out.png 6000 1440,900
```

- 参数依次为：项目根目录、要执行的表达式文件、截图路径（可留空字符串）、等待毫秒数、视口尺寸。
- 需要本机安装 Chrome（默认路径 `C:/Program Files/Google/Chrome/Application/chrome.exe`，可自行修改脚本第一处路径）。
- 页面暴露了只读调试入口 `window.__atlas`（`state`、`setYear`、`hitTest`、`zoomAt` 等），仅用于自动化测试，不影响正常交互。`__atlas.draw()` 强制完整重绘（便于 Canvas 探针抓取底图/标注绘制顺序），`__atlas.drawCached()` 走正常的分层缓存路径；最近一次渲染是否命中缓存与耗时见 `state._renderStats`。
- 在某些 Windows 沙箱环境中 Chrome 会因命名管道/进程启动限制而无法启动；这种情况下需要在允许启动浏览器的桌面会话中验收。数据校验脚本和 `node --check` 可以与浏览器测试分开执行。

项目自带一个逐年数据烟雾测试，可在真实 Chrome 中复核点层/线层、关键年份与现状图层：

```powershell
node tools/cdp_run.js . tools/annual_smoke.js .build/smoke.png 8000 1440,900
node tools/cdp_run.js . tools/culture_smoke.js .build/culture-smoke.png 8000 1440,900
node tools/cdp_run.js . tools/style_smoke.js .build/style-smoke.png 8000 1440,900
node tools/cdp_run.js . tools/geo_smoke.js .build/geo-smoke.png 8000 1440,900
node tools/cdp_run.js . tools/neighbor_smoke.js .build/neighbor-smoke.png 8000 1440,900
node tools/cdp_run.js . tools/hierarchy_smoke.js .build/hierarchy-smoke.png 9000 1440,900
node tools/cdp_run.js . tools/interaction_smoke.js .build/interaction-smoke.png 8000 1440,900
node tools/cdp_run.js . tools/quality_smoke.js .build/quality-smoke.png 9000 1440,900
node tools/cdp_run.js . tools/algorithm_smoke.js .build/algorithm-smoke.png 9000 1440,900
node tools/cdp_run.js . tools/all_years_smoke.js .build/all-years-smoke.png 9000 1440,900
node tools/cdp_run.js . tools/hartwell_fill_smoke.js .build/hartwell-fill-smoke.png 9000 1440,900
node tools/cdp_run.js . tools/blocks_smoke.js .build/blocks-smoke.png 9000 1440,900
node tools/cdp_run.js . tools/block_clicks_smoke.js .build/block-clicks-smoke.png 9000 1440,900
node tools/cdp_run.js . tools/all_block_clicks_smoke.js .build/all-block-clicks-smoke.png 9000 1440,900
node tools/validate_neighbor_scope.js .
py tools/validate_map_quality.py .
py tools/validate_hartwell_fills.py .
```

`docs/` 下的截图即用此工具从实际页面生成。任何构建工具都无法替代浏览器人工验收；发布前请用真实鼠标与触摸设备完整走一遍交互。

## 许可提醒

CHGIS 衍生素材（历史 `data/counties/annual/`、`parcels-1911.js` 中的治点、府州多边形与 1911 年县级地块）及其 Hartwell GIS v5 衍生补全（`data/hartwell-fills/`）均受各自学术/非商业条款约束，不得商用或超出许可再分发。`tools/` 的存在不构成对 CHGIS 或 Hartwell 原始数据的再授权；重建时请自行从 Harvard Dataverse 获取原始数据并遵守其条款。详见项目根目录 `THIRD_PARTY_NOTICES.md`。
