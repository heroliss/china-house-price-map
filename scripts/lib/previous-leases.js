// Optional, manually reviewed fallback for a partial refresh. Only individual
// whole-home examples with a stable portal id are recoverable from a public
// shard. Counts, medians and per-m² estimates are never input observations.
const assert = require("node:assert/strict");
const Market = require("../../src/market_math");
const { normalizeCommName } = require("../../src/community_math");

const age = (a, b) => (Date.parse(a) - Date.parse(b)) / 86400000;

function* examples(home) {
  function* group(g) {
    if (g && !g.since) {
      for (const x of [g.example, g.low, g.high]) {
        if (x?.source === "anjuke" || x?.source === "fang") yield { ...x, at: g.at };
      }
    }
    for (const band of g?.bands || []) yield* group(band);
  }
  yield* group(home.rent);
  for (const g of Object.values(home.layouts || {})) yield* group(g);
  for (const view of Object.values(home.recent || {})) {
    for (const [key, g] of Object.entries(view)) if (key !== "ask") yield* group(g);
  }
}

function previousLeases({ snapshot, asOf, omit = [] }, code, city, osm, current) {
  assert.ok(Market.day(asOf) && snapshot?.osm === osm && Market.valid(snapshot, code, city),
    "整租旧分片的日期、城市、地块版本或数据无效");
  assert.ok(Array.isArray(omit) && omit.every(t => /^(?:anjuke|fang)\/[\d_]+$/.test(t)), "无效的房源排除清单");
  const existing = new Set([...omit, ...current.anjuke.map(t => "anjuke/" + t.id),
    ...current.fang.filter(t => t.kind === "zf").map(t => "fang/" + t.id)]);
  const byHome = new Map(), seen = new Map();
  for (const h of snapshot.homes) {
    if (h.offerName || h.usage || h.program || h.village || Market.noEstimate(h.name)) continue;
    const key = h.sk.split("|")[1] + "|" + normalizeCommName(h.name);
    for (const t of examples(h)) {
      const id = t.source + "/" + t.id;
      // A fresh observation or an explicit rejection must take precedence.
      if (existing.has(id)) continue;
      assert.ok(Market.day(t.date) && t.date <= t.at && age(t.at, t.date) <= 183 &&
        t.amount / t.area >= 5 && t.amount / t.area <= 500, "旧整租示例的日期或单价无效");
      assert.ok(asOf >= t.at, "旧样本核对日晚于本轮数据日期");
      if (age(asOf, t.at) > 7 || age(asOf, t.date) > 183) continue;
      if (seen.has(id)) {
        assert.deepEqual(seen.get(id), { key, t }, "同一旧房源的归属、日期或报价有冲突");
        continue;
      }
      seen.set(id, { key, t });
      if (!byHome.has(key)) byHome.set(key, { name: h.name, sk: h.sk, ids: h.ids, rows: [] });
      const group = byHome.get(key);
      assert.equal(h.name, group.name, "旧分片出现同名小区");
      assert.deepEqual(h.ids, group.ids, "旧分片出现不同地块");
      group.rows.push(t);
    }
  }
  return byHome;
}

function confirmLeases(groups, homes) {
  for (const { sk, norm, points } of homes) {
    const group = groups.get(sk.split("|")[1] + "|" + norm);
    if (!group) continue;
    const ids = points.map(p => p.row[3]).sort((a, b) => a - b);
    assert.ok(sk === group.sk && points[0].row[2] === group.name, "旧整租样本的区位或原名不符");
    assert.deepEqual(ids, group.ids, group.name + " 的整租样本对应地块已变化，请重新核对");
  }
}

module.exports = { previousLeases, confirmLeases };
