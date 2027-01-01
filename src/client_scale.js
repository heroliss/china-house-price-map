// Color scales, legend, filtering and regional statistics.
function baseColorConfig() {
  if (timelineActive && tlMode === "cumChg") return TIMELINE_CUM_CFG;
  if (timelineActive) return metricMode === "newPrice" ? METRIC_CONFIGS.newPrice : METRIC_CONFIGS.resale;
  return METRIC_CONFIGS[metricMode];
}

function getBaseMetricDomainKnots(baseCfg) {
  const b = baseCfg.breaks;
  const k = [...b];
  if (timelineActive && tlMode === "cumChg") { k[0] = -20; k[8] = 14; }
  else if (metricMode === "resale" || metricMode === "newPrice") { k[0] = 2500; k[8] = 220000; }
  else if (metricMode === "estRent") { k[0] = Math.round(b[1] * 0.45); k[8] = Math.round(b[7] * 2.5); }
  else if (metricMode === "yoy") { k[0] = -24; k[8] = 18; }
  else if (metricMode === "rentYield") { k[0] = 0.8; k[8] = 5.5; }
  else if (metricMode === "priceToIncome") { k[0] = 2.5; k[8] = 32; }
  else if (metricMode === "drawdown") { k[0] = -55; k[8] = 4; }
  else if (metricMode === "spread") { k[0] = -28; k[8] = 55; }
  return k;
}

function niceBreakVal(val, span) {
  if (timelineActive && tlMode === "cumChg") return Number(val.toFixed(1));
  if (metricMode === "resale" || metricMode === "newPrice") {
    const q = span <= 4500 ? 100 : span <= 12000 ? 200 : span <= 32000 ? 500 : span <= 85000 ? 1000 : 2000;
    return Math.max(1000, Math.round(val / q) * q);
  }
  if (metricMode === "estRent") {
    const q = span <= 800 ? 20 : span <= 2500 ? 50 : 100;
    return Math.max(100, Math.round(val / q) * q);
  }
  if (metricMode === "rentYield") return Number(val.toFixed(2));
  return Number(val.toFixed(1));
}

function minBreakStep(span) {
  if (timelineActive && tlMode === "cumChg") return 0.2;
  if (metricMode === "resale" || metricMode === "newPrice") {
    return span <= 4500 ? 100 : span <= 12000 ? 200 : span <= 32000 ? 500 : 1000;
  }
  if (metricMode === "estRent") return span <= 800 ? 20 : 50;
  if (metricMode === "rentYield") return 0.05;
  return 0.2;
}

function minMetricSpan() {
  if (timelineActive && tlMode === "cumChg") return 2.5;
  if (metricMode === "resale" || metricMode === "newPrice") return 1800;
  if (metricMode === "estRent") return 360;
  if (metricMode === "rentYield") return 0.4;
  if (metricMode === "priceToIncome") return 2.0;
  return 4.0;
}

function fmtScaleTick(val, withUnit = false) {
  if (timelineActive && tlMode === "cumChg") return (val >= 0 ? "+" : "") + val.toFixed(1) + (withUnit ? "%" : "");
  if (metricMode === "resale" || metricMode === "newPrice") {
    const w = val / 10000;
    const d = Math.abs(w * 10 - Math.round(w * 10)) > 0.04 ? 2 : (w < 1 ? 2 : 1);
    const s = Number(w.toFixed(d)).toString();
    return withUnit ? `${s}万` : s;
  }
  if (metricMode === "estRent") {
    if (val >= 10000) return (val / 10000).toFixed(1).replace(/\.0$/, "") + "万";
    if (val >= 1000) return (val / 1000).toFixed(1).replace(/\.0$/, "") + "k";
    return String(Math.round(val));
  }
  if (metricMode === "rentYield") return val.toFixed(2).replace(/0$/, "") + (withUnit ? "%" : "");
  if (metricMode === "priceToIncome") return val.toFixed(1).replace(/\.0$/, "") + (withUnit ? "年" : "");
  return (val > 0 ? "+" : "") + val.toFixed(1).replace(/\.0$/, "") + (withUnit ? "%" : "");
}

let sliderDomain = null, sliderBase = null;
function sliderPosToMetricVal(pos, base) {
  if (!sliderDomain || sliderBase !== base) syncDualSliderDom();
  const raw = sliderDomain.value(pos);
  if (["resale", "newPrice"].includes(metricMode)) return Math.round(raw / 10) * 10;
  if (metricMode === "estRent") return Math.round(raw);
  return Number(raw.toFixed(2));
}

const sampleQuantileSorted = AtlasMath.quantile;

function buildCustomColorConfig(baseCfg, lowVal, highVal, sortedSamples = null, quantileWeight = 0.50, exact = false) {
  const span = Math.max(minMetricSpan(), highVal - lowVal);
  const lo = exact ? lowVal : niceBreakVal(lowVal, span);
  const hi = exact ? highVal : Math.max(lo + minMetricSpan(), niceBreakVal(lo + span, span));
  const effSpan = hi - lo;
  const stepQ = minBreakStep(effSpan);
  const inRange = Array.isArray(sortedSamples) && sortedSamples.length >= 6 && quantileWeight > 0
    ? sortedSamples.filter(v => v >= lo && v <= hi)
    : [];
  const useQ = inRange.length >= 6 && quantileWeight > 0;

  const mids = [lo];
  for (let i = 1; i <= 5; i += 1) {
    const frac = i / 6;
    const linVal = lo + effSpan * frac;
    const raw = useQ ? (linVal * (1 - quantileWeight) + sampleQuantileSorted(inRange, frac) * quantileWeight) : linVal;
    mids.push(niceBreakVal(raw, effSpan));
  }
  mids.push(hi);

  // Enforce strict monotonicity across all 7 knots so zero duplicate tick labels occur
  const minGap = Math.min(stepQ, effSpan / 7);
  for (let i = 1; i <= 5; i += 1) {
    if (mids[i] <= mids[i - 1] + minGap * 0.5) mids[i] = Number((mids[i - 1] + minGap).toFixed(2));
  }
  for (let i = 5; i >= 1; i -= 1) {
    if (mids[i] >= mids[i + 1] - minGap * 0.5) mids[i] = Number((mids[i + 1] - minGap).toFixed(2));
  }

  const breaks = [baseCfg.breaks[0], ...mids, baseCfg.breaks[8]];
  const labels = rangeLabels(mids);
  return { ...baseCfg, breaks, labels, rangeLow: lo, rangeHigh: hi, isDynamic: true };
}

function activeColorConfig() {
  const base = baseColorConfig();
  if (colorScaleMode !== "global" && dynamicColorCfg && dynamicColorCfg._baseRef === base) {
    return dynamicColorCfg;
  }
  return base;
}

const parsedHexRgbCache = new Map();
function hexToRgbTuple(hex) {
  let c = parsedHexRgbCache.get(hex);
  if (c) return c;
  const h = String(hex || "#38b6ad").replace("#", "");
  c = [parseInt(h.slice(0, 2), 16) || 0, parseInt(h.slice(2, 4), 16) || 0, parseInt(h.slice(4, 6), 16) || 0];
  parsedHexRgbCache.set(hex, c);
  return c;
}

function interpolateColorFromCfg(val, cfg, smooth = false) {
  if (val === null || val === undefined || !Number.isFinite(val)) return null;
  if (!cfg.isDynamic && !smooth) {
    const idx = binIndexFor(val, cfg);
    return idx >= 0 ? cfg.colors[idx] : null;
  }
  // C0-continuous piecewise RGB interpolation across actual quantile-spaced knots breaks[1..7]
  const b = cfg.breaks;
  const lastColorIdx = cfg.colors.length - 1;
  let pos = 0;
  if (val <= b[1]) {
    const tailLo = Math.max(1e-6, b[2] - b[1]);
    pos = 0.5 * Math.max(0, 1 + (val - b[1]) / tailLo);
  } else if (val >= b[7]) {
    const tailHi = Math.max(1e-6, b[7] - b[6]);
    pos = 6.5 + 0.5 * Math.min(1, (val - b[7]) / tailHi);
  } else {
    for (let k = 1; k <= 6; k += 1) {
      if (val <= b[k + 1] || k === 6) {
        const u = Math.max(0, Math.min(1, (val - b[k]) / Math.max(1e-9, b[k + 1] - b[k])));
        pos = (k - 0.5) + u;
        break;
      }
    }
  }
  pos = Math.max(0, Math.min(lastColorIdx, pos));
  const i0 = Math.floor(pos), i1 = Math.min(lastColorIdx, i0 + 1);
  const t = pos - i0;
  const cA = hexToRgbTuple(cfg.colors[i0]), cB = hexToRgbTuple(cfg.colors[i1]);
  const r = Math.round(cA[0] + (cB[0] - cA[0]) * t);
  const g = Math.round(cA[1] + (cB[1] - cA[1]) * t);
  const bl = Math.round(cA[2] + (cB[2] - cA[2]) * t);
  return `rgb(${r},${g},${bl})`;
}

function metricColorForUnitPrice(unitPrice, dist = null, useSteps = false, yieldHint = null, market = null) {
  const cfg = activeColorConfig();
  const value = parcelMetric(unitPrice, dist, yieldHint, market);
  if (!Number.isFinite(value)) return "var(--missing-color)";
  return useSteps && layerPrefs.stepped ? cfg.colors[binIndexFor(value, cfg)] : interpolateColorFromCfg(value, cfg, useSteps);
}

function isDivergingMetric() {
  return timelineActive ? tlMode === "cumChg" : ["yoy", "spread"].includes(metricMode);
}

function syncDualSliderDom() {
  if (!rangeMinSlider || !rangeMaxSlider || !dualTrackFill) return;
  const base = baseColorConfig();
  const cfg = activeColorConfig();
  const lo = cfg.isDynamic ? cfg.rangeLow : base.breaks[1];
  const hi = cfg.isDynamic ? cfg.rangeHigh : base.breaks[7];
  const fixed = isDivergingMetric();
  document.getElementById("scaleModeText").textContent = activeBin >= 0 ? "清除筛选" :
    (fixed ? "固定色阶" : { locked: "色阶已锁定", auto: "智能色阶", global: "全国色阶", viewport: "局部色阶", custom: "自定色阶" }[colorScaleMode]);
  for (const el of [scaleModeAutoBtn, scaleModeViewportBtn, toggleRangeDimBtn, rangeMinSlider, rangeMaxSlider]) el.disabled = fixed;
  syncStabilityControls();
  if (colorScaleMode === "locked") rangeMinSlider.disabled = rangeMaxSlider.disabled = true;
  if (!sliderDomain || sliderBase !== base || colorScaleMode !== "custom" ||
      sliderDomain.position(hi) - sliderDomain.position(lo) < 100) {
    const k = getBaseMetricDomainKnots(base);
    sliderDomain = AtlasMath.sliderScale(k[0], k[8], lo, hi);
    sliderBase = base;
  }
  const pMin = sliderDomain.position(lo);
  const pMax = sliderDomain.position(hi);
  rangeMinSlider.value = String(pMin);
  rangeMaxSlider.value = String(pMax);
  rangeMinSlider.setAttribute("aria-valuetext", fmtScaleTick(lo, true));
  rangeMaxSlider.setAttribute("aria-valuetext", fmtScaleTick(hi, true));
  dualTrackFill.style.left = (pMin / 10).toFixed(1) + "%";
  dualTrackFill.style.right = (100 - pMax / 10).toFixed(1) + "%";
  const stops = base.colors.join(",");
  dualTrackFill.style.background = `linear-gradient(90deg, ${stops})`;
  if (rangeMinValEl) rangeMinValEl.textContent = fmtScaleTick(lo, true);
  if (rangeMaxValEl) rangeMaxValEl.textContent = fmtScaleTick(hi, true) + (cfg.isDynamic ? "" : "+");
  if (scaleModeAutoBtn) scaleModeAutoBtn.classList.toggle("active", !fixed && colorScaleMode === "auto");
  if (scaleModeGlobalBtn) scaleModeGlobalBtn.classList.toggle("active", fixed || colorScaleMode === "global");
  if (scaleModeViewportBtn) scaleModeViewportBtn.classList.toggle("active", !fixed && colorScaleMode === "viewport");
  if (toggleRangeDimBtn) toggleRangeDimBtn.classList.toggle("active", !fixed && rangeFilterDim);
}

// Inherited rows remain selectable on the map. Count independent areas
// first. When only parent statistics exist, count each parent scope once.
function regionalObservations(records) {
  const direct = [], parents = new Map();
  for (const r of records) {
    const value = effectiveMetricValue(r);
    if (!Number.isFinite(value)) continue;
    if (!isInherited(r)) direct.push(r);
    else {
      const key = [r.province, r.city, r.stat?.area, r.period, r.source, value].join("|");
      if (!parents.has(key)) parents.set(key, r);
    }
  }
  return direct.length || !parents.size ? direct : [...parents.values()];
}

function collectVisibleMetricSamples() {
  const vb = visibleContentBounds();
  const vals = [];
  if (fineModeEnabled && state.scale >= osmThreshold()) {
    for (const s of parcelSamples(vb)) {
      const value = parcelMetric(s.price, s.dist, s.yieldHint, s.market);
      if (Number.isFinite(value)) vals.push(value);
    }
  }
  if (vals.length) return vals;
  if (vals.length < 5 && fineModeEnabled && state.scale >= MAP_ZOOM.streets && streetPlatesCache && streetZoneLayer) {
    const zones = streetZoneLayer.querySelectorAll(".streetZone");
    for (let i = 0; i < zones.length; i += 1) {
      const r = placeById.get(zones[i].dataset.distId);
      const sub = r ? getDistrictSubItems(r) : null;
      const pIdx = Number(zones[i].dataset.plateIdx);
      const pl = sub?.items?.[pIdx];
      const cells = sub ? computeStreetSeedsForDistrict(r, sub) : null;
      const cell = cells?.[pIdx];
      if (cell && (cell.lx < vb.minX || cell.lx > vb.maxX || cell.ly < vb.minY || cell.ly > vb.maxY)) continue;
      if (!r || !pl || pl.isOfficialOnly) continue;
      const v = streetMetricValueForFilter(r, pl);
      if (Number.isFinite(v)) vals.push(v);
    }
  }
  if (!vals.length) {
    for (const r of regionalObservations(visibleRegions(vb))) {
      const value = effectiveMetricValue(r);
      if (Number.isFinite(value)) vals.push(value);
    }
  }
  return vals;
}

function fastRecolorVisibleMap() {
  const cfg = activeColorConfig();
  for (let i = 0; i < places.length; i += 1) {
    const r = places[i];
    if (r.el) r.el.setAttribute("fill", fillForPlace(r));
  }
  for (let i = 0; i < underlaySealItems.length; i += 1) {
    const u = underlaySealItems[i];
    if (u.el) u.el.setAttribute("fill", fillForPlace(u.place));
  }
  if (streetZoneLayer) {
    const zones = streetZoneLayer.querySelectorAll(".streetZone");
    for (let i = 0; i < zones.length; i += 1) {
      const z = zones[i];
      const r = placeById.get(z.dataset.distId);
      const sub = r ? getDistrictSubItems(r) : null;
      const pl = sub?.items?.[Number(z.dataset.plateIdx)];
      z.setAttribute("fill", fillForStreetPlate(r, pl));
    }
  }
  refreshCompoundPaint();
  if (streetPlateLayer) {
    for (const n of streetPlateLayer.querySelectorAll(".plateNode")) {
      if (n.dataset.official === "1") continue;
      const r = placeById.get(n.dataset.distId);
      const sub = r ? getDistrictSubItems(r) : null;
      const pl = sub?.items?.[Number(n.dataset.plateIdx)];
      const marker = n.querySelector("polygon") || n.querySelector("circle");
      if (marker && pl?.p) marker.setAttribute("fill", metricColorForUnitPrice(pl.p, r));
    }
  }
  if (typeof communityPinLayer !== "undefined" && communityPinLayer && typeof renderedCommPinsByKey !== "undefined") {
    const pins = communityPinLayer.querySelectorAll(".xqPinNode:not(.active)");
    for (let i = 0; i < pins.length; i += 1) {
      const el = pins[i];
      const pin = renderedCommPinsByKey.get(el.dataset.xqkey);
      if (!pin?.price) continue;
      const col = metricColorForUnitPrice(pin.price, pin.dist, true, pin.estRentYield);
      const tip = el.querySelector(".xqPinTip");
      const bar = el.querySelector(".xqPinBar");
      if (tip) tip.setAttribute("fill", col);
      if (bar) bar.setAttribute("fill", col);
    }
  }
  if (rangeFilterDim) renderRows(search.value, true);
  paintScaleTicks(cfg);
  updateLegendDistBar();
}

function snapCustomRangeToViewport() {
  const base = baseColorConfig();
  const samples = collectVisibleMetricSamples();
  if (samples.length < 3) {
    showToast("当前画面可采样样本不足，请先放大或平移至有数据区域");
    return;
  }
  samples.sort((a, b) => a - b);
  const lo = sampleQuantileSorted(samples, 0.06);
  const hi = sampleQuantileSorted(samples, 0.94);
  colorScaleMode = "custom";
  activeBin = -1;
  dynamicColorCfg = buildCustomColorConfig(base, lo, hi, samples, 0.45);
  dynamicColorCfg._baseRef = base;
  syncDualSliderDom();
  renderCustomScaleTip();
  fastRecolorVisibleMap();
  showToast(`已将自定义色阶贴合至当前视野 (${fmtScaleTick(dynamicColorCfg.rangeLow, true)} ~ ${fmtScaleTick(dynamicColorCfg.rangeHigh, true)})`);
}

function renderCustomScaleTip() {
  if (!legendFilterTipEl || !dynamicColorCfg) return;
  legendFilterTipEl.innerHTML =
    `自定义 (${fmtScaleTick(dynamicColorCfg.rangeLow, true)}~${fmtScaleTick(dynamicColorCfg.rangeHigh, true)}) ` +
    '<button type="button" class="linkBtn" id="snapRangeBtn">贴合画面</button>';
  const sb = document.getElementById("snapRangeBtn");
  if (sb) sb.onclick = snapCustomRangeToViewport;
}

function setColorScaleMode(nextMode, silent = false) {
  scaleAnchor = null;
  colorScaleMode = nextMode;
  lastViewportRangeKey = "";
  lastAutoScaleRange = null;
  if (nextMode === "global") {
    dynamicColorCfg = null;
    rangeFilterDim = false;
    activeBin = -1;
    refreshLegendUI();
    fastRecolorVisibleMap();
    currentFilteredList(search.value);
    if (legendFilterTipEl) legendFilterTipEl.textContent = "全国固定色阶 · 跨城同标尺对比";
    if (!silent) showToast("已锁定「全国固定」统一色阶");
  } else if (nextMode === "auto") {
    activeBin = -1;
    rangeFilterDim = false;
    if (state.scale < 5.2) {
      dynamicColorCfg = null;
      refreshLegendUI();
      fastRecolorVisibleMap();
      if (legendFilterTipEl) legendFilterTipEl.textContent = "放大后按视野调整色阶";
    } else {
      updateViewportAdaptiveScale(true);
    }
    if (!silent) showToast("智能色阶 · 相邻视野按稳定度调整分档");
  } else if (nextMode === "viewport") {
    activeBin = -1;
    updateViewportAdaptiveScale(true);
    if (!silent) showToast("局部色阶 · 按当前视野重新分档");
  }
  refreshLegendUI();
  scheduleTransform({ forceLabels: true });
}

function updateViewportAdaptiveScale(force = false) {
  if (colorScaleMode === "locked" || (activeBin >= 0 && !force)) {
    updateLegendDistBar();
    return;
  }
  const base = baseColorConfig();

  if (isDivergingMetric()) {
    scaleAnchor = null;
    if (dynamicColorCfg) {
      dynamicColorCfg = lastAutoScaleRange = null;
      lastViewportRangeKey = "";
      refreshLegendUI();
      fastRecolorVisibleMap();
    }
    legendFilterTipEl.textContent = "涨跌与价差使用固定色阶";
    return;
  }
  if (colorScaleMode === "global") {
    const samples = collectVisibleMetricSamples();
    if (legendFilterTipEl) {
      if (state.scale >= 15 && samples.length >= 6) {
        const counts = new Array(base.colors.length).fill(0);
        for (let i = 0; i < samples.length; i += 1) {
          const b = binIndexFor(samples[i], base);
          if (b >= 0) counts[b] += 1;
        }
        const maxShare = Math.max(...counts) / samples.length;
        if (maxShare >= 0.65) {
          legendFilterTipEl.innerHTML = '<button type="button" class="homoHintBtn" id="homoHintBtn">局部同色？切智能色阶拉开色差</button>';
          const hb = document.getElementById("homoHintBtn");
          if (hb) hb.onclick = () => setColorScaleMode("auto");
          return;
        }
      }
      legendFilterTipEl.textContent = "全国统一色阶";
    }
    return;
  }

  if (colorScaleMode === "auto" && state.scale < 5.2) {
    scaleAnchor = null;
    if (dynamicColorCfg !== null) {
      dynamicColorCfg = null;
      lastViewportRangeKey = "";
      lastAutoScaleRange = null;
      refreshLegendUI();
      fastRecolorVisibleMap();
    } else {
      syncDualSliderDom();
    }
    if (legendFilterTipEl) legendFilterTipEl.textContent = "放大后按视野调整色阶";
    return;
  }

  if (colorScaleMode !== "auto" && colorScaleMode !== "viewport") return;

  const samples = collectVisibleMetricSamples();
  if (samples.length < 3) {
    // A partial adjacent view can be empty between an SVG transform and a tile response.
    if (scaleAnchor && dynamicColorCfg && layerPrefs.stability && colorScaleMode === "auto") {
      const v = scaleView();
      const check = AtlasMath.stableStops(scaleAnchor, v, scaleAnchor.signature, scaleAnchor.stops, layerPrefs.stability);
      if (check.blend === 0) {
        updateLegendDistBar(null, samples);
        legendFilterTipEl.textContent = "样本较少 · 沿用相邻视野的分档";
        return;
      }
    }
    scaleAnchor = null;
    if (dynamicColorCfg) {
      lastAutoScaleRange = dynamicColorCfg = null;
      lastViewportRangeKey = "";
      refreshLegendUI();
      fastRecolorVisibleMap();
    }
    syncDualSliderDom();
    updateLegendDistBar(null, samples);
    legendFilterTipEl.textContent = "样本较少 · 使用全国色阶";
    return;
  }
  samples.sort((a, b) => a - b);

  const isViewportTight = colorScaleMode === "viewport";
  const qLo = samples.length >= 8 ? (isViewportTight ? 0.04 : 0.06) : 0;
  const qHi = samples.length >= 8 ? (isViewportTight ? 0.96 : 0.94) : 1;
  let lo = sampleQuantileSorted(samples, qLo);
  let hi = sampleQuantileSorted(samples, qHi);
  const minS = minMetricSpan();
  if (hi - lo < minS) {
    const mid = (lo + hi) / 2;
    lo = mid - minS * 0.5;
    hi = mid + minS * 0.5;
  }

  const tier = state.scale >= osmThreshold() && parcelSamples(visibleContentBounds()).length ? "micro" : state.scale >= MAP_ZOOM.streets ? "street" : "dist";
  const metricSig = [metricMode, rentLayout, activeSampleScope(), activeHomeBand(), datedFilter(), offerDays(), timelineActive ? tlIndex + tlMode : "", layerPrefs.estimates, layerPrefs.regional, tier].join(":");
  if (!force && !layerPrefs.stability && tier !== "micro" && colorScaleMode === "auto" && lastAutoScaleRange && lastAutoScaleRange.tier === tier && lastAutoScaleRange.metricSig === metricSig && dynamicColorCfg?._baseRef === base) {
    const prevSpan = Math.max(minS, lastAutoScaleRange.hi - lastAutoScaleRange.lo);
    if (Math.abs(lo - lastAutoScaleRange.lo) < prevSpan * 0.065 && Math.abs(hi - lastAutoScaleRange.hi) < prevSpan * 0.065) {
      updateLegendDistBar(null, samples);
      return;
    }
  }

  const qWeight = isViewportTight ? 0.58 : 0.52;
  let built = buildCustomColorConfig(base, lo, hi, samples, qWeight);
  let stops = tier === "micro" ? AtlasMath.localBreaks(samples) : null;
  if (!isViewportTight && layerPrefs.stability) {
    const precision = ["元/㎡", "元/月"].includes(base.unit) ? 1 : 100;
    const result = AtlasMath.stableStops(force ? null : scaleAnchor, scaleView(), metricSig,
      stops || built.breaks.slice(1, 8), layerPrefs.stability, precision);
    scaleAnchor = result.anchor;
    stops = result.stops;
  } else scaleAnchor = null;
  if (stops) built = withStops(built, base, stops);
  built._baseRef = base;
  const rKey = `${colorScaleMode}:${built.breaks.slice(1, 8).join(",")}:${metricSig}`;
  if (!force && rKey === lastViewportRangeKey) {
    updateLegendDistBar(null, samples);
    if (legendFilterTipEl.textContent.startsWith("样本较少")) legendFilterTipEl.textContent = "沿用相邻视野的分档";
    return;
  }
  lastViewportRangeKey = rKey;
  lastAutoScaleRange = { lo: built.rangeLow, hi: built.rangeHigh, tier, metricSig };
  dynamicColorCfg = built;
  syncDualSliderDom();
  if (legendFilterTipEl) {
    const prefix = isViewportTight ? "局部色阶" : "智能色阶";
    legendFilterTipEl.textContent = `${prefix} · ${fmtScaleTick(built.rangeLow, true)} ~ ${fmtScaleTick(built.rangeHigh, true)}`;
  }
  fastRecolorVisibleMap();
}

function effectiveMetricValue(r) {
  if (!r) return null;
  return timelineActive ? timelineValueForPlace(r) : METRIC_CONFIGS[metricMode].getValue(r);
}

const binIndexFor = AtlasMath.bin;

function fillForPlace(r) {
  const cfg = activeColorConfig();
  const val = effectiveMetricValue(r);
  const col = interpolateColorFromCfg(val, cfg);
  if (!col) return "var(--missing-color)";
  return col;
}

function regionLabelParts(r) {
  const val = effectiveMetricValue(r);
  const amount = Number.isFinite(val) ? (timelineActive && !trendIsLocal(r) ? "≈" : "") +
    activeColorConfig().fmtMap(val) + (!timelineActive && isInherited(r) && metricMode === "resale" ? (r.stat ? " 上级" : " 市均") : "") : "";
  return labelParts(r.label, amount);
}

function mapLabelForPlace(r) {
  return regionLabelParts(r).text;
}

function placeMatchesStreetQuery(r, queryLower) {
  if (!queryLower || !streetPlatesCache || !r.sk) return false;
  const dp = streetPlatesCache.platesByDistrict?.[r.sk];
  if (dp?.plates?.some(p => p.n.toLowerCase().includes(queryLower))) return true;
  const os = streetPlatesCache.officialStreets?.[r.sk];
  if (os?.some(s => s.toLowerCase().includes(queryLower))) return true;
  return false;
}

function regionNameMatches(r, query) {
  const city = r.city.replace(/市$/, "");
  return [r.name, r.alias].some(name => name &&
    `${r.province || ""}${r.city}${name}|${city}${name}`.toLowerCase().includes(query));
}

function placeMatchesActiveFilters(r, queryLower, provVal) {
  if (provVal && (r.province || r.city) !== provVal && r.city !== provVal) return false;
  if (scopeMode === "city" && r.dataLevel !== "city") return false;
  if (scopeMode === "district" && (r.dataLevel === "city" || isInherited(r))) return false;
  if (scopeMode === "fav" && !isFav(r)) return false;
  if (queryLower && !regionNameMatches(r, queryLower) && !placeMatchesStreetQuery(r, queryLower)) return false;
  if (!passesMarketFilters(r)) return false;
  if (activeBin >= 0) {
    const cfg = activeColorConfig();
    if (binIndexFor(effectiveMetricValue(r), cfg) !== activeBin) return false;
  }
  if (rangeFilterDim && colorScaleMode !== "global" && dynamicColorCfg) {
    const v = effectiveMetricValue(r);
    if (v === null || v === undefined || v < dynamicColorCfg.rangeLow || v > dynamicColorCfg.rangeHigh) return false;
  }
  return true;
}

function updateLegendDistBar(sampleList, numbers) {
  if (!legendDistBarEl) return;
  const cfg = activeColorConfig();
  const counts = new Array(cfg.colors.length).fill(0);
  let total = 0;
  if (numbers || !sampleList) {
    const visVals = numbers || collectVisibleMetricSamples();
    for (let i = 0; i < visVals.length; i += 1) {
      const b = binIndexFor(visVals[i], cfg);
      if (b >= 0) { counts[b] += 1; total += 1; }
    }
  }
  if (!total && !numbers && sampleList) {
    const list = sampleList;
    for (let i = 0; i < list.length; i += 1) {
      const b = binIndexFor(effectiveMetricValue(list[i]), cfg);
      if (b >= 0) { counts[b] += 1; total += 1; }
    }
  }
  if (!total) { legendDistBarEl.innerHTML = ""; return; }
  legendDistBarEl.innerHTML = counts.map((c, i) => {
    if (!c) return "";
    const pct = ((c / total) * 100).toFixed(1);
    return '<span class="legendDistSeg" style="width:' + pct + '%;background:' + cfg.colors[i] + '" title="' + cfg.labels[i] + "：" + c + " 个 (" + pct + '%)"></span>';
  }).join("");
}

function refreshLegendUI() {
  const cfg = activeColorConfig();
  const tlSuffix = timelineActive && tlMonths[tlIndex] ? ` · ${tlMonths[tlIndex]}` : "";
  legendTitleEl.textContent = cfg.title + tlSuffix;
  const explainEl = document.getElementById("legendExplain");
  if (explainEl && typeof METRIC_BEGINNER_TIPS !== "undefined") {
    explainEl.textContent = timelineActive
      ? "月度样本可能与当前挂牌口径不同。无独立走势的区县和小区按上级变化折算，空白表示缺样本。"
      : (METRIC_BEGINNER_TIPS[metricMode] || "");
  }
  swatchesEl.innerHTML = cfg.colors.map((c, i) =>
    '<button type="button" class="swatchBtn' + (activeBin === i ? " active" : (activeBin >= 0 ? " muted" : "")) + '" data-bin="' + i + '" style="background:' + c + '" title="点击筛选 ' + cfg.labels[i] + '"></button>'
  ).join("");
  paintScaleTicks(cfg);
  clearBinFilterBtn.style.display = activeBin >= 0 ? "inline" : "none";
  swatchesEl.querySelectorAll(".swatchBtn").forEach(btn => {
    btn.onclick = () => {
      const b = Number(btn.dataset.bin);
      activeBin = activeBin === b ? -1 : b;
      refreshLegendUI();
      recolorAndFilterAll();
    };
  });
  updateLegendDistBar();
  syncDualSliderDom();
}

function recolorMapOnly() {
  lastStreetZoneKey = "";
  places.forEach(r => {
    if (r.el) r.el.setAttribute("fill", fillForPlace(r));
  });
  underlaySealItems.forEach(u => {
    if (u.el) u.el.setAttribute("fill", fillForPlace(u.place));
  });
  scheduleTransform({ forceLabels: true });
}

function recolorAndFilterAll() {
  lastStreetZoneKey = "";
  places.forEach(r => {
    if (r.el) r.el.setAttribute("fill", fillForPlace(r));
  });
  underlaySealItems.forEach(u => {
    if (u.el) u.el.setAttribute("fill", fillForPlace(u.place));
  });
  labelItems.forEach(item => {
    if (!item.isCity && item.place) {
      item.el.textContent = mapLabelForPlace(item.place);
    }
  });
  renderRows(search.value);
  scheduleTransform({ forceLabels: true });
}

function populateProvinceSelect() {
  const provs = [...new Set(regions.map(r => r.province || r.city).filter(Boolean))];
  provFilter.innerHTML = '<option value="">全部省份</option>' + provs.map(p => '<option value="' + escapeHtml(p) + '">' + escapeHtml(p) + "</option>").join("");
}

const medianNum = AtlasMath.median;

function updateKPIs(filteredList, opts = {}) {
  const q = search.value.trim().toLowerCase(), prov = provFilter.value;
  const filtered = (distanceRules.size && fineModeEnabled && state.scale >= osmThreshold()) || q || prov || marketFilterCount || activeBin >= 0 || scopeMode !== "all" ||
    (rangeFilterDim && dynamicColorCfg && colorScaleMode !== "global");
  const vb = visibleContentBounds();
  const close = kpiViewportLinked && fineModeEnabled && state.scale >= osmThreshold();
  const local = close ? parcelSamples(vb) : [];
  const cfg = activeColorConfig();
  const fmtMedian = v => {
    if (!Number.isFinite(v)) return "—";
    if (cfg.unit === "元/㎡") return fmt(Math.round(v)) + " 元";
    if (cfg.unit === "元/月") return "¥" + fmt(Math.round(v));
    return cfg.fmtMap(v);
  };
  const medianName = cfg.unit === "元/㎡" ? "中位单价" : cfg.unit === "元/月" ? "中位月租" : cfg.short + "中位数";
  const labels = document.querySelectorAll("#kpiStrip .kpiLabel");
  function display(title, names, values) {
    kpiScopeTitleEl.textContent = title;
    toggleKpiViewportBtn.textContent = kpiViewportLinked ? "随地图更新" : "锁定全国";
    toggleKpiViewportBtn.setAttribute("aria-pressed", String(kpiViewportLinked));
    const ids = ["kpiMedian", "kpiYield", "kpiPti", "kpiCount"];
    ids.forEach((id, i) => {
      labels[i].textContent = names[i];
      document.getElementById(id).textContent = values[i];
    });
  }

  if ((local.length || (close && (distanceRules.size || sampleFilterOn()) && (timelineActive ? tlMode !== "cumChg" :
      ["resale", "newPrice", "estRent"].includes(metricMode)))) && scopeMode !== "city") {
    let regional = 0, estimates = 0;
    const nums = [];
    for (const s of local) {
      if (filtered && !matchesParcel(s, q, prov)) continue;
      const value = parcelMetric(s.price, s.dist, s.yieldHint, s.market);
      if (!Number.isFinite(value)) continue;
      nums.push(value);
      if (s.estimated) estimates++;
      if (s.regional) regional++;
    }
    const context = timelineActive ? "折算 · " + (tlMonths[tlIndex] || "") : metricMode === "resale" ? "" : listedRent() ? rentCaption() : rentMap() ? RENT_LAYOUTS[rentLayout].short + "月租参考" : "推算";
    display((filtered ? "筛选后" : osmPartial || osmUnavailable ? "已加载" : "视野内") + " · 小区" + context + (regional ? "（含 " + fmt(regional) + " 个区域参考）" : ""),
      [medianName, roomMap() ? "单间挂牌" : rentMap() ? "整租挂牌" : "小区样本", regional ? "估算与沿用" : "周边估算", "合计"],
      [fmtMedian(medianNum(nums)), fmt(nums.length - estimates), fmt(estimates), fmt(nums.length)]);
    if (!opts.skipDistBar) updateLegendDistBar(null, nums);
    return;
  }
  let sample, title;
  if (filtered) {
    sample = filteredList ?? lastRowFiltered;
    title = "筛选结果 · 区域";
  } else if (kpiViewportLinked && state.scale >= 2.4) {
    sample = visibleRegions(vb);
    title = "视野内 · 区域";
    if (!sample.length) {
      const point = svgToContent(svgCenterPoint());
      const r = nearestRegionAtContentPt(point.x, point.y);
      const geo = r && getDistrictGeoCache(r);
      if (geo?.rings && pointInRings2D(point.x, point.y, geo.rings)) {
        sample = [r];
        title = "中心点所在区域";
      }
    }
  } else {
    sample = regions;
    title = "全国 · 城市";
  }
  const hasParents = sample.some(isInherited);
  sample = regionalObservations(sample);
  if (hasParents && sample.length) title += isInherited(sample[0]) ? " · 上级参考已合并" : " · 不含沿用价";
  const values = sample.map(effectiveMetricValue).filter(Number.isFinite).sort((a, b) => a - b);
  if (timelineActive) title += " · " + (tlMonths[tlIndex] || "");
  if (!timelineActive && ["resale", "newPrice"].includes(metricMode)) {
    const y = medianNum(sample.map(r => r.rentYield));
    const pti = medianNum(sample.map(r => r.priceToIncome));
    display(title, [medianName, "中位租金回报", "中位收入比", "有价区域"],
      [fmtMedian(medianNum(values)), y === null ? "—" : y.toFixed(2) + "%", pti === null ? "—" : pti.toFixed(1) + " 年", fmt(values.length)]);
  } else {
    display(title, [medianName, "下四分位", "上四分位", "有效区域"],
      [fmtMedian(AtlasMath.quantile(values, .5)), fmtMedian(AtlasMath.quantile(values, .25)),
        fmtMedian(AtlasMath.quantile(values, .75)), fmt(values.length)]);
  }
  if (!opts.skipDistBar) updateLegendDistBar(sample);
}
