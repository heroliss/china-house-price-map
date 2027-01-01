const { test } = require("node:test");
const assert = require("node:assert/strict");
const { reviewPages } = require("../scripts/review-home-pages");
const { collectOffers, agencyAsks } = require("../scripts/lib/home-samples");
const { assertPublicFields } = require("../scripts/lib/verify-home-markets");
const { agencySaleLink, valid, xflSaleCount, forSaleBand } = require("../src/market_math");

const source = { code: "sh", district: "浦东新", name: "样本小区", plate: "塘桥",
  url: "https://sh.5i5j.com/ershoufang/12345/", at: "2026-12-26T09:00:00+08:00" };
const title = "<title>〖样本小区二手房_上海样本小区二手房出售价格|买卖信息〗-我爱我家</title>";
const trail = "我爱我家上海 &gt; 上海二手房 > 浦东二手房 > 塘桥二手房 > 样本小区二手房";
const intro = title + trail + " 共找到6套样本小区二手房房源 小区详情 > 小区均价 51000元/㎡ ";
const unit = (r, a, d, t, u) => `<h3>南北通透 满五年</h3>
  ${r}室1厅1卫 · ${a} 平米 · 南 · 中楼层/6层 · 简装 · 约2000年建成 塘桥 样本小区 · 中环至外环
  3 人关注 · 近30天带看2 次 · ${d} <b>${t}</b>万 ${u}元/m²`;
const quote = unit(2, 80.5, "2026-12-20", 402.5, 50000);
const take = (html, row = source) => reviewPages([row], file => {
  assert.match(file, /^sh-5i5j-ershoufang-12345(?:-o1)?\.html$/);
  return html;
}).out.get("agency-sales/sh.json")[0];
const page = take(intro + quote);
const collect = (pages, extra = {}) => collectOffers({
  code: "sh", listings: [], apartments: [], agencySales: pages, ...extra
}).get("浦东新|样本小区");

test("小区出售页需逐张卡片核对区位、日期、总价、面积与单价", () => {
  assert.deepEqual(page.rows, [["2026-12-20", 2, 80.5, 50000, 402.5]]);
  for (const bad of ["1年前发布", "2026-12-27", "2025-12-25", "2026-02-29", ""]) {
    assert.throws(() => take(intro + quote.replace("2026-12-20", bad)));
  }
  for (const [before, after] of [["50000", "49995"], ["402.5", "403"], ["80.5", "81.5"],
    ["样本小区", "样本小区二期"], ["塘桥", "上南"], ["南北通透", "商办"], ["满五年", "已售"]]) {
    assert.throws(() => take(intro + quote.replace(before, after)));
  }
  assert.throws(() => take(intro.replace("6套", "0套") + "没有找到符合条件" + quote));
  assert.throws(() => take(intro.replace("浦东", "徐汇") + quote));
  assert.throws(() => take(intro + "猜你喜欢" + quote));
  assert.throws(() => take(intro + "<script>" + quote + "</script>"));
  assert.throws(() => take(intro + quote.replace("402.5", "400</b><h3>其他房源</h3><b>402.5")));
  assert.throws(() => take(intro + quote, { ...source, url: source.url.replace("sh.", "sz.") }));
  assert.equal(agencySaleLink("sz", { source: "agency", id: "12345" }), "");
  assert.equal(agencySaleLink("suzhou", { source: "agency", id: "12345/o1" }), "https://sz.5i5j.com/ershoufang/12345/o1/");
  for (const id of ["12345/subway", "subway/ss9", "12345?app=1", "12345/../", "12345/p0", 12345, null]) {
    assert.equal(agencySaleLink("sh", { source: "agency", id }), "");
  }
});

test("同一小区多页去重，面积档、日期窗口、来源计数与示例总价一致", () => {
  const main = take(intro + quote + quote + unit(1, 50, "2026-12-01", 260, 52000) +
    unit(3, 132, "2026-07-21", 633.6, 48000));
  const other = take(intro.replace("〗-", "〗单价从低到高-") + quote, { ...source, url: source.url + "o1/" });
  const info = collect([main, other]);
  const q = info.ask;
  assert.equal(q.count, 3);
  assert.equal(q.agency, 3);
  assert.equal(xflSaleCount(q), 0);
  assert.equal(q.value, 50000);
  assert.equal(q.example.total, 402.5);
  assert.equal(agencySaleLink("sh", q), source.url);
  assert.equal(q.bands.length, 3);
  assert.ok(q.bands.every(t => t.agency === 1 && forSaleBand(info, t.band).ask === t));
  const h = { sk: "上海|浦东新", name: source.name, ids: [17], ...info };
  const doc = { schema: 1, city: "上海", code: "sh", osm: "2026-12-24", homes: [h] };
  assertPublicFields(doc);
  assert.ok(valid(doc, "sh", "上海"));
  const rejects = apply => {
    const copy = structuredClone(doc);
    apply(copy.homes[0]);
    assert.equal(valid(copy, "sh", "上海"), false);
  };
  rejects(row => { row.ask.agency = 4; });
  rejects(row => { row.ask.bands[0].agency = 0; });
  rejects(row => { row.ask.example.total += 1; });
  rejects(row => { row.ask.id = "subway/ss2"; });
  rejects(row => { row.sk = "上海|南山"; });
  rejects(row => { row.ask.bands[0].example.area = 88; });
  rejects(row => { row.recent[30].ask.id = "123?bad"; });
});

test("板块或编号冲突暂不采纳，保留既有租赁，超过一年或房屋用途不合适不入库", () => {
  for (const patch of [{ id: "45678" }, { option: "o1", zone: "上南" }, { option: "o1", district: "徐汇" }]) {
    assert.equal(collect([page, { ...page, ...patch }]), undefined);
  }
  const rental = { ...page, id: "54321", rows: [["2026-12-22", 2, 80.5, 6500]] };
  const result = collect([page], { agencyRentals: [rental] });
  assert.equal(result.ask, undefined);
  assert.equal(result.rent.count, 1);
  assert.throws(() => agencyAsks([{ ...page, option: "p7r1" }], "sh"), /室数/);
  assert.throws(() => agencyAsks([page, page], "sh"), /重复/);
  assert.throws(() => agencyAsks([{ ...page, rows: rental.rows }], "sh"), /出售/);
  assert.throws(() => agencyAsks([{ ...page, rows: [["2026-12-21", 2, 80.5, 49000, 402.5]] }], "sh"));
  assert.equal(agencyAsks([{ ...page, name: "样本商务公寓" }], "sh").length, 0);
  assert.equal(agencyAsks([{ ...page, at: "2027-12-21T12:00:00Z" }], "sh").length, 0);
});
