// Monthly city and district observations stay together with their dated
// histories. Keep the national ranking and six-month listings independently.
const { normalizeCity, normalizeProvince, normalizeArea } = require("../../src/china_map_shared");
const { cleanHtml } = require("./sources");
const { priceMonth } = require("./gotohui");

const GOTOHUI_PROVINCES = [
  ["北京", 1, true], ["上海", 3, true], ["天津", 4, true], ["重庆", 6, true],
  ["广东", 7, false], ["江苏", 9, false], ["山东", 25, false], ["浙江", 2, false],
  ["河南", 14, false], ["四川", 29, false], ["福建", 8, false], ["湖北", 17, false],
  ["湖南", 18, false], ["安徽", 10, false], ["河北", 15, false], ["陕西", 27, false],
  ["江西", 20, false], ["辽宁", 21, false], ["云南", 28, false], ["广西", 11, false],
  ["贵州", 13, false], ["山西", 26, false], ["内蒙古", 22, false], ["新疆", 31, false],
  ["黑龙江", 16, false], ["吉林", 19, false], ["甘肃", 30, false], ["海南", 12, false],
  ["宁夏", 23, false], ["青海", 24, false], ["西藏", 32, false],
];

const marketUrl = /^https:\/\/fangjia\.gotohui\.com\/fjdata-\d+$/;
const marketPeriod = /^20\d\d-(?:0[1-9]|1[0-2])$/;
const marketPrice = p => Number.isSafeInteger(p) && p >= 600 && p <= 450000;
const asMonth = value => new Date(Date.parse(value) + 28800000).toISOString().slice(0, 7);

function monthKey(entry) {
  return entry.district ? "dist:" + normalizeCity(entry.city) + "|" + normalizeArea(entry.district) :
    normalizeProvince(entry.province) + "|" + normalizeCity(entry.city);
}

const provinceSources = new Map(GOTOHUI_PROVINCES.map(([province, id, municipality]) => [
  province, { url: "https://fangjia.gotohui.com/fjdata-" + id, municipality },
]));

// A partial province directory need not stale every city. Only reuse the URL,
// never the old observation date. The downloaded page still has to match the
// title, heading and parent province. Duplicate destinations are ambiguous.
function verifiedCityEntries(discovered, previous = {}) {
  const jobs = new Map(), conflicts = new Set(), links = new Map();
  function add(row) {
    const province = normalizeProvince(row.province);
    const origin = provinceSources.get(province);
    if (!origin || !row.city || !marketUrl.test(row.url) || row.district) return;
    const id = monthKey(row);
    if (origin.municipality && (normalizeCity(row.city) !== province || row.url !== origin.url)) return;
    if (jobs.has(id) && jobs.get(id).url !== row.url) conflicts.add(id);
    if (links.has(row.url) && links.get(row.url) !== id) {
      conflicts.add(id);
      conflicts.add(links.get(row.url));
    }
    links.set(row.url, id);
    jobs.set(id, { ...row, province, provinceUrl: origin.municipality ? undefined : origin.url });
  }
  for (const row of discovered) add(row);
  for (const [key, row] of Object.entries(previous)) {
    if (!row?.quote || row.district || key !== monthKey(row) || jobs.has(key)) continue;
    add({ province: row.province, city: row.city, url: row.quote.url });
  }
  return [...jobs].filter(([key]) => !conflicts.has(key)).map(([, row]) => row);
}

function checkMarketPage(html, entry) {
  if (!marketUrl.test(entry.url) || !entry.city || !entry.province) return false;
  const title = cleanHtml(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]);
  const heading = cleanHtml(html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1]);
  const full = title.match(/^(.+?)房价(?:查询|走势)/)?.[1];
  const area = heading.match(/^(.+?)房价$/)?.[1];
  if (!full || !area) return false;
  const city = normalizeCity(entry.city);
  if (!entry.district) {
    if (normalizeCity(full) !== city || normalizeCity(area) !== city) return false;
    if (!entry.provinceUrl) return true;
    return [...html.matchAll(/<li class="breadcrumb-item">\s*<a href="([^"]+)">([^<]+)房价<\/a>/gi)].some(([, link, label]) =>
      link === entry.provinceUrl && normalizeProvince(label) === normalizeProvince(entry.province));
  }
  if (normalizeArea(area) !== normalizeArea(entry.district)) return false;
  if (full !== area && (!full.endsWith(area) || normalizeCity(full.slice(0, -area.length)) !== city)) return false;
  // Counties often omit their parent in the title. Confirm a backlink to
  // the exact verified city page, including its visible city label.
  if (!entry.parentUrl) return full !== area;
  if (!marketUrl.test(entry.parentUrl)) return false;
  return [...html.matchAll(/<li class="breadcrumb-item">\s*<a href="([^"]+)">([^<]+)房价<\/a>/gi)].some(([, link, label]) =>
    link === entry.parentUrl && normalizeCity(label) === city);
}

function monthNumber(period) {
  return Number(period.slice(0, 4)) * 12 + Number(period.slice(5));
}

// An in-progress monthly headline can disagree with its own history or
// change rate. Keep the last comparable observation and disclose the flag.
// Percentages are rounded by the source. Allow 0.3 percentage points.
function reviewHeadline(series, column, period, price, mom) {
  const exact = series.find(r => r[0] === period && marketPrice(r[column]));
  const previous = series.findLast(r => r[0] < period && marketPrice(r[column]));
  if (exact && exact[column] !== price) return { reason: "conflict", use: exact };
  if (!previous) return null;
  if (monthNumber(period) !== monthNumber(previous[0]) + 1) {
    if (Math.abs(price / previous[column] - 1) >= .25) {
      // No observation for the preceding month. Keep the dated price but
      // suppress an unverifiable month-on-month comparison.
      const use = [period, null, null];
      use[column] = price;
      return { reason: "gap", use };
    }
    return null;
  }
  const change = 100 * (price / previous[column] - 1);
  if (Math.abs(change - Number.parseFloat(mom)) > .3) return { reason: "rate", use: exact || previous };
  if (!exact && Math.abs(change) >= 25) return { reason: "jump", use: previous };
  return null;
}

function pairedPrices(row) {
  const q = row.quote;
  const series = new Map(row.series.map(([m, p, n]) => [m, [m, p, n]]));
  function add(month, col, price) {
    if (!price) return;
    if (!series.has(month)) series.set(month, [month, null, null]);
    series.get(month)[col] = price;
  }
  add(q.period, 1, q.price);
  add(q.newPeriod, 2, q.newPrice);
  // A sparse 12-row history may reach back years. Only the latest three
  // calendar months at capture time belong in a current spread.
  const floor = monthNumber(asMonth(q.at)) - 2;
  return [...series.values()].filter(([month, p, n]) => month <= q.period && monthNumber(month) >= floor && p && n)
    .sort(([a], [b]) => a.localeCompare(b)).at(-1);
}

function validateQuote(row, key) {
  const q = row?.quote;
  if (!q || !marketUrl.test(q.url) || !marketPrice(q.price) || !marketPeriod.test(q.period) ||
      !Number.isFinite(Date.parse(q.at)) || q.period > asMonth(q.at) ||
      !row.province || !row.city || monthKey(row) !== key) throw Error("月度行情范围或日期无效 " + key);
  if (q.newPrice != null && (!marketPrice(q.newPrice) || !marketPeriod.test(q.newPeriod) ||
      q.newPeriod > asMonth(q.at) || !Number.isFinite(Date.parse(q.newAt)) || q.newPeriod > asMonth(q.newAt) ||
      Date.parse(q.newAt) > Date.parse(q.at))) throw Error("新房行情日期或价格无效 " + key);
  for (const field of ["mom", "yoy", "newMom", "newYoy"]) {
    if (q[field] && !/^(?:--|[+-]?\d{1,3}(?:\.\d{1,2})?)%$/.test(q[field])) throw Error("月度变化无效 " + key);
  }
  for (const flag of [q.review, q.newReview]) {
    if (flag && (!marketPeriod.test(flag.period) || flag.period > asMonth(q.at) || !marketPrice(flag.price) ||
        !["conflict", "rate", "jump", "history", "gap"].includes(flag.reason))) throw Error("月度复核原因无效 " + key);
  }
  let prev = "";
  for (const [period, price, fresh] of row.series) {
    if (!marketPeriod.test(period) || period <= prev || period > asMonth(q.at) ||
        (price !== null && !marketPrice(price)) || (fresh !== null && !marketPrice(fresh)) ||
        (!fresh && !price)) throw Error("月度历史序列异常 " + key);
    prev = period;
  }
  if (row.series.length < 2 || row.series.length > 12) throw Error("历史序列缺少月份 " + key);
  for (const [col, flag, period, price] of [[1, q.review, q.period, q.price], [2, q.newReview, q.newPeriod, q.newPrice]]) {
    const same = row.series.find(v => v[0] === period && v[col]);
    if (same && same[col] !== price) throw Error("相同月份与历史报价不一致 " + key);
    if (!flag) continue;
    const supported = flag.reason === "history" ? col === 2 && same && flag.period < period :
      flag.reason === "gap" ? flag.period === period && price === flag.price && row.series.some(v => v[0] < period && v[col]) :
        flag.period >= period && same;
    if (!supported) {
      throw Error("待复核行情缺少历史依据 " + key);
    }
  }
  return q;
}

function makeMonthly(entry, detail, at, last) {
  const { city, province, district, url } = entry;
  const key = monthKey(entry), prior = last?.quote;
  let price = detail.resalePrice, period = priceMonth(detail.resalePeriod);
  if (!marketPrice(price) || !period || !marketUrl.test(url) || !Number.isFinite(Date.parse(at))) return null;
  if (prior && (Date.parse(at) < Date.parse(prior.at) || period < prior.period)) return null;
  if (detail.history.length < 2) return null;
  if (last && (detail.history.at(-1)[0] < last.series.at(-1)[0] ||
      detail.history.length < Math.max(2, last.series.length - 2))) return null;
  if (period > asMonth(at)) return null;
  const check = reviewHeadline(detail.history, 1, period, price, detail.mom);
  const review = check && { period, price, reason: check.reason };
  if (check) [period, price] = check.use;
  if (prior && (period < prior.period || price < prior.price * .55 || price > prior.price * 1.8)) return null;
  const quote = { price, period, at, url, mom: check ? "--%" : detail.mom, yoy: check ? "" : detail.yoy };
  if (review) quote.review = review;
  let newPeriod = priceMonth(detail.newPeriod), newPrice = detail.newPrice;
  if (marketPrice(newPrice) && newPeriod && newPeriod <= asMonth(at)) {
    const test = reviewHeadline(detail.history, 2, newPeriod, newPrice, detail.newMom);
    const flag = test && { period: newPeriod, price: newPrice, reason: test.reason };
    if (test) [newPeriod, , newPrice] = test.use;
    if (!prior?.newPrice || (newPeriod >= prior.newPeriod && newPrice >= prior.newPrice * .55 && newPrice <= prior.newPrice * 1.8)) {
      Object.assign(quote, { newPrice, newPeriod, newAt: at,
        newMom: test ? "--%" : detail.newMom, newYoy: test ? "" : detail.newYoy });
      if (flag) quote.newReview = flag;
    }
  }
  // The source may stop updating the sale headline but continue publishing
  // the new-home column. Prefer an explicitly dated recent observation.
  const latest = detail.history.findLast(r => marketPrice(r[2]));
  if (latest && latest[0] > (quote.newPeriod || "") && latest[0] >= (prior?.newPeriod || "") &&
      monthNumber(latest[0]) >= monthNumber(asMonth(at)) - 2 &&
      (!prior?.newPrice || (latest[2] >= prior.newPrice * .55 && latest[2] <= prior.newPrice * 1.8))) {
    if (quote.newPeriod) quote.newReview = { period: quote.newPeriod, price: quote.newPrice, reason: "history" };
    Object.assign(quote, { newPrice: latest[2], newPeriod: latest[0], newAt: at, newMom: "--%", newYoy: "" });
  }
  if (!quote.newPrice && prior?.newPrice) {
    for (const f of ["newPrice", "newPeriod", "newAt", "newMom", "newYoy", "newReview"]) quote[f] = prior[f];
  }
  for (const [k, cap] of [["rentYield", 20], ["priceToIncome", 120], ["priceToWage", 200]]) {
    if (!review && detail[k] > 0 && detail[k] < cap) quote[k] = detail[k];
  }
  const row = { city, province, ...(district ? { district } : {}), series: detail.history, quote };
  for (const tag of ["peak", "trough"]) {
    const p = detail[tag + "Price"], date = detail[tag + "Date"];
    if (marketPrice(p) && marketPeriod.test(date) && date <= period) row[tag] = [p, date];
  }
  validateQuote(row, key);
  return row;
}

module.exports = { GOTOHUI_PROVINCES, verifiedCityEntries, monthKey, checkMarketPage, validateQuote, makeMonthly, asMonth, pairedPrices, reviewHeadline };
