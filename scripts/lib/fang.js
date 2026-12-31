const { cleanHtml, parsePrice, normalizeChange } = require("./sources");

// A city page mixes districts, submarkets, and recommendations. Keep a single
// list item together and accept only district links for the requested city.
// The caller also checks these marketing names against mapped district names.
function parseFangDistrictRows(html, code) {
  const rows = new Map();
  const add = (name, price, mom = "--%") => {
    if (name && price && !rows.has(name)) rows.set(name, { name, price, mom });
  };
  for (const [, li] of html.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)) {
    const match = li.match(/^\s*<a\b[^>]*href=["']https?:\/\/m\.fang\.com\/fangjia\/([a-z0-9]+)_list_\d+\/?["'][^>]*>\s*<h3>([^<]+)<\/h3>/i);
    if (!match || match[1] !== code) continue;
    const price = li.match(/<div class="price">\s*<span>([\d,]+)<\/span>[^<]*<\/div>/i);
    if (!price) continue;
    const change = li.slice(price.index + price[0].length).match(/^\s*<span class="([^"]+)">([^<]+)<\/span>/i);
    add(cleanHtml(match[2]), parsePrice(price[1]), normalizeChange(change?.[2], change?.[1]));
  }
  const labels = html.match(/labelStyles=([^"]+)/)?.[1] || "";
  for (const item of labels.split("|")) {
    const label = item.match(/^([^,]+?)\s+([\d,]+)元\//);
    if (label) add(cleanHtml(label[1]), parsePrice(label[2]));
  }
  return [...rows.values()];
}

// A directory link may redirect to the default city's perfectly valid page.
// A quote in the developer section must never fill the resale field.
function validCityPage(html, city) {
  const title = cleanHtml(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]);
  return !!city && title.startsWith(city + "房价_") && title.includes(city + "二手房价格");
}
function cityPageQuote(html, city, code, at, type = "esf") {
  if (type !== "esf" && type !== "xf") return null;
  if (!validCityPage(html, city) || !/^[a-z0-9]{2,20}$/.test(code) || !Number.isFinite(Date.parse(at))) return null;
  const content = /<div\b[^>]*\bid=["'](xf|esf)["'][^>]*>\s*<section\b[^>]*>([\s\S]{1,7000}?)<\/section>/gi;
  const parts = Array.from(html.matchAll(content)).filter(m => m[1] === type);
  if (parts.length !== 1) return null;
  const section = parts[0][2];
  const label = type === "esf" ? "二手房" : "新房";
  if (!section.includes("<h3>" + city + label + "房价走势</h3>")) return null;
  const headline = section.match(/<div class="data-num price">\s*<i>([\d,]+)<\/i>\s*元\/平<\/div>\s*<p>(\d{1,2})月参考均价/i);
  const value = parsePrice(headline?.[1]), month = Number(headline?.[2]);
  const when = new Date(Date.parse(at) + 8 * 3600000);
  const year = when.getUTCFullYear() - (month > when.getUTCMonth() + 1 ? 1 : 0);
  const period = year + "-" + String(month).padStart(2, "0");
  if (!(value >= 600 && value <= 450000 && month >= 1 && month <= 12) ||
      (when.getUTCMonth() + 1 - month + 12) % 12 > 1 ||
      !html.includes(city + "房价走势" + when.getUTCFullYear() + "年")) return null;
  return { p: value, period, at, url: "https://m.fang.com/fangjia/" + code + "/" };
}

function newOnlyPage(html, city, code, at) {
  const q = cityPageQuote(html, city, code, at, "xf");
  return q && { price: null, newPrice: q.p, newPeriod: q.period, newAt: at, dataLevel: "city", priceType: "new-only",
    newSource: "房天下查房价", newQuality: "在售新房参考价", newUrl: q.url };
}

const reviewCities = { 昌都: "西藏", 那曲: "西藏", 果洛: "青海", 海北: "青海", 黄南: "青海",
  玉树: "青海", 怒江: "云南", 甘南: "甘肃" };

module.exports = { parseFangDistrictRows, validCityPage, cityPageQuote, newOnlyPage, reviewCities };
