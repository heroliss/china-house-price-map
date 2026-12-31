#!/usr/bin/env node
// Stage a discovery sweep outside the site, or rotate the oldest verified pages.
const fs = require("node:fs");
const path = require("node:path");
const { runCli } = require("./lib/sources");
const { refreshBoards } = require("./lib/community-snapshot");
const { publishBoards } = require("./lib/board-publication");
const { PREWARM_CITIES, BUILTIN_CITY_CODES } = require("./lib/cities");

const DATA = path.resolve(__dirname, "../data");
const read = file => JSON.parse(fs.readFileSync(file, "utf8"));

async function main(args = []) {
  const option = name => args.find(s => s.startsWith("--" + name + "="))?.split("=").slice(1).join("=");
  const expand = args.includes("--expand");
  const rotation = args.includes("--rotate");
  const limit = Number(option("limit") || (expand ? 10000 : rotation ? 2000 : 420));
  const source = option("from"), output = option("out");
  const codes = option("cities")?.split(",");
  const market = read(path.join(DATA, "china_street_plates.json"));
  if (!Number.isInteger(limit) || limit < 1 || limit > 10000) throw Error("请使用 --limit=1 至 --limit=10000");
  if (expand && !output) throw Error("请用 --out=路径 单独检查新增城市");
  if (output && (source || path.resolve(output).toLowerCase() === path.join(DATA, "communities").toLowerCase())) {
    throw Error("输出候选分片时，请指定独立目录");
  }
  let shards;
  if (source) {
    shards = [...PREWARM_CITIES].map(city => read(path.join(source, BUILTIN_CITY_CODES.get(city) + ".json")));
  } else {
    const result = await refreshBoards(market, { limit, expand, codes, folder: output && path.resolve(output),
      force: args.includes("--force"), maxMs: output ? undefined : (rotation ? 60 : 12) * 60000 });
    if (output || !result.summary.updated) return result.summary;
    shards = [...PREWARM_CITIES].map(city => {
      const code = BUILTIN_CITY_CODES.get(city);
      return result.shards.get(code) || read(path.join(DATA, "communities", code + ".json"));
    });
  }
  if (shards.some((s, i) => s.city !== [...PREWARM_CITIES][i])) throw Error("城市分片与发布清单不一致");
  const counts = publishBoards(market, shards, DATA);
  console.log("小区分片核对完成", counts);
  return counts;
}
if (require.main === module) runCli(() => main(process.argv.slice(2)));
module.exports = { main };
