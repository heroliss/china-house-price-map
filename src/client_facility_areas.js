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

// A late polygon may change the nearest kind, name or distance in a group.
// Preserve the user's open sections. Restore focus only for the same facility.
function livingPanelState(box) {
  if (!box) return null;
  const active = box.contains(document.activeElement) && document.activeElement;
  return {
    lon: box.dataset.lon, lat: box.dataset.lat,
    open: new Set([...box.querySelectorAll("details[open]")].map(el => el.dataset.section)),
    section: active && active.closest(".livingDetail")?.dataset.section,
    site: active && active.closest("button")?.dataset.site,
  };
}
function restoreLivingPanel(box, saved) {
  if (!box || !saved || box.dataset.lon !== saved.lon || box.dataset.lat !== saved.lat) return;
  for (const group of box.querySelectorAll(".livingDetail")) {
    group.open = saved.open.has(group.dataset.section);
    if (saved.section !== group.dataset.section) continue;
    const button = saved.site && [...group.querySelectorAll("button")].find(el => el.dataset.site === saved.site);
    (button || group.querySelector("summary")).focus({ preventScroll: true });
  }
}

function refreshLivingSites() {
  for (const box of document.querySelectorAll(".livingBox[data-lon]")) {
    const html = renderLivingCircleCardHtml(Number(box.dataset.lon), Number(box.dataset.lat));
    if (!html) continue;
    const state = livingPanelState(box);
    const tpl = document.createElement("template");
    tpl.innerHTML = html;
    const next = tpl.content.firstElementChild;
    box.replaceWith(next);
    restoreLivingPanel(next, state);
  }
}
