#!/usr/bin/env node
// Compare verified coverage by home before updating city shards. A rising
// total can hide a dropped source file, a failed join or a skipped district.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { isDeepStrictEqual } = require("node:util");
const Market = require("../src/market_math");
const park = require("../src/suzhou_park");
const { lookupDirectory } = require("./lib/market-files");
const { linkedToken } = require("./lib/home-lookup");

const checks = {
  成交: h => Market.dealKey(h),
  季度成交: h => h.qDeal || Market.dealKey(Market.forSaleQuarter(h)),
  逐套在售: h => h.ask,
  有日期整租: h => Market.leaseAnchor(h),
  合租单间: h => h.shared,
  租赁签约: h => h.ijRents,
};

// Treat changed names or footprints as a removal plus an addition for
// review. Do not reconcile them by nearby coordinates or similar spelling.
function index(homes) {
  const entries = new Map();
  for (const h of homes) {
    const key = JSON.stringify([h.sk, h.name, h.ids ? [...h.ids].sort((a, b) => a - b) : null]);
    assert.ok(!entries.has(key), "重复小区 " + h.name);
    entries.set(key, h);
  }
  return entries;
}

// 旧版把平台「园区」归入吴中。只认无轮廓、园区交易路径齐全、除区名外
// 所有字段逐项一致的迁移。交易更新、名称冲突、地块或样本变动仍需复核。
function parkMove(h, before, after) {
  if (h.ids || h.sk !== "苏州|吴中") return;
  const trades = [...(h.ijRents || []), ...(h.ijSale ? [h.ijSale] : [])];
  if (!trades.length || !trades.every(t => park.trade("suzhou", t.slug) && t.name === h.name)) return;
  const sk = "苏州|" + park.district(h.name);
  const key = JSON.stringify([sk, h.name, null]);
  if (sk === h.sk || before.has(key) || !isDeepStrictEqual({ ...h, sk }, after.get(key))) return;
  return { name: h.name, from: h.sk, to: sk };
}

function compareCity(previous, next) {
  assert.ok(previous.code === next.code && previous.city === next.city, "前后分片的城市不一致");
  const before = index(previous.homes), after = index(next.homes);
  const totals = [], alerts = [], missing = [], moved = new Map();
  if (next.code === "suzhou" && next.city === "苏州") {
    for (const [key, h] of before) {
      if (after.has(key)) continue;
      const move = parkMove(h, before, after);
      if (move) moved.set(key, move);
    }
  }
  for (const [kind, has] of Object.entries(checks)) {
    const total = { kind, before: 0, after: 0, lost: 0, added: 0 };
    const areas = new Map();
    for (const [key, h] of before) {
      if (!has(h)) continue;
      const sk = h.sk;
      const area = areas.get(sk) || { kind, sk, before: 0, lost: 0 };
      areas.set(sk, area);
      area.before++;
      total.before++;
      if (moved.has(key) || after.has(key) && has(after.get(key))) continue;
      total.lost++;
      area.lost++;
      missing.push({ kind, sk, name: h.name, ids: h.ids });
    }
    for (const h of after.values()) if (has(h)) total.after++;
    total.added = total.after - total.before + total.lost;
    totals.push(total);
    if (total.lost >= 5 && total.lost > total.before * .1) alerts.push(total);
    for (const area of areas.values()) {
      if (area.lost >= 5 && area.lost >= area.before * .25) alerts.push(area);
    }
  }
  return { code: next.code, city: next.city, totals, alerts, missing, moved: [...moved.values()] };
}

function guardCoverage(previous, next) {
  const { alerts } = compareCity(previous, next);
  if (!alerts.length) return;
  const reasons = alerts.map(a =>
    (a.sk || next.city) + " " + a.kind + "缺少 " + a.lost + "/" + a.before + " 个原有小区");
  throw Error(reasons.join("，") + "，请在独立目录导入并逐项复核");
}

function guardLookup(previous, next) {
  assert.ok(next.homes.length >= previous.homes.length * .85, "查价条目大幅减少，请复核 " + next.code);
  guardCoverage(previous, next);
}

function readDirectory(folder, doc) {
  const { code, city, lookup } = doc;
  if (!lookup) return { city, code, homes: [] };
  const file = path.join(lookupDirectory(folder), code + ".json");
  const extra = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.ok(Market.validLookup(extra, code, city, lookup) && linkedToken(extra) === lookup, code + " 查价批次不一致");
  return extra;
}

function compareFolders(first, second, codes) {
  const list = dir => fs.readdirSync(dir).filter(f => /^[a-z]+\.json$/.test(f)).map(f => path.basename(f, ".json"));
  if (!codes.length) codes = [...new Set([...list(first), ...list(second)])].sort();
  assert.ok(codes.length && codes.every(k => /^[a-z]+$/.test(k)), "未指定有效的城市代码");
  const read = (dir, code) => {
    const doc = JSON.parse(fs.readFileSync(path.join(dir, code + ".json"), "utf8"));
    assert.ok(Market.valid(doc, code, doc.city), code + " 小区分片无效");
    return doc;
  };
  return codes.map(code => {
    const next = read(second, code);
    const previous = fs.existsSync(path.join(first, code + ".json")) ?
      read(first, code) : { city: next.city, code, homes: [] };
    const report = compareCity(previous, next);
    if (previous.lookup || next.lookup) {
      report.directory = compareCity(readDirectory(first, previous), readDirectory(second, next));
    }
    return report;
  });
}

if (require.main === module) {
  const [oldDir, newDir, ...codes] = process.argv.slice(2);
  if (!oldDir || !newDir || !fs.statSync(oldDir).isDirectory() || !fs.statSync(newDir).isDirectory()) {
    throw Error("用法 node scripts/compare-home-markets.js 原分片目录 新分片目录 [城市代码…]");
  }
  let failed = false;
  function print({ city, totals, missing, alerts, moved }, label = "") {
    console.log(city + label + "  " + totals.map(t =>
      t.kind + " " + t.before + "→" + t.after + "（+" + t.added + " / -" + t.lost + "）").join("  "));
    for (const t of moved) console.log("  园区归属调整，原样保留", t.from, "→", t.to, t.name);
    for (const t of missing) console.log("  待复核", t.kind, t.sk, t.name, t.ids?.join(",") || "仅名称");
    if (alerts.length) {
      failed = true;
      console.error("  较多原有小区缺少样本", alerts.map(t => [t.sk || city, t.kind, t.lost + "/" + t.before].join(" ")).join("，"));
    }
  }
  for (const item of compareFolders(oldDir, newDir, codes)) {
    print(item);
    if (item.directory) print(item.directory, " · 仅名称");
  }
  if (failed) process.exitCode = 1;
}

module.exports = { compareCity, guardCoverage, guardLookup, compareFolders };
