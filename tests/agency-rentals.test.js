const { test } = require("node:test");
const assert = require("node:assert/strict");
const { reviewPages } = require("../scripts/review-home-pages");
const { collectOffers, agencyLeases } = require("../scripts/lib/home-samples");
const { assertPublicFields } = require("../scripts/lib/verify-home-markets");
const { agencyRentalLink, dateBasis, hasDates, valid } = require("../src/market_math");

const source = { code: "sh", district: "浦东新", name: "样本小区", plate: "塘桥",
  url: "https://sh.5i5j.com/zufang/12345/", at: "2026-12-26T09:00:00+08:00" };
const title = "<title>〖样本小区租房信息_上海样本小区房屋出租价格〗-我爱我家</title>";
const trail = "我爱我家上海 &gt; 上海租房 > 浦东租房 > 塘桥租房 > 样本小区租房";
const card = (n, a, date, amount) => `<h2>整租·塘桥·样本小区·${n}室</h2>
  ${n} 室 1 厅 · ${a}㎡ · 南 · 中楼层/6层 · 精装 塘桥 样本小区 · 距离地铁塘桥153米
  3 人关注 · 近30天带看2 次 · ${date}发布 ${amount}元/月 出租方式：整租`;
const quote = card(2, 68.1, "2026-12-20", 5900);
const take = (html, row = source) => reviewPages([row], () => html).out.get("agency-rentals/sh.json")[0];
const page = take(title + trail + quote);
const collect = (pages, patch = {}) => collectOffers({ code: "sh", listings: [], apartments: [], agencyRentals: pages, ...patch });

test("只接收同区小区页中明确发布日、室数、面积和月租的整租，合租和推荐房源不计", () => {
  const html = title + trail + quote + quote + quote.replace("5900", "****") +
    '<script>' + card(2, 67, "2026-12-20", 5500) + '</script>' + "猜你喜欢" + card(2, 64, "2026-12-21", 5700);
  assert.deepEqual(take(html).rows, [["2026-12-20", 2, 68.1, 5900]]);
  for (const text of [quote.replace("出租方式：整租", "出租方式：合租"), quote.replace("整租·", "合租·"),
    quote.replace("2 室", "1 室"), quote.replace("塘桥 样本", "北岸 样本"), quote.replace("样本小区", "样本小区二期"),
    quote.replace("2026-12-20", "30天前"), quote.replace("5900", "5***"), quote + " 已出租",
    card(2, 70, "2026-06-25", 5000), card(1, 180, "2026-12-01", 9000), card(1, 40, "2026-12-27", 5000)]) {
    assert.throws(() => take(title + trail + text));
  }
  assert.throws(() => take(title + trail + quote + " 人机校验"));
  assert.throws(() => take(title + trail.replace("浦东", "浦西") + quote));
  assert.throws(() => take(title + trail + quote, { ...source, district: "静安" }));
  assert.throws(() => take(title + trail + quote, { ...source, url: source.url + "r1/" }));
  assert.throws(() => take(title + trail + quote, { ...source, url: source.url.replace("sh.", "sz.") }));
  assert.equal(agencyRentalLink("sz", { id: "12345" }), "");
  assert.equal(agencyRentalLink("suzhou", { id: "12345/o2r1" }), "https://sz.5i5j.com/zufang/12345/o2r1/");
  for (const id of ["../", "12345/r1/x", "12345?token=test", "12345/r0", null, 12345]) {
    assert.equal(agencyRentalLink("sh", { id }), "");
  }
});

test("小区出租页可含多种户型和价位，同报价跨页跨站只保留一次，来源可核对", () => {
  const main = take(title + trail + quote + card(1, 43, "2026-12-10", 4000) +
    card(2, 57, "2026-12-21", 5500) + card(2, 73, "2026-10-10", 6300) +
    card(2, 93, "2026-09-10", 6900));
  const other = { ...page, option: "r2" };
  const aj = { ...source, zone: source.plate, id: "123456789098765", detail: true, whole: true,
    date: "2026-12-15", amount: 5900, rooms: 2, area: 68 };
  const found = collect([main, other], { anjuke: [aj] });
  const info = found.get("浦东新|样本小区");
  assert.equal(info.rent.count, 5);
  assert.equal(info.rent.agency, 5);
  assert.equal(info.layouts.two.count, 4);
  assert.equal(info.layouts.two.value, 6100);
  assert.equal(info.layouts.two.bands.length, 3);
  assert.equal(info.layouts.two.low.amount, 5500);
  assert.equal(info.layouts.one.example.id, info.layouts.two.example.id);
  assert.equal(agencyRentalLink("sh", info.rent.example), source.url);
  assert.equal(dateBasis(info.layouts.two.low), "发布");
  assert.ok(hasDates(info.rent));
  const h = { sk: "上海|浦东新", name: source.name, ids: [17], ...info };
  const doc = { schema: 1, city: "上海", code: "sh", osm: "2026-12-24", homes: [h] };
  assert.ok(valid(doc, "sh", "上海"));
  assertPublicFields(doc);
  const check = () => valid(doc, "sh", "上海");
  h.sk = "上海|不存在";
  assert.equal(check(), false);
  h.sk = "上海|浦东新";
  h.rent.agency--;
  assert.equal(check(), false);
  h.rent.agency++;
  h.layouts.two.bands[0].example.id = "12345/../";
  assert.equal(check(), false);
});

test("交叉核对我爱我家板块与小区编号，冲突不拼接，不把旧报价作为本次样本", () => {
  assert.throws(() => agencyLeases([page, page], "sh"), /重复/);
  assert.throws(() => agencyLeases([{ ...page, option: "r1" }], "sh"), /室数/);
  assert.equal(agencyLeases([{ ...page, at: "2027-06-25T12:00:00Z" }], "sh").length, 0);
  for (const patch of [{ zone: "其他", option: "r2" }, { id: "99999" }, { district: "徐汇", option: "o3" },
    { name: "其他小区", option: "p1" }]) assert.equal(collect([page, { ...page, ...patch }]).size, 0);
  assert.equal(collect([page], { excluded: new Set(["浦东新|样本小区"]) }).size, 0);
});

test("南昌的小区出租页限定已核区县，不能单凭房源页认可成交和地铁检索范围", () => {
  const { agencyRentalZone, agencyRoute } = require("../src/market_math");
  const id = "102400246786";
  assert.ok(agencyRentalZone("nc", "青山湖"));
  assert.ok(!agencyRentalZone("nc", "青山"));
  assert.equal(agencyRentalLink("nc", { id }), "https://nc.5i5j.com/zufang/102400246786/");
  assert.equal(agencyRentalLink("nc", { id: "subway/ss5178" }), "");
  assert.ok(!agencyRoute("nc", "青山湖", "qingshanhuqu", ""));
});
