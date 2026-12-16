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
├─ ne/                            Natural Earth 1:50m land / rivers / lakes
├─ modern/
│  ├─ County_Level/*.geojson、Provinces/*.geojson   （tsycstang/china_geojson）
│  └─ twCounty2010.geo.json                         （LuLuSaBee/TW-County-GeoJson）
├─ out/                           custom_polities.json（由 build_custom_polities.py 生成）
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

mapshaper 的 `clean` 会去除重复几何与碎片、修复重叠；`build_counties.py` 会读取其输出。`1911_counties_full.geojson` 与 `1911_prefs.geojson` 由 1911 官方 shapefile / 时间序列导出按 `gk19_to_wgs84` 反投影生成；该反投影函数保留在 `build_counties.py` 中。

`.build/jsm/` 里的三个文件来自 [江山时序](https://github.com/DeanChensj/jiangshan-map) 仓库的 `js/atlas_boot.js`、`js/atlas_snapshots.js`、`js/map_data.js`；从该仓库下载后请分别重命名为 `js__atlas_boot.js`、`js__atlas_snapshots.js`、`js__map_data.js` 再放入 `.build/jsm/`，以匹配 `build_polities.js` 的读取路径。

## 推荐重建顺序

1. **安装 Python 依赖**：将 `shapely`、`pyshp` 解压到 `.build/pylib/`，或自行准备等价环境并在运行脚本前设置 `PYTHONPATH`。
2. **准备 CHGIS V6 历史政区素材**：
   - 从 Harvard Dataverse 下载 `v6_1911_cnty_pts_utf.zip`、`v6_1911_pref_pts_utf.zip`、`v6_1911_cnty_pgn_utf.zip`、`v6_1820_cnty_pts_utf.zip`、`v6_1820_pref_pts_utf.zip`，解压到 `.build/raw/extracted/` 下的上述目录；
   - 从 `xinpzhan/chgis_visualization` 下载 `pref_polygons.geojson`、`county_points.geojson`、`pref_points.geojson` 到 `.build/raw/`；
   - 准备 `.build/ref/` 下四个 1911 清理输入/输出（见上文说明与 mapshaper 命令）。
3. **准备江山时序、Historical Basemaps、Natural Earth、DataV/现行区划资料**，放入 `.build/jsm/`、`.build/hbm/`、`.build/ne/`、`.build/modern/`。这几项的原始来源见根目录 `README.md` 和 `THIRD_PARTY_NOTICES.md`。
4. 按顺序运行：

```powershell
py tools/build_custom_polities.py .
node tools/build_polities.js .
py tools/build_counties.py .
py tools/validate_admin_data.py .
py tools/build_modern.py .
node tools/patch_modern.js .
py tools/build_geo.py .
node tools/export_culture_inputs.js .
py tools/build_culture.py .
```

`build_culture.py` 依赖 `shapely`（2.x）与标准库；输入是上一步导出的 `.build/culture-input/`。它只读取已经生成的 `data/polities/*.js`、`data/geo.js`、`data/counties/modern.js`，不需要 CHGIS 或江山时序原始文件。

> **不要再用泰森多边形补县界或府州界。** 旧版 `build_counties.py` 的 Voronoi 逻辑已删除；`patch_pref_rings.py`（按县级泰森多边形并集重算府州界）也一并废弃。`build_counties.py` 现在输出：逐年 CHGIS 县治点、府州多边形，以及经 mapshaper 拓扑清理的 1911 年县级/府州地块。

## 各脚本说明

| 脚本 | 输入 | 输出 |
|---|---|---|
| `build_custom_polities.py` | `.build/hbm/` 中的 world_bc1000、world_bc500、world_2010 | `.build/out/custom_polities.json`（西周、春秋、战国前夜、当代周边政权） |
| `build_polities.js` | `custom_polities.json`、`.build/jsm/*` | `data/polities/*.js`（22 个时期的分阶段政权、并立政权、周边、道/路/省轮廓） |
| `export_culture_inputs.js` | `data/polities/*.js`、`data/geo.js`、`data/counties/modern.js` | `.build/culture-input/`（分期政权/区域几何、陆地、台港澳现行轮廓） |
| `build_culture.py` | `.build/culture-input/` | `data/culture.js`（逐分期并合中国境内政权的完整领土、裁到陆地的文化圈几何与成员） |
| `build_counties.py` | `.build/raw/` 的 CHGIS 时间序列、1820/1911 官方切片与 `.build/ref/` 清理后的 1911 多边形 | `data/counties/annual.js`（逐年县治/府州）与 `data/counties/parcels-1911.js`（县级地块） |
| `validate_admin_data.py` | 已生成的 `annual.js` 与 `parcels-1911.js` | 控制台校验报告；失败时非零退出 |
| `build_modern.py` | DataV `County_Level`、`Provinces`，台湾 2010 县市 | `data/counties/modern.js` |
| `patch_modern.js` | `data/counties/modern.js` | 清除直辖市内部的「北京城区」等中间层，重新写出现代文件 |
| `build_geo.py` | Natural Earth land/rivers/lakes | `data/geo.js` |
| `sync_github.py` | 本地工作树 + `gh auth` 登录态 | 通过 GitHub Git Data API 把新增/修改提交到 `main`；`--dry-run` 预览，`--delete PATH` 显式删除；不依赖本机 git |

每次改动验证通过后，用 `py tools/sync_github.py -m "说明"` 同步到 GitHub `JerryGriffin/huaxia-atlas` 的 `main` 分支；它比较 Git blob SHA，只上传变化文件，不需要本机安装 git。删除远程文件必须显式传 `--delete PATH`（例如 `docs/preview-modern.png`），避免误删本地副本中没有的远程文件。详见项目根目录 `AGENTS.md`。

`data/config.js`、`data/rulers-*.js`、`assets/js/app.js` 与 `index.html` 为手工维护文件，不由上述脚本生成。`data/config.js` 的 `year.max` 当前暂设为 `1911`：`export_culture_inputs.js` / `build_culture.py` 仍为全部 22 个时期生成数据，`app.js` 在启动时按 `year.max` 过滤活动时期；把 `year.max` 改回 `2026` 即可恢复民国、当代的界面、搜索与时间轴（数据无需重建）。

## 数据契约（逐年历史县治与地块层）

`data/counties/annual.js` 的 `window.AtlasData.annual` 包含：

- `seats`：CHGIS V6 时间序列县治点，字段 `n`（县名）、`k`（类型）、`b`/`e`（起讫年）、`xy`（治所经纬度）、`loc`（治所今地）。**不含 `g`**；同县同名同坐标的重复记录由浏览器按年去重。
- `prefPolys`：CHGIS V6 时间序列府州多边形，字段 `n`、`k`、`b`/`e`、`xy`、`g`（真实 `Polygon/MultiPolygon`）、`src`。
- `prefSeats`：府州治所标签记录，字段同 `seats`；浏览器会跳过被同名府州多边形覆盖的标签点。
- `slices['1820']` / `slices['1911']`：CHGIS 官方 1820/1911 县治点切片，含官方上级字段 `p`。1911 年县级/府州地块不在这个文件中，单独存于 `parcels-1911.js`。
- 浏览器在 `app.js` 中按当前年份过滤 `b <= y <= e`。前 221—1911 使用逐年时间序列；1820/1911 用官方切片；1912—1948 暂用 1911 切片并标注基准；1949 年后改用 `modern.js`。当前 `year.max=1911`，因此 1912 年后的分支和数据文件虽保留但不会在页面加载；超过 1911 的输入会被夹到 1911。

`data/counties/parcels-1911.js` 的 `window.AtlasData.parcels1911` 包含：

- `parcels`：1,971 个经拓扑清理的 1911 县级地块，字段 `n`、`k`、`p`、`xy`、`g`；`g` 为真实 `Polygon/MultiPolygon`。
- `prefCells`：392 个清理后的 1911 府州底块，字段 `n`、`k`、`xy`、`g`。
- 浏览器只在 1911 年及其民国暂用基准年份懒加载此文件。县级地块没有「由点生成」的几何；它们来自官方多边形并经过 mapshaper 清理。

`data/culture.js` 的 `window.AtlasCulture[periodId]` 按 `phase.key + '@' + phase.f` 分期保存：

- `g`：当期文化圈的 `Polygon/MultiPolygon`，已在构建期并合、去碎屑、填微小孔洞、简化、按 0.001° 输出网格做精度归约（`valid_output`），并裁到 Natural Earth 陆地。**不设盛清上限**：主王朝、并立政权、都护/羁縻与都司卫所成员按各自完整领土计入（唐安西/北庭/黑水、吐蕃、南诏，明交趾布政司等均保留）；日本、朝鲜、越南、印度、波斯等仅以 `neighbor` 角色出现的周边政权不参与求并。源数据中个别仅有朝贡/羁縻名义的域外政权（如唐代“中天竺”）在构建时按名称排除，防止其被误当作领土。
- `m`：提供可见面积的成员名称列表（去重；主王朝总会保留）。完全落在陆地掩膜之外的成员不进入 `g` 也不进入 `m`；明交趾布政司现在正常进入。中华人民共和国另有台湾、香港、澳门现行轮廓参与求并，再统一裁到陆地；台湾地区可保留在 `g` 中，香港、澳门极小、低于 1:50m 陆地掩膜分辨率，最终由现代县级图层呈现。`m` 只保留「中华人民共和国」一个文化单元。
- 浏览器只用这个文件绘制一个合成外缘；各期原始 `rg` 仍留在 `data/polities/*.js` 中供标注与点击，画高级政区线时按陆地与文化圈做裁剪。
- 如需把某个并立政权或名义羁縻也视为域外而排除，把其名称加入 `build_culture.py` 的 `EXCLUDED_MEMBER_NAMES` 后重新运行构建；只改阈值/名单无需改页面代码。

`validate_admin_data.py` 会检查：

- 任何县治记录（`seats`、切片 `counties`）一律没有 `g`；
- 府州多边形与 1911 地块几何有效、坐标域内、起讫年合法，且带 `src`；
- 1911 切片有 2,154 个县治点；`parcels-1911.js` 有 1,971 个县级地块与 392 个府州地块；1820 切片有 1,859 个县治点；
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
- 页面暴露了只读调试入口 `window.__atlas`（`state`、`setYear`、`hitTest`、`zoomAt` 等），仅用于自动化测试，不影响正常交互。
- 在某些 Windows 沙箱环境中 Chrome 会因命名管道/进程启动限制而无法启动；这种情况下需要在允许启动浏览器的桌面会话中验收。数据校验脚本和 `node --check` 可以与浏览器测试分开执行。

项目自带一个逐年数据烟雾测试，可在真实 Chrome 中复核点层/线层、关键年份与现状图层：

```powershell
node tools/cdp_run.js . tools/annual_smoke.js .build/smoke.png 8000 1440,900
node tools/cdp_run.js . tools/culture_smoke.js .build/culture-smoke.png 8000 1440,900
```

`docs/` 下的四张截图即用此工具从实际页面生成。任何构建工具都无法替代浏览器人工验收；发布前请用真实鼠标与触摸设备完整走一遍交互。

## 许可提醒

CHGIS 衍生素材（历史 `data/counties/annual.js`、`parcels-1911.js` 中的治点、府州多边形与 1911 年县级地块）不得再分发或商用。`tools/` 的存在不构成对 CHGIS 原始数据的再授权；重建时请自行从 Harvard Dataverse 获取原始数据并遵守其条款。详见项目根目录 `THIRD_PARTY_NOTICES.md`。
