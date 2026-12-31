// Positive values require a nearby feature. Negative values remove *known*
// near neighbours only, without claiming that the remaining homes are quiet.
const distanceRules = new Map();
let stopTarget = null;
const knownRadii = [100, 200, 300, 500, 800, 1000, 1200, 1500, 2000];
const ruleLabel = kind => kind === "stop" ? fmtMetroStationTitle(stopTarget?.name) :
  (lineKind(kind) || osmCatalog[kind]).label;
const ruleText = (k, m) => (m < 0 ? "排除已标" : "") + ruleLabel(k) + " ≤" + Math.abs(m) + "m";
const ruleSummary = () => [...distanceRules].map(([k, m]) => ruleText(k, m)).join(" · ");
const hasExclusion = () => [...distanceRules.values()].some(n => n < 0);
const hasTarget = kind => !!lineKind(kind) || (Object.hasOwn(osmCatalog, kind) && !!osmCatalog[kind].group);
const missingLines = () => lineRulesActive() && (!lineView.key || lineView.failed || lineView.incomplete || lineView.partial);
const missingSites = () => areaRulesActive() && (!contextView.ranged || contextView.failed ||
  contextView.partial || contextView.incomplete || !contextView.key);
const incompleteDistanceData = () => osmPartial || osmUnavailable || missingLines() || missingSites() ||
  ((distanceRules.has("subway") || distanceRules.has("exit")) && !metroNetworkCache);
const waitingForDistance = () => (hasExclusion() && settledOsmFrame !== resolvedOsmFrame) ||
  (lineRulesActive() && !!lineView.pending) || (areaRulesActive() && !!contextView.pending);
const excludeUnavailable = () => hasExclusion() && (incompleteDistanceData() || !lastTileSet || waitingForDistance());
const distanceNote = (preview = false) => (preview || hasExclusion()) ? "仅排除已标近邻，未标处仍可能有同类设施。" : "按直线距离筛选，可能漏标。";
let distancesCache = null;

function rulesForLink() {
  return [...distanceRules].map(([kind, meters]) => kind + "." + meters +
    (kind === "stop" && stopTarget ? "." + Math.round(stopTarget.lon * 1e5) + "." + Math.round(stopTarget.lat * 1e5) : "")
  ).join("~");
}
function loadRules(value) {
  if (!value || value.length > 120) return;
  const rules = new Map();
  let stop;
  for (const clause of value.split("~")) {
    const at = /^stop\.(\d{3,4})\.(\d{7,8})\.(\d{7})$/.exec(clause);
    if (at) {
      if (rules.size >= 4 || stop || !knownRadii.includes(+at[1])) return;
      const nodes = stationFacilities()?.nodes.filter(n =>
        Math.round(n.lon * 1e5) === +at[2] && Math.round(n.lat * 1e5) === +at[3]);
      if (nodes?.length !== 1) { showToast("快照未能核实分享的站点，未套用周边条件"); return; }
      stop = nodes[0];
      rules.set("stop", +at[1]);
      continue;
    }
    const parts = /^([A-Za-z]{1,20})\.(-?\d{3,4})$/.exec(clause);
    if (!parts || !hasTarget(parts[1]) ||
      !knownRadii.includes(Math.abs(+parts[2])) || rules.has(parts[1]) || rules.size >= 4) return;
    rules.set(parts[1], +parts[2]);
  }
  distanceRules.clear();
  stopTarget = stop || null;
  for (const [kind, meters] of rules) distanceRules.set(kind, meters);
  syncDistanceControls();
}

function prepareDistanceIndex() {
  const key = [microDataVersion, !!metroNetworkCache, rulesForLink()].join("/");
  const areas = areaRulesActive() ? contextView.tiles : null;
  if (distancesCache?.key === key && distancesCache.lines === lineView.tiles && distancesCache.areas === areas) return distancesCache;
  const covered = areas && facilityAreas().markers;
  const grids = new Map();
  for (const [kind] of distanceRules) {
    const target = lineKind(kind);
    grids.set(kind, target ? AtlasLines.lineGrid(lineView.tiles, target.family) : new Map());
  }
  const add = (kind, lon, lat) => {
    const grid = grids.get(kind);
    const id = Math.floor(lon * 100) * 20000 + Math.floor(lat * 100);
    let row = grid.get(id);
    if (!row) grid.set(id, row = []);
    row.push({ lon, lat });
  };
  for (const tile of facilityCells()) {
    if (tile === networkFacilities && !grids.has("subway")) continue;
    for (const p of tile.pois || []) {
      if (grids.has(p.kind) && !covered?.has(p.ref) && AtlasGeo.validPoint(p.lon, p.lat) && !duplicateStation(p)) add(p.kind, p.lon, p.lat);
    }
  }
  return distancesCache = { key, grids, areas, lines: lineView.tiles, memo: new WeakMap() };
}

function distanceMatches(record) {
  if (!distanceRules.size) return [];
  const item = record.center || record.lng ? record : directoryRecord(record);
  if (!item) return null;
  // No unknown record is allowed through an exclusion while its source
  // tiles are missing. Changing the radius must invalidate cached decisions.
  if (lineRulesActive() && !lineView.key) return null;
  if (excludeUnavailable()) return null;
  const { grids, memo } = prepareDistanceIndex();
  if (memo.has(item)) return memo.get(item);
  const [lon, lat] = item.center || [item.lng, item.lat];
  if (!AtlasGeo.validPoint(lon, lat)) return null;
  const result = [], cos = Math.cos(lat * Math.PI / 180);
  let wgs;
  for (const [kind, radius] of distanceRules) {
    const grid = grids.get(kind);
    const m = Math.abs(radius);
    let nearest;
    if (kind === "stop") {
      if (!stopTarget) return null;
      nearest = haversineKm(lon, lat, stopTarget.lon, stopTarget.lat) * 1000;
    } else if (lineKind(kind)) {
      wgs ||= gcj02ToWgs84Client(lon, lat);
      nearest = AtlasLines.nearestMeters(grid, wgs[0], wgs[1], m);
    } else {
      nearest = closestPointDistance(grid, lon, lat, cos, m);
      if (areaKind(kind)) {
        wgs ||= gcj02ToWgs84Client(lon, lat);
        nearest = Math.min(nearest, nearestSiteDistance(kind, wgs[0], wgs[1], m));
      }
    }
    if ((nearest <= m) !== (radius > 0)) {
      memo.set(item, null);
      return null;
    }
    // For an exclusion we know only that no record was found within m.
    result.push(radius < 0 ? null : Math.round(nearest));
  }
  memo.set(item, result);
  return result;
}

function closestPointDistance(grid, lon, lat, cos, m) {
  let nearest = Infinity;
  const dy = m / 110000, dx = dy / cos;
  const right = Math.floor((lon + dx) * 100), top = Math.floor((lat + dy) * 100);
  for (let x = Math.floor((lon - dx) * 100); x <= right; ++x) {
    for (let y = Math.floor((lat - dy) * 100); y <= top; ++y) {
      const points = grid.get(x * 20000 + y);
      if (!points) continue;
      for (const p of points) {
        if (Math.abs(p.lon - lon) > dx || Math.abs(p.lat - lat) > dy) continue;
        const dist = haversineKm(lon, lat, p.lon, p.lat) * 1000;
        if (dist < nearest) nearest = dist;
      }
    }
  }
  return nearest;
}

function syncDistanceControls() {
  if (!distanceRules.has("stop")) stopTarget = null;
  const near = scoutNode("stationRadius");
  if (near) near.value = String(distanceRules.get("stop") || "");
  const status = scoutNode("distanceReset"), active = scoutNode("distanceChips");
  const summary = ruleSummary();
  status.hidden = !distanceRules.size;
  status.textContent = "条件 " + distanceRules.size + " ×";
  status.title = "清除周边条件 " + summary;
  status.setAttribute("aria-label", status.title);
  active.hidden = !distanceRules.size;
  const chips = [...distanceRules].map(([kind, m]) =>
    `<button data-remove-rule="${kind}" type="button" aria-label="取消${escapeHtml(ruleText(kind, m))}">${escapeHtml(ruleText(kind, m))} ×</button>`).join("");
  if (active._last !== chips) {
    active.innerHTML = chips;
    active._last = chips;
  }
  scoutNode("distanceControls").hidden = !scoutKind || scoutGroup === "none";
  const add = scoutNode("distanceAdd");
  const selected = distanceRules.get(scoutKind);
  add.disabled = !selected && distanceRules.size >= 4;
  add.textContent = add.disabled ? "已选 4 项" : selected ? "更新条件" : "筛小区";
  const select = scoutNode("distanceRadius");
  if (select._previous !== scoutKind) {
    if (selected) select.value = String(Math.abs(selected));
    scoutNode("distanceMode").value = selected < 0 ? "exclude" : "include";
    select._previous = scoutKind;
  }
  const message = scoutNode("distanceNote");
  message.hidden = !distanceRules.size && !scoutKind;
  const missing = (lineRulesActive() && !lineView.key) || excludeUnavailable();
  const preview = !scoutNode("distanceControls").hidden && scoutNode("distanceMode").value === "exclude";
  message.textContent = (waitingForDistance() ? "正在加载周边…" : missing ? "分片不足，放大或重试。" : incompleteDistanceData() ? "已加载部分数据。" : "") +
    (distanceRules.size ? "须同时满足全部条件。" : "") + distanceNote(preview) +
    (areaKind(scoutKind) || areaRulesActive() ? "有用地轮廓时量至最近范围，入口另查。" : "");
  const sort = scoutNode("distanceSort");
  const closest = [...distanceRules].find(([, m]) => m > 0);
  sort.hidden = !closest;
  if (closest) sort.textContent = "最近" + ruleLabel(closest[0]);
  else if (directorySort.value === "proximity") directorySort.value = "samples";
}

function changeDistanceRules() {
  distancesCache = null;
  directorySignature = "";
  syncDistanceControls();
  scheduleTransform({ forceLabels: true });
  if (!distanceRules.size) showToast("已清除周边距离条件");
  else showToast("周边筛选 · " + ruleSummary());
}

function initDistanceControls() {
  const select = scoutNode("distanceRadius");
  select.innerHTML = knownRadii.map(n => `<option value="${n}">${n} 米内</option>`).join("");
  select.value = "800";
  scoutNode("distanceMode").onchange = syncDistanceControls;
  scoutNode("distanceAdd").onclick = () => {
    const radius = Number(select.value);
    if (!hasTarget(scoutKind) || !knownRadii.includes(radius) ||
        (distanceRules.size >= 4 && !distanceRules.has(scoutKind))) return;
    const mode = scoutNode("distanceMode").value;
    distanceRules.set(scoutKind, mode === "exclude" ? -radius : radius);
    changeDistanceRules();
    setScoutOpen(false);
    scoutToggle.focus({ preventScroll: true });
  };
  scoutNode("distanceChips").onclick = event => {
    const kind = event.target.closest("[data-remove-rule]")?.dataset.removeRule;
    if (!distanceRules.delete(kind)) return;
    changeDistanceRules();
    scoutSelect.focus({ preventScroll: true });
  };
  scoutNode("distanceReset").onclick = () => {
    distanceRules.clear();
    changeDistanceRules();
    scoutToggle.focus({ preventScroll: true });
  };
  syncDistanceControls();
}
