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
  assert.throws(() => agencyPage(ad, agencySource({ ...page, url: url.replace("solds", "leaseds") })), /区划|标题/);
  assert.throws(() => agencySource({ ...page, url: url.replace("xierqi", "xierqiqu") }), /区划/);
});

test("已复核的板块目录没有重名路径或父级环路", () => {
  const seen = new Set();
  for (const [code, district, parentSlug, zone, slug, leases] of areas) {
    assert.match(zone, /^[\u3400-\u9fff]{2,10}$/);
    assert.equal(market.agencyArea(code, district, parentSlug), null);
    assert.ok(market.agencyRoute(code, district, parentSlug, ""));
    assert.ok(market.agencyRoute(code, district, slug, ""));
    assert.ok(leases === undefined || leases === "leaseds");
    assert.equal(market.agencyRoute(code, district, slug, "", true), leases === "leaseds");
    const key = code + "/" + slug;
    assert.ok(!seen.has(key), key);
    seen.add(key);
  }
});

const leaseLink = "https://sh.5i5j.com/leaseds/lujiazui/p4/";
const leaseSource = { ...page, code: "sh", district: "浦东新", url: leaseLink };
const leased = `<title>上海陆家嘴3500-5000元租房价格-上海陆家嘴租房成交价格-上海我爱我家官网</title>
  <p>我爱我家上海 &gt; 上海租房成交 &gt; 浦东租房成交 &gt; 陆家嘴租房成交</p>
  <p>海畔花园 2室1厅1卫 2室1厅 · 80平米 · 东南 签约日期：2026-11-08 4800元/月</p>`;
const districtLease = { code: "sh", district: "浦东新", slug: "pudongxinqu", option: "", rent: true, at,
  rows: [["海畔花园", "2026-10-12", 2, 77, 4600]] };
const exampleKey = keyFor("浦东新", "海畔花园", "sh");

test("板块租赁签约核对标题、租赁导航和区县，不能套用销售路径", () => {
  const source = agencySource(leaseSource);
  assert.throws(() => agencyPage(leased.replace("浦东租房", "浦西租房"), source), /区划/);
  assert.throws(() => agencyPage(leased.replaceAll("租房成交 &gt;", "二手房成交 &gt;"), source), /区划/);
  assert.throws(() => agencyPage(leased.replace("上海陆家嘴租房成交", "上海张江租房成交"), source), /标题/);
  assert.throws(() => agencySource({ ...leaseSource, district: "杨浦" }), /区划/);
  const local = agencyPage(leased, source);
  assert.equal(agencyRecords([local], "sh").size, 0);
  const context = { homes: [{ sk: "上海|浦东新", norm: "海畔花园" }] };
  const entry = agencyRecords([local], "sh", new Set(), null, false, context).get(exampleKey);
  assert.equal(entry.ijRents[0].value, 4800);
  assert.equal(market.agencyLink({ code: "sh", sk: "上海|浦东新" }, entry.ijRents[0]), leaseLink);
  context.homes.push({ sk: "上海|杨浦", norm: "海畔花园" });
  assert.equal(agencyRecords([local], "sh", new Set(), null, false, context).size, 0);
  assert.equal(market.agencyLink({ code: "sh", sk: "上海|杨浦" }, entry.ijRents[0]), "");
});

test("同笔区级与板块租赁不重复，跨板块记录不改变独立成交或区级签约", () => {
  const local = agencyPage(leased, agencySource(leaseSource));
  const other = { ...local, slug: "zhangjiang" };
  const sale = { ...parent, code: "sh", district: "浦东新", slug: "lujiazui" };
  const mixed = { ...local, rows: [...local.rows, ...districtLease.rows] };
  for (const pages of [[mixed, districtLease], [districtLease, mixed]]) {
    const group = agencyRecords(pages, "sh").get(exampleKey).ijRents[0];
    assert.equal(group.count, 2);
    assert.equal(group.value, 4700);
  }
  const sample = agencyRecords([local, other, sale, districtLease], "sh").get(exampleKey);
  assert.equal(sample.ijSale.value, 49000);
  assert.equal(sample.ijRents[0].count, 1);
  assert.equal(sample.ijRents[0].value, 4600);
  assert.equal(sample.ijRents[0].slug, "pudongxinqu");
});
