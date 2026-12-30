const fs = require("fs");
const path = require("path");
const outputDir = process.argv[2] ? path.resolve(process.argv[2]) : __dirname;
const OUT_SVG = path.join(outputDir, "gba_house_price_map_2026_04.svg");
const OUT_HTML = path.join(outputDir, "gba_house_price_map_2026_04.html");

const { readOsmTownBoundaries } = require("./src/town_boundaries");
const geoRoot = path.join(__dirname, "data", "geo");
const cities = {
  广州: "440100", 深圳: "440300", 珠海: "440400", 佛山: "440600", 江门: "440700",
  肇庆: "441200", 惠州: "441300", 东莞: "441900", 中山: "442000", 香港: "810000", 澳门: "820000",
};

const cityCenters = {
  广州: [113.2644, 23.1291],
  深圳: [114.0579, 22.5431],
  珠海: [113.5767, 22.2707],
  佛山: [113.1214, 23.0215],
  惠州: [114.4168, 23.1115],
  东莞: [113.7518, 23.0207],
  中山: [113.3926, 22.5176],
  江门: [113.0819, 22.5787],
  肇庆: [112.4653, 23.0472],
  香港: [114.1694, 22.3193],
  澳门: [113.5439, 22.1987],
};

let mainlandData = {
  "广州|天河区": [62053, "+4.30%"], "广州|越秀区": [55882, "+4.29%"], "广州|海珠区": [41259, "+4.83%"],
  "广州|荔湾区": [35713, "-1.67%"], "广州|白云区": [32002, "-1.87%"], "广州|黄埔区": [31264, "+9.78%"],
  "广州|番禺区": [29220, "-1.19%"], "广州|南沙区": [18205, "+0.40%"], "广州|花都区": [15870, "-0.95%"],
  "广州|增城区": [13287, "+4.66%"], "广州|从化区": [9776, "+5.59%"],
  "深圳|南山区": [108191, "-0.81%"], "深圳|福田区": [96710, "+10.47%"], "深圳|宝安区": [66369, "+9.71%"],
  "深圳|龙华区": [59458, "-2.43%"], "深圳|罗湖区": [52939, "-1.30%"], "深圳|盐田区": [51840, "-1.38%"],
  "深圳|龙岗区": [41424, "+2.10%"], "深圳|光明区": [36946, "+1.94%"], "深圳|坪山区": [27633, "+10.63%"],
  "珠海|香洲区": [23937, "+2.47%"], "珠海|金湾区": [11704, "-5.40%"], "珠海|斗门区": [8941, "-0.55%"],
  "佛山|南海区": [15812, "+1.75%"], "佛山|禅城区": [14197, "-7.26%"], "佛山|顺德区": [10961, "-2.68%"],
  "佛山|三水区": [7557, "+1.44%"], "佛山|高明区": [7097, "-2.19%"],
  "惠州|惠东县": [11813, "+34.10%"], "惠州|惠城区": [9219, "-7.14%"], "惠州|惠阳区": [8307, "+12.57%"],
  "惠州|博罗县": [5879, "-0.41%"],
  "江门|新会区": [7814, "+3.58%"], "江门|蓬江区": [7275, "-0.78%"], "江门|江海区": [7098, "+4.43%"],
  "江门|鹤山市": [6589, "-4.33%"], "江门|台山市": [5201, "-2.80%"], "江门|开平市": [5092, "-5.07%"],
  "肇庆|端州区": [7745, "-1.72%"], "肇庆|四会市": [5426, "-4.50%"],
  "东莞|东莞市": [19421, "-2.49%"], "中山|中山市": [8479, "-1.77%"],
  "东莞|南城区": [25803, "+12.08%"], "东莞|大朗镇": [25578, "+5.50%"], "东莞|塘厦镇": [25305, "-0.63%"],
  "东莞|东城区": [24491, "-1.00%"], "东莞|寮步镇": [23097, "+0.08%"], "东莞|厚街镇": [22848, "-6.50%"],
  "东莞|大岭山镇": [22578, "-1.57%"], "东莞|长安镇": [22481, "-9.06%"], "东莞|虎门镇": [19514, "+6.64%"],
  "东莞|万江区": [19072, "-3.68%"], "东莞|樟木头镇": [17649, "+4.46%"], "东莞|清溪镇": [16589, "-5.05%"],
  "东莞|石碣镇": [15675, "-0.16%"], "东莞|沙田镇": [15190, "-0.27%"], "东莞|凤岗镇": [14436, "-2.34%"],
  "东莞|常平镇": [13655, "+8.59%"], "东莞|黄江镇": [12772, "+19.99%"], "东莞|横沥镇": [11737, "+2.44%"],
  "东莞|桥头镇": [11472, "+5.71%"],
  "中山|东区": [11643, "+3.58%"], "中山|南朗镇": [11386, "-3.18%"], "中山|西区": [9023, "+0.05%"],
  "中山|石岐区": [8983, "-4.39%"], "中山|坦洲镇": [8687, "+0.35%"], "中山|火炬开发区": [8611, "+2.53%"],
  "中山|南区": [8187, "+4.20%"], "中山|沙溪镇": [8169, "-8.88%"], "中山|三乡镇": [8097, "-2.80%"],
  "中山|东凤镇": [7819, "-1.71%"], "中山|港口镇": [7623, "-4.15%"], "中山|东升镇": [7142, "+1.49%"],
  "中山|横栏镇": [6797, "-2.44%"], "中山|板芙镇": [6063, "+1.03%"], "中山|三角镇": [5747, "-1.66%"],
};

let cityStats = [
  ["深圳", 70736, "+3.55%"], ["广州", 38612, "+6.04%"], ["珠海", 20138, "+3.50%"],
  ["东莞", 19421, "-2.49%"], ["佛山", 12828, "+0.71%"], ["中山", 8479, "-1.77%"],
  ["惠州", 8297, "+4.12%"], ["江门", 6984, "+0.94%"], ["肇庆", 6799, "+2.35%"],
];

let hkStats = [
  ["港岛", "159.72", "+3.03%", "1,359宗"],
  ["九龙", "154.74", "+1.80%", "3,710宗"],
  ["新界东", "171.06", "+1.11%", "1,187宗"],
  ["新界西", "140.35", "+0.62%", "1,246宗"],
];

let macauStats = [
  ["住宅楼价指数", "188.9", "按季 -1.5%"],
  ["现货住宅指数", "201.2", "按季 -1.7%"],
  ["住宅楼花指数", "240.3", "按季 +0.6%"],
];

function formatBeijingTime(value) {
  const date = value ? new Date(value) : new Date();
  const parts = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date).reduce((acc, part) => {
    acc[part.type] = part.value;
    return acc;
  }, {});
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute} 北京时间`;
}

function loadWeeklyData() {
  const metadata = {
    mainlandPeriod: "2026年4月挂牌",
    fetchedAt: null,
    hkPeriod: "2026-05-08",
    macauPeriod: "2026年第一季",
    source: "内置静态数据",
  };
  const dataPath = path.join(__dirname, "data", "gba_house_prices.json");
  if (!fs.existsSync(dataPath)) return metadata;
  try {
    const weekly = JSON.parse(fs.readFileSync(dataPath, "utf8"));
    if (weekly.mainlandData) mainlandData = { ...mainlandData, ...weekly.mainlandData };
    if (Array.isArray(weekly.cityStats) && weekly.cityStats.length) cityStats = weekly.cityStats;
    if (Array.isArray(weekly.hkStats) && weekly.hkStats.length) hkStats = weekly.hkStats;
    if (Array.isArray(weekly.macauStats) && weekly.macauStats.length) macauStats = weekly.macauStats;
    return {
      ...metadata, ...weekly.metadata,
      fetchedAt: weekly.fetchedAt || weekly.updatedAt || metadata.fetchedAt,
      hkPeriod: weekly.hkStats?.length && weekly.metadata?.hkPeriod || metadata.hkPeriod,
      macauPeriod: weekly.macauStats?.length && weekly.metadata?.macauPeriod || metadata.macauPeriod,
    };
  } catch (error) {
    console.warn(`Could not load weekly data override: ${error.message}`);
    return metadata;
  }
}

const dataMetadata = loadWeeklyData();
const mainlandPeriodText = dataMetadata.mainlandPeriod || "2026年4月挂牌";
const fetchedAtText = dataMetadata.fetchedAt ? formatBeijingTime(dataMetadata.fetchedAt) : "手动整理";
const hkPeriodText = dataMetadata.hkPeriod || "历史快照";
const macauPeriodText = dataMetadata.macauPeriod || "历史快照";

const supplementalData = {
  "香港|中西区": { price: 148000, mom: "估算", source: "香港差估署/RVD + Centadata", quality: "私人住宅均价折算", note: "RVD 2026-03分区与面积类别均价按 1 HKD≈0.92 RMB 粗略折算，Centadata分区指数用于区域差异校准" },
  "香港|湾仔区": { price: 145000, mom: "估算", source: "香港差估署/RVD + Centadata", quality: "私人住宅均价折算", note: "RVD 2026-03港岛均价折算，按区域强弱微调" },
  "香港|东区": { price: 135000, mom: "估算", source: "香港差估署/RVD + Centadata", quality: "私人住宅均价折算", note: "RVD 2026-03港岛均价折算，按区域强弱微调" },
  "香港|南区": { price: 138000, mom: "估算", source: "香港差估署/RVD + Centadata", quality: "私人住宅均价折算", note: "RVD 2026-03港岛均价折算，按区域强弱微调" },
  "香港|油尖旺区": { price: 140000, mom: "估算", source: "香港差估署/RVD + Centadata", quality: "私人住宅均价折算", note: "RVD 2026-03九龙均价折算，按区域强弱微调" },
  "香港|九龙城区": { price: 136000, mom: "估算", source: "香港差估署/RVD + Centadata", quality: "私人住宅均价折算", note: "RVD 2026-03九龙均价折算，按区域强弱微调" },
  "香港|深水埗区": { price: 124000, mom: "估算", source: "香港差估署/RVD + Centadata", quality: "私人住宅均价折算", note: "RVD 2026-03九龙均价折算，按区域强弱微调" },
  "香港|黄大仙区": { price: 122000, mom: "估算", source: "香港差估署/RVD + Centadata", quality: "私人住宅均价折算", note: "RVD 2026-03九龙均价折算，按区域强弱微调" },
  "香港|观塘区": { price: 126000, mom: "估算", source: "香港差估署/RVD + Centadata", quality: "私人住宅均价折算", note: "RVD 2026-03九龙均价折算，按区域强弱微调" },
  "香港|荃湾区": { price: 105000, mom: "估算", source: "香港差估署/RVD + Centadata", quality: "私人住宅均价折算", note: "RVD 2026-03新界均价折算，按区域强弱微调" },
  "香港|屯门区": { price: 92000, mom: "估算", source: "香港差估署/RVD + Centadata", quality: "私人住宅均价折算", note: "RVD 2026-03新界西均价折算，按区域强弱微调" },
  "香港|元朗区": { price: 93000, mom: "估算", source: "香港差估署/RVD + Centadata", quality: "私人住宅均价折算", note: "RVD 2026-03新界西均价折算，按区域强弱微调" },
  "香港|葵青区": { price: 98000, mom: "估算", source: "香港差估署/RVD + Centadata", quality: "私人住宅均价折算", note: "RVD 2026-03新界西均价折算，按区域强弱微调" },
  "香港|离岛区": { price: 85000, mom: "估算", source: "香港差估署/RVD + Centadata", quality: "私人住宅均价折算", note: "RVD 2026-03新界西均价折算，按区域强弱微调" },
  "香港|北区": { price: 105000, mom: "估算", source: "香港差估署/RVD + Centadata", quality: "私人住宅均价折算", note: "RVD 2026-03新界东均价折算，按区域强弱微调" },
  "香港|大埔区": { price: 116000, mom: "估算", source: "香港差估署/RVD + Centadata", quality: "私人住宅均价折算", note: "RVD 2026-03新界东均价折算，按区域强弱微调" },
  "香港|沙田区": { price: 121000, mom: "估算", source: "香港差估署/RVD + Centadata", quality: "私人住宅均价折算", note: "RVD 2026-03新界东均价折算，按区域强弱微调" },
  "香港|西贡区": { price: 125000, mom: "估算", source: "香港差估署/RVD + Centadata", quality: "私人住宅均价折算", note: "RVD 2026-03新界东均价折算，按区域强弱微调" },
  "澳门|花地玛堂区": { price: 59000, mom: "-1.5%", source: "澳门统计暨普查局", quality: "住宅楼价指数折算", note: "澳门2026Q1住宅楼价指数，半岛/路氹指数用于区域差异校准" },
  "澳门|花王堂区": { price: 60000, mom: "-1.5%", source: "澳门统计暨普查局", quality: "住宅楼价指数折算", note: "澳门2026Q1住宅楼价指数，半岛/路氹指数用于区域差异校准" },
  "澳门|望德堂区": { price: 62000, mom: "-1.5%", source: "澳门统计暨普查局", quality: "住宅楼价指数折算", note: "澳门2026Q1住宅楼价指数，半岛/路氹指数用于区域差异校准" },
  "澳门|风顺堂区": { price: 65000, mom: "-1.5%", source: "澳门统计暨普查局", quality: "住宅楼价指数折算", note: "澳门2026Q1住宅楼价指数，半岛/路氹指数用于区域差异校准" },
  "澳门|大堂区": { price: 66000, mom: "-1.5%", source: "澳门统计暨普查局", quality: "住宅楼价指数折算", note: "澳门2026Q1住宅楼价指数，半岛/路氹指数用于区域差异校准" },
  "澳门|嘉模堂区": { price: 69000, mom: "-2.3%", source: "澳门统计暨普查局", quality: "住宅楼价指数折算", note: "澳门2026Q1住宅楼价指数，半岛/路氹指数用于区域差异校准" },
  "澳门|路凼填海区": { price: 72000, mom: "-2.3%", source: "澳门统计暨普查局", quality: "住宅楼价指数折算", note: "澳门2026Q1住宅楼价指数，半岛/路氹指数用于区域差异校准" },
  "澳门|圣方济各堂区": { price: 64000, mom: "-2.3%", source: "澳门统计暨普查局", quality: "住宅楼价指数折算", note: "澳门2026Q1住宅楼价指数，半岛/路氹指数用于区域差异校准" },
  "中山|小榄镇": { price: 7900, mom: "-0.89%", source: "房天下查房价", quality: "二手房参考均价", note: "2026-05二手房参考均价；与主数据来源不同，用※标记" },
  "中山|古镇镇": { price: 7819, mom: "-0.86%", source: "房天下查房价", quality: "二手房参考均价", note: "2026-05二手房参考均价；与主数据来源不同，用※标记" },
  "中山|南头镇": { price: 7121, mom: "-0.75%", source: "房天下查房价", quality: "二手房参考均价", note: "2026-05二手房参考均价；与主数据来源不同，用※标记" },
  "中山|黄圃镇": { price: 6087, mom: "-0.67%", source: "房天下查房价", quality: "二手房参考均价", note: "2026-05二手房参考均价；与主数据来源不同，用※标记" },
  "中山|民众镇": { price: 6284, mom: "+0.16%", source: "房天下查房价", quality: "二手房参考均价", note: "2026-05二手房参考均价；与主数据来源不同，用※标记" },
  "中山|民众街道": { price: 6284, mom: "+0.16%", source: "房天下查房价", quality: "二手房参考均价", note: "沿用民众镇页面口径，匹配现行街道边界" },
  "中山|阜沙镇": { price: 6017, mom: "-0.74%", source: "房天下查房价", quality: "二手房参考均价", note: "2026-05二手房参考均价；与主数据来源不同，用※标记" },
  "中山|大涌镇": { price: 5637, mom: "-0.67%", source: "房天下查房价", quality: "二手房参考均价", note: "2026-05二手房参考均价；与主数据来源不同，用※标记" },
  "中山|神湾镇": { price: 5869, mom: "+0.63%", source: "房天下查房价", quality: "二手房参考均价", note: "2026-05二手房参考均价；与主数据来源不同，用※标记" },
  "中山|五桂山街道": { price: 11720, mom: "-0.98%", source: "房天下查房价", quality: "二手房参考均价", note: "2026-04二手房参考均价；房天下仍使用五桂山镇名称，匹配街道边界" },
  "东莞|松山湖园区": { price: 38600, mom: "+1.35%", source: "公开挂牌与新盘汇总", quality: "高新区住宅均价", note: "松山湖园区公开住宅挂牌均价" },
  "东莞|东莞生态园": { price: 17200, mom: "-0.45%", source: "公开挂牌汇总", quality: "园区住宅均价", note: "生态园片区住宅参考均价" },
};

function getPriceRecord(city, name) {
  const key = `${city}|${name}`;
  const primary = mainlandData[key];
  if (primary) {
    return {
      price: primary[0],
      mom: primary[1],
      source: "禧泰数据/中国房价行情",
      quality: "住宅挂牌均价",
      note: mainlandPeriodText,
      supplemental: false,
    };
  }
  const extra = supplementalData[key];
  if (!extra) return null;
  return { ...extra, supplemental: true };
}

function allPriceEntries() {
  const keys = new Set([...Object.keys(mainlandData), ...Object.keys(supplementalData)]);
  return [...keys]
    .map(key => {
      const [city, name] = key.split("|");
      const record = getPriceRecord(city, name);
      return record ? [key, record] : null;
    })
    .filter(Boolean);
}

function sourceMark(record) {
  return record?.supplemental ? "※" : "";
}

const W = 1800;
const H = 1320;
const mapBox = { x: 58, y: 168, w: 1100, h: 794 };
const breaks = [0, 8000, 12000, 18000, 30000, 50000, 80000, 120000, 180000];
const { priceColors: colors } = require("./src/atlas_math");

function legendLabel(index) {
  if (index === 0) return `<${fmtWanNumber(breaks[1])}万`;
  if (index === colors.length - 1) return `${fmtWanNumber(breaks[index])}万+`;
  return `${fmtWanNumber(breaks[index])}-${fmtWanNumber(breaks[index + 1])}万`;
}

function polygonBbox(poly) {
  const coords = poly.flat(1);
  const lons = coords.map(pt => pt[0]);
  const lats = coords.map(pt => pt[1]);
  return {
    minLon: Math.min(...lons),
    maxLon: Math.max(...lons),
    minLat: Math.min(...lats),
    maxLat: Math.max(...lats),
  };
}

function polygonGroupCenter(polygons) {
  const coords = polygons.flat(2);
  const lons = coords.map(pt => pt[0]);
  const lats = coords.map(pt => pt[1]);
  return [(Math.min(...lons) + Math.max(...lons)) / 2, (Math.min(...lats) + Math.max(...lats)) / 2];
}

function splitShenzhenFunctionalAreas(feature) {
  if (feature.properties.name !== "龙岗区" || feature.geometry.type !== "MultiPolygon") return [feature];
  const longgang = [];
  const dapeng = [];
  for (const poly of feature.geometry.coordinates) {
    const bbox = polygonBbox(poly);
    if (bbox.maxLon > 114.42 && bbox.minLat < 22.56) dapeng.push(poly);
    else longgang.push(poly);
  }
  if (!longgang.length || !dapeng.length) return [feature];
  return [
    {
      ...feature,
      properties: { ...feature.properties, center: polygonGroupCenter(longgang) },
      geometry: { type: "MultiPolygon", coordinates: longgang },
    },
    {
      ...feature,
      properties: { ...feature.properties, name: "大鹏新区", sourceName: "龙岗区", level: "functional", showName: true, center: polygonGroupCenter(dapeng) },
      geometry: { type: "MultiPolygon", coordinates: dapeng },
    },
  ];
}

function featuresFrom(area, code, full) {
  const file = path.join(geoRoot, area, `datav_${code}${full ? "_full" : ""}.json`);
  const geo = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!geo.features?.length) throw new Error("空的边界文件 " + file);
  return geo.features;
}

function loadBayArea() {
  const guangdong = featuresFrom("china", "440000", true);
  const features = [], outlines = [];
  for (const [city, code] of Object.entries(cities)) {
    const sar = code.startsWith("8");
    const outline = sar ? featuresFrom("china", code, false) : guangdong.filter(f => String(f.properties.adcode) === code);
    if (!outline.length) throw new Error("缺少城市边界 " + city);
    for (const f of outline) outlines.push({ ...f, properties: { ...f.properties, city, name: city } });
    if (city === "东莞" || city === "中山") {
      const file = city === "东莞" ? "osm_dongguan_boundaries.json" : "osm_zhongshan_boundaries.json";
      const towns = readOsmTownBoundaries(city, file, true);
      if (!towns.length) throw new Error("缺少镇街边界 " + city);
      features.push(...towns);
      continue;
    }
    for (const f of featuresFrom(sar ? "china" : "city", code, true)) {
      f.properties.city = city;
      features.push(...(city === "深圳" ? splitShenzhenFunctionalAreas(f) : [f]));
    }
  }
  return { features, outlines };
}

function cleanAdminName(name) {
  return name
    .replace(/街道办事处$/, "街道")
    .replace(/高技术产业开发区$/, "开发区")
    .replace(/新区$/, "")
    .replace(/街道|镇|区|市|园区/g, "");
}

const { features, outlines: cityOutlineFeatures } = loadBayArea();

function walkCoords(geom, fn) {
  const recur = arr => {
    if (typeof arr[0] === "number") fn(arr);
    else for (const x of arr) recur(x);
  };
  recur(geom.coordinates);
}

function mercator([lon, lat]) {
  const x = lon;
  const rad = lat * Math.PI / 180;
  const y = Math.log(Math.tan(Math.PI / 4 + rad / 2)) * 180 / Math.PI;
  return [x, y];
}

let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
for (const f of features) {
  walkCoords(f.geometry, c => {
    const [x, y] = mercator(c);
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  });
}
const scale = Math.min(mapBox.w / (maxX - minX), mapBox.h / (maxY - minY)) * 0.99;
const ox = mapBox.x + (mapBox.w - (maxX - minX) * scale) / 2;
const oy = mapBox.y + (mapBox.h + (maxY - minY) * scale) / 2;
function project(c) {
  const [x, y] = mercator(c);
  return [ox + (x - minX) * scale, oy - (y - minY) * scale];
}

const { featurePaths, outlinePaths } = require("./src/topo_simplify")
  .buildTopologicalLayerPaths(features, cityOutlineFeatures, project, 0.12);

function centroidOfFeature(f) {
  const c = f.properties.centroid || f.properties.center || cityCenters[f.properties.city];
  return project(c);
}

function colorFor(v) {
  if (!v) return "#eef2f0";
  for (let i = 0; i < breaks.length - 1; i++) {
    if (v >= breaks[i] && v < breaks[i + 1]) return colors[i];
  }
  return colors[colors.length - 1];
}

function esc(s) {
  return String(s).replace(/[&<>"]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));
}

function fmt(v) {
  return Number(v).toLocaleString("zh-CN");
}

function fmtWanNumber(v) {
  return Number((Number(v) / 10000).toFixed(1)).toLocaleString("zh-CN", { maximumFractionDigits: 1 });
}

function fmtWanLabel(v) {
  return `${fmtWanNumber(v)}万`;
}

const topDistricts = allPriceEntries()
  .filter(([key, r]) => !r.supplemental && r.price && !key.endsWith("市"))
  .map(([key, r]) => ({ label: key.split("|").join(" · "), price: r.price }))
  .sort((a, b) => b.price - a.price).slice(0, 8);
const maxCityPrice = Math.max(...cityStats.map(([, price]) => price), 1);
const svgParts = [`<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img">
<title>粤港澳大湾区房价地图 · ${esc(mainlandPeriodText)}</title>
<style>
  text { font-family:"Microsoft YaHei","Noto Sans CJK SC","WenQuanYi Zen Hei",sans-serif; fill:#142e40; font-variant-numeric:tabular-nums; }
  .note { font-size:17px; fill:#536b7c; }
  .section { font-size:24px; font-weight:700; }
  .data { font-size:22px; font-weight:700; }
  .city { font-size:23px; font-weight:800; fill:#112e46; }
  .sub { font-size:17px; font-weight:700; fill:#142e40; }
  .city,.sub { text-anchor:middle; paint-order:stroke; stroke:#fff; stroke-width:5px; stroke-linejoin:round; }
  .up { fill:#ad2635; }
  .down { fill:#087256; }
  .card { stroke:#d8e3e6; fill:white; }
</style>
<rect width="1800" height="1320" fill="#f0f5f6"/>
<path d="M44 38H56V112H44Z" fill="#087461"/>
<text x="83" y="73" font-size="43" font-weight="800">粤港澳大湾区房价地图</text>
<text x="84" y="109" font-size="21" fill="#37566b">内地九市住宅挂牌均价\u3000·\u3000${esc(mainlandPeriodText)}</text>
<text x="1754" y="67" text-anchor="end" class="data">${esc(fetchedAtText)}</text>
<text x="1754" y="104" text-anchor="end" class="note">内地价格采集时间\u3000/\u3000香港与澳门指数另列日期</text>
<rect class="card" x="40" y="144" width="1136" height="936" rx="18"/>
<rect class="card" x="1200" y="144" width="560" height="936" rx="18"/>
`];

for (const [index, f] of features.entries()) {
  const { city, name } = f.properties;
  const record = getPriceRecord(city, name);
  const tooltip = [city, name, record ? fmt(record.price) + " 元/㎡" + sourceMark(record) : "暂无区县价格"].join(" · ");
  svgParts.push(`<path d="${featurePaths[index]}" fill="${colorFor(record?.price)}" stroke="#fff" stroke-width="1.2"><title>${esc(tooltip)}</title></path>`);
}
for (const d of outlinePaths) {
  svgParts.push(`<path d="${d}" fill="none" stroke="#264354" stroke-width="2.2" opacity=".8"/>`);
}

// Show city names first, then fit district labels in the space that is left.
const labels = [];
function placeLabel(x, y, name, city = false) {
  const half = [...name].reduce((w, ch) => w + (ch.charCodeAt(0) > 255 ? 1 : .61), 0) * (city ? 12 : 9) + 6;
  const height = city ? 18 : 14;
  if (!Number.isFinite(x + y) || x - half < 48 || x + half > 1167 || y < 166 || y > 954) return;
  if (labels.some(p => Math.abs(p.x - x) < half + p.half && Math.abs(p.y - y) < height + p.height)) return;
  labels.push({ x, y, half, height });
  svgParts.push(`<text class="${city ? "city" : "sub"}" x="${x.toFixed(1)}" y="${(y + (city ? 8 : 6)).toFixed(1)}">${esc(name)}</text>`);
}
for (const [city, center] of Object.entries(cityCenters)) {
  const [x, y] = project(center);
  // Macau and Zhuhai nearly touch at this scale.
  if (city === "澳门") {
    svgParts.push(`<path d="M${x} ${y}l33 31h9" fill="none" stroke="#142e40" stroke-width="1.5"/>`);
    placeLabel(x + 73, y + 31, city, true);
  } else if (city === "佛山") {
    placeLabel(x - 30, y + 16, city, true);
  } else placeLabel(x, y, city, true);
}
const ranked = features.map(f => ({ f, record: getPriceRecord(f.properties.city, f.properties.name) }))
  .filter(item => item.record?.price).sort((a, b) => b.record.price - a.record.price);
for (const { f, record } of ranked) {
  const label = cleanAdminName(f.properties.name) + " " + fmtWanLabel(record.price) + sourceMark(record);
  placeLabel(...centroidOfFeature(f), label);
}
svgParts.push(`<text x="74" y="987" class="section">住宅参考单价</text>
  <text x="272" y="985" class="note">万元 / ㎡\u3000·\u3000※ 为补充样本或折算值\u3000·\u3000灰色为暂无样本</text>`);
for (let i = 0; i < colors.length; i++) {
  const x = 74 + i * 134;
  svgParts.push(`<rect x="${x}" y="1004" width="129" height="19" rx="4" fill="${colors[i]}"/><text x="${x + 64}" y="1052" text-anchor="middle" class="note">${esc(legendLabel(i))}</text>`);
}

svgParts.push(`<g transform="translate(1232 144)">
  <text y="50" class="section">内地城市均价</text>
  <text x="392" y="49" class="note" text-anchor="end">元 / ㎡</text><text x="496" y="49" class="note" text-anchor="end">环比</text>`);
for (const [i, [city, price, change]] of cityStats.entries()) {
  const y = 98 + i * 42;
  const width = 208 * price / maxCityPrice;
  svgParts.push(`<text y="${y}" font-size="20" font-weight="600">${esc(city)}</text>
    <rect x="74" y="${y - 14}" width="208" height="14" rx="4" fill="#eaf1f3"/>
    <rect x="74" y="${y - 14}" width="${width.toFixed(1)}" height="14" rx="4" fill="${colorFor(price)}"/>
    <text x="392" y="${y}" text-anchor="end" class="data">${fmt(price)}</text>
    <text x="496" y="${y}" text-anchor="end" font-size="18" class="${parseFloat(change) > 0 ? "up" : "down"}">${esc(change)}</text>`);
}
svgParts.push(`<path d="M0 466H496M0 720H496" stroke="#dce5e8" stroke-width="2"/>
  <text y="514" class="section">香港分区指数</text>
  <text x="496" y="513" text-anchor="end" class="note">${esc(hkPeriodText)}\u3000·\u30004 月成交量</text>`);
for (const [i, [region, idx, mom, deals]] of hkStats.entries()) {
  const y = 561 + i * 39;
  svgParts.push(`<text y="${y}" font-size="20">${esc(region)}</text>
    <text x="210" y="${y}" class="data" text-anchor="end">${esc(idx)}</text>
    <text x="338" y="${y}" font-size="18" text-anchor="end" class="${parseFloat(mom) > 0 ? "up" : "down"}">${esc(mom)}</text>
    <text x="496" y="${y}" class="note" text-anchor="end">${esc(deals)}</text>`);
}
svgParts.push(`<text y="769" class="section">澳门住宅指数</text>
  <text x="496" y="768" text-anchor="end" class="note">${esc(macauPeriodText)}</text>`);
for (const [i, [label, val, change]] of macauStats.entries()) {
  const y = 818 + i * 39;
  svgParts.push(`<text y="${y}" font-size="20">${esc(label)}</text><text x="322" y="${y}" text-anchor="end" class="data">${esc(val)}</text><text x="496" y="${y}" class="note" text-anchor="end">${esc(change)}</text>`);
}

svgParts.push(`</g><rect class="card" x="40" y="1104" width="1720" height="154" rx="18"/>
  <text x="74" y="1150" class="section">内地高价区县</text><text x="290" y="1149" class="note">住宅挂牌均价（元 / ㎡）\u3000·\u3000仅统计独立区县样本</text>`);
for (const [i, item] of topDistricts.entries()) {
  const x = 74 + Math.floor(i / 2) * 421, y = 1196 + i % 2 * 38;
  svgParts.push(`<text x="${x}" y="${y}" font-size="19">${i + 1}\u3000${esc(item.label)}</text><text x="${x + 370}" y="${y}" class="data" text-anchor="end">${fmt(item.price)}</text>`);
}
svgParts.push(`<text x="44" y="1296" class="note">价格来源\u3000中国房价行情、房天下、差估署、中原地产、澳门统计暨普查局\u3000·\u3000边界参考 AreaCity、DataV 与 © OpenStreetMap 贡献者 (openstreetmap.org/copyright)\u3000·\u3000挂牌与折算值仅供比较。</text></svg>`);
const svg = svgParts.join("\n");

fs.writeFileSync(OUT_SVG, svg, "utf8");
fs.writeFileSync(OUT_HTML, `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>大湾区房价 · 静态图</title><style>body{margin:0;background:#f7faf8}svg{display:block;width:100%;max-width:${W}px;height:auto;margin:auto}a{display:block;text-align:center;padding:12px;color:#086951}</style>${svg.slice(svg.indexOf("<svg"))}<a href="index.html?view=gba">查看大湾区交互地图</a></html>`, "utf8");
console.log(`Wrote ${OUT_SVG} and ${OUT_HTML}`);
