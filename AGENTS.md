# 项目协作约定

- **每次完成任务后同步 GitHub**：除非用户明确要求暂不同步，否则在验证通过后把改动提交并推送到 `JerryGriffin/huaxia-atlas` 的 `main` 分支。本机没有安装 git 时，使用 `py tools/sync_github.py -m "提交说明"`（通过已登录的 `gh` CLI 调用 GitHub Git Data API）；删除文件时在命令中显式加 `--delete PATH`。先用 `--dry-run` 核对增改清单。
- **同步前验证**：至少运行 `node --check assets/js/app.js data/config.js data/counties/annual-index.js`，并用 `Get-ChildItem data\culture\*.js, data\gapfix\*.js, data\counties\annual\*.js | ForEach-Object { node --check $_.FullName }` 检查分片数据；跑相应测试（`tools/annual_smoke.js`、`tools/culture_smoke.js`，经 `tools/cdp_run.js` 在真实 Chrome 中执行）。改动政权/文化圈几何时顺序运行 `node tools/export_culture_inputs.js .`、`py tools/build_gapfix.py .`、`py tools/build_culture.py .` 重新生成 `data/gapfix/<period>.js` 与 `data/culture/<period>.js`，并同步 README/预览图。
- **不入库**：`.build/`、`node_modules/`、`*.log`、临时探针和浏览器 profile。
- **当前时间轴暂设截止 1911 年**：由 `data/config.js` 的 `year.max` 控制；页面自动过滤 1912 年后的时期，但民国、当代的数据、年表和文化圈仍保留。恢复到当代时把 `year.max` 改回 `2026`，并同步文档与预览图。
- **文化圈规则**：`main` / `vassal` / `rival` / `protectorate` 按完整领土并合，不设盛清上限，只排除 `neighbor` 类外部政权及 `tools/build_culture.py` 中 `EXCLUDED_MEMBER_NAMES` 列出的名义羁縻域外政权（如中天竺）；几何最后裁到 Natural Earth 陆地。
- **空洞修补**：源数据中相邻政权多边形围合出的空白陆地由 `tools/build_gapfix.py` 按时期生成 `data/gapfix/<period>.js`，运行期并入目标政权；修改政区数据后顺序执行 `node tools/export_culture_inputs.js .`、`py tools/build_gapfix.py .`、`py tools/build_culture.py .` 并用 `py tools/validate_gapfix.py .` 复查。新的区块修补目标选择规则见脚本说明，不要用泰森多边形补点生面。
- **历史县级数据分片**：`tools/build_counties.py` 生成 `data/counties/annual-index.js`、`data/counties/annual/b*.js`、`slices.js` 与 `parcels-1911.js`；桶内县治带预计算的 `pp` 父级候选索引。修改后运行 `py tools/validate_admin_data.py .` 复查。
