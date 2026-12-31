const test = require("node:test");
const assert = require("node:assert/strict");
const A = require("../src/atlas_math");

test("线路原色不变，所有地铁标牌的文字对比度至少为 4.5", () => {
  const lines = require("../data/china_metro.json").cities.flatMap(city => city.lines);
  const colors = new Set([...lines.map(line => line.cl), "#757575", "#767676", "#777777", "#000000", "#FFFFFF"]);
  for (const cl of colors) {
    const result = A.badgeColors(cl);
    assert.equal(result.cl, cl);
    assert.ok(["#000000", "#ffffff"].includes(result.ink));
    const rgb = cl.slice(1).match(/../g).map(v => parseInt(v, 16) / 255)
      .map(c => c > .04045 ? ((c + .055) / 1.055) ** 2.4 : c / 12.92);
    const y = rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722;
    assert.ok((result.ink === "#ffffff" ? 1.05 / (.05 + y) : (.05 + y) / .05) >= 4.5, cl);
  }
  assert.deepEqual(A.badgeColors('red"'), A.badgeColors(null));
});

test("中位数正确处理偶数、缺项和零值，不修改样本顺序", () => {
  const values = [10, NaN, 0, null, 4, 5, undefined, Infinity];
  assert.equal(A.median(values), 4.5);
  assert.equal(values[0], 10);
  assert.equal(A.median([]), null);
  assert.equal(A.median([2, 0, -3]), 0);
  assert.equal(A.quantile([100, 200], .25), 125);
});

test("局部分档保持同价同色，重复值不挤占色阶", () => {
  const sample = [2100, 2100, 3100, 3500, 3900, 5000, 5300, 6000, 6000, 6001];
  const cuts = A.localBreaks(sample);
  assert.equal(cuts.length, 7);
  const cfg = { breaks: [0, ...cuts, 99999], colors: A.priceColors };
  assert.deepEqual(sample.map(n => A.bin(n, cfg)), [0, 0, 1, 2, 3, 4, 5, 6, 6, 7]);
  assert.equal(A.bin(null, cfg), -1);
  assert.equal(A.bin(Infinity, cfg), -1);
  assert.equal(A.localBreaks(sample.slice(0, 8)), null);
  for (const item of cuts) assert.equal(A.bin(item, cfg), cuts.indexOf(item) + 1);
});

test("双滑块在大额窄区间内仍能分开操作并覆盖原量程", () => {
  for (const [min, max, lo, hi] of [[2500, 220000, 88000, 88100], [0.8, 5, 1.21, 1.24], [-10, 50, -14, 80], [1, 4, 1, 3]]) {
    const scale = A.sliderScale(min, max, lo, hi);
    assert.ok(scale.position(hi) - scale.position(lo) >= 620);
    assert.equal(scale.value(0), Math.min(lo, min));
    assert.equal(scale.value(1000), Math.max(hi, max));
    for (let p = 1; p <= 1000; p++) {
      assert.ok(scale.value(p) > scale.value(p - 1));
      assert.equal(scale.position(scale.value(p)), p);
    }
  }
  assert.equal(A.sliderScale(0, 1, 1, 1), null);
  assert.equal(A.percent(0, 82), 0);
  assert.equal(A.percent(null, 82), 82);
  assert.equal(A.percent(112, 82), 100);
});

test("月度走势只引用目标月份，缺首月或缺当月时不虚构涨跌", () => {
  const rows = [["2026-01", 100, null], ["2026-03", 105, 130], ["2026-04", null, 120]];
  const price = (month, col = 1, change = false) => A.trendValue(rows, "2026-" + month, "2026-01", col, 210, change);
  assert.equal(price("01"), 200);
  assert.equal(price("02"), null);
  assert.equal(price("03"), 210);
  assert.equal(price("04"), null);
  assert.equal(price("03", 1, true), 5);
  assert.equal(price("03", 2, true), null);
});

test("周边估算只受附近有效样本影响，极端样本限制权重", () => {
  const center = { x: 0, y: 0 };
  const estimate = pins => A.estimatePrice(20000, center, pins, 6);
  assert.equal(estimate([]), 20000);
  assert.equal(estimate([{ x: 2, y: 0, p: 100000 }, { ...center, p: null }]), 20000);
  assert.equal(A.estimatePrice(null, center, []), null);
  const high = estimate([{ ...center, p: 1e8 }]);
  assert.ok(high > 20000 && high < 25000);
  assert.ok(high > estimate([{ x: .18, y: 0, p: 1e8 }]));
});

test("走势按实际年月对齐，选择共同基期，断月留空", () => {
  assert.deepEqual(A.monthsEndingAt("2026-02", 4), ["2025-11", "2025-12", "2026-01", "2026-02"]);
  assert.deepEqual(A.monthsEndingAt("2026-13"), []);
  const a = [["2025-11", 50], ["2025-12", 100], ["2026-02", 110]];
  const b = [["2025-12", 60], ["2026-01", 30], ["2026-02", 45], ["2026-03", 60]];
  assert.deepEqual(A.alignedTrends([a, b]), {
    months: ["2025-12", "2026-01", "2026-02"],
    indices: [[100, null, 110], [100, 50, 75]],
  });
  assert.equal(A.alignedTrends([a, [["2020-03", 80], ["2020-04", 100]]]), null);
  assert.equal(A.alignedTrends([a, []]), null);
});

test("组合筛选严格执行勾选项，边界计入，缺失值不会被默认分数代替", () => {
  const r = { priceToIncome: 10, rentYield: 3, drawdownPct: -20 };
  const limits = { income: 10, yield: 3, drawdown: 20 };
  assert.ok(A.withinLimits(r, limits));
  for (const [key, value] of [["priceToIncome", 10.1], ["rentYield", 2.99], ["drawdownPct", -19.9]]) {
    assert.equal(A.withinLimits({ ...r, [key]: value }, limits), false);
    assert.equal(A.withinLimits({ ...r, [key]: null }, limits), false);
  }
  assert.ok(A.withinLimits({ rentYield: 3 }, { yield: 3 }));
  assert.ok(A.withinLimits({}, {}));
});
