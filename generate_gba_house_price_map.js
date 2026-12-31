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

// Use the very same records and fallbacks as the interactive map, including
// the scope of each regional statistic. Never apply per-district multipliers.
const { loadMarketView, createDetailRecordLookup } = require("./generate_china_map");
const { formatBeijingTime } = require("./src/simple_map_core");
const { data, snapshot } = loadMarketView();
const { hk, mo } = require("./data/china_public_markets.json");
const lookup = createDetailRecordLookup(data);
function getPriceRecord(f) {
  const { city, name } = f.properties;
  const r = lookup(city, name, f);
  return r?.price ? r : null;
}
function sourceMark(record) {
  return record?.stat || record?.inheritedCityAverage || !record?.period || record.source === "房天下查房价" ? "※" : "";
}
const cityStats = Object.keys(cities).filter(c => cities[c].startsWith("44"))
  .map(city => {
    const r = data.cityRecords["广东|" + city];
    if (!r?.price) throw Error("缺少湾区城市参考价 " + city);
    return [city, r.price, r.mom || "--%", r.period || "挂牌"];
  }).sort((a, b) => b[1] - a[1]);
const months = [...new Set(cityStats.map(r => r[3]))];
const mainlandPeriodText = months.length === 1 ? months[0] : months.sort().join(" / ");
const fetchedAtText = formatBeijingTime(snapshot.at);
const hkPeriodText = hk.period + (hk.provisional ? " · 临时值" : "");
const macauPeriodText = mo.period.slice(0, 4) + " 年第 " + Math.ceil(Number(mo.period.slice(5)) / 3) + " 季度";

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
  if (/街道$/.test(name)) return name.slice(0, -2);
  if (/镇$/.test(name)) return name.slice(0, -1);
  if (name === "松山湖园区") return "松山湖";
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

const topDistricts = features.map(f => ({ f, r: getPriceRecord(f) }))
  .filter(({ f, r }) => r?.period && !r.inheritedCityAverage && !f.properties.sourceName)
  .map(({ f, r }) => ({ label: f.properties.city + " · " + f.properties.name, price: r.price }))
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
<text x="84" y="109" font-size="21" fill="#37566b">内地九市二手房参考均价\u3000·\u3000${esc(mainlandPeriodText)}</text>
<text x="1754" y="67" text-anchor="end" class="data">${esc(fetchedAtText)}</text>
<text x="1754" y="104" text-anchor="end" class="note">最近采集时间\u3000·\u3000各地报价月份及统计范围有差异</text>
<rect class="card" x="40" y="144" width="1136" height="936" rx="18"/>
<rect class="card" x="1200" y="144" width="560" height="936" rx="18"/>
`];

for (const [index, f] of features.entries()) {
  const { city, name } = f.properties;
  const record = getPriceRecord(f);
  const tooltip = [city, name, record ? fmt(record.price) + " 元/㎡" + sourceMark(record) + " · " + record.source + " · " + record.quality : "暂无区县价格"].join(" · ");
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
const ranked = features.map(f => ({ f, record: getPriceRecord(f) }))
  .filter(item => item.record?.price).sort((a, b) => b.record.price - a.record.price);
for (const { f, record } of ranked) {
  const label = cleanAdminName(f.properties.name) + " " + fmtWanLabel(record.price) + sourceMark(record);
  placeLabel(...centroidOfFeature(f), label);
}
svgParts.push(`<text x="74" y="987" class="section">住宅参考单价</text>
  <text x="272" y="985" class="note">万元 / ㎡\u3000·\u3000※ 为上级参考、挂牌或折算值\u3000·\u3000灰色为暂无样本</text>`);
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
  <text y="514" class="section">香港私人住宅</text>
  <text x="496" y="513" text-anchor="end" class="note">${esc(hkPeriodText)}</text>
  <text y="549" class="note">B 类 · 40–69.9 ㎡</text><text x="296" y="549" text-anchor="end" class="note">港元 / ㎡</text>
  <text x="496" y="549" text-anchor="end" class="note">折合人民币 / ㎡</text>`);
function regionalRows(zones, yStart, currency) {
  for (const [i, [region, raw]] of Object.entries(zones).entries()) {
    const price = Array.isArray(raw) ? raw[0] : raw;
    const y = yStart + i * 41;
    svgParts.push(`<text y="${y}" font-size="20">${esc(region)}</text>
      <text x="296" y="${y}" class="data" text-anchor="end">${fmt(price)}</text>
      <text x="496" y="${y}" class="data" text-anchor="end">${fmt(Math.round(price / currency))}</text>`);
  }
}
regionalRows(hk.zones, 591, hk.fx.hkdPerCny);
svgParts.push(`<text y="769" class="section">澳门住宅成交</text>
  <text x="496" y="768" text-anchor="end" class="note">${esc(macauPeriodText)}</text>
  <text y="804" class="note">实用面积</text><text x="296" y="804" text-anchor="end" class="note">澳门元 / ㎡</text>
  <text x="496" y="804" text-anchor="end" class="note">折合人民币 / ㎡</text>`);
regionalRows(mo.zones, 839, mo.fx.hkdPerCny * 1.03);

svgParts.push(`</g><rect class="card" x="40" y="1104" width="1720" height="154" rx="18"/>
  <text x="74" y="1150" class="section">内地高价区县</text><text x="290" y="1149" class="note">二手房月均价（元 / ㎡）\u3000·\u3000仅统计独立区县样本</text>`);
for (const [i, item] of topDistricts.entries()) {
  const x = 74 + Math.floor(i / 2) * 421, y = 1196 + i % 2 * 38;
  svgParts.push(`<text x="${x}" y="${y}" font-size="19">${i + 1}\u3000${esc(item.label)}</text><text x="${x + 370}" y="${y}" class="data" text-anchor="end">${fmt(item.price)}</text>`);
}
svgParts.push(`<text x="44" y="1296" class="note">价格来源\u3000聚汇数据、房天下、中国房价行情、香港差估署、澳门统计暨普查局、香港金管局\u3000·\u3000边界参考 AreaCity、DataV 与 © OpenStreetMap 贡献者 (openstreetmap.org/copyright)\u3000·\u3000仅供参考。</text></svg>`);
const svg = svgParts.join("\n");

fs.writeFileSync(OUT_SVG, svg, "utf8");
fs.writeFileSync(OUT_HTML, `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>大湾区房价 · 静态图</title><style>body{margin:0;background:#f7faf8}svg{display:block;width:100%;max-width:${W}px;height:auto;margin:auto}a{display:block;text-align:center;padding:12px;color:#086951}</style>${svg.slice(svg.indexOf("<svg"))}<a href="index.html?view=gba">查看大湾区交互地图</a></html>`, "utf8");
console.log(`Wrote ${OUT_SVG} and ${OUT_HTML}`);
