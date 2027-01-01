// Derive the whole-city index and links from exactly the shards we ship.
// Count one entry per matched community, independent of its polygon count.
const fs = require("node:fs");
const path = require("node:path");
const Market = require("../../src/market_math");
const { wgs84ToGcj02Coord } = require("../../src/xiaoqu_parser");

function evidenceTotals(homes) {
  const counts = { deals: 0, listings: 0, observed: 0, robust: 0, leases: 0, dated: 0, shared: 0, signed: 0, paired: 0, paired3: 0 };
  for (const h of homes) {
    const sold = Market.dealKey(h);
    if (sold) counts.deals++;
    if (h.ask) counts.listings++;
    if (sold || h.ask) counts.observed++;
    if (Market.choose(h, 0, "observed3")) counts.robust++;
    if (h.rent || h.layouts) counts.leases++;
    if (Market.leaseAnchor(h)) counts.dated++;
    if (h.shared) counts.shared++;
    if (h.ijRents) counts.signed++;
    if (Market.choose(h, 0, "paired")) counts.paired++;
    if (Market.choose(h, 0, "paired3")) counts.paired3++;
  }
  return counts;
}

// Pick an actual home near many other examples. The 0.01° grid is for
// choosing a starting view only. No prices or distance filters use it.
function exampleView(homes, metric) {
  const rent = metric === "rent" || metric === true;
  const signed = metric === "signed", room = metric === "room";
  const scope = metric === "paired" ? "paired" : "observed";
  const mode = room ? "metric=estRent&layout=room&evidence=layout" : signed ? "metric=estRent&layout=two&signed=1" :
    rent ? "metric=estRent&layout=two&dated=1" : "metric=resale&evidence=" + scope;
  const matches = homes.filter(h => signed || room || (rent ? Market.hasDates(Market.leaseFor(h, "two")) : Market.choose(h, 0, scope)));
  return exampleLink(matches, metric, mode);
}

function exampleLink(matches, metric, mode) {
  const points = [], grid = new Map();
  for (const h of matches) {
    if (!h.center || !Market.canLocate(h, metric)) continue;
    const x = Math.floor(h.center[0] / 1000), y = Math.floor(h.center[1] / 1000);
    const id = x * 10000 + y;
    grid.set(id, (grid.get(id) || 0) + 1);
    points.push({ h, id });
  }
  let selected, best = 0;
  for (const { h, id } of points) {
    let score = grid.get(id);
    for (const dx of [-10000, 0, 10000]) {
      for (const dy of [-1, 0, 1]) score += grid.get(id + dx + dy) || 0;
    }
    if (score > best) {
      selected = h;
      best = score;
    }
  }
  if (!selected) return "";
  const [lon, lat] = wgs84ToGcj02Coord(...selected.center.map(n => n / 1e5));
  return `?${mode}&lng=${lon.toFixed(6)}&lat=${lat.toFixed(6)}&z=1050`;
}

// A date filter applies to the offers within each home, not to the last
// date in a full-year group. The link and the count use the same cohort.
const recentColumns = [
  ["ask", "出售", "出售挂牌", "metric=resale&evidence=verified"],
  ["ask3", "出售<br>≥3", "出售挂牌至少三条", "metric=resale&evidence=verified3"],
  ["rent", "整租", "标有面积的整租", "metric=estRent&layout=two&dated=1&evidence=direct"],
  ["rent3", "整租<br>≥3", "标有面积的整租至少三条", "metric=estRent&layout=two&dated=1&evidence=multi"],
  ["two", "两居<br>整租", "两居整租月租", "metric=estRent&layout=two&dated=1&evidence=layout"],
  ["room", "合租<br>单间", "单间月租", "metric=estRent&layout=room&evidence=layout"],
];

function recentCoverage(homes, days) {
  if (!Market.offerWindows.includes(days)) throw Error("挂牌回溯天数无效");
  const groups = Object.fromEntries(recentColumns.map(([key]) => [key, []]));
  for (const h of homes) {
    const q = Market.forWindow(h, days);
    if (q.ask) groups.ask.push(h);
    if (q.ask?.count >= 3) groups.ask3.push(h);
    if (q.rent) groups.rent.push(h);
    if (q.rent?.count >= 3) groups.rent3.push(h);
    if (q.layouts?.two) groups.two.push(h);
    if (q.shared) groups.room.push(h);
  }
  const result = {};
  for (const [k, , , mode] of recentColumns) {
    result[k] = groups[k].length;
    result[k + "Url"] = exampleLink(groups[k], k, mode + "&days=" + days);
  }
  return result;
}

const quarterColumns = [
  ["deals", "全部", "不限面积成交"],
  ["deals3", "成交<br>≥3", "单一来源成交至少三笔"],
  ...["&lt;60", "60–<br>90", "90–<br>110", "110–<br>140", "≥140"].map((label, band) =>
    ["band" + band, label, Market.saleAreas[band] + "成交"]),
];

function quarterCoverage(homes, qPeriod) {
  const groups = Object.fromEntries(quarterColumns.map(([key]) => [key, []]));
  for (const h of homes) {
    const q = Market.forSaleQuarter(h.qDeal ? { ...h, qPeriod } : h);
    if (!Market.choose(q, 0, "deals")) continue;
    groups.deals.push(q);
    if (Market.choose(q, 0, "deals3")) groups.deals3.push(q);
    for (let band = 0; band < Market.saleAreas.length; band++) {
      const subset = Market.forSaleBand(q, band);
      if (Market.choose(subset, 0, "deals")) groups["band" + band].push(q);
    }
  }
  const result = {};
  for (const [i, [key]] of quarterColumns.entries()) {
    const mode = "metric=resale&evidence=" + (key === "deals3" ? "deals3" : "deals") +
      "&quarter=" + Market.saleQuarter.key + (i >= 2 ? "&saleBand=" + (i - 2) : "");
    result[key] = groups[key].length;
    result[key + "Url"] = exampleLink(groups[key], key, mode);
  }
  return result;
}

function cityCoverage(directory = path.join(__dirname, "../../data/home-markets")) {
  return Market.codes.map(code => {
    const { homes, city, qPeriod } = JSON.parse(fs.readFileSync(path.join(directory, code + ".json"), "utf8"));
    if (!/^[\u3400-\u9fff]{2,6}$/.test(city)) throw Error("样本城市名称异常");
    const periods = Object.fromEntries(Market.offerWindows.map(days => [days, recentCoverage(homes, days)]));
    return { code, city, periods, qPeriod, quarter: quarterCoverage(homes, qPeriod), ...evidenceTotals(homes), saleUrl: exampleView(homes, "sale"),
      rentUrl: exampleView(homes, "rent"), pairedUrl: exampleView(homes, "paired"), signedUrl: exampleView(homes, "signed"), roomUrl: exampleView(homes, "room") };
  });
}

const allColumns = [
  ["deals", "成交", "成交"],
  ["listings", "出售<br>挂牌", "出售挂牌"],
  ["observed", "买卖<br>去重", "成交或逐套挂牌", "saleUrl"],
  ["leases", "整租", "整租"],
  ["dated", "整租<br>有日期", "标有日期的整租挂牌", "rentUrl"],
  ["paired", "买租<br>同看", "买租同看", "pairedUrl"],
];
const fmt = value => value.toLocaleString("zh-CN");
function coverageTable(rows, days) {
  const quarter = days === "quarter";
  const cols = quarter ? quarterColumns : days ? recentColumns : allColumns;
  const period = quarter ? Market.saleQuarter.label : days ? "核对前 " + days + " 天" : "全部样本";
  const total = key => rows.reduce((n, r) => n + r[key], 0);
  const cell = (r, [key, , title, link]) => {
    const url = days ? r[key + "Url"] : link && r[link];
    const n = fmt(r[key]);
    if (!url) return `<td>${n}</td>`;
    const label = r.city + (days ? period : "") + title + "，" + n + " 个小区，在新窗口查看样例片区";
    return `<td><a href="${url.replaceAll("&", "&amp;")}" aria-label="${label}" target="_blank" rel="noopener">${n}</a></td>`;
  };
  return `<table${quarter ? ' class="quarterIndex"' : ""}>
    <caption>${period} · 小区数 · 点表头排序</caption>
    <thead><tr><th scope="col"><button type="button" aria-label="恢复城市顺序">城市</button></th>${cols.map(([, text, title]) =>
      `<th scope="col"><button type="button" aria-label="按${title}的小区数排序">${text}</button></th>`).join("")}</tr></thead>
    <tbody>${rows.map(r => `<tr data-market="${r.code}"><th scope="row">${r.city}</th>${cols.map(col => cell(r, col)).join("")}</tr>`).join("")}</tbody>
    <tfoot><tr><th scope="row">合计</th>${cols.map(([k]) => `<td>${fmt(total(k))}</td>`).join("")}</tr></tfoot>
  </table>`;
}

function recentIndex(all, days) {
  const rows = all.map(r => ({ code: r.code, city: r.city, ...r.periods[days] }));
  const n = k => fmt(rows.reduce((count, r) => count + r[k], 0));
  return `<template data-index-window="${days}">
    <div class="indexTotals">
      <div><b>${n("ask")}</b>出售挂牌<span>至少 3 条 · ${n("ask3")}</span></div>
      <div><b>${n("rent")}</b>整租 · 有面积<span>至少 3 条 · ${n("rent3")}</span></div>
    </div>
    <p>按各小区核对日回看 ${days} 天。点带下划线的数字看对应街区。整租按单价折算，点「两居整租」或「合租单间」看按套或按间的月租。</p>
    ${coverageTable(rows, days)}
    <p>「≥3」表示该小区在所选时段至少有 3 条同类报价。整租两列要求有建筑面积，单列的两居月租可包含未标面积的整套报价。各列可能重合，不能相加。发布日期或更新日无法证明房源仍在售、在租。</p>
  </template>`;
}

function quarterIndex(all) {
  const rows = all.map(r => ({ code: r.code, city: r.city, ...r.quarter }));
  const n = k => fmt(rows.reduce((count, r) => count + r[k], 0));
  const period = Market.saleQuarter;
  const warning = Market.quarterScope(all.find(r => r.code === "sz")?.qPeriod);
  return `<template data-index-window="quarter">
    <div class="indexTotals">
      <div><b>${n("deals")}</b>有成交的小区<span>不限面积</span></div>
      <div><b>${n("deals3")}</b>成交 ≥3 笔<span>单一来源</span></div>
    </div>
    <p>${period.start} 至 ${period.end}。${warning}面积单位为㎡，例如 60–90 含 60、不含 90。点带下划线的数字，查看对应时段和面积的小区。</p>
    ${coverageTable(rows, "quarter")}
    <p>逐笔签约按日期筛选，深圳经纪成交用该季度独立汇总。各来源可能只覆盖部分日期。缺少分组数据只计入不限面积，同一小区可落入多个面积档，各列不能相加。</p>
  </template>`;
}

function marketIndex(rows = cityCoverage()) {
  const total = key => rows.reduce((count, r) => count + r[key], 0);
  const rooms = rows.filter(r => r.shared && r.roomUrl).map(r =>
    `<a href="${r.roomUrl.replaceAll("&", "&amp;")}" data-rooms="${r.code}" target="_blank" rel="noopener">${r.city} ${fmt(r.shared)}</a>`).join("&emsp;");
  const leases = rows.filter(r => r.signed && r.signedUrl).map(r =>
    `<a href="${r.signedUrl.replaceAll("&", "&amp;")}" data-leases="${r.code}" target="_blank" rel="noopener">${r.city} ${fmt(r.signed)}</a>`).join("&emsp;");
  return `<details id="marketIndex">
    <summary>${rows.length} 城小区样本 · 按城市查看</summary>
    <div class="indexPeriods" role="group" aria-label="小区样本统计范围">
      <button type="button" data-index-days="0" aria-pressed="true">全部样本</button>
      <button type="button" data-index-days="90" aria-pressed="false">挂牌 <span>90 天</span></button>
      <button type="button" data-index-days="30" aria-pressed="false">挂牌 <span>30 天</span></button>
      <button type="button" data-index-days="quarter" aria-pressed="false">季度成交</button>
    </div>
    <button type="button" class="bookGuideLink" data-lookup aria-haspopup="dialog">按名称查价 · 含未定位条目 <span aria-hidden="true">›</span></button>
    <div class="indexResults">
    <div class="indexTotals">
      <div><b>${fmt(total("observed"))}</b>成交或挂牌<span>单项 ≥3 条 · ${fmt(total("robust"))}</span></div>
      <div><b>${fmt(total("leases"))}</b>整租挂牌<span>有日期 · ${fmt(total("dated"))}</span></div>
    </div>
    <p>点带下划线的数字，在新窗口查看样本街区。买卖只看成交或逐套挂牌。租金只看有日期的整租，优先显示两居月租，缺少两居报价时按单价折算。</p>
    ${coverageTable(rows, 0)}
    <p><strong>买租同看</strong>要求同一小区有成交或逐套出售挂牌，也有标注日期与面积的整租挂牌。买租各至少 3 条的有 ${fmt(total("paired3"))} 个小区。两组记录可能来自不同房源。</p>
    <p>只统计与公开住宅轮廓匹配的记录。成交包括平台签约，挂牌指逐套出售报价，买卖按小区去重。整租不限户型，日期指发布或更新日。平台均价、参考表和估算均不计入。</p>
    ${total("shared") ? `<p><strong>合租单间</strong> · ${fmt(total("shared"))} 个小区有带日期的单间挂牌。仅看每间月租，独立于整租和买租同看。</p><p class="signedLinks">${rooms}</p>` : ""}
    ${total("signed") ? `<p>另有 ${fmt(total("signed"))} 个小区可查我爱我家租赁签约，整租或合租未标明。按室数单列，不计入整租统计和估算。</p><p class="signedLinks">${leases}</p>` : ""}
    </div>
    ${Market.offerWindows.map(days => recentIndex(rows, days)).join("")}
    ${quarterIndex(rows)}
    <p>同一套房可能在多处发布。条数不等于独立房源数。小区数受可公开核对的记录和地图边界影响，不能用来比较城市之间的房源量。</p>
  </details>`;
}

module.exports = { evidenceTotals, exampleView, recentCoverage, quarterCoverage, cityCoverage, marketIndex };
