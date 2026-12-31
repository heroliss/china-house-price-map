#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const { ROOT, releaseLinks, parseRelease, verifySeries } = require("./lib/nbs");
const { fetchText, runCli, writeJson } = require("./lib/sources");

async function updateIndices({ file = path.resolve(__dirname, "../data/china_nbs.json"), request = fetchText, history = false } = {}) {
  const prior = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : { schema: 1, months: [] };
  const last = prior.months.length ? verifySeries(prior) : "";
  const months = new Map(prior.months.map(rec => [rec.period, rec]));
  const sources = new Map();
  let added = 0;
  const deep = history || !last;
  for (let page = 0; page < (deep ? 34 : 5); page++) {
    const url = ROOT + (page ? "index_" + page + ".html" : "");
    const links = releaseLinks(await request(url, { jitterMs: 500 }));
    for (const [period, link] of links) if (!sources.has(period)) sources.set(period, link);
    if (deep ? sources.size >= 12 : sources.size > 0 && [...sources.keys()].some(k => k <= last)) break;
  }
  if (!sources.size) throw Error("未发现统计局住宅指数发布页");
  for (const period of [...sources.keys()].sort().reverse().slice(0, 12)) {
    if (months.has(period) || (!deep && period <= last)) continue;
    const link = sources.get(period);
    try {
      const html = await request(link, { jitterMs: 500, timeoutMs: 25000 });
      const rec = parseRelease(html, period, link);
      months.set(period, rec);
      added++;
      console.log("已核对", period, Object.keys(rec.cities).length, "城", link);
    } catch (err) {
      console.warn("::warning::保留原统计序列 " + period + " " + err.message);
      if (err.blocked) break;
    }
  }
  if (!months.size) throw Error("没有可用的官方住宅指数");
  const data = { schema: 1, source: "国家统计局", months: [...months.values()].sort((a, b) => a.period.localeCompare(b.period)).slice(-12) };
  const latest = verifySeries(data);
  if (added) writeJson(file, data);
  console.log("国家统计局", latest, "·", data.months.length, "个月");
  return data;
}

async function main() {
  try {
    return await updateIndices({ history: process.argv.includes("--history") });
  } catch (error) {
    if (!fs.existsSync(path.resolve(__dirname, "../data/china_nbs.json"))) throw error;
    console.warn("::warning::本次未更新国家统计局指数，保留上次原始发布期 " + error.message);
  }
}
if (require.main === module) runCli(main);
module.exports = { main, updateIndices };
