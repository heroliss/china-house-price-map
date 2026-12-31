#!/usr/bin/env node

// Rotate verified district pages across all supported cities. The city page
// supplies candidate links. The district page must agree with the map's scope.
const fs = require("node:fs");
const path = require("node:path");
const { refreshPlan } = require("./lib/refresh-plan");
const { fetchText, mapPool, writeJson, runCli } = require("./lib/sources");
const { mappedDistrictKeys, districtKey } = require("../src/detail_boundaries");
const { parseGotohuiCityDetail, parseDistrictLinks } = require("./lib/gotohui");
const { checkMarketPage, makeMonthly, monthKey } = require("./lib/monthly");

const DATA = path.resolve(__dirname, "../data");
const source = /^https:\/\/fangjia\.gotohui\.com\/fjdata-\d+$/;

async function main(known, options = {}) {
  const data = JSON.parse(fs.readFileSync(path.join(DATA, "china_house_prices.json"), "utf8"));
  const file = path.join(DATA, "china_city_trends.json");
  const all = JSON.parse(fs.readFileSync(file, "utf8"));
  const { trends } = all;
  const scope = mappedDistrictKeys();
  const tasks = new Map(), conflicts = new Set();
  const valid = (s, area) => scope.has(districtKey(s, area));
  for (const row of data.cityData) {
    const { province, city } = row;
    const url = data.cityRecords[province + "|" + city]?.url;
    if (!source.test(url)) continue;
    let links = known?.get(url);
    if (!known) {
      try {
        const page = await fetchText(url);
        if (!checkMarketPage(page, { province, city, url })) continue;
        links = parseDistrictLinks(page);
      } catch (error) {
        if (error.blocked) break;
        continue;
      }
    }
    for (const link of links || []) {
      if (!valid(city, link.name) || !source.test(link.url) || link.url === url) continue;
      const entry = { city, province, district: link.name, url: link.url, parentUrl: url };
      const key = monthKey(entry);
      if (tasks.has(key) && tasks.get(key).url !== link.url) conflicts.add(key);
      tasks.set(key, entry);
    }
  }

  const stamp = key => Date.parse(trends[key]?.quote?.at) || 0;
  const jobs = [...tasks].filter(([key]) => !conflicts.has(key) && Date.now() - stamp(key) >= 6 * 86400000);
  const batch = refreshPlan(jobs, { limit: options.limit || 800, previous: ([k]) => stamp(k), key: ([k]) => k });
  let changed = 0, skipped = 0, stopped = false;
  const until = Date.now() + (options.maxMs || 12 * 60000);
  await mapPool(batch, 2, async ([key, entry]) => {
    if (stopped || Date.now() > until) return;
    try {
      const page = await fetchText(entry.url, { jitterMs: 630, retries: 1 });
      if (!checkMarketPage(page, entry)) throw Error("区县页面范围不符");
      const obs = makeMonthly(entry, parseGotohuiCityDetail(page), new Date().toISOString(), trends[key]);
      if (!obs) throw Error("价格、历史或月份未通过检查");
      trends[key] = obs;
      changed++;
    } catch (error) {
      if (++skipped <= 4) console.warn(key, error.message);
      if (error.blocked || skipped >= 35) stopped = true;
    }
  });
  if (changed) {
    all.updatedAt = new Date().toISOString();
    writeJson(file, all);
  }
  if (batch.length && changed < batch.length * .5) console.warn("::warning::区县月度刷新未过半，保留未通过的原记录");
  console.log("区县月均行情", { eligible: jobs.length, planned: batch.length, changed, skipped, conflicts: conflicts.size });
}

if (require.main === module) runCli(main);
module.exports = { main };
