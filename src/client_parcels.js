// Residential shapes, price evidence, POIs and parcel labels.
function getViewportLabelFactor() {
  const rect = typeof viewMetrics === "function" ? viewMetrics().rect : null;
  if (!rect || !rect.width || !rect.height) return 1;
  return Math.max(.36, Math.min(1.6, Math.sqrt(rect.width * rect.height / (1100 * 800))));
}

function getEffectiveLabelBudgetFactor() {
  return typeof getLabelDensityBudgetFactor === "function" ? getLabelDensityBudgetFactor() : getViewportLabelFactor();
}

// Render Community Pins onto #communityPinLayer across ALL visible hydrated plates/districts
function renderCommunityPins(sharedBoxes = null) {
  if (!communityPinLayer) return;
  renderedCommPinsByKey.clear();
  lastParcelView = null;
  visibleCommunityPins.clear();
  if (!fineModeEnabled || state.scale < MAP_ZOOM.streets) {
    if (communityPinLayer.innerHTML) communityPinLayer.innerHTML = "";
    return;
  }
  const vb = visibleContentBounds();
  const candMap = new Map();
  const showPassivePins = state.scale >= osmThreshold();

  const addCand = (det, item, extra = {}) => {
    if (!det?.lng || !det?.lat || det.isXf || item?.isXf) return;
    const key = communityKey({ c: det.c || item?.c || "", id: det.id || item?.id || "" });
    if (!key || key === ":") return;
    const pt = det._pt || (det._pt = projectLonLat(det.lng, det.lat));
    if (pt.x < vb.minX || pt.x > vb.maxX || pt.y < vb.minY || pt.y > vb.maxY) return;
    const existing = candMap.get(key);
    if (existing && existing.priority >= (extra.priority || 1)) return;
    candMap.set(key, {
      ...det,
      id: String(det.id || item?.id || ""),
      c: String(det.c || item?.c || ""),
      name: det.name || item?.n || "",
      price: item?.p || det.price || det.rawPrice || null,
      rawSample: item?.rp || det.rawSample || det.rawPrice || null,
      mom: item?.m || det.mom || "",
      pt,
      key,
      isSelected: Boolean(extra.isSelected),
      distId: extra.distId || "",
      plateIdx: extra.plateIdx ?? -1,
      plateName: extra.plateName || det.plateName || "",
      priority: extra.priority || 1,
    });
  };

  if (selectedCommunityDetail?.lng && selectedCommunityDetail?.lat) {
    addCand(selectedCommunityDetail, null, { isSelected: true, priority: 100, distId: activeId || "", plateName: selectedCommunityDetail.plateName || selectedPlateInfo?.n || "" });
  }
  if (showPassivePins) {
    for (let i = 0; i < activePlateCommunities.length; i += 1) {
      const it = activePlateCommunities[i];
      const cached = knownDetail(it);
      if (cached?.lng && cached?.lat) {
        addCand(cached, it, { priority: 60 - i, distId: activeId || "", plateName: selectedPlateInfo?.n || "" });
      }
    }
    for (const [, rec] of plateCommunitiesMemory.entries()) {
      for (let i = 0; i < (rec.items?.length || 0); i += 1) {
        const it = rec.items[i];
        const cached = knownDetail(it);
        if (cached?.lng && cached?.lat) {
          addCand(cached, it, { priority: 30 - i, distId: rec.distId || "", plateIdx: rec.plateIdx ?? -1, plateName: rec.plateName || "" });
        }
      }
    }
    for (const [, entry] of Object.entries(xqBrowserCache.details || {})) {
      const det = isFresh(entry) ? entry.detail : null;
      if (det?.lng && det?.lat) addCand(det, null, { priority: 10 });
    }
    for (const shard of cityShardCache.values()) {
      if (!shard?.details) continue;
      for (const det of Object.values(shard.details)) {
        if (det?.lng && det?.lat) addCand(det, null, { priority: 8 });
      }
    }
  }

  const candidates = [...candMap.values()].sort((a, b) => b.priority - a.priority);
  for (const pin of candidates) {
    pin.dist = (pin.distId && placeById.get(pin.distId)) || containingRegion(pin.pt.x, pin.pt.y) || nearestRegionAtContentPt(pin.pt.x, pin.pt.y);
    visibleCommunityPins.set(pin.key, pin);
  }
  if (!candidates.length || !labelsVisible || !isLabelCatVisible("comm")) {
    if (communityPinLayer.innerHTML) communityPinLayer.innerHTML = "";
    return;
  }

  const placedBoxes = Array.isArray(sharedBoxes) ? sharedBoxes : [];
  const htmlParts = [];
  const budgetFactor = getEffectiveLabelBudgetFactor();
  const maxPins = Math.round((state.scale >= 45 ? 34 : state.scale >= 24 ? 22 : 12) * budgetFactor);
  const pad = typeof getLabelCollisionPad === "function" ? getLabelCollisionPad(2) : 2;

  for (let i = 0; i < candidates.length && htmlParts.length < maxPins; i += 1) {
    const xq = candidates[i];
    const nearDist = xq.dist;
    const valStr = parcelText(xq.price, nearDist, false, xq.estRentYield);
    const cleanCommName = formatSmartBadgeName(xq.name, 26, nearDist?.city || "");
    const partsForBadge = labelParts(cleanCommName, valStr);
    const fullTxt = partsForBadge.text;
    if (!fullTxt) continue;
    const w = Math.ceil(measureSvgTextPx(fullTxt, 10.8, 800) + 19);
    const sMul = typeof getLabelSMul === "function" ? getLabelSMul("commPin", { isSelected: xq.isSelected }) : 1;
    const nodeScale = sMul / state.scale;
    const sx = state.x + xq.pt.x * state.scale, sy = state.y + xq.pt.y * state.scale;
    const box = { minX: sx - (w / 2) * sMul - pad, maxX: sx + (w / 2) * sMul + pad, minY: sy - 21 * sMul - pad, maxY: sy + 4.5 * sMul + pad };
    let collided = false;
    if (!xq.isSelected) {
      for (let j = 0; j < placedBoxes.length; j += 1) {
        const b = placedBoxes[j];
        if (box.minX < b.maxX && box.maxX > b.minX && box.minY < b.maxY && box.maxY > b.minY) { collided = true; break; }
      }
    }
    if (collided) continue;
    placedBoxes.push(box);
    renderedCommPinsByKey.set(xq.key, { ...xq, dist: nearDist });
    const tierCol = metricColorForUnitPrice(xq.price, nearDist, true, xq.estRentYield);
    const labelMarkup = badgeLabel(partsForBadge, "xqPinVal");
    htmlParts.push(
      '<g class="xqPinNode' + (xq.isSelected ? " active" : "") + '" data-xqid="' + escapeHtml(xq.id) + '" data-xqc="' + escapeHtml(xq.c) + '" data-xqkey="' + escapeHtml(xq.key) + '" transform="translate(' + xq.pt.x.toFixed(4) + " " + xq.pt.y.toFixed(4) + ") scale(" + nodeScale.toFixed(6) + ')">' +
      '<polygon class="xqPinTip" points="-4,-2 4,-2 0,4" fill="' + (xq.isSelected ? "var(--brand)" : tierCol) + '"></polygon>' +
      '<rect class="xqPinBg" x="' + (-w / 2).toFixed(1) + '" y="-20.5" width="' + w + '" height="18.5" rx="4.5"></rect>' +
      '<rect class="xqPinBar" x="' + (-w / 2 + 2.2).toFixed(1) + '" y="-18" width="3.2" height="13.5" rx="1.6" fill="' + (xq.isSelected ? "#fef08a" : tierCol) + '" pointer-events="none"></rect>' +
      '<text class="xqPinTxt" x="2.2" y="-7.4" text-anchor="middle">' + labelMarkup + "</text></g>"
    );
  }
  communityPinLayer.innerHTML = htmlParts.join("");
}

// Render OSM Residential Compound Polygons (#microFootprintLayer), On-Parcel Labels (#compoundLabelLayer) & Living Amenities (#microPoiLayer)
function renderCompoundParcelLabels(vb, inv, placedBoxes, budgetFactor) {
  if (!compoundLabelLayer) return;
  const minLblScale = osmThreshold();
  if (!labelsVisible || !fineModeEnabled || state.scale < minLblScale || !renderedCompoundsByKey.size || (typeof isLabelCatVisible === "function" && !isLabelCatVisible("comm"))) {
    if (compoundLabelLayer.innerHTML) compoundLabelLayer.innerHTML = "";
    return;
  }

  const pinNormSet = new Set();
  for (const pin of renderedCommPinsByKey.values()) {
    const nm = normalizeCommName(pin.name);
    if (nm) pinNormSet.add(nm);
  }
  const pxScale = (typeof viewMetrics === "function" ? (viewMetrics().scale || 1) : 1) * state.scale;
  const cands = [];
  for (const c of renderedCompoundsByKey.values()) {
    if ((!layerPrefs.estimates && !c.isMatched) || !c.cPt || c.cPt.x < vb.minX || c.cPt.x > vb.maxX || c.cPt.y < vb.minY || c.cPt.y > vb.maxY) continue;
    const norm = c._norm || (c._norm = normalizeCommName(c.name));
    if (norm && pinNormSet.has(norm)) continue;
    const sp = c.projSpan || { w: 0, h: 0 };
    const spanPx = Math.max(sp.w, sp.h) * pxScale;
    const minSpanPx = state.scale >= 420 ? 17 : 12;
    if (spanPx < (c.isMatched ? minSpanPx * 0.6 : minSpanPx)) continue;
    cands.push({ c, spanPx, score: (c.isMatched ? 1e6 : 0) + sp.w * sp.h * 1e4 });
  }
  if (!cands.length) {
    if (compoundLabelLayer.innerHTML) compoundLabelLayer.innerHTML = "";
    return;
  }
  cands.sort((a, b) => b.score - a.score);
  const maxLabels = Math.round((state.scale >= 700 ? 36 : state.scale >= 350 ? 28 : 18) * (budgetFactor || 1));
  const pad = typeof getLabelCollisionPad === "function" ? getLabelCollisionPad(2.2) : 2.2;
  const parts = [];
  const usedNorms = new Set(pinNormSet);

  for (let i = 0; i < cands.length && parts.length < maxLabels; i += 1) {
    const c = cands[i].c;
    const norm = c._norm;
    if (norm && usedNorms.has(norm)) continue;
    const cleanN = formatSmartBadgeName(c.name, 26, c.dist?.city || "");
    if (!cleanN) continue;
    const valStr = parcelText(c.unitPrice, c.dist, !c.isMatched, c.yieldHint);
    const partsForBadge = labelParts(cleanN, valStr);
    const fullTxt = partsForBadge.text;
    if (!fullTxt) continue;
    const w = Math.ceil(measureSvgTextPx(fullTxt, 10, 780) + 10);
    const sMul = typeof getLabelSMul === "function" ? getLabelSMul("commParcel", { spanPx: cands[i].spanPx, isMatched: c.isMatched }) : 1;
    const nodeScale = sMul / state.scale;
    const sx = state.x + c.cPt.x * state.scale, sy = state.y + c.cPt.y * state.scale;
    const box = { minX: sx - (w / 2) * sMul - pad, maxX: sx + (w / 2) * sMul + pad, minY: sy - 7.8 * sMul - pad, maxY: sy + 7.8 * sMul + pad };
    let hit = false;
    for (let j = 0; j < placedBoxes.length; j += 1) {
      const b = placedBoxes[j];
      if (box.minX < b.maxX && box.maxX > b.minX && box.minY < b.maxY && box.maxY > b.minY) { hit = true; break; }
    }
    if (hit) continue;
    placedBoxes.push(box);
    if (norm) usedNorms.add(norm);
    const labelMarkup = badgeLabel(partsForBadge, "compLabelVal");
    parts.push(
      '<g class="compLabelNode' + (c.isMatched ? " matched" : "") + '" data-compkey="' + escapeHtml(c.key) + '" transform="translate(' + c.cPt.x.toFixed(4) + " " + c.cPt.y.toFixed(4) + ") scale(" + nodeScale.toFixed(6) + ')">' +
      '<rect class="compLabelBg" x="' + (-w / 2).toFixed(1) + '" y="-7.8" width="' + w + '" height="15.6" rx="4"></rect>' +
      '<text class="compLabelTxt" x="0" y="3.4" text-anchor="middle">' + labelMarkup + "</text></g>"
    );
  }
  compoundLabelLayer.innerHTML = parts.join("");
}

function buildMicroLocalContext(padVb) {
  const pins = [];
  const seenPin = new Set();
  const addPin = (pt, p, key) => {
    if (!pt || !p || p < 1500 || seenPin.has(key)) return;
    if (pt.x < padVb.minX - 0.35 || pt.x > padVb.maxX + 0.35 || pt.y < padVb.minY - 0.35 || pt.y > padVb.maxY + 0.35) return;
    seenPin.add(key);
    pins.push({ x: pt.x, y: pt.y, p });
  };
  // Price anchors must not disappear at a viewport edge or change with label priority.
  for (const rec of plateCommunitiesMemory.values()) {
    for (const item of rec.items) {
      if (item.isXf) continue;
      const det = knownDetail(item);
      if (!det?.lng || !det?.lat) continue;
      const pt = det._pt || (det._pt = projectLonLat(det.lng, det.lat));
      addPin(pt, item.p || det.price || det.rawPrice, communityKey(item));
    }
  }
  for (const [k, entry] of Object.entries(xqBrowserCache.details || {})) {
    const det = isFresh(entry) ? entry.detail : null;
    if (!det?.lng || !det?.lat || det.isXf) continue;
    const pt = det._pt || (det._pt = projectLonLat(det.lng, det.lat));
    addPin(pt, det.price || det.rawPrice, k);
  }
  for (const shard of cityShardCache.values()) {
    if (!shard?.details) continue;
    for (const [id, det] of Object.entries(shard.details)) {
      if (!det?.lng || !det?.lat || det.isXf) continue;
      const pt = det._pt || (det._pt = projectLonLat(det.lng, det.lat));
      addPin(pt, det.price || det.rawPrice, `${det.c || ""}:${id}`);
    }
  }

  return { pins };
}

function estimateMicroCompoundPrice(cPt, nearDist, localCtx) {
  let plateBase = nearDist?.price || null;
  if (nearDist && typeof getDistrictSubItems === "function" && typeof computeStreetSeedsForDistrict === "function") {
    const subInfo = getDistrictSubItems(nearDist);
    if (subInfo && !subInfo.isOfficialOnly && subInfo.items?.length >= 2) {
      const cells = computeStreetSeedsForDistrict(nearDist, subInfo);
      if (cells?.length === subInfo.items.length) {
        let wSum = 0, vSum = 0;
        for (let k = 0; k < cells.length; k += 1) {
          const pVal = subInfo.items[k]?.p;
          if (!cells[k]?.isReal || !pVal || pVal <= 0) continue;
          const dx = cPt.x - cells[k].x, dy = cPt.y - cells[k].y;
          const w = 1 / Math.pow(dx * dx + dy * dy + 0.018, 1.15);
          wSum += w;
          vSum += w * pVal;
        }
        if (wSum > 0) {
          const locality = wSum / (wSum + 1.2);
          plateBase = plateBase ? plateBase + locality * (vSum / wSum - plateBase) : vSum / wSum;
        }
      }
    }
  }
  if (!plateBase || !Number.isFinite(plateBase)) return null;

  return AtlasMath.estimatePrice(plateBase, cPt, localCtx?.pins);
}

// Dragging a scale, toggling fill style or selecting a parcel changes paint only.
// Keep the geometry and matched records until their inputs or the padded viewport change.
let lastParcelPaint = "";
function refreshCompoundPaint() {
  if (!renderedCompoundsByKey.size) return;
  const cfg = activeColorConfig();
  const active = selectedMicroCompound?.key || "";
  const key = [metricMode, rentLayout, timelineActive && tlIndex, timelineActive && tlMode, layerPrefs.stepped,
    cfg.isDynamic, cfg.breaks.join(","), cfg.colors.join(","), active].join(":");
  if (key === lastParcelPaint) return;
  lastParcelPaint = key;
  for (const c of renderedCompoundsByKey.values()) {
    const node = c._node;
    const fill = metricColorForUnitPrice(c.unitPrice, c.dist, true, c.yieldHint);
    if (node.getAttribute("fill") !== fill) node.setAttribute("fill", fill);
    node.classList.toggle("active", active === c.key);
  }
}

function renderMicroFootprintsAndPois(sharedBoxes = null) {
  if (!microFootprintLayer || !microPoiLayer) return;
  const minCompScale = osmThreshold();

  if (!fineModeEnabled || state.scale < minCompScale || !microCellCache.size) {
    lastParcelView = null;
    renderedCompoundsByKey.clear();
    renderedPoisByKey.clear();
    lastMicroPolySig = "";
    lastMicroPolyBounds = null;
    if (microFootprintLayer.innerHTML) microFootprintLayer.innerHTML = "";
    if (compoundLabelLayer && compoundLabelLayer.innerHTML) compoundLabelLayer.innerHTML = "";
    if (microPoiLayer.innerHTML) microPoiLayer.innerHTML = "";
    return;
  }

  const vb = visibleContentBounds();
  const inv = 1 / state.scale;
  const budgetFactor = getEffectiveLabelBudgetFactor();
  const distVer = places.length + ":" + [...coveredProvinces].join(",");
  const polySig = `${microDataVersion}:${fangNormVersion}:${Boolean(streetPlatesCache)}:${distVer}`;
  const polyCacheHit = Boolean(
    lastMicroPolySig === polySig &&
    lastMicroPolyBounds &&
    vb.minX >= lastMicroPolyBounds.minX &&
    vb.maxX <= lastMicroPolyBounds.maxX &&
    vb.minY >= lastMicroPolyBounds.minY &&
    vb.maxY <= lastMicroPolyBounds.maxY
  );

  if (!polyCacheHit) {
    lastParcelView = null;
    renderedCompoundsByKey.clear();
    const padX = (vb.maxX - vb.minX) * 0.18;
    const padY = (vb.maxY - vb.minY) * 0.18;
    const padVb = { minX: vb.minX - padX, maxX: vb.maxX + padX, minY: vb.minY - padY, maxY: vb.maxY + padY };
    const localCtx = buildMicroLocalContext(padVb);
    const polyParts = [];
    const seenComp = new Set();

    for (const cell of microCellCache.values()) {
      for (let i = 0; i < (cell.res?.length || 0); i += 1) {
        const comp = cell.res[i];
        if (!comp?.pts || comp.pts.length < 3 || !comp.center) continue;
        // Compute & cache projected center + SVG polygon path + projected span ONCE per compound
        const cPt = comp._cPt || (comp._cPt = projectLonLat(comp.center[0], comp.center[1]));
        if (comp._bbox && !intersects(padVb, comp._bbox)) continue;
        const cKey = comp._key || (comp._key = `${comp.name}:${comp.center[0].toFixed(4)}:${comp.center[1].toFixed(4)}`);
        if (seenComp.has(cKey)) continue;
        seenComp.add(cKey);

        let d = comp._d;
        if (!d || !comp._bbox) {
          d = "";
          let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
          for (let j = 0; j < comp.pts.length; j += 1) {
            const pt = projectLonLat(comp.pts[j][0], comp.pts[j][1]);
            if (pt.x < minX) minX = pt.x;
            if (pt.x > maxX) maxX = pt.x;
            if (pt.y < minY) minY = pt.y;
            if (pt.y > maxY) maxY = pt.y;
            d += (j === 0 ? "M" : "L") + pt.x.toFixed(4) + " " + pt.y.toFixed(4);
          }
          d += "Z";
          comp._d = d;
          comp._bbox = { minX, minY, maxX, maxY };
          comp._projSpan = { w: Math.max(0, maxX - minX), h: Math.max(0, maxY - minY) };
        }

        if (!intersects(padVb, comp._bbox)) continue;
        if (comp._distVer !== distVer) {
          const nd = containingRegion(cPt.x, cPt.y);
          comp._distId = nd?.id || "";
          comp._distVer = distVer;
        }
        const nearDist = comp._distId ? placeById.get(comp._distId) : null;
        if (!nearDist) continue;

        if (comp._matchVer !== fangNormVersion || comp._matchDist !== nearDist?.id) {
          comp._match = findMatchingFangCommunityForName(comp.name, nearDist, comp.center);
          comp._matchDist = nearDist?.id;
          comp._matchVer = fangNormVersion;
        }
        const matched = comp._match;
        const zoneHit = typeof resolveStreetZoneAtContentPt === "function" ? resolveStreetZoneAtContentPt(nearDist, cPt.x, cPt.y) : null;
        const matchedPrice = matched?.item?.p || matched?.detail?.price || null;
        const anchored = zoneHit?.cell?.isReal;
        const unitPrice = matchedPrice || estimateMicroCompoundPrice(cPt, nearDist, localCtx) || nearDist?.price || null;
        renderedCompoundsByKey.set(cKey, {
          key: cKey,
          osmId: comp.osmId,
          name: comp.name,
          center: comp.center,
          cPt,
          d,
          projSpan: comp._projSpan,
          dist: nearDist,
          plateIdx: matched?.pIdx >= 0 ? matched.pIdx : (anchored ? zoneHit.plateIdx : -1),
          plateName: matched?.plateName || (anchored ? zoneHit.plate?.n : "") || "",
          unitPrice,
          priceSource: matchedPrice ? "matched" : "micro-est",
          matchedItem: matched?.item || null,
          matchDistrict: matched?.sk || "",
          matchedDetail: matched?.detail || null,
          yieldHint: matched?.detail?.estRentYield || null,
          isMatched: Boolean(matchedPrice),
        });
        polyParts.push('<path class="resCompound' + (matchedPrice ? " matched" : "") +
          '" data-compkey="' + escapeHtml(cKey) + '" d="' + d + '"></path>');
      }
    }
    microFootprintLayer.innerHTML = polyParts.join("");
    for (const el of microFootprintLayer.children) renderedCompoundsByKey.get(el.dataset.compkey)._node = el;
    lastParcelPaint = "";
    lastMicroPolySig = polySig;
    lastMicroPolyBounds = padVb;
    if (typeof applyMicroLayerFilterDimming === "function") applyMicroLayerFilterDimming();
  }

  refreshCompoundPaint();
  // POIs and parcel labels share the same collision registry.
  renderedPoisByKey.clear();
  const placedPoiBoxes = Array.isArray(sharedBoxes) ? sharedBoxes : [];
  if (!Array.isArray(sharedBoxes)) {
    for (const pin of renderedCommPinsByKey.values()) {
      const sx = state.x + pin.pt.x * state.scale, sy = state.y + pin.pt.y * state.scale;
      placedPoiBoxes.push({ minX: sx - 58, maxX: sx + 58, minY: sy - 25, maxY: sy + 6 });
    }
  }
  renderCompoundParcelLabels(vb, inv, placedPoiBoxes, budgetFactor);
  const showPois = labelsVisible && isLabelCatVisible("poi");
  if (!showPois) {
    if (microPoiLayer.innerHTML) microPoiLayer.innerHTML = "";
  } else {
    const poiParts = [];
    const poiCands = [];
    const seenPoi = new Set();
    const skipRawSubway = Boolean(metroVisible && metroNetworkCache);
    for (const cell of microCellCache.values()) {
      for (let i = 0; i < (cell.pois?.length || 0); i += 1) {
        const p = cell.pois[i];
        if (skipRawSubway && p.kind === "subway") continue;
        const st = MICRO_POI_STYLE[p.kind];
        if (!st || state.scale < st.minScale) continue;
        const pt = p._pt || (p._pt = projectLonLat(p.lon, p.lat));
        if (pt.x < vb.minX || pt.x > vb.maxX || pt.y < vb.minY || pt.y > vb.maxY) continue;
        const pk = p._pk || (p._pk = `${p.kind}:${p.name}:${p.lon.toFixed(4)}:${p.lat.toFixed(4)}`);
        if (seenPoi.has(pk)) continue;
        seenPoi.add(pk);
        const prio = p.kind === "rail" ? 6 : p.kind === "subway" ? 5 : p.kind === "hospital" ? 4 : p.kind === "school" ? 3 : p.kind === "shop" ? 2 : p.kind === "exit" ? 1.5 : 1;
        poiCands.push({ ...p, key: pk, pt, st, prio });
      }
    }
    poiCands.sort((a, b) => b.prio - a.prio);
    const maxPois = Math.round((state.scale >= 600 ? 23 : state.scale >= 270 ? 14 : 6) * budgetFactor);
    const poiPad = typeof getLabelCollisionPad === "function" ? getLabelCollisionPad(2.2) : 2.2;
    const isDarkTheme = document.documentElement.dataset.theme === "dark";
    for (let i = 0; i < poiCands.length && poiParts.length < maxPois; i += 1) {
      const p = poiCands[i];
      const shortN = p._badgeFull || (p._badgeFull = formatSmartBadgeName(p.name, 26));
      const txtPx = measureSvgTextPx(shortN, 10, 780);
      const w = Math.ceil(16.8 + txtPx + 5);
      const sMul = typeof getLabelSMul === "function" ? getLabelSMul("poi", { kind: p.kind }) : 1;
      const nodeScale = sMul / state.scale;
      const sx = state.x + p.pt.x * state.scale, sy = state.y + p.pt.y * state.scale;
      const box = { minX: sx - (w / 2) * sMul - poiPad, maxX: sx + (w / 2) * sMul + poiPad, minY: sy - 8.5 * sMul - poiPad, maxY: sy + 8.5 * sMul + poiPad };
      let hit = false;
      for (let j = 0; j < placedPoiBoxes.length; j += 1) {
        const b = placedPoiBoxes[j];
        if (box.minX < b.maxX && box.maxX > b.minX && box.minY < b.maxY && box.maxY > b.minY) { hit = true; break; }
      }
      if (hit) continue;
      placedPoiBoxes.push(box);
      renderedPoisByKey.set(p.key, p);
      const iconX = (-w / 2 + 7.8).toFixed(1);
      const txtFill = isDarkTheme ? (p.st.inkDark || "#eef6fb") : (p.st.inkLight || "#0f222d");
      poiParts.push(
        '<g class="microPoiNode" data-poikey="' + escapeHtml(p.key) + '" transform="translate(' + p.pt.x.toFixed(4) + " " + p.pt.y.toFixed(4) + ") scale(" + nodeScale.toFixed(6) + ')">' +
        '<rect class="microPoiBg" x="' + (-w / 2).toFixed(1) + '" y="-8.5" width="' + w + '" height="17" rx="8.5"></rect>' +
        '<circle class="microPoiMedallion" cx="' + iconX + '" cy="0" r="6.3" fill="' + p.st.color + '"></circle>' +
        '<g transform="translate(' + iconX + ' 0)" pointer-events="none">' + p.st.svg + '</g>' +
        '<text class="microPoiTxt" x="' + (-w / 2 + 16.5).toFixed(1) + '" y="3.5" fill="' + txtFill + '">' + escapeHtml(shortN) + '</text></g>'
      );
    }
    microPoiLayer.innerHTML = poiParts.join("");
  }


}
