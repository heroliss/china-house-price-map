// Replace one already verified portal id at a time. A partial review
// cannot drop unrelated listings, re-date them, or turn a price change
// into a second observation. The base snapshot remains read-only.
const assert = require("node:assert/strict");
const { fangListing } = require("./home-samples");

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
    assert.ok(["name", "sourceName", "district", "rooms", "area", "desktop", "use", "dateBasis"]
      .every(field => old[field] === next[field]) && (!old.zone || old.zone === next.zone) &&
      (!old.estateId || old.estateId === next.estateId), "房源标识、用途或区位变化 " + key);
    assert.ok(Date.parse(next.observed) > Date.parse(old.observed) &&
      (old.kind === "esf" ? next.date === old.date : next.date >= old.date),
    "核对时刻须递增，出售发布日期不变，整租更新日不倒退 " + key);
    changed.set(key, next);
  }
  return Array.from(before, ([key, row]) => changed.get(key) || row);
}

module.exports = { refreshFang };
