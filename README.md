# 中国房价地图

[打开全国地图](https://heroliss.github.io/china-house-price-map/) · [看深圳小区色块](https://heroliss.github.io/china-house-price-map/?lng=113.9238&lat=22.4937&z=1050) · [大湾区海报](https://heroliss.github.io/china-house-price-map/gba_house_price_map_2026_04.html) · [项目介绍](https://heroliss.github.io/liss-works/projects/china-house-price-map/)

从全国价格分布放大到一条街，查小区和公共设施，比较候选房源的价格、通勤和周边。先看数据依据，再看颜色。挂牌、网签、政府统计与估算分别展示，各自保留日期。

## 从一次看房开始

1. [打开深圳南山](https://heroliss.github.io/china-house-price-map/?lng=113.9238&lat=22.4937&z=1050)，或搜「深圳世界之窗站」。点站名可切换线路、沿线换站，按**这一站**的距离筛小区。要找任一地铁口，改用「选房周边」。
2. [试试同时靠近地铁口和菜市场](https://heroliss.github.io/china-house-price-map/?lng=113.9238&lat=22.4937&z=1050&near=exit.800~market.1200)。最多叠加四个条件，也可排除过近的高速、铁路或工业用地。在周边面板点「分享视野」可复制中心位置、距离条件和分档，无需先选中小区。距离按直线计算，漏标的设施无法排除。附近有厂区只能作为实地核查的线索。
3. 在小区详情点「加入小区对比」，可并排看四处的价格、月供、租金与两公里内的配套。没找到小区时用「选点」，可填自己的报价。列表导出 CSV 会包含筛选后的所有页。
4. 查看区域详情中的统计来源。例如[东莞镇街网签](https://heroliss.github.io/china-house-price-map/?region=东莞市%7C东城街道&province=广东&metric=resale)、[深圳历史租金](https://heroliss.github.io/china-house-price-map/?region=深圳市%7C南山区&province=广东&metric=estRent&layout=two)和[香港居屋屋苑](https://heroliss.github.io/china-house-price-map/?estate=hk.1321347387436)。统计价的房源范围、货币与面积口径可能不同。

## 读图与操作

- **哪里有数据**　放大后打开「数据覆盖」。平台样本、周边估算、公开统计与缺价轮廓分开计数。灰色轮廓没有可靠价格依据。空白处也可能缺少边界。一个小区可能有多块地，同名匹配仍需核对地址和分期。
- **如何比较**　「≈」表示估算，「市均」等字样表示沿用上级价。点图例色块筛选，再点取消。「色阶稳定度」默认 60%，短距离平移保留原分档，0% 随当前视野变化。远距离比较可锁定当前分档或切到全国统一色阶。
- **如何调显示**　「图层」可调小区填色不透明度、分档与渐变、配色、估算和底色。「标注」可调类别、内容、字号和密度。标注太密时可放大或查看列表。
- **键盘**　地图获得焦点后，方向键平移，`+` / `-` 缩放，`R` 回到全国，`Esc` 收起面板或返回。

默认按需加载本站数据。道路底图、联网补充和自选 AI 会分别联系外部服务。分享链接可含具体位置，导出的自选点可含手填报价。见[数据口径与隐私](docs/DATA.md)。

## 本机查看

需要 Node.js 22.13+ 或 24 LTS，推荐 24。仓库内已有生成页面，预览无需安装前端依赖。

```sh
node scripts/serve-local.js --static
```

访问 [本机地图](http://127.0.0.1:8788/)。双击 HTML 会限制分片加载。需要本机数据接口时用 `npm start`，联网补充仍要在页面中手动开启。

## 维护

- [开发、更新数据与部署](docs/DEVELOPMENT.md)　含快速构建、浏览器测试和故障排查
- [数据口径与来源](docs/DATA.md)　含覆盖范围、估算规则与限制
- [仓库协作指南](AGENTS.md) 与 [地图验收技能](.agents/skills/atlas-qa/SKILL.md)

公开地块和周边地点来自 [© OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)，由 [Geofabrik](https://download.geofabrik.de/asia/china.html) 提供提取文件。派生地理数据遵循 [ODbL 1.0](data/osm/LICENSE.md)。
