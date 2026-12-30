# 中国房价地图

[打开全国地图](https://heroliss.github.io/china-house-price-map/) · [看深圳小区色块](https://heroliss.github.io/china-house-price-map/?lng=113.9238&lat=22.4937&z=1050) · [大湾区海报](https://heroliss.github.io/china-house-price-map/gba_house_price_map_2026_04.html) · [项目介绍](https://heroliss.github.io/liss-works/projects/china-house-price-map/)

用同一张地图比较住宅挂牌价、新房参考价、估算月租和区域指标。可以从全国放大到小区，也可以直接搜索城市、区县、板块、地铁站或收录的小区。

## 读图

- **看价差**　图例的「智能」按可见样本拉开色阶，跨城市比较时切到「全国」。点色块筛选同一档，再点一次取消。
- **调色块**　打开「图层」单独设置小区填色不透明度，范围 0%–100%。可切换分档与渐变、换配色或隐藏周边估算。底色另有滑杆。
- **调标注**　打开「标注」选择类别、显示内容、字号和密度。地图会避让已显示的标注，密集处可放大或看侧栏列表。
- **选区域**　可组合预算和指标条件，收藏、对比或分享选中位置。小区和区域分别导出 CSV，包含筛选后的所有页。地图获得焦点后，方向键可平移，`+` / `-` 缩放，`R` 回到全国，`Esc` 关闭面板或返回结果。
- **核对来源**　「市均」表示沿用上级价格，「≈」表示估算。板块虚线是参考点附近的示意范围。小区轮廓、同名挂牌、成交记录是三件事，判断具体房源时请核对楼栋、分期、日期与来源。

默认从本站按需读取数据。道路底图、联网补充和自选 AI 会分别联系外部服务。详见[数据口径与隐私](docs/DATA.md)。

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
