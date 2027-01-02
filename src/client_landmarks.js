// The same category, glyph and colour are used in the map, the local search and home details.
const scoutGroups = {
  all: ["综合", "compass", "#096a60"],
  transit: ["交通", "metro", "#3c33b6"],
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
  metro: "M3 19V5h4l5 7.5L17 5h4v14h-4V11.5L12 19l-5-7.5V19Z",
  exit: "M9 3H3v18h6M9 12h12m-6-6 6 6-6 6",
  tram: "M6 2h12M12 2v4M5 8q0-2 2-2h10q2 0 2 2v9H5Zm0 4h14M9 17l-3 5m9-5 3 5M9 20h6",
  rail: "M5 6q0-3 4-3h6q4 0 4 3v9q0 2-2 2H7q-2 0-2-2Zm0 4h14M9 17l-4 5m10-5 4 5M9 14h.2M15 14h.2",
  bus: "M3 6Q3 2 7 2h10q4 0 4 4v13h-2v3h-4v-3H9v3H5v-3H3ZM6 6v6h12V6ZM6 14v2.5h3V14Zm9 0v2.5h3V14Z",
  coach: "M2 17V6h16l4 6v5h-2M2 17h2m5 0h6M3 12h18M9 6v6m6-6v6M9 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Zm11 0a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z",
  ferry: "M6 11V6h12v5M12 3v3M3 13l9-3 9 3-3 5M3 13l3 5M2 20q2 2 5 0t5 0 5 0 5 0",
  plane: "M2 13v-2l8-4V4q2-4 4 0v3l8 4v2l-8-1v5l2 3H8l2-3v-5Z",
  cross: "M8.5 2h7v6.5H22v7h-6.5V22h-7v-6.5H2v-7h6.5Z",
  scope: "M6 3H3v6a5 5 0 0 0 10 0V3h-3M8 14v2a5.5 5.5 0 0 0 11 0v-3m3-3a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
  pill: "m4 12 8-8a5.65 5.65 0 0 1 8 8l-8 8a5.65 5.65 0 0 1-8-8Zm4-4 8 8",
  school: "M2 21h20M4 20V10l8-6 8 6v10M12 4V1h5M9 21v-7h6v7m-4-11h2",
  cap: "m2 9 10-5 10 5-10 5ZM6 12v5q6 5 12 0v-5m4-3v7",
  children: "M21 13a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM9 12h.2m5.8 0h.2M9 16q3 3 6 0M12 4q-2 3 1 4",
  book: "M3 4q5-1 9 2 4-3 9-2v15q-5-1-9 2-4-3-9-2Zm9 2v14",
  basket: "M2 10h20l-3 10H5Zm4 0 4-6m8 6-4-6m-5 10 1 3m5-3-1 3",
  cart: "M2 4h3l3 12h11l3-9H6m3 13h.3m8 0h.3",
  bag: "M5 8h14l2 13H3Zm4 2V6a3 3 0 0 1 6 0v4",
  store: "M3 8l2-5h14l2 5a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0ZM5 11v10h14V11M9 20v-5h5v5",
  tree: "M12 2 5 11h3l-5 6h18l-5-6h3ZM12 17v5",
  beach: "M2 9q6-13 18-1l2 4Zm10 2-2 8M2 20q2-2 5 0t5 0 5 0 5 0",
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
  shed: "M2 21V9l10-6 10 6v12M7 21V11h10v10M8 15h8m-8 4h8",
  zone: "M3 3h7v7H3ZM15 3h6v7h-6ZM3 15h7v6H3ZM15 15h6v6h-6Z",
  yard: "M8 2 5 22M16 2l3 20M5 6h14M4 12h16M2 19h20",
  factory: "M3 20V4h4l1 8 6-4v5l7-5v12ZM8 17h1m4 0h1m3 0h1",
};

const scoutBacks = {
  round: "M12 0a12 12 0 1 0-24 0 12 12 0 0 0 24 0Z",
  square: "M-7-12H7Q12-12 12-7V7Q12 12 7 12H-7Q-12 12-12 7V-7Q-12-12-7-12Z",
  hex: "M-1-12Q0-12.5 1-12L10-7Q11-6 11-5V5Q11 6 10 7L1 12Q0 12.5-1 12L-10 7Q-11 6-11 5V-5Q-11-6-10-7Z",
  diamond: "M-2-12Q0-14 2-12L12-2Q14 0 12 2L2 12Q0 14-2 12L-12 2Q-14 0-12-2Z",
};

function scoutPath(icon) {
  const solid = ["metro", "cross", "bus", "power"].includes(icon);
  const stroke = icon === "exit" ? 3.3 : 2.35;
  const attrs = solid ? 'fill="currentColor" fill-rule="evenodd" stroke="none"' :
    `fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round"`;
  return `<path ${attrs} d="${scoutPaths[icon] || scoutPaths.compass}"/>`;
}

function scoutIcon(icon, size = 16) {
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">${scoutPath(icon)}</svg>`;
}

// A symbol uses identical geometry on the map, in the key and beside a result.
// The halo is sized in label units, independently of geographic zoom.
function scoutSymbol(st, radius, onMap) {
  const back = scoutBacks[st.shape];
  const halo = onMap ? 'class="microPoiMedallion"' : "";
  const scale = st.icon === "metro" ? .81 : st.shape === "diamond" ? .65 : .73;
  const pictogram = `<g color="#fff" transform="scale(${scale}) translate(-12 -12)">${scoutPath(st.icon)}</g>`;
  return `<g transform="scale(${(radius / 12).toFixed(3)})" pointer-events="none"><path ${halo} d="${back}" fill="${st.color}"/>${pictogram}</g>`;
}

function scoutBadge(kind) {
  const st = osmCatalog[kind];
  if (!st?.group) return "";
  return `<i class="scoutGlyph kindGlyph" data-kind="${kind}" aria-hidden="true"><svg viewBox="-13 -13 26 26" width="22" height="22">${scoutSymbol(st, 12, false)}</svg></i>`;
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
function renderScoutMarkers(vb, placed, factor, placePrices) {
  if (!isLabelCatVisible("poi") || scoutGroup === "none" || coverageOn()) {
    if (microPoiLayer.childElementCount) microPoiLayer.replaceChildren();
    placePrices?.();
    return;
  }
  const focused = !!scoutKind || scoutGroup !== "all";
  const points = scoutInView(vb).points;
  const sets = new Map();
  const scale = state.scale;
  const parts = [], captions = [];
  // 手机同时看多类设施时，先让各类图标各找一个位置，再排价格和名称。
  // 横屏可用高度更小，优先放一个图标后就给地块留位置。
  const rect = viewMetrics().rect;
  const compact = placePrices && !scoutKind && scale >= 700 && (rect.width <= 700 || rect.height < 360);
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
  const leftEdge = state.x + vb.minX * scale, rightEdge = state.x + vb.maxX * scale;
  const namedStops = new Map();
  function caption({ p, i, st, s, x, y, r, box, blocks }) {
    const name = p.anonymous || (p.kind === "exit" && p.name === st.label) ? "" :
      formatSmartBadgeName(focused ? facilityName(p) : p.name, focused ? 26 : 18);
    const w = name && !labelCfg.poiSymbolsOnly ? Math.ceil(measureSvgTextPx(name, 10.4, 700)) + 5 : 0;
    let side = 0;
    // Keep both directions of a bus stop on the map without duplicating
    // a long caption a few pixels away. The accessible name stays intact.
    const stop = p.kind === "bus" && name && (p.name || name);
    const duplicate = stop && namedStops.get(stop)?.some(pt => Math.hypot(pt.x - x, pt.y - y) <= 125 * s);
    if (w && !duplicate && (focused || i < 8 || scale >= 640)) {
      for (const dir of [1, -1]) {
        const wider = { ...box };
        if (dir === 1) wider.maxX += w * s;
        else wider.minX -= w * s;
        if (wider.minX < leftEdge || wider.maxX > rightEdge) continue;
        if (!placed.some(b => b !== box && !b.covered && blocks(b) && intersects(b, wider))) {
          Object.assign(box, wider);
          side = dir;
          break;
        }
      }
    }
    if (stop && side) {
      if (!namedStops.has(stop)) namedStops.set(stop, []);
      namedStops.get(stop).push({ x, y });
    }
    const symbol = scoutSymbol(st, r, true);
    const label = side ? `<text class="microPoiTxt" x="${(r + 3) * side}" y="3.6" text-anchor="${side === 1 ? "start" : "end"}">${escapeHtml(name)}</text>` : "";
    const left = -r - (side < 0 ? w : 0);
    parts.push(`<g class="microPoiNode" aria-label="${escapeHtml(st.label + (name ? " · " + name : ""))}" role="img" data-kind="${p.kind}" data-poikey="${escapeHtml(p.key)}" transform="translate(${p.pt.x.toFixed(5)} ${p.pt.y.toFixed(5)}) scale(${(s / scale).toFixed(7)})"><rect class="microPoiBg" x="${left}" y="${-r}" width="${r*2+(side ? w : 0)}" height="${r*2}" rx="${r}"/>${symbol}${label}</g>`);
  }
  // 最近的一批公交站和出入口可能都落在站点旁。紧凑视野首轮多看几个
  // 候选位置，避免同类图标挤掉其他种类。各轮均受 cap 和 max 限制。
  const next = queues.map(() => 0);
  let progress = true, turn = 0;
  while (progress && parts.length + captions.length < cap) {
    if (compact && placePrices && turn) {
      placePrices();
      placePrices = null;
    }
    turn++;
    progress = false;
    for (const [index, queue] of queues.entries()) {
      if (parts.length + captions.length >= cap) break;
      if (compact && placePrices && rect.height < 300 && captions.length) {
        placePrices();
        placePrices = null;
      }
      const exit = focused && !scoutKind && queue[0].kind === "exit";
      const batch = compact && turn === 1 ? 50 : exit && window.innerWidth > 700 ? 9 : 1;
      const stopAt = Math.min(queue.length, max, next[index] + batch);
      while (next[index] < stopAt) {
        progress = true;
        const i = next[index]++;
        const p = queue[i];
        const st = p.st;
        const s = getLabelSMul("poi", { kind: p.kind }) * (focused ? 1.06 : 1);
        const x = state.x + p.pt.x * scale, y = state.y + p.pt.y * scale;
        // 调整图标只改变半径。名称保持字号，碰撞区域与点击区域跟着图标走。
        const base = (focused ? 9.6 : 8.5) + (p.kind === "subway" ? 1.6 : p.kind === "exit" ? -.6 : 0);
        const r = base * labelCfg.poiIcon;
        const box = { minX: x - r * s - pad, maxX: x + r * s + pad, minY: y - r * s - pad, maxY: y + r * s + pad };
        // 单独筛选或手机首个地铁口可以暂时盖住一个线路圆点，
        // 但不可盖住已排好的 M 站标。名称永远不能挤掉其他站点。
        const blocks = b => !b.metroDot || b.metroDot !== p.mKey;
        const preferMarker = scoutKind || compact && turn === 1 && exit;
        if (placed.some(b => !(preferMarker && b.metroDot) && blocks(b) && intersects(b, box))) continue;
        if (preferMarker || p.mKey) {
          for (const b of placed) {
            if (b.metroDot && intersects(b, box)) b.covered = true;
          }
        }
        placed.push(box);
        const entry = { p, i, st, s, x, y, r, box, blocks };
        if (compact) captions.push(entry);
        else caption(entry);
        renderedPoisByKey.set(p.key, p);
        break;
      }
    }
  }
  placePrices?.();
  for (const entry of captions) caption(entry);
  microPoiLayer.innerHTML = parts.join("");
}
