const { cleanHtml, normalizeChange, parsePrice, fetchText } = require("./sources");

function parseDistrictRows(html) {
  const rows = [];
  for (const tr of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...tr[1].matchAll(/<td\b([^>]*)>([\s\S]*?)<\/td>/gi)];
    const index = cells.findIndex(td => /\/district\//i.test(td[2]));
    if (index < 0 || !cells[index + 2]) continue;
    const link = cells[index][2].match(/href=["']\/district\/([^"?'#]+)\.html\?city=([\w-]+)["']/i);
    const name = cleanHtml(cells[index][2]);
    const price = parsePrice(cells[index + 1][2]);
    if (!link || !name || !price) continue;
    const change = cells[index + 2];
    rows.push({ code: link[1], cityParam: link[2], name, price, mom: normalizeChange(change[2], change[0]) });
  }
  return rows;
}

function parseCityPage(city, html) {
  const summary = [...html.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)]
    .find(m => /平均房价/.test(m[1]) && /cont_tim/.test(m[1]))?.[1] || "";
  const period = cleanHtml(summary.match(/<span[^>]*cont_tim[^>]*>([^<]+)<\/span>/i)?.[1]).replace(/[()（）]/g, "");
  const cityPrice = parsePrice(cleanHtml(summary).match(/([\d,]+)\s*元\s*\/\s*(?:㎡|平米|平方米)/)?.[1]);
  const change = summary.match(/环比\s*[:：]?\s*<em([^>]*)>([\s\S]*?)<\/em>/i);
  const rows = parseDistrictRows(html);
  if (!period || !cityPrice || (city.districts && !rows.length)) {
    throw new Error("缺少有效的城市汇总或区县明细 " + city.name);
  }
  return { period, cityPrice, cityMom: normalizeChange(change?.[2], change?.[1]), rows };
}

// During one weekly run the three datasets can reuse the same responses.
const sharedPages = new Map();
function getCityPage(url) {
  if (sharedPages.has(url)) return sharedPages.get(url);
  const request = fetchText(url).catch(error => {
    sharedPages.delete(url);
    throw error;
  });
  if (/\/city\/(gz|sz|zh|fs|jm|zq|huizhou|dg|zhongshan|bj|tj|sjz|ts|qhd|hd|xt|bd|zjk|chengde|cangzhou|lf|hengshui)\.html$/.test(url)) {
    sharedPages.set(url, request);
  }
  return request;
}

module.exports = { parseDistrictRows, parseCityPage, getCityPage };
