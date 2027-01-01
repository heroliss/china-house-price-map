const { test } = require("node:test");
const assert = require("node:assert/strict");
const { reviewPages } = require("../scripts/review-home-pages");
const { agencyRecords } = require("../scripts/lib/agency-records");
const { assertPublicFields } = require("../scripts/lib/verify-home-markets");
const { valid, agencyPlaceLink, agencySoldLink } = require("../src/market_math");

const code = "hz", name = "河岸新苑", district = "滨江", plate = "滨江区政府";
const at = "2026-12-20T09:00:00+08:00", date = "2026-05-16";
const base = { code, district, name, plate, at, kind: "agency-place" };
const block = { ...base, url: "https://hz.5i5j.com/ershoufang/10000221/" };
const listing = { ...base, url: "https://hz.5i5j.com/sold/92230107.html" };
const body = "<title>〖河岸新苑二手房_杭州河岸新苑二手房出售价格|买卖信息〗-我爱我家</title>" +
  "我爱我家杭州 >杭州二手房 >滨江二手房 >滨江区政府二手房 >河岸新苑二手房";
const sold = "<title>河岸新苑二手房_河岸新苑 2室 1厅 1卫_杭州我爱我家官网</title>" +
  "我爱我家杭州 >河岸新苑已售二手房 >当前已售二手房 <h1>河岸新苑 2室1厅 80㎡</h1>" +
  "暂无数据 成交价 暂无数据 单价 2026.05.16 成交日期 楼型：板楼 商圈：滨江区政府 " +
  "小区信息 河岸新苑 小区均价48000元/m² 所在商圈滨江区政府";
const take = (info = sold, page = body) => reviewPages([listing, block], file => {
  if (file === "hz-5i5j-ershoufang-10000221.html") return page;
  assert.equal(file, "hz-5i5j-sold-92230107.html");
  return info;
}).out.get("agency-locations/hz.json");
const main = { code, district, slug: "binjiangqu", option: "", rent: false, at: "2026-12-20",
  rows: [[name, date, 2, 80, 320, 40000]] };
const other = { ...main, district: "上城", slug: "shangchengqu" };
const homes = [{ sk: "杭州|滨江", norm: name }, { sk: "杭州|桐庐", norm: name }];
const key = district + "|" + name;
const records = (pages, where, checks = new Map()) => agencyRecords(pages, code, new Set(), checks, false, where);
const proof = take();

test("位置核对页只取区位和对应字段，未显示价格时不从均价或面积补造成交", () => {
  assert.deepEqual(proof.details, [{ code, id: "92230107", name, zone: plate, at, date, rooms: 2, area: 80 }]);
  assert.equal(proof.labels[0].district, district);
  assert.equal(records([], { homes, ...proof }).size, 0);
  for (const bad of [sold.replace("所在商圈滨江区政府", "所在商圈朝晖"), sold.replace("2室 1厅", "3室 1厅"),
    sold.replace("2026.05.16", "2026.02.29"), sold.replace("80㎡", "未公开"), sold.replace("已售二手房", "在售二手房")]) {
    assert.throws(() => take(bad));
  }
  assert.throws(() => take(sold, body.replace("滨江二手房", "上城二手房")));
  assert.throws(() => reviewPages([{ ...listing, url: listing.url.replace("hz.", "sh.") }], () => sold));
  for (const id of ["/987654", "123/../", "123456.html", "123456?x", 123456, null]) {
    assert.equal(agencySoldLink(code, id), "");
  }
  assert.equal(agencyPlaceLink(code, { section: "zufang", id: "subway/ss100" }), "");
});

test("跨区重复须有独立小区页，同名跨区还需逐笔核对，不能把价格迁移到别处", () => {
  const checks = new Map();
  assert.equal(records([main, other], { homes }, checks).size, 0);
  assert.deepEqual(checks.get(key), { ijPlace: main.at });
  const labels = proof.labels;
  assert.equal(records([main, other], { homes, labels }).size, 0);
  assert.equal(records([main], { homes, labels }).size, 0);
  assert.equal(records([other], { homes, ...proof }).size, 0);
  const unique = { homes: homes.slice(0, 1), labels };
  assert.equal(records([main, other], unique).get(key).ijSale.count, 1);
  assert.equal(records([main, other], unique).size, 1);
  const actual = records([main, other], { homes, ...proof });
  assert.deepEqual(actual, records([other, main], { ...proof, homes }));
  const ijSale = actual.get(key).ijSale;
  assert.equal(ijSale.count, 1);
  assert.equal(ijSale.value, 40000);
  assert.equal(agencySoldLink(code, ijSale.place.sold), listing.url);
  assert.equal(agencyPlaceLink(code, ijSale.place), block.url);
  for (const patch of [{ rooms: 1 }, { area: 81 }, { zone: "朝晖" }, { date: "2026-05-17" },
    { at: "2026-12-10T09:00:00Z" }]) {
    const details = [{ ...proof.details[0], ...patch }];
    assert.equal(records([main, other], { homes, labels, details }).size, 0);
  }
  assert.equal(records([main, other], { ...unique, labels: [...labels, { ...labels[0], id: "10000224" }] }).size, 0);
  const doc = { schema: 1, city: "杭州", code, osm: "2026-12-20", homes: [{ sk: homes[0].sk, name, ids: [11], ijSale }] };
  assertPublicFields(doc);
  assert.ok(valid(doc, code, "杭州"));
  for (const patch of [{ section: "sold" }, { id: "10000221/../" }, { zone: "foo/xx" }, { date: "2026-05-15" }]) {
    const copy = structuredClone(doc);
    Object.assign(copy.homes[0].ijSale.place, patch);
    assert.equal(valid(copy, code, "杭州"), false);
  }
});

test("杭州板块必须与小区页一致，错误的推荐项不再牵连其他日期或已证实的行政区记录", () => {
  const context = { homes: homes.slice(0, 1), ...proof };
  const match = { ...main, slug: "binjiangquzhengfu" };
  const off = { ...main, slug: "aoti" };
  assert.equal(records([off], context).size, 0);
  assert.equal(records([match], context).get(key).ijSale.count, 1);
  assert.equal(records([off, match, main], context).get(key).ijSale.count, 1);
  const previous = { ...main, rows: [[name, "2026-05-12", 1, 50, 200, 40000], ...main.rows] };
  const kept = records([previous, other], { homes: homes.slice(0, 1) }).get(key);
  assert.equal(kept.ijSale.count, 1);
  assert.equal(kept.ijSale.last, "2026-05-12");
});
