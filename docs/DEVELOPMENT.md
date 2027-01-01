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
| `npm run build:ui` | 重建全国入口，输入或产物摘要变化时自动重建省级分片和位置索引。缓存位于 `.atlas-cache/layers` |
| `npm run build:china` | 完整重建全国地图和省级分片 |
| `npm run build` | 用仓库快照生成全国地图、区域跳转页、大湾区 SVG 和 HTML，不抓取行情 |
| `npm run build:poster` | 用浏览器校验大湾区 SVG、文字边界和重叠，再导出 3600 × 2640 PNG。SVG 有变动时执行 |
| `npm run lint` | 校验脚本和最终拼接顺序，报告源文件行号 |
| `npm test` | 价格与日期、解析器、几何、故障回退、本机服务和 Worker 测试 |
| `npm run check` | 校验生成 HTML、边界环、样本、来源、地块和索引的一致性 |
| `python -X utf8 -m unittest discover -s tests -p "test_*.py"` | 离线复核统计表、地区归属和缓存保护。未安装下方 OSM 依赖时跳过提取测试 |
| `npm run evaluate` | 隐藏目标小区和整板块分别检验估算误差。与平台样本对照，结果也会随全国地图构建写入读图指南 |
| `npm run evaluate:markets` | 分开检验逐小区的成交、挂牌和租金估算，同时移除 750 米内小区观察对附近样本的依赖。按同一批目标比较基准和现行方法 |
| `npm run evaluate:colors` | 比较深圳、广州、北京平移前后同 ID、同价格地块的实际填色。`-- --slow` 会额外延迟区县、板块和小区响应。`common` 为可比地块数，`changed` 为换色数，`cuts` 为变化的边界条数之和 |
| `npm run test:ui` | 在干净上下文中运行 Playwright。可追加 `-- search.spec.js` 等缩小范围 |
| `npm run stage` | 按白名单复制文件到 `_site/`，拒绝混入未知文件 |

提交前执行 `lint`、`test`、Python 单测、完整 `build`、必要时 `build:poster`、`check`、`evaluate`、`evaluate:markets`、`test:ui`、`stage`。查看 `git diff --stat` 和 `git diff --check`，连同生成文件提交。手动检查一次实际地块。测试用的矩形不能代表各地实际覆盖。

### 周边图标和分享

`src/client_scout_mix.js` 管理跨类选择。图标、预设、可见列表、单类聚焦和导出共用 `src/osm-catalog.json` 的设施键。`nearby=mix.exit.subway.park` 表示三类同显，末尾加 `~subway` 可单看地铁站，再点图例恢复组合。`near` 单独保存距离条件。线路与站点的筛选含义不同，不能把轨道线加入点位组合。

改完运行 `npm run test:ui -- scout.spec.js scout-mix.spec.js`。手动平移到某类暂时没有结果的区域，再移回，核对组合、实际图标、图例和分享链接。

## 更新行情

在干净分支或隔离副本中操作。常规渲染完全使用本地快照，刷新脚本会联网并写入 `data/`。可在 Python 3.12+ 虚拟环境安装公开表格解析依赖。

```sh
python -m pip install --no-deps --only-binary=:all: --require-hashes -r scripts/requirements-estates.txt
node scripts/update-weekly-data.js --public-markets
```

- 周更先处理全国数据及国家统计局指数，再处理粤港澳和京津冀快照。`--public-markets` 还刷新轨道、港澳台统计、港澳楼盘及地方住建表。省略此项可仅执行常规行情更新。`--skip-china` 仅更新两个区域快照，`--generate` 在末尾构建页面。
- `update-china-data.js` 合并城市、区县、走势并调用 `update-district-fundamentals.js`。`update-street-plates.js` 维护板块索引，街道名录可用 `ATLAS_LEVEL4_CSV` 指定。`update-community-shards.js --rotate` 按旧页优先轮换，每轮上限 2,000 页或 60 分钟。遇到验证码或限流就停止相关来源，保留可用记录与原始日期。
- 核对 `metadata.pausedSources`、`metadata.reviewChanges`、错误数组及每个来源的有效条数。比较价格时检查实际统计期、所属省市和来源。构建成功不能证明来源已更新。

### 小区成交和租售

[小区数据维护](HOME_DATA.md)说明本地输入、复核、试导入和异常处理。`data/home-markets` 和 `data/home-lookup` 按城市成对保存，独立于周更。试导入的补充目录位于 `候选目录/lookup/`。更新前后核对各城的成交、逐套挂牌、有日期整租、合租单间和买租交集，另外检查只含年度参考或用途说明的条目。`npm run test:ui -- home-market.spec.js lookup.spec.js special.spec.js history.spec.js` 覆盖真实分片、筛选、分享、签约目录、历史对照、CSV、失败重试和跨城切换。`npm run check` 还会核对小区编号、位置索引和六份历史资料的版本与摘要。

更新价格匹配或来源时，保留已验证的输入目录，把补充记录合并到另一份副本。先比较房源编号、项目归属和日期，再按同一视野逐项核对成交、挂牌、未标日期、估算、待核对和历史资料。新增记录不能覆盖同城的完整旧批次。重新生成前先运行 `node --test tests/wuba-trend.test.js tests/home-market.test.js`，生成后可用 `npm run test:ui -- tests/browser/home-market.spec.js tests/browser/rail.spec.js tests/browser/special.spec.js` 复测。

查价链接中的 `band=0…4` 按面积递增，`kind=notice` 单列项目资料，配合 `review=village|program|usage|operation` 可选城中村、保障项目、项目核查或运营报告。整租只有指定室数才能按面积查。`undated=1` 只用于未标日期的整租。官方历史资料使用独立链接，如 `?history=sz-sale-2021&entry=200`，不将查询词、个人坐标和报价放入链接。

### 分项维护

以下命令从仓库根目录执行。网络复核只对需要的来源进行，解析问题先用本地样本复现。

| 命令 | 用途 |
| --- | --- |
| `node scripts/update-official-indices.js` | 更新国家统计局 70 城指数，核对新房、二手和面积分组 |
| `python -X utf8 scripts/update-regional-statistics.py --strict` | 发布港澳台统计。澳门新一期价格、租金可分别传 `--macao-url`、`--macao-rent-url` 指定政府公告。历史页可用 `--macao-archive 目录` 补录 |
| `python -X utf8 scripts/update-public-estates.py --strict` | 港澳楼盘。加 `--municipal` 改为东莞、珠海。两个 Python 更新脚本均支持 `--input 目录` 重放本地资料、`--output 文件` 输出候选表 |
| `node scripts/update-community-shards.js --expand --out=../candidate --limit=100` | 隔离检查候选小区分片。按需指定 `--cities=sz,gz`。`--from=../candidate` 只用于已核对且覆盖完整城市清单的目录，导入时重建板块与名称索引 |
| `node scripts/import-shenzhen-rents.js ../sz-text ../sz.json` | 仅用于核对深圳 2022 年历史版。输入 UTF-8 可见文本，`guide.txt` 为使用指引，`districts.txt` 为十区总图，每个原图分区名另存同名 `.txt`，如 `南山区.txt`。街道名及三类价格各占一行。校验通过后更新 `data/shenzhen_rents_2022.json`，不随周更改年份 |
| `node scripts/import-guangzhou-rents.js ../reviewed.ndjson ../gz.json` | 导入人工复核的广州 2025 年数字表。每行 `[PDF页码,楼盘名,数值1,数值2,数值3]`，按原表列序，空单元格填 `null`。核对 11 区及重复楼名后更新 `data/guangzhou_rents_2025.json`。换年度先核对页码、列含义和来源链接 |

脚本路径均在 `scripts/`。改城市清单时同步 `scripts/lib/cities.js`、`data/communities/` 和发布清单。未确认月份的目录价不能补入小区估算。对季度表和半年表也要保留原期次，避免与月表重复统计。

## 更新地图

地理更新独立于周更。批量替换前比较行政区数、地名、坐标系及同城匹配结果。原始 CSV、PBF 和本机网络缓存都不进入 Git。

- `node scripts/update-china-geo.js` 补齐行政区文件。`--force` 会主动刷新适用的城市边界。已有更细的台湾乡镇文件保留。
- `node scripts/build-watertight-geo.js` 从 `ATLAS_GEOMETRY_CSV` 或根目录 `ok_geo.csv` 构建边界。台湾乡镇另可指定 `ATLAS_TOWNS_GEOJSON`。常规构建只使用已提交的边界。
- `node scripts/update-metro-data.js` 更新线路、站序和停用标记，`--input 目录` 重放本地快照。检查支线、环线和跨城站点，覆盖明显下降则保留旧表。
- `python -X utf8 scripts/import-macao-locations.py --out ../new-mo` 使用统计暨普查局统计分区和楼宇资料生成澳门定位。需要 `shapely==2.1.2`、`pyproj==3.8.0`。原坐标按本地投影转换，按区和名称核对。核对范围及离散同名点后，分别更新 `data/geo/mo-statistical-zones.json` 与 `data/macau_estate_places.json`。
- 从 [Geofabrik 中国提取页](https://download.geofabrik.de/asia/china.html)取得 PBF，核对发布时间和校验值。在虚拟环境将数据生成到仓库外的**新目录**。`--cache` 可省略，指定时须在输出目录外，仅接受新库或本工具创建的缓存，按文件指纹及提取规则判断能否复用。

```sh
python -m pip install osmium==4.4.0 shapely==2.1.2 numpy==2.4.6
python scripts/build-osm.py ../china-latest.osm.pbf --out ../new-osm --cache ../stage.sqlite
node -e "console.log(require('./scripts/lib/check-osm').checkOsm('../new-osm'))"
```

比对 `index.json` 的时间、要素数量、分片范围和体积。抽查内洞、多片用地、同名地块及周边道路。通过后替换 `data/osm/` 下对应批次的 JSON，核对旧分片是否多余，更新 [LICENSE.md](../data/osm/LICENSE.md)。完整 `npm run build` 会从住宅、地名和区域边界生成 `places.json`、`home-centers.json` 和 `estate-centers.json` 等索引。`npm run check` 再核对时间、坐标和跨表引用。编码变更同步 `src/micro_geo.js`、加载器、检查器与回归测试。

## 发布

[Pages 工作流](../.github/workflows/pages.yml) 在推送 `main` 时用已提交快照构建。定时任务设为北京时间周一 04:00，手动触发工作流也会尝试联网更新。两者在验证通过后提交已跟踪的快照和页面。实际触发时间可能延迟。

线上只发布 `_site/`。核对运行对应提交、构建与部署两个任务、主页与分片响应。用新的浏览器上下文检查直接打开地图、城市群旧链接、搜索和小区分享。若线上仍是旧图，先核对响应文件与提交，区分缓存和构建失败。回滚可撤销有问题的提交并重新构建发布，保留后续用户改动。

可选的 `scripts/cloudflare-xiaoqu-worker.js` 单独部署。`ALLOWED_ORIGINS` 可用逗号分隔附加来源。页面参数 `?worker=https://your-worker.example` 只指定 HTTPS 来源，仍需在图层面板显式开启联网补充。GitHub Pages 默认不部署代理。

## 常见问题

- **改完 JS 没变化**　页面内联脚本和样式，重新构建后刷新。涉及数据字段或几何时不用快速模式。
- **小区或板块为空**　查看浏览器网络面板，确认使用 HTTP、分片路径正确，并检查缩放、颜色筛选和是否隐藏估算。联网补充失败不应阻断站内样本。
- **采集成功却未变价**　核对记录级日期、源站统计期、暂停与复核字段。趋势缺月时不要插值补成实测。
- **测试失败**　查看 `test-results/` 下的截图和 trace。先用相同浏览器和端口复现，再判断是代码、数据还是字体差异。
