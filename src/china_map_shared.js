const { wgs84ToGcj02Coord } = require("./xiaoqu_parser");
const { readGeoFeatures } = require("./simple_map_core");

const PROVINCES = [
  ["北京", "110000"], ["天津", "120000"], ["河北", "130000"], ["山西", "140000"], ["内蒙古", "150000"],
  ["辽宁", "210000"], ["吉林", "220000"], ["黑龙江", "230000"], ["上海", "310000"], ["江苏", "320000"],
  ["浙江", "330000"], ["安徽", "340000"], ["福建", "350000"], ["江西", "360000"], ["山东", "370000"],
  ["河南", "410000"], ["湖北", "420000"], ["湖南", "430000"], ["广东", "440000"], ["广西", "450000"],
  ["海南", "460000"], ["重庆", "500000"], ["四川", "510000"], ["贵州", "520000"], ["云南", "530000"],
  ["西藏", "540000"], ["陕西", "610000"], ["甘肃", "620000"], ["青海", "630000"], ["宁夏", "640000"],
  ["新疆", "650000"], ["台湾", "710000"], ["香港", "810000"], ["澳门", "820000"],
];

const MUNICIPALITIES = new Set(["110000", "120000", "310000", "500000", "710000", "810000", "820000"]);

const TOPIC_MAPS = [
  {
    id: "yangtze-delta",
    file: "yangtze-delta.html",
    title: "长三角房价地图",
    sideTitle: "长三角城市数据",
    caption: "上海、江苏、浙江、安徽城市级住宅参考价，有新房样本时在详情中并列参考。",
    provinces: ["上海", "江苏", "浙江", "安徽"],
    mapBox: { x: 100, y: 120, w: 1120, h: 1040 },
    notes: "长三角专题以城市及区县级渐进数据展示。",
  },
  {
    id: "chengyu",
    file: "chengyu.html",
    title: "成渝地区房价地图",
    sideTitle: "成渝城市数据",
    caption: "重庆、四川城市级住宅参考价，有新房样本时在详情中并列参考。",
    provinces: ["重庆", "四川"],
    mapBox: { x: 84, y: 116, w: 1160, h: 1040 },
    notes: "成渝专题支持城市与区县级渐进探索。",
  },
  {
    id: "middle-yangtze",
    file: "middle-yangtze.html",
    title: "长江中游房价地图",
    sideTitle: "长江中游城市数据",
    caption: "湖北、湖南、江西城市级住宅参考价，有新房样本时在详情中并列参考。",
    provinces: ["湖北", "湖南", "江西"],
    mapBox: { x: 84, y: 116, w: 1160, h: 1040 },
    notes: "长江中游专题适合快速比较武汉、长沙、南昌及周边城市。",
  },
  {
    id: "west-coast",
    file: "west-coast.html",
    title: "海峡西岸房价地图",
    sideTitle: "海峡西岸城市数据",
    caption: "福建及台湾住宅价格对比参考。",
    provinces: ["福建", "台湾"],
    mapBox: { x: 110, y: 106, w: 1060, h: 1060 },
    notes: "海峡西岸专题覆盖福建各市县及台湾20县市折算参考。",
  },
  {
    id: "shandong-peninsula",
    file: "shandong-peninsula.html",
    title: "山东半岛房价地图",
    sideTitle: "山东半岛城市数据",
    caption: "山东城市级住宅参考价，有新房样本时在详情中并列参考。",
    provinces: ["山东"],
    mapBox: { x: 90, y: 116, w: 1120, h: 1040 },
    notes: "山东半岛专题重点观察青岛、济南、烟台、威海等城市。",
  },
];

const ETHNIC_TOKENS = [
  "土家族", "苗族", "侗族", "布依族", "彝族", "回族", "哈尼族", "傣族", "景颇族", "傈僳族",
  "白族", "壮族", "朝鲜族", "藏族", "羌族", "蒙古族", "蒙古", "哈萨克族", "哈萨克", "柯尔克孜族", "柯尔克孜",
  "维吾尔族", "维吾尔", "塔吉克族", "塔吉克", "锡伯族", "锡伯", "裕固族", "保安族", "东乡族",
  "撒拉族", "水族", "仡佬族", "仫佬族", "毛南族", "瑶族", "畲族", "黎族", "纳西族",
  "阿昌族", "普米族", "怒族", "独龙族", "佤族", "拉祜族", "布朗族", "基诺族", "满族",
  "达斡尔族", "鄂伦春族", "鄂温克族", "各族",
];

const CITY_CANONICAL_ALIASES = {
  "巴州": "巴音郭楞",
  "巴音郭楞州": "巴音郭楞",
  "库尔勒": "巴音郭楞",
  "博州": "博尔塔拉",
  "博尔塔拉州": "博尔塔拉",
  "博乐": "博尔塔拉",
  "克州": "克孜勒苏",
  "克孜勒苏州": "克孜勒苏",
  "阿图什": "克孜勒苏",
  "伊犁州": "伊犁",
  "伊宁": "伊犁",
  "延边州": "延边",
  "延吉": "延边",
  "恩施州": "恩施",
  "湘西州": "湘西",
  "吉首": "湘西",
  "阿坝州": "阿坝",
  "甘孜州": "甘孜",
  "凉山州": "凉山",
  "西昌": "凉山",
  "黔东南州": "黔东南",
  "凯里": "黔东南",
  "黔南州": "黔南",
  "都匀": "黔南",
  "黔西南州": "黔西南",
  "兴义": "黔西南",
  "楚雄州": "楚雄",
  "红河州": "红河",
  "蒙自": "红河",
  "文山州": "文山",
  "西双版纳州": "西双版纳",
  "版纳": "西双版纳",
  "景洪": "西双版纳",
  "大理州": "大理",
  "德宏州": "德宏",
  "芒": "德宏",
  "怒江州": "怒江",
  "迪庆州": "迪庆",
  "香格里拉": "迪庆",
  "临夏州": "临夏",
  "甘南州": "甘南",
  "海北州": "海北",
  "黄南州": "黄南",
  "海南州": "海南藏族",
  "海南藏族自治州": "海南藏族",
  "果洛州": "果洛",
  "玉树州": "玉树",
  "海西州": "海西",
  "格尔木": "海西",
  "神农架林区": "神农架",
  "大兴安岭地区": "大兴安岭",
  "襄樊": "襄阳",
};

const AREA_CANONICAL_ALIASES = {
  "浦东": "浦东新",
  "浦东新区": "浦东新",
  "滨海": "滨海新",
  "滨海新区": "滨海新",
  "浑南新区": "浑南",
  "沈北新区": "沈北新",
  "金普新区": "金州",
  "长乐县": "长乐",
  "崇明县": "崇明",
  "横县": "横州",
  "奉化市": "奉化",
  "临安市": "临安",
  "富阳市": "富阳",
  "章丘市": "章丘",
  "济阳县": "济阳",
  "胶南市": "黄岛",
  "即墨市": "即墨",
  "蓬莱市": "蓬莱",
  "江都市": "江都",
  "吴江市": "吴江",
  "溧水县": "溧水",
  "高淳县": "高淳",
  "赣榆县": "赣榆",
  "金坛市": "金坛",
  "海门市": "海门",
  "大丰市": "大丰",
  "铜山县": "铜山",
  "怀仁县": "怀仁",
  "任县": "任泽",
  "南和县": "南和",
  "邢台县": "信都",
  "肥乡县": "肥乡",
  "永年县": "永年",
  "抚宁县": "抚宁",
  "丰南区": "丰南",
  "滦县": "滦州",
  "藁城市": "藁城",
  "鹿泉市": "鹿泉",
  "栾城县": "栾城",
  "满城县": "满城",
  "清苑县": "清苑",
  "徐水县": "徐水",
  "路氹填海区": "路凼填海",
  "路凼填海区": "路凼填海",
  "圣安多尼堂区": "花王堂",
  "花王堂区": "花王堂",
};

function wgs84ToGcj02([lon, lat]) {
  return wgs84ToGcj02Coord(lon, lat);
}

function transformGeometryToGcj02(geometry) {
  if (!geometry || !geometry.coordinates) return geometry;
  const mapCoords = coords => (typeof coords[0] === "number" ? wgs84ToGcj02(coords) : coords.map(mapCoords));
  return { ...geometry, coordinates: mapCoords(geometry.coordinates) };
}

function normalizeProvince(name) {
  return String(name || "")
    .trim()
    .replace(/特别行政区$/, "")
    .replace(/维吾尔自治区$/, "")
    .replace(/壮族自治区$/, "")
    .replace(/回族自治区$/, "")
    .replace(/自治区$/, "")
    .replace(/[省市]$/, "");
}

function stripEthnicSuffix(raw, suffixRe) {
  let value = raw;
  if (suffixRe.test(value)) {
    let cutAt = -1;
    for (const token of ETHNIC_TOKENS) {
      const index = value.indexOf(token);
      if (index > 0 && (cutAt < 0 || index < cutAt)) cutAt = index;
    }
    if (cutAt > 0) value = value.slice(0, cutAt);
    value = value.replace(suffixRe, "");
  }
  return value;
}

function normalizeCity(name) {
  const raw = String(name || "").trim();
  if (!raw) return "";
  if (CITY_CANONICAL_ALIASES[raw]) return CITY_CANONICAL_ALIASES[raw];
  if (raw === "海南州" || raw === "海南藏族自治州") return "海南藏族";

  let value = raw
    .replace(/特别行政区$/, "")
    .replace(/市辖区$/, "")
    .replace(/林区$/, "")
    .replace(/地区$/, "");

  value = stripEthnicSuffix(value, /(自治州|自治县|自治旗)$/);
  if (CITY_CANONICAL_ALIASES[value]) return CITY_CANONICAL_ALIASES[value];

  if (value.length > 2) {
    value = value.replace(/(盟|州|省|市|县|区)$/, "");
  }
  return CITY_CANONICAL_ALIASES[value] || value;
}

function normalizeArea(name) {
  const raw = String(name || "").trim();
  if (!raw) return "";
  // Adjacent county and county-level city share the same stem and parent.
  if (/^(临夏|和田|伊宁)[市县]$/.test(raw)) return raw;
  if (AREA_CANONICAL_ALIASES[raw]) return AREA_CANONICAL_ALIASES[raw];

  let value = raw
    .replace(/特别行政区$/, "")
    .replace(/市辖区$/, "");

  value = stripEthnicSuffix(value, /(自治县|自治旗|民族乡)$/);
  if (AREA_CANONICAL_ALIASES[value]) return AREA_CANONICAL_ALIASES[value];

  if (value.length > 2 && !/(新区|矿区|林区|特区|堂区|填海区|开发区)$/.test(value)) {
    value = value.replace(/[市县区旗镇乡]$/, "");
  } else if (/(新区|堂区|填海区)$/.test(value)) {
    value = value.replace(/区$/, "");
  }
  return AREA_CANONICAL_ALIASES[value] || value;
}

const DEFAULT_NEW_TO_RESALE_RATIO = 1;

function validPrice(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : null;
}

function validFloat(value, decimals = 2) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Number(parsed.toFixed(decimals)) : null;
}

function clampEstimateRatio(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_NEW_TO_RESALE_RATIO;
  return Math.max(0.45, Math.min(2.2, parsed));
}

function inferMarketKind(record = {}) {
  const text = `${record.priceType || ""} ${record.source || ""} ${record.quality || ""}`.toLowerCase();
  if (/new|新房|新盘|新楼盘/.test(text) && !/二手/.test(text)) return "new";
  if (/resale|second|二手|挂牌/.test(text)) return "resale";
  return "resale";
}

function hasEstimateEvidence(record = {}, basis = "", ratio = DEFAULT_NEW_TO_RESALE_RATIO) {
  if (record.hasEstimateRatio) return true;
  if (record.estimateSampleCount > 0) return true;
  const text = String(record.estimateBasis || basis || "");
  return Boolean(text && !text.includes("暂无") && !text.includes("1:1")) && ratio !== DEFAULT_NEW_TO_RESALE_RATIO;
}

function comparableRecord(record = {}, ratio = DEFAULT_NEW_TO_RESALE_RATIO, basis = "") {
  const estimateRatio = clampEstimateRatio(ratio);
  const canEstimateNewFromResale = !record.stat && hasEstimateEvidence(record, basis, estimateRatio);
  const basePrice = validPrice(record.price);
  const inferredKind = inferMarketKind(record);
  let newPrice = validPrice(record.newPrice);
  let resalePrice = validPrice(record.resalePrice);
  let newPriceEstimated = Boolean(record.newPriceEstimated);
  let resalePriceEstimated = Boolean(record.resalePriceEstimated);
  const newSource = record.newSource || (!record.newPriceEstimated && inferredKind === "new" ? record.source : "");
  const newQuality = record.newQuality || (!record.newPriceEstimated && inferredKind === "new" ? record.quality : "");
  const resaleSource = record.resaleSource || (!record.resalePriceEstimated && inferredKind === "resale" ? record.source : "");
  const resaleQuality = record.resaleQuality || (!record.resalePriceEstimated && inferredKind === "resale" ? record.quality : "");

  if (!newPrice && basePrice && inferredKind === "new") {
    newPrice = basePrice;
    newPriceEstimated = false;
  }
  if (!resalePrice && basePrice && inferredKind === "resale") {
    resalePrice = basePrice;
    resalePriceEstimated = false;
  }
  if (!newPrice && resalePrice && canEstimateNewFromResale) {
    newPrice = Math.round(resalePrice * estimateRatio);
    newPriceEstimated = true;
  }
  if (!resalePrice && newPrice) {
    resalePrice = Math.round(newPrice / estimateRatio);
    resalePriceEstimated = true;
  }

  const priceType = resalePrice
    ? (resalePriceEstimated ? "resale-estimated" : "resale")
    : newPrice
      ? (newPriceEstimated ? "new-estimated" : "new")
      : "";
  const price = resalePrice || newPrice || basePrice || null;
  const primaryIsResale = Boolean(resalePrice);
  const source = primaryIsResale ? (resaleSource || record.source || "") : (newSource || record.source || "");
  const quality = primaryIsResale ? (resaleQuality || record.quality || "") : (newQuality || record.quality || "");
  const mom = primaryIsResale ? (record.resaleMom || record.mom || "--%") : (record.newMom || record.mom || "--%");
  const yoy = primaryIsResale ? (record.resaleYoy || record.yoy || "") : (record.newYoy || record.yoy || "");
  const estimateUsed = Boolean(newPriceEstimated || resalePriceEstimated || priceType.includes("estimated"));

  const peakPrice = validPrice(record.peakPrice);
  const troughPrice = validPrice(record.troughPrice);
  const drawdownPct = peakPrice && price && peakPrice >= price
    ? Number((((price - peakPrice) / peakPrice) * 100).toFixed(1))
    : (Number.isFinite(Number(record.drawdownPct)) ? Number(record.drawdownPct) : null);

  return {
    ...record,
    price,
    mom,
    yoy: yoy || undefined,
    newMom: record.newMom || undefined,
    newYoy: record.newYoy || undefined,
    source,
    quality,
    priceType,
    newPrice,
    resalePrice,
    newPriceEstimated,
    resalePriceEstimated,
    rentYield: validFloat(record.rentYield, 2) || undefined,
    priceToIncome: validFloat(record.priceToIncome, 1) || undefined,
    priceToWage: validFloat(record.priceToWage, 1) || undefined,
    peakPrice: peakPrice || undefined,
    peakDate: record.peakDate || undefined,
    troughPrice: troughPrice || undefined,
    troughDate: record.troughDate || undefined,
    drawdownPct: drawdownPct !== null ? drawdownPct : undefined,
    trendKey: record.trendKey || undefined,
    estimateRatio: estimateUsed ? Number(estimateRatio.toFixed(3)) : undefined,
    hasEstimateRatio: estimateUsed && (canEstimateNewFromResale || Boolean(record.hasEstimateRatio)),
    estimateBasis: estimateUsed
      ? (record.estimateBasis || basis || (estimateRatio === 1
        ? "暂无同区新房与二手配对样本，按 1:1 近似估算"
        : "按同城或同省新房/二手房价比例估算"))
      : undefined,
    newSource,
    newQuality,
    resaleSource,
    resaleQuality,
  };
}

function specsForProvinces(provinceNames = PROVINCES.map(([name]) => name)) {
  const wanted = new Set(provinceNames.map(normalizeProvince));
  return PROVINCES.filter(([name]) => wanted.has(normalizeProvince(name))).map(([name, code]) => ({
    city: name,
    file: `data/geo/china/datav_${code}${MUNICIPALITIES.has(code) ? "" : "_full"}.json`,
  }));
}

function outlineSpecsForProvinces(provinceNames = PROVINCES.map(([name]) => name)) {
  const wanted = new Set(provinceNames.map(normalizeProvince));
  return PROVINCES.filter(([name]) => wanted.has(normalizeProvince(name))).map(([name, code]) => ({
    city: name,
    file: `data/geo/china/datav_${code}.json`,
  }));
}

function loadChinaFeatures(root, provinceNames) {
  return readGeoFeatures(root, specsForProvinces(provinceNames));
}

function loadChinaOutlines(root, provinceNames) {
  return readGeoFeatures(root, outlineSpecsForProvinces(provinceNames));
}

function createPriceLookup(data) {
  const byProvinceAndCity = new Map();
  const byCity = new Map();
  const duplicateCities = new Set();
  const cityRecords = data.cityRecords || {};

  const registerRecord = (province, city, record) => {
    const provinceKey = normalizeProvince(province);
    const cityKey = normalizeCity(city);
    if (!cityKey) return;
    byProvinceAndCity.set(`${provinceKey}|${cityKey}`, record);
    if (byCity.has(cityKey) && byCity.get(cityKey) !== record) duplicateCities.add(cityKey);
    else byCity.set(cityKey, record);
  };

  for (const row of data.cityData || []) {
    const stored = cityRecords[`${row.province}|${row.city}`] || cityRecords[row.city];
    const record = comparableRecord(stored || {
      price: row.price,
      mom: row.mom,
      yoy: row.yoy,
      source: row.source || "禧泰数据/中国房价行情",
      quality: row.quality || "城市住宅挂牌均价",
      resalePrice: row.price,
      resaleMom: row.mom,
      resaleYoy: row.yoy,
      resaleSource: row.source || "禧泰数据/中国房价行情",
      resaleQuality: row.quality || "城市住宅挂牌均价",
      newPrice: row.newPrice || null,
      dataLevel: "city",
      slug: row.slug,
    }, stored?.estimateRatio || data.metadata?.newToResaleRatio || DEFAULT_NEW_TO_RESALE_RATIO);
    if (row.slug) record.slug = row.slug;
    registerRecord(row.province, row.city, record);
  }

  for (const [key, raw] of Object.entries(cityRecords)) {
    const province = raw.province || (key.includes("|") ? key.split("|")[0] : "");
    const city = key.includes("|") ? key.split("|").pop() : key;
    const provinceKey = normalizeProvince(province);
    const cityKey = normalizeCity(city);
    if (provinceKey && cityKey && !byProvinceAndCity.has(`${provinceKey}|${cityKey}`)) {
      registerRecord(province, city, comparableRecord(raw, raw.estimateRatio || data.metadata?.newToResaleRatio || DEFAULT_NEW_TO_RESALE_RATIO));
    }
  }

  for (const [key, record] of Object.entries(data.newOnly || {})) {
    const [province, city] = key.split("|");
    if (!byProvinceAndCity.has(key) && record.price == null && record.newPrice) registerRecord(province, city, record);
  }
  return (province, city) => {
    const provinceKey = normalizeProvince(province);
    const cityKey = normalizeCity(city);
    return byProvinceAndCity.get(`${provinceKey}|${cityKey}`)
      || (!duplicateCities.has(cityKey) ? byCity.get(cityKey) : null)
      || null;
  };
}

module.exports = {
  PROVINCES,
  MUNICIPALITIES,
  TOPIC_MAPS,
  wgs84ToGcj02,
  transformGeometryToGcj02,
  normalizeProvince,
  normalizeCity,
  normalizeArea,
  comparableRecord,
  clampEstimateRatio,
  loadChinaFeatures,
  loadChinaOutlines,
  createPriceLookup,
};
