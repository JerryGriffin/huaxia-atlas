# 第三方数据、代码与授权说明

本项目（「禹迹 · 华夏历代舆图」，下称「本项目」）的原创代码与自行整理的数据采用 **GPL-3.0**（见 `LICENSE`）。但本项目包含若干第三方数据及由其派生的内容，其授权条件各不相同；其中 **CHGIS V6 衍生素材不得再分发**，**Hartwell GIS v5 衍生的府州补全与 v1.29 北宋 1080 政权/路界几何按 CC BY-NC-SA 署名—非商业—相同方式共享保留**。使用、复制、修改或公开本项目前，请仔细阅读以下说明。

---

## 1. CHGIS V6（中国历史地理信息系统）

- **来源**：CHGIS, Version 6. (c) 2016, Fairbank Center for Chinese Studies of Harvard University and the Center for Historical Geographical Studies at Fudan University.
- **发布**：Harvard Dataverse，<https://dataverse.harvard.edu/dataverse/chgis_v6>
- **本项目使用的文件**（在构建阶段下载，**原始 shapefile 与下载压缩包未随本项目分发**）：
  - Time Series County/Prefecture Points 与 Time Series Prefecture Polygons（经下述 `chgis_visualization` 紧凑导出取得）
  - `v6_1820_cnty_pts`、`v6_1820_pref_pts`、`v6_1911_cnty_pts`、`v6_1911_pref_pts`（官方 1820/1911 切片）
  - `v6_1911_cnty_pgn`（官方 1911 年县级多边形）
- **本项目生成的衍生内容**（位于 `data/counties/annual/` 与 `data/counties/parcels-1911.js`，`modern.js` 和 `early.js` 除外）：
  - 历史县治点、府治点的名称、今地、经纬度与起讫年；
  - CHGIS 时间序列与 1820/1911 官方切片的府州多边形；
  - CHGIS 1911 年县级多边形经反投影、mapshaper 拓扑清理与简化后的填色县级地块（1,971 个）及 1911 年府州底块（392 个）；
  - 根据官方切片上级字段或县治点落入同期府州多边形所得到的上级标注。
  - **不再包含**泰森多边形（Voronoi）或任何由治点算法生成的县界、府州界。
- **整理格式来源**：`xinpzhan/chgis_visualization`，<https://github.com/xinpzhan/chgis_visualization>。本项目使用其对 CHGIS V6 时间序列的 `pref_polygons.geojson`、`county_points.geojson`、`pref_points.geojson` 紧凑导出；该仓库未附独立许可证，上游权利仍属 CHGIS V6。本项目对其 1820/1911 字段以官方切片复核后重做关联。
- **授权条件**：CHGIS V6 的许可为「供学术研究免费使用，不得商业使用、转售或再分发」（*free for academic research, no commercial use, resale, or redistribution permitted*）。官方页面及数据包中的说明还要求引用：
  > CHGIS, Version: 6. (c) Fairbank Center for Chinese Studies of Harvard University and the Center for Historical Geographical Studies at Fudan University, 2016.
- **对本项目的约束**：
  - 本项目（尤其 `data/counties/annual/`、`data/counties/parcels-1911.js`）只能在**个人学习、学术研究、非商业展示**范围内使用；
  - **不得公开再分发**本项目整体或其中 CHGIS 衍生素材（包括上传至公开仓库、网盘、网站、应用商店、数据集、论文附件等）；
  - 如需公开部署、商业使用或再分发，请先删除全部 CHGIS 衍生素材（`data/counties/annual/`、`data/counties/parcels-1911.js` 及其任何再加工版本），并自行向 CHGIS / Harvard Dataverse 取得授权或替换为其他合法数据；
  - CHGIS 不保证数据在所有时期和地区的完整性与准确性；本项目对派生字段、边界简化、投影换算与任何错误负责，不代表 CHGIS。CHGIS 也明确提示，其早期府州多边形存在大量缺环；v1.24 曾用府治点作 Voronoi 示意补全，因不是真实来源已整批撤回；v1.25 仅在部分有切片的阶段用下述 Hartwell GIS v5 已发布的府级真实多边形补缺，不对 CHGIS 缺环作任何算法填补或改写。
- **引用建议**：
  > CHGIS, Version: 6. (c) Fairbank Center for Chinese Studies of Harvard University and the Center for Historical Geographical Studies at Fudan University, 2016.

## 2. 江山时序 Jiangshan Atlas

- **来源**：DeanChensj / jiangshan-map，<https://github.com/DeanChensj/jiangshan-map>
- **授权**：GPL-3.0（其 `data/atlas/README.md` 对来自 CHGIS 与 Hartwell 的府级多边形另有限制；本项目**不使用**其 `prefectures` 府级多边形图层）。
- **本项目使用的内容**：编译后的各时期政权（polities）、并立政权、羁縻/都护、周边政权，以及其自行绘制的第一级政区（regions：道 / 路 / 省等）矢量与阶段说明文字（通过其构建产物 `atlas_snapshots.js` 等整理为 `data/polities/*.js`）。
- **说明**：其政权轮廓的一部分源自 Historical Basemaps（见下条），另一部分由该项目自行绘制、修订。本项目对其数据进行了字段裁剪、分段封装与部分多边形重建，未使用其页面代码。
- **引用**：江山时序 Jiangshan Atlas，<https://github.com/DeanChensj/jiangshan-map>。

## 3. Historical Basemaps

- **来源**：aourednik / historical-basemaps，<https://github.com/aourednik/historical-basemaps>
- **授权**：GPL-3.0。
- **本项目使用的内容**：
  - 先秦（西周、春秋、战国初期）的逐国示意轮廓由本项目以前 403 年诸国轮廓为底本重构，前 403 年轮廓取自江山时序 / Historical Basemaps；前 403—前 206 年的政权与周边轮廓经本项目选取、合并、重命名与简体中文化（如 `Sinic`、`Zhou states` 等）；
  - 2026 年（world_2010）用于当代周边国家背景轮廓的选取与中文命名；
  - 其余历史时期政权轮廓的一部分作为江山时序数据的上游来源间接进入本项目；**v1.29 起北宋 1073—1104、v1.30 起北宋 960—1126 全部 12 个阶段的宋/辽/金/西夏/大理/党项/十国政权面与宋路、辽/金道界不再取自该来源**，改由下述 Hartwell GIS v5 1080 切片并合。
- **说明**：其原始数据为示意性世界历史疆域，本项目同样按示意性史料使用。

## 4. DataV.GeoAtlas（经 tsycstang/china_geojson）

- **来源**：DataV.GeoAtlas 全国省市区县地图数据，经 `tsycstang/china_geojson` 仓库整理，<https://github.com/tsycstang/china_geojson>
- **本项目使用的内容**：`County_Level/*.geojson`、`Provinces/*.geojson`，合并为现行县级政区 `data/counties/modern.js`。
- **处理**：对原始多边形进行了有效性修复（对数据中部分「洞在外」的多边形按环展开）、合并、简化和坐标取整；1980 年代—2020 年代间的区划变动不在本数据中。
- **授权**：遵循 DataV.GeoAtlas 的原始使用条款；本仓库仅为其整理版本，未声明额外许可。如用于公开或商业项目，请自行确认数据来源条款。

## 5. 台湾地区县市边界

- **来源**：LuLuSaBee / TW-County-GeoJson，<https://github.com/LuLuSaBee/TW-County-GeoJson>（`twCounty2010.geo.json`）
- **授权**：原仓库未附明确开源许可证。
- **本项目使用的内容**：以 2010 年县市边界（25 个旧县市）为基础，项目内合并为现行 22 个县市（台北市、新北市、桃园市、台中市、台南市、高雄市、基隆市、新竹市、嘉义市、新竹县、苗栗县、彰化县、南投县、云林县、嘉义县、屏东县、宜兰县、花莲县、台东县、澎湖县、金门县、连江县），并使用简体名称。该数据仅用于本项目中的历史地理对照底图展示；如需公开或商业使用，请自行核实其条款或替换为有明确授权的数据。

## 6. Natural Earth

- **来源**：Natural Earth，<https://www.naturalearthdata.com/>，1:50m `land`、`rivers_lake_centerlines`、`lakes`、`admin_0_countries`。
- **授权**：Public Domain（公有领域）。
- **处理**：按 `admin_0_countries` 的洲别字段只保留欧洲与亚洲陆地（补入亚洲的西奈半岛），经简化后生成 `data/geo.js`；不再按经纬度矩形裁剪。楚科奇一带经度展开至 180°—191°E。河流、湖泊为现代水系，仅作方位参照。

## 7. 年表与文字资料

- 帝王、年号与在位年数据由本项目依据正史本纪（《史记》《汉书》《后汉书》《三国志》《晋书》《宋书》《南齐书》《梁书》《陈书》《魏书》《北齐书》《周书》《隋书》《旧唐书》《新唐书》《旧五代史》《新五代史》《宋史》《辽史》《金史》《元史》《明史》《清史稿》等）及通行年表（如《中国历史纪年表》、方诗铭《中国历史纪年表》等）手工整理。如遇异说，以通行纪年表为准并作简化。
- 历史地理校核参考谭其骧主编《中国历史地图集》，但**未使用、复制或分发其任何图像、扫描件或矢量化数据**。
- 各时期概述、文化圈说明与界面文字由本项目撰写。

## 8. 本项目原创部分

- `index.html`、`assets/css/app.css`、`assets/js/app.js`、`data/config.js`、`data/rulers-*.js`、`tools/*`（除引用的第三方数据）及文档，由本项目原创，采用 **GPL-3.0** 发布。
- 构建期使用 **mapshaper**（MPL-2.0）清理 1911 年多边形；mapshaper 本身不随站点分发，运行时不包含其代码。经其处理输出的 CHGIS 衍生数据仍受 CHGIS V6 条款约束。
- 由于项目整体包含 CHGIS 衍生素材，**「整体项目」的再分发仍受 CHGIS 非再分发条款限制**；GPL-3.0 仅适用于原创代码与可分离的原创数据部分。

## 9. Hartwell China Historical GIS v5

- **来源与引用**：Hartwell China Historical GIS, CHGIS Version 5 (2010), (c) Harvard Fairbank Center for Chinese Studies and Fudan University Center for Historical Geography. Harvard Dataverse, doi: [10.7910/DVN/29302](https://doi.org/10.7910/DVN/29302)。数据包内 `README_V5_HARTWELL_DATA.txt` 标注授权为 CC3 Attribution – NonCommercial – ShareAlike（署名—非商业—相同方式共享）。
- **本项目使用的文件**：`v5_Hartwell_2010.zip` 中 `v5_Hartwell/v5_{0741,1080,1200,1391}_chin_chn_*_p` 府级 shapefile（Xian 1980 GK Zone 19，Big5 属性）。原始压缩包与 shapefile 位于 `.build/external/`，**未随项目分发**。
- **本项目生成的衍生内容**：`data/hartwell-fills/<bucket>.js`（v1.29 重建后 848 个去重补全要素、1,136 条年度桶副本，约 6.9 MB）及其页面显示/标签/悬停卡片；以及 v1.30 起 `data/polities/beisong.js` 全部 12 个阶段（960—1126）的宋、辽/金、西夏、大理、党项与十国政权面及宋路、辽/金道界几何（由 Hartwell 1080 府级面按 `tools/beisong_hartwell_mapping.json` 归属表并合；该映射表本身是对归属的整理记录，几何仍来自 Hartwell）。前者由 Hartwell 府级多边形反投影到 WGS84、裁到同年 CHGIS 高级政区面并扣除已有 CHGIS 府州面后得到，仅用于唐 739—763、北宋 1073—1104、南宋/金 1142—1206、明 1389—1407 五个阶段；唐 758—763 使用最近的 741 切片。后者的政权与路界由 Hartwell 1080 府级多边形按 `H_SUP_PROV`/`H_CHINPROV` 并合、闭合内部空洞后得到；其路界空洞随后按开源 `build_region_fills.py` 的相邻共享边界规则闭合。要素名称、类型与层级取当年 CHGIS 府治记录，边界来源及切片年份在页面标明。
- **条款**：Hartwell 衍生部分仅限学术研究、非商业展示，并按 CC BY-NC-SA 署名—非商业—相同方式共享保留；不得商用或超范围再分发。本项目不因打包而对该数据授予 GPL-3.0 许可。重建时请自行从 Harvard Dataverse 获取原始数据并遵守其条款。
- **说明**：Hartwell GIS 由现代县级行政单元拼接近似历史区域，几何经过简化，不能视为逐年精确或经考古/史料逐段证实的边界；部分 Hartwell 多边形存在重叠，本项目在实现补全时按同一高级政区/年段顺序裁剪。Hartwell 数据与 CHGIS 时间序列来源、方法不同，不能用来宣称 CHGIS 已被修正。

## 10. 免责声明

- 本项目的历史政权边界、高层区域轮廓、都邑位置与文化圈范围仍为概略性复原；府州多边形与 1911 年县级/府州地块有 CHGIS 来源，部分阶段另有 Hartwell GIS v5 来源，均经过简化与拓扑处理且存在缺环。全部内容均存在误差与争议处理，**不得作为学术论文、教科书、法律文件、现实边界主张或官方立场的依据**。
- 本项目不代表 CHGIS、Harvard University、Fudan University、江山时序、Historical Basemaps、DataV 或其关联机构的观点或认可。
- 使用者应自行遵守所在地法律、数据来源条款与学术规范；因使用或再分发本项目产生的任何责任由使用者承担。

---

最后更新：2026-12-19（v1.30：Hartwell GIS v5 1080 切片用于北宋全期 960—1126 政权/路界重构；补全数据 848 个去重要素）
