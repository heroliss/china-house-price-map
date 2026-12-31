#!/usr/bin/env node

const { GOTOHUI_PROVINCES, verifiedCityEntries, checkMarketPage, makeMonthly, pairedPrices } = require("./lib/monthly");
const { synchronizeMarkets } = require("./lib/public-markets");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const {
  normalizeProvince,
  normalizeCity,
  normalizeArea,
  comparableRecord,
  clampEstimateRatio,
} = require(path.join(ROOT, "src", "china_map_shared"));

const DATA_FILE = path.join(ROOT, "data", "china_house_prices.json");
const TRENDS_FILE = path.join(ROOT, "data", "china_city_trends.json");

const SOURCE_URL = "https://m.creprice.cn/";
const CITY_PAGE_CONCURRENCY = 3;
const FANG_CITY_LIST_URL = "https://m.fang.com/city/hotcity.jsp?city=hz&burl=/fangjia";
const FANG_PAGE_CONCURRENCY = 3;
const GOTOHUI_CONCURRENCY = 3;

const DESKTOP_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
const MOBILE_USER_AGENT = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";

const { fetchText, cleanHtml, writeJson, mapPool, runCli, paused, normalizeChange, parsePrice } = require("./lib/sources");

const { parseGotohuiProvinceRows, parseGotohuiCityDetail } = require("./lib/gotohui");

function parseRanking(html) {
  const rows = [];
  const rowRe = /<tr[\s\S]*?<td>\s*\d+\s*<\/td>[\s\S]*?<td><a class='blue' href="\/city\/([^"]+)\.html"[^>]*>([^<]+)<\/a><\/td>[\s\S]*?<td><a class='blue' href="\/province\/([^"]+)\.html"[^>]*>([^<]+)<\/a><\/td>[\s\S]*?<td>\s*([\d,]+)\s*<\/td>[\s\S]*?<td>\s*<span([^>]*)>([\s\S]*?)<\/span>/g;
  let match;
  while ((match = rowRe.exec(html))) {
    const price = parsePrice(match[5]);
    if (!price) continue;
    rows.push({
      slug: match[1],
      city: cleanHtml(match[2]),
      provinceSlug: match[3],
      province: cleanHtml(match[4]),
      price,
      mom: normalizeChange(match[7], match[6]),
    });
  }
  const periodMatch = html.match(/全国城市房价排行[\s\S]{0,220}?title=["\x27]([^"\x27]+)["\x27]/) || html.match(/<title>[^<]*?(\d{4}年\d{1,2}月)/);
  return { rows, period: periodMatch ? cleanHtml(periodMatch[1]) : "" };
}

const { parseDistrictRows, getCityPage } = require("./lib/creprice");

async function fetchCrepriceDistrictData(cityRows) {
  const districtData = {};
  const cityDistrictCounts = {};
  const errors = [];

  await mapPool(cityRows, CITY_PAGE_CONCURRENCY, async row => {
    if (paused.has("m.creprice.cn")) return;
    const url = `https://m.creprice.cn/city/${row.slug}.html`;
    try {
      const html = await getCityPage(url);
      const districts = parseDistrictRows(html);
      if (!districts.length) throw new Error("未解析到有效区县");
      cityDistrictCounts[row.city] = districts.length;
      for (const district of districts) {
        districtData[`${row.city}|${district.name}`] = [district.price, district.mom];
      }
    } catch (error) {
      errors.push({ city: row.city, url, error: error.message });
    }
  });

  return { districtData, cityDistrictCounts, errors };
}

async function fetchGotohuiAll(previous = {}) {
  const cityEntries = [];
  const errors = [];

  await mapPool(GOTOHUI_PROVINCES, GOTOHUI_CONCURRENCY, async ([provinceName, id, isMunicipality]) => {
    const url = `https://fangjia.gotohui.com/fjdata-${id}`;
    try {
      const html = await fetchText(url, { userAgent: DESKTOP_UA });
      if (isMunicipality) {
        cityEntries.push({
          province: provinceName,
          city: provinceName,
          url,
          prefetchedHtml: html,
        });
      } else {
        const rows = parseGotohuiProvinceRows(html, provinceName);
        for (const row of rows) cityEntries.push(row);
      }
    } catch (error) {
      errors.push({ scope: "province", province: provinceName, url, error: error.message });
      console.warn(`Gotohui province skipped ${provinceName}: ${error.message}`);
    }
  });

  const verified = verifiedCityEntries(cityEntries, previous);
  console.log(`聚汇省级目录 ${cityEntries.length} 条，合并已核验链接后待查 ${verified.length} 城`);

  const cityDetails = {};
  const districtData = {};
  const trends = {};
  let districtCount = 0;
  const districtLinks = new Map();
  const allowed = verified.length && !paused.has("fangjia.gotohui.com") ? mappedDistrictKeys() : new Set();

  await mapPool(verified, GOTOHUI_CONCURRENCY, async entry => {
    if (!entry.prefetchedHtml && paused.has("fangjia.gotohui.com")) return;
    try {
      const html = entry.prefetchedHtml || await fetchText(entry.url, { userAgent: DESKTOP_UA });
      if (!checkMarketPage(html, entry)) throw Error("行情页城市不符");
      const detail = parseGotohuiCityDetail(html);
      const trendKey = `${normalizeProvince(entry.province)}|${normalizeCity(entry.city)}`;
      const month = makeMonthly(entry, detail, new Date().toISOString(), previous[trendKey]);
      if (!month) throw new Error("行情页月份、价格或历史不完整");
      trends[trendKey] = month;
      const { price: resalePrice, period: resalePeriod, newPrice, newPeriod, mom, yoy } = month.quote;

      cityDetails[`${entry.province}|${entry.city}`] = {
        province: entry.province,
        city: entry.city,
        url: entry.url,
        resalePrice,
        resalePeriod, yoy, mom, newPrice, newPeriod, paired: pairedPrices(month),
        newAt: month.quote.newAt, newYoy: month.quote.newYoy, newMom: month.quote.newMom,
        peakPrice: month.peak?.[0], peakDate: month.peak?.[1],
        troughPrice: month.trough?.[0], troughDate: month.trough?.[1],
        rentYield: month.quote.rentYield, priceToIncome: month.quote.priceToIncome, priceToWage: month.quote.priceToWage,
        trendKey,
      };

      districtLinks.set(entry.url, detail.districts);
      for (const dist of detail.districts) {
        if (!dist.price || !allowed.has(districtKey(entry.city, dist.name))) continue;
        const key = `${entry.city}|${dist.name}`;
        districtData[key] = {
          province: entry.province,
          price: dist.price,
          mom: dist.mom,
          url: dist.url,
        };
        districtCount += 1;
      }
    } catch (error) {
      errors.push({ scope: "city", province: entry.province, city: entry.city, url: entry.url, error: error.message });
    }
  });

  console.log(`Gotohui parsed ${Object.keys(cityDetails).length} city details, ${districtCount} district rows, ${Object.keys(trends).length} city 12m trend series`);
  return { cityDetails, districtData, trends, errors, districtLinks };
}

function parseFangCityCodes(html) {
  const codes = new Map();
  const re = /href="\/fangjia\/([^/"]+)\/"[^>]*>([^<]+)<\/a>/g;
  let match;
  while ((match = re.exec(html))) {
    const city = cleanHtml(match[2]);
    if (city && !codes.has(city)) codes.set(city, match[1]);
  }
  return codes;
}

const { parseFangDistrictRows, validCityPage, cityPageQuote, newOnlyPage, reviewCities } = require("./lib/fang");
const { mappedDistrictKeys, districtKey } = require("../src/detail_boundaries");

async function fetchFangDistrictData(cityRows) {
  const fangData = {}, newOnly = {}, cityReferences = {};
  const cityDistrictCounts = {};
  const errors = [];
  let cityCodes;
  try {
    const cityListHtml = await fetchText(FANG_CITY_LIST_URL, {
      encoding: "gb18030",
      userAgent: MOBILE_USER_AGENT,
    });
    cityCodes = parseFangCityCodes(cityListHtml);
  } catch (error) {
    errors.push({ source: "fang-city-list", url: FANG_CITY_LIST_URL, error: error.message });
    if (error.blocked || paused.has("m.fang.com")) return { data: fangData, cityDistrictCounts, errors, cityCodeCount: 0 };
    cityCodes = new Map();
  }

  const { BUILTIN_CITY_CODES } = require("./lib/cities");
  // Prefer previously confirmed identifiers. The city title is checked even
  // when the live directory returns a valid-looking but misdirected link.
  for (const [name, code] of BUILTIN_CITY_CODES) cityCodes.set(name, code);
  const allowed = mappedDistrictKeys();
  await mapPool(cityRows, FANG_PAGE_CONCURRENCY, async row => {
    const code = cityCodes.get(row.city);
    if (!code || !/^[a-z0-9]{2,20}$/.test(code)) {
      cityDistrictCounts[row.city] = 0;
      return;
    }
    if (paused.has("m.fang.com")) return;
    const url = `https://m.fang.com/fangjia/${code}/`;
    try {
      const html = await fetchText(url, { userAgent: MOBILE_USER_AGENT, retries: 2 });
      if (!validCityPage(html, row.city)) {
        cityDistrictCounts[row.city] = 0;
        return;
      }
      const comparison = cityPageQuote(html, row.city, code, new Date().toISOString());
      const key = normalizeProvince(row.province) + "|" + normalizeCity(row.city);
      if (comparison && require("./lib/price-view").validCityReference(key, comparison)) cityReferences[key] = comparison;
      const districts = parseFangDistrictRows(html, code).filter(d => allowed.has(districtKey(row.city, d.name)));
      cityDistrictCounts[row.city] = districts.length;
      for (const district of districts) {
        fangData[`${row.city}|${district.name}`] = {
          province: row.province,
          price: district.price,
          mom: district.mom,
          url,
        };
      }
    } catch (error) {
      errors.push({ city: row.city, url, error: error.message });
    }
  });

  for (const [city, province] of Object.entries(reviewCities)) {
    const code = cityCodes.get(city);
    if (!code || !/^[a-z0-9]{2,20}$/.test(code) || paused.has("m.fang.com")) continue;
    try {
      const html = await fetchText(`https://m.fang.com/fangjia/${code}/`, { jitterMs: 700, retries: 1 });
      const detail = newOnlyPage(html, city, code, new Date().toISOString());
      if (detail) newOnly[province + "|" + city] = detail;
    } catch (error) {
      errors.push({ city, error: error.message });
    }
  }
  return { data: fangData, newOnly, cityReferences, cityDistrictCounts, errors, cityCodeCount: cityCodes.size };
}

function median(values) {
  const filtered = values.filter(value => value >= 0.55 && value <= 1.85);
  if (!filtered.length) return null;
  const sorted = [...filtered].sort((a, b) => a - b);
  const trim = sorted.length >= 12 ? Math.floor(sorted.length * 0.1) : 0;
  const sample = trim ? sorted.slice(trim, sorted.length - trim) : sorted;
  if (!sample.length) return null;
  return sample[Math.floor(sample.length / 2)];
}

function fuseCityData(crepriceRows, gotohuiCityDetails, fetchedAt, prevData = {}) {
  const gotohuiByNorm = new Map();
  for (const item of Object.values(gotohuiCityDetails)) {
    const key = `${normalizeProvince(item.province)}|${normalizeCity(item.city)}`;
    if (!gotohuiByNorm.has(key)) gotohuiByNorm.set(key, item);
  }

  const mergedRows = [];
  const seenNormKeys = new Set();

  // 1. Primary Creprice cities enriched with Gotohui metrics
  for (const row of crepriceRows) {
    const normKey = `${normalizeProvince(row.province)}|${normalizeCity(row.city)}`;
    seenNormKeys.add(normKey);
    const gh = gotohuiByNorm.get(normKey);
    mergedRows.push({
      ...row,
      source: "禧泰数据/中国房价行情",
      quality: "城市住宅挂牌均价",
      gh,
    });
  }

  // 2. Cities/prefectures/provincial-counties in Gotohui missing from Creprice
  for (const [normKey, gh] of gotohuiByNorm.entries()) {
    if (seenNormKeys.has(normKey) || !gh.resalePrice) continue;
    seenNormKeys.add(normKey);
    mergedRows.push({
      slug: "",
      city: gh.city,
      provinceSlug: "",
      province: gh.province,
      price: gh.resalePrice,
      mom: gh.mom || "--%",
      yoy: gh.yoy || "",
      source: "聚汇数据",
      quality: `城市二手房均价（${gh.resalePeriod || "公开最新"}）`,
      supplemental: false,
      gh,
    });
  }

  // Compute province & national new-to-resale ratios from real paired samples
  const ratiosByProvince = new Map();
  const nationalRatios = [];
  for (const item of mergedRows) {
    const gh = item.gh;
    const baseResale = gh?.paired?.[1];
    const realNew = gh?.paired?.[2];
    if (realNew && baseResale) {
      const r = clampEstimateRatio(realNew / baseResale);
      nationalRatios.push(r);
      const pKey = normalizeProvince(item.province);
      if (!ratiosByProvince.has(pKey)) ratiosByProvince.set(pKey, []);
      ratiosByProvince.get(pKey).push(r);
    }
  }

  const provinceRatios = new Map([...ratiosByProvince]
    .map(([prov, vals]) => [prov, { ratio: median(vals), count: vals.filter(v => v >= 0.55 && v <= 1.85).length }])
    .filter(([, s]) => s.ratio && s.count >= 2));
  const nationalCount = nationalRatios.filter(v => v >= 0.55 && v <= 1.85).length;
  const nationalMedian = nationalCount >= 10 ? median(nationalRatios) : 1.08;

  const cityRecords = {};
  const cityMetaByNorm = new Map();
  let realNewCount = 0;

  for (const item of mergedRows) {
    const gh = item.gh;
    const prev = prevData?.cityRecords?.[item.province + "|" + item.city];
    const realNew = gh?.newPrice || (!prev?.newPriceEstimated && prev?.newPrice) || null;
    if (realNew) realNewCount += 1;
    const pKey = normalizeProvince(item.province);
    const cKey = normalizeCity(item.city);
    const provSummary = provinceRatios.get(pKey);

    let ratioInfo;
    if (gh?.paired) {
      ratioInfo = { ratio: clampEstimateRatio(gh.paired[2] / gh.paired[1]), basis: "按同城同月新房与二手均价配对估算", hasEvidence: true, count: 1 };
    } else if (provSummary?.ratio) {
      ratioInfo = { ratio: provSummary.ratio, basis: `按同省 ${provSummary.count} 个新房/二手配对样本中位数估算`, hasEvidence: true, count: provSummary.count };
    } else {
      ratioInfo = { ratio: nationalMedian, basis: `按全国 ${nationalCount} 个新房/二手配对样本中位数估算`, hasEvidence: nationalCount >= 10, count: nationalCount };
    }

    const sameSource = item.source === "聚汇数据";
    const peakPrice = sameSource ? gh?.peakPrice : undefined;
    const troughPrice = sameSource ? gh?.troughPrice : undefined;
    const record = comparableRecord({
      price: item.price,
      mom: item.mom,
      yoy: item.yoy || "",
      source: item.source,
      quality: item.quality,
      dataLevel: "city",
      province: item.province,
      supplemental: Boolean(item.supplemental),
      resalePrice: item.price,
      resaleMom: item.mom,
      resaleYoy: item.yoy || "",
      resaleSource: item.source,
      resaleQuality: item.quality,
      newPrice: realNew,
      newMom: gh?.newMom || "",
      newYoy: gh?.newYoy || "",
      newSource: gh?.newPrice ? "聚汇数据" : "",
      newQuality: gh?.newPrice ? `城市新房均价（${gh.newPeriod}）` : "",
      newPeriod: gh?.newPeriod, newAt: gh?.newAt,
      rentYield: gh?.rentYield || null,
      priceToIncome: gh?.priceToIncome || null,
      priceToWage: gh?.priceToWage || null,
      peakPrice,
      peakDate: peakPrice && gh.peakDate,
      troughPrice,
      troughDate: troughPrice && gh.troughDate,
      trendKey: gh?.trendKey || "",
      hasEstimateRatio: ratioInfo.hasEvidence,
      estimateSampleCount: ratioInfo.count,
      url: gh?.url || "",
      fetchedAt,
    }, ratioInfo.ratio, ratioInfo.basis);

    if (prev) {
      // A missing secondary source must not replace observed metrics with estimated ones.
      if (!gh?.newPrice && !prev.newPriceEstimated && prev.newPrice) {
        for (const field of ["newSource", "newQuality", "newMom", "newYoy", "newPeriod", "newAt"]) {
          if (prev[field] != null) record[field] = prev[field];
        }
      }
      for (const field of ["rentYield", "priceToIncome", "priceToWage", "peakPrice", "peakDate", "troughPrice", "troughDate", "drawdownPct", "trendKey", "yoy", "resaleYoy", "url"]) {
        if ((record[field] == null || record[field] === "" || record[field] === "--%") && prev[field] != null) record[field] = prev[field];
      }
      if (!gh?.resalePrice) record.fundamentalsAt = prev.fundamentalsAt || prev.fetchedAt;
      if (item.cached) record.fetchedAt = prev.fetchedAt;
    }
    item.newPrice = record.newPrice;
    const storeKey = cityRecords[item.city] ? `${item.province}|${item.city}` : item.city;
    cityRecords[storeKey] = record;
    cityRecords[`${item.province}|${item.city}`] = record;
    cityMetaByNorm.set(`${pKey}|${cKey}`, { record, ratioInfo });
    if (!cityMetaByNorm.has(cKey)) cityMetaByNorm.set(cKey, { record, ratioInfo });
  }

  const metaForCity = (city, province = "") => {
    const pKey = normalizeProvince(province);
    const cKey = normalizeCity(city);
    if (pKey && cityMetaByNorm.has(`${pKey}|${cKey}`)) return cityMetaByNorm.get(`${pKey}|${cKey}`);
    if (cityMetaByNorm.has(cKey)) return cityMetaByNorm.get(cKey);
    const provSummary = pKey ? provinceRatios.get(pKey) : null;
    if (provSummary?.ratio) {
      return { record: null, ratioInfo: { ratio: provSummary.ratio, basis: `按同省 ${provSummary.count} 个样本估算`, hasEvidence: true, count: provSummary.count } };
    }
    return { record: null, ratioInfo: { ratio: nationalMedian, basis: `按全国 ${nationalCount} 个样本估算`, hasEvidence: nationalCount >= 10, count: nationalCount } };
  };

  mergedRows.sort((a, b) => b.price - a.price);
  const cleanCityData = mergedRows.map(({ gh, cached, ...rest }) => rest);

  return {
    cityData: cleanCityData,
    cityRecords,
    metaForCity,
    realNewCount,
    nationalRatio: Number(nationalMedian.toFixed(3)),
    nationalRatioSampleCount: nationalCount,
  };
}

function mergeAllDistrictRecords(crepriceDist, gotohuiDist, fangDist, fetchedAt, metaForCity, prevDistrictRecords = {}, allowed = mappedDistrictKeys()) {
  const districtData = {};
  const districtRecords = {};
  const seenNormalized = new Set();
  const sourceCounts = { creprice: 0, gotohui: 0, fang: 0, supplemental: 0, cachedFallback: 0 };

  const previous = new Map();
  for (const [key, rec] of Object.entries(prevDistrictRecords || {})) {
    const [city, area] = key.split("|");
    const norm = normalizeCity(city) + "|" + normalizeArea(area);
    if (!previous.has(norm) || rec.realDistrictFundamentals) previous.set(norm, rec);
  }
  const addDistrict = (key, raw, bucket) => {
    const [city, area] = key.split("|");
    if (!city || !area || !raw.price || raw.price < 600 || raw.price > 450000) return;
    const normKey = `${normalizeCity(city)}|${normalizeArea(area)}`;
    if (!allowed.has(normKey) || ["香港", "澳门", "台湾"].includes(city)) return;
    if (districtRecords[key] || (bucket !== "creprice" && seenNormalized.has(normKey))) return;
    seenNormalized.add(normKey);

    if (bucket === "cachedFallback") {
      districtRecords[key] = raw;
      districtData[key] = [raw.price, raw.mom || "--%"];
      sourceCounts.cachedFallback++;
      return;
    }
    const cityMeta = metaForCity(city, raw.province || "");
    const parent = cityMeta.record;
    const ratio = cityMeta.ratioInfo;

    const record = comparableRecord({
      price: raw.price,
      mom: raw.mom || "--%",
      yoy: raw.yoy || "",
      province: raw.province || parent?.province || "",
      source: raw.source,
      quality: raw.quality,
      dataLevel: raw.dataLevel,
      supplemental: Boolean(raw.supplemental),
      url: raw.url || "",
      fetchedAt: raw.fetchedAt || fetchedAt,
      resalePrice: raw.price,
      resaleMom: raw.mom || "--%",
      resaleYoy: raw.yoy || "",
      resaleSource: raw.source,
      resaleQuality: raw.quality,
      newPrice: raw.newPrice || null,
      newSource: raw.newPrice ? raw.source : "",
      newQuality: raw.newPrice ? raw.quality : "",
      rentYield: raw.rentYield,
      priceToIncome: raw.priceToIncome,
      trendKey: parent?.trendKey || "",
      hasEstimateRatio: ratio.hasEvidence,
      estimateSampleCount: ratio.count,
    }, ratio.ratio, ratio.basis);

    const prev = prevDistrictRecords[key] || previous.get(normKey);
    if (prev?.realDistrictFundamentals) {
      // Retain the complete district enrichment until its own page has succeeded.
      for (const field of ["realDistrictFundamentals", "newPrice", "newPriceEstimated",
        "newSource", "newQuality", "newYoy", "newMom", "rentYield", "priceToIncome", "peakPrice", "peakDate",
        "troughPrice", "troughDate", "drawdownPct", "trendKey", "yoy", "resaleYoy"]) {
        if (prev[field] != null) record[field] = prev[field];
      }
      record.fundamentalsAt = prev.fundamentalsAt || prev.fetchedAt;
    }
    districtData[key] = [record.price, record.mom];
    districtRecords[key] = record;
    sourceCounts[bucket] = (sourceCounts[bucket] || 0) + 1;
  };

  for (const [key, value] of Object.entries(crepriceDist || {})) {
    addDistrict(key, {
      price: value[0],
      mom: value[1],
      source: "禧泰数据/中国房价行情",
      quality: "区县住宅挂牌均价",
      dataLevel: "district",
      supplemental: false,
    }, "creprice");
  }

  // Never replace missing primary observations with a change of price basis.
  for (const [key, old] of Object.entries(prevDistrictRecords)) {
    if (old?.source?.includes("禧泰")) addDistrict(key, old, "cachedFallback");
  }

  for (const [key, value] of Object.entries(gotohuiDist || {})) {
    addDistrict(key, {
      province: value.province,
      price: value.price,
      mom: value.mom,
      url: value.url,
      source: "聚汇数据",
      quality: "区县二手房均价",
      dataLevel: "district",
      supplemental: false,
    }, "gotohui");
  }

  for (const [key, old] of Object.entries(prevDistrictRecords)) {
    if (old?.source?.includes("聚汇")) addDistrict(key, old, "cachedFallback");
  }
  for (const [key, value] of Object.entries(fangDist || {})) {
    addDistrict(key, {
      province: value.province,
      price: value.price,
      mom: value.mom,
      url: value.url,
      source: "房天下查房价",
      quality: "区县二手房参考均价（补充口径）",
      dataLevel: "district-supplement",
      supplemental: true,
    }, "fang");
  }

  // Last-Known-Good Snapshot Fallback: preserve any district from previous snapshot if upstream source temporarily failed
  for (const [key, prevRec] of Object.entries(prevDistrictRecords || {})) {
    if (prevRec?.price) {
      addDistrict(key, prevRec, "cachedFallback");
    }
  }

  return { districtData, districtRecords, sourceCounts };
}

function loadExistingSnapshot() {
  const read = file => fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
  return { prevData: read(DATA_FILE), prevTrends: read(TRENDS_FILE) };
}

async function main() {
  const { prevData, prevTrends } = loadExistingSnapshot();

  console.log("1/4 Fetching Creprice national city ranking & districts (with Last-Known-Good fallback)...");
  let crepriceRows;
  let hasFreshRanking = false;
  let crepricePeriod = "";
  let crepriceDistricts = { districtData: {}, cityDistrictCounts: {}, errors: [] };
  try {
    const homeHtml = await fetchText(SOURCE_URL, { jitterMs: 80 });
    const parsed = parseRanking(homeHtml);
    if (parsed.rows.length < 180) throw new Error(`Only parsed ${parsed.rows.length} city rows from ${SOURCE_URL}`);
    hasFreshRanking = true;
    crepriceRows = parsed.rows;
    crepricePeriod = parsed.period;
    crepriceDistricts = await fetchCrepriceDistrictData(crepriceRows);
  } catch (error) {
    console.warn(`Creprice primary fetch degraded (${error.message}); falling back to cached city baseline.`);
    crepriceRows = (prevData?.cityData || []).filter(r => String(r.source || "").includes("禧泰"))
      .map(r => ({ ...r, cached: true }));
  }

  console.log("2/4 Fetching Gotohui 31 provinces, 350+ cities, new-house prices, yields, affordability & 2500+ counties...");
  let gotohui = { cityDetails: {}, districtData: {}, trends: {}, errors: [] };
  try {
    gotohui = await fetchGotohuiAll(prevTrends?.trends);
  } catch (error) {
    console.warn(`Gotohui fetch degraded (${error.message}); preserving cached trends & metrics.`);
  }

  console.log("3/4 Fetching Fang.com supplemental district prices...");
  let fangDistricts = { data: {}, cityDistrictCounts: {}, errors: [], cityCodeCount: 0 };
  try {
    const rows = new Map();
    for (const row of [...crepriceRows, ...Object.values(gotohui.cityDetails)]) {
      const city = normalizeCity(row.city);
      const id = normalizeProvince(row.province) + "|" + city;
      if (!rows.has(id)) rows.set(id, { city, province: normalizeProvince(row.province) });
    }
    fangDistricts = await fetchFangDistrictData([...rows.values()]);
  } catch (error) {
    console.warn(`Fang fetch degraded (${error.message}); preserving cached fallback districts.`);
  }

  console.log("4/4 Merging independent price observations...");
  const fetchedAt = new Date().toISOString();
  const validSecondary = Object.values(gotohui.cityDetails).filter(d => d.resalePrice).length;
  if (!hasFreshRanking && validSecondary < 180) {
    if (!prevData?.cityData?.length || !prevTrends?.trends) throw new Error("无有效全国快照");
    console.warn("::warning::本轮未获足够城市样本，全国价格和趋势保留原快照 " + prevData.fetchedAt);
    return;
  }
  if (validSecondary < 180) {
    console.warn("::warning::城市补充指标缺失较多，已沿用此前未刷新的指标");
  }
  const fusedCities = fuseCityData(crepriceRows, gotohui.cityDetails, fetchedAt, prevData);

  // Merge any cached cities from previous snapshot if all live sources missed them
  if (prevData?.cityData?.length) {
    const currentCityKeys = new Set(fusedCities.cityData.map(r => `${normalizeProvince(r.province)}|${normalizeCity(r.city)}`));
    for (const oldRow of prevData.cityData) {
      const k = `${normalizeProvince(oldRow.province)}|${normalizeCity(oldRow.city)}`;
      if (!currentCityKeys.has(k) && oldRow.price) {
        fusedCities.cityData.push(oldRow);
        const oldRec = prevData.cityRecords?.[`${oldRow.province}|${oldRow.city}`] || prevData.cityRecords?.[oldRow.city];
        if (oldRec) {
          fusedCities.cityRecords[`${oldRow.province}|${oldRow.city}`] = oldRec;
          if (!fusedCities.cityRecords[oldRow.city]) fusedCities.cityRecords[oldRow.city] = oldRec;
        }
      }
    }
  }

  const mergedDistricts = mergeAllDistrictRecords(
    crepriceDistricts.districtData,
    gotohui.districtData,
    fangDistricts.data,
    fetchedAt,
    fusedCities.metaForCity,
    prevData?.districtRecords,
  );

  // Retain the curated regional series as supplied. Never overwrite a newer series with fixed dates.
  const trendsPayload = {
    updatedAt: Object.keys(gotohui.trends).length ? fetchedAt : prevTrends?.updatedAt,
    trends: { ...(prevTrends?.trends || {}), ...gotohui.trends },
  };

  const payload = {
    schemaVersion: 2,
    fetchedAt,
    updatedAt: fetchedAt,
    metadata: {
      source: "禧泰数据/中国房价行情 + 聚汇数据 + 房天下 + 港澳台公开统计与样本换算",
      sourceUrl: SOURCE_URL,
      mainlandPeriod: crepricePeriod || prevData?.metadata?.mainlandPeriod || "",
      rankingAt: hasFreshRanking ? fetchedAt : (prevData?.metadata?.rankingAt || prevData?.fetchedAt),
      pausedSources: [...paused],
      updateCadence: "weekly",
      coverage: `${fusedCities.cityData.length}个城市/州盟`,
      districtCoverage: `${Object.keys(mergedDistricts.districtRecords).length}条区域价格记录`,
      districtSources: {
        creprice: mergedDistricts.sourceCounts.creprice,
        gotohui: mergedDistricts.sourceCounts.gotohui,
        fang: mergedDistricts.sourceCounts.fang,
        supplemental: mergedDistricts.sourceCounts.supplemental,
        cachedFallback: mergedDistricts.sourceCounts.cachedFallback,
        nonEstimatedNewHouseCities: fusedCities.cityData.filter(row => {
          const rec = fusedCities.cityRecords[row.province + "|" + row.city];
          return rec?.newPrice && !rec.newPriceEstimated;
        }).length,
        cityTrendSeries: Object.keys(trendsPayload.trends).length,
      },
      defaultPriceType: "resale",
      estimateRule: "近期月度参考价优先，挂牌快照及人工补充作为回退。新房缺值按地区配对样本估算。",
      newToResaleRatio: fusedCities.nationalRatio,
      newToResaleRatioSampleCount: fusedCities.nationalRatioSampleCount,
    },
    cityStats: fusedCities.cityData.map(row => [
      row.city,
      row.price,
      row.mom,
      row.province,
    ]),
    cityData: fusedCities.cityData,
    cityRecords: fusedCities.cityRecords,
    districtData: mergedDistricts.districtData,
    districtRecords: mergedDistricts.districtRecords,
    cityDistrictCounts: { ...prevData?.cityDistrictCounts, ...crepriceDistricts.cityDistrictCounts },
    cityReferences: require("./lib/price-view").mergeCityReferences(prevData?.cityReferences, fangDistricts.cityReferences),
    newOnly: { ...prevData?.newOnly, ...fangDistricts.newOnly },
    fangCityCodeCount: fangDistricts.cityCodeCount || prevData?.fangCityCodeCount || 0,
    districtFetchErrors: crepriceDistricts.errors,
    gotohuiFetchErrors: gotohui.errors,
    fangDistrictFetchErrors: fangDistricts.errors,
  };

  synchronizeMarkets(payload);
  payload.metadata.coverage = payload.cityData.length + "个有二手或住宅参考值的城市级单元";
  for (const row of payload.cityData) delete payload.newOnly[normalizeProvince(row.province) + "|" + normalizeCity(row.city)];
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  if (prevData && (payload.cityData.length < prevData.cityData.length * 0.97 ||
      Object.keys(payload.districtRecords).length < Object.keys(prevData.districtRecords).length * 0.95)) {
    throw new Error("更新后的样本数明显减少，拒绝覆盖全国快照");
  }
  const flagged = require("./lib/snapshot").checkChanges(payload, prevData);
  if (flagged.length) console.warn("::warning::保留价格变化与环比不符的旧值 " + flagged.map(f => f.key).join("、"));
  for (const key of ["districtRecords", "districtData", "cityDistrictCounts"]) {
    const keys = new Set([...Object.keys(prevData?.[key] || {}), ...Object.keys(payload[key]).sort()]);
    payload[key] = Object.fromEntries([...keys].filter(k => Object.hasOwn(payload[key], k)).map(k => [k, payload[key][k]]));
  }
  writeJson(DATA_FILE, payload, 2);
  writeJson(TRENDS_FILE, trendsPayload);
  console.log(`Done! Cities: ${fusedCities.cityData.length} (real new-house: ${fusedCities.realNewCount}), Districts: ${Object.keys(mergedDistricts.districtRecords).length}, Trends: ${Object.keys(trendsPayload.trends).length}`);

  await require("./update-district-fundamentals").main(gotohui.districtLinks);

}

if (require.main === module) runCli(main);
module.exports = { main, parseRanking, parseDistrictRows, mergeAllDistrictRecords, fuseCityData };
