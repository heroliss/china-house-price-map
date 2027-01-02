// Viewport rendering, layer mounting, map navigation and selection.
// Pixel length varies with latitude on a Mercator map. Measure at the viewport
// center and round down to a readable interval without rounding the bar width.
function updateGroundScale() {
  const bar = document.getElementById("mapScale");
  const center = svgToContent(svgCenterPoint());
  const { scale, rect } = viewMetrics();
  const maxPx = rect.width < 540 ? 52 : rect.width <= 620 ? 64 : 82;
  const [lon, lat] = svgToLonLat(center.x, center.y);
  const dx = maxPx / (scale * state.scale);
  const metres = 1000 * haversineKm(lon, lat, svgToLonLat(center.x + dx, center.y)[0], lat);
  bar.hidden = !Number.isFinite(metres) || metres < 1;
  if (bar.hidden) return;
  const base = 10 ** Math.floor(Math.log10(metres));
  const value = base * (metres >= 5 * base ? 5 : metres >= 2 * base ? 2 : 1);
  bar.style.setProperty("--scale-length", (maxPx * value / metres).toFixed(2) + "px");
  const label = value >= 1000 ? (value / 1000) + " km" : value + " m";
  const text = document.getElementById("scaleLength");
  if (text.textContent !== label) text.textContent = label;
}

function updateScaleBadge() {
  updateGroundScale();
  let text = "城市";
  if (fineModeEnabled && state.scale >= MAP_ZOOM.districts) text = "区县";
  if (fineModeEnabled && state.scale >= MAP_ZOOM.streets) text = "板块示意";
  const micro = fineModeEnabled && state.scale >= osmThreshold();
  const { compounds, pins, outlines } = visibleParcels();
  if (micro) {
    const samples = (rentMap() ? 0 : pins.length) + compounds.filter(homeIsSample).length;
    const estimates = compounds.length + pins.length - samples;
    const filtered = distanceRules.size || marketFilterCount || activeBin >= 0 || provFilter.value ||
      search.value.trim() || scopeMode !== "all" || (rangeFilterDim && dynamicColorCfg && colorScaleMode !== "global");
    const prefix = osmPartial || osmUnavailable || marketOffline() ? "部分 · " : filtered ? "筛选前 · " :
      rentMap() ? "整租 · " : timelineActive || metricMode !== "resale" ? "二手底数 · " : "";
    if (marketBusy()) text = "正在核对小区样本";
    else if (samples || estimates) text = prefix + "样本 " + samples + (estimates ? " · ≈ 估算 " + estimates : "");
    else if (sampleFilterOn()) text = marketOffline() ? "部分样本未加载" : "该条件下暂无样本";
    else if (estatesInView.length) text = "公开记录 " + estatesInView.length + " · 单独统计";
    else if (osmLoading || microCellLoading.size || contextView.pending) text = "正在加载小区";
    else if (osmUnavailable) text = "小区加载失败 · 稍后重试";
    else if (osmPartial || contextView.partial || contextView.failed || contextView.incomplete) text = "部分已加载 · 放大查看";
    else {
      const view = visibleContentBounds();
      let count = outlines;
      for (const { cPt: p } of visibleContext.values()) {
        if (p.x >= view.minX && p.x <= view.maxX && p.y >= view.minY && p.y <= view.maxY) count++;
      }
      if (!layerPrefs.estimates) text = "此处暂无直接样本";
      else if (count) text = "轮廓 " + count + " · 暂无可比价";
      else text = layerPrefs.outlines ? "未收录住宅轮廓" : "暂无可比价";
    }
  }
  if (loadingDetailSources.size > 0) text = "正在加载区县";
  const status = document.getElementById("scaleStatus");
  if (status.textContent !== text) status.textContent = text;
  const hint = micro ? "视野内已加载的二手样本和估算（含区域参考）。轮廓按地块和楼栋计，公开记录按屋苑或大厦计，均以代表点为准。筛选后及当前指标的有效数量见列表。" : "";
  if (status.title !== hint) status.title = hint;
  status.classList.toggle("mobileSummary", micro && !(osmLoading || osmPartial || osmUnavailable || loadingDetailSources.size) && !!compounds.length);
  scaleBadge.title = micro && (osmPartial || osmUnavailable) ? "仅统计已加载的小区。放大地图可补充当前位置附近的数据。" : "";
  document.getElementById("osmCredit").hidden = !micro && !(fineModeEnabled && state.scale >= MAP_ZOOM.streets) && !coveredProvinces.has("广东");
  document.getElementById("scsInset").classList.toggle("zoomHidden", state.scale > 2.1 && !scsFocused);
}

function haversineKm(lon1, lat1, lon2, lat2) {
  const toRad = d => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1), dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function renderCommuteOverlay(hoverSvgPt = null) {
  if (!commuteRingLayer) return;
  if (!commuteActive || !commuteAnchor) {
    if (commuteRingLayer.innerHTML) commuteRingLayer.innerHTML = "";
    if (commuteOriginLayer && commuteOriginLayer.innerHTML) commuteOriginLayer.innerHTML = "";
    return;
  }
  const { lon, lat, x, y, name } = commuteAnchor;
  const inv = getLabelSMul("poi", { kind: "rail" }) / state.scale;
  const tier = typeof getActiveCommuteTier === "function" ? getActiveCommuteTier() : { key: "metro", rings: [50, 30, 15] };
  if (typeof syncCommuteTitleBadge === "function") syncCommuteTitleBadge(tier);
  const panelKey = commutePanelKey(tier);
  if (lastResolvedCommuteTierKey !== panelKey) {
    lastResolvedCommuteTierKey = panelKey;
    clearTimeout(renderCommuteOverlay._panelTimer);
    renderCommuteOverlay._panelTimer = setTimeout(() => updateCommutePanel(), 90);
  }
  const pEast = projectLonLat(lon + 1 / (111.32 * Math.max(0.2, Math.cos((lat * Math.PI) / 180))), lat);
  const pNorth = projectLonLat(lon, lat + 1 / 111.12);
  const ux = Math.abs(pEast.x - x), uy = Math.abs(pNorth.y - y);

  let html = tier.rings.map(km => {
    const rx = (ux * km).toFixed(3), ry = (uy * km).toFixed(3), ly = (y - uy * km).toFixed(3);
    const ringLbl = km < 1 ? `${Math.round(km * 1000)}m` : `${km}km`;
    return '<ellipse class="commuteRing" cx="' + x.toFixed(3) + '" cy="' + y.toFixed(3) + '" rx="' + rx + '" ry="' + ry + '"></ellipse>' +
      '<text class="commuteRingLabel" x="' + x.toFixed(3) + '" y="' + ly + '" text-anchor="middle" transform="translate(' + x.toFixed(3) + " " + ly + ") scale(" + inv.toFixed(6) + ") translate(" + (-x).toFixed(3) + " " + (-Number(ly)).toFixed(3) + ')">' + ringLbl + "</text>";
  }).join("");

  if (hoverSvgPt) {
    const [hLon, hLat] = svgToLonLat(hoverSvgPt.x, hoverSvgPt.y);
    const distKm = haversineKm(lon, lat, hLon, hLat);
    if (distKm >= 0.03 && distKm <= 1200) {
      const mx = (x + hoverSvgPt.x) / 2, my = (y + hoverSvgPt.y) / 2;
      const txt = distKm < 1 ? `${Math.round(distKm * 1000)} m` : (distKm < 10 ? `${distKm.toFixed(2)} km` : `${distKm.toFixed(1)} km`);
      const bw = Math.ceil((typeof measureSvgTextPx === "function" ? measureSvgTextPx(txt, 11.5, 800) : txt.length * 8) + 16);
      html += '<line class="rulerLine" x1="' + x.toFixed(3) + '" y1="' + y.toFixed(3) + '" x2="' + hoverSvgPt.x.toFixed(3) + '" y2="' + hoverSvgPt.y.toFixed(3) + '"></line>' +
        '<g transform="translate(' + mx.toFixed(3) + " " + my.toFixed(3) + ") scale(" + inv.toFixed(6) + ')"><rect x="' + (-bw / 2).toFixed(1) + '" y="-9.5" width="' + bw + '" height="19" rx="9.5" fill="var(--ink)" opacity="0.92"></rect><text class="rulerBadge" x="0" y="4" text-anchor="middle">' + txt + "</text></g>";
    }
  }
  commuteRingLayer.innerHTML = html;

  if (commuteOriginLayer) {
    const shortOrigin = typeof formatSmartBadgeName === "function" ? formatSmartBadgeName(name || "起点", 22) : String(name || "起点").slice(0, 22);
    const tagTxt = `起点·${shortOrigin} (可拖)`;
    const tagW = Math.ceil((typeof measureSvgTextPx === "function" ? measureSvgTextPx(tagTxt, 11, 800) : tagTxt.length * 10) + 18);
    commuteOriginLayer.innerHTML =
      '<g class="commuteOriginPin" transform="translate(' + x.toFixed(3) + " " + y.toFixed(3) + ") scale(" + inv.toFixed(6) + ')">' +
        '<circle cx="0" cy="0" r="14" fill="var(--brand)" opacity="0.22"></circle>' +
        '<circle cx="0" cy="0" r="7.5" fill="var(--brand)" stroke="#ffffff" stroke-width="2.2"></circle>' +
        '<circle cx="0" cy="0" r="2.6" fill="#ffffff"></circle>' +
        '<rect x="' + (-tagW / 2).toFixed(1) + '" y="-30" width="' + tagW + '" height="19" rx="9.5" fill="#0f222d" stroke="#38bdf8" stroke-width="1.3"></rect>' +
        '<text x="0" y="-16.8" text-anchor="middle" font-size="11" font-weight="800" fill="#ffffff" pointer-events="none">' + escapeHtml(tagTxt) + "</text>" +
      "</g>";
  }
}

function applyTransform(options = {}) {
  clampPan();
  mapViewport.setAttribute("transform", "translate(" + state.x + " " + state.y + ") scale(" + state.scale + ")");
  syncSiteMarkers();
  if (options.deferHeavy) {
    if (commuteActive) renderCommuteOverlay();
    if (tilesVisible && !tileUpdateTimer) {
      tileUpdateTimer = setTimeout(() => { tileUpdateTimer = 0; updateTiles(); }, 120);
    }
    return;
  }
  settledOsmFrame = currentOsmFrame();
  updateDetailVisibility();
  if (!options.skipLoadDetails) maybeLoadDetails();
  renderStreetSubRegions();
  if (typeof updateNavBreadcrumb === "function") updateNavBreadcrumb();
  refreshAllMapLabelsOnly();
  updateEffectiveLayerOpacities();
  updateViewportAdaptiveScale(false);
  applyMicroLayerFilterDimming();
  if (typeof scheduleViewportCommunityHydration === "function") scheduleViewportCommunityHydration();
  if (typeof scheduleViewportMicroArea === "function") scheduleViewportMicroArea();
  if (!commuteActive) renderCommuteOverlay();
  updateScaleBadge();
  renderLocalDirectory();
  if (kpiViewportLinked) updateKPIs(null, { skipDistBar: colorScaleMode !== "global" });
  if (tilesVisible || lastTileKey) requestTileUpdate(!!options.immediateTiles);
}

function scheduleTransform(options = {}) {
  renderForceLabels = renderForceLabels || !!options.forceLabels;
  renderImmediateTiles = renderImmediateTiles || !!options.immediateTiles;
  renderDeferHeavy = renderDeferHeavy || !!options.deferHeavy;
  if (renderFrame) return;
  renderFrame = requestAnimationFrame(() => {
    renderFrame = 0;
    const forceLabels = renderForceLabels, immediateTiles = renderImmediateTiles, deferHeavy = renderDeferHeavy && !renderForceLabels && !renderImmediateTiles;
    renderForceLabels = false; renderImmediateTiles = false; renderDeferHeavy = false;
    applyTransform({ forceLabels, immediateTiles, deferHeavy });
  });
}
function setMoving(active) { mapShell.classList.toggle("isMoving", !!active); }
function finishViewportMove() { if (viewportSettleTimer) { clearTimeout(viewportSettleTimer); viewportSettleTimer = 0; } setMoving(false); scheduleTransform({ forceLabels: true, immediateTiles: true }); }
function queueViewportSettle(delay = 130) { setMoving(true); if (viewportSettleTimer) clearTimeout(viewportSettleTimer); viewportSettleTimer = setTimeout(() => { viewportSettleTimer = 0; finishViewportMove(); }, delay); }

function zoom(factor, clientX, clientY) {
  document.getElementById("presetSelect").value = "";
  const rect = svg.getBoundingClientRect(), anchor = clientToSvg(clientX ?? (rect.left + rect.width / 2), clientY ?? (rect.top + rect.height / 2));
  const content = svgToContent(anchor), nextScale = Math.max(minScale, Math.min(maxScale, state.scale * factor));
  state.x = anchor.x - content.x * nextScale;
  state.y = anchor.y - content.y * nextScale;
  state.scale = nextScale;
  scheduleTransform({ deferHeavy: true });
  queueViewportSettle(115);
}
function cancelMoveAnimation() { moveAnimationToken += 1; }
function animateToState(target, duration = 560) {
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  if (reduced) {
    state.scale = target.scale; state.x = target.x; state.y = target.y;
    finishViewportMove();
    return;
  }
  const token = ++moveAnimationToken, start = { scale: state.scale, x: state.x, y: state.y }, startTime = performance.now();
  const ease = t => 1 - Math.pow(1 - t, 3);
  setMoving(true);
  function step(now) {
    if (token !== moveAnimationToken) return;
    const p = Math.min(1, (now - startTime) / duration), e = ease(p);
    state.scale = start.scale + (target.scale - start.scale) * e;
    state.x = start.x + (target.x - start.x) * e;
    state.y = start.y + (target.y - start.y) * e;
    scheduleTransform({ deferHeavy: p < 1 });
    if (p < 1) requestAnimationFrame(step);
    else { state.scale = target.scale; state.x = target.x; state.y = target.y; finishViewportMove(); }
  }
  requestAnimationFrame(step);
}
function animateFocusContentPoint(x, y, scale) {
  document.getElementById("presetSelect").value = "";
  const center = svgCenterPoint(), targetScale = Math.max(minScale, Math.min(maxScale, scale));
  animateToState({ scale: targetScale, x: center.x - x * targetScale, y: center.y - y * targetScale });
}
function fitAreaBounds(b, maxZoom = 28) {
  const m = viewMetrics();
  const h = Math.max(120, m.rect.height - 118), w = Math.max(120, m.rect.width - 56);
  const scale = clampValue(Math.min(w / (b.maxX - b.minX), h / (b.maxY - b.minY)) / m.scale, minScale, maxZoom);
  const center = clientToSvg(m.rect.left + m.rect.width / 2, m.rect.top + 24 + h / 2);
  document.getElementById("presetSelect").value = "";
  animateToState({ scale, x: center.x - (b.minX + b.maxX) / 2 * scale, y: center.y - (b.minY + b.maxY) / 2 * scale });
}
function focusLonLat(lon, lat, scale, animate = true, anchor) {
  if (!AtlasGeo.validPoint(lon, lat) || !Number.isFinite(scale)) return;
  const preset = viewPresets.find(p => p.center[0] === lon && p.center[1] === lat && p.scale === scale);
  document.getElementById("presetSelect").value = preset?.id || "";
  const p = projectLonLat(lon, lat);
  const center = anchor || svgCenterPoint(), targetScale = Math.max(minScale, Math.min(maxScale, scale));
  const target = { scale: targetScale, x: center.x - p.x * targetScale, y: center.y - p.y * targetScale };
  if (animate) animateToState(target);
  else { state = target; applyTransform({ forceLabels: true, immediateTiles: true }); }
}

function pathDataOf(r) { return r ? (r.d || r.el?.getAttribute("d") || "") : ""; }
function setHighlightPath(el, r) { const d = pathDataOf(r); if (d) el.setAttribute("d", d); else el.removeAttribute("d"); }
function setHoverHighlight(r) {
  const nextId = (!r || r.id === activeId) ? "" : r.id;
  if (nextId === currentHoverId) return;
  currentHoverId = nextId;
  setHighlightPath(hoverHighlight, nextId ? r : null);
}
function setSubHoverHighlight(pathD, clipId = "", kind = "zone") {
  if (!hoverSubHighlight || !hoverSubHighlightGroup) return;
  const nextKind = pathD ? kind : "";
  const nextKey = pathD ? `${nextKind}:${clipId}:${pathD.slice(0, 48)}:${pathD.length}` : "";
  if (nextKey === currentSubHoverKey) return;
  currentSubHoverKey = nextKey;
  currentSubHoverKind = nextKind;
  hoverSubHighlight.classList.toggle("parcelHover", nextKind === "parcel");
  if (!pathD) {
    hoverSubHighlight.removeAttribute("d");
    hoverSubHighlightGroup.removeAttribute("clip-path");
    return;
  }
  if (clipId) hoverSubHighlightGroup.setAttribute("clip-path", `url(#${clipId})`);
  else hoverSubHighlightGroup.removeAttribute("clip-path");
  hoverSubHighlight.setAttribute("d", pathD);
}
function setSelectedHighlight(r) { setHighlightPath(selectedHighlight, r); setHighlightPath(selectedPulse, r); }

function scheduleHoverRender(event, jobFn) {
  if (pickingSite || lastPointerType === "touch" || dragging || mapShell.classList.contains("isMoving")) return;
  pendingHoverJob = jobFn;
  if (hoverRafId) return;
  hoverRafId = requestAnimationFrame(() => {
    hoverRafId = 0;
    const fn = pendingHoverJob;
    pendingHoverJob = null;
    if (fn && !dragging && !mapShell.classList.contains("isMoving")) fn();
  });
}

function bindRegionElement(el) {
  const r = placeById.get(el.id);
  if (!r) return;
  el.addEventListener("mousemove", event => {
    scheduleHoverRender(event, () => { setHoverHighlight(r); showTip(event, r); });
  });
  el.addEventListener("mouseleave", () => { setHoverHighlight(null); hideTip(); });
}

function setDatasetBounds(el, source) {
  el.dataset.minScale = String(source.minScale || 2.8);
  if (source.prov) el.dataset.prov = source.prov;
  if (source.bounds) {
    el.dataset.minX = source.bounds.minX; el.dataset.minY = source.bounds.minY;
    el.dataset.maxX = source.bounds.maxX; el.dataset.maxY = source.bounds.maxY;
  }
}

function addDetailDataset(source, payload) {
  if (document.getElementById("detail-" + source.id)) return;
  const group = document.createElementNS("http://www.w3.org/2000/svg", "g");
  group.id = "detail-" + source.id;
  group.classList.add("detailDataset");
  group.dataset.isProvinceLayer = "1";
  setDatasetBounds(group, source);
  group.innerHTML = "<g>" + payload.regions.map(r =>
    '<path id="' + r.id + '" class="region detailRegion' + (r.underlaySeal ? " underlaySeal" : (isInherited(r) ? " inheritedRegion" : "")) + '" fill-rule="evenodd" d="' + r.d + '" fill="' + fillForPlace(r) + '"></path>'
  ).join("") + "</g>";
  detailLayer.appendChild(group);

  const boundary = document.createElementNS("http://www.w3.org/2000/svg", "g");
  boundary.id = "detail-boundary-" + source.id;
  boundary.classList.add("detailDataset");
  setDatasetBounds(boundary, source);
  boundary.innerHTML = payload.outlines.map(r => '<path class="cityBoundary" d="' + r.d + '"></path>').join("");
  detailBoundaries.appendChild(boundary);

  const labels = document.createElementNS("http://www.w3.org/2000/svg", "g");
  labels.id = "detail-label-" + source.id;
  labels.classList.add("detailDataset");
  setDatasetBounds(labels, source);
  labels.innerHTML = payload.regions.filter(r => r.price && !r.underlaySeal).map(r =>
    '<text class="detailLabel" data-id="' + r.id + '" x="' + r.cx + '" y="' + r.cy + '" data-min-scale="' + Math.max(r.labelMinScale, source.labelScale || 4.4) + '" text-anchor="middle">' + escapeHtml(mapLabelForPlace(r)) + "</text>"
  ).join("");
  dynamicLabels.appendChild(labels);

  detailDatasetEls.push(group, boundary, labels);
  payload.regions.forEach(r => {
    r.el = document.getElementById(r.id);
    delete r.d; // Free path string memory once mounted in DOM
    if (r.underlaySeal) {
      underlaySealItems.push({ el: r.el, place: r });
      return;
    }
    r.isDetail = true;
    places.push(r);
    placeById.set(r.id, r);
    if (r.el) {
      bindRegionElement(r.el);
      regionEls.push(r.el);
    }
  });

  Array.from(labels.querySelectorAll(".detailLabel")).forEach(el => {
    const place = placeById.get(el.dataset.id);
    labelItems.push({
      el,
      place,
      isCity: false,
      isDetail: true,
      x: Number(el.getAttribute("x")),
      y: Number(el.getAttribute("y")),
      minScale: Number(el.dataset.minScale || 4.4),
      priority: (place?.price || 0) * (isInherited(place) ? 0.4 : 1.2),
    });
  });

  group.classList.add("hidden");
  boundary.classList.add("hidden");
  labels.classList.add("hidden");
  scheduleDatasetPaint();
}

let detailPaintFrame = 0;
function scheduleDatasetPaint() {
  if (detailPaintFrame) return;
  detailPaintFrame = requestAnimationFrame(() => {
    detailPaintFrame = 0;
    renderRows(search.value, true);
    if (!mapShell.classList.contains("isMoving")) scheduleTransform({ forceLabels: true });
  });
}

function loadDetailSource(source) {
  if (!source || loadedDetailSources.has(source.id)) return Promise.resolve(true);
  if (loadingDetailSources.has(source.id)) return loadingDetailSources.get(source.id);
  const promise = loadAsset(source.url, j => Array.isArray(j?.regions) && j.regions.length && Array.isArray(j.outlines))
    .then(payload => {
      if (!payload) return false;
      addDetailDataset(source, payload);
      loadedDetailSources.add(source.id);
      return true;
    })
    .finally(() => {
      loadingDetailSources.delete(source.id);
      updateScaleBadge();
      if (!mapShell.classList.contains("isMoving")) maybeLoadDetails();
    });
  loadingDetailSources.set(source.id, promise);
  updateScaleBadge();
  return promise;
}

function expandedBounds(bounds, ratio = 0.35) {
  const w = bounds.maxX - bounds.minX, h = bounds.maxY - bounds.minY;
  return { minX: bounds.minX - w * ratio, minY: bounds.minY - h * ratio, maxX: bounds.maxX + w * ratio, maxY: bounds.maxY + h * ratio };
}
function datasetVisible(el, bounds) {
  if (!fineModeEnabled) return false;
  if (state.scale < Number(el.dataset.minScale || 2.8)) return false;
  if (!el.dataset.minX) return true;
  const sourceBounds = { minX: Number(el.dataset.minX), minY: Number(el.dataset.minY), maxX: Number(el.dataset.maxX), maxY: Number(el.dataset.maxY) };
  return intersects(expandedBounds(bounds, 0.25), sourceBounds);
}
function updateDetailVisibility() {
  const bounds = visibleContentBounds();
  const nextCovered = new Set();
  detailDatasetEls.forEach(el => {
    const vis = datasetVisible(el, bounds);
    el.classList.toggle("hidden", !vis);
    if (vis && el.dataset.isProvinceLayer && el.dataset.prov) nextCovered.add(el.dataset.prov);
  });
  // Hide coarse base-layer polygons for provinces covered by active detail layers so zero border doubling occurs
  for (const [prov, pathEls] of basePathsByProv.entries()) {
    const shouldHide = nextCovered.has(prov);
    if (shouldHide !== coveredProvinces.has(prov)) {
      for (let i = 0; i < pathEls.length; i += 1) pathEls[i].classList.toggle("coveredByDetail", shouldHide);
    }
  }
  coveredProvinces = nextCovered;
}
function sourceDistance(source, bounds) {
  if (!source.bounds) return 0;
  const cx = (bounds.minX + bounds.maxX) / 2, cy = (bounds.minY + bounds.maxY) / 2;
  const sx = (source.bounds.minX + source.bounds.maxX) / 2, sy = (source.bounds.minY + source.bounds.maxY) / 2;
  return Math.hypot(cx - sx, cy - sy);
}
function maybeLoadDetails() {
  if (!fineModeEnabled || !detailSources.length) return;
  const bounds = visibleContentBounds();
  detailSources
    .filter(source => !loadedDetailSources.has(source.id) && !loadingDetailSources.has(source.id) && !assetPaused(source.url) && state.scale >= source.minScale && (!source.bounds || intersects(expandedBounds(bounds, 0.14), source.bounds)))
    .sort((a, b) => sourceDistance(a, bounds) - sourceDistance(b, bounds))
    .slice(0, Math.max(0, maxDetailLoadsPerPass - loadingDetailSources.size))
    .forEach(loadDetailSource);
}

function applyPreset(id, animate = true) {
  const preset = viewPresets.find(item => item.id === id);
  if (!preset) return;
  document.getElementById("presetSelect").value = id;
  if (id === "national") { fitNationalView(animate); return; }
  focusLonLat(preset.center[0], preset.center[1], preset.scale || 4.5, animate);
}

function updateCommutePanel() {
  if (comparisonVisible()) renderHomeComparison();
  if (typeof updateCommutePanelMultiScale === "function") {
    updateCommutePanelMultiScale();
  }
}

function setCommuteAnchorFromRegion(r) {
  if (!r) return;
  const [lon, lat] = svgToLonLat(r.cx, r.cy);
  commuteAnchor = {
    id: r.id,
    lon,
    lat,
    x: r.cx,
    y: r.cy,
    prov: r.province,
    name: r.city === r.name ? r.name : `${r.city.replace(/市$/, "")} ${r.name}`,
    price: r.price,
    rentYield: typeof effectiveRentYield === "function" ? effectiveRentYield(r) : r.rentYield,
    custom: false,
  };
  renderCommuteOverlay();
  updateCommutePanel();
}

function selectRegion(id, center = false, preservePlate = false) {
  navigationRequest++;
  invalidateCommunityRequest();
  directoryPanel.hidden = true;
  if (!preservePlate || activeId !== id) {
    if (!preservePlate || selectedPlateInfo?.distId !== id) selectedPlateInfo = null;
    selectedCommunityDetail = selectedMicroCompound = null;
    activePlateCommunities = [];
    activePlateSlug = "";
  }
  if (id) inspectorToTop();
  activeId = id;
  hideTip();
  const prevRow = rows.querySelector(".row.active");
  if (prevRow && prevRow.dataset.id !== id) prevRow.classList.remove("active");
  const nextRow = id ? rows.querySelector(`.row[data-id="${id}"]`) : null;
  if (nextRow) nextRow.classList.add("active");
  const r = placeById.get(id);
  if (!r) { renderEmptyDossier(); return; }
  setSelectedHighlight(r);
  setHoverHighlight(null);
  updateEffectiveLayerOpacities();
  renderDossier(r);
  if (commuteActive && !commuteAnchor) setCommuteAnchorFromRegion(r);
  if (center) {
    const bounds = getDistrictGeoCache(r)?.bbox;
    const maxZoom = r.dataLevel === "city" ? 28 : 140;
    if (bounds?.maxX > bounds?.minX && bounds.maxY > bounds.minY) fitAreaBounds(bounds, maxZoom);
    else animateFocusContentPoint(r.cx, r.cy, r.dataLevel === "city" ? 11 : 44);
  } else {
    scheduleTransform({ forceLabels: true });
  }
}

function selectStreetPlate(distId, plateIdx, fly = false) {
  const r = placeById.get(distId);
  if (!r || !streetPlatesCache) return;
  const dp = streetPlatesCache.platesByDistrict?.[r.sk];
  const pl = dp?.plates?.[plateIdx];
  if (!pl) return;
  fineModeEnabled = true;
  selectedCommunityDetail = selectedMicroCompound = null;
  selectedPlateInfo = { distId, pIdx: plateIdx, n: pl.n, u: pl.u, code: dp.code, p: pl.p, m: pl.m, period: pl.period, at: pl.at };
  selectRegion(distId, false, true);
  if (fly) {
    const sub = getDistrictSubItems(r);
    const anchor = sub && computeStreetSeedsForDistrict(r, sub)?.[plateIdx];
    animateFocusContentPoint(anchor?.lx ?? r.cx, anchor?.ly ?? r.cy, anchor?.isReal ? 160 : 55);
    if (!anchor?.isReal) showToast("该板块缺少定位信息，已显示所属区县");
  }
}

async function lookupDistrict(sk, city) {
  let dist = places.find(r => r.sk === sk);
  if (dist) return dist;
  const src = detailSources.find(s => s.prov === cityForSearch(city)?.province);
  if (!src) return null;
  await loadDetailSource(src);
  return places.find(r => r.sk === sk) || null;
}

async function flyToPlateHit(hit) {
  if (!hit) return;
  const token = ++navigationRequest;
  fineModeEnabled = true;
  const [dist] = await Promise.all([lookupDistrict(hit.sk, hit.city), ensureStreetPlaces(), ensureMetroLoaded()]);
  if (token !== navigationRequest) return;
  if (!dist) { showToast("未找到对应区县，请稍后重试"); return; }
  selectStreetPlate(dist.id, hit.pIdx, true);
  if (window.innerWidth <= 900) mapShell.scrollIntoView({ block: "start" });
}

function locateRegion(id) {
  const r = placeById.get(id);
  if (!r) return;
  selectRegion(id, true);
  if (window.innerWidth <= 900) mapShell.scrollIntoView({ block: "start" });
}
