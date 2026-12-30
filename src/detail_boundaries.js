// One set of administrative units for price validation and map generation.
const fs = require("node:fs");
const path = require("node:path");
const { MUNICIPALITIES, PROVINCES, normalizeCity, normalizeArea } = require("./china_map_shared");
const { readOsmTownBoundaries } = require("./town_boundaries");
const ROOT = path.resolve(__dirname, "..");
const CITY_GEO_DIR = path.join(ROOT, "data", "geo", "city");

function withPlace(feature, province, city, name, extra = {}) {
  return {
    ...feature,
    properties: {
      ...(feature.properties || {}),
      province,
      city,
      name,
      ...extra,
    },
  };
}

function readGeo(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function cityGeoPath(code, suffix = "_full") {
  const preferred = path.join(CITY_GEO_DIR, `datav_${code}${suffix}.json`);
  if (fs.existsSync(preferred)) return preferred;
  const legacy = path.join(ROOT, "data", "geo", `datav_${code}${suffix}.json`);
  return fs.existsSync(legacy) ? legacy : null;
}

function loadProvinceDetailFeatures(provinceName, provinceCode) {
  const provinceFull = path.join(ROOT, "data", "geo", "china", `datav_${provinceCode}_full.json`);
  if (!fs.existsSync(provinceFull)) return { features: [], outlines: [] };

  const geo = readGeo(provinceFull);
  const provinceOutlineFile = path.join(ROOT, "data", "geo", "china", `datav_${provinceCode}.json`);
  const muniOutlines = fs.existsSync(provinceOutlineFile)
    ? (readGeo(provinceOutlineFile).features || []).map(f => withPlace(f, provinceName, provinceName, provinceName))
    : [];

  const townBoundaryFiles = provinceCode === "440000"
    ? new Map([
      ["东莞市", "osm_dongguan_boundaries.json"],
      ["中山市", "osm_zhongshan_boundaries.json"],
    ])
    : new Map();
  if (MUNICIPALITIES.has(provinceCode)) {
    if (provinceCode === "710000") {
      return {
        features: (geo.features || []).map(feature => withPlace(
          feature,
          provinceName,
          feature.properties?.parentCounty || provinceName,
          feature.properties?.shortTown || feature.properties?.name || provinceName,
          { twFullKey: feature.properties?.name },
        )),
        outlines: muniOutlines,
      };
    }
    return {
      features: (geo.features || []).map(feature => withPlace(feature, provinceName, provinceName, feature.properties?.name || provinceName)),
      outlines: muniOutlines,
    };
  }

  const detailFeatures = [];
  const outlines = [];
  for (const cityFeature of geo.features || []) {
    const props = cityFeature.properties || {};
    const cityName = props.name;
    const cityCode = props.adcode;
    if (!cityName || !cityCode) continue;
    outlines.push(withPlace(cityFeature, provinceName, provinceName, cityName));

    const townBoundaryFile = townBoundaryFiles.get(cityName);
    if (townBoundaryFile) {
      const shortCityName = cityName.replace(/市$/, "");
      const townFeatures = readOsmTownBoundaries(shortCityName, townBoundaryFile);
      if (townFeatures.length) {
        // Keep a base fill under the separate town outlines.
        detailFeatures.push(withPlace(cityFeature, provinceName, provinceName, cityName, { fallbackCityLevel: true, underlaySeal: true }));
        townFeatures.forEach(part => {
          detailFeatures.push(withPlace(part, provinceName, cityName, part.properties?.name || cityName));
        });
        continue;
      }
    }

    const fullPath = cityGeoPath(cityCode, "_full");
    if (!fullPath) {
      detailFeatures.push(withPlace(cityFeature, provinceName, provinceName, cityName, { fallbackCityLevel: true }));
      continue;
    }

    const cityGeo = readGeo(fullPath);
    const cityParts = cityGeo.features || [];
    if (!cityParts.length) {
      detailFeatures.push(withPlace(cityFeature, provinceName, provinceName, cityName, { fallbackCityLevel: true }));
      continue;
    }
    cityParts.forEach(part => {
      detailFeatures.push(withPlace(part, provinceName, cityName, part.properties?.name || cityName));
    });
  }
  return { features: detailFeatures, outlines };
}

function districtKey(city, area) {
  return normalizeCity(city) + "|" + normalizeArea(area);
}

// Commercial feeds include nearby cities and submarkets in their district lists.
// Match only names supported by a boundary in the same city.
function mappedDistrictKeys() {
  const keys = new Set();
  for (const [province, code] of PROVINCES) {
    const { features } = loadProvinceDetailFeatures(province, code);
    if (!features.length) throw new Error("缺少行政区边界 " + province);
    for (const { properties: p } of features) {
      if (p.fallbackCityLevel) continue;
      keys.add(districtKey(p.city, p.name));
      if (p.sourceName) keys.add(districtKey(p.city, p.sourceName));
      if (p.twFullKey) keys.add(districtKey(province, p.twFullKey));
    }
  }
  return keys;
}

module.exports = { loadProvinceDetailFeatures, mappedDistrictKeys, districtKey };
