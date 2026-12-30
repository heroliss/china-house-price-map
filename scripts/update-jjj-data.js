#!/usr/bin/env node

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const DATA_FILE = path.join(ROOT, "data", "jjj_house_prices.json");

const CITY_PAGES = [
  { scope: "北京", name: "北京", slug: "bj", districts: true },
  { scope: "天津", name: "天津", slug: "tj", districts: true },
  { scope: "河北", name: "石家庄市", slug: "sjz" },
  { scope: "河北", name: "唐山市", slug: "ts" },
  { scope: "河北", name: "秦皇岛市", slug: "qhd" },
  { scope: "河北", name: "邯郸市", slug: "hd" },
  { scope: "河北", name: "邢台市", slug: "xt" },
  { scope: "河北", name: "保定市", slug: "bd" },
  { scope: "河北", name: "张家口市", slug: "zjk" },
  { scope: "河北", name: "承德市", slug: "chengde" },
  { scope: "河北", name: "沧州市", slug: "cangzhou" },
  { scope: "河北", name: "廊坊市", slug: "lf" },
  { scope: "河北", name: "衡水市", slug: "hengshui" },
];

const { parseCityPage, getCityPage } = require("./lib/creprice");
const { writeJson, runCli } = require("./lib/sources");

async function main() {
  const payload = {
    schemaVersion: 1,
    fetchedAt: new Date().toISOString(),
    mainlandData: {},
    cityStats: [],
    metadata: {
      source: "禧泰数据/中国房价行情",
      updateCadence: "weekly",
      sourceUrls: CITY_PAGES.map(item => `https://m.creprice.cn/city/${item.slug}.html`),
    },
  };
  const periods = [];
  for (const city of CITY_PAGES) {
    const url = `https://m.creprice.cn/city/${city.slug}.html`;
    const parsed = parseCityPage(city, await getCityPage(url));
    periods.push(parsed.period);
    if (city.districts) {
      for (const row of parsed.rows) {
        payload.mainlandData[`${city.scope}|${row.name}`] = [row.price, row.mom];
      }
      const price = parsed.cityPrice;
      payload.cityStats.push([city.name, price, parsed.cityMom]);
      console.log(`Parsed ${city.name}: ${parsed.rows.length} districts`);
    } else {
      const price = parsed.cityPrice;
      const mom = parsed.cityMom;
      payload.mainlandData[`${city.scope}|${city.name}`] = [price, mom];
      payload.cityStats.push([city.name.replace(/市$/, ""), price, mom]);
      console.log(`Parsed ${city.name}: ${price}`);
    }
  }
  payload.updatedAt = payload.fetchedAt;
  payload.metadata.mainlandPeriod = [...new Set(periods)].join(" / ");
  payload.cityStats.sort((a, b) => b[1] - a[1]);
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  writeJson(DATA_FILE, payload, 2);
  console.log(`Wrote ${path.relative(ROOT, DATA_FILE)}`);
}

if (require.main === module) runCli(main);
module.exports = { main };
