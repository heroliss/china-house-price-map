const { test } = require("node:test");
const assert = require("node:assert/strict");
const { reviewPages } = require("../scripts/review-home-pages");
const { stationLeases, stationSales } = require("../scripts/lib/station-offers");
const { collectOffers } = require("../scripts/lib/home-samples");
const { agencySaleLink, agencyRentalLink, agencyPlaceLink, valid } = require("../src/market_math");

const source = {
  code: "hz", station: "盈丰路", at: "2026-12-10T11:00:00+08:00",
  url: "https://hz.5i5j.com/zufang/subway/ss2371/a3f1f3r2w2/",
};
const title = "<title>杭州盈丰路70-90㎡二室业主直租租房-杭州小区房源-房屋出租-房租价格-我爱我家</title>";
const card = `<h2>整租·钱江世纪城·核对花园·2室</h2>
  2 室 1 厅 · 70㎡ · 南 · 高楼层/12层 · 精装
  钱江世纪城 核对花园 · 距离地铁博览中心站1112米
  0 人关注 · 近30天带看3 次 · 2026-11-13发布 3500元/月 出租方式：整租`;
function page(html = title + card, row = source) {
  const { out } = reviewPages([row], file => {
    assert.equal(file, "hz-5i5j-subway-ss2371-a3f1f3r2w2.html");
    return html;
  });
  return out.get("agency-stations/hz.json")[0];
}

test("地铁检索页重复核对小区、板块、室数和租法，排除推荐内容及重复卡片", () => {
  const doc = page(title + card + card + "猜你喜欢" + card.replace("3500", "3700"));
  assert.deepEqual(doc.rows, [["钱江世纪城", "核对花园", "博览中心站", 1112, "2026-11-13", 2, 70, 3500]]);
  for (const text of [
    card.replace("花园", "花园二期"), card.replace("2 室", "3 室"), card.replace("出租方式：整租", "出租方式：合租"),
    card.replace("1112米", "未知"), card.replace("3500", "***"), card.replace("2026-11-13", "2026-12-13"),
    card.replace("钱江世纪城 核对", "其他板块 核对"), card + " 已下架",
  ]) assert.throws(() => page(title + text));
  assert.throws(() => page(title.replace("盈丰路", "博览中心") + card));
  assert.throws(() => page(title + card, { ...source, code: "sh" }));
  for (const id of ["subway/ss12/../a3", "subway/ss2371/x2", "subway/ss2371/a3?x", "subway/ss00/r1", "subway/sl2"]) {
    assert.equal(agencyRentalLink("hz", { id }), "");
  }
});

const place = { sk: "杭州|萧山", norm: "核对花园", points: [{ row: [12024000, 3022200, "核对花园", 240] }] };
const stops = new Map([["盈丰路", [[12023100, 3022600]]], ["博览中心", [[12024000, 3023200]]]]);
const join = (homes = [place], stations = stops, pages = [page()]) => stationLeases("hz", pages, homes, stations);

test("按原始经纬度核对检索站和房源卡片所列站，区县取自唯一住宅轮廓", () => {
  const right = join();
  assert.equal(right.length, 1);
  assert.equal(right[0].district, "萧山");
  assert.equal(agencyRentalLink("hz", right[0].item), source.url);
  assert.equal(join([place, { ...place, sk: "杭州|上城" }]).length, 0);
  assert.equal(join([{ ...place, points: [...place.points, ...place.points] }]).length, 0);
  assert.equal(join([place], new Map()).length, 0);
  assert.equal(join([place], new Map(stops).set("盈丰路", [[12026500, 3023200]])).length, 0);
  assert.equal(join([place], new Map(stops).set("博览中心", [[12024000, 3025600]])).length, 0);
  assert.equal(join([place], new Map(stops).set("博览中心", [[12024000, 3022200]])).length, 0);
  assert.throws(() => join([place], stops, [page(), page()]), /异常/);
});

test("车站多次检索与小区页的相同租金只计一次，板块冲突不串到其他小区", () => {
  const stationRows = join();
  const options = { code: "hz", stationRows, listings: [], apartments: [] };
  const lookup = patch => collectOffers({ ...options, ...patch }).get("萧山|核对花园");
  const home = lookup();
  assert.equal(home.rent.count, 1);
  assert.equal(home.rent.byStation, 1);
  assert.equal(home.layouts.two.byStation, 1);
  assert.equal(home.layouts.two.value, 3500);
  assert.equal(valid({ code: "hz", city: "杭州", schema: 1, osm: "2026-12-09",
    homes: [{ name: "核对花园", sk: place.sk, ids: [240], ...home }] }, "hz", "杭州"), true);
  const numeric = { code: "hz", district: "萧山", name: "核对花园", zone: "钱江世纪城",
    id: "73652", option: "", at: source.at, rows: [["2026-11-13", 2, 70, 3500]] };
  assert.equal(lookup({ agencyRentals: [numeric] }).rent.count, 1);
  const another = { ...numeric, rows: [["2026-09-10", 2, 95, 4000]] };
  const mixed = lookup({ agencyRentals: [another] });
  const check = item => valid({ code: "hz", city: "杭州", schema: 1, osm: "2026-12-09",
    homes: [{ name: "核对花园", sk: place.sk, ids: [240], ...item }] }, "hz", "杭州");
  assert.equal(mixed.layouts.two.count, 2);
  assert.equal(mixed.layouts.two.byStation, 1);
  assert.deepEqual(mixed.layouts.two.bands.map(b => b.byStation), [1, 0]);
  assert.ok(check(mixed));
  for (const n of [0, undefined, 2, 3]) {
    const altered = structuredClone(mixed);
    altered.layouts.two.byStation = n;
    assert.equal(check(altered), false);
  }
  const removed = structuredClone(home);
  delete removed.rent.byStation;
  assert.equal(check(removed), false);
  delete removed.layouts.two.byStation;
  assert.ok(check(removed)); // 历史分片可对照，但不允许作为新版发布。
  const wrong = structuredClone(mixed);
  wrong.layouts.two.bands[1].byStation = 1;
  assert.equal(check(wrong), false);
  assert.equal(lookup({ agencyRentals: [{ ...numeric, zone: "其他区位" }] }).rent.example.id, numeric.id);
  assert.equal(lookup({ stationRows: [...stationRows, { ...stationRows[0], zone: "其他区位" }] }), undefined);
  assert.equal(lookup({ excluded: new Set(["萧山|核对花园"]) }), undefined);
});

const capital = { sk: "北京|朝阳", norm: "核对花园", points: [{ row: [11645800, 4000000, "核对花园", 80] }] };
const nearby = new Map([["望京", [[11645900, 4000080]]]]);
const bjLease = { ...source, code: "bj", station: "望京", url: "https://bj.5i5j.com/zufang/subway/ss374/c1d1o8u1/" };
const bjAsk = { ...bjLease, url: "https://bj.5i5j.com/ershoufang/subway/ss374/g3q1r2/" };
const whole = "<title>北京望京租房-北京小区房源-房屋出租-房租价格-我爱我家</title>" +
  card.replaceAll("钱江世纪城", "望京").replace(" · 距离地铁博览中心站1112米", "");
const forSale = `<title>望京普通住宅二手房_北京15号线望京二手房房源|出售信息价格_我爱我家</title>
  <h2>望京二手房</h2> 共找到3套二手房房源 默认排序 总价 单价 面积 最新发布
  <h3>望京·核对花园·两居</h3>
  2室1厅1卫 · 80 平米 · 南 · 底层/6层 · 精装 · 约2002年建成
  望京 核对花园 · 四环至五环
  1 人关注 · 近30天带看3 次 · 2026-11-15 400万 50000元/m²`;
const stationFixture = (source, html, sale = false) => {
  const { out } = reviewPages([source], () => html);
  return out.get((sale ? "agency-station-sales/" : "agency-stations/") + "bj.json");
};

test("北京无卡片距离的整租要求独立商圈、唯一同名住宅及近站，部分缺字段不降级", () => {
  const pages = stationFixture(bjLease, whole);
  const rows = stationLeases("bj", pages, [capital], nearby);
  assert.equal(rows.length, 1);
  assert.equal(agencyRentalLink("bj", rows[0].item), bjLease.url);
  assert.equal(stationLeases("bj", pages, [{ ...capital, sk: "北京|海淀" }], nearby).length, 0);
  assert.equal(stationLeases("bj", pages, [capital, capital], nearby).length, 0);
  assert.equal(stationLeases("bj", pages, [capital], new Map([["望京", [[11645800, 4001100]]]])).length, 0);
  assert.equal(stationLeases("bj", pages, [capital], new Map()).length, 0);
  const other = stationFixture(bjLease, whole.replaceAll("望京·核对", "其他·核对").replace("望京 核对", "其他 核对"));
  assert.equal(stationLeases("bj", other, [capital], nearby).length, 0);
  assert.throws(() => stationFixture(bjLease, whole.replace("出租方式：整租", "出租方式：合租")));
  const bad = structuredClone(pages);
  bad[0].rows[0][3] = 23;
  assert.throws(() => stationLeases("bj", bad, [capital], nearby));
  assert.throws(() => page(title + card.replace(" · 距离地铁博览中心站1112米", "")));
});

test("地铁周边出售页核对站名、总价和单价，租售互斥且一套只计一次", () => {
  const pages = stationFixture(bjAsk, forSale, true);
  const stationSalesOnly = stationSales("bj", pages, [capital], nearby);
  assert.equal(stationSalesOnly.length, 1);
  const q = stationSalesOnly[0].item;
  assert.equal(agencySaleLink("bj", q), bjAsk.url);
  assert.equal(agencyRentalLink("bj", q), "");
  assert.equal(agencyPlaceLink("bj", { section: "ershoufang", id: q.id }), "");
  assert.throws(() => stationLeases("bj", pages, [capital], nearby));
  const leasePages = stationFixture(bjLease, whole);
  assert.throws(() => stationSales("bj", leasePages, [capital], nearby));
  assert.equal(stationSales("bj", pages, [{ ...capital, sk: "北京|昌平" }], nearby).length, 0);
  for (const bad of [
    forSale.replace("400万", "480万"), forSale.replace("2室1厅", "3室1厅"),
    forSale.replace("2026-11-15", "20天以前"), forSale.replace("望京普通", "阜成门普通"),
    forSale.replace("号线望京", "号线西苑"), forSale.replace("普通住宅", "写字楼"), forSale + " 已下架",
  ]) assert.throws(() => stationFixture(bjAsk, bad, true));
  const data = { code: "bj", stationSales: [...stationSalesOnly, ...stationSalesOnly], apartments: [], listings: [] };
  const ask = [...collectOffers(data).values()][0].ask;
  assert.equal(ask.count, 1);
  assert.equal(ask.byStation, 1);
  assert.equal(ask.value, 50000);
  assert.equal(agencySaleLink("bj", ask), bjAsk.url);
  const testDoc = q => valid({ schema: 1, city: "北京", code: "bj", osm: "2026-12-08",
    homes: [{ sk: capital.sk, name: capital.norm, ids: [80], ask: q }] }, "bj", "北京");
  assert.ok(testDoc(ask));
  assert.equal(testDoc({ ...ask, byStation: undefined }), false);
  assert.equal(testDoc({ ...ask, byStation: 2 }), false);
  assert.equal(testDoc({ ...ask, id: "subway/ss374/g3q1r2" }), false);
  const repeated = { code: "bj", district: "朝阳", zone: "望京", name: capital.norm, id: "88882",
    option: "", at: source.at, rows: [["2026-11-15", 2, 80, 50000, 400]] };
  const offers = [...collectOffers({ ...data, agencySales: [repeated] }).values()][0];
  assert.equal(offers.ask.count, 1);
  assert.equal(offers.ask.byStation, undefined);
  assert.throws(() => collectOffers({ ...data, stationSales: [], stationRows: stationSalesOnly }));
});

test("天津无套数的站点出售列表只收明确私产，拒绝混入公产和相似房源", () => {
  const sale = { ...source, code: "tj", station: "营口道", url: "https://tj.5i5j.com/ershoufang/subway/ss1265/q1v2/" };
  const result = `<title>营口道普通住宅二手房_天津地铁3号线营口道二手房房源|出售信息价格_我爱我家</title>
    <h1>营口道普通住宅二手房</h1> 默认排序 总价 单价 面积 最新发布 小图 大图
    <h3>核对住宅 私产两居</h3>
    2室1厅1卫 · 55.83 平米 · 南北 · 低楼层/6层 · 简装 · 约1989年建成
    新兴街 三友里 · 中环以内 · 距西康路地铁站-B口375米（步行）
    0 人关注 · 近30天带看5 次 · 2026-08-31 218万 39047元/m²`;
  const read = html => reviewPages([sale], () => html).out.get("agency-station-sales/tj.json");
  const pages = read(result + "<h2>为你推荐二手房</h2>" + result.replace("三友里", "相似住宅"));
  assert.deepEqual(pages[0].rows, [["新兴街", "三友里", "2026-08-31", 2, 55.83, 39047, 218]]);
  const home = { sk: "天津|和平", norm: "三友里", points: [{ row: [11719000, 3912000, "三友里", 90] }] };
  const stops = new Map([["营口道", [[11719400, 3912090]]]]);
  assert.equal(stationSales("tj", pages, [home], stops).length, 1);
  assert.equal(stationSales("tj", pages, [{ ...home, sk: "天津|河北" }], stops).length, 0);
  assert.equal(stationSales("tj", pages, [home], new Map([["营口道", [[11719000, 3914000]]]])).length, 0);
  for (const bad of [
    ...["", "公产", "企业产", "商品房 非私产", "私产 回迁", "公有住房", "使用权", "40年产权 商品房", "公产变更私产"]
      .map(value => result.replace("私产", value)),
    result.replace("小图 大图", ""), result.replace("218万", "219万"), result.replace("2026-08-31", "昨天"),
    result.replace("<h1>营口道", "<h1>下瓦房"), result.replace("最新发布", "最新发布 共找到2套"),
    result.replace("<h1>", "共找到1套<h1>"), result + result,
  ]) assert.throws(() => read(bad));
});

test("站点挂牌兼容有套数的一级标题，检索名、排序和唯一结果区必须一致", () => {
  const sale = { ...source, code: "nanjing", station: "迈皋桥", url: "https://nj.5i5j.com/ershoufang/subway/ss823/" };
  const body = forSale.replace("北京15", "南京地铁1").replaceAll("望京", "迈皋桥").replaceAll("h2>", "h1>");
  const read = html => reviewPages([sale], () => html).out.get("agency-station-sales/nanjing.json")[0];
  const expected = [["迈皋桥", "核对花园", "2026-11-15", 2, 80, 50000, 400]];
  assert.deepEqual(read(body).rows, expected);
  assert.deepEqual(read(body.replace("<h1>迈皋桥", "<h1>迈皋桥普通住宅")).rows, expected);
  for (const invalid of [
    body.replace("<h1>迈皋桥", "<h1>另一站"), body + body, body.replace("共找到3套", ""),
    body.replace("默认排序 总价", "总价"), body.replace("最新发布", "最新发布 为您推荐"),
    body.replace("2026-11-15", "3个月前发布"), body.replace("迈皋桥普通", "另一区普通"),
  ]) assert.throws(() => read(invalid));
});

test("站点整租推荐区的明确报价也不能移到主列表", () => {
  for (const header of ["为您推荐", "相似房源", "没有找到符合条件"]) {
    assert.throws(() => page(title + header + card));
    assert.equal(page(title + card + header + card.replace("3500", "4200")).rows.length, 1);
  }
});
