"use strict";
// Combine reviewed whole-home records in an isolated destination. Never rewrite
// either input. Rooms, station pages and estimates use different record types.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { codes } = require("../src/market_math");
const { anjukeListing, wubaListing } = require("./lib/home-samples");
const { publishFiles } = require("./lib/market-files");

const portals = new Map([["anjuke", anjukeListing], ["wuba", wubaListing]]);
const identity = ["code", "district", "zone", "name", "rooms", "area"];
const permitted = new Set([...identity, "amount", "date", "at", "whole", "detail", "id", "gPage", "housingUse"]);

function mergeLeases(source, code, before, delta) {
  const validate = portals.get(source);
  assert.ok(validate && codes.includes(code) && Array.isArray(before) && Array.isArray(delta), "需要同一城市、同一平台的两份整租记录");
  const groups = new Map();
  function add(row, prior) {
    assert.ok(row && Object.keys(row).every(key => permitted.has(key)) &&
      (row.housingUse === undefined || (source === "anjuke" && row.housingUse === "普通住宅")),
    "整租批次含非预期字段，请核对来源");
    // A valid raw record may be ineligible for map pricing. Preserve it for
    // review. The regular importer still enforces all its matching rules.
    validate(row, code);
    const rows = groups.get(row.id);
    if (prior && rows) throw Error(`${source}/${code}/${row.id} 原批次房源编号重复`);
    if (rows) rows.push(row);
    else groups.set(row.id, [row]);
  }
  for (const row of before) add(row, true);
  for (const row of delta) add(row, false);
  const merged = [];
  for (const [id, rows] of groups) {
    const amounts = rows.map(r => r.amount);
    const label = `${source}/${code}/${id}`;
    assert.ok(rows.every(row => identity.every(k => row[k] === rows[0][k])),
      label + " 的归属、室数或面积变化，请复核原房源");
    assert.ok(Math.max(...amounts) <= Math.min(...amounts) * 1.3, label + " 报价相差超过 30%，请复核");
    const byDay = new Map();
    for (const row of rows) {
      const earlier = byDay.get(row.date);
      assert.ok(!earlier || earlier.amount === row.amount, label + " 同一天有多个报价");
      // Keep the approved copy unless this observation adds residential
      // evidence. A second download alone does not refresh a listing date.
      if (!earlier || (!earlier.housingUse && row.housingUse)) byDay.set(row.date, row);
    }
    merged.push(byDay.get([...byDay.keys()].sort().at(-1)));
  }
  return merged;
}

function combineDirectories(base, delta, output) {
  const inputs = [base, delta].map(dir => fs.realpathSync(dir));
  const dest = path.resolve(output);
  assert.ok(!fs.existsSync(dest), "请使用新的输出目录，保留原始批次");
  const files = [], summary = [];
  for (const source of portals.keys()) {
    const dirs = inputs.map(root => path.join(root, source));
    const names = new Set(dirs.flatMap(dir => fs.existsSync(dir) ?
      fs.readdirSync(dir).filter(name => name.endsWith(".json")) : []));
    const cityById = new Map();
    for (const name of [...names].sort()) {
      const code = name.slice(0, -5);
      const [old, extra] = dirs.map(dir => {
        const file = path.join(dir, name);
        return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : [];
      });
      const rows = mergeLeases(source, code, old, extra);
      for (const r of rows) {
        assert.ok(!cityById.has(r.id), `${source}/${r.id} 同时出现在 ${cityById.get(r.id)} 与 ${code}`);
        cityById.set(r.id, code);
      }
      files.push({ target: path.join(dest, source, name), before: null, text: JSON.stringify(rows) + "\n" });
      summary.push({ source, code, old: old.length, incoming: extra.length, added: rows.length - old.length,
        updated: old.filter((row, i) => rows[i] !== row).length, total: rows.length });
    }
  }
  assert.ok(files.length, "没有找到 anjuke/ 或 wuba/ 下的整租文件");
  // Reserve a new directory after validating every city. This also rejects
  // another writer that created the destination during review.
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.mkdirSync(dest);
  publishFiles(files);
  return summary;
}

if (require.main === module) {
  const paths = process.argv.slice(2);
  assert.equal(paths.length, 3, "用法 node scripts/merge-home-leases.js 原来源目录 补充来源目录 新输出目录");
  console.table(combineDirectories(...paths));
}
module.exports = { combineDirectories, mergeLeases };
