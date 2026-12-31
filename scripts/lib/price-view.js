// Select the newest geographically verified observation for the generated
// view. Never overwrite the underlying listing snapshot with a different source.
const { normalizeCity, normalizeArea, normalizeProvince } = require("../../src/china_map_shared");
const { monthKey, validateQuote, pairedPrices } = require("./monthly");
const { BUILTIN_CITY_CODES } = require("./cities");
const monthIndex = s => Number(s.slice(0, 4)) * 12 + Number(s.slice(5, 7));
const districtKey = (city, area) => normalizeCity(city) + "|" + normalizeArea(area);

function listedMonth(period) {
  const m = [...String(period || "").matchAll(/(20\d\d)年(1[0-2]|0?[1-9])月/g)].at(-1);
  return m ? m[1] + "-" + m[2].padStart(2, "0") : "";
}

// Keep freshness independent from source preference. Once a listing feed
// stalls its publication month must neither hide the age of later quotes nor
// replace those quotes merely because another calendar month has passed.
// Use recorded mainland fetches in China time, never the build machine clock.
function monthlyFloor(data, trends = {}) {
  const listing = listedMonth(data.metadata?.mainlandPeriod);
  let stamp = Date.parse(data.fetchedAt) || 0;
  for (const t of Object.values(trends)) {
    const at = Date.parse(t?.quote?.at);
    if (at > stamp) stamp = at;
  }
  if (!stamp) return listing;
  const date = new Date(stamp + 8 * 3600000);
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() - 1);
  const previous = date.toISOString().slice(0, 7);
  return previous > listing ? previous : listing;
}

function quoteRecord(base, source, key, firstMonth, floor = firstMonth) {
  const q = validateQuote(source, key);
  if (base?.province && normalizeProvince(base.province) !== normalizeProvince(source.province)) {
    throw Error("月均价所属省份不一致 " + key);
  }
  // A listing of a later period remains useful. For a stale quote from the
  // same source, keep its actual observation month instead of redating it.
  const oldPeriod = Boolean(floor && q.period < floor);
  if (firstMonth && q.period < firstMonth && base && base.source !== "聚汇数据") return base;
  const district = !!source.district;
  const previous = base?.source?.includes("禧泰") && base.price > 0;
  const quality = (district ? "区县" : "城市") + "二手房月均价（" + q.period + "）";
  const record = {
    ...base,
    price: q.price, resalePrice: q.price, resalePriceEstimated: false, priceType: "resale",
    mom: q.mom || "--%", resaleMom: q.mom || "--%", yoy: q.yoy, resaleYoy: q.yoy,
    dataLevel: district ? "district" : "city", province: source.province, supplemental: false,
    source: "聚汇数据", resaleSource: "聚汇数据", quality, resaleQuality: quality,
    period: q.period, oldPeriod, fetchedAt: q.at, url: q.url, trendKey: key,
    fundamentalsAt: q.at, realDistrictFundamentals: district,
    peakPrice: source.peak?.[0], peakDate: source.peak?.[1],
    troughPrice: source.trough?.[0], troughDate: source.trough?.[1], drawdownPct: undefined,
    rentYield: q.rentYield, priceToIncome: q.priceToIncome, priceToWage: q.priceToWage,
    fallbackPrice: previous ? base.price : undefined,
    fallbackDate: previous ? base.fetchedAt : undefined,
  };
  // A headline for December can precede the November new-house release.
  // Use the most recent same-month pair for spreads, never a synthetic value.
  record.paired = pairedPrices(source);
  record.review = q.review;
  record.newReview = q.newReview;
  if (q.newPrice) {
    Object.assign(record, { newPrice: q.newPrice, newSource: "聚汇数据", newPeriod: q.newPeriod, newAt: q.newAt,
      newPriceEstimated: false, newQuality: "新房月均价（" + q.newPeriod + "）", newMom: q.newMom, newYoy: q.newYoy });
    delete record.estimateBasis;
    delete record.estimateRatio;
  } else if (base?.newPriceEstimated || base?.newSource === "聚汇数据") {
    for (const key of ["newPrice", "newPeriod", "newSource", "newAt", "newQuality", "newMom",
      "newYoy", "newPriceEstimated", "estimateRatio", "estimateBasis"]) delete record[key];
  }
  return record;
}

function applyMonthly(data, trends) {
  const firstMonth = listedMonth(data.metadata?.mainlandPeriod);
  const floor = monthlyFloor(data, trends);
  const districts = new Map();
  for (const key of Object.keys(data.districtRecords)) {
    const k = districtKey(...key.split("|"));
    if (!districts.has(k)) districts.set(k, []);
    districts.get(k).push(key);
  }
  let cities = 0, zones = 0, latest = "", at = data.fetchedAt;
  const applied = new Set();
  function take(base, t, key) {
    const record = quoteRecord(base, t, key, firstMonth, floor);
    if (record !== base) {
      if (t.quote.period > latest) latest = t.quote.period;
      if (t.quote.at > at) at = t.quote.at;
      applied.add(key);
    }
    return record;
  }
  for (const row of data.cityData) {
    const key = monthKey(row);
    const t = trends[key];
    if (!t?.quote || t.district) continue;
    const id = row.province + "|" + row.city;
    let record = take(data.cityRecords[id], t, key);
    if (record !== data.cityRecords[id]) cities++;
    const ref = data.cityReferences?.[key];
    if (ref && record && !record.stat) {
      record = withCityReference(record, ref, t);
      if (record.alternate && ref.at > at) at = ref.at;
    }
    data.cityRecords[id] = record;
    data.cityRecords[row.city] = record;
    row.price = record.price;
    row.newPrice = record.newPrice;
  }
  for (const [key, t] of Object.entries(trends)) {
    if (!t.quote || !t.district) continue;
    const sk = districtKey(t.city, t.district);
    const keys = districts.get(sk) || [t.city + "|" + t.district];
    for (const k of keys) {
      const record = take(data.districtRecords[k], t, key);
      if (record) data.districtRecords[k] = record;
    }
    if (applied.has(key)) zones++;
  }
  return { cities, zones, latest, at };
}

// Hold a new source for review when it diverges strongly, with wider
// tolerance beyond a quarter. A ranking count is not a transaction count.
function conflictingReference(base, ref) {
  if (!base?.price || !ref?.p || !base.period || !ref.period || base.source === "房天下查房价") return false;
  const elapsed = Math.abs(monthIndex(base.period) - monthIndex(ref.period));
  return elapsed <= 12 &&
    Math.max(base.price, ref.p) >= Math.min(base.price, ref.p) * (elapsed <= 3 || ref.singleMatch ? 2 : 3);
}

// Only directly identified city pages may contribute comparisons. The month
// in the headline may lag the collection date by one month, including January.
function validCityReference(key, q) {
  const code = q?.url?.match(/^https:\/\/m\.fang\.com\/fangjia\/([a-z0-9]{2,20})\/$/)?.[1];
  const city = key.split("|")[1];
  const registered = BUILTIN_CITY_CODES.get(city);
  if (!code || !city || (registered && registered !== code) ||
      !Number.isSafeInteger(q.p) || q.p < 600 || q.p > 450000 ||
      !/^20\d\d-(0[1-9]|1[012])$/.test(q.period) || !Number.isFinite(Date.parse(q.at))) return false;
  const observed = new Date(Date.parse(q.at) + 28800000).toISOString().slice(0, 7);
  return [0, 1].includes(monthIndex(observed) - monthIndex(q.period));
}

function mergeCityReferences(previous = {}, next = {}) {
  const out = { ...previous };
  for (const [key, q] of Object.entries(next)) {
    if (!validCityReference(key, q)) throw Error("城市对照价无效 " + key);
    const old = out[key];
    if (old && (q.period < old.period || q.at < old.at || old.url !== q.url ||
        conflictingReference({ price: old.p, period: old.period }, q))) continue;
    out[key] = q;
  }
  return out;
}

// Compare observations for exactly the same calendar month. A history gap
// stays blank. Neither outlet contributes to the other's trend or spread.
function withComparison(base, ref, source) {
  const same = base.period === ref.period ? base.price :
    source?.series?.find(([period]) => period === ref.period)?.[1];
  const alternate = { ...ref, source: "房天下查房价" };
  if (same > 0 && base.source === "聚汇数据") alternate.matched = same;
  return { ...base, alternate };
}

function withCityReference(base, ref, t) {
  if (!validCityReference(monthKey(t), ref)) throw Error("全市参考价无效 " + t.city);
  const baseline = base.period ? base : { ...base, period: t.quote.period };
  if (!base.price || conflictingReference(baseline, ref) ||
      Math.abs(monthIndex(t.quote.period) - monthIndex(ref.period)) > 4) return base;
  return withComparison(base, { ...ref, city: true }, t);
}

// The two publishers describe different samples. Compare them side by side.
// A recent dated district page may replace an inherited, undated or stale
// observation. Do not move ratios or changes to a different publisher.
function withDistrictReference(base, d, firstMonth = "", trend) {
  if (!d?.ranking || d.cityScope || !d.reference) return base;
  const { period, at, p } = d.reference;
  if (!/^[a-z0-9]+_list_\d+$/.test(d.du) || !d.du.startsWith(d.code + "_list_") ||
      !Number.isSafeInteger(p) || p < 800 || p > 450000 || !/^20\d\d-(0[1-9]|1[012])$/.test(period) ||
      !Number.isFinite(Date.parse(at))) throw Error("区县参考价无效 " + d.du);
  if (conflictingReference(base, d.reference)) return base;
  const url = "https://m.fang.com/fangjia/" + d.du + "/";
  const source = "房天下查房价";
  const previous = base?.price && !base.inheritedCityAverage;
  const singleMatch = d.reference.singleMatch === true;
  if (singleMatch && !previous) return base;
  const replace = !singleMatch && (!previous || (period >= firstMonth && (!base.period || base.oldPeriod && period > base.period)));
  if (!replace) {
    if (base.source === source) return base;
    return withComparison(base, { p, period, url, at, ...(singleMatch ? { singleMatch } : {}) }, trend);
  }
  const quality = "区县二手房参考均价（" + period + "）";
  const record = { price: p, resalePrice: p, source, resaleSource: source, quality, resaleQuality: quality,
    priceType: "resale", dataLevel: "district", supplemental: true, mom: "--%", fetchedAt: at,
    period, url, oldPeriod: period < firstMonth, trendKey: base?.trendKey };
  if (previous && base.source === "聚汇数据" && base.period && /^https:\/\/fangjia\.gotohui\.com\/fjdata-\d+$/.test(base.url)) {
    record.alternate = { p: base.price, period: base.period, source: base.source, url: base.url, at: base.fetchedAt };
    if (base.newPrice && base.newPeriod && !base.newPriceEstimated) {
      for (const key of ["newPrice", "newSource", "newPeriod", "newQuality", "newAt", "newMom", "newYoy", "newReview"]) {
        if (base[key] != null) record[key] = base[key];
      }
      record.newUrl = base.url;
    }
  }
  if (previous && base.source?.includes("禧泰")) {
    record.fallbackPrice = base.price;
    record.fallbackDate = base.fetchedAt;
  }
  return record;
}

module.exports = { validCityReference, mergeCityReferences, listedMonth, monthlyFloor, applyMonthly, quoteRecord, withDistrictReference, conflictingReference };
