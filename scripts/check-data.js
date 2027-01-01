#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { ROOT, siteFiles, redirects } = require("./lib/site-files");
const { PROVINCES } = require("../src/china_map_shared");
const { validPoint } = require("../src/micro_geo");

const read = rel => fs.readFileSync(path.join(ROOT, rel), "utf8");
const json = rel => JSON.parse(read(rel));
const price = p => Number.isFinite(p) && p > 0 && p <= 1e6;
const html = read("index.html");
assert.equal(html === read("china.html"), true, "两个入口应同步生成");
for (const [, js] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new vm.Script(js);
const ids = [...html.split("<script>").shift().matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
assert.equal(ids.length, new Set(ids).size, "页面含重复元素 ID");
const files = siteFiles();
const estateStats = require("./lib/verify-estates").verifyEstates(ROOT, json);
const { rentReportFor, validLocalReports, localReportArea, validShenzhenRents } = require("../src/municipal_math");
const szRents = json("data/shenzhen_rents_2022.json");
assert.ok(validShenzhenRents(szRents), "深圳 2022 年租金表的区域、街道或价格不符");
const localReports = json("data/china_local_reports.json");
assert.ok(validLocalReports(localReports), "地方网签与住宅租金表核验失败");
const mappedDg = new Set(json("data/layers/province-440000.json").regions.filter(r => r.city === "东莞市")
  .map(r => localReportArea(r.name)).filter(Boolean));
assert.equal(mappedDg.size, 33, "东莞镇街与网签统计范围有变化，请检查园区归属");
const officialPeriod = require("./lib/nbs").verifySeries(json("data/china_nbs.json"));
const osm = require("./lib/check-osm").checkOsm(path.join(ROOT, "data/osm"));
require("./lib/verify-home-history").verifyHomeHistory(json);
const homeMarkets = require("./lib/verify-home-markets").verifyHomeMarkets(ROOT, json, osm);
assert.ok(osm.compounds > 0 && osm.tiles > 0 && osm.amenities > 0 && osm.placeNames > 0, "地块或地点缺失");
for (const rel of files) assert.ok(fs.statSync(path.join(ROOT, rel)).size > 0, rel);
for (const view of redirects.keys()) {
  assert.ok(read(view + ".html").includes("index.html?view=" + view), view);
  assert.ok(html.includes('"id":"' + view + '"'), "预设缺失 " + view);
}

const data = json("data/china_house_prices.json");
const { mappedDistrictKeys, districtKey } = require("../src/detail_boundaries");
const areas = mappedDistrictKeys();
for (const [key, record] of Object.entries(data.districtRecords)) {
  assert.ok(areas.has(districtKey(...key.split("|"))), key + " 缺少同城行政区边界");
  assert.equal(data.districtData[key]?.[0], record.price, key + " 价格索引未同步");
}
const trends = json("data/china_city_trends.json").trends;
const plates = json("data/china_street_plates.json");
const { checkMetro } = require("./lib/geodata");
const metro = json("data/china_metro.json");
checkMetro(metro.cities);
assert.equal(metro.version, 2);
const metroGraph = require("../src/metro_math").build(metro.cities);
assert.ok(metroGraph.nodes.every(n => n.routes.length), "站序缺失");
const cities = JSON.parse(html.match(/const regions = (.+);[\r\n]/)[1]);
const { validateQuote, pairedPrices } = require("./lib/monthly");
const { monthlyFloor, validCityReference } = require("./lib/price-view");
const { publicRecord } = require("./lib/public-markets");
const cityPrices = cities.filter(r => price(r.price)).length;
assert.ok(cities.length >= 370 && cityPrices >= 350, "城市均价覆盖明显减少");
assert.ok(Number.isFinite(Date.parse(data.fetchedAt)), "全国快照日期无效");
for (const r of data.cityData) {
  assert.equal(data.cityRecords[r.province + "|" + r.city]?.price, r.price, r.city);
}
for (const [key, t] of Object.entries(trends)) {
  if (t.quote) {
    validateQuote(t, key);
    if (t.district) assert.ok(areas.has(districtKey(t.city, t.district)), key + " 月度行情缺少同城边界");
  }
  assert.ok(t.series?.length >= 2 && t.series.length <= 12, key);
  let last = "";
  for (const [m, resale, fresh] of t.series) {
    assert.ok(/^\d{4}-(0[1-9]|1[0-2])$/.test(m) && m > last, key + " " + m);
    assert.ok(price(resale) || price(fresh), key + " 走势缺少有效数值");
    last = m;
  }
}

let checkedRings = 0;
function checkBoundary(d, id) {
  assert.ok(d?.startsWith("M") && d.endsWith("Z") && !/[^MLZ\d. -]/.test(d), id + " 边界无效");
  for (const polygon of d.slice(0, -1).split("Z")) {
    const a = polygon.match(/-?[\d.]+/g)?.map(n => Math.round(Number(n) * 1000));
    assert.ok(a && a.length >= 6 && a.length % 2 === 0, id + " 边界点不足");
    let area = 0;
    for (let i = 0; i < a.length; i += 2) {
      const j = (i + 2) % a.length;
      area += a[i] * a[j + 1] - a[j] * a[i + 1];
    }
    assert.ok(Number.isSafeInteger(area) && area !== 0, id + " 边界退化");
    checkedRings++;
  }
}
const macroPaths = [...html.matchAll(/<path id="([rc]\d+)"[^>]*? d="([^"]+)"/g)];
assert.equal(macroPaths.filter(m => m[1][0] === "r").length, cities.length, "全国城市边界缺失");
for (const [, id, d] of macroPaths) checkBoundary(d, id);

const regions = [];
const regionKeys = new Set();
const seen = new Set();
for (const [, code] of PROVINCES) {
  const id = "province-" + code;
  const payload = json("data/layers/" + id + ".json");
  assert.equal(payload.id, id);
  assert.ok(payload.regions.length && Object.values(payload.bounds).every(Number.isFinite), id);
  for (const r of payload.outlines) checkBoundary(r.d, id + " 轮廓");
  for (const r of payload.regions) {
    assert.ok(!seen.has(r.id) && r.id.startsWith(id + "-"), r.id);
    seen.add(r.id);
    checkBoundary(r.d, r.id);
    if (r.underlaySeal) continue;
    assert.ok(r.sk && !regionKeys.has(r.sk), r.id + " 区县索引重复 " + r.sk);
    regionKeys.add(r.sk);
    regions.push(r);
    assert.ok([r.cx, r.cy].every(Number.isFinite), r.id);
  }
}
const rentReports = json("data/area_rents.json");
assert.deepEqual(JSON.parse(html.match(/const monthlyRentReports = (.+);[\r\n]/)[1]), rentReports, "住宅租金月报未更新");
assert.equal(rentReports.source, "中国房价行情");
assert.match(rentReports.checked, /^\d{4}-\d{2}-\d{2}$/);
assert.equal(new Date(rentReports.checked).toISOString().slice(0, 10), rentReports.checked);
let monthlyRentAreas = 0;
const rentSlugs = new Set();
for (const [city, report] of Object.entries(rentReports.cities)) {
  assert.match(report.slug, /^[a-z]{2,16}$/);
  assert.ok(!rentSlugs.has(report.slug));
  rentSlugs.add(report.slug);
  assert.match(report.period, /^20\d\d-(0[1-9]|1[0-2])$/);
  assert.match(report.checked, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(new Date(report.checked).toISOString().slice(0, 10), report.checked);
  assert.ok(report.checked <= rentReports.checked && report.period < report.checked.slice(0, 7),
    "租金报告必须为核对日前已结束的月份");
  assert.ok([report.unit, ...Object.values(report.areas)].every(n => price(n) && n <= 600));
  const locals = regions.filter(r => r.sk.startsWith(city + "|"))
    .map(r => rentReportFor(rentReports, r)?.key).filter(Boolean);
  assert.deepEqual(locals.sort(), Object.keys(report.areas).sort(), city + " 月报与地图区域不匹配");
  assert.ok(locals.length > 0);
  monthlyRentAreas += locals.length;
}
assert.ok(monthlyRentAreas >= 100 && rentSlugs.size >= 13, "租金月报覆盖异常");
const periodFloor = monthlyFloor(data, trends);
const visibleQuotes = new Set();
const { formatBeijingTime } = require("../src/simple_map_core");
const sourceDate = at => formatBeijingTime(at).slice(0, 10);
const observedDistricts = new Set(), observedCities = new Set();
for (const [key, q] of Object.entries(data.cityReferences || {})) {
  assert.ok(validCityReference(key, q), key);
}
for (const [sk, d] of Object.entries(plates.platesByDistrict)) {
  assert.equal(sk, districtKey(d.city, d.district), "区县编号不符 " + sk);
  if (d.ranking || d.reference) assert.ok(areas.has(sk) && !d.cityScope && d.ranking, "非本区县报价 " + sk);
}
function verifyDistrictPrice(r, p, url, period, date) {
  const d = plates.platesByDistrict[r.sk];
  assert.ok(d?.ranking && d.reference && !r.inherited && !d.cityScope, "区县原页未核实 " + r.sk);
  assert.equal(url, "https://m.fang.com/fangjia/" + d.du + "/", r.sk);
  assert.equal(p, d.reference.p, r.sk);
  assert.equal(period, d.reference.period, r.sk);
  assert.equal(date, sourceDate(d.reference.at), r.sk);
  observedDistricts.add(r.sk);
}
for (const r of [...regions, ...cities]) {
  assert.ok(price(r.price) || (!r.price && !r.resalePrice && !r.rentYield && !r.paired), r.id + " 缺价行含无依据指标");
  if (r.stat) {
    const expected = publicRecord(r.province, r.sk ? r.city : r.name, r.sk ? r.name : "");
    assert.deepEqual(r.stat, expected.stat, r.id);
    assert.equal(r.price, expected.price, r.id);
    assert.ok(!r.newPrice && !r.newPriceEstimated && !r.paired, r.id);
    assert.equal(Boolean(r.inherited), Boolean(expected.inheritedCityAverage), r.id);
  }
  if (r.priceType === "new-only") {
    assert.ok(!r.price && price(r.newPrice) && r.newDate && r.newPeriod <= r.newDate.slice(0, 7) &&
      /^https:\/\/m\.fang\.com\/fangjia\/[a-z0-9]+\/$/.test(r.newUrl), r.id);
  }
  if (r.alternate) {
    const alt = r.alternate;
    if (alt.source === "房天下查房价") {
      if (alt.city) {
        const q = data.cityReferences[r.trendKey];
        assert.ok(!r.inherited && r.dataLevel === "city" && q, r.id + " 混用城市价");
        assert.deepEqual([alt.p, alt.url, alt.period, alt.date], [q.p, q.url, q.period, sourceDate(q.at)], r.id);
        observedCities.add(r.trendKey);
      } else {
        verifyDistrictPrice(r, alt.p, alt.url, alt.period, alt.date);
        assert.equal(alt.singleMatch, plates.platesByDistrict[r.sk].reference.singleMatch);
      }
      if (alt.matched) {
        assert.equal(r.source, "聚汇数据");
        const expected = r.period === alt.period ? r.price : trends[r.trendKey].series.find(([m]) => m === alt.period)?.[1];
        assert.equal(alt.matched, expected, r.id + " 跨月对照");
      }
    } else {
      assert.equal(alt.source, "聚汇数据", r.id);
      const q = validateQuote(trends[r.trendKey], r.trendKey);
      assert.deepEqual([alt.p, alt.url, alt.period, alt.date], [q.price, q.url, q.period, sourceDate(q.at)], r.id);
      assert.ok(q.period < r.period && r.source === "房天下查房价", r.id);
    }
  }
  if (r.period && r.source === "房天下查房价") {
    verifyDistrictPrice(r, r.price, r.marketUrl, r.period, r.priceDate);
    assert.ok(!plates.platesByDistrict[r.sk].reference.singleMatch, r.sk + " 唯一同价样本只能对照");
    assert.equal(!!r.oldPeriod, r.period < periodFloor, r.id);
    assert.ok(!r.paired && !r.yoy && !r.rentYield && !r.peakPrice && !r.newPriceEstimated, r.id);
    if (r.newPrice) {
      const q = validateQuote(trends[r.trendKey], r.trendKey);
      assert.deepEqual([r.newPrice, r.newPeriod, r.newUrl], [q.newPrice, q.newPeriod, q.url], r.id);
    }
  } else if (r.period) {
    const t = trends[r.trendKey];
    const q = validateQuote(t, r.trendKey);
    assert.equal(!!r.oldPeriod, q.period < periodFloor, r.id + " 较早月份未标记");
    assert.equal(r.marketUrl, q.url, r.id);
    assert.equal(r.price, q.price, r.id);
    assert.equal(r.period, q.period, r.id);
    assert.deepEqual(r.paired, pairedPrices(t), r.id);
    assert.deepEqual(r.review, q.review, r.id);
    assert.deepEqual(r.newReview, q.newReview, r.id);
    if (q.newPrice) {
      assert.equal(r.newPrice, q.newPrice, r.id + " 新房价与原值不同");
      assert.equal(r.newPeriod, q.newPeriod, r.id);
      assert.ok(!r.newPriceEstimated && r.newDate, r.id);
    }
    assert.equal(!!t.district, r.dataLevel === "district", r.id + " 月度行情层级不符");
    visibleQuotes.add(r.trendKey);
  }
  if (r.trendKey) assert.ok(trends[r.trendKey], r.id + " 缺少走势 " + r.trendKey);
  if (r.newPriceEstimated) assert.ok(price(r.newPrice), r.id + " 无有效新房估算");
}
assert.ok(regions.length >= 3200 && regions.filter(r => price(r.price)).length >= 3100, "细分图层数量异常");
const quotes = Object.values(trends).filter(t => t.quote);
assert.equal(quotes.length, Object.keys(trends).length, "走势序列缺少带来源和月份的观测");
assert.ok(quotes.length >= 2700 && visibleQuotes.size >= 2500, "月度行情缺失");
assert.ok(observedCities.size >= 265, "城市对照价覆盖异常");
const boards = Object.values(plates.platesByDistrict);
const samples = boards.flatMap(b => b.plates);
assert.ok(samples.length >= 4900 && samples.every(p => p.n && price(p.p)), "板块样本不足或无效");
const shards = [...files].filter(rel => rel.startsWith("data/communities/"));
const { communityNameIndex, publishBoards } = require("./lib/board-publication");
const { BUILTIN_CITY_CODES } = require("./lib/cities");
const snapshots = shards.map(json);
const verified = structuredClone(snapshots), catalog = structuredClone(plates);
const totals = publishBoards(catalog, verified);
assert.ok(totals.duplicates === 0 && totals.cities === BUILTIN_CITY_CODES.size, "榜单城市或小区编号异常");
assert.ok(JSON.stringify(verified) === JSON.stringify(snapshots), "分片尚未通过样本、日期或异常值复核");
assert.ok(JSON.stringify(catalog) === JSON.stringify(plates), "板块参考价、日期或目录尚未同步");
assert.ok(JSON.stringify(Object.entries(communityNameIndex(snapshots)).sort()) ===
  JSON.stringify(Object.entries(json("data/china_community_names.json")).sort()), "小区检索目录未同步");
const sampleCities = snapshots.filter(s => Object.values(s.plates).some(items => items.length)).length;
assert.ok(sampleCities >= 200 && totals.samples >= 36000, "带小区样本的城市或样本数大幅减少");
assert.ok(totals.refs >= 3700 && totals.refs >= samples.length * .7 && totals.districtRefs >= 1550, "独立月份板块或区县参考数量异常");
assert.equal(samples.filter(p => p.period).length, totals.refs, "板块快照月份未同步");
assert.equal(boards.filter(d => d.reference).length, totals.districtRefs, "区县快照月份未同步");
let communityCount = 0, pinned = 0;
for (const [i, rel] of shards.entries()) {
  const s = snapshots[i];
  assert.equal(rel, "data/communities/" + s.code + ".json");
  for (const [slug, items] of Object.entries(s.plates)) {
    assert.ok(slug.startsWith(s.code + "_list_"), slug);
    for (const it of items) {
      assert.ok(it.id && it.n && price(it.p) && s.dates[slug] && it.c === s.code, slug);
      communityCount++;
    }
  }
  for (const d of Object.values(s.details)) if (validPoint(d.lng, d.lat)) pinned++;
}
assert.equal(metro.cityCount, metro.cities.length);
assert.equal(metro.lineCount, metro.cities.flatMap(c => c.lines).length);
assert.equal(metro.stationCount, metro.cities.flatMap(c => c.stations).length);
console.log(JSON.stringify({
  municipal: { shenzhenStreets: Object.values(szRents.areas).reduce((n, a) => n + Object.keys(a.streets).length, 0),
    dongguan: localReports.dg.end, matchedTowns: mappedDg.size, zhuhai: localReports.zh.year },
  estateStats, fetchedAt: data.fetchedAt, cities: cities.length, cityPrices, newOnly: Object.keys(data.newOnly || {}).length,
  monthlyQuotes: quotes.length, monthlyApplied: visibleQuotes.size,
  additionalSources: regions.filter(r => r.alternate).length, primaryFang: regions.filter(r => r.period && r.source === "房天下查房价").length,
  cityComparisons: observedCities.size, districtQuotesShown: observedDistricts.size, monthlyReview: quotes.filter(t => t.quote.review || t.quote.newReview).length,
  publicStats: regions.filter(r => r.stat).length, noResale: regions.filter(r => !r.price).length,
  independent: regions.filter(r => r.price && !r.inherited).length, layers: PROVINCES.length, regions: regions.length,
  inherited: regions.filter(r => r.inherited).length, cityFallback: regions.filter(r => r.dataLevel === "city").length,
  checkedRings, officialPeriod, osm, homeMarkets, monthlyRentAreas, districtFundamentals: regions.filter(r => r.realDistFund).length, trendSeries: Object.keys(trends).length,
  plateCities: new Set(boards.filter(b => b.plates.length).map(b => b.city)).size, plates: samples.length,
  sampleCities, directoryOnly: samples.length - totals.refs, boardReferences: totals.refs, districtReferences: totals.districtRefs, heldForReview: totals.held,
  communityShards: shards.length, communityEntries: communityCount, pinned, metroStations: metro.stationCount, uniqueMetroPoints: metroGraph.nodes.length,
}, null, 2));
