const fs = require("fs");
const path = require("path");
const { buildTopologicalLayerPaths } = require("./topo_simplify");

const { BUILTIN_CITY_CODES, PREWARM_CITIES } = require("../scripts/lib/cities");
const STYLES = ["base", "controls", "map", "legend", "sidebar", "overlays", "responsive", "scout", "scout_mix", "lookup", "home_history"]
  .map(name => "styles/" + name + ".css");
// One classic script. Keep initialization in dependency order and boot last.
const CLIENT_FILES = [
  "xiaoqu_parser.js",
  "micro_geo.js",
  "osm_geometry.js",
  "osm_lines.js",
  "map_geometry.js",
  "atlas_math.js",
  "community_math.js",
  "agency_submarkets.js",
  "suzhou_park.js",
  "unit_sites.js",
  "market_math.js",
  "estate_math.js",
  "metro_math.js",
  "client_data.js",
  "client_layers.js",
  "client_osm.js",
  "client_labels.js",
  "client_shell.js",
  "client_share.js",
  "client_export_png.js",
  "client_trends.js",
  "client_communities.js",
  "client_home_anchors.js",
  "client_home_market.js",
  "client_home_evidence.js",
  "client_home_reference.js",
  "client_nearby_homes.js",
  "client_facility_areas.js",
  "client_context.js",
  "client_lines.js",
  "client_landmarks.js",
  "client_scout.js",
  "client_scout_mix.js",
  "client_distance_filters.js",
  "client_nearby.js",
  "client_hydration.js",
  "client_parcels.js",
  "client_metro.js",
  "client_rail_stops.js",
  "client_xiaoqu_advisor.js",
  "client_advisor.js",
  "client_matchmaker_ux.js",
  "client_commute.js",
  "client_state.js",
  "client_stability.js",
  "client_scale.js",
  "client_filters.js",
  "client_official.js",
  "municipal_math.js",
  "home_history.js",
  "client_local_reports.js",
  "client_rent_guides.js",
  "client_estates.js",
  "client_home_compare.js",
  "client_site_picker.js",
  "client_dossier.js",
  "client_display.js",
  "client_projection.js",
  "client_streets.js",
  "client_viewport.js",
  "client_tooltips.js",
  "client_directory.js",
  "client_search.js",
  "client_lookup_details.js",
  "client_project_notices.js",
  "client_home_lookup.js",
  "client_home_history.js",
  "client_gestures.js",
  "client_map_app.js",
];

function readSources(files) {
  return files.map(file => fs.readFileSync(path.join(__dirname, file), "utf8").replace(/\r\n/g, "\n")).join("\n");
}

// Data can contain literal markup. Keep it inert in the inline bootstrap script.
function jsonForScript(data) {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

const { priceColors: DEFAULT_COLORS, priceBreaks: DEFAULT_BREAKS } = require("./atlas_math");

function esc(value) {
  return String(value ?? "").replace(/[&<>"]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));
}

function fmtWanNumber(value) {
  const w = Number(value) / 10000;
  const digits = w < 1 ? 2 : 1;
  return Number(w.toFixed(digits)).toLocaleString("zh-CN", { maximumFractionDigits: digits });
}

function fmtWanLabel(value) {
  return `${fmtWanNumber(value)}万`;
}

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

function readGeoFeatures(rootDir, specs) {
  return specs.flatMap(spec => {
    const geo = JSON.parse(fs.readFileSync(path.join(rootDir, spec.file), "utf8"));
    return geo.features.map(feature => {
      const props = feature.properties || {};
      const city = typeof spec.city === "function" ? spec.city(props, feature) : spec.city;
      const name = spec.name ? spec.name(props, feature) : props.name;
      return {
        ...feature,
        properties: {
          ...props,
          city,
          name,
          showName: spec.showName ? spec.showName(props, feature) : false,
        },
      };
    });
  });
}

function walkCoords(geom, fn) {
  const recur = arr => {
    if (typeof arr[0] === "number") fn(arr);
    else for (const x of arr) recur(x);
  };
  recur(geom.coordinates);
}

function mercator([lon, lat]) {
  const clampedLat = Math.max(-85, Math.min(85, lat));
  const rad = (clampedLat * Math.PI) / 180;
  return [lon, (Math.log(Math.tan(Math.PI / 4 + rad / 2)) * 180) / Math.PI];
}

function buildProjection(features, mapBox) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const feature of features) {
    walkCoords(feature.geometry, coord => {
      const [x, y] = mercator(coord);
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    });
  }
  const scale = Math.min(mapBox.w / (maxX - minX), mapBox.h / (maxY - minY)) * 0.92;
  const ox = mapBox.x + (mapBox.w - (maxX - minX) * scale) / 2;
  const oy = mapBox.y + (mapBox.h + (maxY - minY) * scale) / 2;
  const project = coord => {
    const [x, y] = mercator(coord);
    return [ox + (x - minX) * scale, oy - (y - minY) * scale];
  };
  const projectedMapBounds = {
    minX: ox,
    minY: oy - (maxY - minY) * scale,
    maxX: ox + (maxX - minX) * scale,
    maxY: oy,
  };
  return { minX, minY, maxX, maxY, scale, ox, oy, project, projectedMapBounds };
}

function signedArea(points) {
  let sum = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    sum += (points[j][0] * points[i][1]) - (points[i][0] * points[j][1]);
  }
  return sum / 2;
}

function ringCentroid(points) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const cross = points[j][0] * points[i][1] - points[i][0] * points[j][1];
    a += cross;
    cx += (points[j][0] + points[i][0]) * cross;
    cy += (points[j][1] + points[i][1]) * cross;
  }
  if (Math.abs(a) < 1e-9) {
    const avg = points.reduce((acc, p) => [acc[0] + p[0], acc[1] + p[1]], [0, 0]);
    return [avg[0] / points.length, avg[1] / points.length];
  }
  return [cx / (3 * a), cy / (3 * a)];
}

function pointInRing(point, ring) {
  const [x, y] = point;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    if (((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-9) + xi)) inside = !inside;
  }
  return inside;
}

function distToSegment(point, a, b) {
  const [x, y] = point;
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (!len2) return Math.hypot(x - a[0], y - a[1]);
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / len2));
  return Math.hypot(x - (a[0] + t * dx), y - (a[1] + t * dy));
}

function minDistToRing(point, ring) {
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    best = Math.min(best, distToSegment(point, ring[j], ring[i]));
  }
  return best;
}

function bestLabelPoint(feature, project) {
  const polygons = feature.geometry.type === "Polygon" ? [feature.geometry.coordinates] : feature.geometry.coordinates;
  let bestRing = null;
  let bestArea = 0;
  for (const poly of polygons) {
    if (!poly?.[0]) continue;
    const ring = poly[0].map(project);
    const area = Math.abs(signedArea(ring));
    if (area > bestArea) {
      bestArea = area;
      bestRing = ring;
    }
  }
  if (!bestRing) return [0, 0, { w: 1, h: 1 }];
  const xs = bestRing.map(p => p[0]);
  const ys = bestRing.map(p => p[1]);
  const bbox = { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
  const candidates = [ringCentroid(bestRing), [(bbox.minX + bbox.maxX) / 2, (bbox.minY + bbox.maxY) / 2]];
  for (let ix = 1; ix < 10; ix++) {
    for (let iy = 1; iy < 10; iy++) {
      candidates.push([bbox.minX + ((bbox.maxX - bbox.minX) * ix) / 10, bbox.minY + ((bbox.maxY - bbox.minY) * iy) / 10]);
    }
  }
  let best = candidates[0];
  let bestScore = -Infinity;
  const step = Math.max(1, Math.floor(bestRing.length / 220));
  const sampleRing = step > 1 ? bestRing.filter((_, idx) => idx % step === 0) : bestRing;
  for (const p of candidates) {
    if (!pointInRing(p, sampleRing)) continue;
    const score = minDistToRing(p, sampleRing);
    if (score > bestScore) {
      bestScore = score;
      best = p;
    }
  }
  return [Number(best[0].toFixed(1)), Number(best[1].toFixed(1)), {
    w: Number((bbox.maxX - bbox.minX).toFixed(1)),
    h: Number((bbox.maxY - bbox.minY).toFixed(1)),
  }];
}

function cleanName(name) {
  const raw = String(name || "").replace(/市辖区$/, "").replace(/特别行政区$/, "");
  if (raw.length <= 2) return raw;
  if (raw === "松山湖园区") return "松山湖";
  if (raw === "东莞生态园") return "生态园";
  if (/(火炬开发区|经济开发区|高新技术开发区)$/.test(raw)) return raw.replace(/开发区$/, "区");
  return raw
    .replace(/(黎族苗族自治县|藏族羌族自治州|蒙古族藏族自治州|哈萨克自治州|柯尔克孜自治州|傈僳族自治州|土家族苗族自治州|布依族苗族自治州|苗族侗族自治州|哈尼族彝族自治州|壮族苗族自治州|傣族景颇族自治州|傣族自治州|白族自治州|彝族自治州|藏族自治州|回族自治州|蒙古自治州|朝鲜族自治州|自治县|自治州|自治旗|地区|林区)$/, "")
    .replace(/新区$/, "")
    .replace(/(?<!园|开发|保税|合作|工业|风景)[区县市省盟]$/g, "");
}

function pathBounds(d) {
  const values = [...String(d || "").matchAll(/-?\d+(?:\.\d+)?/g)].map(match => Number(match[0]));
  if (values.length < 2) return null;
  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (let i = 0; i < values.length - 1; i += 2) {
    bounds.minX = Math.min(bounds.minX, values[i]);
    bounds.maxX = Math.max(bounds.maxX, values[i]);
    bounds.minY = Math.min(bounds.minY, values[i + 1]);
    bounds.maxY = Math.max(bounds.maxY, values[i + 1]);
  }
  if (!Number.isFinite(bounds.minX)) return null;
  return {
    minX: Number(bounds.minX.toFixed(1)),
    minY: Number(bounds.minY.toFixed(1)),
    maxX: Number(bounds.maxX.toFixed(1)),
    maxY: Number(bounds.maxY.toFixed(1)),
  };
}

function mergeBounds(items) {
  const source = items.map(item => item.bounds).filter(Boolean);
  if (!source.length) return null;
  return source.reduce((acc, bounds) => ({
    minX: Math.min(acc.minX, bounds.minX),
    minY: Math.min(acc.minY, bounds.minY),
    maxX: Math.max(acc.maxX, bounds.maxX),
    maxY: Math.max(acc.maxY, bounds.maxY),
  }), { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });
}

function addPresentField(target, key, value) {
  if (value !== undefined && value !== null && value !== "" && value !== false) target[key] = value;
}

function regionMetadata(record, defaultDataLevel = "") {
  const metadata = {};
  addPresentField(metadata, "mom", record?.mom);
  addPresentField(metadata, "yoy", record?.yoy);
  addPresentField(metadata, "newMom", record?.newMom);
  addPresentField(metadata, "newYoy", record?.newYoy);
  addPresentField(metadata, "source", record?.source);
  addPresentField(metadata, "quality", record?.quality);
  addPresentField(metadata, "dataLevel", record?.dataLevel || defaultDataLevel);
  addPresentField(metadata, "priceType", record?.priceType);
  addPresentField(metadata, "newPrice", record?.newPrice);
  addPresentField(metadata, "resalePrice", record?.resalePrice);
  addPresentField(metadata, "newPriceEstimated", Boolean(record?.newPriceEstimated));
  addPresentField(metadata, "resalePriceEstimated", Boolean(record?.resalePriceEstimated));
  if (record?.newPriceEstimated || record?.resalePriceEstimated || String(record?.priceType || "").includes("estimated")) {
    addPresentField(metadata, "estimateRatio", record?.estimateRatio);
    addPresentField(metadata, "estimateBasis", record?.estimateBasis);
  }
  addPresentField(metadata, "rentYield", record?.rentYield);
  addPresentField(metadata, "priceToIncome", record?.priceToIncome);
  addPresentField(metadata, "priceToWage", record?.priceToWage);
  addPresentField(metadata, "peakPrice", record?.peakPrice);
  addPresentField(metadata, "peakDate", record?.peakDate);
  addPresentField(metadata, "troughPrice", record?.troughPrice);
  addPresentField(metadata, "troughDate", record?.troughDate);
  addPresentField(metadata, "drawdownPct", record?.drawdownPct);
  addPresentField(metadata, "trendKey", record?.trendKey);
  addPresentField(metadata, "newSource", record?.newSource);
  addPresentField(metadata, "newQuality", record?.newQuality);
  addPresentField(metadata, "resaleSource", record?.resaleSource);
  addPresentField(metadata, "resaleQuality", record?.resaleQuality);
  addPresentField(metadata, "period", record?.period);
  addPresentField(metadata, "oldPeriod", record?.oldPeriod);
  addPresentField(metadata, "newPeriod", record?.newPeriod);
  addPresentField(metadata, "newUrl", record?.newUrl);
  addPresentField(metadata, "paired", record?.paired);
  addPresentField(metadata, "review", record?.review);
  addPresentField(metadata, "newReview", record?.newReview);
  if (record?.alternate) {
    const { at, ...other } = record.alternate;
    metadata.alternate = { ...other, date: formatBeijingTime(at).slice(0, 10) };
  }
  if (record?.period && /^https:\/\/(?:fangjia\.gotohui\.com\/fjdata-\d+|m\.fang\.com\/fangjia\/[a-z0-9]+_list_\d+\/)$/.test(record.url)) {
    addPresentField(metadata, "marketUrl", record.url);
  }
  addPresentField(metadata, "fallbackPrice", record?.fallbackPrice);
  if (record?.fallbackDate) addPresentField(metadata, "fallbackDate", formatBeijingTime(record.fallbackDate).slice(0, 10));
  if (record?.newAt) addPresentField(metadata, "newDate", formatBeijingTime(record.newAt).slice(0, 10));
  addPresentField(metadata, "stat", record?.stat);
  addPresentField(metadata, "realDistFund", Boolean(record?.realDistrictFundamentals));
  if (record?.fetchedAt) addPresentField(metadata, "priceDate", formatBeijingTime(record.fetchedAt).slice(0, 10));
  if (record?.fundamentalsAt) addPresentField(metadata, "fundDate", formatBeijingTime(record.fundamentalsAt).slice(0, 10));
  addPresentField(metadata, "inherited", Boolean(record?.inheritedCityAverage));
  addPresentField(metadata, "supplemental", Boolean(record?.supplemental));
  return metadata;
}

function colorFor(value, breaks = DEFAULT_BREAKS, colors = DEFAULT_COLORS) {
  if (value === null || value === undefined || !Number.isFinite(Number(value)) || Number(value) <= 0) return "#dce5ea";
  for (let i = 0; i < breaks.length - 1; i++) {
    if (value >= breaks[i] && value < breaks[i + 1]) return colors[i];
  }
  return colors[colors.length - 1];
}

function legendLabel(index, breaks, colors) {
  if (index === 0) return `<${fmtWanNumber(breaks[1])}万`;
  if (index === colors.length - 1) return `${fmtWanNumber(breaks[index])}万+`;
  return `${fmtWanNumber(breaks[index])}-${fmtWanNumber(breaks[index + 1])}`;
}

function nearbyIconControls(id) {
  return `<div class="poiDisplay" role="group" aria-label="地图上的周边图标">
          <label for="${id}">图标大小</label>
          <input id="${id}" data-lcat="poiIcon" type="range" min="80" max="160" step="5" value="100" title="调整周边图标的大小，双击恢复 100%">
          <output for="${id}">100%</output>
          <button type="button" data-only-symbols aria-pressed="false" title="隐藏周边名称，点图标仍能查看详情">只看图标</button>
        </div>`;
}

function createInteractiveMap(config) {
  const width = config.width || 1800;
  const height = config.height || 1320;
  const mapBox = config.mapBox || { x: 64, y: 198, w: 1120, h: 920 };
  const colors = config.colors || DEFAULT_COLORS;
  const breaks = config.breaks || DEFAULT_BREAKS;
  const features = config.features;
  const outlines = config.outlines || [];
  const pathSimplifyTolerance = config.pathSimplifyTolerance || 0;
  const projection = buildProjection(features, mapBox);
  const mapViewPadding = 56;
  const mapViewBox = {
    x: Math.max(0, projection.projectedMapBounds.minX - mapViewPadding),
    y: Math.max(0, projection.projectedMapBounds.minY - mapViewPadding),
    w: Math.min(width, projection.projectedMapBounds.maxX + mapViewPadding) - Math.max(0, projection.projectedMapBounds.minX - mapViewPadding),
    h: Math.min(height, projection.projectedMapBounds.maxY + mapViewPadding) - Math.max(0, projection.projectedMapBounds.minY - mapViewPadding),
  };
  const getRecord = config.getRecord;
  const { featurePaths, outlinePaths } = buildTopologicalLayerPaths(features, outlines, projection.project, pathSimplifyTolerance || 0.32);
  const svgRegions = features.map((feature, index) => {
    const province = feature.properties.province || feature.properties.city;
    const record = getRecord(feature.properties.city, feature.properties.name, feature);
    const price = record?.price || null;
    const [cx, cy, labelBox] = bestLabelPoint(feature, projection.project);
    const label = cleanName(feature.properties.name);
    const d = featurePaths[index];
    return {
      id: `r${index}`,
      province,
      city: feature.properties.city,
      name: feature.properties.name,
      label,
      price,
      ...regionMetadata(record, "city"),
      d,
      fill: colorFor(price, breaks, colors),
      cx,
      cy,
      labelMinScale: Number(Math.max(1.25, Math.min(4.8, ((label.length + 4) * 6.4) / Math.max(10, Math.min(labelBox.w, labelBox.h * 2)))).toFixed(2)),
    };
  });

  // Strip .d from serialized client JSON to avoid duplicating SVG coordinates
  const clientRegions = svgRegions.map(({ d, ...rest }) => rest);

  const cityBoundaries = outlines.map((_, index) => ({
    id: `c${index}`,
    d: outlinePaths[index],
    city: outlines[index].properties?.city || "",
  })).filter(o => o.d);

  // Build South China Sea inset paths (106E..122E, 3N..23.5N)
  const scsNW = projection.project([106.5, 23.2]);
  const scsSE = projection.project([121.8, 3.6]);
  const scsViewBox = `${scsNW[0].toFixed(1)} ${scsNW[1].toFixed(1)} ${(scsSE[0] - scsNW[0]).toFixed(1)} ${(scsSE[1] - scsNW[1]).toFixed(1)}`;
  const scsOutlines = cityBoundaries.filter(o =>
    ["广东", "广西", "海南", "台湾", "香港", "澳门", "福建"].some(k => o.city.includes(k))
  );

  const cityLabels = Object.entries(config.labelCenters || {}).map(([label, coord]) => {
    const [x, y] = projection.project(coord);
    return { label, x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) };
  });

  const isInheritedRegion = r => Boolean(r.inherited || r.dataLevel === "city-inherited");
  const regionClasses = r => `region${isInheritedRegion(r) ? " inheritedRegion" : ""}`;
  const detailLabelText = r => `${esc(r.label)} ${fmtWanLabel(r.price)}`;

  const trendsUrl = config.trendsUrl || "data/china_city_trends.json";
  const streetPlatesUrl = config.streetPlatesUrl || "data/china_street_plates.json";

  return `<!doctype html>
<html lang="zh-CN" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="description" content="${esc(config.subtitle || "全国城市及区县住宅挂牌价、新房均价、租金回报率、房价收入比与近12个月走势交互地图")}">
<title>${esc(config.pageTitle)}</title>
<meta name="theme-color" content="#086951">
<meta name="referrer" content="strict-origin-when-cross-origin">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%23076959'/%3E%3Cpath d='M5 11 16 5l11 6-11 6Z' fill='%23fff'/%3E%3Cpath d='m5 16 11 6 11-6M5 21l11 6 11-6' fill='none' stroke='%23a0efcf' stroke-width='2'/%3E%3C/svg%3E">
<style>
${readSources(STYLES)}
</style>
</head>
<body>
<main class="app">
  <section class="mapShell" aria-label="全国房价交互地图">
    <div class="hudTopStack">
    <div class="hudTopBar">
    <div class="hudTopLeft">
      <div class="brandBlock">
        <svg class="brandGlyph" viewBox="0 0 36 36" aria-hidden="true"><rect width="36" height="36" rx="10" fill="currentColor"/><path d="M6 12 18 5.8 30 12 18 18.3Z" fill="#fff"/><path d="m6 18 12 6.3L30 18M6 24l12 6.2L30 24" stroke="#9ef3ce" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>
        <div class="wordmark">
          <h1>${esc(config.title)}</h1>
          <div class="brandMeta" title="区域行情的快照日期。小区成交、挂牌和官方参考的日期见各自详情。">区域行情 · ${esc(config.updateLine)}</div>
        </div>
        <button type="button" class="brandGuideLink" data-guide aria-haspopup="dialog" title="查看地图用法、数据来源和估算说明"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.6 9.4a2.4 2.4 0 1 1 3.5 2.1c-.7.4-1.1.8-1.1 1.7"/><circle cx="12" cy="16.8" r="0.9" fill="currentColor" stroke="none"/></svg><span>读图指南</span></button>
      </div>
    </div>

    <div class="hudTopRight">
      <div class="toolbar" role="group" aria-label="地图工具">
        <button class="toolBtn" id="moreTools" aria-label="更多地图工具" aria-expanded="false"><svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg></button>
        <button class="toolBtn" id="toggleTiles" title="显示或隐藏道路底图" aria-label="道路底图"><svg viewBox="0 0 24 24"><polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21"/><line x1="9" y1="3" x2="9" y2="18"/><line x1="15" y1="6" x2="15" y2="21"/></svg><span class="btnTxt">底图</span></button>
        <button class="toolBtn active" id="toggleMetro" title="显示全国58城地铁线路与官方配色站点" aria-label="地铁线路网"><svg viewBox="0 0 24 24"><rect x="5" y="3" width="14" height="15" rx="3"/><path d="M5 11h14M9 18l-2 3M15 18l2 3"/><circle cx="8.5" cy="14.5" r="1"/><circle cx="15.5" cy="14.5" r="1"/></svg><span class="btnTxt">地铁</span></button>
        <button class="toolBtn" id="toggleRadius" title="以指定位置为圆心，比较不同直线距离内的价格" aria-label="通勤圈测距"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/></svg><span class="btnTxt">通勤圈</span></button>
        <button class="toolBtn" id="toggleTimeline" title="近12个月房价动态回放时光机" aria-label="时光轴回放"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/></svg><span class="btnTxt">时光轴</span></button>
        <button class="toolBtn" id="toggleBudget" title="按购房、租房预算与区域指标组合筛选" aria-label="预算与指标筛选"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 12 16.5 7.5"/><circle cx="12" cy="12" r="2"/></svg><span class="btnTxt">筛选</span></button>
        <div class="toolSep"></div>
        <button class="toolBtn" id="toggleLabelPanel" title="地图标注的内容、大小和显示范围" aria-label="标注设置"><svg viewBox="0 0 24 24"><path d="M4 19L9.5 5h1L16 19M6.2 14h7.6M17.5 19v-7.5a2.5 2.5 0 0 1 5 0V19M17.5 15.5h5"/></svg><span class="btnTxt">标注</span></button>
        <button class="toolBtn" id="toggleDisplay" title="显示设置、底色模式与导出高清图片" aria-label="图层、不透明度与导出"><svg viewBox="0 0 24 24"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="2" y1="14" x2="6" y2="14"/><line x1="10" y1="8" x2="14" y2="8"/><line x1="18" y1="16" x2="22" y2="16"/></svg><span class="btnTxt">图层</span></button>
        <div class="toolSep"></div>
        <button class="toolBtn" id="toggleTheme" title="切换深色/浅色主题" aria-label="切换主题"><svg id="themeIcon" viewBox="0 0 24 24"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg></button>
        <button class="toolBtn" id="toggleSidebar" title="收起或展开右侧数据工作台" aria-label="收放侧栏"><svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="15" y1="3" x2="15" y2="21"/></svg></button>
      </div>

      <div id="labelPopover" class="labelPanel hudCard" role="region" aria-label="地图标注">
        <div class="budgetHead">
          <span>地图标注</span>
          <div class="labelActions">
            <button type="button" class="scaleModeBtn active" id="toggleLabels" aria-label="显示地图标注" aria-pressed="true">已开启</button>
            <button type="button" id="resetLabelCfg" class="linkBtn" title="恢复全部默认标注设置">重置</button>
          </div>
        </div>
        <div class="bgSegRow">
          <span>标注内容</span>
          <div class="bgSegBtns" role="group" aria-label="区域、板块及小区标注内容">
            <button type="button" class="scaleModeBtn active" data-label-content="both">名称+数值</button>
            <button type="button" class="scaleModeBtn" data-label-content="names">只看名称</button>
            <button type="button" class="scaleModeBtn" data-label-content="values">只看数值</button>
          </div>
        </div>
        <div class="bgSegRow">
          <span title="小区名称和数值同时显示时，标出成交、挂牌等依据">小区依据</span>
          <div class="bgSegBtns" role="group" aria-label="小区名称和数值同时显示时，是否标出取价依据">
            <button type="button" class="scaleModeBtn active" data-label-origin="auto" title="放大后在小区价格旁显示取价依据">近看</button>
            <button type="button" class="scaleModeBtn" data-label-origin="on" title="随小区名称和数值一起显示">常显</button>
            <button type="button" class="scaleModeBtn" data-label-origin="off" title="隐藏取价依据，缩短小区标注">隐藏</button>
          </div>
        </div>
        <div class="bgSegRow">
          <span>随图缩放</span>
          <div class="bgSegBtns" role="group" aria-label="标注随地图缩放的幅度">
            <button type="button" id="lblAutoSmart" data-label-zoom="smart" class="scaleModeBtn active" title="拉远时更紧凑，拉近时稍放大">适中</button>
            <button type="button" id="lblAutoStrong" data-label-zoom="strong" class="scaleModeBtn" title="加大远近字号差异，突出较大地块">明显</button>
            <button type="button" id="lblAutoFixed" data-label-zoom="fixed" class="scaleModeBtn" title="按设定的字号显示">固定字号</button>
          </div>
        </div>
        <div class="popDivider"></div>
        <div class="lblPresetBar" role="group" aria-label="全局字号预设">
          <button type="button" class="lblPresetBtn" data-lpreset="80">紧凑</button>
          <button type="button" class="lblPresetBtn active" data-lpreset="100">标准</button>
          <button type="button" class="lblPresetBtn" data-lpreset="125">较大</button>
          <button type="button" class="lblPresetBtn" data-lpreset="155">大字</button>
        </div>
        <div class="popRow"><label for="labelScale">全局字号</label><input id="labelScale" type="range" min="50" max="200" step="5" value="100" title="双击恢复 100%"><span id="labelScaleValue">100%</span></div>
        <div class="popRow"><label for="labelDensity">标注密度</label><input id="labelDensity" type="range" min="55" max="160" step="5" value="100" title="向右拖动可放入更多标注，双击恢复 100%"><span id="labelDensityValue">100%</span></div>
        <div class="popDivider"></div>
        <div class="lblSecTitle"><span>分类开关与字号</span><button type="button" class="linkBtn" id="focusCommLabels" title="只显示小区和地块的标注，保留当前字号">只标小区</button></div>
        <div class="lblCatList">
          <div class="lblCatRow">
            <button type="button" id="catToggleRegion" class="lblCatToggle active" data-lcat="region" aria-pressed="true">省市区县</button>
            <input id="lblScaleRegion" aria-label="省市区县字号" data-lcat="region" type="range" min="50" max="200" step="5" value="100" title="双击恢复 100%">
            <span id="lblValRegion">100%</span>
          </div>
          <div class="lblCatRow">
            <button type="button" id="catToggleStreet" class="lblCatToggle active" data-lcat="street" aria-pressed="true">街道商圈</button>
            <input id="lblScaleStreet" aria-label="街道商圈字号" data-lcat="street" type="range" min="50" max="200" step="5" value="100" title="双击恢复 100%">
            <span id="lblValStreet">100%</span>
          </div>
          <div class="lblCatRow">
            <button type="button" id="catToggleComm" class="lblCatToggle active" data-lcat="comm" aria-pressed="true">小区地块</button>
            <input id="lblScaleComm" aria-label="小区地块字号" data-lcat="comm" type="range" min="50" max="200" step="5" value="100" title="双击恢复 100%">
            <span id="lblValComm">100%</span>
          </div>
          <div class="lblCatRow">
            <button type="button" id="catToggleMetro" class="lblCatToggle active" data-lcat="metro" aria-pressed="true">地铁线路</button>
            <input id="lblScaleMetro" aria-label="地铁线路字号" data-lcat="metro" type="range" min="50" max="200" step="5" value="100" title="双击恢复 100%">
            <span id="lblValMetro">100%</span>
          </div>
          <div class="lblCatRow">
            <button type="button" id="catTogglePoi" class="lblCatToggle active" data-lcat="poi" aria-pressed="true">周边配套</button>
            <input id="lblScalePoi" aria-label="周边配套字号" data-lcat="poi" type="range" min="50" max="200" step="5" value="100" title="双击恢复 100%">
            <span id="lblValPoi">100%</span>
          </div>
        </div>
        ${nearbyIconControls("labelPoiSize")}
        <div class="labelHint">放大到街区可查看小区和配套。只看图标时，可点图标查看名称与详情。</div>
      </div>

      <div id="displayPopover" class="popoverPanel hudCard">
        <div class="budgetHead"><span>图层与显示</span><button type="button" class="linkBtn" id="resetLayers">恢复默认</button></div>
        <div class="opacityControl">
          <label for="compoundOpacity">小区色块不透明度</label><output for="compoundOpacity" id="compoundOpacityValue">82%</output>
          <input id="compoundOpacity" type="range" min="0" max="100" value="82">
        </div>
        <div class="opacityControl">
          <label for="overlayOpacity">区域底色不透明度 <small id="layerMacroHint">无底图</small></label><output for="overlayOpacity" id="overlayOpacityValue">88%</output>
          <input id="overlayOpacity" type="range" min="0" max="100" value="88">
        </div>
        <div class="bgSegRow"><span>地图配色</span><div class="bgSegBtns two" role="group" aria-label="地图配色">
          <button type="button" data-map-palette="classic" class="scaleModeBtn" title="各指标使用各自的多色图例">多色</button>
          <button type="button" data-map-palette="blueGold" class="scaleModeBtn" title="用明暗和色相区分高低，涨跌和价差使用蓝橙对比">蓝金</button>
        </div></div>
        <div class="bgSegRow"><span>小区填色</span><div class="bgSegBtns two" role="group" aria-label="小区填色">
          <button type="button" data-fill-mode="steps" class="scaleModeBtn">分档</button>
          <button type="button" data-fill-mode="smooth" class="scaleModeBtn">渐变</button>
        </div></div>
        <div id="layerRentType" class="bgSegRow" hidden>
          <label for="layerLayout">租住户型</label>
          <select id="layerLayout" class="layoutChoice"></select>
        </div>
        <div id="layerSampleFilter" class="bgSegRow" hidden>
          <label for="marketScope">小区样本</label>
          <select id="marketScope"></select>
        </div>
        ${config.marketIndexHtml ? `<button type="button" class="popJumpBtn" id="marketIndexBtn" data-market-index aria-haspopup="dialog"><span>各城小区样本</span><span>查看分布 ›</span></button>` : ""}
        <div id="layerDealTime" class="bgSegRow" hidden>
          <label for="layerDealPeriod">成交时段</label>
          <select id="layerDealPeriod"></select>
        </div>
        <div id="layerRentalSize" class="bgSegRow" hidden>
          <label for="rentalSizeChoice">整租面积</label>
          <select id="rentalSizeChoice" aria-label="整租挂牌面积，含起始面积，不含上限"></select>
        </div>
        <label class="estimateSwitch"><input type="checkbox" id="showEstimates" checked><span>显示没有直接样本的估算 <small>≈</small></span></label>
        <label class="estimateSwitch childSwitch" title="附近没有可定位的价格样本或板块时，沿用所属区域的参考价格"><input type="checkbox" id="showRegional" checked><span>包含仅有区域参考价的小区</span></label>
        <label class="estimateSwitch"><input type="checkbox" id="showOutlines" checked><span>无价住宅轮廓 <small>灰色</small></span></label>
        <label class="estimateSwitch"><input type="checkbox" id="showBackdrop" checked><span>公园、水域及工业等用地</span></label>
        <label class="estimateSwitch"><input type="checkbox" id="showLines" checked><span>干道、铁路与水岸</span></label>
        <label class="estimateSwitch"><input type="checkbox" id="liveExtras"><span>联网补充小区和配套</span></label>
        <p class="layerHelp" id="extrasHint"></p>
        <p class="layerNote">0% 只留边界。自动淡出会在住宅轮廓密集时减弱区域底色。开关道路底图时分别记住区域设置。</p>
        <div class="bgSegRow"><span>区域底色</span><div class="bgSegBtns" role="group" aria-label="区域背景底色模式"><button type="button" id="bgModeAuto" class="scaleModeBtn active" title="放大至局部小区层级时自动淡出大区背景色">自动淡出</button><button type="button" id="bgModeMicro" class="scaleModeBtn" title="隐藏大区域底色，仅突出小区与配套颜色">仅小区色</button><button type="button" id="bgModeMacro" class="scaleModeBtn" title="放大时也始终保留区县与街道背景色">保留底色</button></div></div>
        <div class="bgSegRow"><span>底图风格</span><div class="bgSegBtns" style="grid-template-columns:repeat(2,1fr)" role="group" aria-label="底图配色风格"><button type="button" id="tileStyleClean" class="scaleModeBtn active" title="腾讯地图，随明暗主题切换">清爽素雅</button><button type="button" id="tileStyleAmap" class="scaleModeBtn" title="经典高德道路底图配色">高德标准</button></div></div>
        <div class="popDivider"></div>
        <button type="button" id="openLabelPanelFromMore" class="popJumpBtn"><span>标注大小与密度</span><span>调整 ›</span></button>
        <div class="popActionsGrid">
          <button class="toolBtn active" id="toggleFineMode" title="放大时自动展开区县、街道分片、小区地块与周边配套">街区/小区</button>
          <button class="toolBtn" id="exportPng" title="导出 PNG，含当前图例，省略自选点、自选通勤圈和外部道路底图">导出图片</button>
        </div>
        <div class="popDivider"></div>
        <div class="popLinksRow">
          <button type="button" class="popExtLink" data-guide aria-haspopup="dialog">读图指南与数据来源<span aria-hidden="true">›</span></button>
          <a class="popExtLink" href="https://heroliss.github.io/liss-works/" target="_blank" rel="noopener"><span>作者个人作品站 · Liss Works</span><span>↗</span></a>
        </div>
      </div>

      <div id="budgetPopover" class="budgetPanel hudCard" role="region" aria-label="预算与指标筛选">
        <div class="budgetHead"><span>组合筛选</span><button id="clearBudget" class="linkBtn" type="button">全部重置</button></div>
        <div class="bgSegBtns" role="group" aria-label="预算口径">
          <button type="button" class="scaleModeBtn" data-basis="resale">二手总价</button>
          <button type="button" class="scaleModeBtn" data-basis="newPrice">新房总价</button>
          <button type="button" class="scaleModeBtn" data-basis="estRent">月租</button>
        </div>
        <div class="criterion">
          <label class="estimateSwitch"><input type="checkbox" id="useBudget"><span id="budgetBasisLabel">限制购房总价</span></label>
          <div class="popRow"><label for="budgetTotal">购房预算</label><input id="budgetTotal" type="range" min="40" max="2000" step="10" value="180"><output for="budgetTotal" id="budgetTotalVal"></output></div>
          <div class="popRow"><label for="budgetArea">目标面积</label><input id="budgetArea" type="range" min="30" max="240" step="5" value="90"><output for="budgetArea" id="budgetAreaVal"></output></div>
          <div class="popRow" hidden><label for="budgetRent">月租预算</label><input id="budgetRent" type="range" min="500" max="20000" step="100" value="3000"><output for="budgetRent" id="budgetRentVal"></output></div>
          <div class="budgetSummary" id="budgetSummary"></div>
        </div>
        <div class="popDivider"></div>
        <div class="budgetHead"><span>所属区域指标</span><small>同时满足勾选项</small></div>
        <div class="criterion marketRule">
          <label class="estimateSwitch"><input type="checkbox" id="useIncome"><span>房价收入比不超过</span></label>
          <output for="limitIncome" id="limitIncomeVal"></output>
          <input id="limitIncome" type="range" aria-label="房价收入比不超过" min="2" max="50" step="0.5" value="10">
        </div>
        <div class="criterion marketRule">
          <label class="estimateSwitch"><input type="checkbox" id="useYield"><span>年租金回报率至少</span></label>
          <output for="limitYield" id="limitYieldVal"></output>
          <input id="limitYield" type="range" aria-label="年租金回报率至少" min="0.5" max="8" step="0.1" value="3">
        </div>
        <div class="criterion marketRule">
          <label class="estimateSwitch"><input type="checkbox" id="useDrawdown"><span>相对峰值跌幅至少</span></label>
          <output for="limitDrawdown" id="limitDrawdownVal"></output>
          <input id="limitDrawdown" type="range" aria-label="相对峰值跌幅至少" min="0" max="80" step="1" value="20">
        </div>
        <p class="filterHelp">拖动即启用。预算按当前快照计算。部分区县指标由城市数据推算，缺少所选指标的区域将被排除。</p>
        <div class="filterResult" id="filterResult" aria-live="polite"></div>
      </div>

      <div id="radiusPopover" class="radiusPanel hudCard">
        <div class="budgetHead"><span id="radiusTitleSpan">都市通勤圈 · 任意点测距</span><button id="closeRadius" class="linkBtn" type="button">关闭</button></div>
        <div class="poiSearchRow">
          <input id="commutePoiInput" class="aiInput" type="text" placeholder="搜写字楼/地铁站/地名设圆心 (如 深圳湾科技生态园)">
          <button id="commutePoiBtn" type="button" class="miniBtn active">设圆心</button>
        </div>
        <div id="commutePoiCandidates" class="poiCandList" style="display:none"></div>
        <div class="commuteActionRow">
          <button type="button" id="toggleFreeClickBtn" class="miniBtn active" title="开启后点击地图任意位置即可设为圆心，也可直接拖拽地图上的起点图钉">点图自由设圆心: 开</button>
          <button type="button" id="commuteMyLocBtn" class="miniBtn" title="获取当前定位设为通勤圆心">定位当前处</button>
        </div>
        <div class="ringModeBar" role="group" aria-label="通勤圈半径档位">
          <button type="button" class="ringModeBtn active" data-rmode="auto" title="随地图放大自动缩小通勤圈半径">自动</button>
          <button type="button" class="ringModeBtn" data-rmode="micro">1/2/3km</button>
          <button type="button" class="ringModeBtn" data-rmode="street">2/5/10km</button>
          <button type="button" class="ringModeBtn" data-rmode="urban">5/10/20km</button>
          <button type="button" class="ringModeBtn" data-rmode="metro">15/30/50km</button>
        </div>
        <div id="radiusAnchorInfo" class="budgetSummary">可直接点击地图任意位置、拖拽地图起点图钉或输入大厦名称设为圆心；放大地图自动切换至 1–10km 精细圈。</div>
        <div id="radiusRingStats" class="ringStatGrid"></div>
        <div id="radiusArbitrage" class="arbList"></div>
      </div>
    </div>
    </div>
    <div class="hudSubStack">
      <div class="metricTabs" role="tablist" aria-label="地图指标切换">
        <button class="metricTab active" role="tab" aria-selected="true" data-metric="resale" title="各地二手住宅参考均价，月度样本优先">二手参考</button>
        <button class="metricTab" role="tab" aria-selected="false" data-metric="newPrice" title="各地在售新建住宅参考均价">新房均价</button>
        <button class="metricTab" role="tab" aria-selected="false" data-metric="estRent" title="整租按同室数挂牌、面积折算或估算。合租优先用单间挂牌（元/月）">月租参考</button>
        <button class="metricTab" role="tab" aria-selected="false" data-metric="yoy" title="与去年同期相比的房价涨跌幅">同比涨跌</button>
        <button class="metricTab" role="tab" aria-selected="false" data-metric="rentYield" title="年租金除以房价的现金流回报率">租金回报</button>
        <button class="metricTab" role="tab" aria-selected="false" data-metric="priceToIncome" title="当地普通家庭买一套90㎡住宅所需年数">房价收入比</button>
        <button class="metricTab" role="tab" aria-selected="false" data-metric="drawdown" title="当前房价相比近十年最高点的回调幅度">峰值回撤</button>
        <button class="metricTab" role="tab" aria-selected="false" data-metric="spread" title="新房相比同区二手房的倒挂或溢价幅度">一二手价差</button>
      </div>
      <select id="moreMetrics" aria-label="更多地图指标"></select>
      <div class="presetBar">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 10c0 5-7 11-7 11s-7-6-7-11a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.5"/></svg>
        <select id="presetSelect" aria-label="快速定位城市群">
          ${(config.viewPresets || []).map(preset => `<option value="${esc(preset.id)}">${esc(preset.label)}</option>`).join("")}
          <option value="" disabled>切换区域</option>
        </select>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
      </div>
    </div>
    </div>

    <div class="zoomTools hudCard" role="group" aria-label="缩放与复位">
        <button class="toolBtn" id="zoomIn" title="放大地图 (+)" aria-label="放大地图"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button>
        <button class="toolBtn" id="zoomOut" title="缩小地图 (-)" aria-label="缩小地图"><svg viewBox="0 0 24 24"><path d="M5 12h14"/></svg></button>
        <button class="toolBtn" id="reset" title="回到初始全国视角 (R)" aria-label="重置视图"><svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg><span class="btnTxt">重置</span></button>
    </div>
    <div id="timelineDock" class="timelineDock hudCard" aria-label="近12个月房价时光机">
      <button type="button" id="tlPlayBtn" class="tlPlayBtn" title="自动播放或暂停月度演变" aria-label="播放"><svg id="tlPlayIcon" viewBox="0 0 24 24"><polygon points="6 4 20 12 6 20 6 4"/></svg></button>
      <span id="tlMonthLabel" class="tlMonth num">--</span>
      <input id="tlSlider" class="tlSlider" type="range" min="0" max="11" step="1" value="11" aria-label="选择历史月份">
      <button type="button" id="tlModeBtn" class="miniBtn" title="切换显示当月绝对均价或较首月累计涨跌幅">当月均价</button>
      <button type="button" id="tlCloseBtn" class="linkBtn" title="退出时光轴回放">退出</button>
    </div>
    <div id="scoutAnchor" hidden>
      <div id="scoutDock" class="hudCard" role="group" aria-label="选房工具">
        <button type="button" id="scoutToggle" aria-controls="scoutPanel" aria-expanded="false" title="按类别筛选选房周边">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 10c0 5-7 12-7 12S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.6"/></svg>
          <span id="scoutLabel">选房周边</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
        </button>
        <button type="button" id="distanceReset" hidden>清除条件</button>
        <button type="button" id="coverageToggle" aria-pressed="false" aria-controls="coverageLegend" title="区分成交、挂牌、估算与没有价格的住宅">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m2 7 10-5 10 5-10 5Zm0 5 10 5 10-5M2 17l10 5 10-5"/></svg>数据覆盖
        </button>
        <button type="button" id="pickSite" title="没找到小区时，选一个位置查看周边并加入对比" aria-label="自选看房点" aria-pressed="false">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7.5"/><path d="M12 1v5m0 12v5M1 12h5m12 0h5"/><circle cx="12" cy="12" r="1.5"/></svg><span>选点</span>
        </button>
        <button type="button" id="retryNearby" hidden title="重新加载未能读取的地图数据" aria-label="重试加载周边数据">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 5v6h-6M20 11a8 8 0 1 0 0 4"/></svg><span>重试</span>
        </button>
      </div>
      <div id="scoutQuick" class="hudCard" hidden>
        <button type="button" id="scoutAll" aria-label="恢复综合标记，保留距离条件" title="恢复综合标记，保留距离条件">
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8m0-8-8 8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
        </button>
      </div>
      <button type="button" id="estateLauncher" class="hudCard" hidden aria-haspopup="dialog"></button>
      <div id="pickToolbar" class="hudCard" hidden>
        <span>点地图，或移动到准星处</span>
        <button type="button" class="miniBtn" id="pickCenter">选中心</button>
        <button type="button" class="linkBtn" id="pickCancel">取消</button>
      </div>
      <div id="pickTarget" aria-hidden="true" hidden>
        <svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="11"/><path d="M20 1v12m0 14v12M1 20h12m14 0h12"/><circle cx="20" cy="20" r="1.5"/></svg>
      </div>
      <section id="scoutPanel" class="scoutSheet hudCard" aria-label="选房周边" hidden>
        <div class="scoutHead"><b>选房周边</b>
          <button type="button" class="linkBtn" id="scoutJump" aria-controls="scoutList scoutLines" hidden>看最近 ↓</button>
          <button type="button" class="linkBtn" id="shareViewport" aria-haspopup="dialog">分享视野</button><button type="button" id="scoutClose" class="linkBtn">收起</button></div>
        <div id="scoutGroups" role="group" aria-label="周边类别"></div>
        <div id="scoutKey" role="group" aria-label="图例，点击单独显示此类设施" hidden></div>
        <div id="distanceChips" hidden></div>
        <div id="scoutTools">
          <select id="scoutKind" aria-label="选择具体设施"></select>
          <button type="button" id="scoutMixOpen" aria-haspopup="dialog" aria-controls="scoutMix" title="跨类别自由组合周边图标">
            <svg width="15" height="15" viewBox="0 0 20 20" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="5.6" cy="5.6" r="3.4"/><rect x="11.1" y="2.2" width="6.8" height="6.8" rx="1.6"/><path d="m5.6 10.7 4 4-4 4-4-4zM11 14.6h7M14.5 11v7"/></g></svg>
            组合
          </button>
          ${nearbyIconControls("scoutPoiSize")}
        </div>
        <div id="distanceControls" hidden>
          <select id="distanceMode" aria-label="靠近或排除已标近邻">
            <option value="include">靠近</option><option value="exclude">避开已标</option>
          </select>
          <select id="distanceRadius" aria-label="小区到设施的筛选半径"></select>
          <button type="button" id="distanceAdd">筛附近小区</button>
        </div>
        <p id="distanceNote" hidden></p>
        <div class="scoutHead scoutResultsHead">
          <span id="scoutSummary"></span>
          <div id="scoutOrder" role="group" aria-label="周边列表显示方式" hidden>
            <button type="button" data-order="types" aria-pressed="true">各类最近</button>
            <button type="button" data-order="distance" aria-pressed="false" title="按直线距离显示最近五处，同类同名只显示最近一处">按距离</button>
          </div>
          <button type="button" id="scoutEnable" class="linkBtn" hidden>开启标注</button>
        </div>
        <div id="scoutList"></div>
        <div id="scoutLines" hidden></div>
        <p id="scoutNote"></p>
      </section>
      <section id="featureInfo" class="scoutSheet hudCard" tabindex="-1" aria-label="地图要素详情" hidden>
        <div class="scoutHead" id="featureHead"><span id="featureType"></span>
          <select id="stationRadius" aria-label="按本站直线距离筛小区" title="按本站直线距离筛小区，沿线切换车站时同步更新" hidden></select>
          <button type="button" id="stationReturn" class="linkBtn" hidden></button>
          <button type="button" id="featureClose" class="linkBtn">关闭</button></div>
        <h3 id="featureTitle"></h3>
        <div id="stationTrip" hidden></div>
        <div id="stationExits" hidden><div id="exitList"></div></div>
        <p id="featureSummary"></p>
        <div id="featureNearby"></div>
        <div class="scoutHead"><a id="featureSource" target="_blank" rel="noopener noreferrer">OSM 原记录 ↗</a>
          <button type="button" id="featureCommute" class="linkBtn">设为通勤起点</button>
          <button type="button" id="featureCenter" class="linkBtn">移到中心</button></div>
      </section>
    </div>
    <svg id="map" tabindex="0" role="group" aria-label="房价地图，方向键平移，加减键缩放，R 键回到全国" viewBox="${mapViewBox.x.toFixed(1)} ${mapViewBox.y.toFixed(1)} ${mapViewBox.w.toFixed(1)} ${mapViewBox.h.toFixed(1)}" preserveAspectRatio="xMidYMid meet">
      <g id="viewport">
        <g id="tileLayerA" class="tileBuffer active"></g>
        <g id="tileLayerB" class="tileBuffer"></g>
        <g id="priceOverlay">
          <g id="regionLayer">${svgRegions.map(r => `<path id="${r.id}" class="${regionClasses(r)}" data-prov="${esc(r.province)}" fill-rule="evenodd" d="${r.d}" fill="${r.fill}"></path>`).join("")}</g>
          <g id="detailLayer"></g>
          <defs id="streetZoneDefs"></defs>
          <g id="streetZoneLayer"></g>
        </g>
        <g id="contextLayer"></g>
        <g id="lineLayer" pointer-events="none"></g>
        <g id="microFootprintLayer"></g>
        <g id="cityBoundaries">${cityBoundaries.map(r => `<path id="${r.id}" class="cityBoundary" d="${r.d}"></path>`).join("")}</g>
        <g id="detailBoundaries"></g>
        <g id="streetZoneBoundaries"></g>
        <g id="metroLineLayer"></g>
        <g id="commuteRingLayer"></g>
        <g id="highlightLayer">
          <path id="selectedPulse" class="highlightPath"></path>
          <path id="selectedHighlight" class="highlightPath"></path>
          <path id="hoverHighlight" class="highlightPath"></path>
          <g id="hoverSubHighlightGroup"><path id="hoverSubHighlight" class="highlightPath"></path></g>
        </g>
        <g id="cityLabels">${cityLabels.map(item => `<text class="cityLabel" x="${item.x}" y="${item.y}" text-anchor="middle">${esc(item.label)}</text>`).join("")}</g>
        <g id="detailLabels">${svgRegions.filter(r => r.price).map(r => `<text class="detailLabel" data-id="${r.id}" x="${r.cx}" y="${r.cy}" data-min-scale="${r.labelMinScale}" text-anchor="middle">${detailLabelText(r)}</text>`).join("")}</g>
        <g id="dynamicLabels"></g>
        <g id="compoundLabelLayer"></g>
        <g id="metroStationLayer"></g>
        <g id="microPoiLayer"></g>
        <g id="streetPlateLayer"></g>
        <g id="communityPinLayer"></g>
        <g id="estateMarkers"></g>
        <g id="poiFocusLayer" pointer-events="none"></g>
        <g id="siteMarkerLayer" pointer-events="none"></g>
        <g id="commuteOriginLayer"></g>
      </g>
    </svg>

    <section id="coverageLegend" class="hudCard" aria-label="数据覆盖图例" hidden>
      <div class="scoutHead">
        <button type="button" id="coverageFold" aria-controls="coverageBreakdown" aria-expanded="true" title="收起图例">
          <b id="coverageTitle">样本地块</b><span id="coverageSample"></span><span id="coverageRatio"></span>
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 6l5 5 5-5" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.6"/></svg>
        </button>
        <button type="button" id="coverageClose" class="linkBtn">返回价格</button>
      </div>
      <div id="coverageBreakdown">
        <div class="coverageTools">
          <div id="coverageViews" role="group" aria-label="覆盖图分色依据">
            <button type="button" aria-pressed="true" data-coverage-view="price" aria-controls="coverageOrigins">地图取值</button>
            <button type="button" aria-pressed="false" data-coverage-view="pairs" aria-controls="coverageOrigins">买租覆盖</button>
          </div>
          <button type="button" class="linkBtn" id="shareCoverage" aria-haspopup="dialog" title="分享覆盖视野与突出类别">
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="5" cy="10" r="2.5"/><circle cx="15" cy="4.5" r="2.5"/><circle cx="15" cy="15.5" r="2.5"/><path d="M7.2 8.8l5.6-3.1m-5.6 5.5 5.6 3.1"/></svg>分享
          </button>
        </div>
        <div class="coverageGrid" id="coverageOrigins" role="group" aria-label="按地图当前取值分色，选择一项突出显示，再选取消">
          <button type="button" data-cover-kind="paired" hidden><span>两者都有</span><b></b></button>
          <button type="button" data-cover-kind="saleOnly" hidden><span>仅买卖</span><b></b></button>
          <button type="button" data-cover-kind="rentOnly" hidden><span>仅整租</span><b></b></button>
          <button type="button" data-cover-kind="neither" hidden><span>均未覆盖</span><b></b></button>
          <button type="button" data-cover-kind="trade"><span>成交</span><b></b></button>
          <button type="button" data-cover-kind="offer"><span>逐套挂牌</span><b></b></button>
          <button type="button" data-cover-kind="reference"><span>平台参考</span><b></b></button>
          <button type="button" data-cover-kind="estimate"><span>周边估算</span><b id="coverageEst"></b></button>
          <button type="button" data-cover-kind="regional"><span>区域参考</span><b id="coverageRegional"></b></button>
          <button type="button" data-cover-kind="withheld"><span>暂不估价</span><b id="coverageWithheld"></b></button>
        </div>
        <div id="coverageCriteria" hidden></div>
        <div class="coverageGrid coverageExtra">
          <span class="hasLand">无价地块 <b id="coverageLand"></b></span><span class="hasBuilding">独立楼栋 <b id="coverageBuilding"></b></span>
          <span class="hasPublic" title="能与公开记录核对的地块或楼栋，按轮廓计数" hidden>公开记录 <b id="coveragePublic"></b></span>
        </div>
      </div>
      <div id="coverageStatus" role="status"></div>
    </section>
    <div class="legend hudCard">
      <div class="legendHead">
        <button type="button" id="legendToggle" aria-expanded="false" title="展开色阶设置"><span id="scaleModeText">智能色阶</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 15 6-6 6 6"/></svg></button>
        <span id="legendTitle" class="legendTitle">二手住宅参考均价（万/㎡）</span>
        <div class="scaleModeBar" role="group" aria-label="色阶模式">
          <button type="button" id="scaleModeAuto" class="scaleModeBtn active" title="放大后按附近的价格分布调整，相邻视野可共用分档">智能</button>
          <button type="button" id="scaleModeViewport" class="scaleModeBtn" title="在任意缩放层级按当前视野首尾分位最大化拉开色差（点击可重新贴合当前画面）">局部</button>
          <button type="button" id="scaleModeGlobal" class="scaleModeBtn" title="锁定全国统一固定色阶，便于跨城同标尺对比">全国</button>
          <button type="button" id="toggleRangeDim" class="scaleModeBtn" title="开启后将在地图置灰超出下方双滑块区间外的区域与小区">超界淡化</button>
        </div>
      </div>
      <div id="legendExplain" class="legendExplain">颜色越暖代表二手房价越高；滚动滚轮放大地图会自动展开区县、街道、地铁网与代表小区。</div>
      <div id="scaleStabilityControls">
        <div class="stabilityHead">
          <label for="scaleStability">色阶稳定度 <output id="scaleStabilityValue" for="scaleStability">60%</output></label>
          <button id="lockScale" class="scaleModeBtn" type="button" aria-pressed="false">锁定当前色阶</button>
        </div>
        <div id="scaleStabilityRow" class="opacityControl"><span>跟随视野</span><input id="scaleStability" type="range" min="0" max="100" step="1" value="60" aria-describedby="stabilityHint"><span>扩大范围</span></div>
        <div id="stabilityHint"></div>
      </div>
      <div id="legendDistBar" class="legendDistBar" title="当前各色阶样本占比分布"></div>
      <div id="swatches" class="swatches">${colors.map((c, i) => `<button type="button" class="swatchBtn" data-bin="${i}" style="background:${c}" aria-label="筛选区间 ${legendLabel(i, breaks, colors)}"></button>`).join("")}</div>
      <div id="legendLabels" class="legendLabels">${colors.map((_, i) => `<span>${legendLabel(i, breaks, colors)}</span>`).join("")}</div>
      <div class="dualRangeBar" role="group" aria-label="首尾双滑块自定义颜色区间">
        <span id="rangeMinVal" class="rangeEndVal">0.55万</span>
        <div class="dualTrackWrap">
          <div class="dualTrackBg"></div>
          <div id="dualTrackFill" class="dualTrackFill"></div>
          <input id="rangeMinSlider" class="dualInput" type="range" min="0" max="1000" step="1" value="0" aria-label="颜色区间下限">
          <input id="rangeMaxSlider" class="dualInput" type="range" min="0" max="1000" step="1" value="1000" aria-label="颜色区间上限">
        </div>
        <span id="rangeMaxVal" class="rangeEndVal">9.0万+</span>
      </div>
      <div class="legendFoot">
        <span class="legendFootLeft"><button type="button" id="bgFocusBtn" class="scaleModeBtn" title="局部放大时自动淡出大区域背景色，把颜色焦点让给小区地块；点击可手动切换">底色:自动淡出</button><span id="legendLineSample"><i class="dashSample"></i> 沿用上级均价</span></span>
        <span class="legendHint"><span id="legendFilterTip">拖动首尾滑块或点色块调色差</span><button id="clearBinFilter" class="linkBtn" style="display:none" type="button">重置筛选</button></span>
      </div>
    </div>

    <div class="hudBottomRight">
      <button type="button" id="scsInset" class="scsInset hudCard" title="点击定位南海诸岛 / 再次点击返回全国">
        <svg viewBox="${scsViewBox}" preserveAspectRatio="xMidYMid meet">
          ${scsOutlines.map(o => `<use href="#${o.id}"></use>`).join("")}
        </svg>
        <span class="scsLabel">南海诸岛</span>
      </button>
      <nav id="navBreadcrumb" class="navBreadcrumb hudCard" aria-label="地图层级返回导航"><span class="crumbCur">全国总览</span></nav>
      <div id="scaleBadge" class="scaleBadge hudCard">
        <span id="mapScale" title="按地图中心纬度估算直线距离"><span id="scaleLength"></span><i></i></span>
        <span id="scaleStatus">城市级视图 · 放大自动加载区县</span>
      </div>
      <a href="https://www.openstreetmap.org/copyright" id="osmCredit" target="_blank" rel="noopener" aria-label="© OpenStreetMap 贡献者" hidden>© OpenStreetMap<span> 贡献者</span></a>
      <div id="tileAttribution" class="tileAttribution hudCard">底图 © 腾讯地图</div>
    </div>

  </section>

  <aside id="sidebar" class="side" aria-label="区域房价与租房决策工作台">
    <div class="sideScroll">
      <div class="sideSearch">
        <div class="searchRow">
          <div class="searchWrap">
            <svg class="searchIcon" aria-hidden="true" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.8"/><path d="m15.5 15.5 5.2 5.2"/></svg>
            <input id="search" autocomplete="off" maxlength="80" class="search" type="search" placeholder="搜城市、区县、地铁站或小区" aria-label="搜索城市、区县、街道商圈或小区">
            <button id="searchClear" class="searchClear" type="button" aria-label="清空搜索">×</button>
          </div>
          <select id="provFilter" class="provSelect" aria-label="按省份筛选"><option value="">全部省份</option></select>
          <button id="jumpToMap" type="button" class="miniBtn" aria-label="返回地图">地图 ↑</button>
        </div>
      </div>
      <div class="intentBar" role="group" aria-label="买房或租房模式切换">
        <button type="button" class="intentBtn active" aria-pressed="true" data-intent="buy">买房置业</button>
        <button type="button" class="intentBtn" aria-pressed="false" data-intent="rent">租房安居</button>
        <button type="button" class="intentActionBtn" id="openHomeLookup" data-lookup aria-haspopup="dialog" aria-controls="homeLookup">小区查价</button>
        <button type="button" class="intentActionBtn" id="openMatchmakerBtn" title="填写预算与上班地点，自动筛选最适合您的片区">帮我找房</button>
      </div>
      <div id="matchmakerMount"></div>

      <div class="kpiWrap">
        <div class="kpiHeadRow">
          <span id="kpiScopeTitle">全国城市基准统计</span>
          <button type="button" id="toggleKpiViewport" class="linkBtn" title="切换随地图视野实时联动或锁定全国总览">视野联动: 开</button>
        </div>
        <div class="kpiStrip" id="kpiStrip">
          <div class="kpiItem"><div class="kpiLabel">中位单价</div><div class="kpiVal" id="kpiMedian">--</div></div>
          <div class="kpiItem"><div class="kpiLabel">中位租金回报</div><div class="kpiVal" id="kpiYield">--</div></div>
          <div class="kpiItem"><div class="kpiLabel">中位收入比</div><div class="kpiVal" id="kpiPti">--</div></div>
          <div class="kpiItem"><div class="kpiLabel">统计样本</div><div class="kpiVal" id="kpiCount">--</div></div>
        </div>
      </div>

      <div id="selected" class="dossier"></div>
      <section id="localDirectory" hidden aria-label="视野内的小区">
        <div class="quickTitle">
          <strong id="directoryCount"></strong>
          <select aria-label="小区排序" id="directorySort">
            <option value="samples">有样本优先</option>
            <option value="count" id="countSort" hidden>样本多的在前</option>
          <option value="lease" id="leaseSort" hidden>整租单价从低到高</option>
            <option value="asc">数值从低到高</option>
            <option value="desc">数值从高到低</option>
            <option value="near">离地图中心最近</option>
            <option value="proximity" id="distanceSort" hidden>离配套最近</option>
          </select>
        </div>
        <div id="sampleControls" hidden>
          <div class="sampleOptions">
            <select id="sampleLayout" class="layoutChoice" aria-label="小区租住户型" hidden></select>
            <select id="sampleSize" class="layoutChoice" aria-label="小区挂牌面积，含起始面积，不含上限" hidden></select>
            <div id="sampleChoices" role="group" aria-label="小区数据来源"></div>
          </div>
          <div class="quoteFilter" id="saleEvidence" hidden>
            <label for="saleEvidenceChoice">价格依据</label>
            <select id="saleEvidenceChoice" class="layoutChoice">
              <option value="direct">全部样本，含平台参考价</option>
              <option value="observed">仅成交或逐套挂牌</option>
              <option value="observed3">成交或逐套挂牌，单项 ≥3 条</option>
              <option value="paired">买租同看 · 整租有日期</option>
              <option value="paired3">买租同看 · 双方各 ≥3 条</option>
            </select>
          </div>
          <div class="quoteFilter" id="saleSizeFilter" hidden>
            <select id="dealPeriod" class="layoutChoice" aria-label="成交时段" hidden></select>
            <label for="saleSize">成交面积</label>
            <select id="saleSize" class="layoutChoice"></select>
          </div>
          <div class="quoteFilter" id="saleReview" hidden>
            <label><input id="verifiedOnly" type="checkbox"> 只看逐套核对过日期和单价的挂牌</label>
            <span id="verifiedSummary"></span>
            <div class="verifiedCriteria">
              <select id="saleMinimum" class="layoutChoice" aria-label="小区最少出售挂牌条数" hidden>
                <option value="1">至少 1 条</option>
                <option value="3">至少 3 条</option>
              </select>
              <select id="saleDays" class="layoutChoice" aria-label="在售挂牌日期范围" hidden></select>
            </div>
          </div>
          <div class="quoteFilter" id="leaseTime" hidden>
            <label><input id="datedOnly" type="checkbox"> 只看房源页标有日期的挂牌</label>
            <span id="roomDates" hidden>单间挂牌日期</span>
            <span id="dateSummary"></span>
            <select id="leaseDays" class="layoutChoice" aria-label="整租房源标注日期范围" hidden></select>
          </div>
          <div id="parcelTally" hidden>
            <b id="parcelSampled"></b><button type="button" class="linkBtn" id="parcelEstimated" aria-controls="unpricedPanel" aria-expanded="false"></button>
            <button type="button" class="linkBtn" id="unpricedToggle" aria-controls="unpricedPanel" aria-expanded="false"></button>
          </div>
          <div id="parcelEvidence" hidden>
            <button type="button" id="parcelCheck"></button>
            <button type="button" class="linkBtn" id="parcelRest" aria-controls="unpricedPanel" aria-expanded="false"></button>
          </div>
          <div id="unpricedPanel" hidden>
            <p id="unpricedNote"></p>
            <div id="unpricedList" class="referenceList" role="group" aria-labelledby="unpricedToggle"></div>
          </div>
          <div class="sampleCaption">
            <span id="sampleSummary"></span>
            <button type="button" class="linkBtn" id="sampleStats" aria-expanded="false" aria-controls="sampleBreakdown" hidden>覆盖明细</button>
            <button type="button" class="linkBtn" id="retryHomes" hidden>重试</button>
          </div>
          <div id="sampleBreakdown" hidden></div>
          <details id="signedDirectory" class="rentReferences" hidden>
            <summary id="signedHeading"></summary>
            <p>我爱我家公开签约，按房屋室数分组。未区分整租与合租，单独列出，不计入整租挂牌或估算。</p>
            <div class="signedTools">
              <input type="search" id="signedSearch" autocomplete="off" aria-label="筛选租赁签约小区" placeholder="查签约小区">
              <select class="layoutChoice" id="signedRooms" aria-label="签约房屋室数">
                <option value="">全部室数</option>
                ${[1, 2, 3, 4, 5, 6].map(n => `<option value="${n}">${n} 室</option>`).join("")}
              </select>
              <button type="button" id="exportSigned" class="linkBtn">导出签约</button>
            </div>
            <div id="signedList" class="referenceList" role="group" aria-labelledby="signedHeading"></div>
          </details>
          <details id="guideDirectory" class="rentReferences" hidden>
            <summary id="guideHeading"></summary>
            <p id="guideHelp"></p>
            <input type="search" id="guideSearch" autocomplete="off" aria-label="按小区名或街道筛选历史对照" placeholder="查小区名或街道">
            <div id="guideList" class="referenceList" role="group" aria-labelledby="guideHeading"></div>
          </details>
        </div>
        <div id="distanceTitle" hidden></div>
        <div id="directoryEntries"></div>
        <div class="directoryFooter">
          <span id="directoryRange"></span>
          <button class="miniBtn" id="exportParcels" type="button" title="导出视野内所有符合筛选的小区，包括其他页">导出小区</button>
          <button class="miniBtn" id="directoryPrev" type="button">上一页</button>
          <button class="miniBtn" id="directoryNext" type="button">下一页</button>
        </div>
      </section>

      <div class="filterBlock">
        <div class="subFilterRow">
          <div class="scopePills" role="group" aria-label="层级筛选">
            <button type="button" class="scopePill active" data-scope="all" title="城市与区县独立报价。沿用上级均价的地区可按名称搜索">综合</button>
            <button type="button" class="scopePill" data-scope="city">城市</button>
            <button type="button" class="scopePill" data-scope="district">区县样本</button>
            <button type="button" class="scopePill" data-scope="fav" id="favScopeBtn">已收藏</button>
          </div>
          <button type="button" id="exportCsv" class="miniBtn" title="导出已筛选的区域列表">导出 CSV</button>
        </div>
        <div class="listMeta">
          <span id="listSummary" aria-live="polite">正在加载样本…</span>
          <select id="sortSelect" aria-label="排序方式">
            <option value="metricDesc">数值从高到低</option>
            <option value="metricAsc">数值从低到高</option>
            <option value="chgDesc">同比涨幅优先</option>
            <option value="chgAsc">同比跌幅优先</option>
            <option value="yieldDesc">租金回报优先</option>
            <option value="ptiAsc">房价收入比低</option>
          </select>
        </div>
      </div>

      <div id="rows" class="rows"></div>
      <div class="authorCard">
        <div class="authorHead"><span class="authorTag">Liss Works</span><strong>关于本图与快速上手</strong></div>
        <p class="authorDesc">由 Liss 独立设计与开发。初次使用可先看四步交互演示与找房教学，也欢迎访问我的个人作品站查看更多工具与作品。</p>
        <div class="authorLinks">
          <a class="authorLink primary" href="https://heroliss.github.io/liss-works/projects/china-house-price-map/" target="_blank" rel="noopener">四步上手指南 ↗</a>
          <a class="authorLink" href="https://heroliss.github.io/liss-works/" target="_blank" rel="noopener">更多作品 · Liss Works ↗</a>
          <a class="authorLink" href="https://github.com/heroliss/china-house-price-map" target="_blank" rel="noopener">GitHub 源码 ↗</a>
        </div>
      </div>
      <div class="notes">挂牌与估算仅供比较，成交价格、贷款条件和实际路线请另行核实。<button class="linkBtn" type="button" data-guide aria-haspopup="dialog">读图指南与数据来源</button></div>
    </div>
  </aside>
</main>

<dialog id="scoutMix" aria-labelledby="scoutMixTitle" aria-describedby="scoutMixTip">
  <header>
    <div><h2 id="scoutMixTitle">组合周边图标</h2><p id="scoutMixTip">多类设施一起看，保留距离条件。</p></div>
    <button type="button" class="miniBtn" id="scoutMixCancel" aria-label="取消，返回选房周边">取消</button>
  </header>
  <div class="mixPresets" role="group" aria-label="快速选择">
    <button type="button" data-mix-kinds="subway exit">地铁和出入口</button>
    <button type="button" data-mix-kinds="exit bus market shop park hospital">通勤生活</button>
    <button type="button" data-mix-kinds="kindergarten school library park sports hospital">亲子生活</button>
    <button type="button" data-mix-kinds="factory workshop industry plant waste sewage quarry port depot">环境核实</button>
  </div>
  <div id="scoutMixList"></div>
  <footer>
    <span id="scoutMixCount" role="status"></span>
    <button type="button" class="linkBtn" id="scoutMixClear">清空</button>
    <button type="button" id="scoutMixApply">在地图上看</button>
  </footer>
</dialog>
<dialog id="homeLookup" aria-labelledby="lookupTitle">
  <div class="lookupTop">
    <div class="lookupName">
      <svg aria-hidden="true" viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 19V5a2 2 0 0 1 2-2h10v5M6.5 7H8m3 0h.2m-4.7 4H8m-1.5 4H8M2 19h7"/><circle cx="15.5" cy="15" r="4.5"/><path d="m19 18 3 3"/></svg>
      <h2 id="lookupTitle">小区查价</h2><span id="lookupCaption"></span>
    </div>
    <div class="lookupTopActions">
      <button class="miniBtn" type="button" id="openHistoryBook" aria-haspopup="dialog" title="查深圳、广州、江门和中山的政府历史参考表">官方历史表</button>
      <button class="miniBtn" type="button" id="lookupClose" aria-label="关闭小区查价">关闭</button>
    </div>
  </div>
  <div class="lookupForm">
    <div class="lookupFields">
      <select id="lookupCity" aria-label="查价城市"></select>
      <select id="lookupDistrict" aria-label="查价区县"><option value="">全部区县</option></select>
      <div class="lookupText">
        <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="10" cy="10" r="6.8"/><path d="m15 15 6 6"/></svg>
        <input type="search" id="lookupQuery" maxlength="64" placeholder="搜小区名、分期或原名" aria-label="查找小区和分期" autocomplete="off">
        <button id="lookupClear" type="button" aria-label="清空查价关键词" hidden>×</button>
      </div>
    </div>
    <div class="lookupFilters">
      <div class="lookupKinds" role="group" aria-label="价格依据">
        <button type="button" data-book="all" aria-pressed="true">全部</button>
        <button type="button" data-book="deal" aria-pressed="false">成交</button>
        <button type="button" data-book="ask" aria-pressed="false">出售挂牌</button>
        <button type="button" data-book="rent" aria-pressed="false">整租</button>
        <button type="button" data-book="signed" aria-pressed="false">租赁签约</button>
        <button type="button" data-book="both" aria-pressed="false">买租都有</button>
      </div>
      <div class="lookupOptions">
        <button type="button" class="miniBtn" id="lookupInfo" hidden>项目资料</button>
        <select id="lookupSubject" aria-label="项目类型" hidden><option value="">全部类型</option></select>
        <select id="lookupPeriod" aria-label="查价成交时段" hidden><option value="">成交不限时段</option></select>
        <select id="lookupRooms" aria-label="查价户型" hidden><option value="">不限室数</option></select>
        <select id="lookupDays" aria-label="查价挂牌时段" hidden>
          <option value="">全部日期</option><option value="30">近 30 天</option><option value="90">近 90 天</option>
        </select>
        <select id="lookupBand" aria-label="查价面积段" title="含下限，不含上限。只看面积可核实的样本" hidden><option value="">不限面积</option></select>
        <select id="lookupLocation" aria-label="查价范围" title="常规目录可按位置筛选，特殊项目单独查询">
          <option value="">全部位置</option><option value="map">有地图轮廓</option><option value="extra">仅有名称</option>
        </select>
      </div>
    </div>
  </div>
  <div class="lookupWarn" role="alert" hidden><span></span><button type="button" class="miniBtn" id="lookupRetry">重试</button></div>
  <div class="lookupBody">
    <section class="lookupBrowse" aria-label="查价结果">
      <div class="lookupStats">
        <span id="lookupCount" role="status" aria-live="polite"></span>
        <button type="button" id="lookupMinimum" aria-pressed="false" title="只看所选类别至少有 3 条样本的小区" hidden>样本 ≥3</button>
        <select id="lookupOrder" aria-label="查价排序"></select>
      </div>
      <div id="lookupList" aria-label="小区名称和价格" role="group"></div>
      <div class="lookupPager">
        <button type="button" id="lookupExport" class="linkBtn">导出 CSV</button>
        <span id="lookupPage"></span>
        <button type="button" id="lookupPrev" class="miniBtn" aria-label="上一页查价结果">上页</button>
        <button type="button" id="lookupNext" class="miniBtn" aria-label="下一页查价结果">下页</button>
      </div>
    </section>
    <section class="lookupSheet" aria-label="小区价格明细">
      <button id="lookupBack" class="linkBtn" type="button">‹ 返回查价结果</button>
      <div id="lookupDetail"></div>
    </section>
  </div>
  <div class="lookupHelp" id="lookupHelp">只列成交、租赁签约和有日期的逐套报价。仅有名称的条目不参与地图填色和估算。</div>
</dialog>
<dialog id="historyBook" aria-labelledby="historyHeading" aria-describedby="historyPurpose">
  <header>
    <div>
      <h2 id="historyHeading">官方历史参考表</h2>
      <span id="historyPurpose">仅供历史对照，不计入当前行情。</span>
    </div>
    <button class="miniBtn" type="button" id="historyClose" autofocus>关闭</button>
  </header>
  <div class="historyTools">
    <select id="historyEdition" aria-label="资料版本"></select>
    <select id="historyDistrict" aria-label="历史资料区域"></select>
    <input type="search" id="historyQuery" aria-label="查历史表中的地名或街道" placeholder="搜楼盘、村名或街道" maxlength="64" autocomplete="off">
  </div>
  <div class="historyContext">
    <span id="historyPublisher"></span>
    <details><summary>口径说明</summary><div id="historyBasis"></div></details>
  </div>
  <div class="historyControls">
    <b id="historyCount" role="status" aria-live="polite"></b>
    <select id="historyType" aria-label="历史资料的房屋类别"></select>
    <select id="historyOrder" aria-label="历史资料排序">
      <option value="">原表顺序</option><option value="low">价格从低到高</option><option value="high">价格从高到低</option>
    </select>
  </div>
  <div id="historyMessage" role="status" hidden>
    <span></span>
    <button id="historyReset" type="button" class="linkBtn">清除条件</button>
  </div>
  <ul id="historyRows" aria-label="官方历史资料" tabindex="0"></ul>
  <footer>
    <button id="historyExport" class="linkBtn" type="button">导出 CSV</button>
    <button id="historyPrev" class="miniBtn" type="button">上页</button>
    <span id="historyRange"></span>
    <button id="historyNext" class="miniBtn" type="button">下页</button>
  </footer>
</dialog>
<dialog id="estateCatalog" aria-labelledby="estateTitle">
  <div class="estateHeader">
    <h2 id="estateTitle">楼盘公开记录</h2>
    <button type="button" class="miniBtn" id="estateClose" autofocus>关闭</button>
  </div>
  <p id="estateBasis"></p>
  <div id="estateTools">
    <input id="estateQuery" type="search" aria-label="在公开记录中搜索屋苑或大厦" placeholder="搜楼名或分区">
    <select id="estateRange" aria-label="楼盘公开记录范围">
      <option value="all">全部记录</option>
      <option value="view">当前视野</option>
      <option value="map">可定位</option>
    </select>
  </div>
  <div class="estateFooter">
    <span id="estateTotal" role="status" aria-live="polite"></span>
    <label><input type="checkbox" id="estateLabels" checked>在地图上标识</label>
  </div>
  <div id="estateResults" role="region" tabindex="0" aria-label="楼盘公开记录列表"></div>
  <div id="estateFoot"></div>
</dialog>
<dialog id="viewShareDialog" aria-labelledby="viewShareTitle" aria-describedby="viewShareDescription">
  <h2 id="viewShareTitle">分享当前视野</h2>
  <p id="viewShareCenter"></p>
  <p id="viewShareRules"></p>
  <p id="viewShareDescription">链接含地图中心坐标、缩放、指标、周边类型和距离条件。预算、自填信息及通勤设置不会写入。若地图中心是私人地址，请先移到附近街区。</p>
  <label id="viewShareLock"><input type="checkbox" checked> 在链接中锁定当前分档</label>
  <p id="viewShareLockHint" hidden></p>
  <input id="viewShareUrl" type="text" readonly aria-label="视野链接">
  <div class="siteCommands">
    <button type="button" id="closeViewShare" class="miniBtn">关闭</button>
    <button type="button" id="copyViewShare" autofocus>复制链接</button>
  </div>
</dialog>
<dialog id="siteEditor" aria-labelledby="siteTitle" aria-describedby="siteHelp">
  <form id="siteForm" autocomplete="off" method="dialog">
    <h2 id="siteTitle">自选看房点</h2>
    <div id="siteRegion"></div>
    <p id="siteHelp">可留空，直接比较 2 公里内的周边。自填信息只保留在本页，导出对比时包含名称和报价。</p>
    <label>位置名称<input id="siteName" maxlength="24" autocomplete="off"></label>
    <div class="siteQuotes">
      <label>单价（元/㎡）<input id="sitePrice" type="number" inputmode="numeric" min="1" max="9999999" step="1" placeholder="选填"></label>
      <label>整套月租（元）<input id="siteRent" type="number" inputmode="numeric" min="1" max="9999999" step="1" placeholder="选填"></label>
    </div>
    <div class="siteCommands">
      <button type="button" class="linkBtn" id="siteRepick">重选位置</button>
      <button type="button" class="miniBtn" id="siteCancel">取消</button>
      <button type="submit" id="siteSave" autofocus>加入对比</button>
    </div>
  </form>
</dialog>
<dialog id="mapGuide" aria-labelledby="guideTitle">
  <div class="guideHeader">
    <h2 id="guideTitle">读图指南</h2>
    <button class="miniBtn" type="button" id="closeGuide" autofocus>关闭</button>
  </div>
  <div class="guideBody">
    <div class="guideDate">
      <strong>月均价更新至 ${esc(config.monthlyPeriod || "各地最新一期")}</strong>
      <p>内地挂牌快照统计期 · ${esc(config.pricePeriod || "各来源独立统计")}</p>
      <p>最近合并的行情采集于 ${esc(config.updateLine)}。${config.retainedSources ? "部分来源本次未能更新，已保留原记录。" : "各地采集日期请看区域详情。"}</p>
    </div>
    ${config.marketIndexHtml || ""}
    <h3>从城市看到小区</h3>
    <ol>
      <li>搜索城市、区县或小区，点「定位」。滚轮、双指或 ＋ / − 可缩放，地图获得焦点后用方向键移动。</li>
      <li>打开「图层」，分别调整小区和区域的不透明度。小区调到 0% 可只看边界。「标注」可切换名称和数值或只显示小区。</li>
      <li>点图例色块筛选同一档，重复点击取消。在图例中调节「色阶稳定度」。0% 随视野即时变化，更高的数值让相邻街区共用分档。跨城比较可锁定当前色阶，或切到全国。</li>
      <li>在小区详情点「加入小区对比」，最多并排看四个小区的单价、月供、估算租金和周边，可跨城市。区县对比单独保留。列表导出 CSV 包含筛选后所有页。</li>
    </ol>
    <h3>放大到街区后</h3>
    <p>「选房周边」可筛公交地铁、购物、学校、医疗、公园和环境设施。例如设为靠近地铁出入口 800 米，再排除 200 米内有高速路的小区。最多叠加四项，须同时满足。紫色圆形 M 表示地铁站，蓝色方形车头表示公交站，绿色菱形箭头表示地铁口。可调图标大小或开启「只看图标」。点标记可查来源和附近小区。「分享视野」可预览包含中心坐标和周边条件的链接。在数据覆盖图上点「分享」还会保留分色依据和突出类别。灰线表示道路，金色为高速与干线，虚线为铁路与轨道，蓝线为水系。</p>
    <p>筛选按小区代表点到已标记位置的直线距离，有用地轮廓时也看最近边界，路轨、海岸和河流按线段测距。通勤圈未考虑绕路。排除条件只能排除已标注的设施。请另核实入学资格、实际出入口、窗外视野、排放和噪声。</p>
    <p>「数据覆盖」按住宅轮廓的代表点计数。一个小区可能分为多个地块，列表会合并同一小区的分块。灰色轮廓可能是缺价、特殊用途或暂时无法核实的住宅，不参与估算、分档和中位数。</p>
    <p>「一二手价差」只比较同一期的二手房与新房均价。详情中的两家平台报价按同月比较，缺少同月值时保留各自月份。当前月价格仍可能修订。</p>
    <h3>怎样看小区样本</h3>
    <p>二手价可切到「仅样本」再选「成交或逐套挂牌」，排除小区参考价和估算。需要多条依据时选「单项 ≥3 条」。成交按渠道分别计数，避免把不同平台上同一笔交易重复相加。</p>
    <p>租金可按室数和面积只看整套月租。勾选有日期的挂牌后可缩短回溯天数。在「报价」勾选逐套挂牌后，可同时选面积、日期和最少条数。天数从小区的核对日倒推，过期、未标日的报价不计入筛选后的价格与数量。更新日不等于首发日，页面可能已经下架。南京、宁波的公示挂牌按挂牌方报价显示。宁波挂牌页的同类成交示例缺少具体交易日，仅供单独对照。</p>
    <p>展开小区详情的「附近」列表，可按距离或价格查看同区 2 公里内的样本。至少 5 个小区有同类价格时显示分布。下、上四分位分别表示从低到高排在 25%、75% 位置的价格，每个小区计一次。</p>
    <p>「单间」只统计明确合租的每间月租。选「仅单间挂牌」可排除面积折算。主卧与次卧的租金可能相差很大，详情中可查房间类型和原报价。</p>
    <p>深圳二手价下可查 2021 年官方参考价。历史参考价和参考租金另列，按名称或街道搜索后点小区可查原表，均不进入当前样本和估算。</p>
    <p>打开「覆盖明细」可看当前列表里各来源的小区数和实际填色依据。挂牌是房东或经纪人的开价。成交取自公开统计与平台签约记录，不能代表全部交易。条数少、房型或用途混杂时，建议再核对原页面。</p>
    <h3>哪些数字是估算</h3>
    <p>「市均」或「上级」表示沿用所属城市、县市或大片区的数据。「≈」表示小区估算、月租或历史折算。小区轮廓来自开放地图，新补充的记录按区划、名称和轮廓编号匹配，仍需核对地址和分期。缺少小区样本时，参考同区周边的多笔成交、挂牌或平台参考价，再结合本区均价和附近板块估算。挂牌、平台均价、估算和实际成交价可能有较大差异。</p>
    <p>综合排名不含沿用上级的价格，按名称搜索仍可找到这些区域。板块的「目录参考」表示区县目录未标统计月，不用于小区估算或涨跌对比。板块虚线标出参考点周围最多 2 公里的范围。位置参考区内同名地名、地铁站或小区坐标。无法定位的板块只在搜索和详情中显示。宽视野可能只加载部分住宅轮廓，放大后可继续查看。</p>
    <p>区县缺少独立指标时参考所属城市。缺价时先看同区 2 公里内有多条记录的小区。近处资料不足时，可扩大到 3 公里，至少 6 个小区、合计至少 12 条同类记录。估租还结合售价、租金回报率和可用的区级租金。部分挂牌未注明日期。回报率未扣空置、税费与维护成本。港澳台部分地区有公开租金数据。广州等地的年度参考表单独列出。时间轴保留缺失月份，详情里的月度样本与当前快照可能采用不同口径。</p>
    <p>找不到小区时，放大地图后用「选点」比较自选位置的周边。自填名称、单价和月租只在当前页面保留，导出对比时包含名称与报价。香港资助房和澳门大厦申报均价用紫色标记，可按简繁体名称查找。它们保留原币，不进入主图色阶。</p>
    ${config.estimateReportHtml || ""}
    <details>
      <summary>数据来源与覆盖</summary>
      ${(config.notesHtml || "").trim()}
      <p>东莞和中山镇街、小区边界和部分配套 © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap 贡献者</a>。小区和配套源自 Geofabrik 的公开摘录，按 ODbL 1.0 提供。<a href="data/osm/LICENSE.md" target="_blank" rel="noopener">查看地图数据许可</a>。覆盖不完整。轨道网络来自高德地铁数据。</p>
    </details>
    <details>
      <summary>本地存储与联网范围</summary>
      <p>网站按需加载本站公开数据文件，搜索文字留在浏览器。收藏、配色、标注和部分数据缓存保存在当前浏览器。分享链接可包含选中区域、位置、色阶和周边条件。小区对比清单只保留在当前页面。</p>
      <p>道路底图会向腾讯或高德请求对应位置的地图。启用联网补充后，房产及地图服务可能收到区域、坐标或小区编号。外部 AI 仅在手动发送时使用你指定的服务，密钥只保留在当前页面。</p>
    </details>
    <div class="guideFoot">
      <a href="https://heroliss.github.io/liss-works/projects/china-house-price-map/" target="_blank" rel="noopener noreferrer">查看项目介绍 ↗</a>
      <button id="guideDemo" type="button" class="miniBtn active">查看深圳小区示例 →</button>
    </div>
  </div>
</dialog>

<div id="compareDock" class="compareDock">
  <div id="compareSheet" class="compareSheet hudCard"></div>
  <div class="compareBar hudCard">
    <strong id="compareCount">对比篮 (0/4)</strong>
    <button type="button" id="compareSwitch" class="linkBtn" hidden></button>
    <button type="button" aria-controls="compareSheet" id="toggleCompareSheet" class="miniBtn active">展开对比</button>
    <button type="button" id="clearCompare" class="linkBtn">清空</button>
  </div>
</div>

<div id="tooltip" class="tooltip"></div>
<div id="toast" class="toast" role="status" aria-live="polite"></div>

<script>
const regions = ${jsonForScript(clientRegions)};
const communityCities = ${jsonForScript([...BUILTIN_CITY_CODES].map(([city, code]) => [city, code, PREWARM_CITIES.has(city)]))};
const viewPresets = ${jsonForScript(config.viewPresets || [])};
const detailSources = ${jsonForScript(config.detailSources || [])};
const trendsUrl = ${jsonForScript(trendsUrl)};
const streetPlatesUrl = ${jsonForScript(streetPlatesUrl)};
const monthlyRentReports = ${jsonForScript(require("../data/area_rents.json"))};
const allocationRefs = ${jsonForScript(require("../scripts/lib/allocation-notices").allocationNotices())};
const homeSections = new Map(${jsonForScript([...require("../scripts/lib/home-anchors").homeSections])});
const specialHomeIds = new Set(${jsonForScript(require("../data/home-markets/sz.json").homes
    .filter(h => h.program || h.village || h.usage).flatMap(h => h.ids))});
const osmCatalog = ${jsonForScript(require("./osm-catalog.json"))};
const metroUrl = ${jsonForScript(config.metroUrl || "data/china_metro.json")};
const projection = ${jsonForScript({ minX: projection.minX, minY: projection.minY, maxX: projection.maxX, maxY: projection.maxY, scale: projection.scale, ox: projection.ox, oy: projection.oy })};
const mapBounds = ${jsonForScript(projection.projectedMapBounds)};
const minScale = 0.72, maxScale = ${Number(config.maxScale || 7600)}, maxDetailLoadsPerPass = ${Number(config.maxDetailLoadsPerPass || 4)};

${readSources(CLIENT_FILES)}
</script>
</body>
</html>`;
}

module.exports = {
  CLIENT_FILES, STYLES, regionMetadata, jsonForScript,
  createInteractiveMap,
  readGeoFeatures,
  formatBeijingTime,
  buildProjection,
  bestLabelPoint,
  cleanName,
  colorFor,
  pathBounds,
  mergeBounds,
};
