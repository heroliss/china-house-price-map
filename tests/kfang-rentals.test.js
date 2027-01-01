const { test } = require("node:test");
const assert = require("node:assert/strict");
const { reviewPages } = require("../scripts/review-home-pages");
const Market = require("../src/market_math");
const { collectOffers, keyFor } = require("../scripts/lib/home-samples");
const { kfangRentProject, kfangRentCards, kfangRentDetail, validKfangRent } = require("../scripts/lib/kfang-rentals");

const project = { code: "sz", estate: "115347", name: "示例花园", district: "宝安区", zone: "新安" };
const unit = { ...project, id: "6712459", rooms: 2, area: 80, amount: 4900 };
const today = "2027-01-01";
const stamp = "2026-10-09";
const at = "2027-01-01T05:16:32Z";
const sample = { ...unit, pageDay: stamp, detail: true, whole: true, use: "住宅", at };
const route = "https://m.kfang.com/sz/";
const estateUrl = route + "xiaoqu/115347.html";
const listUrl = route + "xiaoqu/zufang/115347";
const header = (title, url) => `<title>${title}</title><link rel="canonical" href="https://sz.kfang.com/${url}">`;
const listHead = header("「深圳示例花园租房子」示例花园房屋出租-价格租金-深圳看房网", "xiaoqu/zufang/115347") +
  `<a href="${estateUrl}">示例花园 宝安区 · 新安 / 2 套在租 / 在售</a>`;
const advert = `<a data-id="6712459" data-source="KFANG" data-type="RENT">示例花园 2室1厅 80㎡ 整租 2室1厅 / 80㎡ / 朝南 / 宝安区 新安 4900 元/月</a>`;
const directory = header("「深圳示例花园小区房价」示例花园二手房-租房价格-买卖信息-深圳看房网", "xiaoqu/115347.html") +
  `<p>示例花园 宝安区 新安 关注 用途 住宅 楼栋数 6</p><a href="${listUrl}">2 套 在租房源</a>`;
const detail = header("「深圳示例花园租房」示例花园 2室1厅 80㎡ 整租-宝安区新安示例花园房屋出租价格-深圳看房网", "zufang/6712459.html") +
  `<meta property="bytedance:published_time" content="2026-10-09T10:28:00+08:00">
  <h1>示例花园 2室1厅 80㎡ 整租</h1><p>关注 整租 4900 元/月 租金 2室1厅 户型 80 ㎡ 面积 水电 民水民电</p>
  <a href="${estateUrl}">小区 示例花园</a> 其他信息 小区概况
  <a href="${estateUrl}">进入小区</a>
  <a href="${listUrl}?roomId=6712459">全部租房</a>`;

test("看房网只接受可往返核对的小区、整租列表与住宅详情", () => {
  assert.equal(kfangRentProject(directory, project), true);
  assert.equal(kfangRentProject(directory.replace("住宅", "公寓"), project), false);
  assert.equal(kfangRentProject(directory.replace(listUrl, listUrl + "9"), project), false);
  const [card] = kfangRentCards(listHead + advert, project);
  assert.deepEqual(card.unit, unit);
  for (const ad of [advert.replace("整租", "合租"), advert.replace("KFANG", "other"),
    advert.replace("宝安区", "南山区"), advert + advert, "附近房源" + advert]) {
    assert.deepEqual(kfangRentCards(listHead + ad, project), []);
  }
  assert.deepEqual({ ...kfangRentDetail(detail, card, today), at }, sample);
  for (const [old, value] of [["6712459.html", "6712458.html"], ["roomId=6712459", "roomId=6789101"],
    ["小区 示例花园", "小区 另一花园"], ["民水民电", "商水商电"], ["关注 整租", "关注 单间"], ["4900", "4990"], [stamp, "2026-05-01"],
    [stamp, "2027-01-02"], ["published_time", "updated_time"], ["进入小区", "附近小区"]]) {
    assert.ok(detail.includes(old));
    assert.equal(kfangRentDetail(detail.replace(old, value), card, today), null, old);
  }
  assert.throws(() => kfangRentCards(listHead + "请先登录", project));
  assert.equal(validKfangRent({ ...sample, date: stamp }, today), false);
  assert.equal(validKfangRent({ ...sample, whole: false }, today), false);
  assert.equal(validKfangRent({ ...sample, use: "办公" }, today), false);
  assert.equal(Market.kfangRentLink("sh", { id: unit.id, source: "kfang" }), "");
});

const options = { code: "sz", listings: [], apartments: [] };
const key = keyFor("宝安区", "示例花园", "sz");
const collect = (rows, more = {}) => collectOffers({ ...options, kfangRentals: rows, ...more }).get(key);
const valid = (row, code = "sz") => Market.valid({ schema: 1, city: "深圳", code, osm: "2026-12-29",
  homes: [{ sk: "深圳|宝安", name: "示例花园", ids: [9325], ...row }] }, code, "深圳");

test("网页时间只用于淘汰旧页，未标日期的看房网挂牌不能进入近期统计或其他城市", () => {
  const row = collect([sample, { ...sample, id: "6712460", area: 55, amount: 3550 }]);
  assert.ok(valid(row));
  assert.equal(row.rent.kfang, 2);
  assert.equal(row.layouts.two.count, 2);
  assert.equal(row.layouts.two.bands.length, 2);
  assert.equal(row.xfl, undefined);
  assert.equal(row.rent.first, undefined);
  assert.equal(row.rent.example.date, undefined);
  assert.equal(Market.hasDates(row.rent), false);
  assert.equal(Market.leaseAnchor(row), "");
  assert.equal(Market.forWindow(row, 90).rent, undefined);
  assert.equal(Market.kfangRentLink("sz", row.rent.example), route + "zufang/" + row.rent.example.id + ".html");
  assert.equal(valid(row, "bj"), false);
  for (const patch of [{ kfang: 1 }, { kfang: undefined }, { istay: 2 }, { first: stamp }, { last: stamp },
    { example: { ...row.rent.example, source: "xfl" } }, { example: { ...row.rent.example, date: stamp } }]) {
    assert.equal(valid({ ...row, rent: { ...row.rent, ...patch } }), false);
  }
});

test("缺失其他整租才可补看房网，同名多项目、跨区共用编号和重复单套编号需暂缓", () => {
  const other = { ...sample, id: "6712461", area: 86 };
  assert.equal(collect([sample, { ...other, estate: "115349" }]), undefined);
  assert.equal(collect([sample, { ...other, district: "福田区" }]), undefined);
  assert.equal(collect([sample], { excluded: new Set([key]) }), undefined);
  assert.throws(() => collect([sample, sample]));
  const dated = { code: "sz", district: "宝安", zone: "新安", name: "示例花园", id: "4778011126161409",
    amount: 4600, area: 80, rooms: 2, whole: true, detail: true, date: stamp, at };
  const original = collect([sample], { anjuke: [dated] });
  assert.equal(original.layouts.two.value, 4600);
  assert.equal(original.rent.kfang, undefined);
  assert.ok(Market.hasDates(original.rent));
});

test("本地复核按项目和房源分别读三页，拒绝过期组合及把核对日填作上架日", () => {
  const row = { kind: "zf", code: project.code, name: project.name, district: project.district, plate: project.zone,
    estate: project.estate, url: route + "zufang/" + unit.id + ".html", price: unit.amount,
    rooms: unit.rooms, area: unit.area, at, projectAt: at, listAt: "2026-12-31T15:06:22Z" };
  const pages = {
    "sz-kfang-estate-115347.html": directory, "sz-kfang-estate-115347-rentals.html": listHead + advert,
    "sz-kfang-rent-6712459.html": detail,
  };
  const get = f => pages[f];
  assert.deepEqual(reviewPages([row], get).out.get("kfang-rentals/sz.json"), [sample]);
  for (const changed of [{ price: 5000 }, { rooms: 3 }, { area: 79.98 }, { projectAt: undefined },
    { listAt: "2026-12-27T05:16:32Z" }, { date: today }, { estate: "../115347" }, { kind: "esf" },
    { district: "南山区" }, { url: row.url.replace("6712459", "6712555") }]) {
    assert.throws(() => reviewPages([{ ...row, ...changed }], get));
  }
  assert.throws(() => reviewPages([row, row], get));
  assert.throws(() => reviewPages([row], f => get(f).replace("住宅", "商住")));
});
