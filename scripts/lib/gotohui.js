const { cleanHtml, normalizeChange, parsePrice } = require("./sources");

function parseFloatMetric(value, decimals = 2) {
  const text = cleanHtml(value);
  if (!text || text.includes("--") || !/\d/.test(text)) return null;
  const parsed = Number(text.replace(/[^\d.+-]/g, ""));
  return Number.isFinite(parsed) ? Number(parsed.toFixed(decimals)) : null;
}

function parseGotohuiProvinceRows(html, provinceName) {
  const cities = [];
  const tableMatch = html.match(/<table class="data-table">([\s\S]*?)<\/table>/i);
  const scope = tableMatch ? tableMatch[1] : html;
  const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let match;
  while ((match = rowRe.exec(scope))) {
    const rowHtml = match[1];
    const linkMatch = rowHtml.match(/href=["'](https?:\/\/fangjia\.gotohui\.com\/fjdata-\d+|\/fjdata-\d+)["'][^>]*>([\s\S]*?)<\/a>/i);
    if (!linkMatch) continue;
    const tds = [...rowHtml.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(m => m[1]);
    if (tds.length < 5) continue;
    const name = cleanHtml(linkMatch[2]);
    if (!name || name === "房价") continue;
    const url = linkMatch[1].startsWith("http") ? linkMatch[1] : `https://fangjia.gotohui.com${linkMatch[1]}`;
    const resalePrice = parsePrice(tds[2]);
    const yoy = normalizeChange(tds[3], tds[3]);
    const mom = normalizeChange(tds[4], tds[4]);
    const newPrice = tds.length >= 6 ? parsePrice(tds[5]) : null;
    cities.push({
      province: provinceName,
      city: name,
      url,
      resalePrice,
      yoy: yoy !== "--%" ? yoy : "",
      mom,
      newPrice,
    });
  }
  return cities;
}

function parseGotohuiCityDetail(html) {
  const result = {
    resalePrice: null,
    resalePeriod: "",
    yoy: "",
    mom: "--%",
    newPrice: null,
    newPeriod: "",
    newYoy: "",
    newMom: "",
    peakPrice: null,
    peakDate: "",
    troughPrice: null,
    troughDate: "",
    rentYield: null,
    priceToIncome: null,
    priceToWage: null,
    history: [],
    districts: [],
  };

  // 1. Parse pro-quote-item cards
  const gridStart = html.indexOf("pro-quote-grid");
  if (gridStart >= 0) {
    const gridEnd = html.indexOf("content-card", gridStart);
    const gridHtml = html.slice(gridStart, gridEnd > gridStart ? gridEnd : gridStart + 6000);
    const parts = gridHtml.split(/<div class="pro-quote-item">/i).slice(1);
    for (const part of parts) {
      const label = cleanHtml((part.match(/<div class="pro-quote-label">([\s\S]*?)<\/div>/i) || [])[1]);
      if (!label) continue;
      if (label.includes("二手房均价")) {
        const val = parsePrice((part.match(/<span class="pro-quote-value[^"]*">([\s\S]*?)<\/span>/i) || [])[1]);
        const yoyMatch = part.match(/同比\s*<span([^>]*)>([\s\S]*?)<\/span>/i);
        const momMatch = part.match(/环比\s*<span([^>]*)>([\s\S]*?)<\/span>/i);
        if (val) {
          // Later二手房均价 card in Gotohui is the newer month (e.g. 11月 after 10月)
          result.resalePrice = val;
          result.resalePeriod = label.replace(/二手房均价/g, "").trim();
          if (yoyMatch) result.yoy = normalizeChange(yoyMatch[2], yoyMatch[1]);
          if (momMatch) result.mom = normalizeChange(momMatch[2], momMatch[1]);
        }
      } else if (label.includes("新房均价")) {
        const val = parsePrice((part.match(/<span class="pro-quote-value[^"]*">([\s\S]*?)<\/span>/i) || [])[1]);
        const yoyMatch = part.match(/同比\s*<span([^>]*)>([\s\S]*?)<\/span>/i);
        const momMatch = part.match(/环比\s*<span([^>]*)>([\s\S]*?)<\/span>/i);
        if (val) {
          result.newPrice = val;
          result.newPeriod = label.replace(/新房均价/g, "").trim();
          if (yoyMatch) result.newYoy = normalizeChange(yoyMatch[2], yoyMatch[1]);
          if (momMatch) result.newMom = normalizeChange(momMatch[2], momMatch[1]);
        }
      } else if (label.includes("近十年房价极值")) {
        const extremes = [...part.matchAll(/<div class="pro-quote-extreme[^"]*">[\s\S]*?<span[^>]*>([\d,]+)<\/span>[\s\S]*?<span class="pro-quote-extreme-date">([^<]+)<\/span>/gi)];
        if (extremes[0]) {
          result.peakPrice = parsePrice(extremes[0][1]);
          result.peakDate = cleanHtml(extremes[0][2]);
        }
        if (extremes[1]) {
          result.troughPrice = parsePrice(extremes[1][1]);
          result.troughDate = cleanHtml(extremes[1][2]);
        }
      } else if (label === "租售比") {
        result.rentYield = parseFloatMetric((part.match(/<span class="pro-quote-value[^"]*">([\s\S]*?)<\/span>/i) || [])[1], 2);
      } else if (label === "房价收入比") {
        result.priceToIncome = parseFloatMetric((part.match(/<span class="pro-quote-value[^"]*">([\s\S]*?)<\/span>/i) || [])[1], 1);
      } else if (label === "房价工资比") {
        result.priceToWage = parseFloatMetric((part.match(/<span class="pro-quote-value[^"]*">([\s\S]*?)<\/span>/i) || [])[1], 1);
      }
    }
  }

  // 2. Parse 12-month history table (YYYY-MM | resale | new)
  const histRe = /<tr[^>]*>\s*<td[^>]*>\s*(20\d{2}-\d{2})\s*<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>\s*<\/tr>/gi;
  let hMatch;
  while ((hMatch = histRe.exec(html))) {
    const month = hMatch[1];
    const rPrice = parsePrice(hMatch[2]);
    const nPrice = parsePrice(hMatch[3]);
    if (rPrice || nPrice) {
      result.history.push([month, rPrice || null, nPrice || null]);
    }
  }
  if (result.history.length > 1) {
    result.history.sort((a, b) => a[0].localeCompare(b[0]));
    if (result.history.length > 12) result.history = result.history.slice(-12);
  }

  result.districts = parseDistrictLinks(html);
  return result;
}

// The upstream has used both a table and a list of links. Keep URL, price and change together.
function parseDistrictLinks(html) {
  const districts = new Map();
  const remember = (name, link, price, mom) => {
    if (!name || name === "市区" || (!link && !price)) return;
    const url = link && /^https:\/\/fangjia\.gotohui\.com\/fjdata-\d+$/.test(link) ? link : "";
    const prev = districts.get(name);
    districts.set(name, { name, url: url || prev?.url || "", price: price || prev?.price, mom: mom || prev?.mom || "--%" });
  };
  for (const [, row] of html.matchAll(/<tr class="housing-ranking-row">([\s\S]*?)<\/tr>/gi)) {
    const name = cleanHtml(row.match(/class="housing-name"[^>]*>([\s\S]*?)<\/a>/i)?.[1] || row.match(/<td>\s*([^<]+?)\s*<\/td>/i)?.[1]);
    const link = row.match(/href=["'](https:\/\/fangjia\.gotohui\.com\/fjdata-\d+)["']/)?.[1];
    const price = parsePrice(row.match(/class="housing-value"[^>]*>([\s\S]*?)<\/span>/i)?.[1]);
    const change = row.match(/class="housing-mom([^"]*)"[^>]*>([\s\S]*?)<\/span>/i);
    remember(name, link, price, change && normalizeChange(change[2], change[1]));
  }
  for (const [, attrs, body] of html.matchAll(/<a\b([^>]+)>([\s\S]*?)<\/a>/gi)) {
    if (!/class=["'][^"']*(?:\bis-sub\b|\bhousing-name\b)/.test(attrs)) continue;
    const url = attrs.match(/href=["'](https:\/\/fangjia\.gotohui\.com\/fjdata-\d+)["']/i)?.[1];
    if (!url) continue;
    const name = cleanHtml(attrs.match(/title=["']([^"']+)["']/i)?.[1] || body.match(/<span>([^<]+)<\/span>/)?.[1]);
    const change = body.match(/<em class="([^"]*\bfj-city-mom\b[^"]*)">([^<]+)<\/em>/i);
    remember(name, url, parsePrice(body.match(/<b>([^<]+)<\/b>/i)?.[1]), change && normalizeChange(change[2], change[1]));
  }
  return [...districts.values()];
}

module.exports = { parseGotohuiProvinceRows, parseGotohuiCityDetail, parseDistrictLinks };
