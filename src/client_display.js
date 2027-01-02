// Zoom-dependent layer visibility and label preferences.
function computeMicroFocusMix() {
  if (!fineModeEnabled || state.scale < osmThreshold() || regionBgMode === "macro") return 0;
  if (regionBgMode === "micro") return 1;
  const vb = visibleContentBounds();
  const { compounds, pins, unpriced } = visibleParcels(vb);
  // Shapes without prices still need a neutral background. Keep these
  // counts separate from observations used for statistics and the legend.
  let count = compounds.length + pins.length;
  if (contextHomesEnabled()) {
    count += unpriced;
    if (count < 5) {
      for (const { cPt: p } of visibleContext.values()) {
        if (p.x < vb.minX || p.x > vb.maxX || p.y < vb.minY || p.y > vb.maxY) continue;
        if (++count >= 5) break;
      }
    }
  }
  if (!count && !estatesInView.length) return 0;
  const zoomT = smoothStep01(75, 210, state.scale);
  const dataW = count >= 5 || estatesInView.length ? 1 : count >= 2 ? 0.8 : 0.4;
  return zoomT * dataW;
}

function isMicroInteractionActive() {
  return fineModeEnabled && lastFocusMix >= .18;
}

function updateEffectiveLayerOpacities() {
  const mix = computeMicroFocusMix();
  lastFocusMix = mix;
  const effMacro = overlayOpacity * (1 - mix);

  const streetEmerge = smoothStep01(MAP_ZOOM.streets - 6, MAP_ZOOM.streets + 22, state.scale);
  const streetFillOp = 0.90 * streetEmerge;
  const streetBorderOp = 0.76 * streetEmerge * (1 - 0.78 * mix);

  const effComp = layerPrefs.compound / 100;
  const hoverComp = effComp === 0 ? 0 : Math.min(1, effComp + 0.08);
  const strokeComp = effComp === 0 ? 0.64 : 0.92;

  const hoverFillOp = 0.13 * (1 - smoothStep01(30, 72, state.scale)) * (1 - mix);
  const hoverStrokeOp = 0.96 * (1 - smoothStep01(72, 135, state.scale)) * (1 - mix);
  const hasMicroSel = Boolean(
    (typeof selectedCommunityDetail !== "undefined" && selectedCommunityDetail) ||
    (typeof selectedMicroCompound !== "undefined" && selectedMicroCompound)
  );
  const selFillOp = (hasMicroSel && state.scale >= 24) ? 0 : (0.14 * (1 - smoothStep01(20, 56, state.scale)) * (1 - mix));
  const selStrokeOp = (hasMicroSel && state.scale >= 45 ? 0.22 : 0.96) * (1 - 0.74 * mix);
  const selPulseOp = (hasMicroSel && state.scale >= 36) ? 0 : (0.22 * (1 - smoothStep01(24, 65, state.scale)) * (1 - mix));

  const rootStyle = document.documentElement.style;
  rootStyle.setProperty("--overlay-opacity", overlayOpacity.toFixed(2));
  rootStyle.setProperty("--effective-overlay-opacity", effMacro.toFixed(3));
  rootStyle.setProperty("--street-fill-opacity", streetFillOp.toFixed(3));
  rootStyle.setProperty("--street-border-opacity", streetBorderOp.toFixed(2));
  rootStyle.setProperty("--compound-fill-opacity", effComp.toFixed(3));
  rootStyle.setProperty("--compound-hover-opacity", hoverComp.toFixed(3));
  rootStyle.setProperty("--compound-stroke-opacity", strokeComp.toFixed(2));
  rootStyle.setProperty("--macro-hover-fill-op", hoverFillOp.toFixed(3));
  rootStyle.setProperty("--macro-hover-stroke-op", hoverStrokeOp.toFixed(3));
  rootStyle.setProperty("--macro-sel-fill-op", selFillOp.toFixed(3));
  rootStyle.setProperty("--macro-sel-stroke-op", selStrokeOp.toFixed(3));
  rootStyle.setProperty("--macro-sel-pulse-op", selPulseOp.toFixed(3));

  const microInteract = isMicroInteractionActive();
  if (mapShell) {
    mapShell.classList.toggle("microFocusActive", mix >= 0.55);
    mapShell.classList.toggle("microInteractOn", microInteract);
  }
  if (microInteract) {
    if (currentHoverId) setHoverHighlight(null);
    if (currentSubHoverKey && currentSubHoverKind === "zone") setSubHoverHighlight("", "");
    if (lastTooltipRenderCtx && (lastTooltipRenderCtx.type === "macro" || (lastTooltipRenderCtx.type === "street" && !lastTooltipRenderCtx.fromCapsule))) {
      hideTip();
    }
  }

  if (bgFocusBtn) {
    const isFocusOn = mix >= 0.55 || regionBgMode === "micro";
    bgFocusBtn.classList.toggle("bgFocusActive", isFocusOn);
    bgFocusBtn.classList.toggle("active", regionBgMode === "macro");
    if (regionBgMode === "micro") bgFocusBtn.textContent = "底色:仅小区";
    else if (regionBgMode === "macro") bgFocusBtn.textContent = "底色:常显";
    else bgFocusBtn.textContent = mix >= 0.55 ? "已淡出底色·聚焦小区" : "底色:自动淡出";
  }
  if (legendLineSampleEl) legendLineSampleEl.style.display = mix >= 0.55 ? "none" : "";
  if (bgModeAutoBtn) bgModeAutoBtn.classList.toggle("active", regionBgMode === "auto");
  if (bgModeMicroBtn) bgModeMicroBtn.classList.toggle("active", regionBgMode === "micro");
  if (bgModeMacroBtn) bgModeMacroBtn.classList.toggle("active", regionBgMode === "macro");
}

function setRegionBgMode(nextMode, silent = false) {
  if (nextMode !== "auto" && nextMode !== "micro" && nextMode !== "macro") return;
  regionBgMode = nextMode;
  saveLayerPrefs();
  updateEffectiveLayerOpacities();
  if (nextMode === "micro" && typeof ensureViewportMicroArea === "function" && state.scale >= osmThreshold()) {
    ensureViewportMicroArea();
  }
  scheduleTransform({ forceLabels: true });
  if (!silent) {
    const msg = nextMode === "auto"
      ? "区域底色：自动淡出（放大看小区时自动关闭大区底色）"
      : nextMode === "micro"
        ? "区域底色：仅看小区色（已关闭大区域背景填充）"
        : "区域底色：始终保留（放大时继续叠加区县与街道底色）";
    showToast(msg);
  }
}

function loadLabelCfg() {
  try {
    const raw = JSON.parse(localStorage.getItem(LABEL_CFG_KEY) || "null");
    if (!raw || typeof raw !== "object") return;
    for (const key of ["master", "density", "poiIcon", ...Object.keys(labelVisibility)]) {
      const [lo, hi] = key === "density" ? [0.55, 1.6] : key === "poiIcon" ? [0.8, 1.6] : [0.5, 2];
      const value = raw[key];
      labelCfg[key] = Number.isFinite(value) ? Math.min(hi, Math.max(lo, Math.round(value * 20) / 20)) : 1;
    }
    for (const key of Object.values(labelVisibility)) labelCfg[key] = raw[key] !== false;
    if (["smart", "strong", "fixed"].includes(raw.autoMode)) labelCfg.autoMode = raw.autoMode;
    if (["both", "names", "values"].includes(raw.content)) labelCfg.content = raw.content;
    if (["auto", "on", "off"].includes(raw.origin)) labelCfg.origin = raw.origin;
    labelCfg.poiSymbolsOnly = raw.poiSymbolsOnly === true;
    labelsVisible = raw.visible !== false;
  } catch (_) {}
}

function saveLabelCfg() {
  try { localStorage.setItem(LABEL_CFG_KEY, JSON.stringify({ ...labelCfg, visible: labelsVisible })); } catch (_) {}
}

function smoothStep01(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / Math.max(1e-6, e1 - e0)));
  return t * t * (3 - 2 * t);
}

function getCssNormFactor() {
  const vm = (typeof viewMetrics === "function" ? viewMetrics().scale : 1) || 1;
  return 1.04 / Math.max(0.14, vm);
}

function isLabelCatVisible(cat) {
  if (!labelsVisible) return false;
  if (cat === "region" || cat === "city") return labelCfg.visRegion;
  if (cat === "street") return labelCfg.visStreet;
  if (cat === "comm" || cat === "commPin" || cat === "commParcel") return labelCfg.visComm;
  if (cat === "metro") return labelCfg.visMetro;
  if (cat === "poi") return labelCfg.visPoi;
  return true;
}

function getLabelCollisionPad(basePad = 2.2) {
  const d = Math.max(0.55, Math.min(1.6, labelCfg.density || 1.0));
  return getCssNormFactor() * Math.max(.8, Math.min(7, basePad / Math.pow(d, .85)));
}

function getLabelDensityBudgetFactor() {
  const vp = typeof getViewportLabelFactor === "function" ? getViewportLabelFactor() : 1;
  const d = Math.max(0.55, Math.min(1.6, labelCfg.density || 1.0));
  return vp * Math.pow(d, 1.15);
}

function getMetroDotUserMul() {
  return Math.max(0.45, Math.min(2.4, (labelCfg.master || 1) * (labelCfg.metro || 1)));
}

function getAutoZoomLabelCurve(cat, extra = {}) {
  const selBoost = extra.isSelected || extra.isActive ? 1.10 : 1.0;
  if (labelCfg.autoMode === "fixed") return selBoost;
  const logZ = Math.log2(Math.max(0.8, state.scale));
  let raw = 1.0;

  if (cat === "city") {
    raw = 0.92 + 0.20 * smoothStep01(-0.2, 1.35, logZ);
  } else if (cat === "region") {
    raw = (0.97 + 0.1 * smoothStep01(1.45, 3.1, logZ) - 0.16 * smoothStep01(3.9, 5.15, logZ))
      * (extra.isInherited ? 0.93 : 1.02)
      * (extra.isActive ? 1.12 : 1.0);
  } else if (cat === "street") {
    raw = (0.84 + 0.20 * smoothStep01(3.05, 4.6, logZ) - 0.14 * smoothStep01(6.3, 8.4, logZ))
      * (extra.isSelected ? 1.10 : 1.0);
  } else if (cat === "commPin") {
    raw = (0.82 + 0.46 * smoothStep01(4.0, 9.6, logZ)) * (extra.isSelected ? 1.12 : 1.0);
  } else if (cat === "commParcel") {
    const zoomPart = 0.84 + 0.36 * smoothStep01(5.0, 9.6, logZ);
    const parcelPart = 0.88 + 0.26 * smoothStep01(10, 150, extra.spanPx || 30);
    raw = zoomPart * parcelPart * (extra.isMatched ? 1.04 : 0.98);
  } else if (cat === "metro") {
    const role = extra.hub ? 1.07 : extra.transfer ? 1.03 : 0.97;
    raw = (0.85 + 0.36 * smoothStep01(3.4, 9.4, logZ)) * role;
  } else if (cat === "poi") {
    const role = extra.kind === "rail" ? 1.08 : extra.kind === "exit" ? 0.90 : (extra.kind === "shop" || extra.kind === "park") ? 0.96 : 1.0;
    raw = (0.84 + 0.35 * smoothStep01(3.9, 9.4, logZ)) * role;
  }

  const amp = labelCfg.autoMode === "strong" ? 1.45 : 1.0;
  return Math.max(0.55, Math.min(1.65, 1 + (raw - 1) * amp));
}

function getLabelSMul(cat, extra = {}) {
  const catMul = (cat === "city" || cat === "region") ? labelCfg.region
    : cat === "street" ? labelCfg.street
    : (cat === "commPin" || cat === "commParcel" || cat === "comm") ? labelCfg.comm
    : cat === "metro" ? labelCfg.metro
    : labelCfg.poi;
  const val = getCssNormFactor() * (labelCfg.master || 1) * (catMul || 1) * getAutoZoomLabelCurve(cat, extra);
  return Math.max(0.23, Math.min(14, val));
}

function refreshAllMapLabelsOnly() {
  syncScoutVisibility();
  prepareEstateMarkers();
  const sharedPlacedBoxes = reservedMapBoxes();
  const metro = prepareMetroNetwork(sharedPlacedBoxes);
  renderEstateMarkers(sharedPlacedBoxes);
  renderContextView();
  renderLineView();
  renderMicroFootprintsAndPois(sharedPlacedBoxes);
  updateCoverageStatus();
  refreshFeatureHomes();
  refreshScoutPanel();
  if (state.scale >= 150) renderMetroNetwork(metro);
  updateVisibleLabels(sharedPlacedBoxes);
  if (state.scale < 150) renderMetroNetwork(metro);
  if (lastTooltipRenderCtx?.type === "metro" || lastTooltipRenderCtx?.type === "poi") refreshOpenTooltipIfAny();
  if (commuteActive) renderCommuteOverlay();
}

function scheduleLabelRefreshOnly() {
  if (labelDragRaf) return;
  labelDragRaf = requestAnimationFrame(() => {
    labelDragRaf = 0;
    refreshAllMapLabelsOnly();
  });
}

const labelVisibility = { region: "visRegion", street: "visStreet", comm: "visComm", metro: "visMetro", poi: "visPoi" };

function onlyCommunityLabels() {
  return labelsVisible && Object.entries(labelVisibility).every(([k, vis]) => labelCfg[vis] === (k === "comm"));
}

function syncLabelPanelDOM() {
  function pressed(button, on) {
    button.classList.toggle("active", on);
    button.setAttribute("aria-pressed", String(on));
  }
  function syncSlider(input, output, raw) {
    input.value = Math.round(raw * 100);
    output.textContent = input.value + "%";
    input.setAttribute("aria-valuetext", output.textContent);
    updateSliderTrack(input);
  }
  syncSlider(labelScaleInput, labelScaleValue, labelCfg.master);
  syncSlider(labelDensityInput, labelDensityValue, labelCfg.density);
  for (const group of document.querySelectorAll(".poiDisplay")) {
    syncSlider(group.querySelector("input"), group.querySelector("output"), labelCfg.poiIcon);
    pressed(group.querySelector("[data-only-symbols]"), labelCfg.poiSymbolsOnly);
  }
  pressed(toggleLabelsButton, labelsVisible);
  toggleLabelsButton.textContent = labelsVisible ? "已开启" : "已关闭";
  toggleLabelsButton.setAttribute("aria-label", "地图标注" + toggleLabelsButton.textContent);
  const focus = document.getElementById("focusCommLabels");
  focus.textContent = onlyCommunityLabels() ? "显示全部类别" : "只标小区";
  focus.title = onlyCommunityLabels() ? "恢复所有类别的标注" : "只显示小区和地块的标注，保留当前字号";
  for (const btn of labelPopover.querySelectorAll("[data-label-origin]")) {
    pressed(btn, btn.dataset.labelOrigin === labelCfg.origin);
    btn.disabled = labelCfg.content !== "both";
  }
  for (const btn of labelPopover.querySelectorAll("[data-label-content]")) pressed(btn, btn.dataset.labelContent === labelCfg.content);
  for (const btn of labelPopover.querySelectorAll("[data-label-zoom]")) pressed(btn, btn.dataset.labelZoom === labelCfg.autoMode);
  for (const btn of labelPopover.querySelectorAll("[data-lpreset]")) pressed(btn, btn.dataset.lpreset === labelScaleInput.value);
  for (const btn of labelPopover.querySelectorAll(".lblCatToggle")) {
    const cat = btn.dataset.lcat;
    const row = btn.closest(".lblCatRow");
    pressed(btn, labelsVisible && labelCfg[labelVisibility[cat]]);
    syncSlider(row.querySelector("input"), row.querySelector("span"), labelCfg[cat]);
  }
}

function changeLabels() {
  syncLabelPanelDOM();
  saveLabelCfg();
  scheduleLabelRefreshOnly();
}

function initLabelControls() {
  loadLabelCfg();
  syncLabelPanelDOM();
  toggleLabelsButton.onclick = () => {
    labelsVisible = !labelsVisible;
    if (labelsVisible && !Object.values(labelVisibility).some(k => labelCfg[k])) {
      for (const key of Object.values(labelVisibility)) labelCfg[key] = true;
    }
    changeLabels();
  };
  for (const btn of document.querySelectorAll("[data-only-symbols]")) {
    btn.onclick = () => {
      labelCfg.poiSymbolsOnly = !labelCfg.poiSymbolsOnly;
      changeLabels();
    };
  }
  for (const input of document.querySelectorAll('#labelPopover input[type="range"], #scoutPoiSize')) {
    const key = input.dataset.lcat || (input === labelScaleInput ? "master" : "density");
    input.oninput = () => {
      labelCfg[key] = Number(input.value) / 100;
      changeLabels();
    };
    input.ondblclick = () => {
      labelCfg[key] = 1;
      changeLabels();
    };
  }
  for (const btn of labelPopover.querySelectorAll("[data-lpreset], [data-label-zoom], [data-label-content], [data-label-origin]")) {
    btn.onclick = () => {
      if (btn.dataset.lpreset) labelCfg.master = Number(btn.dataset.lpreset) / 100;
      if (btn.dataset.labelZoom) labelCfg.autoMode = btn.dataset.labelZoom;
      if (btn.dataset.labelOrigin) labelCfg.origin = btn.dataset.labelOrigin;
      if (btn.dataset.labelContent) labelCfg.content = btn.dataset.labelContent;
      changeLabels();
    };
  }
  for (const btn of labelPopover.querySelectorAll(".lblCatToggle")) {
    btn.onclick = () => {
      const key = labelVisibility[btn.dataset.lcat];
      if (!labelsVisible) {
        for (const vis of Object.values(labelVisibility)) labelCfg[vis] = vis === key;
      } else labelCfg[key] = !labelCfg[key];
      labelsVisible = Object.values(labelVisibility).some(k => labelCfg[k]);
      changeLabels();
    };
  }
  document.getElementById("focusCommLabels").onclick = () => {
    const all = onlyCommunityLabels();
    for (const [cat, key] of Object.entries(labelVisibility)) labelCfg[key] = all || cat === "comm";
    labelsVisible = true;
    changeLabels();
    if (!all && state.scale < 35) showToast("已只标小区，放大到街区查看");
  };
  document.getElementById("resetLabelCfg").onclick = () => {
    labelsVisible = true;
    labelCfg = { ...LABEL_CFG_DEFAULTS };
    changeLabels();
    showToast("标注已恢复默认设置");
  };
}
