# 中国房价地图协作指南

先看 `git status --short --branch` 和本次涉及的源文件。保留已有工作。页面、项目文档和用户交付说明使用简体中文。用户授权发布后再推送，外部 Worker 和作品站是独立部署。

## 去哪里改

| 目标 | 入口 |
| --- | --- |
| 模板、样式、浏览器模块顺序 | `src/simple_map_core.js` 的 `STYLES` 和 `CLIENT_FILES` |
| 城市、区县、板块、地块和标注 | `generate_china_map.js`、`src/client_viewport.js`、`client_streets.js`、`client_parcels.js`、`client_labels.js` |
| 色阶、估算、筛选和指标 | `src/atlas_math.js`、`client_layers.js`、`client_scale.js`、`client_filters.js` |
| 搜索、选中与分享 | `src/client_search.js`、`client_osm.js`、`client_xiaoqu_advisor.js`、`client_share.js`、`client_export_png.js` |
| 小区查价 | `src/client_home_lookup.js`、`src/client_lookup_details.js`、`src/client_project_notices.js`、`src/unit_sites.js`、`src/styles/lookup.css`、`scripts/lib/home-lookup.js`、`scripts/lib/market-files.js` |
| 官方历史表 | `src/home_history.js`、`src/client_home_history.js`、`src/styles/home_history.css`、`scripts/import-home-history.js`、`scripts/lib/verify-home-history.js` |
| 小区数据接入 | [维护说明](docs/HOME_DATA.md)、`scripts/import-home-markets.js`、`scripts/lib/home-samples.js`、`scripts/lib/verify-home-markets.js` |
| 小区取值、对比与核查 | `src/market_math.js`、`client_home_market.js`、`client_home_evidence.js`、`client_home_reference.js`、`client_nearby_homes.js`、`scripts/lib/home-coverage.js` |
| 住房与设施几何 | `scripts/build-osm.py`、`scripts/lib/osm_*.py`、`src/osm-catalog.json`、`src/micro_geo.js` |
| 周边、距离、车站和自选点 | `src/client_scout.js`、`client_scout_mix.js`、`client_distance_filters.js`、`client_facility_areas.js`、`client_rail_stops.js`、`client_site_picker.js`、`client_home_compare.js` |
| 行情、官方统计与快照 | `scripts/update-weekly-data.js`、`scripts/update-*.py`、`scripts/lib/price-view.js`、`src/client_official.js`、`client_estates.js`、`client_local_reports.js`、`client_rent_guides.js` |
| 小区原始报价、成交与分期 | [小区数据维护](docs/HOME_DATA.md)、`scripts/import-home-markets.js`、`scripts/lib/home-samples.js`、`src/market_math.js`、`client_home_market.js`、`client_home_evidence.js` |
| 小区查价、逐套示例与地块核对 | `src/client_home_lookup.js`、`src/client_lookup_details.js`、`src/market_math.js`、`scripts/lib/home-lookup.js`、`scripts/lib/numbered-homes.js`、`src/suzhou_park.js`、[小区数据](docs/HOME_DATA.md) |
| 地图边界与海报 | `src/topo_simplify.js`、`src/town_boundaries.js`、`generate_gba_house_price_map.js` |
| 发布清单 | `scripts/lib/site-files.js`、`.github/workflows/pages.yml` |

## 约定

- 改源码后生成 `index.html`、`china.html`、城市群跳转页、海报和 `data/layers/`。不要直接修改生成文件。JS 片段最终共享一个经典脚本作用域，新增模块要登记顺序。
- 样本、上级数据和估算分开标识。颜色、标注、筛选、列表、详情应使用同一口径。网络失败时保留有效旧值及其日期，缺值不填 0。切换选择后丢弃迟到的请求。
- 整租增量先用 `scripts/merge-home-leases.js` 在新目录核对安居客和 58 同城的房源编号。该目录只含这两个来源，保留其他输入。
- 成交、逐套挂牌、小区平台参考、历史月表、专项资料和估算分开。`pastTrend` 不参与当前价格，`reviewPoint` 只供定位核对。跨平台同一成交不累加。先筛真实日期和面积，再选主值并核对门槛。未标租法的签约只单列。改分片同步浏览器校验、离线检查、城市表和验收用例。
- 临近筛选、对比和 CSV 共用距离依据。车站、出入口与轨道线分开。缺少分片不应判为远离风险。设施位置只能作为核查线索。自选点只保留在本页，避免把坐标或报价放入分享链接。
- 地图投影使用 GCJ-02，OSM 分片使用 WGS84。坐标只转换一次。保留来源署名和许可。价格、行政区和公开地块分别维护。
- 无价地块和楼栋只参与覆盖图及视觉避让。分开处理区域均价、房屋报价、公共统计和原币屋苑记录。改智能分档时核对小幅平移、关闭稳定度、锁定及分享恢复。
- 默认构建、预览和测试应可使用已有快照。联网刷新与渲染分开执行。`data/home-markets` 和 `data/home-lookup` 同批发布，试导入放在隔离目录。仅名称记录不可用于地图、距离或估算。禁止提交或发布本机缓存、令牌、PBF、抓取原件、测试产物及 `_site/`。

## 交付前

按 [开发说明](docs/DEVELOPMENT.md) 安装依赖。前端迭代可用 `npm run build:ui`。涉及边界、字段、统计或发布时完整构建，复核变动文件。按 [.agents/skills/atlas-qa](.agents/skills/atlas-qa/SKILL.md) 检查真实分片、模拟异常、移动布局和发布目录。交付说明注明验证范围、数据日期和未验证项。
