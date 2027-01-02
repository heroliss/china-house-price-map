// Local, screen-bounded amenities and a separate map of the evidence behind the fills.
const scoutNode = id => document.getElementById(id);
const scoutAnchor = scoutNode("scoutAnchor"), scoutPanel = scoutNode("scoutPanel");
const scoutToggle = scoutNode("scoutToggle"), scoutSelect = scoutNode("scoutKind");
const featureInfo = scoutNode("featureInfo"), poiFocusLayer = scoutNode("poiFocusLayer");
let scoutGroup = "all", scoutKind = "", scoutResults = [], inspectedFeature = null;
let scoutByType = true;
function scoutIncludes(kind) {
  const group = osmCatalog[kind]?.group;
  return group && (scoutGroup === "mix" ? mixedKinds.has(kind) : scoutGroup === "all" || group === scoutGroup) && (!scoutKind || kind === scoutKind);
}

function closeFeature() {
  inspectedFeature = null;
  featureInfo.hidden = true;
  clearStationTrip();
  poiFocusLayer.replaceChildren();
  contextLayer.querySelector(".inspected")?.classList.remove("inspected");
}
function setScoutOpen(open, { refreshLabels = true } = {}) {
  if (open) {
    closeFeature();
    closeAllPopovers();
  }
  scoutToggle.setAttribute("aria-expanded", String(open));
  scoutPanel.hidden = !open;
  if (open) {
    scoutPanel.scrollTop = 0;
    syncScoutVisibility();
    refreshScoutPanel();
  } else syncScoutQuick();
  if (refreshLabels) scheduleLabelRefreshOnly();
}
function handleScoutEscape() {
  if (pickingSite) { cancelSitePick(); return true; }
  if (scoutAnchor.hidden) return false;
  if (!scoutPanel.hidden) setScoutOpen(false);
  else if (!featureInfo.hidden) {
    closeFeature();
    scheduleLabelRefreshOnly();
  } else if (coverageOn()) {
    if (coverageFocus) {
      coverageFocus = "";
      updateCoverageStatus();
      return true;
    }
    setCoverage(false);
    scoutNode("coverageToggle").focus({ preventScroll: true });
    return true;
  } else return false;
  hideTip();
  scoutToggle.focus({ preventScroll: true });
  return true;
}

function syncNearbyRetry() {
  const retry = scoutNode("retryNearby");
  const offline = osmUnavailable || contextView.failed || lineView.failed ||
    (distanceRules.has("subway") && !metroNetworkCache && assetBackoff.has(metroUrl));
  const busy = !!(osmLoading || contextView.pending || lineView.pending);
  if (!offline && !busy && retry === document.activeElement) scoutToggle.focus({ preventScroll: true });
  retry.hidden = !offline && (!busy || retry.hidden);
  retry.disabled = busy;
}

function retryNearby() {
  // Only retry failed public map assets. Retain successful price and geometry
  // shards, the camera, any current selection and the active distance rules.
  for (const url of assetBackoff.keys()) {
    if (url.startsWith("data/osm/") || url === metroUrl) assetBackoff.set(url, 0);
  }
  scoutNode("retryNearby").disabled = true;
  ensureViewportMicroArea();
  if (!metroNetworkCache) ensureMetroLoaded().then(() => scheduleMicroLayerRefresh(30));
  showToast("正在重试未加载的周边数据");
}

function syncScoutVisibility() {
  syncNearbyRetry();
  const visible = fineModeEnabled && state.scale >= osmThreshold();
  scoutAnchor.hidden = !visible;
  if (pickingSite) {
    if (visible) alignPickTarget();
    else cancelSitePick(false);
  }
  if (!visible) {
    coverageMode = false;
    if (!scoutPanel.hidden) setScoutOpen(false);
    if (inspectedFeature) closeFeature();
    scoutFrame = null;
    scoutResults = [];
  }
  const on = coverageOn();
  if (!on && scoutNode("coverageBreakdown").hidden) setCoverageFolded(false);
  if (!on && coverageFocus) {
    coverageFocus = "";
    delete mapShell.dataset.coverageFocus;
  }
  if (!on && coveragePairs) changeCoverageView(false);
  const wasOn = mapShell.classList.contains("coverageActive");
  mapShell.classList.toggle("coverageActive", on);
  if (wasOn && !on) syncDirectorySwatches();
  scoutNode("coverageLegend").hidden = !on;
  scoutNode("coverageToggle").setAttribute("aria-pressed", String(on));
  const label = scoutKind ? ruleLabel(scoutKind) : scoutGroup === "all" ? "选房周边" :
    scoutGroup === "none" ? "周边已隐藏" : scoutCategoryTitle();
  scoutNode("scoutLabel").textContent = label;
  syncScoutQuick();
  scoutToggle.classList.toggle("filtered", !on && scoutGroup !== "all" && scoutGroup !== "none");
  if (!scoutPanel.hidden || !featureInfo.hidden) {
    const { height: mapHeight } = viewMetrics().rect;
    const phone = window.matchMedia("(max-width: 602px)").matches;
    // 手机为署名单独留一行。桌面底部的图例即使在窄地图中也会占高。
    const clearance = phone ? 83 : innerHeight > 540 ? 180 : 68;
    const height = Math.max(100, mapHeight - clearance);
    scoutAnchor.style.setProperty("--scout-height", height + "px");
    scoutAnchor.classList.toggle("compactScout", height < 378);
    scoutAnchor.classList.toggle("shortScout", height < 180);
  }
  if (inspectedFeature) {
    const { pt } = inspectedFeature;
    const vb = visibleContentBounds();
    if (pt.x < vb.minX || pt.x > vb.maxX || pt.y < vb.minY || pt.y > vb.maxY) closeFeature();
    else {
      poiFocusLayer.setAttribute("transform", `translate(${pt.x} ${pt.y}) scale(${getCssNormFactor() / state.scale})`);
      placeFeatureCard(pt, vb);
    }
  }
}

function placeFeatureCard(pt, vb) {
  const { width, height } = viewMetrics().rect;
  const x = width * (pt.x - vb.minX) / (vb.maxX - vb.minX);
  const y = height * (pt.y - vb.minY) / (vb.maxY - vb.minY);
  const side = width > 710 && x < 370;
  const compact = width <= 710 && x < 370;
  const below = compact && y < (height + 52) / 2;
  featureInfo.classList.toggle("onRight", side);
  featureInfo.classList.toggle("below", below);
  featureInfo.classList.toggle("above", compact && !below);
  featureInfo.style.setProperty("--feature-map-h", height + "px");
  const footer = window.matchMedia("(max-width: 602px)").matches ? 54 : 32;
  featureInfo.style.setProperty("--feature-max", Math.max(103, below ? height - y - footer : y - 82) + "px");
}

function setCoverage(visible) {
  coverageMode = visible;
  closeFeature();
  // The transform already redraws all labels. Start any additional coverage
  // tiles immediately instead of waiting for the pan debounce to finish.
  setScoutOpen(false, { refreshLabels: false });
  syncScoutVisibility();
  if (coverageOn()) {
    if (pendingHomeNavigation !== navigationRequest && (!contextView.key || contextView.partial || contextView.pending)) {
      ensureViewportMicroArea();
    }
    updateCoverageHint();
  }
  scheduleTransform({ forceLabels: true });
}

// These groups describe the number painted on each polygon. A development
// with both transactions and listings contributes to just one colour.
let coverageFocus = "", coverageMetric = "", coveragePairs = false, coveragePairNote = "";
function sampleOrigin(c) {
  if (rentMap()) {
    if (!HomeMarket.hasDates(rentalOffer(c.market))) return "reference";
    return monthlyQuote(c.market) ? "trade" : "offer";
  }
  return HomeMarket.isDeal(c.priceSource) ? "trade" : c.priceSource === "ask" ? "offer" : "reference";
}

function coverageOrigin(c) {
  if (homeIsSample(c)) return sampleOrigin(c);
  if (!homeHasPrice(c)) return c.publicRef ? "public" : "withheld";
  return homeIsRegional(c) ? "regional" : "estimate";
}

// Count actual records, including projects whose usage must be verified.
// These retain their prices but are counted separately for comparison.
function coveragePairKind(c) {
  if (!homeHasPrice(c) && c.publicRef) return "public";
  const h = c.market;
  const sale = HomeMarket.choose(h, null, "observed");
  const rent = HomeMarket.hasDates(h?.rent);
  return sale ? (rent ? "paired" : "saleOnly") : (rent ? "rentOnly" : "neither");
}

// A shared view can highlight only a category that belongs to this legend.
// Apply the selection after setting the metric, while the shards load.
function openSharedCoverage(view, highlight) {
  if (view !== "price" && view !== "pairs") return;
  setCoverage(true);
  if (!coverageOn()) return;
  changeCoverageView(view === "pairs");
  const kinds = coveragePairs ? ["paired", "saleOnly", "rentOnly", "neither"] :
    ["trade", "offer", "reference", "estimate", "regional", "withheld"];
  if (kinds.includes(highlight)) {
    coverageFocus = highlight;
    updateCoverageStatus();
  }
}

function changeCoverageView(pairs) {
  if (coveragePairs === pairs) return;
  coveragePairs = pairs;
  coverageFocus = "";
  for (const b of scoutNode("coverageViews").children) {
    b.setAttribute("aria-pressed", String((b.dataset.coverageView === "pairs") === pairs));
  }
  const type = pairs ? "买卖和整租明细" : "地图当前取值";
  scoutNode("coverageOrigins").setAttribute("aria-label", "按" + type + "分色，选择一项突出显示，再选取消");
  updateCoverageStatus();
}

function setCoverageFolded(folded) {
  const control = scoutNode("coverageFold");
  control.setAttribute("aria-expanded", String(!folded));
  control.title = folded ? "展开图例" : "收起图例";
  scoutNode("coverageBreakdown").hidden = folded;
  updateCoverageHint();
}

function updateCoverageStatus() {
  if (!coverageOn()) return;
  const vb = visibleContentBounds();
  const inside = p => p.x >= vb.minX && p.x <= vb.maxX && p.y >= vb.minY && p.y <= vb.maxY;
  let land = 0, buildings = 0, published = 0, total = 0, reviewed = 0, alsoObserved = 0;
  const counts = { trade: 0, offer: 0, reference: 0, estimate: 0, regional: 0, withheld: 0,
    paired: 0, saleOnly: 0, rentOnly: 0, neither: 0 };
  const mode = rentMap() ? "rent-" + rentLayout : "sale";
  if (mode !== coverageMetric) {
    if (coverageMetric) coverageFocus = "";
    coverageMetric = mode;
  }
  for (const c of visibleContext.values()) {
    if (!inside(c.cPt)) continue;
    if (estateByOsm.has(c.osmId)) published++;
    else if (c.layer === "land") land++;
    else buildings++;
  }
  // Context-only land, buildings and published records are counted below
  // the main grid. Only named residential polygons go into its denominator.
  for (const c of renderedCompoundsByKey.values()) {
    const kind = coveragePairs ? coveragePairKind(c) : coverageOrigin(c);
    if (c._node && c._node.dataset.coverKind !== kind) c._node.dataset.coverKind = kind;
    const review = kind === "paired" && !!c.market.usage;
    if (c._node && c._node.hasAttribute("data-cover-review") !== review) c._node.toggleAttribute("data-cover-review", review);
    if (!inside(c.cPt) || !parcelShown(c)) continue;
    if (review) reviewed++;
    if (kind === "reference" && !rentMap() && HomeMarket.choose(c.market, null, "observed")) alsoObserved++;
    if (kind === "public") published++;
    else { counts[kind]++; total++; }
  }
  const samples = coveragePairs ? counts.paired : counts.trade + counts.offer + counts.reference;
  const number = n => n.toLocaleString("zh-CN");
  const labels = rentMap() ? { trade: roomMap() ? "单间挂牌" : "同室月租", offer: "单价折算", reference: "未标日期" } :
    { trade: "成交", offer: "逐套挂牌", reference: "平台参考" };
  const busy = marketBusy() || osmLoading;
  const write = (node, text) => { if (node.textContent !== text) node.textContent = text; };
  const criteria = scoutNode("coverageCriteria");
  const observedSales = counts.trade + counts.offer + alsoObserved;
  const context = coveragePairs ?
    `成交或挂牌 ${number(counts.paired + counts.saleOnly)} · 带日期和面积的整租 ${number(counts.paired + counts.rentOnly)}` :
    alsoObserved ? `共 ${number(observedSales)} 处有成交或挂牌，其中 ${number(alsoObserved)} 处主价用平台参考` : "";
  write(criteria, busy ? "" : context);
  criteria.hidden = !context || busy || !total;
  const grid = scoutNode("coverageOrigins");
  if (!busy && !counts[coverageFocus]) coverageFocus = "";
  let selected = "";
  for (const button of grid.children) {
    const kind = button.dataset.coverKind;
    const name = labels[kind] || button.firstElementChild.textContent;
    const count = counts[kind], active = kind === coverageFocus;
    const label = button.firstElementChild;
    if (label.textContent !== name) label.textContent = name;
    if (!count && !busy && button === document.activeElement) scoutNode("coverageClose").focus({ preventScroll: true });
    const hidden = !count && !(busy && active);
    if (button.hidden !== hidden) button.hidden = hidden;
    write(button.lastElementChild, busy ? "…" : number(count));
    if (button.getAttribute("aria-pressed") !== String(active)) button.setAttribute("aria-pressed", String(active));
    const title = active ? "再次选择恢复全部" : "突出显示" + name + "，保留其他地块和列表";
    if (button.title !== title) button.title = title;
    if (active) selected = name;
  }
  const hidden = !total && !selected;
  if (grid.hidden !== hidden) grid.hidden = hidden;
  if ((mapShell.dataset.coverageFocus || "") !== coverageFocus) {
    if (coverageFocus) mapShell.dataset.coverageFocus = coverageFocus;
    else delete mapShell.dataset.coverageFocus;
  }
  const numerator = selected ? counts[coverageFocus] : samples;
  write(scoutNode("coverageTitle"), selected ? "已突出" : coveragePairs ? "买租都有" : "样本地块");
  write(scoutNode("coverageSample"), busy ? "核对中" : total ? number(numerator) + "/" + number(total) : "暂无");
  coveragePairNote = reviewed ? number(counts.paired - reviewed) + " 处可买租同看，另 " + number(reviewed) + " 处用途待核（虚线）" : "";
  const fraction = total ? samples / total * 100 : 0;
  const percent = !samples ? "0%" : samples === total ? "100%" :
    fraction < 1 ? "<1%" : fraction > 99 ? ">99%" : Math.round(fraction) + "%";
  const ratio = scoutNode("coverageRatio");
  write(ratio, selected || (busy || !total ? "" : percent));
  ratio.classList.toggle("focused", !!selected);
  syncDirectorySwatches();
  write(scoutNode("coverageLand"), number(land));
  write(scoutNode("coverageBuilding"), number(buildings));
  const extra = scoutNode("coveragePublic");
  write(extra, number(published));
  if (extra.parentElement.hidden !== !published) extra.parentElement.hidden = !published;
  updateCoverageHint();
}

// A price request can complete after the context tiles, even when the
// visible tile IDs did not change. Refresh the hint without recounting paths.
function coverageProblem(print = false) {
  if (contextView.pending || osmLoading || (estateMapKey && estateLoading) || marketBusy()) {
    return print ? "导出时尚未加载完，计数可能偏少" : "正在更新…";
  }
  if (marketOffline()) return print ? "部分小区样本未加载" : "部分小区样本未加载，可在小区列表中重试";
  if (contextView.failed || osmUnavailable) return print ? "部分数据加载失败" : "部分数据加载失败，可点上方重试";
  if (contextView.incomplete || (estateMapKey && (!estateStats || estatePartial))) return "部分记录暂缺，计数可能偏少";
  if (osmPartial || contextView.partial) return print ? "当前范围仅显示部分数据" : "当前范围仅显示部分数据，请放大查看";
  return "";
}

function updateCoverageHint() {
  if (!coverageOn()) return;
  let hint = scoutNode("coverageBreakdown").hidden ? "" :
    coveragePairNote && (!coverageFocus || coverageFocus === "paired") ? coveragePairNote :
    coverageFocus ? "再次点选或按 Esc 恢复全部，列表不变" :
    scoutNode("coverageOrigins").hidden ? "按视野内代表点计数，空白处可能漏标" : "按视野内代表点计数，点上方类别突出显示";
  hint = coverageProblem() || hint;
  const status = scoutNode("coverageStatus");
  if (status.textContent !== hint) status.textContent = hint;
}

// 只分享视野里选中的公开设施类型。距离条件走独立的 near 参数。
function sharedScout() {
  if (coverageOn() || !fineModeEnabled || state.scale < osmThreshold() || scoutGroup === "all") return null;
  if (scoutGroup === "none") return { key: "none", label: "隐藏周边" };
  if (lineKind(scoutKind) ? !layerPrefs.lines : !isLabelCatVisible("poi")) return null;
  return { key: scoutGroup === "mix" ? scoutCategoryKey() + (scoutKind ? "~" + scoutKind : "") :
    [scoutGroup, scoutKind].filter(Boolean).join("."),
    label: "周边 · " + (scoutKind ? ruleLabel(scoutKind) : scoutCategoryTitle()) };
}

function openSharedScout(value) {
  if (typeof value === "string" && value.startsWith("mix.")) {
    if (value.length > 384 || !/^mix(?:\.[a-zA-Z]+)+(?:~[a-zA-Z]+)?$/.test(value)) return;
    const [group, focus] = value.split("~");
    applyScoutMix(group.split(".").slice(1), focus, true);
    return;
  }
  if (!value || value.length > 48 || !/^[a-zA-Z]+(?:\.[a-zA-Z]+)?$/.test(value)) return;
  const [group, kind = ""] = value.split(".");
  if (!Object.hasOwn(scoutGroups, group) || group === "all") return;
  if (kind) {
    const line = lineKind(kind);
    const expected = line ? lineGroup(line.family) : Object.hasOwn(osmCatalog, kind) && osmCatalog[kind]?.group;
    if (!expected || expected !== group) return;
  }
  setScoutFilter(group, kind, true);
}

function setScoutFilter(group, kind = "", fromLink = false) {
  scoutGroup = group;
  scoutKind = kind;
  if (lineKind(kind) && !layerPrefs.lines) {
    layerPrefs.lines = true;
    syncLayerControls();
  }
  if (!lineKind(kind) && group !== "none" && !isLabelCatVisible("poi")) {
    if (!labelsVisible) for (const key of Object.values(labelVisibility)) labelCfg[key] = false;
    labelsVisible = true;
    labelCfg.visPoi = true;
    // 分享链接只调整当前页面，保留下一次启动时的本机标注偏好。
    if (fromLink) syncLabelPanelDOM();
    else changeLabels();
  }
  closeFeature();
  refreshScoutPanel();
  if (kind && !scoutPanel.hidden) {
    // Native selects may keep focus while the controls below are outside a short map.
    const end = scoutNode("distanceNote").getBoundingClientRect().bottom;
    const extra = end + 6 - scoutPanel.getBoundingClientRect().bottom;
    if (extra > 0) scoutPanel.scrollTop += extra;
  }
  scheduleTransform({ forceLabels: true });
}

function formatScoutDistance(m) {
  return m < 1000 ? Math.round(m) + " m" : (m / 1000).toFixed(m < 10000 ? 2 : 1) + " km";
}
function updateScoutKey(options, counts) {
  const key = scoutNode("scoutKey");
  key.hidden = !options.length || scoutGroup === "all";
  if (key.hidden) return;
  // Stable order and focus when panning. Keep the complete list in the select.
  const signature = scoutCategoryKey();
  if (key.dataset.symbolGroup !== signature) {
    key.dataset.symbolGroup = signature;
    key.innerHTML = options.map(([kind, st]) =>
      `<button type="button" data-symbol="${kind}">${scoutBadge(kind)}<span>${st.short}</span></button>`).join("");
  }
  for (const b of key.children) {
    const kind = b.dataset.symbol, n = counts.get(kind) || 0;
    const active = kind === scoutKind;
    b.hidden = !n && !active && scoutGroup !== "mix";
    const text = `${osmCatalog[kind].label} · ${n} 处，${active ? "再次点击显示整组" : "点击只看这类"}`;
    b.title = text;
    b.setAttribute("aria-label", text);
    b.setAttribute("aria-pressed", String(active));
  }
  key.hidden = !key.querySelector("button:not([hidden])");
}

// Keep one set of keys, in the panel or on the map. Move them before
// reserving label space so the first closed frame is already readable.
function syncScoutQuick() {
  const strip = scoutNode("scoutQuick"), key = scoutNode("scoutKey");
  const enabled = !scoutAnchor.hidden && scoutPanel.hidden && featureInfo.hidden &&
    !coverageOn() && !pickingSite && scoutGroup !== "all" && scoutGroup !== "none" &&
    !lineKind(scoutKind) && isLabelCatVisible("poi") && viewMetrics().rect.height >= 320;
  if (!enabled) {
    strip.hidden = true;
    if (key.parentNode === strip) scoutNode("distanceChips").before(key);
    return;
  }
  const { counts } = scoutInView(visibleContentBounds());
  updateScoutKey(scoutOptions(), counts);
  if (key.parentNode !== strip) strip.prepend(key);
  strip.hidden = key.hidden;
  strip.classList.toggle("manySymbols", key.querySelectorAll("button:not([hidden])").length > 5);
}

// On a phone the first few rows may sit below the fold. Scroll the sheet
// only, leaving the map centre and the surrounding page in place.
function syncScoutJump() {
  if (scoutPanel.hidden) return;
  const jump = scoutNode("scoutJump");
  const overflow = scoutPanel.scrollHeight - scoutPanel.clientHeight;
  jump.hidden = overflow < 48 || (!scoutResults.length && scoutNode("scoutLines").hidden);
  const up = scoutPanel.scrollTop >= Math.min(80, overflow * .6);
  if (jump.dataset.up !== String(up)) {
    jump.dataset.up = String(up);
    jump.textContent = up ? "回分类 ↑" : "看最近 ↓";
    jump.setAttribute("aria-controls", up ? "scoutGroups" : "scoutList scoutLines");
  }
}

function refreshScoutPanel() {
  if (scoutAnchor.hidden || scoutPanel.hidden) return;
  const { counts, points } = scoutInView(visibleContentBounds());
  for (const b of scoutNode("scoutGroups").children) {
    const k = b.dataset.group;
    b.setAttribute("aria-pressed", String(k === scoutGroup));
    const count = k === "all" ? points.length : counts.get(k) || 0;
    b.querySelector("small").textContent = k === "none" ? "" : count.toLocaleString("zh-CN");
  }
  const mix = scoutGroup === "mix";
  scoutNode("scoutTools").hidden = scoutSelect.hidden = scoutGroup === "none";
  scoutNode("scoutMixOpen").setAttribute("aria-pressed", String(mix));
  const options = scoutOptions();
  updateScoutKey(options, counts);
  const targets = Object.entries(lineTargets).filter(([, t]) => scoutGroup === "all" ||
    scoutGroup === lineGroup(t.family) || (scoutGroup === "transit" && !waterLine(t.family)));
  const lineOptions = targets.map(([k, t]) => `<option value="${k}">${t.label}</option>`).join("");
  const allLabel = mix ? scoutCategoryTitle() + " · 选择单类筛小区" : "全部类别 · 选具体设施可筛小区";
  const html = '<option value="">' + allLabel + '</option>' +
    (lineOptions ? `<optgroup label="道路、水系与岸线">${lineOptions}</optgroup>` : "") + options.map(([k, st]) =>
    `<option value="${k}">${st.label}（${counts.get(k) || 0}）</option>`).join("");
  if (scoutSelect._last !== html) {
    scoutSelect.innerHTML = html;
    scoutSelect._last = html;
  }
  scoutSelect.value = scoutKind;
  syncDistanceControls();
  const center = svgToContent(svgCenterPoint());
  const [lon, lat] = svgToLonLat(center.x, center.y);
  let candidates = points;
  const bySite = areaKind(scoutKind);
  if (bySite) {
    const sites = nearbySites(lon, lat, 2000, scoutKind);
    const shapes = new Set(sites.map(p => p.ref));
    candidates = sites.concat(points.filter(p => p.kind === scoutKind && !shapes.has(p.ref)));
  }
  // 综合按大类各取一处。展开单个大类后按设施细分，避免近处的公交站挤掉地铁和出入口。
  const order = scoutNode("scoutOrder"), overview = scoutGroup === "all";
  const groups = overview ? Object.keys(scoutGroups) : options.map(([kind]) => kind);
  const categories = scoutKind ? 0 : groups.filter(k => counts.get(k)).length;
  order.hidden = categories < 2;
  const grouped = !order.hidden && scoutByType;
  order.firstElementChild.title = overview ? "交通、购物、教育等各取最近一处" : "每种设施各取最近一处";
  for (const b of order.children) b.setAttribute("aria-pressed", String((b.dataset.order === "types") === scoutByType));
  const { count, nearest } = AtlasGeo.closestFacilities(candidates, scoutIncludes,
    p => p.distM ?? 1000 * haversineKm(lon, lat, p.lon, p.lat), scoutKind ? null : facilityName,
    grouped ? categories : 5, grouped ? p => overview ? osmCatalog[p.kind].group : p.kind : null);
  scoutResults = nearest.map(item => item.p);
  const list = scoutNode("scoutList");
  const contents = nearest.map(({ p, distance }, i) => {
    const st = osmCatalog[p.kind], name = escapeHtml(facilityName(p)) + (p.boundary ? " · 范围" : "");
    const label = scoutKind || name === st.short || name === st.label ? "" : `<small>${st.short}</small>`;
    const title = `${st.label} · ${name} · 距地图中心直线 ${formatScoutDistance(distance)}`;
    return `<button type="button" data-idx="${i}" title="${title}" aria-label="${title}">${scoutBadge(p.kind)}${label}<span>${name}</span><b>${formatScoutDistance(distance)}</b></button>`;
  }).join("");
  if (list._last !== contents) {
    const focus = list.contains(document.activeElement) && document.activeElement.dataset.idx;
    list.innerHTML = contents;
    list._last = contents;
    if (focus) (list.querySelector(`[data-idx="${focus}"]`) || scoutSelect).focus({ preventScroll: true });
  }
  const lines = scoutNode("scoutLines");
  const nearby = lineNearby(lon, lat).filter(p => lineIncluded(p.family));
  const lineHtml = lineButtons(nearby, true);
  if (lines._last !== lineHtml) {
    const focus = lines.contains(document.activeElement) && document.activeElement.dataset.localLine;
    lines.innerHTML = lineHtml;
    lines._last = lineHtml;
    if (focus) (lines.querySelector(`[data-local-line="${focus}"]`) || scoutSelect).focus({ preventScroll: true });
  }
  lines.hidden = !lineHtml;
  lines._results = nearby;
  const target = lineKind(scoutKind);
  scoutNode("scoutSummary").textContent = target ? (lineView.pending ? "正在加载线段…" :
    nearby.length ? "按最近线段量距" : !layerPrefs.lines ? "请在图层设置中开启道路与水系" :
      !lineView.key || lineView.failed || lineView.partial ? "数据不全，请放大或重试" : "地图中心 2 公里内暂未收录") :
    count && bySite ? "距地图中心最近 · 含 2 公里内用地" :
    count ? `距中心（直线）· ${count.toLocaleString("zh-CN")} 处` :
    scoutGroup === "none" ? "已隐藏配套标记及用地底纹" : osmLoading ? "正在加载…" : "视野内暂未收录";
  scoutNode("scoutEnable").hidden = !!target || isLabelCatVisible("poi") || scoutGroup === "none";
  scoutNode("scoutNote").textContent = (osmPartial || osmUnavailable || lineView.failed || (bySite && (contextView.partial || contextView.failed)) ? "仅部分数据。 " : "") +
    (target ? lineAdvice(target.family) : scoutGroup === "all" ? "统计视野内的 OSM 设施与轨道站点。地图会避让重叠标注，放大可看更多。" :
      scoutGroup === "none" ? "选择任一类别可重新显示。" : mix && !scoutKind ? mixDescription() : scoutAdvice(scoutKind || scoutGroup));
  requestAnimationFrame(syncScoutJump);
}

function inspectMapFeature(item, fromList = false, via = null) {
  if (!item) return;
  hideTip();
  closeFeature();
  setScoutOpen(false);
  const shape = Boolean(item.layer);
  const reference = shape && estateByOsm.get(item.osmId);
  if (reference) return openEstates(reference.key, reference);
  const [lon, lat] = shape ? item.center : [item.lon, item.lat];
  const pt = shape ? item.cPt : item.pt || projectLonLat(lon, lat);
  const type = item.noEstimate || (item.line ? item.type : shape ? (item.layer === "land" ? "无价住宅用地" : "独立住宅楼栋") : osmCatalog[item.kind].label);
  inspectedFeature = { pt, lon, lat, id: item.osmId, key: item.key, type: item.layer };
  const date = (item.network ? metroNetworkCache?.updatedAt : osmIndex?.timestamp)?.slice(0, 10);
  scoutNode("featureType").innerHTML = (shape ? "" : item.line ? lineBadge(item.family) : scoutBadge(item.kind)) + type +
    (item.network ? " · 轨道站点" : "") + (date && (shape || item.ref || item.network) ? " · " + escapeHtml(date) : "");
  const title = facilityName(item);
  scoutNode("featureTitle").textContent = title && title !== type ? title : shape ? "未收录独立价格" : item.anonymous ? "名称待补充" : title;
  scoutNode("featureSummary").textContent = item.noEstimate ?
    "名称疑似" + item.noEstimate + "，缺少独立报价。为避免误导，不用周边商品房价格估算。请核对实际用途与楼栋归属。" : shape ?
    (item.layer === "land" ? "此处有住宅用地记录，缺少可匹配的名称或适用边界。仅显示轮廓，不计入房价。" :
      "此楼栋的代表点在已收录的住宅用地之外。尚不能确定小区归属，不计入房价。") :
    item.line ? lineAdvice(item.family) :
    (item.boundary ? "定位到已标范围内的最近点，实际入口请另查。" : entranceHint(item) ? "附近站名按位置推测。" : "") + scoutAdvice(item.kind);
  scoutNode("featureNearby")._content = "";
  const link = scoutNode("featureSource");
  const href = AtlasOsm.sourceUrl(shape ? item.osmId : item.ref);
  link.hidden = !href;
  link.textContent = "OSM 原记录 ↗";
  if (href) link.href = href;
  else link.removeAttribute("href");
  poiFocusLayer.innerHTML = '<circle r="15" fill="none" stroke="var(--bg-panel)" stroke-width="5"/><circle r="15" fill="none" stroke="var(--brand)" stroke-width="2.8"/><circle r="2.8" stroke="var(--bg-panel)" fill="var(--brand)"/>';
  if (item.kind === "exit") poiFocusLayer.insertAdjacentHTML("beforeend", scoutSymbol(osmCatalog.exit, 10, true));
  if (shape) contextLayer.querySelector(`[data-shape="${item.osmId}"]`)?.classList.add("inspected");
  if (item.network && item.mKey) showStationTrip(item.mKey, via);
  featureInfo.hidden = false;
  refreshFeatureHomes();
  featureInfo.scrollTop = 0;
  syncScoutVisibility();
  if (fromList) featureInfo.focus({ preventScroll: true });
  scheduleLabelRefreshOnly();
}

function initScoutControls() {
  initScoutMix();
  initDistanceControls();
  scoutNode("retryNearby").onclick = retryNearby;
  const groups = scoutNode("scoutGroups");
  groups.innerHTML = Object.entries(scoutGroups).map(([k, [label, icon, color]]) =>
    `<button type="button" data-group="${k}" style="--glyph:${color}"><span class="scoutGroupLabel"><i class="scoutGlyph ${k}">${scoutIcon(icon, 14)}</i>${label}</span><small></small></button>`).join("");
  groups.onclick = event => {
    const group = event.target.closest("[data-group]")?.dataset.group;
    if (group) setScoutFilter(group);
  };
  scoutNode("scoutAll").onclick = () => {
    setScoutFilter("all");
    scoutToggle.focus({ preventScroll: true });
  };
  scoutNode("scoutKey").onclick = event => {
    const kind = event.target.closest("[data-symbol]")?.dataset.symbol;
    if (kind) setScoutFilter(scoutGroup, kind === scoutKind ? "" : kind);
  };
  scoutSelect.onchange = () => {
    const kind = scoutSelect.value;
    const target = lineKind(kind);
    setScoutFilter(target ? lineGroup(target.family) : kind && scoutGroup !== "mix" ? osmCatalog[kind].group : scoutGroup, kind);
  };
  scoutToggle.onclick = () => {
    if (coverageOn()) setCoverage(false);
    setScoutOpen(scoutPanel.hidden);
  };
  scoutNode("scoutClose").onclick = handleScoutEscape;
  scoutNode("shareViewport").onclick = scoutNode("shareCoverage").onclick = previewViewportLink;
  scoutNode("scoutEnable").onclick = () => setScoutFilter(scoutGroup, scoutKind);
  scoutPanel.addEventListener("scroll", syncScoutJump, { passive: true });
  scoutNode("scoutJump").onclick = event => {
    const section = scoutNode("scoutSummary").parentNode;
    const header = scoutPanel.firstElementChild;
    const inset = getComputedStyle(header).position === "sticky" ? header.offsetHeight + 4 : 0;
    scoutPanel.scrollTop = event.currentTarget.dataset.up === "true" ? 0 : section.offsetTop - inset;
    syncScoutJump();
  };
  scoutNode("scoutOrder").onclick = event => {
    const order = event.target.closest("button")?.dataset.order;
    if (!order) return;
    scoutByType = order === "types";
    refreshScoutPanel();
  };
  scoutNode("scoutList").onclick = event => {
    const target = event.target.closest("[data-idx]");
    if (target) inspectMapFeature(scoutResults[Number(target.dataset.idx)], true);
  };
  scoutNode("scoutLines").onclick = event => {
    const target = event.target.closest("[data-local-line]");
    if (!target) return;
    const item = scoutNode("scoutLines")._results[Number(target.dataset.localLine)];
    if (item && item.ref === target.dataset.ref) focusLine(item);
  };
  scoutNode("coverageToggle").onclick = () => setCoverage(!coverageMode);
  scoutNode("coverageFold").onclick = () => setCoverageFolded(!scoutNode("coverageBreakdown").hidden);
  scoutNode("coverageClose").onclick = () => {
    setCoverage(false);
    scoutNode("coverageToggle").focus({ preventScroll: true });
  };
  scoutNode("coverageViews").onclick = event => {
    const view = event.target.closest("button")?.dataset.coverageView;
    if (view && coverageOn()) changeCoverageView(view === "pairs");
  };
  scoutNode("coverageOrigins").onclick = event => {
    const kind = event.target.closest("button")?.dataset.coverKind;
    if (!kind || !coverageOn()) return;
    coverageFocus = coverageFocus === kind ? "" : kind;
    updateCoverageStatus();
  };
  scoutNode("featureClose").onclick = handleScoutEscape;
  scoutNode("featureCommute").onclick = () => startFeatureCommute(inspectedFeature, scoutNode("featureTitle").textContent);
  scoutNode("featureCenter").onclick = () => {
    const record = inspectedFeature;
    if (!record) return;
    navigationRequest++;
    focusLonLat(record.lon, record.lat, Math.max(state.scale, 860), true);
  };
  document.addEventListener("pointerdown", event => {
    // Dialogs opened by this panel restore focus into it.
    if (event.target.closest("#scoutAnchor, #viewShareDialog, #scoutMix")) return;
    if (!scoutPanel.hidden) setScoutOpen(false);
    if (!featureInfo.hidden && !event.target.closest("#map, #featureInfo")) {
      closeFeature();
      scheduleLabelRefreshOnly();
    }
  });
}
