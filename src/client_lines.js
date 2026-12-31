// Surface transport and water lines are separate from underground metro
// services and from the optional online basemap. Never infer noise or views.
const lineLayer = document.getElementById("lineLayer");
const lineView = makeTileView(), lineTiles = new Map();
const waterLine = family => family === "river" || family === "coast";
const lineGroup = family => waterLine(family) ? "nature" : "environment";
const lineTargets = {
  shoreline: { label: "海岸线", family: "coast" },
  waterway: { label: "河流与运河中心线", family: "river" },
  railway: { label: "铁路与地面轨道", family: "rail" },
  expressway: { label: "高速与快速干线", family: "express" },
  mainroad: { label: "主次干道", family: "street" },
};
const lineKind = k => Object.hasOwn(lineTargets, k) ? lineTargets[k] : null;
const lineRulesActive = () => [...distanceRules.keys()].some(k => lineKind(k));
const lineActive = () => fineModeEnabled && (state.scale >= 270 || (lineKind(scoutKind) && state.scale >= osmThreshold())) &&
  layerPrefs.lines && !coverageOn() && scoutGroup !== "none";
const needLineData = () => lineActive() || (fineModeEnabled && state.scale >= osmThreshold() && lineRulesActive());
const lineIncluded = family => scoutKind ? lineKind(scoutKind)?.family === family :
  (scoutGroup === "all" || scoutGroup === lineGroup(family) || (scoutGroup === "transit" && !waterLine(family)));
let lineDraw = null;

function clearLineView() {
  const had = !!(lineView.key || lineView.pending);
  resetTileView(lineView);
  if (lineLayer.childNodes.length) lineLayer.replaceChildren();
  lineDraw = null;
  if (had) updateHomeLines();
}

async function requestLineView(index, lon, lat, hw, hh) {
  if (!index.lines || !needLineData()) { clearLineView(); return; }
  const margin = .019 / Math.cos(lat * Math.PI / 180);
  const candidates = AtlasOsm.tiles(index.lines, lon, lat, hw * 1.14 + margin, hh * 1.14 + .019, hw + .0005, hh + .0005);
  if (!await loadSupplement(lineView, lineTiles, index.lines, "data/osm/line-", ["lines"], candidates, lineRulesActive() ? 18 : 12)) return;
  if (!needLineData()) { clearLineView(); return; }
  for (const data of lineView.tiles) {
    if (!data.checked) {
      for (const row of data.lines) {
        const bounds = AtlasLines.bounds(row);
        if (bounds) row._bounds = bounds;
        else data.invalid = true;
      }
      data.checked = true;
    }
    lineView.incomplete ||= !!data.invalid;
  }
  lineDraw = null;
  syncNearbyRetry();
  renderLineView();
  refreshScoutPanel();
  updateHomeLines();
  if (lineRulesActive()) scheduleMicroLayerRefresh(30);
}

function makeLinePath(coords) {
  let x = 0, y = 0, d = "";
  for (let i = 0; i < coords.length; i += 2) {
    x += coords[i]; y += coords[i + 1];
    const pt = projectLonLat(...wgs84ToGcj02Coord(x / 1e5, y / 1e5));
    d += (i ? "L" : "M") + pt.x.toFixed(4) + " " + pt.y.toFixed(4);
  }
  return d;
}

function renderLineView() {
  if (!needLineData()) { clearLineView(); return; }
  if (!lineActive()) {
    if (lineLayer.childNodes.length) lineLayer.replaceChildren();
    lineDraw = null;
    return;
  }
  const detailed = state.scale >= 520 || scoutGroup !== "all";
  const signature = [lineView.key, detailed, scoutGroup, scoutKind, tilesVisible].join("|");
  const vb = visibleContentBounds();
  if (lineDraw?.signature === signature && vb.minX >= lineDraw.minX && vb.maxX <= lineDraw.maxX &&
      vb.minY >= lineDraw.minY && vb.maxY <= lineDraw.maxY) return;
  const dx = (vb.maxX - vb.minX) * .12, dy = (vb.maxY - vb.minY) * .12;
  lineDraw = { minX: vb.minX - dx, maxX: vb.maxX + dx, minY: vb.minY - dy, maxY: vb.maxY + dy, signature };
  const [w, n] = gcj02ToWgs84Client(...svgToLonLat(lineDraw.minX, lineDraw.minY));
  const [e, s] = gcj02ToWgs84Client(...svgToLonLat(lineDraw.maxX, lineDraw.maxY));
  const paths = { street: [], express: [], rail: [], river: [], coast: [] };
  for (const tile of lineView.tiles) for (const row of tile.lines) {
    const box = row?._bounds;
    if (!box || box.west > e * 1e5 + 35 || box.east < w * 1e5 - 35 ||
        box.north < s * 1e5 - 35 || box.south > n * 1e5 + 35) continue;
    const family = AtlasLines.types[row[1]][1];
    if (!lineIncluded(family) || (!detailed && row[1] === "road")) continue;
    paths[family].push(row._path ||= makeLinePath(row[3]));
  }
  lineLayer.classList.toggle("focused", scoutGroup !== "all");
  lineLayer.classList.toggle("overTiles", tilesVisible);
  lineLayer.innerHTML = Object.entries(paths).filter(([, a]) => a.length).map(([family, a]) =>
    `<path class="localLine ${family}" d="${a.join("")}"/>`).join("");
}

function lineAdvice(family) {
  if (waterLine(family)) return (family === "coast" ? "此处按海岸线量距。" : "此处按河道中心线量距，实际岸边可能更近。") +
    "请实地确认通行、朝向和视线遮挡。";
  return (family === "rail" ? "铁路或城市轨道，已剔除已标明的地下段。可在早晚核对班次与振动。" :
    "道路等级来自开放地图。可在高峰、夜间核对车流及隔音。") + "目前没有实测噪声。";
}

function lineNearby(lon, lat) {
  if (!lineActive() || !lineView.key || !Number.isFinite(lon) || !Number.isFinite(lat)) return [];
  const points = AtlasLines.nearest(lineView.tiles, ...gcj02ToWgs84Client(lon, lat));
  for (const p of points) [p.lon, p.lat] = wgs84ToGcj02Coord(p.lon, p.lat);
  return points;
}

function lineBadge(family) {
  return `<i class="lineKey ${family}" aria-hidden="true"></i>`;
}

function lineDistance(m) {
  return m < 20 ? "20 m 内" : "约 " + formatScoutDistance(Math.round(m / 10) * 10);
}

function lineButtons(points, dock) {
  if (!points.length) return "";
  const partial = lineView.partial || lineView.failed || lineView.incomplete || lineView.pending;
  const buttons = points.map((p, i) => {
    const title = p.type === p.name ? p.type : p.type + " · " + p.name;
    return `<button type="button" data-local-line="${i}" data-ref="${p.ref}" title="定位${escapeHtml(title)}">${lineBadge(p.family)}<span>${escapeHtml(title)}</span><b>${lineDistance(p.distance)}</b></button>`;
  }).join("");
  return `<div class="localLines"><div class="scoutHead">${dock ? "距地图中心" : "距小区代表点"} · 2 公里内各类最近线段${partial ? "（部分）" : ""}</div>${buttons}` +
    (dock ? "" : "<p>按已加载线路估算直线距离。请实地核实车流、噪声和景观。</p>") + "</div>";
}

function homeLines(lon, lat) {
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return "";
  return `<div class="homeLines" data-lon="${lon}" data-lat="${lat}">${lineButtons(lineNearby(lon, lat), false)}</div>`;
}

function updateHomeLines() {
  for (const box of document.querySelectorAll(".homeLines")) {
    const points = lineNearby(Number(box.dataset.lon), Number(box.dataset.lat));
    box.innerHTML = lineButtons(points, false);
  }
}

function focusLine(item) {
  navigationRequest++;
  cancelMoveAnimation();
  coverageMode = false;
  if (!lineIncluded(item.family)) setScoutFilter(lineGroup(item.family));
  focusLonLat(item.lon, item.lat, Math.max(state.scale, 850), false);
  inspectMapFeature(item, true);
  if (window.innerWidth <= 900) mapShell.scrollIntoView({ block: "start" });
}
