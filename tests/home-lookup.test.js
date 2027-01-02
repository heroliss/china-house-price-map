const { test } = require("node:test");
const assert = require("node:assert/strict");
const { normalizeCommName } = require("../src/community_math");
const market = require("../src/market_math");
const { lookupRows, rememberProject, eligibleName, linkedToken } = require("../scripts/lib/home-lookup");
const { assertPublicFields } = require("../scripts/lib/verify-home-markets");

const name = "小河花园一期", sk = "深圳|南山", key = "南山|" + normalizeCommName(name);
const sale = { name, value: 80000, meanArea: 84, channels: 1, count: 1 };
const home = { sk, name, deal: sale };
function directory(homes = [home]) {
  const doc = { schema: 1, code: "sz", city: "深圳", osm: "2026-12-29",
    period: { start: "2026-01-01", last: "2026-12-21", end: "2026-12-30" }, homes };
  doc.token = linkedToken(doc);
  return doc;
}

function source() {
  const maps = Object.fromEntries("contracts centanet agency offers offerNames records aliases addresses uses programs villages checks"
    .split(" ").map(k => [k, new Map()]));
  maps.records.set(key, sale);
  maps.register = new Set(["南山|" + name]);
  maps.excluded = new Set();
  return maps;
}

function collect(data = source(), footprints = []) {
  return lookupRows("深圳", data, { districts: new Set(["南山", "宝安"]), footprints: new Set(footprints) });
}

test("小区查价要求来源原名与独立依据一致，未落图的记录不能借用同名、别名或分期", () => {
  assert.deepEqual(collect(), [home]);
  const footprint = normalizeCommName(name);
  assert.deepEqual(collect(source(), [footprint]), []);
  for (const process of [
    d => d.register.clear(),
    d => d.excluded.add(key),
    d => d.checks.set(key, {}),
    d => d.uses.set("南山|其他花园", { parts: [name] }),
    d => d.aliases.set("南山|小河花园", { key }),
    d => d.addresses.set("南山|小河花园", { key: "南山|小河路", salesKey: key }),
    d => d.programs.set(key, {}),
    d => d.records.set("宝安|" + footprint, sale),
    d => d.centanet.set(key, { ...sale, name: "小河花园1期" }),
    d => d.records.set(key, { ...sale, name: "小河花园二期" }),
  ]) {
    const data = source();
    process(data);
    assert.deepEqual(collect(data), []);
  }
});

test("新挂牌仅改变间隔号、括号或小区后缀时，保留独立成交，挂牌和近期报价均不转入", () => {
  const data = source();
  const ask = { value: 55000, count: 1, fang: 1 };
  data.offers.set(key, { ask, recent: { 30: { ask } } });
  data.quarter = { records: new Map([[key, sale]]) };
  for (const alternative of ["小河花园(一期)", "小河花园（一期）", "小河·花园一期", name + "小区"]) {
    data.offerNames.set(key, alternative);
    assert.deepEqual(collect(data), [{ ...home, qDeal: sale }]);
  }
  data.offerNames.set(key, "小河花园1期");
  assert.deepEqual(collect(data), []);
  data.offerNames.set(key, name);
  assert.deepEqual(collect(data), [{ ...home, qDeal: sale, ask, recent: { 30: { ask } } }]);
  data.offerNames.set(key, "小河花园（一期）");
  data.register.clear();
  assert.deepEqual(collect(data), []);
});

test("季度原名只有括号不同，保留已核实的其他记录，不拼入该季度价格", () => {
  const data = source();
  const quarter = { ...sale, value: 79000, name: "小河花园（一期）" };
  data.quarter = { records: new Map([[key, quarter]]) };
  assert.deepEqual(collect(data), [home]);
  quarter.name = name;
  assert.deepEqual(collect(data), [{ ...home, qDeal: quarter }]);
  quarter.name = "小河花园1期";
  assert.deepEqual(collect(data), []);
  data.records.clear();
  assert.deepEqual(collect(data), []);
  quarter.name = name;
  assert.deepEqual(collect(data), [{ sk, name, qDeal: quarter }]);
});

test("查价忽略截断的名称、标题、商业用途和房号，保留分期，不合并相近拼写", () => {
  for (const n of ["某某苑(1-3号...", "某某苑（一期", "某某苑）", "某某苑…", "银河写字楼", "办公楼", "市立医院医疗科技楼",
    "某小区 6号楼", "南山一号·整栋", "某花园13002345678", "某花园二单元", "园区 <a>", "东区", "ＡＴＭ广", "小区｜<甲>", " 依山苑"]) {
    assert.equal(eligibleName(n), false, n);
  }
  for (const n of [name, "小河花园（二期）", "龙湖·天际 (东区)", "创业路15-17号院"]) assert.ok(eligibleName(n));
  const labels = new Map();
  rememberProject(labels, key, name);
  assert.equal(labels.get(key), name);
  rememberProject(labels, key, "小河花园1期");
  rememberProject(labels, key, name);
  assert.equal(labels.get(key), null);
});

test("地图行情和查价目录各有独立校验，拒绝错批次、重复原名和坐标混入", async () => {
  for (const homes of [[], [home]]) {
    const doc = directory(homes);
    assert.equal(market.validLookup(doc, "sz", "深圳", doc.token), true);
    assert.equal(await market.validAsync(doc, "sz", "深圳", doc.token), true);
    assert.equal(market.valid(doc, "sz", "深圳"), false);
    assert.equal(market.validLookup(doc, "sh", "上海", doc.token), false);
    assert.equal(market.validLookup(doc, "sz", "深圳", "0".repeat(24)), false);
    assert.equal(await market.validAsync(doc, "sz", "深圳"), false);
  }
  for (const extras of [{ center: [11390000, 2245000] }, { ids: [123] }, { guide: {} }, { fullAddress: "不会发布" },
    { sk: "深圳|南山|蛇口" }, { name: "小河花园二期" }, { ijRents: {} }, { deal: { ...sale, partialPlate: "蛇口", omitted: 1 } }]) {
    const doc = directory([{ ...home, ...extras }]);
    assert.equal(market.validLookup(doc, "sz", "深圳", doc.token), false);
    assert.equal(await market.validAsync(doc, "sz", "深圳", doc.token), false);
  }
  const duplicate = "小河花园1期";
  const doc = directory([home, { sk: "深圳|宝安", name: duplicate, deal: { ...sale, name: duplicate } }]);
  assert.equal(market.validLookup(doc, "sz", "深圳", doc.token), false);
  const mismatch = directory();
  const map = { ...mismatch, lookup: [mismatch.token], homes: [{ ...home, ids: [7] }] };
  delete map.token;
  assert.equal(market.valid(map, "sz", "深圳"), false);
  map.lookup = mismatch.token;
  assert.equal(market.valid(map, "sz", "深圳"), true);
  assert.equal(market.validLookup(map, "sz", "深圳", mismatch.token), false);
  assert.equal(market.canLocate(home), false);
});

test("查价批次包含统计期和逐组价格，发布只准保留公开字段", () => {
  const doc = directory();
  assertPublicFields(doc);
  assert.notEqual(linkedToken({ ...doc, osm: "2026-12-28" }), doc.token);
  assert.notEqual(linkedToken({ ...doc, period: { ...doc.period, last: "2026-12-20" } }), doc.token);
  const update = { ...home, deal: { ...sale, value: sale.value + 1 } };
  assert.notEqual(directory([update]).token, doc.token);
  update.deal.phone = "禁止公开";
  assert.throws(() => assertPublicFields(directory([update])), /不应发布/);
});

test("无日期整租和有日期整套月租分开，回溯时段复用逐套重算结果", () => {
  const data = source();
  data.offerNames.set(key, name);
  data.records.clear();
  const one = { value: 4200, count: 2, istay: 2, first: "2026-11-11", last: "2026-12-25", at: "2026-12-31" };
  const recent = { 30: { one: { ...one, value: 4400, count: 1, istay: 1, first: one.last } } };
  data.offers.set(key, { rent: { value: 92 }, layouts: { one, two: { value: 5100 } }, recent, xfl: "123" });
  const [item] = collect(data);
  assert.deepEqual(item, { name, sk, layouts: { one }, recent });
  assert.equal(market.forWindow(item, 30).layouts.one.value, 4400);
  assert.equal(market.forWindow(item, 90).layouts.one.value, 4200);
  data.offers.set(key, { rent: { value: 92 }, layouts: { two: { value: 5100 } } });
  assert.deepEqual(collect(data), []);
});

test("新增整租标题需独立原名印证，且不应遮掉已核实的签约或成交", () => {
  const data = source();
  data.register.clear();
  data.offerNames.set(key, name);
  const one = { value: 4900, count: 1, istay: 1, first: "2026-12-25", last: "2026-12-25", at: "2026-12-31" };
  data.offers.set(key, { layouts: { one } });
  assert.deepEqual(collect(data), []);
  data.centanet.set(key, sale);
  assert.deepEqual(collect(data), [{ ...home, centanet: sale, layouts: { one } }]);
  data.centanet.clear();
  data.records.clear();
  const signed = [{ name }];
  data.agency.set(key, { ijRents: signed });
  assert.deepEqual(collect(data), [{ sk, name, ijRents: signed, layouts: { one } }]);
  data.checks.set(key, { ijRent: "2027-01-01" });
  assert.deepEqual(collect(data), []);
  data.checks.clear();
  data.agency.set(key, { ijRents: [{ name: "小河花园1期" }] });
  assert.deepEqual(collect(data), []);
  data.agency.set(key, { ijRents: signed });
  data.offers.set("宝安|" + normalizeCommName(name), { layouts: { one } });
  assert.deepEqual(collect(data), []);
});

test("新整租不遮掉已独立核实的同名整租，未标日期或暂缓的租金不能互证", () => {
  const data = source();
  data.register.clear();
  data.records.clear();
  data.offerNames.set(key, name);
  const four = { value: 15000, count: 1, istay: 1, first: "2026-12-29", last: "2026-12-29", at: "2027-01-02" };
  const rent = { value: 133.9, count: 3, istay: 1, anjuke: 2, first: "2026-12-12", last: four.last, at: four.at };
  const offer = { rent, layouts: { four } };
  data.offers.set(key, offer);
  assert.deepEqual(collect(data), [{ sk, name, ...offer }]);
  data.checks.set(key, { rent: "2027-01-02" });
  assert.deepEqual(collect(data), []);
  data.checks.clear();
  data.offers.set(key, { ...offer, rent: { value: 90, count: 1, istay: 0 } });
  assert.deepEqual(collect(data), []);
  data.offers.set(key, { ...offer, rent: { ...rent, anjuke: 0, istay: 2, celine: 1 } });
  assert.deepEqual(collect(data), []);
});

test("仅对明确的价格离散提示按类别暂缓，独立成交可留，跨区同名和地址争议仍整项排除", () => {
  const at = "2027-01-01";
  for (const reason of ["ask", "rent", "ijSale", "ijRent", "centanet", "contract"]) {
    const data = source(), held = { [reason]: at };
    data.checks.set(key, held);
    const rows = collect(data);
    assert.deepEqual(rows, [{ ...home, held }]);
    const doc = directory(rows);
    assert.ok(market.validLookup(doc, "sz", "深圳", doc.token));
    assertPublicFields(doc);
    data.checks.set("宝安|" + normalizeCommName(name), held);
    assert.deepEqual(collect(data), []);
  }
  for (const issue of [{}, { ask: "2027-02-30" }, { ask: at, phaseMix: at }, { ijPlace: at }, { noProject: at },
    { rent: at, tenure: at }, { salePlace: at }, { saleName: at }, { datedRent: at }, { unknown: at }]) {
    const data = source();
    data.checks.set(key, issue);
    assert.deepEqual(collect(data), []);
    const doc = directory([{ ...home, held: issue }]);
    assert.equal(market.validLookup(doc, "sz", "深圳", doc.token), false);
  }
});

test("暂缓的价目不得从近期统计、户型、其他来源分组或地图记录返回", () => {
  const at = "2027-01-01";
  const data = source();
  const ask = { value: 51001, count: 1, fang: 1 }, rent = { value: 82, count: 2, istay: 0, fang: 2, first: "2026-11-21", last: "2026-12-21" };
  const recent = { 30: { ask, rent, one: rent }, 90: { ask } };
  data.offers.set(key, { ask, rent, layouts: { one: rent }, recent });
  data.offerNames.set(key, name);
  data.agency.set(key, { ijRents: [{ name }], ijSale: sale });
  data.centanet.set(key, sale);
  const held = { ask: at, ijSale: at, ijRent: at, centanet: at };
  data.checks.set(key, held);
  assert.deepEqual(collect(data), [{ ...home, rent, layouts: { one: rent }, held, recent: { 30: { rent, one: rent } } }]);
  data.checks.set(key, { rent: at });
  const [r] = collect(data);
  assert.deepEqual(r.recent, { 30: { ask }, 90: { ask } });
  assert.equal(r.rent || r.layouts, undefined);
  assert.equal(recent[30].rent, rent);
  assert.equal(recent[90].ask, ask);
  const example = { ...home, held, ijSale: sale };
  const doc = directory([example]);
  assert.equal(market.validLookup(doc, "sz", "深圳", doc.token), false);
  const map = { ...directory([{ ...home, held, ids: [12] }]) };
  delete map.token;
  assert.equal(market.valid(map, "sz", "深圳"), false);
});
