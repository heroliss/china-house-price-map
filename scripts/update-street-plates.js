#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const { normalizeCity, normalizeArea } = require("../src/china_map_shared");

const ROOT = path.resolve(__dirname, "..");
const OUT_FILE = path.join(ROOT, "data", "china_street_plates.json");
const { fetchText, cleanHtml, writeJson, runCli, normalizeChange } = require("./lib/sources");
const { BUILTIN_CITY_CODES } = require("./lib/cities");
const { mappedDistrictKeys, districtKey } = require("../src/detail_boundaries");
const { directoryCounts } = require("./lib/board-publication");
const { parseDistrictPage, districtReview } = require("./lib/community-snapshot");
const { readDistrictLinks, readMarketPlates } = require("../src/xiaoqu_parser");

function requestPage(slug) {
  if (!/^[a-z0-9]+(?:_list_\d+)?$/.test(slug)) throw Error("无效页面编号");
  return fetchText("https://m.fang.com/fangjia/" + slug + "/", { retries: 1, jitterMs: 1100,
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148" });
}

function loadPreviousCache() {
  if (!fs.existsSync(OUT_FILE)) return { platesByDistrict: {}, officialStreets: {} };
  return JSON.parse(fs.readFileSync(OUT_FILE, "utf8"));
}

function loadOfficialLevel4Streets() {
  const level4Csv = process.env.ATLAS_LEVEL4_CSV ||
    (require.main === module && process.argv[2] && !process.argv[2].startsWith("-") ? process.argv[2] : path.join(ROOT, "ok_data_level4.csv"));
  if (!fs.existsSync(level4Csv)) return null;
  const lines = fs.readFileSync(level4Csv, "utf8").split(/\r?\n/);
  const byId = new Map();
  const streetsByDistKey = {};

  for (const line of lines) {
    if (!line || line.startsWith("\uFEFFid") || line.startsWith("id,")) continue;
    const m = line.match(/^(\d+),(\d+),(\d+),"([^"]*)","[^"]*","[^"]*","\d*","([^"]*)"/);
    if (!m) continue;
    const [, id, pid, deep, shortName, fullName] = m;
    byId.set(id, { id, pid, deep, shortName, fullName });
  }

  for (const node of byId.values()) {
    if (node.deep !== "3") continue;
    const dist = byId.get(node.pid);
    if (!dist) continue;
    const city = byId.get(dist.pid);
    const cityName = city ? city.fullName : dist.fullName;
    const key = `${normalizeCity(cityName)}|${normalizeArea(dist.fullName)}`;
    if (!streetsByDistKey[key]) streetsByDistKey[key] = [];
    if (streetsByDistKey[key].length < 28) {
      streetsByDistKey[key].push(node.fullName.replace(/(街道办事处|办事处)$/, "街道"));
    }
  }
  return streetsByDistKey;
}

function cityDistricts(html, code, city) {
  const title = cleanHtml(html.match(/<title[^>]*>(.*?)<\/title>/i)?.[1]);
  // The publisher lists Haikou under Hainan. Other Hainan cities are independent.
  if (!title.startsWith((city === "海口" ? "海南" : city) + "房价")) return [];
  return readDistrictLinks(html, code).filter(row => city === "海口" ? row.dn === city :
    row.dn !== city && !BUILTIN_CITY_CODES.has(row.dn) && !["其他", "其它"].includes(row.dn));
}

function districtData(html, city, code, { dn, du }, date) {
  if (!du?.startsWith(code + "_list_") || !/^[a-z0-9]+_list_\d+$/.test(du)) return null;
  const title = cleanHtml(html.match(/<title[^>]*>(.*?)<\/title>/i)?.[1]);
  const selected = cleanHtml(html.match(/<div\b[^>]*class=["']select["'][^>]*>\s*<span[^>]*>([^<]+)<\/span>/i)?.[1]);
  if (!title.includes(city) || !title.includes("房价") || !selected || normalizeArea(dn) !== normalizeArea(selected)) return null;
  const plates = readMarketPlates(html, du).map(row => {
    const change = normalizeChange(row.changeText, row.changeClass);
    return { n: row.n, u: row.u, p: row.p, m: change === "--%" ? undefined : change, at: date };
  });
  if (!plates.length) return null;
  return { city, code, du, district: dn, plates, ...(city === "海口" ? { cityScope: true } : {}) };
}

// Only exact city/district scopes may supply dated district prices or rankings.
// A district can have a valid price even when it publishes no board directory.
function directoryEntry(html, city, code, row, date, prior) {
  const { dn, du } = row;
  if (prior && (prior.city !== city || prior.code !== code || prior.du !== du ||
      normalizeArea(prior.district) !== normalizeArea(dn))) return null;
  const cityScope = city === "海口" && dn === city;
  const result = cityScope ? null : parseDistrictPage(html, { city, code, district: dn, slug: du }, date);
  if (!cityScope && (!result || districtReview(city, dn, result))) return null;
  const listing = districtData(html, city, code, row, date);
  const added = [];
  const slugs = new Set(prior?.plates.map(p => p.u));
  const names = new Set(prior?.plates.map(p => p.n));
  for (const p of listing?.plates || []) {
    if (slugs.has(p.u) || names.has(p.n)) continue;
    added.push(p);
    slugs.add(p.u);
    names.add(p.n);
  }
  const ranking = Boolean(result?.reference || result?.items.length);
  if (!added.length && !ranking) return null;
  const entry = { ...(prior || { city, code, district: dn, du, ...(cityScope ? { cityScope: true } : {}) }),
    plates: [...(prior?.plates || []), ...added] };
  if (ranking) entry.ranking = true;
  return { entry, result, added: added.length, changed: !!added.length || (ranking && !prior?.ranking) };
}

// The directory links and their individual price/ranking pages have different
// update cycles. Preserve previously verified pages when a directory contracts.
async function buildDirectory(prev, { request = requestPage, force = false, cities = BUILTIN_CITY_CODES.keys() } = {}) {
  const platesByDistrict = { ...prev.platesByDistrict };
  const officialStreets = loadOfficialLevel4Streets() || prev.officialStreets || {};
  const cached = new Set(Object.values(platesByDistrict).map(d => d.city));
  let updatedAt = prev.updatedAt, boundaries;
  for (const city of cities) {
    const code = BUILTIN_CITY_CODES.get(city);
    if (!code || (!force && cached.has(city))) continue;
    try {
      const links = cityDistricts(await request(code), code, city);
      if (!links.length) { console.warn("没有可核对的区县目录", city); continue; }
      boundaries ||= mappedDistrictKeys();
      let changed = 0, districts = 0;
      for (const row of links) {
        const key = districtKey(city, row.dn);
        if (!boundaries.has(key) && !(city === "海口" && row.dn === city)) continue;
        const html = await request(row.du);
        const at = new Date().toISOString();
        const parsed = directoryEntry(html, city, code, row, at, platesByDistrict[key]);
        if (!parsed?.changed) continue;
        platesByDistrict[key] = parsed.entry;
        changed += parsed.added;
        districts++;
        updatedAt = at;
      }
      console.log(city, "更新区县", districts, "新增板块", changed);
    } catch (error) {
      console.warn("::warning::保留已有板块目录", city, error.message);
      if (error.blocked) break;
    }
  }
  return { ...prev, schemaVersion: 2, updatedAt,
    ...directoryCounts(platesByDistrict),
    officialStreetDistrictCount: Object.keys(officialStreets).length,
    cityCodes: { ...prev.cityCodes, ...Object.fromEntries(BUILTIN_CITY_CODES) }, platesByDistrict, officialStreets };
}

async function main() {
  const data = await buildDirectory(loadPreviousCache(), { force: process.argv.includes("--force") });
  writeJson(OUT_FILE, data);
  console.log("行政范围", data.districtCount, "有板块", data.districtCountWithPlates, "有区县榜单", data.districtCountWithRankings);
}

if (require.main === module) runCli(main);
module.exports = { main, buildDirectory, cityDistricts, districtData, directoryEntry };
