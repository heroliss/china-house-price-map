const { test } = require("node:test");
const assert = require("node:assert/strict");
const market = require("../src/market_math");
const areas = require("../src/agency_submarkets");
const { agencySource, agencyPage } = require("../scripts/lib/agency-pages");
const { agencyRecords } = require("../scripts/lib/agency-records");
const { keyFor } = require("../scripts/lib/home-samples");

const url = "https://bj.5i5j.com/solds/xierqi/p3/";
const h = { code: "bj", sk: "北京|海淀" };
const at = "2026-12-20";
const page = { ...h, district: "海淀", url, at: at + "T12:00:00Z" };
const ad = `<title>北京西二旗二手房网签-北京西二旗二手房成交价格-北京我爱我家官网</title>
  <p>我爱我家北京 &gt;北京二手房成交 &gt;海淀二手房成交 &gt;西二旗二手房成交</p>
  <p>海畔花园 2室1厅1卫 2室1厅 · 80平米 · 东南 成交日期：2026-11-08 400万 单价50000元/㎡</p>`;
const parent = { code: "bj", district: "海淀", slug: "haidianqu", option: "", rent: false, at,
  rows: [["海畔花园", "2026-10-30", 3, 100, 490, 49000]] };

test("板块和上级的成交按自然键去重，面积档能追溯到不同层级的原页", () => {
  const local = agencyPage(ad, agencySource(page));
  const other = { ...parent, rows: [...parent.rows, ...local.rows] };
  const key = keyFor(parent.district, "海畔花园", h.code);
  const sample = agencyRecords([local, other], h.code).get(key);
  assert.equal(sample.ijSale.count, 2);
  assert.equal(sample.ijSale.value, 49500);
  assert.equal(market.agencyLink(h, sample.ijSale), url);
  const sale = market.forSaleBand(sample, 2).ijSale;
  assert.equal(market.agencyLink(h, sale), "https://bj.5i5j.com/solds/haidianqu/");
  const doc = { schema: 1, city: "北京", code: "bj", osm: at,
    homes: [{ sk: h.sk, name: "海畔花园", ids: [100], ...sample }] };
  assert.ok(market.valid(doc, h.code, "北京"));
  sample.ijSale.bands[1].slug = "dinghuisi";
  assert.ok(!market.valid(doc, h.code, "北京"));
  assert.equal(agencyRecords([local, { ...parent, slug: "dinghuisi" }], h.code).size, 0);
});

test("板块成交需有明确上级区划，不跨区和租售套用", () => {
  assert.throws(() => agencyPage(ad.replace("海淀", "朝阳"), agencySource(page)), /区划/);
  assert.throws(() => agencyPage(ad.replace("西二旗二手房成交价格", "定慧寺二手房成交价格"), agencySource(page)), /标题/);
  assert.throws(() => agencySource({ ...page, district: "朝阳" }), /区划/);
  assert.throws(() => agencySource({ ...page, url: url.replace("solds", "leaseds") }), /区划/);
  assert.throws(() => agencySource({ ...page, url: url.replace("xierqi", "xierqiqu") }), /区划/);
});

test("已复核的板块目录没有重名路径或父级环路", () => {
  const seen = new Set();
  for (const [code, district, parentSlug, zone, slug] of areas) {
    assert.match(zone, /^[\u3400-\u9fff]{2,10}$/);
    assert.equal(market.agencyArea(code, district, parentSlug), null);
    assert.ok(market.agencyRoute(code, district, parentSlug, ""));
    assert.ok(market.agencyRoute(code, district, slug, ""));
    assert.ok(!market.agencyRoute(code, district, slug, "", true));
    const key = code + "/" + slug;
    assert.ok(!seen.has(key), key);
    seen.add(key);
  }
});
