#!/usr/bin/env node

const fs = require("fs");
const rentGuide = require("./data/guangzhou_rents_2025.json").byDistrict;
const { loadProvinceDetailFeatures } = require("./src/detail_boundaries");
const path = require("path");
const {
  createInteractiveMap, regionMetadata,
  formatBeijingTime,
  buildProjection,
  bestLabelPoint,
  cleanName,
  colorFor,
  pathBounds,
  mergeBounds,
} = require("./src/simple_map_core");
const { buildTopologicalLayerPaths } = require("./src/topo_simplify");
const {
  PROVINCES,
  createPriceLookup,
  loadChinaFeatures,
  loadChinaOutlines,
  normalizeProvince,
  normalizeCity,
  normalizeArea,
  comparableRecord,
  clampEstimateRatio,
} = require("./src/china_map_shared");

const ROOT = path.resolve(__dirname);
const DATA_FILE = path.join(ROOT, "data", "china_house_prices.json");
const STREET_PLATES_FILE = path.join(ROOT, "data", "china_street_plates.json");
const GBA_DATA_FILE = path.join(ROOT, "data", "gba_house_prices.json");
const JJJ_DATA_FILE = path.join(ROOT, "data", "jjj_house_prices.json");
const LAYER_DIR = path.join(ROOT, "data", "layers");
const OUT_HTML = path.join(ROOT, "china.html");
const OUT_INDEX = path.join(ROOT, "index.html");

const MAP_BOX = { x: 56, y: 112, w: 1220, h: 1100 };
const { priceColors: COLORS, priceBreaks: BREAKS } = require("./src/atlas_math");

const DETAIL_TOLERANCE_BY_PROVINCE = {
  "110000": 0.025,
  "120000": 0.025,
  "310000": 0.02,
  "440000": 0.025,
  "500000": 0.035,
  "710000": 0.025,
  "810000": 0.008,
  "820000": 0.002,
};

const PROVINCE_LABEL_CENTERS = {
  北京: [116.4, 40.15], 天津: [117.35, 39.25], 河北: [115.2, 38.35], 山西: [112.3, 37.6],
  内蒙古: [111.8, 43.2], 辽宁: [122.7, 41.3], 吉林: [126.1, 43.6], 黑龙江: [127.8, 47.2],
  上海: [121.48, 31.22], 江苏: [119.45, 32.95], 浙江: [120.15, 29.15], 安徽: [117.25, 31.85],
  福建: [118.0, 26.05], 江西: [115.7, 27.6], 山东: [118.1, 36.35], 河南: [113.6, 33.9],
  湖北: [112.3, 31.0], 湖南: [111.7, 27.6], 广东: [113.35, 23.85], 广西: [108.8, 23.8],
  海南: [109.75, 19.2], 重庆: [107.75, 30.05], 四川: [102.9, 30.6], 贵州: [106.85, 26.8],
  云南: [101.5, 24.9], 西藏: [88.4, 31.2], 陕西: [108.9, 35.2], 甘肃: [103.8, 36.5],
  青海: [96.2, 35.7], 宁夏: [106.15, 37.3], 新疆: [85.6, 41.5], 台湾: [120.95, 23.75],
  香港: [114.65, 22.05], 澳门: [113.05, 21.82],
};

const VIEW_PRESETS = [
  { id: "national", label: "全国总览", shortLabel: "全国", center: [105.2, 35.4], scale: 1.26 },
  { id: "gba", label: "粤港澳大湾区", shortLabel: "大湾区", center: [113.72, 22.68], scale: 15.2 },
  { id: "yangtze-delta", label: "长三角城市群", shortLabel: "长三角", center: [119.95, 31.15], scale: 6.8 },
  { id: "jingjinji", label: "京津冀城市群", shortLabel: "京津冀", center: [116.55, 39.45], scale: 7.2 },
  { id: "chengyu", label: "成渝双城经济圈", shortLabel: "成渝", center: [105.45, 30.3], scale: 7.4 },
  { id: "middle-yangtze", label: "长江中游城市群", shortLabel: "长江中游", center: [113.55, 28.8], scale: 6.2 },
  { id: "west-coast", label: "海峡两岸", shortLabel: "闽台海峡", center: [119.6, 24.5], scale: 7.4 },
  { id: "shandong-peninsula", label: "山东半岛", shortLabel: "山东半岛", center: [119.1, 36.5], scale: 6.8 },
  { id: "hk-macau", label: "港澳细览", shortLabel: "港澳", center: [113.88, 22.26], scale: 34.0 },
];

function loadData() {
  if (!fs.existsSync(DATA_FILE)) {
    throw new Error(`Missing ${path.relative(ROOT, DATA_FILE)}. Run scripts/update-china-data.js first.`);
  }
  return JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
}

function readOptionalJson(file) {
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
}

function regionBounds(regions) {
  if (!regions.length) return null;
  return regions.reduce((acc, r) => ({
    minX: Math.min(acc.minX, r.cx),
    minY: Math.min(acc.minY, r.cy),
    maxX: Math.max(acc.maxX, r.cx),
    maxY: Math.max(acc.maxY, r.cy),
  }), { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });
}

function createLayerPayload(id, features, outlines, projection, getRecord, tolerance = 0.045) {
  const { featurePaths, outlinePaths } = buildTopologicalLayerPaths(features, outlines, projection.project, tolerance);
  const regions = features.map((feature, index) => {
    const province = feature.properties.province || feature.properties.city;
    const city = feature.properties.city;
    const name = feature.properties.name;
    const isSeal = Boolean(feature.properties.underlaySeal);
    const record = getRecord(city, name, feature);
    const price = record?.price || null;
    const [cx, cy, labelBox] = bestLabelPoint(feature, projection.project);
    const label = cleanName(feature.properties.shortTown || name);
    const d = featurePaths[index];
    const reg = {
      id: `${id}-${index}`,
      province,
      city,
      name,
      sk: isSeal ? undefined : `${normalizeCity(city)}|${normalizeArea(feature.properties.marketName || name)}`,
      alias: feature.properties.marketName,
      formerName: feature.properties.formerName,
      label,
      price,
      ...regionMetadata(record),
      d,
      bounds: pathBounds(d),
      fill: colorFor(price, BREAKS, COLORS),
      cx,
      cy,
      span: Number(Math.max(1.8, Math.min(labelBox.w, labelBox.h)).toFixed(1)),
      labelMinScale: Number(Math.max(3.6, Math.min(18, ((label.length + 4) * 6.2) / Math.max(6, Math.min(labelBox.w, labelBox.h * 2)))).toFixed(2)),
    };
    if (reg.sk && rentGuide[reg.sk]) reg.rentGuide = rentGuide[reg.sk];
    if (isSeal) reg.underlaySeal = true;
    return reg;
  });
  const layerBounds = mergeBounds(regions) || regionBounds(regions);
  // Strip per-region bounds from JSON after computing layer bounds to save ~15% layer payload size
  const compactRegions = regions.map(({ bounds, ...rest }) => rest);
  return {
    id,
    bounds: layerBounds,
    regions: compactRegions,
    outlines: outlines.map((_, index) => ({
      id: `${id}-b${index}`,
      d: outlinePaths[index],
    })).filter(o => o.d),
  };
}

function writeDetailLayer(filename, payload) {
  fs.mkdirSync(LAYER_DIR, { recursive: true });
  fs.writeFileSync(path.join(LAYER_DIR, filename), `${JSON.stringify(payload)}\n`, "utf8");
}

function buildSupplementalLookup(table, source, quality) {
  const exact = new Map();
  const normalized = new Map();
  for (const [key, value] of Object.entries(table || {})) {
    const [city, area] = key.split("|");
    if (!city || !area) continue;
    const isObj = !Array.isArray(value) && typeof value === "object";
    const price = isObj ? value.price : value[0];
    const mom = isObj ? (value.mom || "--%") : value[1];
    if (!price) continue;
    const record = comparableRecord({
      ...(isObj ? value : {}),
      price,
      mom,
      source: (isObj && value.source) || source,
      quality: (isObj && value.quality) || quality,
      resalePrice: price,
      resaleMom: mom,
      resaleSource: (isObj && value.source) || source,
      resaleQuality: (isObj && value.quality) || quality,
      dataLevel: isObj && value.source && !value.source.includes("禧泰") ? "district-supplement" : "district",
      supplemental: Boolean(isObj && value.source && !value.source.includes("禧泰")),
    });
    exact.set(`${city}|${area}`, record);
    const normalizedKey = `${normalizeCity(city)}|${normalizeArea(area)}`;
    if (!normalized.has(normalizedKey)) normalized.set(normalizedKey, record);
  }
  return (city, name) => exact.get(`${city}|${name}`)
    || exact.get(`${city.replace(/市$/, "")}|${name}`)
    || exact.get(`${city}|${name}市`)
    || normalized.get(`${normalizeCity(city)}|${normalizeArea(name)}`)
    || null;
}

function buildEstimateRatioLookup(chinaData) {
  const byCity = new Map();
  const byProvince = new Map();
  const national = [];
  const cityRowsByName = new Map((chinaData.cityData || []).map(row => [normalizeCity(row.city), row]));
  for (const [key, raw] of Object.entries(chinaData.cityRecords || {})) {
    const cityName = key.includes("|") ? key.split("|").pop() : key;
    const cityKey = normalizeCity(cityName);
    if (byCity.has(cityKey)) continue;
    const record = comparableRecord(raw);
    if (!record.newPrice || !record.resalePrice || record.newPriceEstimated || record.resalePriceEstimated) continue;
    if (record.period && !record.paired) continue;
    const ratio = clampEstimateRatio(record.paired ? record.paired[2] / record.paired[1] : record.newPrice / record.resalePrice);
    byCity.set(cityKey, ratio);
    national.push(ratio);
    const province = raw.province || cityRowsByName.get(cityKey)?.province;
    if (province) {
      const provinceKey = normalizeProvince(province);
      if (!byProvince.has(provinceKey)) byProvince.set(provinceKey, []);
      byProvince.get(provinceKey).push(ratio);
    }
  }
  const median = values => {
    const filtered = values.filter(value => value >= 0.55 && value <= 1.85);
    if (!filtered.length) return null;
    const sorted = [...filtered].sort((a, b) => a - b);
    const trim = sorted.length >= 12 ? Math.floor(sorted.length * 0.1) : 0;
    const sample = trim ? sorted.slice(trim, sorted.length - trim) : sorted;
    if (!sample.length) return null;
    return sample[Math.floor(sample.length / 2)];
  };
  const provinceMedian = new Map([...byProvince]
    .map(([key, values]) => [key, {
      ratio: median(values),
      count: values.filter(value => value >= 0.55 && value <= 1.85).length,
    }])
    .filter(([, summary]) => summary.ratio && summary.count >= 2));
  const nationalCount = national.filter(value => value >= 0.55 && value <= 1.85).length;
  const nationalMedian = nationalCount >= 10 ? median(national) : null;
  return (city, province) => {
    const cityRatio = byCity.get(normalizeCity(city));
    if (cityRatio) return { ratio: cityRatio, basis: "按同城新房/二手配对样本估算", hasEvidence: true, count: 1 };
    const provinceSummary = provinceMedian.get(normalizeProvince(province));
    if (provinceSummary?.ratio) return { ratio: provinceSummary.ratio, basis: `按同省 ${provinceSummary.count} 个新房/二手配对样本估算`, hasEvidence: true, count: provinceSummary.count };
    if (nationalMedian) return { ratio: nationalMedian, basis: `按全国 ${nationalCount} 个新房/二手配对样本估算`, hasEvidence: true, count: nationalCount };
    return {
      ratio: chinaData.metadata?.newToResaleRatio || 1,
      basis: "暂无足够新房与二手配对样本",
      hasEvidence: false,
      count: 0,
    };
  };
}

function buildDistrictRecordLookup(chinaData) {
  const records = chinaData.districtRecords || {};
  const ratioFor = buildEstimateRatioLookup(chinaData);
  if (!Object.keys(records).length) {
    return buildSupplementalLookup(
      chinaData.districtData,
      "禧泰数据/中国房价行情",
      "区县住宅挂牌均价",
    );
  }

  const exact = new Map();
  const normalized = new Map();
  for (const [key, value] of Object.entries(records)) {
    const [city, area] = key.split("|");
    if (!city || !area || !value?.price) continue;
    const ratio = ratioFor(city, value.province || "");
    const record = comparableRecord({
      ...value,
      newPrice: value.newPriceEstimated ? null : value.newPrice,
      price: value.price,
      mom: value.mom || "--%",
      source: value.source || "公开房价数据",
      quality: value.quality || "区县住宅均价",
      dataLevel: value.dataLevel || "district",
      supplemental: Boolean(value.supplemental),
      hasEstimateRatio: value.hasEstimateRatio || ratio.hasEvidence,
      estimateSampleCount: value.estimateSampleCount || ratio.count,
    }, value.estimateRatio || ratio.ratio, value.estimateBasis || ratio.basis);
    exact.set(`${city}|${area}`, record);
    const normalizedKey = `${normalizeCity(city)}|${normalizeArea(area)}`;
    if (!normalized.has(normalizedKey)) normalized.set(normalizedKey, record);
  }
  return (city, name) => exact.get(`${city}|${name}`)
    || exact.get(`${city.replace(/市$/, "")}|${name}`)
    || exact.get(`${city}|${name}市`)
    || normalized.get(`${normalizeCity(city)}|${normalizeArea(name)}`)
    || null;
}

function createDetailRecordLookup(chinaData, market = readOptionalJson(STREET_PLATES_FILE), trends = {}) {
  const { withDistrictReference, monthlyFloor } = require("./scripts/lib/price-view");
  const firstMonth = monthlyFloor(chinaData, trends);
  const byDistrict = market.platesByDistrict || {};
  const { districtKey } = require("./src/detail_boundaries");
  const cityLookup = createPriceLookup(chinaData);
  const nationalDistrictLookup = buildDistrictRecordLookup(chinaData);
  const gbaLookup = buildSupplementalLookup(
    readOptionalJson(GBA_DATA_FILE).mainlandData,
    "禧泰数据/中国房价行情",
    "区县住宅挂牌均价",
  );
  const jjjLookup = buildSupplementalLookup(
    readOptionalJson(JJJ_DATA_FILE).mainlandData,
    "禧泰数据/中国房价行情",
    "区县住宅挂牌均价",
  );
  const { publicRecord } = require("./scripts/lib/public-markets");

  return (city, name, feature) => {
    const province = feature?.properties?.province || city;
    const stats = publicRecord(province, city, name);
    if (stats) return stats;
    if (feature?.properties?.fallbackCityLevel) {
      return cityLookup(province, name) || cityLookup("", name);
    }

    const parentCity = cityLookup(province, city)
      || cityLookup(city, city)
      || cityLookup("", city);
    const alt = feature?.properties?.sourceName;
    const local = nationalDistrictLookup(city, name);
    const legacy = alt && alt !== name && nationalDistrictLookup(city, alt);
    // An old alias in a city directory must not hide a verified monthly series.
    const listing = (legacy?.period && (!local?.period || legacy.period > local.period) ? legacy : local || legacy) ||
      gbaLookup(city, name) || jjjLookup(city, name) ||
      (alt && (gbaLookup(city, alt) || jjjLookup(city, alt)));

    const district = byDistrict[districtKey(city, feature?.properties?.marketName || name)];
    const direct = withDistrictReference(listing, district, firstMonth, trends[listing?.trendKey]);
    if (direct) {
      // A city series can support the explicitly labelled historical fallback.
      // Do not manufacture district yields, income ratios, YoY or historical extremes.
      return { ...direct, trendKey: direct.trendKey || parentCity?.trendKey };
    }

    return parentCity ? {
      ...parentCity,
      alternate: undefined,
      quality: "城市住宅参考均价，用于区县底色",
      dataLevel: "city-inherited",
      inheritedCityAverage: true,
      supplemental: true,
    } : null;
  };
}

function buildProvinceDetailLayers(projection, data, market, trends, reuse) {
  const getRecord = createDetailRecordLookup(data, market, trends);
  return PROVINCES.map(([provinceName, provinceCode]) => {
    const id = `province-${provinceCode}`;
    const file = `${id}.json`;
    let payload;
    if (reuse) {
      payload = readOptionalJson(path.join(LAYER_DIR, file));
    } else {
      const { features, outlines } = loadProvinceDetailFeatures(provinceName, provinceCode);
      if (!features.length) return null;
      payload = createLayerPayload(id, features, outlines, projection, getRecord, DETAIL_TOLERANCE_BY_PROVINCE[provinceCode] ?? 0.085);
      writeDetailLayer(file, payload);
    }
    const activeRegs = payload.regions.filter(region => !region.underlaySeal);
    if (!activeRegs.length) return null;
    return {
      id,
      provinceName,
      file,
      bounds: payload.bounds,
      regions: activeRegs.length,
      names: activeRegs.flatMap(r => [r.name, r.alias].filter(Boolean).map(name => r.city.replace(/市$/, "") + name)).join("|"),
      priced: activeRegs.filter(region => region.price).length,
      inherited: activeRegs.filter(region => region.price && region.inherited).length,
      independent: activeRegs.filter(region => region.price && !region.inherited).length,
      supplemental: activeRegs.filter(region => region.price && !region.inherited && region.supplemental).length,
    };
  }).filter(Boolean);
}

function loadMarketView() {
  const data = require("./scripts/lib/public-markets").synchronizeMarkets(loadData());
  const trendSeries = readOptionalJson(path.join(ROOT, "data/china_city_trends.json")).trends || {};
  const snapshot = require("./scripts/lib/price-view").applyMonthly(data, trendSeries);
  return { data, trendSeries, snapshot };
}

function main() {
  const { data, trendSeries, snapshot } = loadMarketView();
  const streetPlatesMeta = readOptionalJson(STREET_PLATES_FILE);
  const fetchedAt = formatBeijingTime(snapshot.at || data.updatedAt);
  const features = loadChinaFeatures(ROOT);
  const outlines = loadChinaOutlines(ROOT);
  const projection = buildProjection(features, MAP_BOX);
  const cache = require("./scripts/lib/layer-cache").layerCache(ROOT, process.argv.includes("--reuse-layers"));
  const detailLayers = buildProvinceDetailLayers(projection, data, streetPlatesMeta, trendSeries, cache.reuse);
  let located;
  if (!cache.reuse) {
    require("./scripts/lib/places").buildPlaceIndex(ROOT, projection, streetPlatesMeta, detailLayers);
    located = require("./scripts/lib/home-anchors").buildHomeCenters(ROOT, projection, streetPlatesMeta, detailLayers);
    cache.save();
  }
  require("./scripts/lib/estate-places").buildEstatePlaces(ROOT, projection);
  const getRecord = createPriceLookup(data);
  const matched = features.filter(feature => getRecord(feature.properties.city, feature.properties.name)?.price).length;
  const detailRegionCount = detailLayers.reduce((sum, layer) => sum + layer.regions, 0);
  const detailIndependentCount = detailLayers.reduce((sum, layer) => sum + layer.independent, 0);
  const detailInheritedCount = detailLayers.reduce((sum, layer) => sum + layer.inherited, 0);
  const trendSeriesCount = Object.keys(trendSeries).length;
  const plateCount = Object.values(streetPlatesMeta.platesByDistrict || {}).reduce((s, d) => s + (d.plates?.length || 0), 0);
  const plateCities = new Set(Object.values(streetPlatesMeta.platesByDistrict || {}).filter(d => d.plates?.length).map(d => d.city)).size;
  const priceCities = new Set(Object.values(streetPlatesMeta.platesByDistrict || {}).filter(d => d.ranking || d.plates?.length).map(d => d.city)).size;
  const sampleDate = fetchedAt.slice(0, 10);
  const osm = readOptionalJson(path.join(ROOT, "data/osm/index.json"));

  const communitySamples = Object.values(readOptionalJson(path.join(ROOT, "data/china_community_names.json")))
    .reduce((n, names) => n + (names ? names.split("\n").length : 0), 0);
  const officialMonth = readOptionalJson(path.join(ROOT, "data/china_nbs.json")).months.at(-1).period;

  const { evaluateEstimates, estimateReport, prepareEstimates } = require("./scripts/evaluate-estimates");
  const { marketIndex } = require("./scripts/lib/home-coverage");
  const { evaluateMarkets, marketReport } = require("./scripts/evaluate-home-markets");
  const context = prepareEstimates({ projection, market: streetPlatesMeta, located });
  const estimateReportHtml = estimateReport(evaluateEstimates({ context }), marketReport(evaluateMarkets({ context })));
  const html = createInteractiveMap({
    estimateReportHtml,
    marketIndexHtml: marketIndex(),
    pageTitle: "中国房价地图 · 城市、区县与小区价格对比",
    title: "中国房价地图",
    subtitle: "对比全国城市、区县与小区的二手房参考价、估算租金和历史走势。按预算、通勤距离和周边配套选房。",
    updateLine: sampleDate,
    monthlyPeriod: snapshot.latest,
    pricePeriod: data.metadata?.mainlandPeriod?.replace(/（挂牌）$/, "").replace("~", "至"),
    retainedSources: Boolean(data.metadata?.pausedSources?.length),
    width: 1800,
    height: 1320,
    mapBox: MAP_BOX,
    colors: COLORS,
    breaks: BREAKS,
    pathSimplifyTolerance: 0.48,
    features,
    outlines,
    labelCenters: PROVINCE_LABEL_CENTERS,
    getRecord,
    maxScale: 2400,
    maxDetailLoadsPerPass: 6,
    showPresetButtons: true,
    viewPresets: VIEW_PRESETS,
    trendsUrl: "data/china_city_trends.json",
    streetPlatesUrl: "data/china_street_plates.json",
    detailSources: detailLayers.map(layer => ({
      id: layer.id,
      prov: layer.provinceName,
      names: layer.names,
      url: `data/layers/${layer.file}`,
      minScale: 2.8,
      labelScale: 4.4,
      bounds: layer.bounds,
    })),
    notesHtml: `
      <p>全国 ${features.length} 个城市级区域中，${matched} 个有住宅参考价。${detailRegionCount} 个细分区域中，${detailIndependentCount} 个有独立价格，${detailInheritedCount} 个沿用上级均价。月度序列共 ${trendSeriesCount} 条。</p>
      <p>优先采用核对过城市和统计期的聚汇月均价，共覆盖 ${snapshot.cities} 个城市和 ${snapshot.zones} 个区县。其他区域沿用可查的挂牌快照或补充值。月内数据仍可能修订。一二手价差取最近一期可比的同月样本。</p>
      <p>房天下区县或板块数据覆盖 ${priceCities} 城，其中 ${plateCities} 城有 ${plateCount} 个细分板块。站内可检索 ${communitySamples.toLocaleString("zh-CN")} 个城市内去重的小区名称。榜单按各页采集日标记，样本可能偏向热门小区。</p>
      <p>© OpenStreetMap 贡献者 · ${osm.timestamp.slice(0, 10)}。收录 ${osm.res.toLocaleString("zh-CN")} 个有名住宅轮廓、${osm.land.toLocaleString("zh-CN")} 个无价地块和 ${osm.building.toLocaleString("zh-CN")} 个独立住宅楼栋轮廓。周边有 ${(osm.pois - osm.kinds.place).toLocaleString("zh-CN")} 条设施与地物记录。空白处可能漏标。</p>
      <p>全国行情来源包括中国房价行情、聚汇数据、房天下等。港澳台按本地公开统计或登记样本折算人民币，详情可查原币与面积口径。灰色表示缺少该指标。国家统计局 70 城住宅销售价格指数更新至 ${officialMonth}，可在对应城市详情中查看。各来源的统计期和覆盖范围不同。</p>
    `,
  });

  fs.writeFileSync(OUT_HTML, html, "utf8");
  fs.writeFileSync(OUT_INDEX, html, "utf8");
  console.log(`Wrote ${path.relative(ROOT, OUT_HTML)} and ${path.relative(ROOT, OUT_INDEX)} (${matched}/${features.length} cities, ${detailIndependentCount}/${detailRegionCount} independent districts)`);
}

if (require.main === module) main();
module.exports = { MAP_BOX, loadMarketView, createDetailRecordLookup };
