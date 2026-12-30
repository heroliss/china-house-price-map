#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const { normalizeCity, normalizeArea } = require("../src/china_map_shared");

const ROOT = path.resolve(__dirname, "..");
const CHINA_DATA_FILE = path.join(ROOT, "data", "china_house_prices.json");
const OUT_FILE = path.join(ROOT, "data", "china_street_plates.json");

const FANG_CITY_LIST_URL = "https://m.fang.com/city/hotcity.jsp?city=hz&burl=/fangjia";
const MOBILE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";

// 74 core Tier-1 / New-Tier-1 / Capital / GBA / Yangtze-Delta / Coastal cities for street & business-circle price harvesting
const TARGET_CITIES = new Set([
  "北京", "上海", "广州", "深圳", "杭州", "南京", "苏州", "成都", "重庆", "武汉",
  "天津", "西安", "长沙", "郑州", "青岛", "宁波", "佛山", "东莞", "无锡", "合肥",
  "福州", "厦门", "济南", "大连", "沈阳", "昆明", "哈尔滨", "长春", "南宁", "石家庄",
  "南昌", "贵阳", "太原", "珠海", "中山", "惠州", "海口", "三亚", "温州", "常州",
  "南通", "烟台", "嘉兴", "绍兴", "金华", "台州", "湖州", "扬州", "镇江", "徐州",
  "盐城", "泰州", "淮安", "芜湖", "洛阳", "宜昌", "襄阳", "株洲", "绵阳", "遵义",
  "桂林", "柳州", "兰州", "乌鲁木齐", "呼和浩特", "银川", "西宁", "唐山", "保定", "潍坊",
  "临沂", "威海", "泉州", "漳州", "江门", "肇庆", "汕头", "湛江",
]);
const FORCE_REFRESH = process.argv.includes("--force");

const { fetchText, cleanHtml, writeJson, mapPool, runCli, normalizeChange } = require("./lib/sources");
const { BUILTIN_CITY_CODES } = require("./lib/cities");

const { readDistrictLinks, readMarketPlates } = require("../src/xiaoqu_parser");

const fetchTextPolite = (url, encoding) => fetchText(url, { userAgent: MOBILE_UA, encoding });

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

function parseFangDistrictLinks(html, code, cityName) {
  return readDistrictLinks(html, code)
    .filter(row => row.dn !== cityName && !TARGET_CITIES.has(row.dn))
    .map(({ dn, du, fp }) => ({ url: `https://m.fang.com/fangjia/${du}/`, du, distName: dn, fangDistPrice: fp }));
}

async function main() {
  const prev = loadPreviousCache();
  const chinaData = fs.existsSync(CHINA_DATA_FILE) ? JSON.parse(fs.readFileSync(CHINA_DATA_FILE, "utf8")) : {};

  // Build anchor district & city price lookup for Cross-Source Scale Calibration
  const anchorDistPrice = new Map();
  for (const [k, rec] of Object.entries(chinaData.districtRecords || {})) {
    const [c, a] = k.split("|");
    if (rec?.price && !rec.supplemental) {
      anchorDistPrice.set(`${normalizeCity(c)}|${normalizeArea(a)}`, rec.price);
    }
  }

  const officialStreets = loadOfficialLevel4Streets() || prev.officialStreets || {};
  console.log(`Loaded official street/township directory for ${Object.keys(officialStreets).length} districts/counties.`);

  const platesByDistrict = { ...(prev.platesByDistrict || {}) };
  let circuitBroken = false;
  let consecutiveBlocks = 0;

  const cityCodes = new Map(BUILTIN_CITY_CODES);

  try {
    const listHtml = await fetchTextPolite(FANG_CITY_LIST_URL, "gb18030");
    const re = /href="(?:https?:\/\/m\.fang\.com)?\/fangjia\/([^/"]+)\/?"[^>]*>([^<]+)<\/a>/gi;
    let m;
    while ((m = re.exec(listHtml))) {
      const c = cleanHtml(m[2]).replace(/市$/, "");
      if (TARGET_CITIES.has(c) && !cityCodes.has(c)) cityCodes.set(c, m[1]);
    }
  } catch (e) {
    console.warn(`Fang city list fallback to built-in codes: ${e.message}`);
  }

  const cachedCities = new Set(Object.values(platesByDistrict).map(d => d.city));
  const citiesToFetch = FORCE_REFRESH ? [...TARGET_CITIES] : [...TARGET_CITIES].filter(c => !cachedCities.has(c));

  const districtTasks = [];
  await mapPool(citiesToFetch, 3, async cityName => {
    if (circuitBroken) return;
    const code = cityCodes.get(cityName);
    if (!code) return;
    try {
      const html = await fetchTextPolite(`https://m.fang.com/fangjia/${code}/`);
      const title = (html.match(/<title>(.*?)<\/title>/i) || [])[1] || "";
      if (!title.includes(cityName)) return;
      consecutiveBlocks = 0;
      const distLinks = parseFangDistrictLinks(html, code, cityName);
      for (const dl of distLinks.slice(0, 16)) {
        districtTasks.push({ cityName, code, ...dl });
      }
    } catch (e) {
      if (e.blocked && ++consecutiveBlocks >= 4) {
        circuitBroken = true;
        console.warn("Circuit breaker tripped on Fang city pages; preserving cached street plates.");
      }
    }
  });

  console.log(`Discovered ${districtTasks.length} urban districts across ${TARGET_CITIES.size} cities for street/plate harvesting...`);

  let totalPlates = 0;
  await mapPool(districtTasks, 3, async task => {
    if (circuitBroken) return;
    try {
      const html = await fetchTextPolite(task.url);
      consecutiveBlocks = 0;
      const rawPlates = readMarketPlates(html, task.du);
      if (!rawPlates.length) return;

      const normDistKey = `${normalizeCity(task.cityName)}|${normalizeArea(task.distName)}`;
      const anchorP = anchorDistPrice.get(normDistKey);
      const fangDistP = task.fangDistPrice || rawPlates.map(p => p.p).sort((a, b) => a - b)[Math.floor(rawPlates.length / 2)];

      // Cross-source scale calibration factor (clamped to [0.78, 1.32], neutral within ±5%)
      let scaleFactor = 1;
      if (anchorP && fangDistP) {
        const rawRatio = anchorP / fangDistP;
        if (Math.abs(rawRatio - 1) > 0.05) {
          scaleFactor = Number(Math.max(0.78, Math.min(1.32, rawRatio)).toFixed(3));
        }
      }

      platesByDistrict[normDistKey] = {
        city: task.cityName,
        code: task.code,
        du: task.du,
        district: task.distName,
        scaleFactor,
        plates: rawPlates.slice(0, 18).map(row => {
          const change = normalizeChange(row.changeText, row.changeClass);
          return { n: row.n, u: row.u, p: Math.round(row.p * scaleFactor),
            rp: scaleFactor !== 1 ? row.p : undefined, m: change === "--%" ? undefined : change };
        }),
      };
      totalPlates += platesByDistrict[normDistKey].plates.length;
    } catch (e) {
      if (e.blocked && ++consecutiveBlocks >= 5) {
        circuitBroken = true;
        console.warn("Circuit breaker tripped on district pages; preserving cached records for remaining districts.");
      }
    }
  });

  const payload = {
    schemaVersion: 1,
    updatedAt: totalPlates ? new Date().toISOString() : prev.updatedAt,
    districtCountWithPlates: Object.keys(platesByDistrict).length,
    officialStreetDistrictCount: Object.keys(officialStreets).length,
    cityCodes: { ...(prev.cityCodes || {}), ...Object.fromEntries(cityCodes) },
    platesByDistrict,
    officialStreets,
  };

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  writeJson(OUT_FILE, payload);
  console.log(`Saved data/china_street_plates.json: ${Object.keys(platesByDistrict).length} districts with ${totalPlates} refreshed street/plate prices + ${Object.keys(officialStreets).length} official street lists.`);
}

if (require.main === module) runCli(main);
module.exports = { main };
