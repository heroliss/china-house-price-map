// Unpriced residential areas and independent building footprints have no effect
// on prices, samples, filters, exports or quantiles. No third party is contacted.
const contextLayer = document.getElementById("contextLayer");
const contextTiles = new Map(), visibleContext = new Map();
const makeTileView = () => ({ tiles: [], key: "", pending: "", inFlight: null, token: 0, partial: false, failed: false, incomplete: false, ranged: false });
const contextView = makeTileView();
let coverageMode = false, contextDraw = null;
const coverageOn = () => coverageMode && fineModeEnabled && state.scale >= osmThreshold();
const contextHomesEnabled = () => layerPrefs.outlines || coverageOn();
const contextActive = () => fineModeEnabled && state.scale >= osmThreshold() &&
  (needAreaMargin() || contextHomesEnabled() || (layerPrefs.backdrop && scoutGroup !== "none" && !coverageOn()));
const contextLayers = ["land", "building", "shade"];

// Independent view tokens let a slow tile complete into the LRU, without
// ever repopulating a view the reader has moved away from or turned off.
function resetTileView(view) {
  if (view.key || view.pending) Object.assign(view, makeTileView(), { token: view.token + 1 });
}

async function readSupplement(cache, table, prefix, fields, id) {
  if (cache.has(id)) {
    const hit = cache.get(id);
    cache.delete(id);
    cache.set(id, hit);
    return hit;
  }
  const file = await loadAsset(prefix + id + ".json", data => fields.every((k, j) =>
    Array.isArray(data?.[k]) && data[k].length === table[id][4 + j]));
  if (!file) return null;
  if (cache.size >= 20) cache.delete(cache.keys().next().value);
  cache.set(id, file);
  return file;
}

async function loadSupplement(view, cache, table, prefix, fields, candidates, limit = 12) {
  const ids = candidates.slice(0, limit);
  const key = ids.join(":") || "empty";
  const partial = candidates.length > ids.length;
  const changed = partial !== view.partial || Boolean(view.pending && view.pending !== key);
  view.partial = partial;
  // Two successive requests can need the same tiles for different purposes
  // (display vs. distance). Share the fetch, let the latest caller commit it.
  const shared = view.pending === key ? view.inFlight : null;
  const token = ++view.token;
  if (!shared && view.key === key && (!view.failed || ids.some(i => assetPaused(prefix + i + ".json")))) {
    view.pending = "";
    view.inFlight = null;
    return changed;
  }
  view.pending = key;
  view.inFlight = shared || Promise.all(ids.map(id => readSupplement(cache, table, prefix, fields, id)));
  const tiles = await view.inFlight;
  if (token !== view.token) return null;
  view.pending = "";
  view.inFlight = null;
  view.key = key;
  view.failed = tiles.some(t => !t);
  view.incomplete = false;
  view.tiles = tiles.filter(Boolean);
  return true;
}

function clearContextView() {
  if (contextView.tiles.length) {
    facilityAreaIndex = null;
    livingCircleMemo.clear();
  }
  resetTileView(contextView);
  visibleContext.clear();
  if (contextLayer.childNodes.length) contextLayer.replaceChildren();
  contextDraw = null;
}

async function requestContextView(index, lon, lat, hw, hh) {
  if (!index.context || !contextActive()) { clearContextView(); return; }
  const ranged = needAreaMargin();
  const dy = ranged ? .019 : .0005;
  const dx = dy / Math.cos(lat * Math.PI / 180);
  const candidates = AtlasOsm.tiles(index.context, lon, lat, hw * 1.14 + dx, hh * 1.14 + dy, hw + .0005, hh + .0005);
  const updated = await loadSupplement(contextView, contextTiles, index.context, "data/osm/land-",
    contextLayers, candidates, coverageOn() || ranged ? 18 : 12);
  if (updated === null || !contextActive() || contextView.pending || ranged !== needAreaMargin()) return;
  if (!updated && ranged === contextView.ranged) return;
  contextView.ranged = ranged;
  livingCircleMemo.clear();
  if (ranged) contextView.incomplete ||= facilityAreas().incomplete;
  contextDraw = null;
  syncNearbyRetry();
  renderContextView();
  if (regionBgMode === "auto") updateEffectiveLayerOpacities();
  updateCoverageStatus();
  updateScaleBadge();
  refreshLivingSites();
  if (areaRulesActive()) scheduleMicroLayerRefresh(30);
  if (areaKind(scoutKind)) refreshScoutPanel();
}

function renderContextView() {
  if (!contextActive()) { clearContextView(); return; }
  const back = layerPrefs.backdrop && !coverageOn() && scoutGroup !== "none";
  const homes = contextHomesEnabled();
  const buildings = homes && (state.scale >= 460 || coverageOn());
  const signature = [contextView.key, back, homes, buildings, scoutCategoryKey(), scoutKind].join("|");
  const vb = visibleContentBounds();
  if (contextDraw?.signature === signature && vb.minX >= contextDraw.minX && vb.maxX <= contextDraw.maxX &&
      vb.minY >= contextDraw.minY && vb.maxY <= contextDraw.maxY) return;
  const dx = (vb.maxX - vb.minX) * .12, dy = (vb.maxY - vb.minY) * .12;
  const pad = { minX: vb.minX - dx, maxX: vb.maxX + dx, minY: vb.minY - dy, maxY: vb.maxY + dy };
  const [w, n] = gcj02ToWgs84Client(...svgToLonLat(pad.minX, pad.minY));
  const [e, s] = gcj02ToWgs84Client(...svgToLonLat(pad.maxX, pad.maxY));
  const parts = [], shaded = new Map();
  visibleContext.clear();
  for (const k of contextLayers) {
    if ((k === "shade" && !back) || (k === "land" && !homes) || (k === "building" && !buildings)) continue;
    for (const tile of contextView.tiles) for (const row of tile[k]) {
      const bb = AtlasOsm.areaBounds(row);
      if (!bb) { contextView.incomplete = true; continue; }
      if (bb.west > e * 1e5 + 35 || bb.east < w * 1e5 - 35 || bb.north < s * 1e5 - 35 || bb.south > n * 1e5 + 35) continue;
      if (k === "shade" && !scoutIncludes(row[1])) continue;
      const shape = row._shape || (row._shape = AtlasOsm.decodeArea(row, true, wgs84ToGcj02Coord));
      if (!shape) { contextView.incomplete = true; continue; }
      const { _bbox, _d } = AtlasOsm.projectArea(shape, projectLonLat);
      if (!intersects(_bbox, pad)) continue;
      if (k === "shade") {
        const kind = shape.name;
        const tone = kind === "water" ? "lake" : kind === "beach" ? "sand" : kind === "park" ? "green" : "utility";
        if (!shaded.has(tone)) shaded.set(tone, []);
        shaded.get(tone).push(_d);
      } else {
        shape.cPt ||= projectLonLat(...shape.center);
        shape.layer = k;
        const key = String(shape.osmId);
        visibleContext.set(key, shape);
        parts.push(`<path class="referenceShape ${k}${estateByOsm.has(shape.osmId) ? " publicShape" : ""}" data-shape="${key}" fill-rule="evenodd" d="${_d}"/>`);
      }
    }
  }
  const backgrounds = [...shaded].map(([tone, paths]) =>
    `<path class="contextShade ${tone}" d="${paths.join("")}"/>`).join("");
  contextLayer.innerHTML = backgrounds + parts.join("");
  if (inspectedFeature?.id) contextLayer.querySelector(`[data-shape="${inspectedFeature.id}"]`)?.classList.add("inspected");
  contextDraw = { ...pad, signature };
}
