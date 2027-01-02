const test = require("node:test");
const assert = require("node:assert/strict");
const { previousLeases, confirmLeases } = require("../scripts/lib/previous-leases");
const { collectOffers, summarizeLeases, keyFor } = require("../scripts/lib/home-samples");

const code = "hz", city = "杭州", osm = "2026-12-29";
const name = "测试花园", district = "滨江", sk = city + "|" + district;
const key = keyFor(district, name, code);
const unit = {
  amount: 3800, area: 76, rooms: 2, source: "anjuke", id: "4871636839670792", date: "2026-12-16", at: "2026-12-31",
};
function snapshot(rows = [unit]) {
  const home = { name, ids: [37], sk, ...summarizeLeases(rows) };
  return { snapshot: { schema: 1, code, city, osm, homes: [home] }, asOf: "2027-01-01" };
}
const recover = (old, anjuke = [], fang = []) => previousLeases(old, code, city, osm, { anjuke, fang });

test("整租旧快照只恢复有编号的逐套示例，不按汇总笔数补齐，不刷新核对日", () => {
  const page = snapshot([unit, { ...unit, amount: 3952, id: "4871636839670793" }]);
  // 旧版记录总数和上限，第二条没有独立房源明细。
  delete page.snapshot.homes[0].layouts.two.high;
  const previous = recover(page);
  const group = previous.get(key);
  assert.equal(group.rows.length, 1);
  assert.deepEqual(group.rows[0], unit);
  const input = { code, previous, listings: [], apartments: [] };
  const { rent, layouts } = collectOffers(input).get(key);
  assert.equal(rent.at, unit.at);
  assert.equal(rent.count, 1);
  assert.equal(layouts.two.value, unit.amount);
  assert.equal(collectOffers({ ...input, excluded: new Set([key]) }).size, 0);
  assert.equal(collectOffers({ ...input, aliases: new Map([[key, { key: "其他" }]]) }).size, 0);
});

test("原快照另有一套完整的高价房源时按编号恢复，单个更新不覆盖另一套", () => {
  const other = { ...unit, amount: 3952, id: "4871636839670793" };
  const page = snapshot([unit, other]);
  assert.deepEqual(recover(page).get(key).rows, [unit, other]);
  assert.deepEqual(recover(page, [other]).get(key).rows, [unit]);
  assert.deepEqual(recover({ ...page, omit: ["anjuke/" + unit.id] }).get(key).rows, [other]);
  const view = collectOffers({ code, previous: recover(page), listings: [], apartments: [] }).get(key);
  assert.equal(view.rent.count, 2);
  assert.equal(view.layouts.two.value, 3876);
  assert.equal(view.layouts.two.high.id, other.id);
});

test("已更新、排除、跨观察期或跨地块版的整租记录不能回填", () => {
  const page = snapshot();
  assert.equal(recover(page, [unit]).size, 0);
  assert.equal(recover({ ...page, omit: ["anjuke/" + unit.id] }).size, 0);
  assert.equal(recover({ ...page, asOf: "2027-01-08" }).size, 0);
  assert.equal(recover(snapshot([{ ...unit, date: "2026-07-01" }])).size, 0);
  assert.throws(() => recover({ ...page, asOf: "2026-12-30" }), /核对日/);
  assert.throws(() => previousLeases(page, code, city, "2026-12-30", {}), /地块版本/);
  const rows = recover(page);
  const shape = { sk, norm: key.split("|")[1], points: [{ row: [0, 0, name, 37] }] };
  assert.doesNotThrow(() => confirmLeases(rows, [shape]));
  assert.throws(() => confirmLeases(rows, [{ ...shape, points: [{ row: [0, 0, name, 72] }] }]), /地块/);
});

test("房天下整租与同号在售分开，旧页跨日混合的观察和无日期卡片不沿用", () => {
  const fang = { ...unit, id: "3_512345678", source: "fang" };
  assert.equal(recover(snapshot([fang]), [], [{ id: fang.id, kind: "esf" }]).size, 1);
  assert.equal(recover(snapshot([fang]), [], [{ id: fang.id, kind: "zf" }]).size, 0);
  const mixed = snapshot([unit, { ...fang, amount: 3700, at: "2026-12-30" }]);
  assert.equal(recover(mixed).size, 0);
  const raw = snapshot([{ ...unit, source: "xfl", date: undefined, id: "7639820167359412452" }]);
  raw.snapshot.homes[0].xfl = "7458937622581542948";
  assert.equal(recover(raw).size, 0);
  const dated = snapshot();
  const copy = structuredClone(dated.snapshot.homes[0]);
  copy.name += "二期";
  copy.ids = [71];
  dated.snapshot.homes.push(copy);
  assert.throws(() => recover(dated), /归属/);
});
