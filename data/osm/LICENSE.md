# OpenStreetMap 住宅、设施与线网

© [OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)。本目录中的 JSON 构成独立的派生地理数据库，按 [Open Database License 1.0（ODbL）](https://opendatacommons.org/licenses/odbl/1-0/) 提供。

- 来源为 [Geofabrik 中国区提取](https://download.geofabrik.de/asia/china.html)，本版输入文件为 `china-261229.osm.pbf`。[数据时间](index.json)为 2026-12-29 21:22:51 UTC。输入文件的 MD5 为 `4607dc9ef675a327ce93ce3880679250`，与提取站发布的校验值一致。
- 完整派生数据可从[本项目的 data/osm 目录](https://github.com/heroliss/china-house-price-map/tree/main/data/osm) 下载。转换程序为 [scripts/build-osm.py](https://github.com/heroliss/china-house-price-map/blob/main/scripts/build-osm.py)。

## 提取方法

- 住宅来自 `landuse=residential` 的闭合线和多边形关系。保留多片区域和内洞，排除无效、过小或极端复杂的几何。名称优先 `name:zh`，其次 `name`。无名或范围过大的用地单独展示。另提取有住宅用途标签且代表点位于已知住宅用地外的建筑，避免重复计数。代表点取面内质心，质心在面外时改取面内点。
- 设施来自节点、闭合线和关系。按[类别规则](https://github.com/heroliss/china-house-price-map/blob/main/src/osm-catalog.json)提取，排除明确停用、拆除或在建标记。按类别、名称及近似位置去重，地铁出口、公交站和电车站使用更细的网格。部分大型设施保留轮廓。道路、轨道、水系与海岸线按住宅附近的网格筛选、简化和切段。覆盖随源数据及筛选规则而异。

## 读取第 2 版数据

WGS84 经度在前、纬度在后，乘 100,000 取整。`index.json` 中各分片记录为西、南、东、北界及各类要素数。面 ID 正数代表 way，负数代表 relation。每条路径从绝对坐标 `x,y` 开始，后续为成对的 `dx,dy` 增量。

| 文件 | 内容 |
| --- | --- |
| `tile-N.json` | `res` 是有名住宅用地。`pois` 为 `[x,y,类别,名称,源引用]`，引用前缀 n、w、r 分别指节点、线和关系 |
| `land-N.json` | `land` 为补充住宅用地，`building` 为住宅楼，`shade` 为设施范围。所有面均为 `[ID,名称或设施类别,代表点x,代表点y,环1,…]`，环隐式闭合，按奇偶规则填充 |
| `line-N.json` | `lines` 为 `[way ID,类别,名称,路径]`，不自动闭合 |
| `names-N.json` | 按名称首字码点对 `nameGroups` 取模分组的有名住宅索引，记录 `[x,y,名称,ID]` |
| `places.json`、`home-centers.json`、`estate-centers.json` | 构建时从上述数据筛出的地名和住宅定位子集，用于匹配板块、小区和港澳楼盘 |

本目录不包含房价、个人查询或浏览器缓存。再利用时请保留署名和许可。价格、其他统计、轨道站序、外部底图和程序代码各有独立来源。

© OpenStreetMap contributors. The derived geographic database in this directory is made available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The full derived database and extraction script are linked above.
