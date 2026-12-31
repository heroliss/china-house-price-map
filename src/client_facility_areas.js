// Site distances are measured to the closest mapped part of the area.
// Smaller sites with a marker only keep their representative-point distance.
const areaKind = kind => !!osmCatalog[kind]?.footprint;
const areaRulesActive = () => [...distanceRules.keys()].some(areaKind);
const needAreaMargin = () => areaRulesActive() || areaKind(scoutKind) ||
  Boolean(selectedMicroCompound || selectedCommunityDetail?.lng);
const areaRef = row => (row[0] < 0 ? "r" : "w") + Math.abs(row[0]);
let facilityAreaIndex = null;

function facilityAreas() {
  if (facilityAreaIndex?.tiles === contextView.tiles && facilityAreaIndex.version === microDataVersion) {
    return facilityAreaIndex;
  }
  return facilityAreaIndex = { ...indexSites(contextView.tiles, microCellCache.values()),
    tiles: contextView.tiles, version: microDataVersion };
}

function indexSites(tiles, cells) {
  const sites = new Set(), markers = new Map();
  let incomplete = false;
  const grid = AtlasLines.spatialGrid(tiles, "shade", row => {
    const box = AtlasOsm.areaBounds(row);
    if (!box || !areaKind(row[1])) {
      incomplete = true;
      return null;
    }
    sites.add(areaRef(row));
    return box;
  });
  if (sites.size) for (const tile of cells) {
    for (const p of tile.pois || []) if (p.ref && sites.has(p.ref) && areaKind(p.kind)) markers.set(p.ref, p);
  }
  return { grid, markers, incomplete };
}

function nearestSiteDistance(kind, lon, lat, radius) {
  const { grid } = facilityAreas();
  let best = Infinity;
  AtlasLines.visitGrid(grid, lon, lat, radius, row => {
    if (row[1] !== kind || best === 0) return;
    const pt = AtlasOsm.closestArea(row, lon, lat, Math.min(radius, best));
    if (pt) best = pt.distance;
  });
  return best;
}

function nearbySites(gLon, gLat, radius, only = "", index = null) {
  if (!index && !contextView.tiles.length) return [];
  const [lon, lat] = gcj02ToWgs84Client(gLon, gLat);
  const { grid, markers } = index || facilityAreas();
  const items = [];
  AtlasLines.visitGrid(grid, lon, lat, radius, row => {
    const kind = row[1];
    if (only && only !== kind) return;
    const pt = AtlasOsm.closestArea(row, lon, lat, radius);
    if (!pt) return;
    const ref = areaRef(row);
    const marker = markers.get(ref);
    const name = marker?.name || osmCatalog[kind].label;
    const [x, y] = wgs84ToGcj02Coord(pt.lon, pt.lat);
    items.push({ kind, ref, name, shortName: formatSmartBadgeName(name, 24), lon: x, lat: y,
      anonymous: !marker || !!marker.anonymous, boundary: true, distM: Math.round(pt.distance) });
  });
  return items;
}

function refreshLivingSites() {
  // Retain any open categories and keyboard focus across a late polygon response.
  for (const box of document.querySelectorAll(".livingBox[data-lon]")) {
    const open = [...box.querySelectorAll("details[open] summary b")].map(t => t.textContent);
    const focused = box.contains(document.activeElement) && document.activeElement.closest("details")?.querySelector("b")?.textContent;
    const html = renderLivingCircleCardHtml(Number(box.dataset.lon), Number(box.dataset.lat));
    if (!html) continue;
    const tpl = document.createElement("template");
    tpl.innerHTML = html;
    const next = tpl.content.firstElementChild;
    for (const summary of next.querySelectorAll("summary")) {
      summary.parentElement.open = open.includes(summary.querySelector("b").textContent);
    }
    box.replaceWith(next);
    if (focused) [...next.querySelectorAll("summary")].find(el =>
      el.querySelector("b").textContent === focused)?.focus({ preventScroll: true });
  }
}
