// 5i5j publishes district results, including some masked prices. Only
// complete observations with a visible date and amount are admissible.
// A signed rent does not say whether it covered the whole dwelling.
const assert = require("node:assert/strict");
const { noteSpread } = require("./price-notices");
const { tradeDistrict } = require("../../src/suzhou_park");
const { saleLocations, leaseLocations } = require("./agency-locations");
const { withSaleBands } = require("./sale-bands");
const { day, noEstimate, agencyArea, agencyRoute, validAgency } = require("../../src/market_math");
const { keyFor } = require("./home-samples");

function aggregate(rows, code, district, rooms, checks, key) {
  const at = rows.map(r => r.at).sort().at(-1);
  const age = s => (Date.parse(at) - Date.parse(s)) / 86400000;
  const current = rows.filter(r => age(r.at) <= 7 && age(r.date) <= (rooms ? 183 : 365));
  if (!current.length) return;
  current.sort((a, b) => b.date.localeCompare(a.date) || b.at.localeCompare(a.at));
  const values = current.map(r => r.value).sort((a, b) => a - b);
  const count = values.length;
  const value = Math.round((values[Math.floor(count / 2)] + values[Math.floor((count - 1) / 2)]) / 2);
  const factor = rooms ? 2 : 1.8;
  if (values[0] * factor < value || value * factor < values.at(-1) ||
      (count === 2 && values[0] * factor < values[1])) {
    noteSpread(checks, key, rooms ? "ijRent" : "ijSale", at);
    return;
  }
  const proof = rows => {
    const entry = rows.find(t => t.place?.sold) || rows.find(t => t.place);
    return entry ? { place: entry.place } : {};
  };
  const { name, slug, option, date: last } = current[0];
  const meanArea = Math.round(current.reduce((sum, r) => sum + r.area, 0) * 10 / count) / 10;
  const g = { name, slug, option, value, count, meanArea, first: current.at(-1).date, last, at };
  if (rooms) g.rooms = rooms;
  else Object.assign(g, proof(current));
  assert.ok(validAgency(g, code, district, !!rooms), "我爱我家成交汇总异常");
  return rooms ? g : withSaleBands(g, current, rows => ({ slug: rows[0].slug, option: rows[0].option, ...proof(rows) }));
}

// Some district price tables add a street prefix to a particular home.
// Only reviewed spellings may be used, only for the listed parcel, and
// only for this source. Never strip a street from arbitrary home names.
function agencyAddresses(code, excluded = new Set(), checks = require("./agency-addresses.json")) {
  const index = new Map(), taken = new Set(), ids = new Set();
  for (const { code: city, district, id, name, street, source, evidence } of checks) {
    if (city !== code) continue;
    const key = keyFor(district, name, code), from = keyFor(district, source, code);
    assert.ok(Number.isSafeInteger(id) && id !== 0 && street.length >= 2 && name.length >= 3 &&
      source === street + name && key !== from && !ids.has(id) && !taken.has(key) && !taken.has(from) &&
      Array.isArray(evidence) && evidence.length && evidence.every(s => /^https:\/\/[^ ]+$/.test(s)),
    "街道与小区名、地块编号或核对依据有误");
    ids.add(id);
    taken.add(key);
    taken.add(from);
    if (!excluded.has(key) && !excluded.has(from)) index.set(key, { id, name, source, key: from });
  }
  return index;
}

function agencyRecords(pages, code, excluded = new Set(), checks, areaReview = false, context = {}) {
  const location = saleLocations(pages, code, context);
  const localLease = pages.some(p => p.rent && agencyArea(code, p.district, p.slug)) &&
    leaseLocations(pages, code, context);
  const groups = new Map(), rejected = new Set(excluded), visited = new Set();
  for (const page of pages) {
    const { district, slug, option, rent, at, rows } = page;
    assert.ok(page.code === code && typeof rent === "boolean" && day(at) &&
      typeof district === "string" && /^[\u3400-\u9fff]{2,6}$/.test(district) &&
      agencyRoute(code, district, slug, option, rent) && Array.isArray(rows) && rows.length >= 1 && rows.length <= 40,
    "我爱我家来源、区划、日期或记录数有误");
    const local = agencyArea(code, district, slug);
    const parent = local?.parent || slug;
    const route = [rent, slug, option].join("/");
    assert.ok(!visited.has(route), "同一成交页不混用多次快照");
    visited.add(route);
    const filter = Number(option.match(/r(\d+)/)?.[1]);
    for (const row of rows) {
      assert.ok(Array.isArray(row) && row.length === (rent ? 5 : 6), "价格或面积不完整");
      const [name, date, rooms, area, total, unit] = row;
      assert.ok(typeof name === "string" && /^[\u3400-\u9fff0-9a-zA-Z()（）·.-]{3,32}$/.test(name) &&
        day(date) && date <= at && Number.isInteger(rooms) && rooms >= 1 && rooms <= 6 &&
        (!filter || (filter === 10 ? rooms >= 4 : rooms === filter)) &&
        Number.isFinite(area) && area >= 15 && area <= 500 && Number.isFinite(total) && total > 0,
      "我爱我家小区、日期、室数或金额异常");
      if (noEstimate(name) || area / rooms < 10 || area / rooms > 105 ||
          /公寓|别墅|商铺|车位|公租|酒店|住宅楼|安置|厂房|职工|宿舍|写字楼|商住|商业|商场|工业|会所|仓库|商务|青年|学生|部队|综合楼|大厦$|中心$|小学|中学|学校|公司|大学|人才|地下|回迁|商办|车库|里弄|合租|路(?:\d+号)?$/.test(name)) continue;
      if (rent) {
        if (local && !localLease(page, row)) continue;
        if (!Number.isInteger(total) || total < 650 || total > 40000 || total / area < 8 || total / area > 250) continue;
      } else {
        // Listed total is rounded to 万. Never reconstruct a masked price.
        assert.ok(Number.isInteger(unit) && unit > 0 && Math.abs(total - unit * area / 10000) <= 1.01,
          "我爱我家成交单价与面积、总价不符");
        if (total < 15 || unit < 3500 || unit > 290000) continue;
      }
      const target = tradeDistrict(code, page, name);
      const key = keyFor(target, name, code);
      if (excluded.has(key)) continue;
      const position = rent || areaReview ? {} : location(page, row);
      if (!position) {
        if (Date.parse(at) - Date.parse(date) <= 365 * 86400000) noteSpread(checks, key, "ijPlace", at);
        continue;
      }
      if (!groups.has(key)) groups.set(key, { district: target, parent, board: "", records: new Map() });
      const home = groups.get(key);
      if (parent !== home.parent || (local && home.board && home.board !== slug)) rejected.add(key);
      if (local) home.board = slug;
      const id = [rent, date, area, total].join("/");
      const prev = home.records.get(id);
      // The page has no transaction identifier. A repeated natural key
      // with conflicting fields invalidates that record, not other dates,
      // amounts or an independent sale/lease. A later copy cannot revive it.
      if (prev === null) continue;
      if (prev && (prev.rooms !== rooms || (!rent && prev.value !== unit))) {
        home.records.set(id, null);
        continue;
      }
      if (!prev || at > prev.at) home.records.set(id, { date, at, rooms, area, name, slug, option, rent, ...position, value: rent ? total : unit });
    }
  }
  const result = new Map();
  for (const [key, { district, records }] of groups) {
    if (rejected.has(key)) continue;
    const a = [...records.values()].filter(Boolean);
    if (areaReview) {
      for (const r of a) {
        assert.ok(!r.rent, "区内价格复核只针对买卖成交");
        const days = (Date.parse(r.at) - Date.parse(r.date)) / 86400000;
        if (days <= 365) noteSpread(checks, key, "ijArea", r.at);
      }
      continue;
    }
    const ijSale = aggregate(a.filter(r => !r.rent), code, district, null, checks, key);
    const ijRents = [1, 2, 3, 4, 5, 6].map(n =>
      aggregate(a.filter(r => r.rent && r.rooms === n), code, district, n, checks, key)).filter(Boolean);
    if (ijSale || ijRents.length) result.set(key, { ...(ijSale ? { ijSale } : {}), ...(ijRents.length ? { ijRents } : {}) });
  }
  return result;
}

module.exports = { agencyAddresses, agencyRecords };
