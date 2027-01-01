const assert = require("node:assert/strict");
const { test } = require("node:test");
const market = require("../src/market_math");

const sk = "深圳|南山";
const point = (id, quote) => ({ home: { norm: "小区" + id, ids: [id], sk, ...quote }, km: id / 10 });
const scope = { id: 99, sk, norm: "选中小区" };
const group = (value, count = 1) => ({ value, count });
const rows = [
  point(1, { ask: group(70000), deal: group(45000, 3) }),
  point(2, { ask: group(45000, 5), contract: group(47000) }),
  point(3, { ask: group(57000, 4) }),
  point(4, { ask: group(54000, 2) }),
  point(5, { ask: group(58000, 8) }),
  point(6, { ask: group(52000, 5), ijSale: group(41000) }),
  point(7, { ask: group(52000, 3) }),
  point(8, { board: group(38000, 10) }),
  point(9, { ask: group(41000, 4), usage: {} }),
  point(22, { ask: group(51000) }),
];
const series = scopeName => market.nearHomeSeries(
  market.nearHomes(rows, scope, r => r.km, "", scopeName, -1, Infinity), scopeName);

test("两公里内只取其他小区的独立证据，成交和挂牌选项各自覆盖双来源小区", () => {
  const { all, deals, offers } = series("auto");
  assert.equal(all.length, 7);
  assert.equal(new Set(all.map(r => r.home.ids[0])).size, 7);
  assert.equal(offers.length, 7);
  assert.deepEqual(deals.map(t => t.group.value), [45000, 47000, 41000]);
  assert.deepEqual(offers.map(t => t.group.value), [45000, 57000, 58000, 52000, 52000, 70000, 54000]);
  const repeated = series("observed3");
  assert.deepEqual(repeated.deals.map(t => t.group.value), [45000]);
  assert.equal(repeated.offers.length, 5);
  assert.equal(repeated.all.length, 6);
  assert.deepEqual(Object.keys(series("deals")), ["all"]);
  assert.deepEqual(series("verified3").all, repeated.offers);
  assert.equal(market.choose(rows[0].home, 30000, "verified3"), null);
  assert.equal(market.choose(rows[1].home, null, "verified3"), "ask");
  assert.equal(market.choose(rows[1].home, null, "verified3", 6), null);
  assert.equal(market.choose(rows[1].home, null, "deals3"), null);
  assert.equal(market.choose(rows[0].home, null, "deals3"), "deal");
  assert.deepEqual(Object.keys(series("paired")), ["all"]);
  assert.equal(market.nearHomes(rows, scope, r => r.km, "", "auto").length, 3);
});

test("按小区等权比较分位数，少于五个、重复地块和口径混合时不作分布", () => {
  const { all, deals, offers } = series("auto");
  const range = market.nearPriceRange(offers, { source: "ask", group: group(52000) });
  assert.deepEqual(range, { type: "ask", count: 7, low: 52000, median: 54000, high: 58000,
    comparison: { local: 52000, lower: 1, equal: 2 } });
  assert.equal(market.nearPriceRange(offers, { source: "deal", group: group(51000) }).comparison, null);
  assert.equal(market.nearPriceRange(deals), null);
  assert.equal(market.nearPriceRange(all), null);
  assert.equal(market.nearPriceRange(offers.concat(offers[0])), null);
  const homes = offers.slice(1).map((t, i) => ({ ...t, source: "layout", group: group(1001 + i) }));
  assert.equal(market.nearPriceRange(homes).median, 1003.5);
  assert.equal(market.nearPriceRange(homes).comparison, null);
  assert.deepEqual(Object.keys(market.nearHomeSeries(homes, "auto")), ["all"]);
});
