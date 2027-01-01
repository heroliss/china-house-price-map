// Independent public OSM extract, loaded only at neighbourhood level or on a name search.
// Tiles use WGS84 integers, online and rendered coordinates use GCJ-02.
let osmIndex = null, osmViewRequest = 0, osmLoading = false, osmUnavailable = false, osmPartial = false;
const osmTiles = new Map(), osmNames = new Map();
const osmIndexPath = "data/osm/index.json";
// Use the same tier for interaction, the legend, counts, and drawing.
const MAP_ZOOM = { districts: 2.8, streets: 38, metro: 42, parcels: 160, earlyParcels: 64 };
const osmThreshold = () => regionBgMode === "micro" ? MAP_ZOOM.earlyParcels : MAP_ZOOM.parcels;

async function getOsmIndex() {
  if (osmIndex) return osmIndex;
  const data = await loadAsset(osmIndexPath, AtlasOsm.validIndex);
  if (data) osmIndex = data;
  return data;
}

function decodeOsmTile(data, modern) {
  const res = [], pois = [];
  for (const row of data.res) {
    const compound = AtlasOsm.decodeArea(row, modern, wgs84ToGcj02Coord, AtlasGeo.ringCenter);
    if (compound?.name) {
      compound.name = reviewedHomeName(homeSections, compound.name, compound.osmId);
      res.push(compound);
    }
  }
  for (const row of data.pois) {
    if (!Array.isArray(row)) continue;
    const [x, y, kind, name, ref] = row;
    if (!AtlasOsm.e5(x, y) || typeof name !== "string" || !Object.hasOwn(osmCatalog, kind)) continue;
    const [lon, lat] = wgs84ToGcj02Coord(x / 1e5, y / 1e5);
    pois.push({ lon, lat, kind, name: name || osmCatalog[kind].label, anonymous: !name, ref });
  }
  return { res, pois, bundled: true, incomplete: res.length !== data.res.length || pois.length !== data.pois.length };
}

function tileNumbers(index, lon, lat, halfWidth, halfHeight, hw, hh) {
  return AtlasOsm.tiles(index.tiles, lon, lat, halfWidth, halfHeight, hw, hh);
}

async function getOsmTile(index, id) {
  if (osmTiles.has(id)) {
    const cell = osmTiles.get(id);
    osmTiles.delete(id);
    osmTiles.set(id, cell);
    return cell;
  }
  const data = await loadAsset("data/osm/tile-" + id + ".json",
    j => Array.isArray(j?.res) && Array.isArray(j?.pois) &&
      j.res.length === index.tiles[id][4] && j.pois.length === index.tiles[id][5]);
  if (!data) return null;
  if (!osmTiles.has(id)) {
    if (osmTiles.size >= 28) osmTiles.delete(osmTiles.keys().next().value);
    osmTiles.set(id, decodeOsmTile(data, index.schema === 2));
  }
  return osmTiles.get(id);
}

let lastTileSet = "", resolvedOsmFrame = "", settledOsmFrame = "";
function currentOsmFrame() {
  const { width, height } = viewMetrics().rect;
  return [state.x, state.y, state.scale, width, height].join("/");
}
async function showOsmView(lon, lat, force = false) {
  const token = ++osmViewRequest;
  const frame = currentOsmFrame();
  osmLoading = true;
  updateScaleBadge();
  try {
    const index = await getOsmIndex();
    if (token !== osmViewRequest) return;
    osmUnavailable = !index;
    if (!index || (!force && state.scale < osmThreshold())) return;
    const vb = visibleContentBounds();
    const [west, north] = svgToLonLat(vb.minX, vb.minY);
    const [east, south] = svgToLonLat(vb.maxX, vb.maxY);
    const hw = Math.abs(east - west) / 2, hh = Math.abs(north - south) / 2;
    const margin = Math.max(.023, .019 / Math.cos(lat * Math.PI / 180));
    const candidates = tileNumbers(index, lon, lat, hw * 1.08 + margin, hh * 1.08 + .020, hw + .0005, hh + .0005);
    const ids = candidates.slice(0, index.schema === 2 ? 16 : 10);
    // A slow or missing context tile must not delay prices or a deep link.
    requestContextView(index, lon, lat, hw, hh);
    requestLineView(index, lon, lat, hw, hh);
    osmPartial = candidates.length > ids.length;
    const tileKey = ids.length ? ids.join(":") : "empty";
    if (tileKey === lastTileSet) {
      osmPartial ||= [...microCellCache.values()].some(c => c.bundled && c.incomplete);
      return;
    }
    if (lastTileSet === "failed:" + ids.join(":") && ids.some(i => assetPaused("data/osm/tile-" + i + ".json"))) {
      osmUnavailable = true;
      return;
    }
    const cells = await Promise.all(ids.map(id => getOsmTile(index, id)));
    if (token !== osmViewRequest) return;
    osmUnavailable = cells.some(c => !c);
    osmPartial ||= osmUnavailable || cells.some(c => c?.incomplete);
    for (const [k, cell] of microCellCache) if (cell.bundled) microCellCache.delete(k);
    cells.forEach((cell, i) => { if (cell) microCellCache.set("osm:" + ids[i], cell); });
    lastTileSet = osmUnavailable ? "failed:" + tileKey : tileKey;
    microDataVersion++;
    invalidateStreetSeedsForVisible();
    scheduleMicroLayerRefresh(45);
    if (activeId && (selectedCommunityDetail || selectedMicroCompound)) {
      const r = placeById.get(activeId);
      if (r) renderXqSubPanel(r, streetPlatesCache?.platesByDistrict?.[r.sk]);
    }
  } finally {
    if (token === osmViewRequest) {
      osmLoading = false;
      // Panning within the same tile set still completes a new distance
      // query. Resolve the frame even when no tile had to be decoded.
      if (frame !== resolvedOsmFrame) {
        resolvedOsmFrame = frame;
        if (hasExclusion()) scheduleMicroLayerRefresh(30);
      }
      syncNearbyRetry();
      updateCoverageHint();
      updateScaleBadge();
    }
  }
}

function ensureViewportMicroArea(forceGcjLon = null, forceGcjLat = null) {
  const force = Number.isFinite(forceGcjLon) && Number.isFinite(forceGcjLat);
  if (!force && (!fineModeEnabled || state.scale < osmThreshold())) return;
  const c = svgToContent(svgCenterPoint());
  // A selected home near an edge cannot replace the viewport as the centre
  // of a distance search, or the opposite edge may miss its neighbours.
  const centred = force && !(distanceRules.size && state.scale >= osmThreshold());
  const [lon, lat] = gcj02ToWgs84Client(...(centred ? [forceGcjLon, forceGcjLat] : svgToLonLat(c.x, c.y)));
  if (!AtlasGeo.validPoint(lon, lat) || lon < 72 || lon > 136 || lat < 3 || lat > 55) return;
  showOsmView(lon, lat, force);
  if (!metroNetworkCache && !metroNetworkLoading && !metroVisible) {
    ensureMetroLoaded().then(data => { if (data) scheduleMicroLayerRefresh(45); });
  }
  if (liveExtras && (force || state.scale >= 165)) requestNearbyCell(lon, lat);
}

// One request per settled centre cell, shared with the optional local server.
async function requestNearbyCell(lon, lat) {
  const step = .03, s = Math.floor(lat / step) * step, w = Math.floor(lon / step) * step;
  const key = [s, w, s + step, w + step].map(v => v.toFixed(3)).join(":");
  if (microCellLoading.size || microCellCache.has(key) || !liveExtras) return;
  const cell = await fetchMicroCellData(s, w, s + step, w + step);
  if (!cell) return;
  const dynamic = [...microCellCache].filter(([, v]) => !v.bundled);
  if (dynamic.length > 24) microCellCache.delete(dynamic[0][0]);
  invalidateStreetSeedsForVisible();
  scheduleMicroLayerRefresh(60);
}

// Viewport repaints must not supersede a deep link while it awaits its index.
// User navigation invalidates this token immediately.
let pendingHomeNavigation = null;
function scheduleViewportMicroArea() {
  clearTimeout(microAreaFetchTimer);
  if (pendingHomeNavigation === navigationRequest) return;
  if (!fineModeEnabled || state.scale < osmThreshold()) {
    clearContextView();
    clearLineView();
    osmViewRequest++;
    resolvedOsmFrame = "";
    osmLoading = false;
    return;
  }
  microAreaFetchTimer = setTimeout(() => ensureViewportMicroArea(), 180);
}

// Public area-name index is sharded by the first character. A search never has
// to fetch every shape in China, and no typed text leaves the website.
let activeNameQuery = "", osmSearchHits = [], osmNameRequest = 0;

async function readOsmNames(index, prefix) {
  const bucket = prefix.codePointAt(0) % index.nameGroups;
  if (osmNames.has(bucket)) return osmNames.get(bucket);
  const records = await loadAsset("data/osm/names-" + bucket + ".json", Array.isArray);
  if (!records) return [];
  if (osmNames.size >= 5) osmNames.delete(osmNames.keys().next().value);
  osmNames.set(bucket, records);
  return records;
}

async function searchOsmNames(q) {
  if (q === activeNameQuery) return;
  const request = ++osmNameRequest;
  activeNameQuery = q;
  osmSearchHits = [];
  if (q.length < 2 || q.length > 70 || !/[\u3400-\u9fff]/.test(q[0])) return;
  const index = await getOsmIndex();
  if (!index || request !== osmNameRequest) return;
  const local = qualifiedName(q);
  const terms = local?.name.length >= 2 ? [local, { name: q }] : [{ name: q }];
  const parts = await Promise.all(terms.map(t => readOsmNames(index, t.name)));
  if (request !== osmNameRequest) return;
  const seen = new Set(), center = svgToContent(svgCenterPoint());
  for (const [i, rows] of parts.entries()) {
    const term = terms[i];
    for (const entry of rows) {
      if (!Array.isArray(entry)) continue;
      const [x, y, rawName, id] = entry;
      const name = reviewedHomeName(homeSections, rawName, id);
      if (typeof name !== "string" || !name.toLowerCase().startsWith(term.name) ||
          !Number.isSafeInteger(id) || seen.has(id) || !AtlasGeo.validPoint(x / 1e5, y / 1e5)) continue;
      const [lon, lat] = wgs84ToGcj02Coord(x / 1e5, y / 1e5);
      const pt = projectLonLat(lon, lat);
      const city = containingRegion(pt.x, pt.y, true);
      if (!city || (term.city && term.city !== city)) continue;
      seen.add(id);
      osmSearchHits.push({ id, name, lon, lat, city, exact: name.toLowerCase() === term.name,
        distance: Math.hypot(pt.x - center.x, pt.y - center.y) });
    }
  }
  if (osmSearchHits.length) {
    osmSearchHits.sort((a, b) => Number(b.exact) - Number(a.exact) || a.distance - b.distance);
    renderRows(search.value, true);
  }
}

async function goToOsmHome(hit) {
  const token = ++navigationRequest;
  const source = detailSources.find(s => s.prov === hit.city.province);
  fineModeEnabled = true;
  cancelMoveAnimation();
  focusLonLat(hit.lon, hit.lat, hit.zoom || 1550, false);
  if (window.innerWidth <= 900) mapShell.scrollIntoView({ block: "start" });
  clearTimeout(microAreaFetchTimer);
  const point = projectLonLat(hit.lon, hit.lat);
  const city = cityOf(hit.city);
  const code = communityCities.find(([name]) => city && cityForSearch(name) === city)?.[1];
  pendingHomeNavigation = token;
  try {
    await Promise.all([
      source && loadDetailSource(source),
      ensureStreetPlatesLoaded(), ensureHomeCenters(),
      code && ensureCityShard(code),
      // A shared filter may hide the target until its market file arrives.
      // Wait for the same pending request that powers the map and directory.
      code && ensureHomeMarket(code),
      showOsmView(...gcj02ToWgs84Client(hit.lon, hit.lat), true)
    ]);
  } finally {
    if (pendingHomeNavigation === token) pendingHomeNavigation = null;
  }
  if (token !== navigationRequest) return;
  const vb = visibleContentBounds();
  if (point.x < vb.minX || point.x > vb.maxX || point.y < vb.minY || point.y > vb.maxY) return;
  applyTransform({ forceLabels: true });
  const comp = [...renderedCompoundsByKey.values()].find(c => c.osmId === hit.id);
  if (comp && parcelShown(comp)) {
    const layout = comp.market?.ijRents?.some(g => g.rooms === hit.signedLayout) ? hit.signedLayout : 0;
    onTapResidentialCompound(comp.key, { signed: !!layout, signedLayout: layout });
  } else {
    selectRegion((containingRegion(point.x, point.y) || hit.city).id);
    showToast(comp ? "当前图层隐藏了这个小区，可在图层中调整" : "已定位到附近区域");
  }
}
