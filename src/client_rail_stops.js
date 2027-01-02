// Explore the published stop order. No timetable or journey time is inferred.
const stationTrip = scoutNode("stationTrip"), stationRadius = scoutNode("stationRadius");
const stationExits = scoutNode("stationExits"), exitList = scoutNode("exitList"), stationReturn = scoutNode("stationReturn");
let selectedRail = null, exitOrigin = null;

function clearStationTrip() {
  exitOrigin = null;
  stationReturn.hidden = stationExits.hidden = true;
  featureInfo.classList.remove("exitsOpen");
  exitList.replaceChildren();
  if (!selectedRail) return;
  selectedRail = null;
  featureInfo.classList.remove("railOpen");
  stationTrip.hidden = stationRadius.hidden = true;
  stationTrip.replaceChildren();
  highlightStationRoute();
}

function highlightStationRoute() {
  const route = selectedRail?.entry?.route;
  metroLineLayer.classList.toggle("railSelected", !!route);
  metroLineLayer.querySelectorAll(".onRoute").forEach(p => p.classList.remove("onRoute"));
  for (const [ci, li] of route?.traces || []) {
    metroLineLayer.querySelector(`[data-mcity="${ci}"][data-mline="${li}"]`)?.classList.add("onRoute");
  }
}

// 只在主动定位时避让卡片。窄屏下留出选站控件、选中光圈和署名的位置，
// 很矮的横屏把站点移到卡片右侧。拖图、点击已有车站都不改变视野中心。
function focusStationView(node, scale) {
  const { rect } = viewMetrics();
  let x = rect.width / 2, y = rect.height / 2;
  // 两排按钮和内边距约需 130px，高亮圆留 24px，底部在手机多留 22px 给署名。
  const below = window.matchMedia("(max-width: 602px)").matches ? 184 : 162;
  if (x < 370 && y < below) {
    if (rect.width >= 440 && rect.height < below + 80) x = 374;
    else y = Math.max(80, rect.height - below);
  }
  focusLonLat(node.lon, node.lat, scale, false, clientToSvg(rect.left + x, rect.top + y));
}

function visitStation(key, via = null, move = true) {
  const node = stationFacilities()?.byKey.get(key);
  if (!node || pickingSite) return;
  if (coverageOn()) setCoverage(false);
  if (!metroVisible) toggleMetroButton.click();
  if (move || !fineModeEnabled || state.scale < Math.max(250, osmThreshold())) {
    fineModeEnabled = true;
    toggleFineModeButton?.classList.add("active");
    cancelMoveAnimation();
    focusStationView(node, Math.max(state.scale, 680));
  }
  navigationRequest++;
  if (distanceRules.has("stop")) followStation(node);
  else selectStationRegion(node, navigationRequest);
  inspectMapFeature(node.place, true, via);
  if (window.innerWidth <= 900) mapShell.scrollIntoView({ block: "start" });
}

async function selectStationRegion(node, token) {
  const pt = projectLonLat(node.lon, node.lat);
  const base = containingRegion(pt.x, pt.y, true);
  await loadDetailSource(detailSources.find(source => source.prov === base?.province));
  if (navigationRequest !== token || selectedRail?.node !== node || distanceRules.has("stop")) return;
  // A newly mounted layer is hidden until the next paint. Resolve against
  // the same detail geometry the user is about to see.
  updateDetailVisibility();
  const region = containingRegion(pt.x, pt.y);
  if (region) {
    const zone = resolveStreetZoneAtContentPt(region, pt.x, pt.y);
    if (zone?.plate && !zone.isOfficialOnly) selectStreetPlate(region.id, zone.plateIdx, false);
    else selectRegion(region.id, false);
  } else if (activeId) returnToList(false);
}

function followStation(node) {
  stopTarget = node;
  directorySort.value = "proximity";
  if (!kpiViewportLinked) toggleKpiViewportBtn?.click();
  if (scopeMode === "city") document.querySelector('.scopePill[data-scope="all"]')?.click();
  if (activeId || search.value) {
    clearTimeout(searchDebounce);
    search.value = "";
    returnToList(false);
  }
  distancesCache = null;
  syncDistanceControls();
  scheduleTransform({ forceLabels: true });
}

function stationDistanceChanged() {
  const node = selectedRail?.node;
  const m = Number(stationRadius.value);
  if (!node) return;
  if (!m) {
    distanceRules.delete("stop");
    changeDistanceRules();
  } else if (!distanceRules.has("stop") && distanceRules.size >= 4) {
    stationRadius.value = "";
    showToast("最多组合 4 个条件，请先移除一个条件");
  } else if (knownRadii.includes(m)) {
    const rest = [...distanceRules].filter(([key]) => key !== "stop");
    distanceRules.clear();
    distanceRules.set("stop", m);
    for (const [key, value] of rest) distanceRules.set(key, value);
    followStation(node);
    showToast("按本站直线距离筛选，切换车站时同步更新");
  }
  refreshFeatureHomes();
}
stationRadius.onchange = stationDistanceChanged;

function showStationTrip(key, via) {
  const node = stationFacilities()?.byKey.get(key);
  if (!node) return;
  const entry = node.routes.find(row => row.route === via) || node.routes[0];
  selectedRail = { node, entry };
  const link = scoutNode("featureSource");
  link.textContent = "高德地铁 ↗";
  link.hidden = false;
  link.href = "https://map.amap.com/subway/index.html";
  if (!entry) return;
  scoutNode("featureSummary").textContent = "按本站直线距离筛选，切站同步更新。轨道网络 " +
    (metroNetworkCache.updatedAt || "") + "，请核实出入口及运营状态。";
  featureInfo.classList.add("railOpen");
  stationTrip.hidden = stationRadius.hidden = false;
  if (!stationRadius.options.length) {
    stationRadius.innerHTML = '<option value="">站旁筛选</option>' +
      knownRadii.map(m => `<option value="${m}">${m} 米内</option>`).join("");
  }
  if (distanceRules.has("stop") && node !== stopTarget) followStation(node);
  stationRadius.value = String(distanceRules.get("stop") || "");
  const { route } = entry;
  const graph = stationFacilities();
  const name = id => escapeHtml(graph.byKey.get(id)?.name || "");
  const title = r => escapeHtml(r.line.n) + (r.line.lo ? " · 环线" :
    " · " + name(r.keys[0]) + " ↔ " + name(r.keys.at(-1)));
  const routes = node.routes.map(({ route: r }, i) =>
    `<option value="${i}"${r === route ? " selected" : ""}>${title(r)}</option>`).join("");
  const edgeButton = (step, word) => {
    const id = AtlasRail.adjacent(entry, step);
    const text = id ? name(id) : "线路端点";
    return `<button type="button" data-route-step="${step}" ${id ? "" : "disabled"} aria-label="${word} ${text}" title="${text}">
      <span>${word}</span><b>${text}</b></button>`;
  };
  const options = route.keys.map((id, i) => `<option value="${id}"${id === node.key ? " selected" : ""}>${i + 1} · ${name(id)}</option>`).join("");
  stationTrip.innerHTML = `<div class="stationRoute">
    ${metroLineChip(route.line, route.line.b)}
    <select aria-label="切换轨道线路或支线" id="stationLine">${routes}</select>
    <button type="button" id="exitToggle" aria-controls="stationExits" aria-expanded="false" hidden></button>
    <span class="exitHint">直线 300 米内，可能含邻站出口。<br>以现场开放情况为准。</span>
    </div><div class="stationSteps">${edgeButton(-1, "上一站")}
    <label>全线 ${route.keys.length} 站<select aria-label="沿线选择车站" id="stationJump">${options}</select></label>
    ${edgeButton(1, "下一站")}</div>`;
  refreshStationExits();
  highlightStationRoute();
}

stationTrip.addEventListener("change", event => {
  if (!selectedRail) return;
  const { node, entry } = selectedRail;
  if (event.target.id === "stationLine") {
    const next = node.routes[Number(event.target.value)];
    if (!next) return;
    showStationTrip(node.key, next.route);
    scoutNode("stationLine").focus({ preventScroll: true });
  } else if (event.target.id === "stationJump") {
    visitStation(event.target.value, entry.route);
    scoutNode("stationJump")?.focus({ preventScroll: true });
  }
});

stationTrip.addEventListener("click", event => {
  if (event.target.closest("#exitToggle")) {
    expandStationExits(stationExits.hidden);
    return;
  }
  const step = Number(event.target.closest("[data-route-step]")?.dataset.routeStep);
  if (!selectedRail || Math.abs(step) !== 1) return;
  const key = AtlasRail.adjacent(selectedRail.entry, step);
  if (!key) return;
  visitStation(key, selectedRail.entry.route);
  const next = stationTrip.querySelector(`[data-route-step="${step}"]`);
  (next?.disabled ? scoutNode("stationJump") : next)?.focus({ preventScroll: true });
});

function exitDirection(node, point) {
  if (point.distM < 10) return "";
  const dx = (point.lon - node.lon) * Math.cos(node.lat * Math.PI / 180);
  const octant = Math.round(Math.atan2(dx, point.lat - node.lat) * 4 / Math.PI);
  return ["北", "东北", "东", "东南", "南", "西南", "西", "西北"][(octant + 8) % 8];
}

// Match by proximity only. An interchange may have entrances of another station nearby.
function refreshStationExits() {
  const node = selectedRail?.node;
  const toggle = scoutNode("exitToggle");
  if (!toggle || node?.place.kind !== "subway") return;
  const reading = osmLoading || microCellLoading.size > 0;
  const stamp = node.key + "/" + microDataVersion + "/" + reading;
  if (toggle.dataset.stamp === stamp) return;
  const rows = queryNearbyLivingCircle(node.lon, node.lat, .3).exit;
  const note = rows.length ? rows.length + " 处" : reading ? "读取中" : "暂无记录";
  toggle.title = "直线 300 米内已收录的地铁口 · " + note;
  toggle.setAttribute("aria-label", toggle.title);
  toggle.innerHTML = scoutBadge("exit") + `<span>地铁口 ${rows.length || (reading ? "…" : "—")}</span><b>‹ 收起</b>`;
  toggle.hidden = false;
  toggle.dataset.stamp = stamp;
  const focusedKey = document.activeElement?.dataset.stationExit;
  const buttons = rows.map(point => {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.stationExit = livingSiteKey(point);
    const dir = exitDirection(node, point);
    const name = point.anonymous ? "未编号" : point.name.trim().replace(/^([a-z0-9]+)(?:出口)?$/i, "$1口");
    button.innerHTML = `<b>${escapeHtml(name)}</b><span>${dir} ${point.distM} 米</span>`;
    button.onclick = () => inspectExit(node, point);
    return button;
  });
  exitList.replaceChildren(...buttons);
  if (!rows.length) {
    const empty = document.createElement("p");
    empty.textContent = reading ? "正在读取地铁口…" : "当前数据未收录附近地铁口，请核对车站指示。";
    exitList.appendChild(empty);
  }
  if (focusedKey) (buttons.find(b => b.dataset.stationExit === focusedKey) || toggle).focus({ preventScroll: true });
}

function expandStationExits(open) {
  scoutNode("exitToggle").setAttribute("aria-expanded", String(open));
  stationExits.hidden = !open;
  featureInfo.classList.toggle("exitsOpen", open);
  featureInfo.scrollTop = 0;
}

function inspectExit(node, point) {
  if (selectedRail?.node !== node || pickingSite) return;
  const origin = { node, route: selectedRail.entry.route, scale: state.scale, key: livingSiteKey(point) };
  navigationRequest++;
  cancelMoveAnimation();
  focusLonLat(point.lon, point.lat, Math.max(state.scale, window.innerWidth > 700 ? 4400 : 6200), false);
  inspectMapFeature(point, true);
  exitOrigin = origin;
  stationReturn.textContent = "‹ 返回车站";
  stationReturn.title = "返回" + node.name + (node.name.endsWith("站") ? "" : "站");
  stationReturn.hidden = false;
}

stationReturn.onclick = () => {
  if (!exitOrigin || pickingSite) return;
  const { node, route, scale, key } = exitOrigin;
  navigationRequest++;
  cancelMoveAnimation();
  focusStationView(node, scale);
  inspectMapFeature(node.place, true, route);
  expandStationExits(true);
  const button = [...exitList.children].find(b => b.dataset.stationExit === key);
  (button || scoutNode("exitToggle")).focus({ preventScroll: true });
  if (button) button.scrollIntoView({ block: "nearest" });
};

function refreshFeatureHomes() {
  if (!inspectedFeature || featureInfo.hidden) return;
  refreshStationExits();
  const { lon, lat } = inspectedFeature;
  const host = scoutNode("featureNearby");
  const content = nearbyHomesHtml(lon, lat, visibleParcels(), true) || (osmLoading || microCellLoading.size ?
    '<p>正在读取周边小区…</p>' : '<p>视野内 1.2 公里范围暂无可比小区。</p>');
  if (host._content !== content) host.innerHTML = host._content = content;
}

scoutNode("featureNearby").addEventListener("click", e => {
  const button = e.target.closest("[data-near-home]");
  if (!button) return;
  const key = button.dataset.nearHome;
  const pin = button.dataset.nearPin === "true";
  const home = pin ? visibleCommunityPins.get(key) : renderedCompoundsByKey.get(key);
  if (!home) return;
  closeFeature();
  if (pin) onTapCommunityPin(home.id, home.c);
  else onTapResidentialCompound(key);
});
