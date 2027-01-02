// Replace one already verified portal id at a time. A partial review
// cannot drop unrelated listings, re-date them, or turn a price change
// into a second observation. The base snapshot remains read-only.
const assert = require("node:assert/strict");
const { fangListing, anjukeListing, wubaListing, observedDate } = require("./home-samples");
const { portalRoom } = require("./shared-rooms");
const { njQuote } = require("./nanjing-board");
const { suQuote } = require("./suzhou-board");
const { nbQuote } = require("./ningbo-board");

function refreshFang(code, base, reviews) {
  assert.ok(Array.isArray(base) && Array.isArray(reviews), "挂牌复核输入不是记录列表");
  const before = new Map();
  for (const row of base) {
    const key = row.kind + "/" + row.id;
    assert.ok(!before.has(key), "同一挂牌编号不能重复出现");
    before.set(key, row);
  }
  const changed = new Map();
  for (const next of reviews) {
    const key = next.kind + "/" + next.id, old = before.get(key);
    assert.ok(old && !changed.has(key), "找不到唯一的原挂牌 " + key);
    fangListing(old, code);
    assert.ok(fangListing(next, code), "复核挂牌不在有效范围内 " + key);
    // 部分旧版移动页只留有连写区位（龙华 + 区龙华）。重新打开同一房源，
    // 要有明确的区与板块分隔、项目编号，且原价、完整区位与房屋字段不变。
    const resplit = !old.desktop && old.kind === "esf" && next.estateId && next.zone &&
      old.district + "区" === next.district && old.zone === "区" + next.zone &&
      old.amount === next.amount && old.total === next.total;
    const located = old.district === next.district && (!old.zone || old.zone === next.zone);
    assert.ok(["name", "sourceName", "rooms", "area", "desktop", "use", "dateBasis"]
      .every(field => old[field] === next[field]) && (located || resplit) &&
      (!old.estateId || old.estateId === next.estateId), "房源标识、用途或区位变化 " + key);
    assert.ok(Date.parse(next.observed) > Date.parse(old.observed) &&
      (old.kind === "esf" ? next.date === old.date : next.date >= old.date),
    "核对时刻须递增，出售发布日期不变，整租更新日不倒退 " + key);
    changed.set(key, next);
  }
  return Array.from(before, ([key, row]) => changed.get(key) || row);
}

// Each portal has a separate id space. Merge complete, checked rows in
// memory. Never replace a city's base file with a partial set of pages.
const readers = new Map([["anjuke", anjukeListing], ["wuba", wubaListing], ["colease", portalRoom]]);
const sameUnit = ["name", "district", "zone", "rooms", "area", "housingUse", "gPage", "room", "source"];

function refreshRentals(code, section, base, reviews) {
  const read = readers.get(section);
  assert.ok(read && Array.isArray(base) && Array.isArray(reviews), "租赁复核缺少来源或房源列表");
  const units = new Map(), checked = new Set();
  function validate(row) {
    const room = section === "colease";
    assert.ok(row && row.code === code && (room ?
      row.shared === true && row.whole === undefined :
      row.whole === true && row.shared === undefined && row.room === undefined && row.source === undefined),
    "房源城市、来源或租法冲突");
    return read(row, code);
  }
  for (const row of base) {
    validate(row);
    assert.ok(!units.has(row.id), "基础清单的房屋编号重复 " + row.id);
    units.set(row.id, row);
  }
  for (const row of reviews) {
    assert.ok(validate(row) && Date.parse(observedDate(row.at)) - Date.parse(row.date) <= 183 * 86400000,
      "新增房源不符合租赁口径或已过期");
    assert.ok(!checked.has(row.id), "复核清单的房屋编号重复 " + row.id);
    checked.add(row.id);
    const old = units.get(row.id);
    if (old) {
      assert.ok(sameUnit.every(field => old[field] === row[field]), "同一房源的区位、面积、室数或用途变化 " + row.id);
      assert.ok(Date.parse(row.at) > Date.parse(old.at) && row.date >= old.date, "核对时刻须递增，房源日期不能倒退 " + row.id);
      assert.ok(row.date !== old.date || row.amount === old.amount, "相同房源日期的租金冲突 " + row.id);
    }
    units.set(row.id, row);
  }
  return [...units.values()];
}

// 公示房源分出售和租赁两个编号空间。列表和详情必须同时核实。
// 只把补充批次中的完整记录放到新视图，未复核的仍带原来的核对日。
const boards = new Map([["nanjing-board", njQuote], ["ningbo-board", nbQuote], ["suzhou-board", suQuote]]);
const boardIdentity = ["kind", "name", "district", "rooms", "area", "listArea", "use", "tenure", "finish"];
function refreshBoard(code, section, base, reviews) {
  const read = boards.get(section);
  assert.ok(read && Array.isArray(base) && Array.isArray(reviews), "公示房源需注明平台和记录列表");
  const units = new Map();
  for (const rows of [base, reviews]) {
    const seen = new Set();
    for (const row of rows) {
      const q = read(row, code);
      assert.ok(q, "公示房源核对未通过");
      const rent = row.kind === "rent";
      const key = (rent ? "rent/" : "sale/") + row.id;
      assert.ok(!seen.has(key), "同批次的公示房源编号重复 " + key);
      seen.add(key);
      const old = units.get(key);
      if (old) {
        assert.ok(boardIdentity.every(k => old[k] === row[k]), "公示房源的小区、户型、面积或用途变化 " + key);
        assert.ok(row.at > old.at && row.date >= old.date && (!old.listAt || row.listAt >= old.listAt),
          "公示房源核对日须递增，列表观察和房源日期不能倒退 " + key);
        assert.ok(row.date !== old.date || row.quote === old.quote && row.unit === old.unit,
          "同一公示日期存在不同报价 " + key);
      }
      units.set(key, row);
    }
  }
  return [...units.values()];
}

module.exports = { refreshFang, refreshRentals, refreshBoard };
