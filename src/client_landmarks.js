// The same category, glyph and colour are used in the map, the local search and home details.
const scoutGroups = {
  all: ["综合", "compass", "#096a60"],
  transit: ["交通", "metro", "#175cb7"],
  daily: ["购物", "bag", "#a54808"],
  study: ["教育", "book", "#6842b4"],
  care: ["医疗", "cross", "#ba2757"],
  nature: ["自然", "tree", "#04764b"],
  culture: ["文体", "museum", "#066c88"],
  environment: ["环境核实", "factory", "#705229"],
  none: ["隐藏", "off", "#536772"],
};
const scoutPaths = {
  compass: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Zm-6-4-2 6-6 2 2-6Z",
  off: "M3 3l18 18M9 5.6C15 4 19 7 22 12l-2.6 3.5M6 6.5 2 12q6 9 15 5",
  metro: "M4 18V6q0-3 3-3h10q3 0 3 3v12M8 15V7l4 5 4-5v8M6 21h12",
  exit: "M10 4H4v16h6M8 12h13m-6-6 6 6-6 6",
  rail: "M5 6q0-3 4-3h6q4 0 4 3v9q0 2-2 2H7q-2 0-2-2Zm0 4h14M9 17l-4 5m10-5 4 5M9 14h.2M15 14h.2",
  bus: "M4 7q0-3 3-3h10q3 0 3 3v11H4Zm0 5h16M8 15h.2m7.8 0h.2M7 18v3m10-3v3",
  ferry: "M6 11V6h12v5M12 3v3M3 13l9-3 9 3-3 5M3 13l3 5M2 20q2 2 5 0t5 0 5 0 5 0",
  plane: "M2 13v-2l8-4V4q2-4 4 0v3l8 4v2l-8-1v5l2 3H8l2-3v-5Z",
  cross: "M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z",
  pill: "m4 12 8-8a5.65 5.65 0 0 1 8 8l-8 8a5.65 5.65 0 0 1-8-8Zm4-4 8 8",
  school: "m2 9 10-5 10 5-10 5ZM6 12v5q6 5 12 0v-5m4-3v7",
  children: "M21 13a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM9 12h.2m5.8 0h.2M9 16q3 3 6 0M12 4q-2 3 1 4",
  book: "M3 4q5-1 9 2 4-3 9-2v15q-5-1-9 2-4-3-9-2Zm9 2v14",
  basket: "M2 10h20l-3 10H5Zm4 0 4-6m8 6-4-6m-5 10 1 3m5-3-1 3",
  cart: "M2 4h3l3 12h11l3-9H6m3 13h.3m8 0h.3",
  bag: "M5 8h14l2 13H3Zm4 2V6a3 3 0 0 1 6 0v4",
  tree: "M12 2 5 11h3l-5 6h18l-5-6h3ZM12 17v5",
  waves: "M2 8q2-3 5 0t5 0 5 0 5 0M2 13q2-3 5 0t5 0 5 0 5 0M2 18q2-3 5 0t5 0 5 0 5 0",
  view: "M2 20 10 7l5 8 3-4 4 9ZM20 6a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z",
  museum: "M2 8l10-5 10 5ZM6 11v6m6-6v6m6-6v6M3 20h18",
  film: "M3 5h18v15H3Zm0 6h18M6 5l3 6m4-6 3 6",
  sport: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM5 7l14 10M6 18q9-1 11-13M4 13q6 0 6 7",
  anchor: "M15 6a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM12 9v12M3 14q9 14 18 0M3 18v-4h4m10 0h4v4",
  recycle: "m8 8 4-6 5 8m-4-1 4 1 1-4m1 7 3 6H12m3-3-3 3 3 3m-7-3H2l5-8m-4 1 4-1 .5 4",
  treatment: "M12 2q12 13 4 18a8 8 0 0 1-8 0Q0 15 12 2ZM9 15q1 2 3 2",
  quarry: "M2 19 8 6h5v5h5l4 8ZM2 22h20",
  power: "M14 2 4 14h7l-1 8 10-13h-7Z",
  factory: "M3 20V4h4l1 8 6-4v5l7-5v12ZM8 17h1m4 0h1m3 0h1",
};

function scoutIcon(icon, size = 16) {
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${scoutPaths[icon] || scoutPaths.compass}"/></svg>`;
}
function scoutBadge(kind) {
  const st = osmCatalog[kind];
  if (!st?.group) return "";
  return `<i class="scoutGlyph ${st.group}" style="--glyph:${scoutGroups[st.group][2]}">${scoutIcon(st.icon, 14)}</i>`;
}
function scoutAdvice(kind) {
  const group = osmCatalog[kind]?.group || kind;
  if (group === "environment") return "用地或设施位置仅供实地核实。噪声、气味和排放情况需另查监测记录。";
  if (group === "nature") return "地图位置不代表可以进入或从房间看到，建议核实入口、朝向和遮挡。";
  if (group === "study") return "学校位置仅供参考，招生范围和入学条件以当地公告为准。";
  if (kind === "exit") return "核实出入口开放时间、过街方式与无障碍通行条件。";
  if (group === "transit") return "站点位置供参考，运营状态、班次与实际步行路线请另行核实。";
  if (group === "care") return "请另行核实科室、急诊服务及开放时间。";
  return "地图可能漏标，营业情况与实际入口请实地核实。";
}

let scoutFrame = null;
function scoutInView(vb) {
  const { minX, minY, maxX, maxY } = vb;
  const key = [microDataVersion, minX, minY, maxX, maxY].join(":");
  if (scoutFrame?.key === key) return scoutFrame;
  const seen = new Set(), points = [], counts = new Map();
  const [west, north] = svgToLonLat(minX, minY);
  const [east, south] = svgToLonLat(maxX, maxY);
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  const width = (east - west) / 2, height = (north - south) / 2;
  for (const cell of facilityCells()) {
    if (!cell?.pois?.length) continue;
    for (const p of nearbyPoints(cell, west + width, south + height, width, height)) {
      if (p.lon < west || p.lon > east || p.lat < south || p.lat > north) continue;
      const st = osmCatalog[p.kind];
      if (!st?.group || !AtlasGeo.validPoint(p.lon, p.lat) || duplicateStation(p)) continue;
      const pt = p._pt || (p._pt = projectLonLat(p.lon, p.lat));
      if (pt.x < minX || pt.x > maxX || pt.y < minY || pt.y > maxY) continue;
      const pk = p._pk || (p._pk = `${p.kind}:${p.lon.toFixed(5)}:${p.lat.toFixed(5)}:${p.name}`);
      if (seen.has(pk)) continue;
      seen.add(pk);
      const d2 = (pt.x - cx) ** 2 + (pt.y - cy) ** 2;
      for (const k of [p.kind, st.group]) counts.set(k, (counts.get(k) || 0) + 1);
      points.push({ ...p, pt, st, key: pk, d2 });
    }
  }
  return scoutFrame = { key, counts, points };
}

// Keep the glyph on the physical point even when its text must move or disappear.
// Category rotation prevents one abundant class (e.g. bus stops) from consuming the whole budget.
function renderScoutMarkers(vb, placed, factor) {
  if (!isLabelCatVisible("poi") || scoutGroup === "none" || coverageOn()) {
    if (microPoiLayer.childElementCount) microPoiLayer.replaceChildren();
    return;
  }
  const focused = !!scoutKind || scoutGroup !== "all";
  const points = scoutInView(vb).points;
  const sets = new Map();
  const scale = state.scale;
  const parts = [];
  const cap = Math.max(8, Math.round((focused ? 74 : scale >= 600 ? 24 : scale >= 270 ? 17 : 12) * factor));
  for (const p of points) {
    if (!scoutIncludes(p.kind) || (!focused && scale < p.st.min)) continue;
    if (p.network && !focused && metroVisible && isLabelCatVisible("metro")) continue;
    const key = focused ? p.kind : p.st.group;
    if (!sets.has(key)) sets.set(key, []);
    sets.get(key).push(p);
  }
  const priority = p => p.st.priority - (p.anonymous ? 2 : 0);
  const queues = [...sets.values()];
  for (const q of queues) q.sort((a, b) => priority(b) - priority(a) || a.d2 - b.d2);
  queues.sort((a, b) => priority(b[0]) - priority(a[0]));
  const max = Math.min(Math.max(...queues.map(q => q.length)), cap * 12);
  const pad = getLabelCollisionPad(focused ? 2 : 5.5);
  for (let i = 0; i < max && parts.length < cap; i++) {
    for (const queue of queues) {
      const p = queue[i];
      if (!p || parts.length >= cap) continue;
      const st = p.st;
      const s = getLabelSMul("poi", { kind: p.kind }) * (focused ? 1.06 : 1);
      const x = state.x + p.pt.x * scale, y = state.y + p.pt.y * scale;
      const r = focused ? 9.6 : 8.5;
      const box = { minX: x - r * s - pad, maxX: x + r * s + pad, minY: y - r * s - pad, maxY: y + r * s + pad };
      if (placed.some(b => intersects(b, box))) continue;
      const name = p.anonymous || (p.kind === "exit" && p.name === st.label) ? "" :
        formatSmartBadgeName(focused ? facilityName(p) : p.name, focused ? 26 : 18);
      const w = name ? Math.ceil(measureSvgTextPx(name, 10.4, 700)) + 5 : 0;
      let side = 0;
      if (w && (focused || i < 8 || scale >= 640)) {
        for (const dir of [1, -1]) {
          const wider = { ...box };
          if (dir === 1) wider.maxX += w * s;
          else wider.minX -= w * s;
          if (!placed.some(b => intersects(b, wider))) {
            Object.assign(box, wider);
            side = dir;
            break;
          }
        }
      }
      placed.push(box);
      const color = scoutGroups[st.group][2];
      const glyph = st.group === "environment"
        ? `<rect class="microPoiMedallion" x="${-r}" y="${-r}" width="${2*r}" height="${2*r}" rx="3.2" fill="${color}"/>`
        : `<circle class="microPoiMedallion" r="${r}" fill="${color}"/>`;
      const label = side ? `<text class="microPoiTxt" x="${(r + 3) * side}" y="3.6" text-anchor="${side === 1 ? "start" : "end"}">${escapeHtml(name)}</text>` : "";
      const icon = `<g transform="scale(${r/16}) translate(-12 -12)" pointer-events="none"><path d="${scoutPaths[st.icon]}" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></g>`;
      const left = -r - (side < 0 ? w : 0);
      parts.push(`<g class="microPoiNode" data-kind="${p.kind}" data-poikey="${escapeHtml(p.key)}" transform="translate(${p.pt.x.toFixed(5)} ${p.pt.y.toFixed(5)}) scale(${(s / scale).toFixed(7)})"><rect class="microPoiBg" x="${left}" y="${-r}" width="${r*2+(side ? w : 0)}" height="${r*2}" rx="${r}"/>${glyph}${icon}${label}</g>`);
      renderedPoisByKey.set(p.key, p);
    }
  }
  microPoiLayer.innerHTML = parts.join("");
}
