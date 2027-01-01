const { test } = require("node:test");
const assert = require("node:assert/strict");
const { reviewPages } = require("../scripts/review-home-pages");
const { stationLeases } = require("../scripts/lib/station-leases");
const { collectOffers } = require("../scripts/lib/home-samples");
const { agencyRentalLink, valid } = require("../src/market_math");

const source = {
  code: "hz", station: "盈丰路", at: "2026-12-10T11:00:00+08:00",
  url: "https://hz.5i5j.com/zufang/subway/ss2371/a3f1f3r2w2/",
};
const title = "<title>杭州盈丰路70-90㎡二室业主直租租房-杭州小区房源-房屋出租-房租价格-我爱我家</title>";
const card = `<h2>整租·钱江世纪城·核对花园·2室</h2>
  2 室 1 厅 · 70㎡ · 南 · 高楼层/12层 · 精装
  钱江世纪城 核对花园 · 距离地铁博览中心站1112米
  0 人关注 · 近30天带看3 次 · 2026-11-13发布 3500元/月 出租方式：整租`;
function page(html = title + card, row = source) {
  const { out } = reviewPages([row], file => {
    assert.equal(file, "hz-5i5j-subway-ss2371-a3f1f3r2w2.html");
    return html;
  });
  return out.get("agency-stations/hz.json")[0];
}

test("地铁检索页重复核对小区、板块、室数和租法，排除推荐内容及重复卡片", () => {
  const doc = page(title + card + card + "猜你喜欢" + card.replace("3500", "3700"));
  assert.deepEqual(doc.rows, [["钱江世纪城", "核对花园", "博览中心站", 1112, "2026-11-13", 2, 70, 3500]]);
  for (const text of [
    card.replace("花园", "花园二期"), card.replace("2 室", "3 室"), card.replace("出租方式：整租", "出租方式：合租"),
    card.replace("1112米", "未知"), card.replace("3500", "***"), card.replace("2026-11-13", "2026-12-13"),
    card.replace("钱江世纪城 核对", "其他板块 核对"), card + " 已下架",
  ]) assert.throws(() => page(title + text));
  assert.throws(() => page(title.replace("盈丰路", "博览中心") + card));
  assert.throws(() => page(title + card, { ...source, code: "sh" }));
  for (const id of ["subway/ss12/../a3", "subway/ss2371/x2", "subway/ss2371/a3?x", "subway/ss00/r1", "subway/sl2"]) {
    assert.equal(agencyRentalLink("hz", { id }), "");
  }
});

const place = { sk: "杭州|萧山", norm: "核对花园", points: [{ row: [12024000, 3022200, "核对花园", 240] }] };
const stops = new Map([["盈丰路", [[12023100, 3022600]]], ["博览中心", [[12024000, 3023200]]]]);
const join = (homes = [place], stations = stops, pages = [page()]) => stationLeases("hz", pages, homes, stations);

test("按原始经纬度核对检索站和房源卡片所列站，区县取自唯一住宅轮廓", () => {
  const right = join();
  assert.equal(right.length, 1);
  assert.equal(right[0].district, "萧山");
  assert.equal(agencyRentalLink("hz", right[0].item), source.url);
  assert.equal(join([place, { ...place, sk: "杭州|上城" }]).length, 0);
  assert.equal(join([{ ...place, points: [...place.points, ...place.points] }]).length, 0);
  assert.equal(join([place], new Map()).length, 0);
  assert.equal(join([place], new Map(stops).set("盈丰路", [[12026500, 3023200]])).length, 0);
  assert.equal(join([place], new Map(stops).set("博览中心", [[12024000, 3025600]])).length, 0);
  assert.equal(join([place], new Map(stops).set("博览中心", [[12024000, 3022200]])).length, 0);
  assert.throws(() => join([place], stops, [page(), page()]), /异常/);
});

test("车站多次检索与小区页的相同租金只计一次，板块冲突不串到其他小区", () => {
  const stationRows = join();
  const options = { code: "hz", stationRows, listings: [], apartments: [] };
  const lookup = patch => collectOffers({ ...options, ...patch }).get("萧山|核对花园");
  const home = lookup();
  assert.equal(home.rent.count, 1);
  assert.equal(home.layouts.two.value, 3500);
  assert.equal(valid({ code: "hz", city: "杭州", schema: 1, osm: "2026-12-09",
    homes: [{ name: "核对花园", sk: place.sk, ids: [240], ...home }] }, "hz", "杭州"), true);
  const numeric = { code: "hz", district: "萧山", name: "核对花园", zone: "钱江世纪城",
    id: "73652", option: "", at: source.at, rows: [["2026-11-13", 2, 70, 3500]] };
  assert.equal(lookup({ agencyRentals: [numeric] }).rent.count, 1);
  assert.equal(lookup({ agencyRentals: [{ ...numeric, zone: "其他区位" }] }).rent.example.id, numeric.id);
  assert.equal(lookup({ stationRows: [...stationRows, { ...stationRows[0], zone: "其他区位" }] }), undefined);
  assert.equal(lookup({ excluded: new Set(["萧山|核对花园"]) }), undefined);
});
