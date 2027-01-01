const assert = require("node:assert/strict");
const { test } = require("node:test");
const { refreshFang, refreshRentals } = require("../scripts/lib/offer-refresh");
const { collectOffers } = require("../scripts/lib/home-samples");

const previous = Object.freeze({ code: "sz", district: "南山", zone: "蛇口", kind: "esf",
  name: "样本花园", id: "8_1021651462", rooms: 2, area: 109, date: "2026-06-06", amount: 51927, total: 566,
  observed: "2026-12-30T10:00:00+08:00", reviewed: true, use: "二手住宅", dateBasis: "发布" });
const recent = { ...previous, amount: 45780, total: 499, observed: "2026-12-31T01:00:00Z" };

test("同一套更新报价只计一次，缺少复核的其他房源仍保留原值与日期", () => {
  const second = { ...previous, id: "8_1021651461", name: "另一花园" };
  const merged = refreshFang("sz", [previous, second], [recent]);
  assert.equal(merged[0].date, previous.date);
  assert.equal(merged[1], second);
  assert.equal(previous.amount, 51927);
  const result = collectOffers({ code: "sz", fang: merged, listings: [], apartments: [] });
  const sample = result.get("南山|样本花园").ask;
  assert.equal(sample.count, 1);
  assert.equal(sample.value, recent.amount);
  assert.equal(sample.at, "2026-12-31");
  assert.equal(result.get("南山|另一花园").ask.at, "2026-12-30");
  assert.deepEqual(refreshFang("sz", [previous], []), [previous]);
});

test("重复、旧快照、房源编号复用、用途和单价变化不对平时拒绝覆盖", () => {
  for (const patch of [{ id: "3_512365777" }, { name: "样本花园二期" }, { zone: "其他" }, { district: "福田" },
    { area: 90 }, { rooms: 3 }, { observed: "2026-12-30T01:58:00Z" }, { observed: previous.observed },
    { date: "2026-06-07" }, { amount: previous.amount }, { use: "办公" }, { reviewed: false }]) {
    assert.throws(() => refreshFang("sz", [previous], [{ ...recent, ...patch }]));
  }
  assert.throws(() => refreshFang("sz", [], [recent]));
  assert.throws(() => refreshFang("sz", [previous], [recent, recent]));
  assert.throws(() => refreshFang("sz", [previous, previous], []));
});

test("整租仅允许有效的同日或后续更新，房源日期不替换成核对日", () => {
  const base = { ...previous, kind: "zf", use: "住宅整租", dateBasis: "更新", date: "2026-11-04", amount: 6500 };
  delete base.total;
  const fresh = { ...base, observed: recent.observed, amount: 6300, date: "2026-12-18" };
  assert.equal(refreshFang("sz", [base], [fresh])[0].date, fresh.date);
  assert.throws(() => refreshFang("sz", [base], [{ ...fresh, date: "2026-11-01" }]));
});

const lease = Object.freeze({
  code: "sz", district: "南山", zone: "蛇口", name: "样本花园", id: "4855501110222333",
  whole: true, detail: true, rooms: 2, area: 70, amount: 5100,
  date: "2026-12-01", at: "2026-12-02T18:00:00+08:00",
});
const priceChange = { ...lease, date: "2026-12-10", amount: 5400, at: "2026-12-11T01:00:00Z" };

test("安居客和 58 同城逐条追加租赁复核，原清单不变，未复核房源保留原价和日期", () => {
  for (const source of ["anjuke", "wuba"]) {
    const untouched = { ...lease, id: "4757234567890666" };
    const extra = { ...priceChange, id: "4703451234244444", rooms: 3 };
    const base = Object.freeze([lease, untouched]);
    assert.deepEqual(refreshRentals("sz", source, base, [priceChange, extra]), [priceChange, untouched, extra]);
    assert.deepEqual(base, [lease, untouched]);
    assert.deepEqual(refreshRentals("sz", source, base, []), base);
    assert.deepEqual(refreshRentals("sz", source, [], [extra]), [extra]);
    const again = { ...lease, at: priceChange.at };
    assert.deepEqual(refreshRentals("sz", source, base, [again]), [again, untouched]);
  }
});

test("新增或复核房源须完整，拒绝换房、跨城、同日不同价和时间倒退", () => {
  for (const patch of [
    { area: 71 }, { name: "相近花园" }, { code: "gz" }, { district: "罗湖" }, { zone: "南油" }, { rooms: 1 },
    { gPage: true }, { source: "anjuke" }, { shared: true }, { room: "主卧" }, { detail: undefined },
    { date: "2026-11-30" }, { date: lease.date }, { at: lease.at }, { date: "2026-12-12" },
    { id: "111" }, { id: "4757234567890666", date: "2026-01-01" },
  ]) assert.throws(() => refreshRentals("sz", "anjuke", [lease], [{ ...priceChange, ...patch }]));
  assert.throws(() => refreshRentals("sz", "anjuke", [lease, lease], []));
  assert.throws(() => refreshRentals("sz", "wuba", [lease], [priceChange, priceChange]));
  assert.throws(() => refreshRentals("sz", "other", [lease], []));
});

test("合租复核保留房间类型，不得替换整租或另一种卧室", () => {
  const { whole, ...sample } = lease;
  assert.equal(whole, true);
  const room = { ...sample, source: "anjuke", shared: true, room: "主卧", rooms: 3, area: 21, amount: 1600, gPage: true };
  const review = { ...room, date: priceChange.date, at: priceChange.at, amount: 1700 };
  assert.deepEqual(refreshRentals("sz", "colease", [room], [review]), [review]);
  assert.throws(() => refreshRentals("sz", "colease", [room], [{ ...review, room: "次卧" }]));
  assert.throws(() => refreshRentals("sz", "colease", [room], [lease]));
  assert.throws(() => refreshRentals("sz", "anjuke", [lease], [review]));
});
