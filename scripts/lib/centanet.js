// Public district and neighbourhood results can show the same sale on
// multiple pages. Retain only an aggregate and an example results page.
// Independent portals may also overlap. Never add their transaction counts.
const assert = require("node:assert/strict");
const { withSaleBands } = require("./sale-bands");
const { noteSpread } = require("./price-notices");
const { day, noEstimate, centanetOption, validCentanet } = require("../../src/market_math");
const { keyFor, observedDate } = require("./home-samples");

const districts = {
  nanshan: "南山", futian: "福田", luohu: "罗湖", longgang: "龙岗", baoan: "宝安",
  longhua: "龙华", yantian: "盐田", guangming: "光明", pingshan: "坪山", dapengxinqu: "大鹏新区",
};
const districtNames = new Set(Object.values(districts));
const validLabel = value => typeof value === "string" && value.length > 0 && value.length <= 55 &&
  value === value.trim() && !/[|<>\p{Cc}]/u.test(value);

// Price bands are expressed in ten thousand yuan, inclusive at each end.
// The same transaction at an endpoint is deduplicated by the group below.
function matchesPage(option, rooms, total) {
  if (!option) return true;
  const group = option.match(/h([1-3])/);
  if (group && Math.min(rooms, 3) !== Number(group[1])) return false;
  const budget = option.match(/p([1-6])/);
  if (!budget) return true;
  const edges = [0, 300, 500, 750, 1000, 1500, Infinity];
  const i = Number(budget[1]);
  return total >= edges[i - 1] && total <= edges[i];
}

function centanetSales(pages, excluded = new Set(), checks) {
  const groups = new Map(), ambiguous = new Set(excluded), routes = new Map(), seen = new Set();
  for (const page of pages) {
    const { district, source, zone, rows, option } = page;
    const at = observedDate(page.at);
    assert.ok(page.code === "sz" && districtNames.has(district) &&
      typeof source === "string" && /^[a-z][a-z0-9]{1,44}$/.test(source) &&
      (Object.hasOwn(districts, source) ? districts[source] === district && zone === undefined : validLabel(zone)) &&
      Number.isSafeInteger(page.page) && page.page >= 1 && page.page <= 999 &&
      (option === undefined || page.page === 1 && centanetOption(option)) &&
      Array.isArray(rows) && rows.length > 0 && rows.length <= 20, "中原成交城市、区域或页码不符");
    const origin = district + "|" + (zone || "");
    assert.ok(!routes.has(source) || routes.get(source) === origin, "中原成交片区错位");
    routes.set(source, origin);
    const ref = source + "/" + (option || page.page);
    assert.ok(!seen.has(ref), "同一中原成交页不能混用多次快照");
    seen.add(ref);
    for (const item of rows) {
      const { name, date, area, total, rooms } = item;
      assert.ok(validLabel(name) && validLabel(item.zone) && item.district === district &&
        (!zone || item.zone === zone) && day(date) && date <= at &&
        Number.isInteger(rooms) && rooms >= 1 && rooms <= 8 && Number.isFinite(area) &&
        area >= 15 && area <= 600 && Number.isFinite(total) && total >= 30 && matchesPage(option, rooms, total), "中原成交区位、日期或金额不符");
      const value = total * 10000 / area;
      if (value < 8000 || value > 300000 || noEstimate(name) ||
          /商铺|别墅|商住|车位|写字楼|办公|厂房|商业|商场|酒店|工业|宿舍|仓库|小产权|联排|独栋|会所|商务公寓/.test(name)) continue;
      const key = keyFor(district, name, "sz");
      if (!groups.has(key)) groups.set(key, { zone: item.zone, sales: new Map() });
      const group = groups.get(key);
      if (group.zone !== item.zone) ambiguous.add(key);
      const signature = date + "/" + area + "/" + total;
      // If pagination has shifted, prefer a neighbourhood page, then the
      // most recently checked page. Treat equal date, price and size as one.
      const before = group.sales.get(signature);
      if (!before || (zone && !before.local) || (!!zone === before.local && at > before.at)) {
        group.sales.set(signature, { date, name, area, value, at, slug: source, page: page.page, option, local: !!zone });
      }
    }
  }
  const result = new Map();
  for (const [key, { zone, sales }] of groups) {
    if (ambiguous.has(key)) continue;
    const rows = [...sales.values()].sort((a, b) => b.date.localeCompare(a.date));
    const at = rows.map(t => t.at).sort().at(-1);
    const days = since => (Date.parse(at) - Date.parse(since)) / 86400000;
    const current = rows.filter(t => days(t.date) <= 365 && days(t.at) <= 7);
    const count = current.length;
    if (!count) continue;
    const rates = current.map(t => t.value).sort((a, b) => a - b);
    const value = Math.round((rates[Math.floor(count / 2)] + rates[Math.floor((count - 1) / 2)]) / 2);
    if (rates[0] * 1.8 < value || value * 1.8 < rates.at(-1) || (count === 2 && rates[0] * 1.8 < rates[1])) {
      noteSpread(checks, key, "centanet", at);
      continue;
    }
    const meanArea = Math.round(current.reduce((s, t) => s + t.area, 0) * 10 / count) / 10;
    const { name, slug, page, date: last } = current[0];
    const block = { name, zone, slug, page, value, count, meanArea, first: current.at(-1).date, last, at };
    if (current[0].option) block.option = current[0].option;
    assert.ok(validCentanet(block, "sz"), "中原成交统计异常");
    result.set(key, withSaleBands(block, current, ([t]) =>
      ({ slug: t.slug, page: t.page, ...(t.option ? { option: t.option } : {}) })));
  }
  return result;
}

module.exports = { centanetSales };
