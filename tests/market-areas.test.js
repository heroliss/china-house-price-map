const { test } = require("node:test");
const assert = require("node:assert/strict");
const { parseSvgPathRings } = require("../src/map_geometry");
const { districtCheck, listingDistrict, usageRecords } = require("../scripts/lib/market-areas");
const { offerPage } = require("../scripts/lib/home-offers");
const HomeMarket = require("../src/market_math");

test("园区与旧镇界重叠按松山湖计一次，顺序不影响归属，其他跨区重叠留空", () => {
  const town = { sk: "东莞|大朗", geo: parseSvgPathRings("M0 0L8 0L8 8L0 8Z") };
  const park = { sk: "东莞|松山湖", geo: parseSvgPathRings("M5 2L9 2L9 7L5 7Z") };
  const points = [{ x: 6, y: 3 }];
  for (const areas of [[park, town], [town, park], [town, park, town]]) {
    const belongs = districtCheck(areas);
    assert.equal(belongs({ sk: town.sk, points }), false);
    assert.equal(belongs({ sk: park.sk, points }), true);
    assert.equal(belongs({ sk: town.sk, points: [{ x: 3, y: 3 }] }), true);
    assert.equal(belongs({ sk: town.sk, points: [{ x: 3, y: 3 }, ...points] }), false);
  }
  const other = { ...park, sk: "邻市|邻区" };
  for (const areas of [[town, other], [park, town, other]]) {
    const belongs = districtCheck(areas);
    for (const { sk } of areas) assert.equal(belongs({ sk, points }), false);
  }
});

test("幸福里商圈修正须同时符合城市、小区、编号、原商圈、门牌和可见正文", () => {
  const row = { name: "中集智荟园", d: "大朗", plate: "大朗南", url: "/xiaoqu/dg-6782488427712479501.html" };
  const page = (a, b) => offerPage(`<title>中集智荟园,中集智荟园房源,${a},中集智荟园房价-幸福里</title>
    <script>中集智荟园 青田路8号 </script><h1>中集智荟园</h1><p>${b}</p><div>小区概况</div>`, row, "dg");
  const address = "青田路8号", correct = page(address, address);
  assert.equal(listingDistrict("dg", correct), "松山湖");
  assert.equal(listingDistrict("sz", correct), "大朗");
  assert.equal(listingDistrict("dg", { ...correct, id: "6782488427712479502" }), "大朗");
  for (const entry of [page(address, "青田路9号"), page("青田路7号", address),
    { ...correct, district: "松山湖" }, { ...correct, n: "其他小区" }, { ...correct, plate: "松山湖北" }]) {
    assert.throws(() => listingDistrict("dg", entry), /需重新核对/);
  }
});

test("用途核查约束具体项目。东莞的核查链接不能跨市或指向任意网页", () => {
  const { reference } = usageRecords("dg")[0];
  const make = (city, code, usage) => HomeMarket.valid({ schema: 1, osm: "2026-12-29", city, code,
    homes: [{ name: "中集智荟园", ids: [701218779], sk: city + "|松山湖", usage }] }, code, city);
  assert.equal(make("东莞", "dg", reference), true);
  assert.equal(make("广州", "gz", reference), false);
  assert.equal(make("深圳", "sz", reference), false);
  for (const key of ["url", "location"]) {
    assert.equal(make("东莞", "dg", { ...reference, [key]: "https://example.org/" }), false);
  }
});

test("壹间水湾北区的发行文件只供用途对照，不挪作其他地块的来源", () => {
  const name = "壹间水湾北区";
  const { reference, sites } = usageRecords("sz").find(t => t.sites[name]);
  const make = (id, usage) => HomeMarket.valid({ schema: 1, osm: "2026-12-29", city: "深圳", code: "sz",
    homes: [{ name, ids: [id], sk: "深圳|南山", usage }] }, "sz", "深圳");
  assert.ok(make(sites[name], reference));
  assert.equal(make(sites[name]+1, reference), false);
  assert.equal(make(sites[name], { ...reference, url: reference.url.replace("95", "96") }), false);
  assert.equal(make(sites[name], { ...reference, kind: "企业租约" }), false);
});
