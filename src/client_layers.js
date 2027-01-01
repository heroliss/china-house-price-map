// Layer controls and the values shared by parcel fills, labels, filters and the legend.
const LAYER_STORAGE_KEY = "atlas-layers-v1";
const LAYER_DEFAULTS = { plain: 88, tiles: 30, compound: 82, stepped: true, palette: "classic", estimates: true, regional: true, outlines: true, backdrop: true, lines: true, stability: 60, background: "auto" };
const layerPrefs = { ...LAYER_DEFAULTS };
const compoundOpacityInput = document.getElementById("compoundOpacity");
const compoundOpacityValue = document.getElementById("compoundOpacityValue");

// The second scale uses monotonic lightness, with a neutral centre for signed metrics.
const blueGold = ["#132558", "#214781", "#416993", "#647f9b", "#889497", "#b6ae81", "#e8ca58", "#fff397"];
const blueOrange = ["#143d72", "#2476ae", "#70b1d0", "#c2dfec", "#efece0", "#f8ce90", "#e58134", "#a8430f"];
let originalPalettes;

function applyPalette() {
  originalPalettes ??= new Map([...Object.values(METRIC_CONFIGS), TIMELINE_CUM_CFG].map(cfg => [cfg, cfg.colors]));
  const alternative = layerPrefs.palette === "blueGold";
  for (const [cfg, original] of originalPalettes) {
    const divergent = cfg === TIMELINE_CUM_CFG || cfg === METRIC_CONFIGS.yoy || cfg === METRIC_CONFIGS.spread;
    cfg.colors = alternative ? (divergent ? blueOrange : blueGold) : original;
  }
  if (dynamicColorCfg?._baseRef) dynamicColorCfg.colors = dynamicColorCfg._baseRef.colors;
  for (const btn of document.querySelectorAll("[data-map-palette]")) {
    const on = btn.dataset.mapPalette === layerPrefs.palette;
    btn.style.setProperty("--sample", `linear-gradient(90deg,${(btn.dataset.mapPalette === "blueGold" ?
      blueGold : AtlasMath.priceColors).join(",")})`);
    btn.classList.toggle("active", on);
    btn.setAttribute("aria-pressed", String(on));
  }
}

function saveLayerPrefs() {
  layerPrefs.background = regionBgMode;
  try { localStorage.setItem(LAYER_STORAGE_KEY, JSON.stringify(layerPrefs)); } catch (_) {}
}

function updateSliderTrack(input) {
  const pct = (input.valueAsNumber - Number(input.min)) / (Number(input.max) - Number(input.min)) * 100;
  input.style.setProperty("--slider-fill", pct + "%");
}

function syncEstimateControls() {
  const estimates = layerPrefs.estimates && !sampleFilterOn();
  document.getElementById("showEstimates").checked = estimates;
  const regional = document.getElementById("showRegional");
  regional.disabled = !estimates;
  regional.checked = estimates && layerPrefs.regional;
}

function syncLayerControls() {
  const macro = layerPrefs[tilesVisible ? "tiles" : "plain"];
  overlayOpacity = macro / 100;
  overlayOpacityInput.value = String(macro);
  overlayOpacityValue.textContent = macro + "%";
  overlayOpacityInput.setAttribute("aria-valuetext", macro + "%");
  compoundOpacityInput.value = String(layerPrefs.compound);
  compoundOpacityValue.textContent = layerPrefs.compound + "%";
  compoundOpacityInput.setAttribute("aria-valuetext", layerPrefs.compound + "%");
  document.getElementById("layerMacroHint").textContent = tilesVisible ? "叠加底图" : "无底图";
  syncEstimateControls();
  mapShell.classList.toggle("hideRegional", !layerPrefs.regional);
  document.getElementById("showOutlines").checked = layerPrefs.outlines;
  document.getElementById("showBackdrop").checked = layerPrefs.backdrop;
  document.getElementById("showLines").checked = layerPrefs.lines;
  for (const button of document.querySelectorAll("[data-fill-mode]")) {
    const on = button.dataset.fillMode === (layerPrefs.stepped ? "steps" : "smooth");
    button.classList.toggle("active", on);
    button.setAttribute("aria-pressed", String(on));
  }
  mapShell.classList.toggle("samplesOnly", !layerPrefs.estimates);
  mapShell.classList.toggle("hideOutlines", !layerPrefs.outlines);
  for (const slider of [overlayOpacityInput, compoundOpacityInput]) {
    updateSliderTrack(slider);
  }
  updateEffectiveLayerOpacities();
}

function initLayerControls() {
  try {
    const stored = JSON.parse(localStorage.getItem(LAYER_STORAGE_KEY));
    if (stored && typeof stored === "object") {
      for (const k of ["tiles", "plain", "compound", "stability"]) layerPrefs[k] = AtlasMath.percent(stored[k], LAYER_DEFAULTS[k]);
      for (const k of ["stepped", "estimates", "regional", "outlines", "backdrop", "lines"]) if (typeof stored[k] === "boolean") layerPrefs[k] = stored[k];
      if (stored.palette === "blueGold") layerPrefs.palette = stored.palette;
      if (["auto", "micro", "macro"].includes(stored.background)) regionBgMode = stored.background;
    }
  } catch (_) {}
  applyPalette();
  syncLayerControls();
  if (layerPrefs.palette !== "classic") recolorMapOnly();
  function commitStyle() {
    activeBin = -1;
    lastAutoScaleRange = null;
    lastViewportRangeKey = "";
    syncLayerControls();
    saveLayerPrefs();
    refreshLegendUI();
    recolorAndFilterAll();
    scheduleTransform({ forceLabels: true });
  }
  for (const input of [overlayOpacityInput, compoundOpacityInput]) {
    input.addEventListener("input", () => {
      const key = input === compoundOpacityInput ? "compound" : (tilesVisible ? "tiles" : "plain");
      layerPrefs[key] = Number(input.value);
      syncLayerControls();
      saveLayerPrefs();
    });
  }
  document.getElementById("resetLayers").onclick = () => {
    Object.assign(layerPrefs, LAYER_DEFAULTS);
    sampleScopes.resale = sampleScopes.estRent = sampleScopes.room = "auto";
    datedLeasesOnly = false;
    saleDays = leaseDays = roomDays = 0;
    quarterOnly = false;
    rentalSize = dealSize = -1;
    if (sampleMetric()) setSampleScope("auto");
    else syncMarketScope();
    scaleAnchor = null;
    regionBgMode = LAYER_DEFAULTS.background;
    applyPalette();
    commitStyle();
    showToast("已恢复图层默认设置");
  };
  for (const [id, key] of [["showOutlines", "outlines"], ["showBackdrop", "backdrop"], ["showLines", "lines"]]) {
    document.getElementById(id).onchange = event => {
      layerPrefs[key] = event.target.checked;
      if (key === "outlines") syncLayerControls();
      saveLayerPrefs();
      scheduleTransform({ forceLabels: true });
    };
  }
  document.getElementById("showRegional").onchange = event => {
    layerPrefs.regional = event.target.checked;
    commitStyle();
  };
  document.getElementById("showEstimates").onchange = event => {
    layerPrefs.estimates = event.target.checked;
    if (layerPrefs.estimates && sampleFilterOn()) setSampleScope("auto");
    syncMarketScope();
    commitStyle();
  };
  for (const btn of document.querySelectorAll("[data-map-palette]")) {
    btn.onclick = () => {
      layerPrefs.palette = btn.dataset.mapPalette;
      applyPalette();
      saveLayerPrefs();
      refreshLegendUI();
      recolorMapOnly();
    };
  }
  for (const btn of document.querySelectorAll("[data-fill-mode]")) {
    btn.onclick = () => {
      layerPrefs.stepped = btn.dataset.fillMode === "steps";
      commitStyle();
    };
  }
}

function estimatedParcelNew(unitPrice, dist) {
  if (!dist?.newPrice || !dist.price || !(unitPrice > 0) || (dist.period && !dist.paired)) return null;
  const ratio = dist.paired ? dist.paired[2] / dist.paired[1] : dist.newPrice / dist.price;
  return Math.round(unitPrice * ratio);
}

function parcelMetric(unitPrice, dist, yieldHint = null, market = null) {
  if (rentMap()) return monthlyForHome(unitPrice, dist, yieldHint, market);
  if (!(unitPrice > 0 && Number.isFinite(unitPrice))) return null;
  if (timelineActive) {
    const value = effectiveMetricValue(dist);
    if (tlMode === "cumChg") return value;
    return value && dist?.price ? Math.round(unitPrice * value / dist.price) : null;
  }
  if (metricMode === "resale") return unitPrice;
  if (metricMode === "newPrice") return estimatedParcelNew(unitPrice, dist);
  return effectiveMetricValue(dist);
}

function parcelText(price, dist, estimate, yieldHint, market) {
  if (!timelineActive && !["resale", "estRent", "newPrice"].includes(metricMode)) return "";
  if (timelineActive && tlMode === "cumChg") return "";
  const val = parcelMetric(price, dist, yieldHint, market);
  if (!Number.isFinite(val)) return "";
  const formatted = !timelineActive && metricMode === "estRent" ? fmtRentShort(val) : fmtWan(val, 2);
  if (rentMap() && rentalOffer(market)) return (monthlyQuote(market) ? "" : "≈") + formatted;
  return (estimate || timelineActive || metricMode !== "resale" ? "≈" : "") + formatted;
}

// A paint, statistics, directory and legend refresh all read the same frame.
// Drop the cache whenever either underlying collection is rebuilt.
function parcelShown(c) {
  if (!scopePass(c)) return false;
  if (homeIsSample(c)) return true;
  if (!homeHasPrice(c)) return contextHomesEnabled();
  return layerPrefs.estimates && (layerPrefs.regional || !homeIsRegional(c));
}

let lastParcelView = null;
function visibleParcels(vb = visibleContentBounds()) {
  const enabled = fineModeEnabled && state.scale >= osmThreshold();
  const signature = [enabled, metricMode, rentLayout, timelineActive, sampleViewKey(), activeHomeBand(), datedFilter(), offerDays(), layerPrefs.estimates, layerPrefs.regional, vb.minX, vb.minY, vb.maxX, vb.maxY].join(":");
  if (lastParcelView?.signature === signature) return lastParcelView;
  const compounds = [], pins = [], seen = new Set(), repeatedSamples = [];
  const saleHistory = sampleMetric() === "resale";
  const unpricedList = [], estimatedList = [], restList = [];
  const guideList = [], signed = [], references = new Set();
  let outlines = 0, withheld = 0, sampledOutlines = 0, checkedOutlines = 0;
  const inside = p => p && p.x >= vb.minX && p.x <= vb.maxX && p.y >= vb.minY && p.y <= vb.maxY;
  if (enabled) {
    for (const c of renderedCompoundsByKey.values()) {
      if (!inside(c.cPt)) continue;
      outlines++;
      const guide = saleHistory ? c.market?.saleGuide : rentMap() && c.market?.guide;
      if ((guide || c.market?.ijRents) && !references.has(c.market.ids[0])) {
        references.add(c.market.ids[0]);
        if (guide) guideList.push(c);
        if (c.market.ijRents) signed.push(c);
      }
      // This denominator is every residential polygon, including several
      // parcels for one development. The directory deduplicates separately.
      if (!homeHasPrice(c)) {
        unpricedList.push(c);
        if (c.noEstimate) withheld++;
        continue;
      }
      if (homeIsSample(c)) {
        sampledOutlines++;
        // This is the presence of evidence, independent of which source
        // supplies the displayed price when both are available.
        if (saleHistory ? HomeMarket.choose(c.market, null, "observed") :
          rentMap() && HomeMarket.hasDates(rentalOffer(c.market))) checkedOutlines++;
        else restList.push(c);
      } else estimatedList.push(c);
      if (!c.dist || !parcelShown(c)) continue;
      // One listing may cover multiple separate OSM ways. Paint all, count once.
      const item = c.matchedItem || c.fangQuote;
      const ids = [];
      if (item) ids.push(communityKey(item));
      if (c.market?.ids && homeIsSample(c)) ids.push("home:" + c.market.ids[0]);
      const duplicate = ids.some(id => seen.has(id));
      for (const id of ids) seen.add(id);
      if (duplicate) {
        if (homeIsSample(c)) repeatedSamples.push(c.market?.name || item?.n || c.n);
        continue;
      }
      compounds.push(c);
    }
    for (const pin of visibleCommunityPins.values()) {
      if (scopeAllowsPins() && inside(pin.pt) && !seen.has(pin.key)) pins.push(pin);
    }
  }
  lastParcelView = { signature, compounds, pins, outlines, guideList, signed, unpricedList, estimatedList, restList,
    unpriced: unpricedList.length, withheld, sampledOutlines, checkedOutlines, repeatedSamples };
  return lastParcelView;
}

function parcelSamples(vb) {
  if (timelineActive ? tlMode === "cumChg" : !["resale", "newPrice", "estRent"].includes(metricMode)) return [];
  const view = visibleParcels(vb);
  const { compounds, pins } = view;
  return view.samples ??= [
    ...compounds.map(c => ({ key: c.key, price: c.unitPrice, dist: c.dist, estimated: !homeIsSample(c),
      market: c.market, hasFang: !!c.fangQuote?.p || c.priceSource === "matched", priceSource: c.priceSource, regional: homeIsRegional(c), yieldHint: c.yieldHint,
      name: c.name, plateName: c.plateName })),
    ...pins.map(p => ({ key: p.key, pin: true, price: p.price, dist: p.dist, name: p.name,
      estimated: rentMap(), priceSource: "matched", yieldHint: p.estRentYield })),
  ].filter(s => s.price > 0 || (rentMap() && rentalOffer(s.market)));
}

function visibleRegions(vb) {
  const detail = fineModeEnabled && state.scale >= MAP_ZOOM.districts;
  return places.filter(r => {
    const covered = detail && coveredProvinces.has(r.province);
    if (covered !== Boolean(r.isDetail)) return false;
    return r.cx >= vb.minX && r.cx <= vb.maxX && r.cy >= vb.minY && r.cy <= vb.maxY;
  });
}

function metricTick(value) {
  if (!Number.isFinite(value)) return "—";
  if (baseColorConfig().unit === "元/㎡") return String(Number((value / 1e4).toFixed(4)));
  if (baseColorConfig().unit === "元/月") return String(Math.round(value));
  return String(Number(value.toFixed(2)));
}

function rangeLabels(stops) {
  const labels = stops.map(metricTick);
  return ["<" + labels[0], ...labels.slice(1).map((v, i) => labels[i] + "–" + v), "≥" + labels.at(-1)];
}

function paintScaleTicks(cfg) {
  // Seven threshold marks sit exactly between the eight swatches.
  const markup = cfg.breaks.slice(1, 8).map(v => "<span>" + escapeHtml(metricTick(v)) + "</span>").join("");
  if (legendLabelsEl.innerHTML !== markup) legendLabelsEl.innerHTML = markup;
  const unit = cfg.unit === "元/㎡" ? "万元/㎡" : cfg.unit;
  legendTitleEl.textContent = cfg.short + " · " + unit + (timelineActive && tlMonths[tlIndex] ? " · " + tlMonths[tlIndex] : "");
  for (const [i, button] of swatchesEl.querySelectorAll(".swatchBtn").entries()) {
    const desc = "筛选 " + cfg.labels[i] + " " + unit;
    button.title = desc;
    button.setAttribute("aria-label", desc);
    button.setAttribute("aria-pressed", String(i === activeBin));
  }
}
