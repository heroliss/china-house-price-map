#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const DATA_DIR = path.join(ROOT, "data");
const DATA_FILE = path.join(DATA_DIR, "gba_house_prices.json");

const CITY_PAGES = [
  { name: "广州", url: "https://m.creprice.cn/city/gz.html" },
  { name: "深圳", url: "https://m.creprice.cn/city/sz.html" },
  { name: "珠海", url: "https://m.creprice.cn/city/zh.html" },
  { name: "佛山", url: "https://m.creprice.cn/city/fs.html" },
  { name: "江门", url: "https://m.creprice.cn/city/jm.html" },
  { name: "肇庆", url: "https://m.creprice.cn/city/zq.html" },
  { name: "惠州", url: "https://m.creprice.cn/city/huizhou.html" },
  { name: "东莞", url: "https://m.creprice.cn/city/dg.html" },
  { name: "中山", url: "https://m.creprice.cn/city/zhongshan.html" },
];

const { parseCityPage, getCityPage } = require("./lib/creprice");
const { writeJson, runCli } = require("./lib/sources");

async function refreshPrices() {
  const mainlandData = {};
  const cityStats = [];
  const parsedCities = [];

  for (const city of CITY_PAGES) {
    const html = await getCityPage(city.url);
    const parsed = parseCityPage({ ...city, districts: true }, html);
    parsed.city = city.name;
    parsedCities.push(parsed);
    cityStats.push([parsed.city, parsed.cityPrice, parsed.cityMom]);

    if (city.name === "东莞" || city.name === "中山") {
      mainlandData[`${city.name}|${city.name}市`] = [parsed.cityPrice, parsed.cityMom];
    }
    for (const row of parsed.rows) {
      mainlandData[`${city.name}|${row.name}`] = [row.price, row.mom];
    }
    console.log(`Parsed ${parsed.city}: ${parsed.period}, ${parsed.rows.length} rows`);
  }

  cityStats.sort((a, b) => b[1] - a[1]);
  const periods = [...new Set(parsedCities.map(item => item.period))];
  const mainlandPeriod = periods.length === 1 ? periods[0] : periods.join(" / ");
  const fetchedAt = new Date().toISOString();
  const payload = {
    schemaVersion: 1,
    fetchedAt,
    updatedAt: fetchedAt,
    mainlandPeriod,
    metadata: {
      source: "禧泰数据/中国房价行情",
      mainlandPeriod,
      fetchedAt,
      updateCadence: "weekly",
      sourceUrls: CITY_PAGES.map(item => item.url),
    },
    cityStats,
    mainlandData,
    sources: CITY_PAGES.map(item => ({ name: item.name, url: item.url })),
  };

  fs.mkdirSync(DATA_DIR, { recursive: true });
  writeJson(DATA_FILE, payload, 2);
  console.log(`Wrote ${path.relative(ROOT, DATA_FILE)}`);
}

async function optionalSnapshot(filename, update) {
  const target = path.join(DATA_DIR, filename);
  try {
    await update();
  } catch (error) {
    const last = fs.existsSync(target) && JSON.parse(fs.readFileSync(target, "utf8"));
    if (!last?.cityStats?.length || !Object.keys(last.mainlandData || {}).length) throw error;
    console.warn("::warning::" + filename + " 保留 " + last.fetchedAt + " 的快照 (" + error.message + ")");
  }
}

async function main() {
  const args = new Set(process.argv.slice(2));
  if (!args.has("--skip-china")) {
    if (args.has("--public-markets")) {
      const rail = spawnSync(process.execPath, [path.join(__dirname, "update-metro-data.js")],
        { cwd: ROOT, stdio: "inherit", timeout: 5 * 60000 });
      if (rail.status !== 0) console.warn("::warning::轨道更新不完整，保留上次全量快照");
      const result = spawnSync(process.platform === "win32" ? "python" : "python3",
        ["-X", "utf8", path.join(__dirname, "update-regional-statistics.py")],
        { cwd: ROOT, stdio: "inherit", timeout: 7 * 60000 });
      if (result.status !== 0) console.warn("::warning::港澳台公开统计刷新未完成，沿用有效快照");
      for (const [group, args] of [["港澳楼盘", []], ["地方住建", ["--municipal"]]]) {
        const result = spawnSync(process.platform === "win32" ? "python" : "python3",
          ["-X", "utf8", path.join(__dirname, "update-public-estates.py"), ...args],
          { cwd: ROOT, stdio: "inherit", timeout: 6 * 60000 });
        if (result.status !== 0) console.warn("::warning::" + group + "参考刷新未完成，保留上次有效快照");
      }
    }
    await require("./update-official-indices").main();
    await require("./update-china-data").main();
    await require("./update-street-plates").main();
    await require("./update-community-shards").main(["--rotate"]);
  }
  await optionalSnapshot("gba_house_prices.json", refreshPrices);
  await optionalSnapshot("jjj_house_prices.json", require("./update-jjj-data").main);
  if (args.has("--generate")) {
    // Price refreshes use the checked-in topology. Geometry changes are independently reviewed.
    const result = spawnSync(process.execPath, [path.join(ROOT, "generate_all_maps.js")], {
      cwd: ROOT, stdio: "inherit",
    });
    if (result.status !== 0) throw result.error || new Error("页面生成失败");
  }
}

if (require.main === module) runCli(main);
module.exports = { main, optionalSnapshot };
