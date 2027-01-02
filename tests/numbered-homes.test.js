const test = require("node:test");
const assert = require("node:assert/strict");
const { normalizeCommName, sameNumberedName } = require("../src/community_math");
const { collectNumbered, rememberOutlines, numberedSite, resolveNumbered } = require("../scripts/lib/numbered-homes");

test("不同字形的分区、院号和分期能核对，来源聚合仍保留两个原键", () => {
  for (const [a, b] of [
    ["桃源居十一区", "桃源居11区"], ["学院路六号院", "学院路６号院"],
    ["海棠·新城（九期B区）", "海棠新城9期B区"], ["万园贰拾捌期", "万园28期"],
    ["花园10区", "花园十区"], ["南岸九十九号", "南岸99号"]
  ]) {
    assert.equal(sameNumberedName(a, b), true, a);
    assert.equal(sameNumberedName(b, a), true, b);
    assert.notEqual(normalizeCommName(a), normalizeCommName(b));
  }
  for (const [a, b] of [
    ["顺城1-2区", "顺城12区"], ["顺城１·２区", "顺城12区"], ["花园十-一区", "花园11区"],
    ["中城十一区", "中城11期"], ["中城九期", "中城9期小区"], ["中城六期", "中城"],
    ["中城七期A区", "中城7期B区"], ["中城二三期", "中城23期"], ["中城三四村", "中城34村"],
    ["林里3000(一期)", "林里30001期"], ["RIVER湾", "R4ER湾"], ["VIV区", "V4区"],
    ["星光一百三号", "星光103号"], ["星光012号", "星光十二号"], ["星光六号院", "星光6号"]
  ]) {
    assert.notEqual(normalizeCommName(a), normalizeCommName(b), a);
    assert.equal(sameNumberedName(a, b), false, a);
  }
  assert.equal(normalizeCommName("林里3000(一期)"), normalizeCommName("林里3000一期"));
  assert.equal(normalizeCommName("西环三·四村"), normalizeCommName("西环(三四村)"));
  assert.equal(normalizeCommName("花园二期"), normalizeCommName("花园2期"));
});

const sk = "深圳|宝安", name = "桃源居11区", numberName = "桃源居十一区";
const deal = { name: numberName, value: 41880, count: 3 };
const raw = { sk, name: numberName, deal };
function setup(sites = [name]) {
  const data = Object.fromEntries("checks aliases addresses excluded uses programs villages guides".split(" ").map(k => [k, new Map()]));
  const index = { names: new Set([normalizeCommName(numberName)]) };
  const include = collectNumbered(new Map([["深圳", index]]));
  const candidates = new Map();
  for (const [i, label] of sites.entries()) {
    const norm = normalizeCommName(label);
    if (!include(norm)) continue;
    if (!candidates.has(norm)) candidates.set(norm, []);
    candidates.get(norm).push({ row: [11380000, 2260000, label, i + 71] });
  }
  rememberOutlines(index, sk, candidates, pts => pts);
  return { data, index };
}

test("编号只用于同区唯一轮廓，现有报价和独立来源均保留原值", () => {
  const { data, index } = setup();
  assert.equal(numberedSite(index, "深圳|南山", numberName), undefined);
  const ask = { count: 1, value: 41000 };
  for (const homes of [[], [{ name, sk, ids: [71], ask }]]) {
    const original = homes[0];
    assert.deepEqual(resolveNumbered(homes, [raw], index, [], data), []);
    assert.equal(homes.length, 1);
    assert.equal(homes[0].numberName, numberName);
    assert.equal(homes[0].name, name);
    assert.equal(homes[0].deal, deal);
    assert.equal(homes[0].ask, original ? ask : undefined);
    assert.deepEqual(homes[0].ids, [71]);
    assert.deepEqual(homes[0].center, [11380000, 2260000]);
  }
  assert.deepEqual(raw, { sk, name: numberName, deal });
});

test("重名、相邻分区、用途或价格冲突、同组重复时保留目录，不挑价也不转移", () => {
  function reject(sites, rows = [raw], homes = [], notices = [], issue) {
    const { data, index } = setup(sites);
    if (issue) data[issue].set("宝安|" + normalizeCommName(name), {});
    const before = structuredClone(homes);
    assert.deepEqual(resolveNumbered(homes, rows, index, notices, data), rows);
    assert.deepEqual(homes, before);
  }
  reject([]);
  reject([name, name]);
  reject([name, "桃源居１１区"]);
  reject(["桃源居1区"]);
  reject(["桃源居11区小区"]);
  reject([name], [raw, { ...raw, name: "桃源居壹拾壹区" }]);
  reject([name], [{ ...raw, held: { ask: "2027-01-01" } }]);
  reject([name], [{ ...raw, sk: "深圳|南山" }]);
  reject([name], [raw], [{ sk, name, ids: [71], deal: { ...deal, value: 50000 } }]);
  reject([name], [raw], [{ sk, name, ids: [71, 73] }]);
  reject([name], [raw], [], [{ id: 71 }]);
  for (const issue of ["programs", "checks", "aliases", "excluded", "addresses", "villages", "uses"]) {
    reject([name], [raw], [], [], issue);
  }
});
