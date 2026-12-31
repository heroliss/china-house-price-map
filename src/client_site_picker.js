// Private map selections live in the current comparison only. Keep them
// out of the public index, URL, persistent storage and map download.
const siteEditor = scoutNode("siteEditor"), pickSite = scoutNode("pickSite");
const siteMarkers = scoutNode("siteMarkerLayer");
let pickingSite = false, siteDraft = null;

function alignPickTarget() {
  const box = viewMetrics().rect;
  const origin = scoutAnchor.getBoundingClientRect();
  const target = scoutNode("pickTarget");
  target.style.top = box.top + box.height / 2 - origin.top + "px";
  target.style.left = box.left + box.width / 2 - origin.left + "px";
}

function syncSiteMarkers(rebuild = false) {
  if (rebuild) {
    siteMarkers.replaceChildren();
    for (const home of homeComparisons.values()) {
      if (!home.manual) continue;
      const node = document.createElementNS("http://www.w3.org/2000/svg", "g");
      node._pt = projectLonLat(home.lon, home.lat);
      node.innerHTML = '<path d="M0 0C-3-6-12-12-12-20a12 12 0 1 1 24 0C12-12 3-6 0 0Z" fill="#4a328f" stroke="#fff" stroke-width="2"/>' +
        '<text y="-16" text-anchor="middle" fill="#fff" font-weight="800" font-size="12">' + home.manual + '</text>';
      siteMarkers.appendChild(node);
    }
  }
  if (!siteMarkers.childElementCount) return;
  const visible = fineModeEnabled && state.scale >= osmThreshold();
  siteMarkers.style.display = visible ? "" : "none";
  if (!visible) return;
  const factor = getCssNormFactor() / state.scale;
  for (const node of siteMarkers.children) {
    node.setAttribute("transform", `translate(${node._pt.x} ${node._pt.y}) scale(${factor})`);
  }
}

function focusSite(site) {
  fineModeEnabled = true;
  toggleFineModeButton?.classList.add("active");
  cancelMoveAnimation();
  focusLonLat(site.lon, site.lat, Math.max(920, state.scale), false);
  if (window.innerWidth <= 900) mapShell.scrollIntoView({ block: "start" });
}

function setPickingSite(pick) {
  pickingSite = pick;
  mapShell.classList.toggle("pickingSite", pick);
  pickSite.setAttribute("aria-pressed", String(pick));
  scoutNode("pickToolbar").hidden = scoutNode("pickTarget").hidden = !pick;
  scoutNode("scoutDock").hidden = pick;
  if (pick) {
    alignPickTarget();
    svg.focus({ preventScroll: true });
  }
  scheduleLabelRefreshOnly();
}

function cancelSitePick(focus = true) {
  const restore = siteDraft?.editing && homeComparisons.has(siteDraft.key);
  siteDraft = null;
  if (siteEditor.open) siteEditor.close();
  scoutNode("siteForm").reset();
  setPickingSite(false);
  if (restore) {
    compareHomes = compareOpen = true;
    updateCompareUI();
  }
  if (focus) (restore ? scoutNode("toggleCompareSheet") : pickSite).focus({ preventScroll: true });
}

function chooseSiteAt(pt) {
  if (!pickingSite || !siteDraft) return;
  const [lon, lat] = svgToLonLat(pt.x, pt.y);
  if (!AtlasGeo.validPoint(lon, lat) || lon < 72 || lon > 136 || lat < 3 || lat > 55) {
    showToast("请在地图覆盖范围内选点");
    return;
  }
  siteDraft.lon = lon;
  siteDraft.lat = lat;
  // No nearest-city fallback. Unmapped locations may still be useful.
  siteDraft.r = containingRegion(pt.x, pt.y);
  setPickingSite(false);
  showSiteEditor();
}

function showSiteEditor() {
  const { r, manual, editing } = siteDraft;
  scoutNode("siteTitle").textContent = "自选看房点 " + manual;
  scoutNode("siteRegion").textContent = r ? [r.city, r.city === r.name ? "" : r.name].filter(Boolean).join(" · ") : "暂无匹配区域";
  scoutNode("siteName").placeholder = "看房点 " + manual;
  scoutNode("siteSave").textContent = editing ? "保存修改" : "加入对比";
  siteEditor.showModal();
}

function startSitePick(home) {
  if (!home && homeComparisons.size >= 4) {
    compareHomes = compareOpen = true;
    updateCompareUI();
    showToast("最多同时对比 4 处，移除一处即可添加");
    return;
  }
  closeAllPopovers();
  closeFeature();
  setScoutOpen(false);
  hideTip();
  if (compareOpen) { compareOpen = false; updateCompareUI(); }
  const manual = home?.manual || [1, 2, 3, 4].find(i => !homeComparisons.has("manual:" + i));
  siteDraft = { key: "manual:" + manual, manual, editing: !!home, r: home?.r, lon: home?.lon, lat: home?.lat };
  scoutNode("siteName").value = home?.name || "";
  scoutNode("sitePrice").value = home?.price || "";
  scoutNode("siteRent").value = home?.askingRent || "";
  if (home) showSiteEditor();
  else setPickingSite(true);
}

function initSitePicker() {
  pickSite.onclick = () => startSitePick();
  scoutNode("pickCancel").onclick = () => cancelSitePick();
  scoutNode("pickCenter").onclick = () => chooseSiteAt(svgToContent(svgCenterPoint()));
  scoutNode("siteCancel").onclick = () => cancelSitePick();
  siteEditor.addEventListener("cancel", event => { event.preventDefault(); cancelSitePick(); });
  scoutNode("siteRepick").onclick = () => {
    siteEditor.close();
    // A fresh tap may be off centre. Let the user retry against the same
    // landmarks. An existing comparison may be in another city.
    if (siteDraft.editing) focusSite(siteDraft);
    setPickingSite(true);
  };
  scoutNode("siteForm").onsubmit = event => {
    event.preventDefault();
    const { key, manual, lon, lat, r } = siteDraft;
    if (!homeComparisons.has(key) && homeComparisons.size >= 4) {
      cancelSitePick();
      showToast("请先移除一个对比项");
      return;
    }
    const price = scoutNode("sitePrice").valueAsNumber || null;
    const askingRent = scoutNode("siteRent").valueAsNumber || null;
    const name = scoutNode("siteName").value.trim() || "看房点 " + manual;
    const home = { key, name, manual, lon, lat, r, price, askingRent, basis: price ? "自填单价" : "未填单价" };
    homeComparisons.set(key, home);
    siteDraft = null;
    siteEditor.close();
    scoutNode("siteForm").reset();
    compareHomes = compareOpen = true;
    loadHomeComparison(home);
    updateCompareUI();
    scoutNode("toggleCompareSheet").focus({ preventScroll: true });
  };
}
