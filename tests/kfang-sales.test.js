const { test } = require("node:test");
const assert = require("node:assert/strict");
const { reviewPages } = require("../scripts/review-home-pages");
const { collectOffers, districtKey } = require("../scripts/lib/home-samples");
const { assertPublicFields, offerReferences } = require("../scripts/lib/verify-home-markets");
const { kfangSaleLink, xflSaleCount, valid, forSaleBand, forWindow } = require("../src/market_math");

const entry = {
  code: "sz", name: "样本花园", district: "南山区", plate: "蛇口", url: "https://m.kfang.com/sz/ershoufang/6669103.html",
  detail: "https://m.kfang.com/sz/ershoufang/info/6669103", date: "2026-12-05", at: "2027-01-01T06:08:00Z",
  price: 60400, total: 528, rooms: 3, area: 87.4,
};
const title = "<title>「深圳样本花园二手房」样本花园 南向三室-3室2厅87平米二手房出售信息-深圳看房网</title>";
const estate = "https://m.kfang.com/sz/xiaoqu/112546.html";
const main = title + `<h1>样本花园 南向三室</h1>528 万 售价 3室2厅 户型 87.4 ㎡ 面积 单价 60400元/㎡
  朝向 朝南北 装修 简装 用途 住宅 楼层 中层（共7层）
  <a href="${estate}">小区 样本花园</a>
  <a href="${entry.detail}">查看更多房源信息</a>
  小区概况 进入小区 小区均价 69258元/㎡
  <a href="${estate}">小区手册 样本花园 南山区 · 蛇口 / 1997 年建</a>`;
const detail = title + "样本花园 3室2厅 基本信息 房屋户型 3室2厅1卫 所在楼层 中层（共7层） 建筑面积 87.4㎡ 套内面积 暂无数据 " +
  "交易信息 挂牌时间 2026.12.05 房屋用途 住宅 房屋年限 满5年 温馨提示：仅供参考";
const take = (first = main, second = detail, row = entry) => reviewPages([row], file => ({
  "sz-kfang-6669103.html": first, "sz-kfang-6669103-info.html": second,
})[file]).out.get("kfang-sales/sz.json")[0];
const page = take();
const collect = (kfang, fang = []) => collectOffers({ code: "sz", listings: [], apartments: [], fang, kfang });
const data = h => ({ schema: 1, city: "深圳", code: "sz", osm: "2026-12-29",
  homes: [{ sk: "深圳|南山", name: entry.name, ids: [49], ...h }] });

test("看房网用同一挂牌编号核对单价、总价和小区，再从交易信息页核对日期与住宅用途", () => {
  assert.equal(page.amount, entry.price);
  assert.equal(page.estate, "112546");
  assert.equal(page.date, entry.date);
  assert.deepEqual(take(main + "<script>房源已下架</script>", detail + "<!-- 已售出 -->"), page);
  for (const other of [
    main.replace("528 万", "530 万"), main.replace("3室2厅 户型", "2室2厅 户型"),
    main.replace("用途 住宅", "用途 商住"), main.replace("小区 样本花园", "小区 样本花园二期"),
    main.replace("南山区", "福田区"), main.replace("112546", "112549"), main.replace("6669103", "6669102"),
    main.replace("528 万 售价", "已售出"), main.replace("南向三室", "司法拍卖"),
  ]) assert.throws(() => take(other));
  for (const other of [
    detail.replace("2026.12.05", "2027.01.02"), detail.replace("2026.12.05", "2025.12.05"),
    detail.replace("2026.12.05", "2026.02.30"), detail.replace("住宅", "商住"),
    detail.replace("房屋户型 3", "房屋户型 2"), detail.replace("87.4㎡", "87㎡"),
    detail.replace("南向三室", "朝南"), detail.replace("挂牌时间", "更新时间"),
  ]) assert.throws(() => take(main, other));
  assert.throws(() => take(main, detail, { ...entry, detail: entry.detail.replace("66691", "66692") }));
  assert.throws(() => take(main, detail, { ...entry, code: "hz" }));
});

test("看房网按城市区分惠州和杭州，明细链接只允许来源匹配的原始编号", () => {
  assert.equal(districtKey("东区街道", "zs"), "东区");
  assert.equal(districtKey("古镇", "zs"), "古镇");
  assert.equal(districtKey("古镇镇", "zs"), "古镇");
  assert.equal(districtKey("虎门镇", "dg"), "虎门");
  assert.equal(districtKey("东城街道", "dg"), "东城");
  assert.equal(districtKey("惠东县", "huizhou"), "惠东");
  assert.equal(districtKey("虎门镇", "gz"), "虎门镇");
  const q = { source: "kfang", id: "6669103" };
  assert.equal(kfangSaleLink("sz", q), entry.url);
  assert.equal(kfangSaleLink("sz", q, true), entry.detail);
  assert.equal(kfangSaleLink("huizhou", q), entry.url.replace("/sz/", "/hz/"));
  assert.equal(kfangSaleLink("hz", q), entry.url.replace("/sz/", "/ha/"));
  for (const code of ["bj", "ha", "constructor"]) assert.equal(kfangSaleLink(code, q), "");
  for (const id of [123456, "123", "123456/123", "6669103?a=1", null]) assert.equal(kfangSaleLink("sz", { ...q, id }), "");
  assert.equal(kfangSaleLink("sz", { ...q, source: "fang" }), "");
});

test("不同项目编号、区位冲突和来源计数错误不得混入买卖样本，逐套挂牌跨站去重", () => {
  const second = { ...page, id: "6677712", rooms: 4, area: 110, amount: 60000, total: 660, date: "2026-07-12" };
  assert.equal(collect([page, { ...second, zone: "后海" }]).size, 0);
  assert.equal(collect([page, { ...second, estate: "112556" }]).size, 0);
  assert.equal(collect([page, { ...second, district: "福田区" }]).size, 0);
  assert.equal(collect([{ ...page, date: "2025-12-01" }]).size, 0);
  assert.throws(() => collect([page, page]));
  for (const patch of [{ amount: 61400 }, { detail: false }, { use: "办公" }]) assert.throws(() => collect([{ ...page, ...patch }]));
  const fang = { ...page, district: "南山", id: "8_1029123456", kind: "esf", reviewed: true, amount: 60412,
    observed: page.at, use: "二手住宅", dateBasis: "发布", date: "2026-12-01" };
  const h = collect([page, second], [fang]).get("南山|样本花园");
  const doc = data(h);
  assertPublicFields(doc);
  const check = () => valid(doc, "sz", "深圳");
  assert.ok(check());
  assert.equal(h.ask.count, 2);
  assert.equal(h.ask.kfang, 2);
  assert.equal(h.ask.source, "kfang");
  assert.deepEqual(h.ask.example, { area: 110, rooms: 4, amount: 60000, date: "2026-07-12", total: 660 });
  assert.notEqual(h.ask.example.amount, h.ask.value);
  assert.notEqual(h.ask.example.area, h.ask.medianArea);
  const sample = h.ask.example;
  for (const change of [{ total: 560 }, { rooms: 0 }, { amount: 59000 }, { area: 100 }, { date: "2026-05-02" }]) {
    h.ask.example = { ...sample, ...change };
    assert.equal(check(), false);
  }
  h.ask.example = sample;
  assert.ok(check());
  assert.equal(xflSaleCount(h.ask), 0);
  assert.equal(h.xfl, undefined);
  assert.equal(forSaleBand(h, 1).ask.id, page.id);
  assert.equal(forWindow(h, 90, "ask").ask.kfang, 1);
  const mixed = collect([second], [fang]).get("南山|样本花园");
  assert.equal(mixed.ask.kfang, 1);
  assert.equal(mixed.ask.fang, 1);
  assert.ok(valid(data(mixed), "sz", "深圳"));
  assert.deepEqual(offerReferences(mixed, "sz", "2027-01-01"), new Set([
    "kfang-esf/sz/" + second.id, "fang-esf/sz/" + fang.id,
  ]));
  assert.throws(() => offerReferences(mixed, "sz", "2026-01-01"), /核对日期/);
  h.ask.bands[0].kfang = 2;
  assert.equal(check(), false);
  h.ask.bands[0].kfang = 1;
  h.ask.kfang = 1;
  assert.equal(check(), false);
  h.ask.kfang = 2;
  h.ask.id = "1234";
  assert.equal(check(), false);
});

test("两套挂牌相差过大时只记核对日期，提示不能提供样本或携带单价", () => {
  const checks = new Map();
  const other = { ...page, id: "6734567", date: "2026-09-01", amount: 120000, total: 1200, area: 100 };
  const offers = collectOffers({ code: "sz", listings: [], apartments: [], checks, kfang: [page, other] });
  assert.equal(offers.size, 0);
  const issues = checks.get("南山|样本花园");
  assert.deepEqual(issues, { ask: "2027-01-01" });
  const note = { id: 50, sk: "深圳|南山", name: "样本花园", issues };
  const doc = data(collect([page]).get("南山|样本花园"));
  doc.homes[0].name = "另一花园";
  doc.notices = [note];
  assert.ok(valid(doc, "sz", "深圳"));
  assertPublicFields(doc);
  for (const bad of [null, [], [note, note], [{ ...note, sk: "上海|南山" }], [{ ...note, id: 0 }],
    [{ ...note, issues: { ask: "2027-02-30" } }], [{ ...note, issues: { ijSale: "2027-01-01" } }],
    [{ ...note, issues: { amount: "2027-01-01" } }], [{ ...note, issues: {} }], [{ ...note, value: 60000 }]]) {
    assert.equal(valid({ ...doc, notices: bad }, "sz", "深圳"), false);
  }
  assert.throws(() => assertPublicFields({ ...doc, notices: [{ ...note, price: 61000 }] }), /不应发布/);
});
