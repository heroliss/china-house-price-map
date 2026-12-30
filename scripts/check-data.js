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
const osm = require("./lib/check-osm").checkOsm(path.join(ROOT, "data/osm"));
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
  if (record.source === "房天下查房价") {
    assert.ok(areas.has(districtKey(...key.split("|"))), key + " 缺少同城行政区边界");
  }
  assert.equal(data.districtData[key]?.[0], record.price, key + " 价格索引未同步");
}
const trends = json("data/china_city_trends.json").trends;
const plates = json("data/china_street_plates.json");
const { checkMetro } = require("./lib/geodata");
const metro = json("data/china_metro.json");
checkMetro(metro.cities);
const cities = JSON.parse(html.match(/const regions = (.+);[\r\n]/)[1]);
assert.ok(cities.length >= 350 && cities.every(r => price(r.price)), "城市均价不完整");
assert.ok(Number.isFinite(Date.parse(data.fetchedAt)), "全国快照日期无效");
for (const r of data.cityData) {
  assert.equal(data.cityRecords[r.province + "|" + r.city]?.price, r.price, r.city);
}
for (const [key, t] of Object.entries(trends)) {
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
    regions.push(r);
    assert.ok(price(r.price) && [r.cx, r.cy].every(Number.isFinite), r.id);
  }
}
for (const r of [...regions, ...cities]) {
  if (r.trendKey) assert.ok(trends[r.trendKey], r.id + " 缺少走势 " + r.trendKey);
  if (r.newPriceEstimated) assert.ok(price(r.newPrice), r.id + " 无有效新房估算");
}
assert.ok(regions.length >= 3200, "细分图层数量异常");
const boards = Object.values(plates.platesByDistrict);
const samples = boards.flatMap(b => b.plates);
assert.ok(samples.length >= 3500 && samples.every(p => p.n && price(p.p)), "板块样本不足或无效");
const shards = [...files].filter(rel => rel.startsWith("data/communities/"));
let communityCount = 0, pinned = 0;
for (const rel of shards) {
  const s = json(rel);
  assert.equal(rel, "data/communities/" + s.code + ".json");
  for (const [slug, items] of Object.entries(s.plates)) {
    assert.ok(slug.startsWith(s.code + "_list_"), slug);
    for (const it of items) {
      assert.ok(it.id && it.n && price(it.p), slug);
      communityCount++;
    }
  }
  for (const d of Object.values(s.details)) if (validPoint(d.lng, d.lat)) pinned++;
}
assert.equal(metro.cityCount, metro.cities.length);
assert.equal(metro.lineCount, metro.cities.flatMap(c => c.lines).length);
assert.equal(metro.stationCount, metro.cities.flatMap(c => c.stations).length);
console.log(JSON.stringify({
  fetchedAt: data.fetchedAt, cities: cities.length, layers: PROVINCES.length, regions: regions.length,
  inherited: regions.filter(r => r.inherited).length, cityFallback: regions.filter(r => r.dataLevel === "city").length,
  checkedRings, osm, districtFundamentals: regions.filter(r => r.realDistFund).length, trendSeries: Object.keys(trends).length,
  plateCities: new Set(boards.map(b => b.city)).size, plates: samples.length,
  communityShards: shards.length, communityEntries: communityCount, pinned, metroStations: metro.stationCount,
}, null, 2));
