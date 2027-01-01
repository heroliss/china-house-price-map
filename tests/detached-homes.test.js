const assert = require("node:assert/strict");
const { test } = require("node:test");
const { reviewPages } = require("../scripts/review-home-pages");
const { fangListing, collectOffers } = require("../scripts/lib/home-samples");
const { usageRecords } = require("../scripts/lib/market-areas");
const market = require("../src/market_math");

const project = usageRecords("sz").find(p => Object.hasOwn(p.sites, "青青山庄"));
const id = project.sites["青青山庄"];
const uses = new Map([["南山|青青山庄", { id, name: "青青山庄", reference: project.reference }]]);
const at = "2026-12-15T12:00:00Z", date = "2026-09-13";
const page = { name: "青青山庄", district: "南山", plate: "蛇口", building: "独栋",
  code: "sz", url: "https://m.fang.com/esf/sz/3_123456789.html",
  price: 139129, area: 323.44, rooms: 5, date, at };
const card = `<title>独栋别墅，深圳南山蛇口青青山庄二手房5室-房天下</title>
  4500万 总价 5室3厅4卫 户型 323.44㎡ 建筑面积 楼层 3层 咨询楼层 套内 322.44㎡
  咨询套内使用面积 楼型 独栋 朝向 南 装修 精装修 年代 2002 发布 2026-09-13
  小区 青青山庄(南山-蛇口)`;
const read = (html = card, entry = page) => reviewPages([entry], () => html).out.get("fang/sz.json")[0];

test("独栋项目挂牌按总价除以建筑面积，要求标题、楼型、日期及独立的地块核对", () => {
  const row = read();
  assert.equal(row.amount, Math.round(45000000 / 323.44));
  assert.equal(row.building, "独栋");
  assert.equal(row.total, 4500);
  const sample = { code: "sz", fang: [row], listings: [], apartments: [] };
  assert.throws(() => collectOffers(sample), /低层住宅/);
  assert.equal(collectOffers({ ...sample, uses }).get("南山|青青山庄").ask.value, 139129);
  assert.throws(() => collectOffers({ ...sample, uses, fang: [{ ...row, building: undefined }] }), /低层住宅/);
  assert.throws(() => fangListing({ ...row, amount: 139128 }, "sz"), /复算/);
  assert.throws(() => read(card, { ...page, building: undefined }));
  assert.throws(() => read(card.replaceAll(page.name, "待查小区"), { ...page, name: "待查小区" }));
  for (const wrong of [
    card.replace("独栋别墅", "普通住宅"), card.replace("独栋别墅", "法拍独栋"), card.replace("楼型 独栋", "楼型 联排"),
    card.replace("建筑面积", "套内面积"), card.replace("楼层 3层", "楼层 8层"), card.replace("发布", "入住"),
    card.replace("蛇口)", "后海)"), card.replace("5室-", "4室-"), card.replace("4500万", "4490万"),
    card.replace("咨询楼层", "单价 140000元/平米"), card.replace("小区 ", "周边新房 小区 "),
    card + " 发布 2026-09-15", card + " 小区 青青山庄(南山-蛇口)", card + " 房源已下架",
  ]) assert.throws(() => read(wrong));
});

test("别墅地块保留直接价格和住宅历史表，不作为周边普通住宅估价依据", () => {
  const home = { sk: "深圳|南山", name: page.name, ids: [id], usage: project.reference,
    saleGuide: { street: "南山", number: 1621, page: 38, value: 106000 },
    ...collectOffers({ code: "sz", uses, fang: [read()], listings: [], apartments: [] }).get("南山|青青山庄") };
  const doc = { schema: 1, code: "sz", city: "深圳", osm: "2026-12-01", homes: [home] };
  assert.ok(market.valid(doc, "sz", "深圳"));
  assert.equal(market.choose(home, null, "observed"), "ask");
  assert.equal(market.choose(home, null, "paired"), null);
  assert.equal(market.comparable(home), null);
  assert.equal(market.neighborhoodSample(home), null);
  const generic = { ...home, usage: undefined, name: "核对别墅", ask: { ...home.ask, count: 4 } };
  assert.equal(market.comparable(generic), null);
  assert.equal(market.neighborhoodSample(generic), null);
  assert.deepEqual(market.nearHomes([{ home: generic }], { sk: home.sk, norm: "普通住宅" }, () => .1), []);
  assert.ok(market.villaHome({ deal: { name: "龟山别墅" } }, "龟山花园"));
  assert.ok(!market.villaHome(null, "普通小区"));
  for (const change of [{ desktop: true }, { example: { ...home.ask.example, rooms: 2 } }]) {
    assert.ok(!market.valid({ ...doc, homes: [{ ...home, ask: { ...home.ask, ...change } }] }, "sz", "深圳"));
  }
  for (const usage of [{ ...project.reference, url: "https://example.com" },
    { ...project.reference, kind: "别墅地块", url: "https://www.openstreetmap.org/way/17" }]) {
    assert.ok(!market.valid({ ...doc, homes: [{ ...home, usage }] }, "sz", "深圳"));
  }
});

test("标题写宝安、导航写南山的旧挂牌不能复用，仍可单列同页的独立小区成交", () => {
  const raw = { code: "sz", name: "碧涛苑公寓", kind: "esf", district: "南山", zone: "蛇口",
    id: "8_1025361332", date: "2026-10-24", rooms: 3, area: 91.9, amount: 38085, total: 350,
    reviewed: true, desktop: true, tenureType: "商品房", dateBasis: "挂牌", refPrice: 62542,
    use: "二手住宅", observed: "2027-01-01T02:18:14Z" };
  const checks = new Map();
  const offers = collectOffers({ code: "sz", checks, fang: [raw], listings: [], apartments: [] });
  assert.equal(offers.size, 0);
  assert.deepEqual(checks.get("南山|碧涛苑公寓"), { salePlace: "2027-01-01" });
  const other = collectOffers({ code: "sz", checks, fang: [raw, { ...raw, id: "8_123456789" }], listings: [], apartments: [] });
  assert.equal(other.get("南山|碧涛苑公寓").ask.count, 1);
});

test("相邻的海琴苑和招商海琴花园不能借价，同项目编号的其他房源独立保留", () => {
  const raw = { code: "sz", name: "招商海琴花园", kind: "esf", district: "南山", zone: "蛇口",
    id: "8_1024642210", date: "2026-09-27", rooms: 3, area: 107.13, amount: 93345, total: 1000,
    reviewed: true, dateBasis: "发布", observed: at, use: "二手住宅" };
  const checks = new Map(), estateId = "2810004599";
  const sale = { ...raw, id: "3_100010001", rooms: 4, area: 134.9, amount: 66642, total: 899, zone: "后海", estateId };
  const other = { ...sale, id: "3_100010002", amount: 72593, area: 135, total: 980, zone: "蛇口" };
  const read = fang => collectOffers({ code: "sz", listings: [], apartments: [], fang, checks });
  const map = read([raw, sale, other]);
  assert.equal(map.get("南山|招商海琴花园").ask.count, 2);
  assert.ok(!map.has("南山|海琴苑"));
  assert.deepEqual(checks.get("南山|招商海琴花园"), { saleName: "2027-01-01" });
  assert.equal(read([{ ...raw, name: "海琴苑" }]).size, 0);
  assert.equal(read([sale, { ...other, estateId: "2810004598" }]).size, 0);
});
