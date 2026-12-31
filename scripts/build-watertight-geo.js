#!/usr/bin/env node

const fs = require("fs");
const { writeGeoBatch } = require("./lib/geodata");
const path = require("path");
const readline = require("readline");
const { transformGeometryToGcj02 } = require("../src/china_map_shared");

const ROOT = path.resolve(__dirname, "..");
const CHINA_GEO_DIR = path.join(ROOT, "data", "geo", "china");
const CITY_GEO_DIR = path.join(ROOT, "data", "geo", "city");

const TW_COUNTY_SIMP = {
  "臺北市": "台北市", "台北市": "台北市",
  "新北市": "新北市",
  "桃園縣": "桃园市", "桃園市": "桃园市",
  "臺中市": "台中市", "台中市": "台中市",
  "臺南市": "台南市", "台南市": "台南市",
  "高雄市": "高雄市",
  "基隆市": "基隆市",
  "新竹市": "新竹市",
  "新竹縣": "新竹县",
  "苗栗縣": "苗栗县",
  "彰化縣": "彰化县",
  "南投縣": "南投县",
  "雲林縣": "云林县",
  "嘉義市": "嘉义市",
  "嘉義縣": "嘉义县",
  "屏東縣": "屏东县",
  "宜蘭縣": "宜兰县",
  "花蓮縣": "花莲县",
  "臺東縣": "台东县", "台東縣": "台东县",
  "澎湖縣": "澎湖县",
};

const TRAD_CHAR_MAP = {
  "臺": "台", "區": "区", "縣": "县", "鄉": "乡", "鎮": "镇", "東": "东", "門": "门", "島": "岛",
  "嶼": "屿", "灣": "湾", "裡": "里", "裏": "里", "萬": "万", "華": "华", "義": "义", "內": "内",
  "頭": "头", "橋": "桥", "莊": "庄", "蘆": "芦", "鶯": "莺", "峽": "峡", "貢": "贡", "雙": "双",
  "烏": "乌", "來": "来", "樹": "树", "馬": "马", "連": "连", "龜": "龟", "觀": "观", "龍": "龙",
  "楊": "杨", "復": "复", "興": "兴", "關": "关", "寶": "宝", "銅": "铜", "鑼": "锣", "後": "后",
  "蘭": "兰", "豐": "丰", "勢": "势", "棲": "栖", "岡": "冈", "霧": "雾", "鳥": "鸟", "線": "线",
  "鹽": "盐", "員": "员", "國": "国", "魚": "鱼", "愛": "爱", "間": "间", "崙": "仑", "麥": "麦",
  "長": "长", "濱": "滨", "達": "达", "綠": "绿", "鳳": "凤", "壽": "寿", "榮": "荣", "蘇": "苏",
  "壯": "壮", "圍": "围", "樸": "朴", "營": "营", "將": "将", "軍": "军", "學": "学", "歸": "归",
  "廟": "庙", "蓮": "莲", "彌": "弥", "濃": "浓", "瑪": "玛", "巒": "峦", "園": "园", "頂": "顶",
  "邊": "边", "車": "车", "恆": "恒", "滿": "满", "獅": "狮", "燒": "烧",
};

function toSimp(str) {
  return String(str || "").replace(/./g, ch => TRAD_CHAR_MAP[ch] || ch);
}

// Several historical islands and waterfront pieces have distinct names or
// reused codes. Match by county and current town name before joining parts.
function normalizeTownFeatures(features) {
  const joined = new Map();
  const parts = geometry => geometry.type === "MultiPolygon" ? geometry.coordinates : [geometry.coordinates];
  for (const feature of features) {
    const { parentCounty: county, shortTown } = feature.properties;
    let town = shortTown.replace(/\(海\)$/, "").replace("壢", "坜");
    if (county === "桃园市") town = town.replace(/[市镇乡]$/, "区");
    if (county === "彰化县" && town === "员林镇") town = "员林市";
    if (county === "苗栗县" && town === "头份镇") town = "头份市";
    const key = county + "|" + town;
    const previous = joined.get(key);
    if (previous) {
      previous.geometry = { type: "MultiPolygon", coordinates: [
        ...parts(previous.geometry), ...parts(feature.geometry),
      ] };
      if (!shortTown.endsWith("(海)")) previous.properties.adcode = feature.properties.adcode;
    } else {
      const name = county.replace(/[市县]$/, "") + "·" + town;
      joined.set(key, { ...feature, properties: { ...feature.properties, shortTown: town, name } });
    }
  }
  const distinct = ring => new Set(ring.map(p => p.join(","))).size >= 3;
  for (const feature of joined.values()) {
    const polygons = parts(feature.geometry).filter(poly => distinct(poly[0])).map(poly => poly.filter(distinct));
    if (!polygons.length) throw Error("乡镇边界缺少面积 " + feature.properties.name);
    feature.geometry = { type: "MultiPolygon", coordinates: polygons };
  }
  return [...joined.values()];
}

function parsePolygonString(polyStr) {
  if (!polyStr || polyStr === "EMPTY") return null;
  const parts = polyStr.split(";").filter(Boolean);
  const coords = [];
  for (const part of parts) {
    const ring = [];
    for (const pair of part.split(",")) {
      const [lonS, latS] = pair.trim().split(/\s+/);
      const lon = Number(lonS);
      const lat = Number(latS);
      if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90) {
        throw new Error("Invalid coordinate in polygon");
      }
      ring.push([lon, lat]);
    }
    if (ring.length < 3) throw new Error("Truncated polygon ring");
    const first = ring[0], last = ring[ring.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) ring.push([first[0], first[1]]);
    coords.push([ring]);
  }
  if (!coords.length) return null;
  return coords.length === 1
    ? { type: "Polygon", coordinates: coords[0] }
    : { type: "MultiPolygon", coordinates: coords };
}

function padAdcode(id) {
  const s = String(id);
  return s.length < 6 ? s.padEnd(6, "0") : s;
}

async function main() {
  const okGeoPath = process.argv[2] || process.env.ATLAS_GEOMETRY_CSV || path.join(ROOT, "ok_geo.csv");
  if (!fs.existsSync(okGeoPath)) {
    throw new Error(`ok_geo.csv not found at ${okGeoPath}`);
  }

  fs.mkdirSync(CHINA_GEO_DIR, { recursive: true });
  fs.mkdirSync(CITY_GEO_DIR, { recursive: true });

  const provFeatures = new Map(); // prov2 -> Feature (deep=0)
  const provChildren = new Map(); // prov2 -> Feature[] (deep=1)
  const cityChildren = new Map(); // cityId -> Feature[] (deep=2)
  const muniDistricts = new Map(); // prov2 ("11","12","31","50") -> Feature[] (deep=2)

  const rl = readline.createInterface({ input: fs.createReadStream(okGeoPath, "utf8") });
  for await (const line of rl) {
    if (line.startsWith("\uFEFFid") || line.startsWith("id,")) continue;
    const firstMatch = line.match(/^(\d+),(\d+),(\d+),"([^"]+)","([^"]+)","([^"]*)"/);
    if (!firstMatch) continue;
    const [, id, pid, deep, name, , centerStr] = firstMatch;
    const prov2 = id.slice(0, 2);
    // Keep existing 18-district HK & 8-parish Macau DataV files since ok_geo only has 1 outer polygon for HK/Macau
    if (prov2 === "81" || prov2 === "82" || Number(deep) > 2) continue;
    if (!line.endsWith('"')) throw new Error("Incomplete polygon in row " + id);

    const polyStr = line.slice(line.lastIndexOf(',"') + 2, -1);
    const geometry = parsePolygonString(polyStr);
    if (!geometry) continue;

    const [cLon, cLat] = centerStr ? centerStr.split(/\s+/).map(Number) : [NaN, NaN];
    const feature = {
      type: "Feature",
      properties: {
        adcode: Number(padAdcode(id)) || padAdcode(id),
        name,
        center: Number.isFinite(cLon) && Number.isFinite(cLat) ? [cLon, cLat] : undefined,
        level: deep === "0" ? "province" : deep === "1" ? "city" : "district",
      },
      geometry,
    };

    if (deep === "0") {
      provFeatures.set(prov2, feature);
    } else if (deep === "1") {
      if (!provChildren.has(prov2)) provChildren.set(prov2, []);
      provChildren.get(prov2).push({ ...feature, rawId: id });
    } else if (deep === "2") {
      if (["11", "12", "31", "50"].includes(prov2)) {
        if (!muniDistricts.has(prov2)) muniDistricts.set(prov2, []);
        muniDistricts.get(prov2).push(feature);
      } else {
        if (!cityChildren.has(pid)) cityChildren.set(pid, []);
        cityChildren.get(pid).push(feature);
      }
    }
  }

  if (provFeatures.size < 31 || cityChildren.size < 250 || muniDistricts.size < 4) {
    throw new Error("Incomplete area CSV, no files were written");
  }
  const changes = [];
  const queue = (file, features) => changes.push([file, { type: "FeatureCollection", features }]);
  let writtenProv = 0, writtenCity = 0;
  for (const [prov2, pFeat] of provFeatures.entries()) {
    const prov6 = padAdcode(prov2);
    queue(path.join(CHINA_GEO_DIR, `datav_${prov6}.json`), [pFeat]);
    writtenProv += 1;

    if (["11", "12", "31", "50"].includes(prov2)) {
      const dList = muniDistricts.get(prov2) || [];
      queue(path.join(CHINA_GEO_DIR, `datav_${prov6}_full.json`), dList);
      continue;
    }

    if (prov2 === "71") continue; // Handled below with Taiwan 350+ townships!

    const cList = provChildren.get(prov2) || [];
    const cleanCities = cList.map(({ rawId, ...rest }) => rest);
    queue(path.join(CHINA_GEO_DIR, `datav_${prov6}_full.json`), cleanCities);

    for (const cityItem of cList) {
      const city6 = padAdcode(cityItem.rawId);
      const subDists = cityChildren.get(cityItem.rawId) || [];
      // Skip self-only single district for Dongguan/Zhongshan/Danzhou/Jiayuguan so fallback/OSM logic handles cleanly
      if (subDists.length <= 1 && subDists[0]?.properties?.name === cityItem.properties.name) {
        continue;
      }
      if (subDists.length >= 1) {
        queue(path.join(CITY_GEO_DIR, `datav_${city6}_full.json`), subDists);
        writtenCity += 1;
      }
    }
  }

  const townFile = path.join(CHINA_GEO_DIR, "datav_710000_full.json");
  const twSource = process.env.ATLAS_TOWNS_GEOJSON;
  if (twSource || !fs.existsSync(townFile) || JSON.parse(fs.readFileSync(townFile, "utf8")).features?.length < 300) {
    const twTownRaw = twSource ? JSON.parse(fs.readFileSync(twSource, "utf8")) : await (async () => {
      const response = await fetch("https://raw.githubusercontent.com/ronnywang/twgeojson/master/twtown2010.3.json", { signal: AbortSignal.timeout(30000) });
      if (!response.ok) throw new Error("Cannot fetch town boundaries: HTTP " + response.status);
      return response.json();
    })();
    const twTownFeatures = [];
    for (const f of twTownRaw.features || []) {
      const origCounty = f.properties?.county || "";
      if (origCounty === "金門縣" || origCounty === "連江縣") continue; // Already in Fujian ok_geo!
      const countyName = TW_COUNTY_SIMP[origCounty] || toSimp(origCounty);
      const townName = toSimp(f.properties?.town || "");
      if (!countyName || !townName || !f.geometry) continue;
      twTownFeatures.push({
        type: "Feature",
        properties: {
          adcode: f.properties?.town_id || `${countyName}-${townName}`,
          parentCounty: countyName,
          name: `${countyName.replace(/[市县]$/, "")}·${townName}`,
          shortTown: townName,
          level: "district",
        },
        geometry: transformGeometryToGcj02(f.geometry),
      });
    }
    if (twTownFeatures.length < 300) throw new Error("Incomplete township GeoJSON");
    queue(townFile, normalizeTownFeatures(twTownFeatures));
  }
  writeGeoBatch(changes);
  console.log(`Watertight Geo rebuild complete: ${writtenProv} provinces, ${writtenCity} multi-district prefecture cities.`);
}

module.exports = { parsePolygonString, normalizeTownFeatures };
if (require.main === module) main().catch(err => {
  console.error(err);
  process.exit(1);
});
