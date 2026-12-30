# 开发、数据更新与上线

[地图说明](../README.md) · [数据口径](DATA.md) · [验收清单](../.agents/skills/atlas-qa/SKILL.md)

## 准备环境

推荐 Node.js 24 LTS 和 npm。地图没有生产依赖。测试使用本机 Chrome，也可使用 Playwright 配套的 Chromium。

```sh
npm ci --ignore-scripts
npm run build
npm run check
npm start
```

默认访问 `http://127.0.0.1:8788/`。`node scripts/serve-local.js 8888 --static` 可在指定端口模拟 Pages，只开放发布清单中的文件。`PORT` 环境变量优先。服务仅监听本机。浏览器测试自动启动独立静态服务，默认端口 18779，可用 `MAP_TEST_PORT` 更改。

没有 Chrome 时执行 `npx playwright install --only-shell chromium`。PowerShell 用 `$env:MAP_TEST_BROWSER="bundled"`，其他 shell 用 `export MAP_TEST_BROWSER=bundled`。Linux 可能还需 `--with-deps` 及中文字体，如 `fonts-noto-cjk`。

## 构建与测试

| 命令 | 用途 |
| --- | --- |
| `npm run build:ui` | 只改界面时快速重建全国入口，复用已有省级分片和地名索引 |
| `npm run build:china` | 完整重建全国地图和省级分片 |
| `npm run build` | 用仓库快照生成全国地图、区域跳转页、大湾区 SVG 和 HTML，不抓取行情 |
| `npm run build:poster` | 用浏览器校验大湾区 SVG、文字边界和重叠，再导出 3600 × 2640 PNG。SVG 有变动时执行 |
| `npm run lint` | 校验脚本和最终拼接顺序，报告源文件行号 |
| `npm test` | 价格与日期、解析器、几何、故障回退、本机服务和 Worker 测试 |
| `npm run check` | 校验生成 HTML、边界环、样本、来源、地块和索引的一致性 |
| `npm run test:ui` | 在干净上下文中运行 Playwright。可追加 `-- search.spec.js` 等缩小范围 |
| `npm run stage` | 按白名单复制文件到 `_site/`，拒绝混入未知文件 |

提交前依次执行 `lint`、`test`、完整 `build`、必要时 `build:poster`、`check`、`test:ui`、`stage`。查看 `git diff --stat` 和 `git diff --check`，连同生成文件提交。手动检查一次实际地块。测试用的矩形不能代表各地实际覆盖。

## 更新行情

在干净的分支或隔离副本中运行。刷新会写入 `data/`，耗时和结果取决于上游。运行结束后检查变化，再执行完整构建。

```sh
node scripts/update-weekly-data.js
```

- 默认更新全国、粤港澳和京津冀。附加 `--skip-china` 只处理后两者，`--generate` 在最后额外构建页面。
- `scripts/update-china-data.js` 合并城市、区县和趋势，依次调用 `update-district-fundamentals.js`、`update-street-plates.js`、`update-community-shards.js`。三项也可单独运行。已有小区分片可能被复用。新增预热城市须同步 `scripts/lib/cities.js`、分片和发布清单。
- 查看 `metadata.pausedSources`、`metadata.reviewChanges`、错误数组、采集日期和样本数。验证码、限流和连续故障会暂停该来源。一次成功构建不代表所有源都已更新。排查解析器优先使用脱敏样例，避免反复访问受限来源。
- 街道名录可用 `ATLAS_LEVEL4_CSV` 指定，未指定时查找根目录 `ok_data_level4.csv`。板块更新脚本的 `--force` 用于主动刷新。不要把名录当作挂牌样本。

## 更新地图

地理更新独立于周更。批量替换前比较行政区数、地名、坐标系及同城匹配结果。原始 CSV、PBF 和本机网络缓存都不进入 Git。

- `node scripts/update-china-geo.js` 补齐行政区文件。`--force` 会主动刷新适用的城市边界。已有更细的台湾乡镇文件保留。
- `node scripts/build-watertight-geo.js` 从 `ATLAS_GEOMETRY_CSV` 或根目录 `ok_geo.csv` 构建边界。台湾乡镇另可指定 `ATLAS_TOWNS_GEOJSON`。常规构建只使用已提交的边界。
- `node scripts/update-metro-data.js` 单独更新轨道快照。覆盖明显下降时中止，先核对上游数据结构。
- 地块更新需要 Python 和 `osmium`，本次使用 `osmium==4.4.0`。从 [Geofabrik 中国提取页](https://download.geofabrik.de/asia/china.html) 取得 PBF，先在虚拟环境中生成到仓库外的新目录。

```sh
python -m pip install osmium==4.4.0
python scripts/build-osm.py ../china-latest.osm.pbf --out ../new-osm
node -e "console.log(require('./scripts/lib/check-osm').checkOsm('../new-osm'))"
```

核对 `index.json` 的日期、数量、体积及多个城市的几何。通过后只替换 `data/osm/` 下本批次的 JSON 文件，保留并更新 [LICENSE.md](../data/osm/LICENSE.md)。执行完整的 `npm run build`，`scripts/lib/places.js` 会从地块分片和当前区县边界重建 `places.json`。运行 `npm run check` 核对地名、时间和坐标。清理旧版多余文件前先确认文件名和路径。名称分组、坐标和编码规则变动要同步 `src/client_osm.js`、检查器与回归用例。

## 发布

[Pages 工作流](../.github/workflows/pages.yml) 在推送 `main` 时用已提交快照构建。定时任务设为北京时间周一 04:00，手动触发工作流也会尝试联网更新。两者在验证通过后提交已跟踪的快照和页面。实际触发时间可能延迟。

线上只发布 `_site/`。核对运行对应提交、构建与部署两个任务、主页与分片响应。用新的浏览器上下文检查直接打开地图、城市群旧链接、搜索和小区分享。若线上仍是旧图，先核对响应文件与提交，区分缓存和构建失败。回滚可撤销有问题的提交并重新构建发布，保留后续用户改动。

可选的 `scripts/cloudflare-xiaoqu-worker.js` 单独部署。`ALLOWED_ORIGINS` 可用逗号分隔附加来源。页面参数 `?worker=https://your-worker.example` 只指定 HTTPS 来源，仍需在图层面板显式开启联网补充。GitHub Pages 默认不部署代理。

## 常见问题

- **改完 JS 没变化**　页面内联脚本和样式，重新构建后刷新。涉及数据字段或几何时不用快速模式。
- **小区或板块为空**　查看浏览器网络面板，确认使用 HTTP、分片路径正确，并检查缩放、颜色筛选和是否隐藏估算。联网补充失败不应阻断站内样本。
- **采集成功却未变价**　核对记录级日期、源站统计期、暂停与复核字段。趋势缺月时不要插值补成实测。
- **测试失败**　查看 `test-results/` 下的截图和 trace。先用相同浏览器和端口复现，再判断是代码、数据还是字体差异。
