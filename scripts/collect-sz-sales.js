#!/usr/bin/env node
// Optional, read-only. The published application never calls this service.
// Cache only grouped numbers, never request individual transaction records.
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { setTimeout: delay } = require("node:timers/promises");
const { bandGroup, buildTransactions, restoreGroups, validDay, verifyStats } = require("./lib/sz-deals");

const { normalizeCommName } = require("../src/community_math");

const endpoint = "https://www.openshenzhen.cn/api/research/mcp";
const detail = ["district", "plate", "community"];
const required = (filters, group) => ({
  group_by: group, filters, dataset: "resale", top_n: 200,
  metrics: ["deal_count", "median_unit_price", "avg_unit_price", "total_area"],
});
const identity = ({ group_by, filters: f }) =>
  JSON.stringify([group_by, f.date_from, f.date_to, f.district, f.plate, f.q]);

function readReply(text, id) {
  const payload = text.trim().startsWith("{") ? text :
    text.split(/\r?\n/).find(t => t.startsWith("data:"))?.slice(5);
  const json = JSON.parse(payload || "null");
  if (json?.id !== id || json.error || json.result?.isError || !json.result?.structuredContent) {
    throw Error("查询无结果或已到额度，停止本轮，不自动重试");
  }
  return verifyStats(json.result.structuredContent);
}

// The public pool and the per-address budget are independent. Surface only
// Retry-After, never echo the upstream body or attempt an automatic retry.
function httpFailure({ status, headers }) {
  const raw = headers?.get("retry-after") || "";
  let hint = "";
  if (status === 429 || status === 503) {
    if (/^\d{1,7}$/.test(raw)) hint = "，至少等待 " + raw + " 秒";
    else if (raw.endsWith(" GMT") && Number.isFinite(Date.parse(raw))) {
      hint = "，最早恢复时间 " + new Date(raw).toISOString();
    }
  }
  return new Error("open深楼市返回 HTTP " + status + hint + "，停止本轮，不自动重试");
}

async function request(args, id) {
  const body = JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call",
    params: { name: "sz_stats_aggregate", arguments: args } });
  const res = await fetch(endpoint, {
    method: "POST", redirect: "error", body, signal: AbortSignal.timeout(30000),
    headers: { Accept: "application/json, text/event-stream", "Content-Type": "application/json",
      "User-Agent": "ChinaHousePriceMap/1.0 (+https://github.com/heroliss/china-house-price-map)" },
  });
  if (!res.ok) throw httpFailure(res);
  return readReply(await res.text(), id);
}

// Prefer calendar months for a split. A community in multiple intervals cannot
// be restored from their medians. restoreGroups checks an exact partition.
function splitPeriod(start, end) {
  const intervals = [];
  let date = start;
  while (date <= end) {
    const boundary = new Date(date);
    boundary.setUTCMonth(boundary.getUTCMonth() + 4, 1);
    const until = new Date(boundary.getTime() - 86400000).toISOString().slice(0, 10);
    intervals.push({ date_from: date, date_to: until < end ? until : end });
    date = boundary.toISOString().slice(0, 10);
  }
  return intervals.length === 1 ? [] : intervals;
}

// Optional follow-ups use the same read-only statistics tool and quota.
// Allow only known districts, known plates and literal substrings of names
// present in the reconciled snapshot. Do not request individual sales.
function checkPlan(plan, docs, start, end) {
  if (!Array.isArray(plan) || !plan.length) throw Error("补查清单为空");
  const coverage = buildTransactions(docs, { start, end });
  assert.ok(coverage.checked >= coverage.total * .95, "需要先完成片区核对");
  const areas = docs.find(d => d.group_by.join() === "district,plate" && d.rows.length === d.total_groups && !d.filters.q &&
    !d.filters.district && !d.filters.plate && d.filters.date_from === start && d.filters.date_to === end);
  const names = docs.filter(d => d.group_by.includes("community") && !d.filters.q).flatMap(d => d.rows);
  return plan.map(({ kind, district, plate, q }) => {
    assert.ok(areas.rows.some(t => t.district === district && (!plate || t.plate === plate)), "补查区域不在汇总内");
    // One district breakdown can resolve many multi-plate names. It is
    // checked against complete plate groups before any median is used.
    if (kind === "districtNames") {
      assert.ok(plate === undefined && q === undefined, "按区核对小区时不应指定片区或关键词");
      return [["district", "community"], { district }];
    }
    if (kind === "bands") {
      assert.ok(!q && (!plate || plate !== "未知片区"), "面积段需按区或片区核对");
      return [bandGroup.split(","), plate ? { district, plate } : { district }];
    }
    assert.ok(!plate && typeof q === "string" && q.trim().length >= 2 && q.length <= 60 &&
      names.some(r => r.district === district && r.community.includes(q)), "只核对现有小区或名称片段");
    const group = kind === "names" ? ["district", "community"] :
      kind === "plates" ? detail : kind === "combined" ? ["district"] : null;
    assert.ok(group, "补查类型不符");
    return [group, { district, q }];
  });
}

async function collect({ start, end, budget, folder, plan, send = request, pause = delay }) {
  assert.ok(validDay(start) && validDay(end) && end >= start && Date.parse(end) - Date.parse(start) < 366 * 86400000,
    "请指定有效的起止日，最多 366 天");
  assert.ok(Number.isInteger(budget) && budget >= 0 && budget <= 180, "本次请求上限需要在 0–180 之间");
  fs.mkdirSync(folder, { recursive: true });
  const docs = new Map();
  for (const base of fs.readdirSync(folder).filter(f => /^\d{4}-.*\.json$/.test(f))) {
    const doc = verifyStats(JSON.parse(fs.readFileSync(path.join(folder, base), "utf8")));
    const key = identity(doc);
    assert.ok(!docs.has(key) && doc.filters.date_from >= start && doc.filters.date_to <= end, "缓存有重复或跨期分组");
    docs.set(key, doc);
  }
  let calls = 0, fileNumber = docs.size;
  const followups = plan && checkPlan(plan, [...docs.values()], start, end);
  async function get(group, filter = {}) {
    const args = required({ date_from: start, date_to: end, ...filter }, group);
    const key = identity(args);
    if (docs.has(key)) return docs.get(key);
    if (calls >= budget) throw Error("已到本轮上限，保留缓存。本轮未完成，请核对剩余额度");
    if (calls) await pause(5000);
    const doc = verifyStats(await send(args, ++calls));
    assert.equal(identity(doc), key, "返回的筛选或分组与请求不符");
    // Check new evidence before adding it to a complete, reusable window.
    // This also catches late reports for a period that was already closed.
    if (followups) buildTransactions([...docs.values(), doc], { start, end });
    let name;
    do {
      name = start.slice(0, 4) + "-snapshot-" + String(++fileNumber).padStart(4, "0") + ".json";
    } while (fs.existsSync(path.join(folder, name)));
    fs.writeFileSync(path.join(folder, name), JSON.stringify(doc), { flag: "wx" });
    docs.set(key, doc);
    return doc;
  }
  const zones = await get(["district"]);
  const areas = await get(["district", "plate"]);
  const validate = () => buildTransactions([...docs.values()], { start, end });
  validate(); // Fail before requesting details if the top-level totals disagree.
  if (followups) {
    for (const [group, filter] of followups) {
      if (calls >= budget) break;
      if (group.length === 1) {
        // A broad query may find other projects. Never request a merged
        // statistic unless every name in the cached result agrees.
        const named = docs.get(identity(required({ date_from: start, date_to: end, ...filter }, ["district", "community"])));
        if (!named || named.total_groups !== named.rows.length || named.rows.length < 2 ||
            named.rows.some(t => t.district !== filter.district) ||
            new Set(named.rows.map(t => normalizeCommName(t.community))).size !== 1) continue;
      }
      await get(group, filter);
    }
  } else if (budget) {
    for (const zone of zones.rows) {
      const district = zone.district;
      if (zone.deal_count < 1100) {
        const region = await get(detail, { district });
        if (region.rows.length === region.total_groups) continue;
      }
      for (const area of areas.rows.filter(t => t.district === district)) {
        const plate = area.plate;
        if (plate === "未知片区") continue;
        const page = await get(detail, { district, plate });
        if (page.rows.length >= page.total_groups || restoreGroups([page], area, start, end).length) continue;
        for (const range of splitPeriod(start, end)) await get(detail, { district, plate, ...range });
      }
    }
    // An exact same-district aggregate can resolve names present in several
    // plates. Do not spend the last available calls on optional checks.
    for (const zone of zones.rows) {
      if (calls >= budget) break;
      if (zone.deal_count >= 1100) await get(["district", "community"], { district: zone.district });
    }
  }
  const results = validate();
  return { calls, docs: docs.size, from: start, through: results.period.last,
    bands: [...results.records.values()].filter(t => t.bands).length,
    reconciled: results.checked, total: results.total, names: results.records.size, unresolved: results.skipped.length };
}

if (require.main === module) {
  const [start, end, input = "0", file] = process.argv.slice(2);
  const budget = Number(input);
  const folder = path.join(__dirname, "..", ".atlas-cache", "sz-" + start + "_" + end, "open");
  const plan = file ? JSON.parse(fs.readFileSync(file, "utf8")) : undefined;
  collect({ start, end, budget, folder, plan }).then(summary => {
    console.log("open深楼市（星房谈）公开成交统计", summary);
    console.log("仅写入本地分组缓存", folder);
  }).catch(error => { console.error(error.message); process.exitCode = 1; });
}

module.exports = { httpFailure, checkPlan, collect, readReply, splitPeriod };
