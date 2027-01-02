# 中国房价地图

[打开全国地图](https://heroliss.github.io/china-house-price-map/) · [看深圳小区色块](https://heroliss.github.io/china-house-price-map/?lng=113.9238&lat=22.4937&z=1050) · [大湾区海报](https://heroliss.github.io/china-house-price-map/gba_house_price_map_2026_04.html) · [项目介绍](https://heroliss.github.io/liss-works/projects/china-house-price-map/)

从全国价格分布放大到一条街，查小区和公共设施，比较候选房源的价格、通勤和周边。先看数据依据，再看颜色。挂牌、网签、政府统计与估算分别展示，各自保留日期。

## 先找有价格依据的小区

知道名字时，直接打开「小区查价」。可查[深圳南山](https://heroliss.github.io/china-house-price-map/?lookup=sz&district=南山)、[近 90 天的两居整租](https://heroliss.github.io/china-house-price-map/?lookup=sz&district=南山&kind=rent&days=90&rooms=2&min=3)或[北京两居租赁签约](https://heroliss.github.io/china-house-price-map/?lookup=bj&kind=signed&rooms=2)。按样本数筛选、按价排序、导出明细或分享单个小区。房源写明的小区在地图上未必已有可核对的轮廓。「仅有名称」可查原始报价或成交依据，不计入地图覆盖率。

在[买租都有](https://heroliss.github.io/china-house-price-map/?lookup=sz&district=南山&kind=both)中逐行核对买卖单价与整租报价。选择[各 ≥3](https://heroliss.github.io/china-house-price-map/?lookup=sz&district=南山&kind=both&min=3)可排除只有一两条样本的小区。整租默认有日期，[未标日期的房源](https://heroliss.github.io/china-house-price-map/?lookup=sz&district=南山&kind=rent&undated=1)另查。

按面积比较时，可看[南山 60–90㎡ 的两居月租](https://heroliss.github.io/china-house-price-map/?lookup=sz&district=南山&kind=rent&rooms=2&band=1)或[同面积段的出售挂牌](https://heroliss.github.io/china-house-price-map/?lookup=sz&district=南山&kind=ask&band=1)。输入名称后，按 ↓ 进入结果，按 ↑ ↓ 查看明细，按 Page Up 或 Page Down 跨页，按 Enter 打开小区。

- **核对特殊项目**　从「常规目录」切到[城中村](https://heroliss.github.io/china-house-price-map/?lookup=sz&review=village)、[保障项目](https://heroliss.github.io/china-house-price-map/?lookup=sz&review=program)或[项目核查](https://heroliss.github.io/china-house-price-map/?lookup=sz&review=usage)。按房号核实用途和交易条件。平台报价不能替代项目公告。
- **对照官方历史表**　打开[深圳南山 2022 年参考租金](https://heroliss.github.io/china-house-price-map/?history=sz-rent-2022&district=南山)，或点「小区查价 → 官方历史表」。可查四市六份资料，按原表名称、街道和区域筛选。历年参考值不计入当前房价和租金。
- **查项目资料**　在「小区查价」里点「项目资料」，可按项目、区县和类型筛选。试查[深圳南山的专项住房](https://heroliss.github.io/china-house-price-map/?lookup=sz&kind=notice&review=program&district=南山)。配租条件、运营均价、用途说明和城中村旧表各有适用范围，不能当作整套房屋的市场租金。

在「图层 → 各城小区样本」查看分城市的专项采样情况。「季度成交」按成交时段和面积分组。「挂牌 90 天」和「挂牌 30 天」显示有近期报价的小区数。点表头可排序，点带下划线的数字会按同样条件打开示例街区。不同城市的采样范围不同。下面以深圳南山同一视野为例。

| 想看什么 | 怎么读 |
| --- | --- |
| [成交至少 3 笔](https://heroliss.github.io/china-house-price-map/?lng=113.9238&lat=22.4937&z=1050&metric=resale&evidence=deals3) | 单一来源的公开成交中位数。多平台可能记录同一次交易，各渠道分列 |
| [2026 年四季度成交](https://heroliss.github.io/china-house-price-map/?lng=113.9238&lat=22.4937&z=1050&metric=resale&evidence=deals&quarter=2026Q4) · [至少 3 笔](https://heroliss.github.io/china-house-price-map/?lng=113.9238&lat=22.4937&z=1050&metric=resale&evidence=deals3&quarter=2026Q4) | 在「成交」中切换时段。逐笔记录按签约日期筛选，深圳经纪成交使用这个季度的独立汇总。可叠加面积筛选，来源未分档时只计入不限面积 |
| [60–90 ㎡成交](https://heroliss.github.io/china-house-price-map/?lng=113.9238&lat=22.4937&z=1050&metric=resale&evidence=deals&saleBand=1) | 只比较有实际面积或对应分组的成交。含 60 ㎡，不含 90 ㎡。逐套挂牌也可按面积筛选 |
| [近 90 天出售挂牌](https://heroliss.github.io/china-house-price-map/?lng=113.9238&lat=22.4937&z=1050&metric=resale&evidence=verified&days=90) · [至少 3 条](https://heroliss.github.io/china-house-price-map/?lng=113.9238&lat=22.4937&z=1050&metric=resale&evidence=verified3&days=90) | 按各小区核对日回看，在所选日期和面积内重新计数。房源可能已撤下 |
| [60–90 ㎡ 两居整租](https://heroliss.github.io/china-house-price-map/?lng=113.9238&lat=22.4937&z=1050&metric=estRent&layout=two&evidence=layout&dated=1&days=90&rentBand=1) | 有面积和日期的同室数整套月租，60 ㎡ 含、90 ㎡ 不含。多套取中位数 |
| [明确标为合租的单间](https://heroliss.github.io/china-house-price-map/?lng=113.9238&lat=22.4937&z=1050&metric=estRent&layout=room&evidence=layout) | 按每间月租比较。先看主卧、次卧和总室数，再核实房间面积、公共空间及附加费用 |
| [买租同看](https://heroliss.github.io/china-house-price-map/?lng=113.9238&lat=22.4937&z=1050&metric=resale&evidence=paired) · [各至少 3 条](https://heroliss.github.io/china-house-price-map/?lng=113.9238&lat=22.4937&z=1050&metric=resale&evidence=paired3) | 同一小区的成交或逐套出售挂牌，以及实标面积和日期的整租挂牌。可按整租单价排序，两组记录可能来自不同房源 |

放大后，小区价格旁的“成交”“挂牌”“参考”表示该数值的来源。列表沿用地图标签的颜色，只有 1–2 条记录的标签带虚线框。一至四居按整套月租比较，合租按间计，“折算”表示用整租单价换算，“无日期”表示房源未标日期。选中小地块时，标签会尽量移到附近空位并用短线指回地块。空间不够时默认省略角标，“标注 → 小区依据”可改为常显或隐藏。

**同区相近名称**　比如[海印长城一期](https://heroliss.github.io/china-house-price-map/?region=深圳市%7C南山区&lng=113.931331&lat=22.517429&z=1420&osm=489130774)的详情会列出[未注明分期的海印长城](https://heroliss.github.io/china-house-price-map/?lookup=sz&district=南山&project=海印长城)。可以单独查原记录。未确认范围的价格不计入当前地块。

**只看原租金**　选[同室数整租](https://heroliss.github.io/china-house-price-map/?lng=113.9238&lat=22.4937&z=1050&metric=estRent&layout=two&evidence=layout&dated=1)，可以按面积段缩小范围。点选地块后，在「按挂牌户型看地图」中切换有整套报价的户型，保留地块和已选时段、面积段及最低条数。综合视图优先使用有日期的报价。

**看懂折算**　需要折算时，如果目标面积超过整组最大面积的两倍，或不足最小面积的一半，就只保留原报价。点「待核对」可查看。切到「挂牌折算」仍能比较按相同面积换算的金额。

在深圳二手价地图可按小区或街道查「2021 年二手住房参考价」，点小区查看当年的街道、表格序号和原页。官方历史参考在独立目录中展示，不影响现价、筛选或估算。

我爱我家的小区页和地铁周边列表都可能收录同一套房，同一条挂牌只计一次。在售报价取页面标注日期，明确标注整租的房源取发布日。详情和导出表区分两类列表。「各城小区样本」表格下方另有租赁签约目录，按小区和室数查询、导出。未区分整租或合租的签约金额不参与整租填色。

点「覆盖明细」查看填色依据。地图逐块统计，列表按小区去重。点「估算」「待核对」「仅平台参考」或租金视图中的「未标日期」，可逐块查看缺什么、还能查到什么。点「成交或逐套挂牌」或「有日期的挂牌」可直接筛选小区。

部分小区还可查[历史月均走势](https://heroliss.github.io/china-house-price-map/?region=深圳市%7C南山区&lng=113.930489&lat=22.491318&z=1050&osm=1498957232)。请看月表末期。历史均价在详情、对比和 CSV 中单列，不改变当前填色或估算。

地方租金参考单列。比如[江门雅景花园](https://heroliss.github.io/china-house-price-map/?lng=113.092466&lat=22.596205&z=1050&metric=estRent&layout=two&region=江门市%7C蓬江区&osm=685402163)可对照步梯房、电梯房的公布值和原表。公布值不参与逐套报价统计。

## 从一次看房开始

1. [打开深圳南山](https://heroliss.github.io/china-house-price-map/?lng=113.9238&lat=22.4937&z=1050)，或搜「深圳世界之窗站」。点站名可切换线路、沿线换站，按**这一站**的距离筛小区。要找任一地铁口，改用「选房周边」。「各类最近」会分别列出距地图中心最近的地铁站、出入口、公交站等，切到「按距离」可看最近五处。手机面板显示不全时，点「看最近」直接跳到列表。
2. [试试同时靠近地铁口和菜市场](https://heroliss.github.io/china-house-price-map/?lng=113.9238&lat=22.4937&z=1050&near=exit.800~market.1200)。最多叠加四个条件，也可排除过近的高速、铁路或工业用地。在周边面板点「分享视野」可复制中心位置、距离条件和分档，无需先选中小区。距离按直线计算，漏标的设施无法排除。附近有厂区只能作为实地核查的线索。
3. 打开[半岛城邦一期](https://heroliss.github.io/china-house-price-map/?lng=113.931789&lat=22.478829&z=1320&region=深圳市%7C南山区&osm=360733681)，展开「附近成交与挂牌」。同区直线 2 公里内可按距离或价格排序，分开看成交和挂牌。切到[两居整租](https://heroliss.github.io/china-house-price-map/?lng=113.931789&lat=22.478829&z=1320&region=深圳市%7C南山区&osm=360733681&metric=estRent&layout=two&evidence=layout&dated=1)则只比标有日期的两居月租。
4. 在小区详情点「加入小区对比」，可并排看四处的价格、月供、租金与两公里内的配套。没找到小区时用「选点」，可填自己的报价。列表导出 CSV 会包含筛选后的所有页。
5. 查看区域详情中的统计来源。例如[东莞镇街网签](https://heroliss.github.io/china-house-price-map/?region=东莞市%7C东城街道&province=广东&metric=resale)、[深圳历史租金](https://heroliss.github.io/china-house-price-map/?region=深圳市%7C南山区&province=广东&metric=estRent&layout=two)和[香港居屋屋苑](https://heroliss.github.io/china-house-price-map/?estate=hk.1321347387436)。统计价的房源范围、货币与面积口径可能不同。

## 读图与操作

- **核对整租原价**　例如[南山碧涛苑公寓的两居](https://heroliss.github.io/china-house-price-map/?lookup=sz&district=南山&kind=rent&rooms=2&band=1&project=碧涛苑公寓)。同室数只有两条时，可逐套打开原页，比较面积、月租与日期。调整面积或时段后，示例和导出跟着筛选条件变化。
- **核对挂牌差价**　同组只有两套时，可以查看两套原价。样本更多时，详情补充最低和最高单价对应的原页。单价较低的一套，总价未必较低。
- **公示挂牌怎么看**　南京、宁波、[苏州](https://heroliss.github.io/china-house-price-map/?lookup=suzhou&kind=ask&district=吴中&project=太湖论坛城)的公示房源按挂牌方报价显示。点房源可核对总价、面积、挂牌日和核对日。苏州部分房源没有室数。宁波部分出售页还列出同类成交示例，未标交易日的例子只供对照，不进入地图成交统计。
- **怎么查苏州工业园区**　[选择工业园区](https://heroliss.github.io/china-house-price-map/?lookup=suzhou&district=工业园区)可同时查询列入虎丘、吴中和区县待核的园区项目。在详情中点「核对街道」或「核对地块」查看依据。区界有冲突的项目只保留名称和原始样本。
- **上海整租公示**　在[房管局公示整租](https://heroliss.github.io/china-house-price-map/?lookup=sh&kind=rent&mandate=1)中按区县、室数和面积段查原价、原页与委托期限。仅表示核对时在委托或经营合同期内。挂牌日不明，不计入近 30 天、近 90 天和「买租都有」。
- **哪里有数据**　综合视图显示地块样本总数。点「成交或逐套挂牌」可排除只有平台参考价的地块，月租图点「有日期的挂牌」可排除未标日期的记录。列表会合并同一小区的重复地块。放大后打开「数据覆盖」。在「地图取值」里看当前用的是成交、挂牌、平台参考还是估算。切到月租后可区分同室月租、单价折算和未标日期的挂牌。
- **哪里缺数据**　切到[买租覆盖](https://heroliss.github.io/china-house-price-map/?lng=113.9238&lat=22.4937&z=1050&coverage=pairs)，可直接找只缺买卖、只缺整租或两边都缺的地块。点图例突出一类，再点恢复。图例里的「分享」保留视野、分色依据和[突出类别](https://heroliss.github.io/china-house-price-map/?lng=113.9238&lat=22.4937&z=1050&coverage=pairs&highlight=paired)。比例按视野内已显示的具名住宅地块计算，一个小区可能有多块地。空白处也可能缺边界。
- **如何比较**　「≈」表示估算或按等效面积折算，「市均」等字样表示沿用上级价。点图例色块筛选，再点取消。「色阶稳定度」默认 60%，短距离平移保留原分档，0% 随当前视野变化。远距离比较可锁定当前分档或切到全国统一色阶。
- **如何调显示**　「图层」可调小区填色不透明度、分档与渐变、配色、估算和底色。「标注」可调类别、内容、字号和密度。标注太密时可放大或查看列表。
- **如何认图标**　「选房周边 → 交通」里，紫色圆形 M 是地铁站，蓝色方形车头是公交站，绿色菱形箭头是地铁口。在图例点一种图标即可单看。可在「选房周边」或「标注」单独调节图标大小。街区里名称太密时，点「只看图标」隐藏周边名称，仍可点开查看。用「分享视野」发送[交通图例](https://heroliss.github.io/china-house-price-map/?lng=113.9238&lat=22.4937&z=1050&nearby=transit)或[只看地铁站](https://heroliss.github.io/china-house-price-map/?lng=113.9238&lat=22.4937&z=1050&nearby=transit.subway)的链接。
- **如何同时看几类周边**　打开「选房周边 → 组合」就能[同时看地铁口、地铁站和公园](https://heroliss.github.io/china-house-price-map/?lng=113.9238&lat=22.4937&z=1050&nearby=mix.exit.subway.park)。可以套用通勤、亲子等组合，再按类别全选或移除。点图例中的一类可单看，再点恢复组合。改变图标不会改动已设的距离条件。
- **从车站找出入口**　搜索「深圳海上世界站」，在车站卡片点「地铁口」。可按方向和距离查看站点周围 300 米内已收录的出入口。点一个入口会放大到该位置，点「返回车站」可回到原线路和缩放级别。出入口可能属于邻站，请核实开放时间、过街方式和无障碍通道。
- **如何保存**　「导出图片」保留当前图例、突出显示的类别和核对日期，省略第三方道路底图、自选点和自选通勤圈。分享前检查画面中的位置和报价。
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
- [小区数据维护](docs/HOME_DATA.md)　含公开来源、离线导入、分期核对与回测
- [仓库协作指南](AGENTS.md) 与 [地图验收技能](.agents/skills/atlas-qa/SKILL.md)

公开地块和周边地点来自 [© OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)，由 [Geofabrik](https://download.geofabrik.de/asia/china.html) 提供提取文件。派生地理数据遵循 [ODbL 1.0](data/osm/LICENSE.md)。
