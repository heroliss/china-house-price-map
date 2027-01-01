const assert = require("node:assert/strict");
const test = require("node:test");
const { compareCity, guardCoverage, compareFolders } = require("../scripts/compare-home-markets");

const dated = { at: "2026-12-31", count: 1, istay: 0, anjuke: 1 };
const example = (n, district = "南山") => ({
  sk: "深圳|" + district, name: "花园" + n, ids: [n], rent: dated, ask: { count: 1 },
});
const doc = homes => ({ code: "sz", city: "深圳", homes });

test("同名不同区与分期拆分记为一减一增，地块顺序变化不重复计数", () => {
  const a = doc([{ ...example(1), ids: [1, 11] }, example(2), example(3)]);
  const b = doc([{ ...example(1), ids: [11, 1] }, example(2, "福田"), { ...example(3), name: "花园3一期" }]);
  const diff = compareCity(a, b);
  assert.deepEqual(diff.totals.find(x => x.kind === "有日期整租"),
    { kind: "有日期整租", before: 3, after: 3, lost: 2, added: 2 });
  assert.equal(diff.missing.length, 4);
  assert.equal(diff.alerts.length, 0);
  assert.throws(() => compareCity(a, { ...b, code: "gz" }), /城市/);
  assert.throws(() => compareCity(doc([example(3), example(3)]), b), /重复/);
});

test("不同成交来源不重复，未标日期或签约不能代替有日期的整租", () => {
  const old = { ...example(1), rent: undefined, layouts: { one: dated }, deal: { count: 1 }, contract: { count: 2 } };
  const next = { ...example(1), rent: { count: 4, at: dated.at }, ijSale: { count: 1 }, ijRents: [{ count: 1 }] };
  const { totals, missing } = compareCity(doc([old]), doc([next]));
  assert.deepEqual(missing.map(m => m.kind), ["有日期整租"]);
  assert.deepEqual(totals.find(t => t.kind === "成交"), { kind: "成交", before: 1, after: 1, lost: 0, added: 0 });
  assert.equal(totals.find(t => t.kind === "租赁签约").added, 1);
});

test("全市净增不能掩盖一个区失去四分之一原有整租样本", () => {
  const homes = Array.from({ length: 100 }, (_, i) => example(i + 1, i < 20 ? "南山" : "福田"));
  const next = homes.map((h, i) => i < 5 ? { ...h, rent: undefined } : h);
  for (let i = 101; i < 115; i++) next.push(example(i));
  const diff = compareCity(doc(homes), doc(next));
  assert.deepEqual(diff.alerts, [{ kind: "有日期整租", sk: "深圳|南山", lost: 5, before: 20 }]);
  assert.throws(() => guardCoverage(doc(homes), doc(next)), /南山.*5\/20/);
  next[0] = homes[0];
  assert.doesNotThrow(() => guardCoverage(doc(homes), doc(next)));
});

test("全市样本轮换过多时提示逐项复核，目录比较只读指定分片", () => {
  const homes = Array.from({ length: 40 }, (_, i) => example(i + 1));
  assert.throws(() => guardCoverage(doc(homes), doc(homes.slice(5))), /深圳 逐套在售缺少 5\/40/);
  assert.throws(() => compareFolders(".", ".", ["../sz"]), /城市代码/);
  const folder = require("node:path").join(__dirname, "../data/home-markets");
  assert.deepEqual(compareFolders(folder, folder, ["sz"])[0].missing, []);
});
