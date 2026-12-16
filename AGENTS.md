# 项目协作约定

- **每次完成任务后同步 GitHub**：除非用户明确要求暂不同步，否则在验证通过后把改动提交并推送到 `JerryGriffin/huaxia-atlas` 的 `main` 分支。本机没有安装 git 时，使用 `py tools/sync_github.py -m "提交说明"`（通过已登录的 `gh` CLI 调用 GitHub Git Data API）；删除文件时在命令中显式加 `--delete PATH`。先用 `--dry-run` 核对增改清单。
- **同步前验证**：至少运行 `node --check assets/js/app.js data/config.js data/culture.js` 和相应测试（`tools/annual_smoke.js`、`tools/culture_smoke.js`，经 `tools/cdp_run.js` 在真实 Chrome 中执行）。改动文化圈几何时运行 `node tools/export_culture_inputs.js .` 与 `py tools/build_culture.py .` 重新生成 `data/culture.js`，并同步 README/预览图。
- **不入库**：`.build/`、`node_modules/`、`*.log`、临时探针和浏览器 profile。
- **当前时间轴暂设截止 1911 年**：由 `data/config.js` 的 `year.max` 控制；页面自动过滤 1912 年后的时期，但民国、当代的数据、年表和文化圈仍保留。恢复到当代时把 `year.max` 改回 `2026`，并同步文档与预览图。
- **文化圈规则**：`main` / `rival` / `protectorate` 按完整领土并合，不设盛清上限，只排除 `neighbor` 类外部政权及 `tools/build_culture.py` 中 `EXCLUDED_MEMBER_NAMES` 列出的名义羁縻域外政权（如中天竺）；几何最后裁到 Natural Earth 陆地。
