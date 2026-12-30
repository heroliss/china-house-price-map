// UI Control Bindings
document.getElementById("zoomIn").onclick = () => { cancelMoveAnimation(); zoom(1.28); };
document.getElementById("zoomOut").onclick = () => { cancelMoveAnimation(); zoom(0.78); };
resetButton.onclick = () => {
  cancelMoveAnimation();
  scsFocused = false;
  document.getElementById("presetSelect").value = "national";
  fitNationalView(true);
};
if (toggleFineModeButton) {
  toggleFineModeButton.onclick = () => {
    fineModeEnabled = !fineModeEnabled;
    toggleFineModeButton.classList.toggle("active", fineModeEnabled);
    showToast(fineModeEnabled ? "已开启区县及街道板块细化下钻" : "已切换为纯城市汇总边界视图");
    applyTransform({ forceLabels: true });
  };
}
toggleTilesButton.onclick = () => {
  tilesVisible = !tilesVisible;
  toggleTilesButton.classList.toggle("active", tilesVisible);
  mapShell.classList.toggle("mapTilesOn", tilesVisible);
  syncLayerControls();
  requestTileUpdate(true);
};
if (bgFocusBtn) {
  bgFocusBtn.onclick = () => {
    const next = regionBgMode === "auto" ? "micro" : regionBgMode === "micro" ? "macro" : "auto";
    setRegionBgMode(next);
  };
}
if (bgModeAutoBtn) bgModeAutoBtn.onclick = () => setRegionBgMode("auto");
if (bgModeMicroBtn) bgModeMicroBtn.onclick = () => setRegionBgMode("micro");
if (bgModeMacroBtn) bgModeMacroBtn.onclick = () => setRegionBgMode("macro");
if (tileStyleCleanBtn) tileStyleCleanBtn.onclick = () => setBaseTileStyle("clean");
if (tileStyleAmapBtn) tileStyleAmapBtn.onclick = () => setBaseTileStyle("amap");
if (toggleMetroButton) {
  toggleMetroButton.onclick = () => {
    if (typeof metroVisible !== "undefined") {
      metroVisible = !metroVisible;
      toggleMetroButton.classList.toggle("active", metroVisible);
      showToast(metroVisible ? "已开启地铁图层，放大至城市街区可查看线路和站点" : "已隐藏地铁线路与站点图层");
      applyTransform({ forceLabels: true });
    }
  };
}
if (scaleModeAutoBtn) scaleModeAutoBtn.onclick = () => setColorScaleMode("auto");
if (scaleModeGlobalBtn) scaleModeGlobalBtn.onclick = () => setColorScaleMode("global");
if (scaleModeViewportBtn) scaleModeViewportBtn.onclick = () => setColorScaleMode("viewport");
if (toggleRangeDimBtn) {
  toggleRangeDimBtn.onclick = () => {
    rangeFilterDim = !rangeFilterDim;
    if (rangeFilterDim && (!dynamicColorCfg || colorScaleMode === "global")) {
      const base = baseColorConfig();
      const lo = sliderPosToMetricVal(Number(rangeMinSlider?.value || 0), base);
      const hi = sliderPosToMetricVal(Number(rangeMaxSlider?.value || 1000), base);
      const sortedS = collectVisibleMetricSamples().sort((a, b) => a - b);
      colorScaleMode = "custom";
      dynamicColorCfg = buildCustomColorConfig(base, lo, hi, sortedS, 0.45);
      dynamicColorCfg._baseRef = base;
    }
    syncDualSliderDom();
    refreshLegendUI();
    fastRecolorVisibleMap();
    renderRows(search.value);
    showToast(rangeFilterDim ? "已开启「超界置灰」· 仅高亮双滑块区间内的片区与小区" : "已关闭超界置灰（纯色阶拉伸对比）");
  };
}

function handleDualRangeInput(which) {
  if (!rangeMinSlider || !rangeMaxSlider) return;
  let pMin = Number(rangeMinSlider.value), pMax = Number(rangeMaxSlider.value);
  // Keep the handles individually touchable and preserve the stationary bound.
  const gap = Math.min(170, Math.max(80, Math.ceil(24000 / Math.max(100, dualTrackFill.parentElement.clientWidth))));
  const base = baseColorConfig();
  if (which === "min") pMin = Math.max(0, Math.min(pMin, pMax - gap));
  else pMax = Math.min(1000, Math.max(pMax, pMin + gap));
  rangeMinSlider.value = String(pMin);
  rangeMaxSlider.value = String(pMax);
  const lo = sliderPosToMetricVal(pMin, base);
  const hi = sliderPosToMetricVal(pMax, base);
  if (hi <= lo) return;
  const nowTs = Date.now();
  if (!dragSampleCache || nowTs - dragSampleTs > 450) {
    dragSampleCache = collectVisibleMetricSamples().sort((a, b) => a - b);
    dragSampleTs = nowTs;
  }
  colorScaleMode = "custom";
  activeBin = -1;
  lastAutoScaleRange = null;
  dynamicColorCfg = buildCustomColorConfig(base, lo, hi, dragSampleCache, 0.45, true);
  document.getElementById("scaleModeText").textContent = "自定色阶";
  rangeMinSlider.setAttribute("aria-valuetext", fmtScaleTick(lo, true));
  rangeMaxSlider.setAttribute("aria-valuetext", fmtScaleTick(hi, true));
  dynamicColorCfg._baseRef = base;
  dualTrackFill.style.left = (pMin / 10).toFixed(1) + "%";
  dualTrackFill.style.right = (100 - pMax / 10).toFixed(1) + "%";
  if (rangeMinValEl) rangeMinValEl.textContent = fmtScaleTick(dynamicColorCfg.rangeLow, true);
  if (rangeMaxValEl) rangeMaxValEl.textContent = fmtScaleTick(dynamicColorCfg.rangeHigh, true);
  if (scaleModeAutoBtn) scaleModeAutoBtn.classList.remove("active");
  if (scaleModeGlobalBtn) scaleModeGlobalBtn.classList.remove("active");
  if (scaleModeViewportBtn) scaleModeViewportBtn.classList.remove("active");
  renderCustomScaleTip();
  if (scaleDragRaf) return;
  scaleDragRaf = requestAnimationFrame(() => {
    scaleDragRaf = 0;
    fastRecolorVisibleMap();
  });
}
if (rangeMinSlider && rangeMaxSlider) {
  rangeMinSlider.addEventListener("input", () => handleDualRangeInput("min"));
  rangeMaxSlider.addEventListener("input", () => handleDualRangeInput("max"));
  rangeMinSlider.addEventListener("change", () => { if (rangeFilterDim) renderRows(search.value); });
  rangeMaxSlider.addEventListener("change", () => { if (rangeFilterDim) renderRows(search.value); });
}

const displayPopover = document.getElementById("displayPopover"), budgetPopover = document.getElementById("budgetPopover");
function closeAllPopovers(except = null) {
  [
    [displayPopover, document.getElementById("toggleDisplay")],
    [labelPopover, toggleLabelPanelBtn],
    [budgetPopover, document.getElementById("toggleBudget")],
    [radiusPopover, toggleRadiusButton],
  ].forEach(([panel, btn]) => {
    if (!panel || panel === except) return;
    panel.classList.remove("open");
    if (btn && (panel === displayPopover || panel === labelPopover)) btn.classList.remove("active");
  });
}

if (toggleLabelPanelBtn && labelPopover) {
  toggleLabelPanelBtn.onclick = () => {
    closeAllPopovers(labelPopover);
    labelPopover.classList.toggle("open");
    toggleLabelPanelBtn.classList.toggle("active", labelPopover.classList.contains("open"));
  };
}
const openLabelFromMoreBtn = document.getElementById("openLabelPanelFromMore");
if (openLabelFromMoreBtn && labelPopover) {
  openLabelFromMoreBtn.onclick = () => {
    closeAllPopovers(labelPopover);
    labelPopover.classList.add("open");
    if (toggleLabelPanelBtn) toggleLabelPanelBtn.classList.add("active");
  };
}

document.getElementById("toggleDisplay").onclick = () => {
  closeAllPopovers(displayPopover);
  displayPopover.classList.toggle("open");
  document.getElementById("toggleDisplay").classList.toggle("active", displayPopover.classList.contains("open"));
};

initMarketFilters();

// Commute Radius Ring Controls
if (toggleRadiusButton && radiusPopover) {
  toggleRadiusButton.onclick = () => {
    if (commuteActive && !radiusPopover.classList.contains("open")) {
      closeAllPopovers(radiusPopover);
      radiusPopover.classList.add("open");
      return;
    }
    closeAllPopovers(radiusPopover);
    commuteActive = !commuteActive;
    toggleRadiusButton.classList.toggle("active", commuteActive);
    radiusPopover.classList.toggle("open", commuteActive);
    if (typeof window.__syncCommuteFreeCursor === "function") window.__syncCommuteFreeCursor();
    if (commuteActive) {
      if (!commuteAnchor) {
        if (state.scale >= 6.5) {
          const centerCpt = svgToContent(svgCenterPoint());
          setCommuteAnchorFreeContentPt(centerCpt.x, centerCpt.y, "", null, true);
        } else {
          const seed = (activeId && placeById.get(activeId)) || places.find(p => p.name === "南山区" || p.name.includes("深圳"));
          if (seed) setCommuteAnchorFromRegion(seed);
        }
      } else {
        renderCommuteOverlay();
        updateCommutePanel();
      }
      showToast("通勤圈已开启 · 可点击地图任意处设起点、拖拽起点图钉，放大自动细化至1km圈");
    } else {
      renderCommuteOverlay(null);
    }
  };
  document.getElementById("closeRadius").onclick = () => {
    commuteActive = false;
    toggleRadiusButton.classList.remove("active");
    radiusPopover.classList.remove("open");
    if (typeof window.__syncCommuteFreeCursor === "function") window.__syncCommuteFreeCursor();
    renderCommuteOverlay(null);
  };
}

// 12-Month Timeline Time-Machine Controls
function stopTimelinePlay() {
  if (tlTimer) { clearInterval(tlTimer); tlTimer = 0; }
  tlPlayBtn?.setAttribute("aria-label", "播放历史月份");
  if (tlPlayIcon) tlPlayIcon.innerHTML = '<polygon points="6 4 20 12 6 20 6 4"/>';
}
function syncTimelineUI() {
  if (!tlMonths.length) return;
  resetMetricScale();
  tlSlider.max = String(tlMonths.length - 1);
  tlSlider.value = String(tlIndex);
  tlMonthLabel.textContent = tlMonths[tlIndex] || "--";
  tlSlider.setAttribute("aria-valuetext", tlMonthLabel.textContent);
  tlModeBtn.textContent = tlMode === "cumChg" ? "累计涨跌%" : "当月均价";
  tlModeBtn.classList.toggle("active", tlMode === "cumChg");
  refreshLegendUI();
  recolorAndFilterAll();
}
if (toggleTimelineButton && timelineDock) {
  toggleTimelineButton.onclick = async () => {
    if (!timelineActive && !["resale", "newPrice"].includes(metricMode)) {
      document.querySelector('.metricTab[data-metric="resale"]').click();
    }
    resetMetricScale();
    timelineActive = !timelineActive;
    mapShell.classList.toggle("withTimeline", timelineActive);
    toggleTimelineButton.classList.toggle("active", timelineActive);
    timelineDock.classList.toggle("open", timelineActive);
    invalidateViewMetrics();
    if (!timelineActive) {
      stopTimelinePlay();
      refreshLegendUI();
      recolorAndFilterAll();
      return;
    }
    const tr = await ensureTrendsLoaded();
    if (!timelineActive) return;
    if (!Object.keys(tr).length) {
      toggleTimelineButton.click();
      showToast("暂时无法读取历史走势，请稍后重试");
      return;
    }
    tlMonths = timelineWindow(tr);
    if (tlMonths.length < 2) {
      toggleTimelineButton.click();
      showToast("可用月份不足，暂时无法回放");
      return;
    }
    tlIndex = Math.max(0, tlMonths.length - 1);
    syncTimelineUI();
    showToast("可拖动或播放月度走势");
  };
  tlSlider.oninput = () => {
    stopTimelinePlay();
    tlIndex = Number(tlSlider.value);
    syncTimelineUI();
  };
  tlModeBtn.onclick = () => {
    tlMode = tlMode === "price" ? "cumChg" : "price";
    activeBin = -1;
    syncTimelineUI();
  };
  tlPlayBtn.onclick = () => {
    if (tlTimer) { stopTimelinePlay(); return; }
    if (!tlMonths.length) return;
    if (tlIndex >= tlMonths.length - 1) tlIndex = 0;
    tlPlayBtn.setAttribute("aria-label", "暂停历史回放");
    tlPlayIcon.innerHTML = '<rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/>';
    syncTimelineUI();
    tlTimer = setInterval(() => {
      if (tlIndex < tlMonths.length - 1) {
        tlIndex += 1;
        syncTimelineUI();
      } else {
        stopTimelinePlay();
      }
    }, 640);
  };
  document.getElementById("tlCloseBtn").onclick = () => {
    if (timelineActive) toggleTimelineButton.click();
  };
}

if (toggleKpiViewportBtn) {
  toggleKpiViewportBtn.onclick = () => {
    kpiViewportLinked = !kpiViewportLinked;
    updateKPIs();
    renderLocalDirectory();
    showToast(kpiViewportLinked ? "统计栏已开启随地图视野实时联动" : "统计栏已锁定全国城市基准");
  };
}

clearBinFilterBtn.onclick = () => { activeBin = -1; refreshLegendUI(); recolorAndFilterAll(); };
document.getElementById("scsInset").onclick = () => {
  scsFocused = !scsFocused;
  if (scsFocused) focusLonLat(112.5, 15.2, 2.2, true);
  else fitNationalView(true);
};

function resetMetricScale() {
  activeBin = -1;
  lastViewportRangeKey = "";
  lastAutoScaleRange = dynamicColorCfg = dragSampleCache = null;
  if (colorScaleMode === "custom") colorScaleMode = "auto";
  rangeFilterDim = false;
}

// Metric Switcher
document.querySelectorAll(".metricTab").forEach(tab => {
  tab.onclick = () => {
    const mode = tab.dataset.metric;
    if (timelineActive && !["resale", "newPrice"].includes(mode)) toggleTimelineButton.click();
    if (mode === "estRent" && userIntent !== "rent") setIntentMode("rent", true);
    if (["resale", "newPrice"].includes(mode) && userIntent !== "buy") setIntentMode("buy", true);
    metricMode = mode;
    if (metricMode === "estRent") syncEstRentMetricConfig();
    resetMetricScale();
    document.querySelectorAll(".metricTab").forEach(t => {
      const on = t === tab;
      t.classList.toggle("active", on);
      t.setAttribute("aria-selected", on ? "true" : "false");
    });
    if (colorScaleMode === "viewport" || (colorScaleMode === "auto" && state.scale >= 5.2)) updateViewportAdaptiveScale(true);
    else if (colorScaleMode === "auto") dynamicColorCfg = null;
    refreshLegendUI();
    recolorAndFilterAll();
  };
});

document.getElementById("presetSelect").onchange = e => applyPreset(e.target.value);
// Theme Toggle
function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem("atlas-theme", theme); } catch (_) {}
  document.getElementById("themeIcon").innerHTML = theme === "dark"
    ? '<circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/>'
    : '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>';
  syncTileStyleUI();
  recolorMapOnly();
  if (tilesVisible && baseTileStyle === "clean") requestTileUpdate(true);
  scheduleLabelRefreshOnly();
}
document.getElementById("toggleTheme").onclick = () => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
document.getElementById("exportCsv").onclick = exportCsv;
document.getElementById("exportPng").onclick = exportMapPng;

// Sidebar Search, Scope, Sort & Compare
search.addEventListener("input", event => {
  clearTimeout(searchDebounce);
  if (event.isComposing) return;
  searchDebounce = setTimeout(() => renderRows(search.value), 70);
});
searchClear.onclick = () => { search.value = ""; renderRows(""); search.focus(); };
provFilter.onchange = () => renderRows(search.value);
document.querySelectorAll(".scopePill").forEach(btn => {
  btn.onclick = () => {
    scopeMode = btn.dataset.scope;
    if (scopeMode === "fav") loadSavedDistricts();
    document.querySelectorAll(".scopePill").forEach(b => b.classList.toggle("active", b === btn));
    renderRows(search.value);
  };
});
document.getElementById("sortSelect").onchange = event => {
  sortMode = event.target.value;
  renderRows(search.value);
};
document.getElementById("toggleCompareSheet").onclick = () => { compareOpen = !compareOpen; updateCompareUI(); };
document.getElementById("clearCompare").onclick = () => { compareIds = []; updateCompareUI(); if (activeId) renderDossier(placeById.get(activeId)); renderRows(search.value); };

// Boot Sequence & URL Deep-Link Hydration
syncFavBadge();
populateProvinceSelect();
try {
  const savedTheme = localStorage.getItem("atlas-theme");
  if (savedTheme === "dark" || (!savedTheme && window.matchMedia?.("(prefers-color-scheme: dark)")?.matches)) {
    document.documentElement.dataset.theme = "dark";
  }
} catch (_) {}
setTheme(document.documentElement.dataset.theme || "light");
initLabelControls();
initLayerControls();
initExtrasControl();
initShell();
refreshLegendUI();
renderEmptyDossier();
fitNationalView(false);
renderRows("");
if (typeof initMatchmakerUX === "function") initMatchmakerUX();

openSharedView().catch(error => { console.warn("分享链接恢复失败", error); showToast("未能打开完整的分享视图"); });
