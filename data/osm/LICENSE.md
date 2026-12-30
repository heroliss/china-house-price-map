# OpenStreetMap 地块和周边地点

© [OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)。本目录中的 JSON 构成独立的派生地理数据库，按 [Open Database License 1.0（ODbL）](https://opendatacommons.org/licenses/odbl/1-0/) 提供。

- 来源为 [Geofabrik 中国区提取](https://download.geofabrik.de/asia/china.html)，本版输入文件为 `china-261229.osm.pbf`。[数据时间](index.json)为 2026-12-29 21:22:51 UTC。输入文件的 MD5 为 `4607dc9ef675a327ce93ce3880679250`，与提取站发布的校验值一致。
- 完整派生数据可从[本项目的 data/osm 目录](https://github.com/heroliss/china-house-price-map/tree/main/data/osm) 下载。转换程序为 [scripts/build-osm.py](https://github.com/heroliss/china-house-price-map/blob/main/scripts/build-osm.py)。
- 提取有名称且闭合的 `landuse=residential` 线状要素，过滤缺点、过大、过小和零面积轮廓。多边形关系和无名住宅区未完整涵盖。名称优先采用 `name:zh`，其次为 `name`。部分地点取自有名称的节点及闭合线，位置可能是轮廓的近似中心。只保留住宅片区附近的部分学校、医疗、购物、公园、铁路和地名，按类别、名称及附近位置去重。
- 所有坐标为 WGS84 经纬度乘 100,000 后的整数。`index.json` 记录分片内要素中心的包围盒和数量。`tile-N.json` 的 `res` 保存 OSM way ID、名称、首点、后续坐标增量，闭合边隐含。`pois` 保存经度、纬度、类别和名称。`names-N.json` 按首字符 Unicode 码点取模分组，保存轮廓包围盒中心、名称及 way ID。`places.json` 包含可在区县内匹配的地名子集，由 [scripts/lib/places.js](https://github.com/heroliss/china-house-price-map/blob/main/scripts/lib/places.js) 从地块分片筛选，保存原经度、纬度和名称。
- 本目录不包含房价、个人查询或浏览器缓存。使用地理数据时请保留署名和许可说明。房价、轨道网络、其他底图和程序代码各自的来源及适用条款另行确定。

© OpenStreetMap contributors. The derived geographic database in this directory is made available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The full derived database and extraction script are linked above.
