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
  const points = [], grid = new Map();
  for (const h of homes) {
    if (!h.center || !Market.canLocate(h, metric)) continue;
    if (!signed && !room && !(rent ? Market.hasDates(Market.leaseFor(h, "two")) : Market.choose(h, 0, scope))) continue;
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
  const mode = room ? "metric=estRent&layout=room&evidence=layout" : signed ? "metric=estRent&layout=two&signed=1" :
    rent ? "metric=estRent&layout=two&dated=1" : "metric=resale&evidence=" + scope;
  return `?${mode}&lng=${lon.toFixed(6)}&lat=${lat.toFixed(6)}&z=1050`;
}

function cityCoverage(directory = path.join(__dirname, "../../data/home-markets")) {
  return Market.codes.map(code => {
    const { homes, city } = JSON.parse(fs.readFileSync(path.join(directory, code + ".json"), "utf8"));
    if (!/^[\u3400-\u9fff]{2,6}$/.test(city)) throw Error("样本城市名称异常");
    return { code, city, ...evidenceTotals(homes), saleUrl: exampleView(homes, "sale"),
      rentUrl: exampleView(homes, "rent"), pairedUrl: exampleView(homes, "paired"), signedUrl: exampleView(homes, "signed"), roomUrl: exampleView(homes, "room") };
  });
}

function marketIndex(rows = cityCoverage()) {
  const keys = ["deals", "listings", "observed", "leases", "dated", "paired"];
  const fmt = value => value.toLocaleString("zh-CN");
  const total = key => rows.reduce((count, r) => count + r[key], 0);
  const cell = (r, key) => {
    const url = key === "observed" ? r.saleUrl : key === "dated" ? r.rentUrl : key === "paired" ? r.pairedUrl : "";
    const n = fmt(r[key]);
    if (!url) return `<td>${n}</td>`;
    const label = r.city + (key === "observed" ? "成交或逐套挂牌" : key === "paired" ? "买租同看" : "标有日期的整租挂牌") + "，" + n + " 个小区，在新窗口查看样例片区";
    return `<td><a href="${url.replaceAll("&", "&amp;")}" aria-label="${label}" target="_blank" rel="noopener">${n}</a></td>`;
  };
  const rooms = rows.filter(r => r.shared && r.roomUrl).map(r =>
    `<a href="${r.roomUrl.replaceAll("&", "&amp;")}" data-rooms="${r.code}" target="_blank" rel="noopener">${r.city} ${fmt(r.shared)}</a>`).join("&emsp;");
  const leases = rows.filter(r => r.signed && r.signedUrl).map(r =>
    `<a href="${r.signedUrl.replaceAll("&", "&amp;")}" data-leases="${r.code}" target="_blank" rel="noopener">${r.city} ${fmt(r.signed)}</a>`).join("&emsp;");
  return `<details id="marketIndex">
    <summary>${rows.length} 城小区样本 · 按城市查看</summary>
    <div class="indexTotals">
      <div><b>${fmt(total("observed"))}</b>成交或挂牌<span>单项 ≥3 条 · ${fmt(total("robust"))}</span></div>
      <div><b>${fmt(total("leases"))}</b>整租挂牌<span>有日期 · ${fmt(total("dated"))}</span></div>
    </div>
    <p>点带下划线的数字，在新窗口查看样本街区。买卖只看成交或逐套挂牌。租金只看有日期的整租，优先显示两居月租，缺少两居报价时按单价折算。</p>
    <table>
      <caption>按小区计 · 买卖和整租可能重合</caption>
      <thead><tr><th scope="col">城市</th><th scope="col">成交</th><th scope="col">出售<br>挂牌</th><th scope="col">买卖<br>去重</th><th scope="col">整租</th><th scope="col">整租<br>有日期</th><th scope="col">买租<br>同看</th></tr></thead>
      <tbody>${rows.map(r => `<tr data-market="${r.code}"><th scope="row">${r.city}</th>${keys.map(key => cell(r, key)).join("")}</tr>`).join("")}</tbody>
      <tfoot><tr><th scope="row">合计</th>${keys.map(key => `<td>${fmt(total(key))}</td>`).join("")}</tr></tfoot>
    </table>
    <p><strong>买租同看</strong>要求同一小区有成交或逐套出售挂牌，也有标注日期与面积的整租挂牌。买租各至少 3 条的有 ${fmt(total("paired3"))} 个小区。两组记录可能来自不同房源。</p>
    <p>只统计与公开住宅轮廓匹配的记录。成交包括平台签约，挂牌指逐套出售报价，买卖按小区去重。整租不限户型，日期指发布或更新日。平台均价、参考表和估算均不计入。</p>
    ${total("shared") ? `<p><strong>合租单间</strong> · ${fmt(total("shared"))} 个小区有带日期的单间挂牌。仅看每间月租，独立于整租和买租同看。</p><p class="signedLinks">${rooms}</p>` : ""}
    ${total("signed") ? `<p>另有 ${fmt(total("signed"))} 个小区可查我爱我家租赁签约，整租或合租未标明。按室数单列，不计入整租统计和估算。</p><p class="signedLinks">${leases}</p>` : ""}
    <p>同一套房可能在多处发布。条数不等于独立房源数。小区数受可公开核对的记录和地图边界影响，不能用来比较城市之间的房源量。</p>
  </details>`;
}

module.exports = { evidenceTotals, exampleView, cityCoverage, marketIndex };
