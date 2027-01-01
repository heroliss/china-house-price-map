const { test } = require("node:test");
const assert = require("node:assert/strict");
const Market = require("../src/market_math");
const { parseCommunityDetailHtml } = require("../src/xiaoqu_parser");
const { reviewPages } = require("../scripts/review-home-pages");
const { separateTenure, collectRooms, sharedListing } = require("../scripts/lib/shared-rooms");
const { stationRooms } = require("../scripts/lib/station-offers");
const { previousLeases } = require("../scripts/lib/previous-leases");
const { assertPublicFields, offerReferences } = require("../scripts/lib/verify-home-markets");
const { evidenceTotals, exampleView } = require("../scripts/lib/home-coverage");
const { linkMarket } = require("../scripts/lib/home-samples");

const sample = { id: "4200000000000012", date: "2026-12-08", amount: 1900, area: 18,
  rooms: 3, source: "anjuke", room: "次卧", gPage: true };
const at = "2026-12-20T12:00:00+08:00";
const record = { ...sample, at, code: "sz", district: "南山", zone: "蛇口", shared: true, name: "核对花园", detail: true };
const card = `<title>核对花园，蛇口租房，三居次卧，南山租房-深圳58安居客</title>
  <p>1900元/月 3室1厅 18.00平方米</p><b>合租</b>
  <h3>房屋信息</h3><p>房屋编码：${sample.id}，更新时间：2026年12月8日</p>
  <p>1900元/月 付1押1</p><p>户型： 3室1厅1卫</p>
  <p>房间： 次卧</p><p>面积： 18.00平方米</p><p>楼层： 低楼层</p><p>朝向： 南</p>
  <p>小区： 核对花园 (南山 蛇口)</p>`;
const reviewed = (html, props) => reviewPages([{ ...record, kind: "room", price: 1900,
  plate: "蛇口", url: Market.anjukeLink("sz", sample), ...props }], () => html).out.get("colease/sz.json");

test("合租须核对租法、原名、金额、日期、室数和房间，不能转作整租", () => {
  assert.deepEqual(reviewed(card), [record]);
  for (const bad of [card.replace("合租", "整租"), card.replace("房间： 次卧", "房间： 隔断"),
    card.replace("南山 蛇口", "南山 后海"), card.replace("1900", "1950"), card.replace("房屋信息", "猜你喜欢"),
    card.replace("18.00", "80"), card.replace("次卧</p>", "主卧</p>"), card + " 已下架", card + " 可按床位"]) {
    assert.throws(() => reviewed(bad));
  }
  for (const props of [{ rooms: 2 }, { date: "2026-12-09" }, { kind: "zf" }]) assert.throws(() => reviewed(card, props));
  const key = "南山|核对花园";
  const collect = (extra = [], opts) => collectRooms("sz", [record, ...extra], [], opts);
  assert.equal(collect().get(key).shared.value, 1900);
  assert.equal(collect([], { excluded: [key] }).size, 0);
  assert.throws(() => collect([record]), /房屋编码/);
  assert.throws(() => collect([], { anjuke: [record] }), /整租/);
  assert.equal(collect([{ ...record, id: "4200000000000013", zone: "后海" }]).size, 0);
  assert.throws(() => collectRooms("sz", [{ ...record, whole: true }], []));
});

test("同价相近房源租法冲突时两份都排除，保留独立整租与可见的原因", () => {
  const held = { ...record, name: "南光村", id: "4398521061366792" };
  const checks = new Map();
  assert.deepEqual(separateTenure("sz", [held, sample], [{ ...held, id: "4398567148856331" }], checks),
    { anjuke: [sample], shared: [] });
  assert.deepEqual(checks.get("南山|南光村"), { tenure: "2026-12-20" });
  assert.throws(() => separateTenure("sz", [{ ...held, name: "别处花园" }], [], checks));
});

test("合租站页需要房间标识和同名地块，缺少距离时只接收已核对的站点与行政区", () => {
  const row = { kind: "room", at, station: "望京", code: "bj", url: "https://bj.5i5j.com/zufang/subway/ss374/c1d1o8u1/" };
  const html = `<title>北京望京合租租房-北京小区房源-房屋出租-房租价格-我爱我家</title>
    <h2>合租·望京·核对花园·3室·房间B</h2> 3 室 1 厅 · 19㎡ · 南 · 高楼层/12层 · 精装
    望京 核对花园 0 人关注 · 近30天带看3 次 · 2026-11-13发布 2500元/月 出租方式：合租`;
  const pages = (src, props) => reviewPages([{ ...row, ...props }], () => src).out.get("agency-station-rooms/bj.json");
  const records = pages(html);
  for (const text of [html.replace("房间B", "房间D"), html.replace("出租方式：合租", "出租方式：整租"),
    html.replace("19㎡", "69㎡"), html.replace("望京·", "后海·")]) assert.throws(() => pages(text));
  assert.throws(() => pages(html, { kind: "zf" }));
  const p = [11640000, 3990000];
  const homes = [{ sk: "北京|朝阳", norm: "核对花园", points: [{ row: [...p, "核对花园", 957] }] }];
  const stops = new Map([["望京", [[p[0] + 100, p[1]]]]]);
  const match = (list, nearby = stops) => stationRooms("bj", records, list, nearby);
  assert.equal(match([...homes, ...homes]).length, 0);
  assert.equal(match(homes, new Map()).length, 0);
  assert.equal(match([{ ...homes[0], sk: "北京|海淀" }]).length, 0);
  const group = collectRooms("bj", [], match(homes)).get("朝阳|核对花园").shared;
  assert.equal(group.agency, 1);
  assert.equal(group.main + group.secondary, 0);
  assert.equal(group.example.room, "房间B");
  assert.equal(Market.validRoom(group, "bj"), true);
  assert.equal(Market.validRoom(group, "sz"), false);
  assert.equal(Market.agencyRentalLink("bj", group.example), row.url);
});

const raw = (id, date, amount) => ({ ...sample, at: "2026-12-20", id: "460000000000000" + id, date, amount });
function document() {
  const shared = sharedListing([raw(1, "2026-12-05", 2100), raw(2, "2026-11-01", 1900),
    raw(3, "2026-09-01", 1400), raw(4, "2026-10-15", 1900)]);
  return { schema: 1, city: "深圳", code: "sz", osm: "2026-12-19", homes: [
    { sk: "深圳|南山", ids: [9091], center: [11390000, 2250000], name: "核对花园", shared },
  ] };
}

test("单间独立计算中位数和日期窗口，主次卧有别，合租不计入整租、收益率或买租同看", () => {
  const doc = document(), h = doc.homes[0];
  assert.equal(Market.valid(doc, "sz", "深圳"), true);
  assertPublicFields(doc);
  assert.equal(h.shared.count, 3);
  assert.equal(h.shared.value, 1900);
  assert.equal(h.shared.low.amount, 1400);
  assert.equal(h.shared.secondary, 3);
  assert.equal(Market.leaseAnchor(h), "");
  assert.equal(Market.leaseFor(h, "two"), null);
  assert.equal(Market.neighborhoodSample(h), null);
  assert.equal(Market.monthly(h.shared, 23), null);
  assert.equal(Market.leaseFor(h, "room").value, 1900);
  assert.equal(Market.forWindow(h, 90, "room").shared.value, 2000);
  assert.equal(Market.forWindow(h, 30, "room").shared.value, 2100);
  assert.equal(Market.forWindow(h, 30, "rent").shared.value, 1900);
  const mixed = { ...h, rent: { at: "2026-11-15", last: "2026-09-19", count: 3, istay: 3 } };
  assert.equal(Market.leaseAnchor(mixed), mixed.rent.at);
  assert.equal(Market.forWindow(mixed, 30, "room").rent, mixed.rent);
  assert.equal(Market.forWindow(mixed, 30, "rent").rent, undefined);
  assert.equal(Market.canLocate(h), false);
  assert.equal(Market.canLocate(h, "room"), true);
  const counts = evidenceTotals([h]);
  assert.equal(counts.shared, 1);
  assert.equal(counts.dated + counts.leases + counts.paired, 0);
  assert.match(exampleView([h], "room"), /layout=room&evidence=layout/);
  assert.equal(exampleView([h], "rent"), "");
  const cover = Market.coverage([{ market: h }], "room", "layout3");
  assert.equal(cover.quoted, 3);
  assert.equal(cover.monthly, 1);
  assert.equal(cover.converted + cover.rental, 0);
  assert.equal(previousLeases({ snapshot: doc, asOf: "2026-12-21" }, "sz", "深圳", doc.osm,
    { anjuke: [], fang: [] }).size, 0);
  assert.ok(offerReferences(h, "sz", "2026-12-20").has("anjuke/" + h.shared.low.id));
  assert.throws(() => offerReferences(h, "sz", "2026-12-14"));
  assert.throws(() => offerReferences({ ...h, rent: { example: h.shared.example } }, "sz", "2026-12-20"));
});

test("合租价差过大、模糊匹配、错误窗口、泄漏字段和来源冲突被拦截", () => {
  assert.equal(sharedListing([raw(1, "2026-12-12", 600), raw(2, "2026-12-03", 2300)]), null);
  for (const change of [
    h => h.shared.example.room = "隔断", h => h.shared.low.id = h.shared.example.id,
    h => h.shared.recent[90].first = "2026-09-01", h => delete h.shared.recent[30],
    h => h.shared.recent[30].example.phone = "外部信息", h => h.shared.secondary++,
    h => h.shared.anjuke++, h => h.shared.value++, h => h.shared.min = 50, h => h.ids.push(19),
    h => h.layouts = { three: h.shared }, h => h.rent = h.shared,
  ]) {
    const doc = document();
    change(doc.homes[0]);
    assert.equal(Market.valid(doc, "sz", "深圳"), false, String(change));
  }
  const norm = "核对花园";
  const groups = collectRooms("sz", [record], []);
  const link = (name, count) => linkMarket([{ sk: "深圳|南山", norm, points: Array.from({ length: count },
    (_, i) => ({ x: 1, y: 1, row: [11390000, 2250000, name, 100 + i] })) }], 1,
  { records: new Map(), offers: new Map(), guides: new Map(), sharedRooms: groups });
  assert.equal(link(norm, 1).length, 1);
  assert.equal(link(norm, 2).length, 0);
  assert.equal(link(norm + "东区", 1).length, 0);
});

test("旧详情提取整租时不跨入下一张合租卡片", () => {
  const parsed = parseCommunityDetailHtml("80㎡ 2室1厅 整租 25㎡ 3室1厅 合租 1800元/月 40㎡ 1室1厅 整租 3800元/月");
  assert.deepEqual(parsed.rentSamples, [{ whole: true, area: 40, layout: "1室1厅", monthly: 3800 }]);
  const shared = parseCommunityDetailHtml("70㎡ 2室1厅 合租 2200元/月");
  assert.equal(shared.estRentYield, null);
  assert.deepEqual(shared.rentSamples, []);
});
