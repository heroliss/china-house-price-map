// Read visible observations on a reviewed public district page. The URL,
// title, market type and posted prices must all agree. A masked price is
// missing data, even when the other fields would allow a calculation.
const assert = require("node:assert/strict");
const { agencyLink, agencyArea, day } = require("../../src/market_math");
const { keyFor, observedDate } = require("./home-samples");
const { publicHtml, visibleText } = require("./home-offers");
const { BUILTIN_CITY_CODES } = require("./cities");
const cities = new Map([...BUILTIN_CITY_CODES].map(([city, code]) => [code, city]));

function agencySource({ code, district, url, at }) {
  const match = /^https:\/\/[a-z]+\.5i5j\.com\/(solds|leaseds)\/([a-z]+)\/(?:([a-z0-9]+)\/)?$/.exec(url);
  const city = cities.get(code);
  assert.ok(match && city && typeof district === "string", "缺少我爱我家公开成交目录");
  const [, route, slug, option = ""] = match;
  const rent = route === "leaseds";
  const target = agencyLink({ code, sk: city + "|" + district }, { slug, option, rooms: rent });
  assert.equal(target, url, "我爱我家域名、区划或条件不符");
  const file = `${code}-5i5j-${route}-${slug}${option ? "-" + option : ""}.html`;
  return { file, code, district, slug, option, rent, at: observedDate(at) };
}

function agencyPage(html, source) {
  const { code, district, slug, option, rent, at } = source;
  const city = cities.get(code);
  const body = publicHtml(html);
  const title = visibleText(body.match(/<title\b[^>]*>([^<]{1,300})<\/title>/i)?.[1] || "");
  const local = agencyArea(code, district, slug);
  const parent = local?.parent || slug;
  const label = code === "sh" && district === "浦东新" ? "浦东" :
    code === "taiyuan" && district === "万柏林区" ? "万柏林" :
    code === "tj" && district === "滨海新" ? "滨海新区" :
    code === "suzhou" && parent === "yuanqu" ? "园区" : code === "suzhou" && parent === "xinqu" ? "新区" : district;
  assert.ok(title.endsWith(`-${city}${local?.zone || label}${rent ? "租房" : "二手房"}成交价格-${city}我爱我家官网`),
    "成交页标题与来源不符");
  if (local) {
    const path = visibleText(body).replace(/&gt;|&#62;/gi, ">").replace(/\s+/g, "");
    const type = rent ? "租房成交" : "二手房成交";
    assert.ok(path.includes(`${city}${type}>${label}${type}>${local.zone}${type}`),
      "我爱我家板块导航与区划不符");
  }
  const text = visibleText(body).replace(/&middot;|&#183;/gi, "·").replace(/&sup2;/gi, "²");
  const row = /(?:^| )([\u3400-\u9fff0-9a-zA-Z()（）·.-]{3,32}) (\d)室\s*(\d)厅\s*\d卫 \2室\3厅\s*·\s*(\d+(?:\.\d{1,3})?)平米\s*·\s*[东西南北]+ (成交|签约)日期[：:]\s*(20\d\d-\d\d-\d\d) (\d+(?:\.\d+)?)\s*(元\/月|万\s*单价\s*(\d+)元\/(?:㎡|m²))(?= |$)/g;
  const filter = Number(option.match(/r(\d+)/)?.[1]);
  const rows = [], seen = new Set();
  for (const [, name, n, , size, kind, date, price, suffix, per] of text.matchAll(row)) {
    const rooms = Number(n), area = Number(size), amount = Number(price), unit = Number(per);
    if (kind !== (rent ? "签约" : "成交") || rent !== (suffix === "元/月") ||
        !day(date) || date > at || Date.parse(at) - Date.parse(date) > (rent ? 183 : 365) * 86400000 ||
        rooms < 1 || rooms > 6 || (filter && (filter === 10 ? rooms < 4 : rooms !== filter)) ||
        area < 15 || area > 500 || !Number.isFinite(amount) || amount <= 0 ||
        (!rent && (!Number.isSafeInteger(unit) || unit <= 0 || Math.abs(amount - unit * area / 10000) > .95))) continue;
    const value = [name, date, rooms, area, amount];
    if (!rent) value.push(unit);
    const key = value.join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push(value);
  }
  assert.ok(rows.length && rows.length <= 40, "没有完整成交或本页记录数异常");
  return { code, district, slug, option, rent, at, rows };
}

// Keep a whole sale group out of the map if one unit price is extreme
// against both the district listing price and the district's signed prices.
// Do not trim a group to improve its median. Leases are assessed separately.
function reviewAgencySales(pages, prices = new Map()) {
  const records = new Map(), held = new Set();
  const key = (p, name) => p.code + "|" + keyFor(p.district, name, p.code);
  for (const p of pages) {
    const sk = cities.get(p.code) + "|" + p.district;
    for (const row of p.rows) {
      const [name, , , , , unit] = row;
      // Use is ambiguous, see hangzhou.anjuke.com/prop/view/S4817572942457871.
      if (sk === "杭州|上城" && name === "原筑壹号") held.add(key(p, name) + "|all");
      if (p.rent || !(unit >= 1000 && unit <= 400000)) continue;
      if (!records.has(sk)) records.set(sk, new Map());
      records.get(sk).set(row.slice(0, 5).join("|"), { unit, id: key(p, name) });
    }
  }
  for (const [sk, rows] of records) {
    const a = [...rows.values()].sort((x, y) => x.unit - y.unit);
    const mid = a[a.length >> 1].unit;
    const price = prices.get(sk) || mid;
    for (const { unit, id } of a) {
      if (unit * 2.5 < Math.min(price, mid) || unit > Math.max(price, mid) * 2.5) held.add(id);
    }
  }
  const approved = [], areaReview = [];
  for (const p of pages) {
    if (!p.rent) {
      const rejected = p.rows.filter(([name]) => held.has(key(p, name)) && !held.has(key(p, name) + "|all"));
      if (rejected.length) areaReview.push({ ...p, rows: rejected });
    }
    const rows = p.rows.filter(([name]) => {
      const id = key(p, name);
      return !held.has(id + "|all") && (p.rent || !held.has(id));
    });
    if (rows.length) approved.push({ ...p, rows });
  }
  return { approved, held, areaReview };
}

module.exports = { agencySource, agencyPage, reviewAgencySales };
