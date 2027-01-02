// Residential shapes, price evidence, POIs and parcel labels.
function getViewportLabelFactor() {
  const rect = typeof viewMetrics === "function" ? viewMetrics().rect : null;
  if (!rect || !rect.width || !rect.height) return 1;
  return Math.max(.36, Math.min(1.6, Math.sqrt(rect.width * rect.height / (1100 * 800))));
}

function getEffectiveLabelBudgetFactor() {
  return typeof getLabelDensityBudgetFactor === "function" ? getLabelDensityBudgetFactor() : getViewportLabelFactor();
}

// These badges refer to the chosen price, never all available sources.
// Do not attach a transaction badge to a historical or new-build estimate.
function priceBadge(parts, c) {
  if (!parts.title || !parts.amount || timelineActive || labelCfg.origin === "off" ||
      (labelCfg.origin === "auto" && state.scale < 700)) return null;
  if (metricMode !== "resale" && !(c && rentMap())) return null;
  // A pin from a platform's price board has no corresponding OSM parcel.
  const kind = c ? coverageOrigin(c) : "reference";
  let words;
  if (rentMap()) {
    if (kind === "trade") words = RENT_LAYOUTS[rentLayout].short;
    else if (kind === "offer") words = "折算";
    else if (kind === "reference") words = rentalOffer(c?.market)?.shBoard ? "公示" : "无日期";
  } else {
    if (kind === "trade") words = "成交";
    else if (kind === "offer") words = "挂牌";
    else if (kind === "reference") words = "参考";
  }
  return words ? { kind, words, width: words.length * 9 + 5 } : null;
}

function originMarkup(badge, left, center) {
  if (!badge) return "";
  return `<g class="priceBadge" data-cover-kind="${badge.kind}" transform="translate(${left} ${center})">
    <rect width="${badge.width}" height="12.6" y="-6.3" rx="2.6"></rect>
    <text text-anchor="middle" x="${badge.width / 2}" y="3">${badge.words}</text></g>`;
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
    const record = cityShardCache.get(det.c || item?.c)?._records?.get(key);
    const existing = candMap.get(key);
    if (existing && existing.priority >= (extra.priority || 1)) return;
    candMap.set(key, {
      ...det,
      id: String(det.id || item?.id || ""),
      c: String(det.c || item?.c || ""),
      name: det.name || item?.n || "",
      price: item?.p || record?.price || det.price || det.rawPrice || null,
      rawSample: item?.rp || item?.p || record?.price || det.rawSample || det.rawPrice || null,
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
    // Only the detail stores have measured coordinates. Avoid scanning every
    // board's text listing every time labels move.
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

  // 平台定位点没有独立的租金依据。相同房源已有可见轮廓时让地块
  // 统一决定读数和来源，避免打开详情后又换成用平台价推算的月租。
  if (showPassivePins && candMap.size) {
    for (const home of renderedCompoundsByKey.values()) {
      const item = home.matchedItem || home.fangQuote;
      const pt = home.cPt;
      if (!item || !pt || pt.x < vb.minX || pt.x > vb.maxX || pt.y < vb.minY || pt.y > vb.maxY) continue;
      candMap.delete(communityKey(item));
    }
  }
  const candidates = !scopeAllowsPins() ? [] : [...candMap.values()].sort((a, b) => b.priority - a.priority);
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
    if (distanceRules.size && !distanceMatches(xq)) continue;
    const nearDist = xq.dist;
    const valStr = parcelText(xq.price, nearDist, false, xq.estRentYield);
    const cleanCommName = formatSmartBadgeName(xq.name, 26, nearDist?.city || "");
    const partsForBadge = labelParts(cleanCommName, valStr);
    const fullTxt = partsForBadge.text;
    if (!fullTxt) continue;
    const badge = priceBadge(partsForBadge);
    const added = badge ? badge.width + 2 : 0;
    const w = Math.ceil(measureSvgTextPx(fullTxt, 10.8, 800) + 19) + added;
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
      originMarkup(badge, -w / 2 + 7.5, -11.25) +
      '<text class="xqPinTxt" x="' + (2.2 + added / 2) + '" y="-7.4" text-anchor="middle">' + labelMarkup + "</text></g>"
    );
  }
  communityPinLayer.innerHTML = htmlParts.join("");
}

// 留出选中地块的落点，优先保留周边站点。仅在完全无处放置时，
// 本次绘制暂让最少的地铁圆点避开选中标签，保留线路、设施和距离判断。
function selectedParcelTag(c, value, badge, placed, pad) {
  const { title, amount } = value;
  const s = getLabelSMul("commParcel", { spanPx: 54, isMatched: true });
  const x = state.x + c.cPt.x * state.scale, y = state.y + c.cPt.y * state.scale;
  const rect = (dx, dy, w, h, p = 0) => ({
    minX: x + (dx - w / 2) * s - p, maxX: x + (dx + w / 2) * s + p,
    minY: y + (dy - h / 2) * s - p, maxY: y + (dy + h / 2) * s + p,
  });
  const anchor = rect(0, 0, 8, 8);
  if (placed.some(b => !b.metroDot && intersects(anchor, b))) return "";
  const added = badge ? badge.width + 3 : 0;
  const titleWidth = title ? Math.ceil(measureSvgTextPx(title, 10.5, 750)) : 0;
  const priceWidth = amount ? Math.ceil(measureSvgTextPx(amount, 11, 850)) + added : 0;
  const two = title && amount;
  let best;
  search: for (const stacked of two ? [true, false] : [false]) {
    const w = 14 + (stacked ? Math.max(titleWidth, priceWidth) : titleWidth + priceWidth + (two ? 4 : 0));
    const h = stacked ? 34 : 20;
    const shift = Math.max(0, w / 2 - 9);
    for (const gap of [12, 24, 36]) {
      for (const [u, v] of [[0, -1], [0, 1], [1, 0], [-1, 0]]) {
        const offsets = v ? [0, -shift * .55, shift * .55, -shift, shift] : [0, 8, -8];
        const stem = rect(u * gap / 2, v * gap / 2, u ? gap : 4, v ? gap : 4);
        for (const offset of offsets) {
          const dx = u ? (gap + w / 2) * u : offset;
          const dy = v ? (gap + h / 2) * v : offset;
          const box = rect(dx, dy, w, h, pad);
          const hits = placed.filter(b => intersects(b, box) || intersects(b, stem) || intersects(b, anchor));
          if (hits.some(b => !b.metroDot) || (best && hits.length >= best.hits.length)) continue;
          best = { w, h, dx, dy, tx: u * gap, ty: v * gap, stacked, hits, box, stem };
          if (!hits.length) break search;
        }
      }
    }
  }
  if (!best) return "";
  const { w, h, dx, dy, tx, ty, stacked, hits, box, stem } = best;
  for (const b of hits) b.covered = true;
  placed.push(box, stem, anchor);
  const line = stacked ? 7 : 0;
  const labelX = stacked || !two ? 0 : -(priceWidth + 4) / 2;
  const valueX = stacked || !two ? 0 : (titleWidth + 4) / 2;
  const name = title ? `<text class="compLabelTxt" x="${labelX}" y="${3.6 - line}" text-anchor="middle">${escapeHtml(title)}</text>` : "";
  const text = amount ? `<text x="${valueX + added / 2}" y="${3.6 + line}" text-anchor="middle" class="compLabelVal">${escapeHtml(amount)}</text>` : "";
  return `<g class="compLabelNode selected" data-compkey="${escapeHtml(c.key)}" transform="translate(${c.cPt.x} ${c.cPt.y}) scale(${s / state.scale})">
    <path class="selectedStem" d="M0 0L${tx} ${ty}"/><circle class="selectedAnchor" r="3.2"/>
    <g class="selectedCard" transform="translate(${dx} ${dy})">
      <rect class="compLabelBg" x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="5.5"/>
      ${name}${originMarkup(badge, valueX - priceWidth / 2, line)}${text}
    </g></g>`;
}

// Render OSM Residential Compound Polygons (#microFootprintLayer), On-Parcel Labels (#compoundLabelLayer) & Living Amenities (#microPoiLayer)
function renderCompoundParcelLabels(vb, placedBoxes, budgetFactor) {
  if (!compoundLabelLayer) return;
  const minLblScale = osmThreshold();
  if (!labelsVisible || !fineModeEnabled || state.scale < minLblScale || !renderedCompoundsByKey.size || (typeof isLabelCatVisible === "function" && !isLabelCatVisible("comm"))) {
    if (compoundLabelLayer.innerHTML) compoundLabelLayer.innerHTML = "";
    return;
  }

  // 只在同一区县避让同名定位点。别区的同名小区可以单独显示。
  const pinNormSet = new Set();
  for (const pin of renderedCommPinsByKey.values()) {
    const nm = normalizeCommName(pin.name);
    if (nm && pin.dist?.id) pinNormSet.add(pin.dist.id + "|" + nm);
  }
  const pxScale = (typeof viewMetrics === "function" ? (viewMetrics().scale || 1) : 1) * state.scale;
  const cands = [];
  for (const c of renderedCompoundsByKey.values()) {
    if (!parcelShown(c) || !c.cPt || c.cPt.x < vb.minX || c.cPt.x > vb.maxX || c.cPt.y < vb.minY || c.cPt.y > vb.maxY) continue;
    if (distanceRules.size && !distanceMatches(c)) continue;
    const norm = c._norm || (c._norm = normalizeCommName(c.name));
    if (norm && pinNormSet.has(c.dist?.id + "|" + norm) && c.key !== selectedMicroCompound?.key) continue;
    const sp = c.projSpan || { w: 0, h: 0 };
    const spanPx = Math.max(sp.w, sp.h) * pxScale;
    const minSpanPx = state.scale >= 420 ? 17 : 12;
    const selected = c.key === selectedMicroCompound?.key;
    if (!selected && spanPx < (homeIsSample(c) ? minSpanPx * 0.6 : minSpanPx)) continue;
    cands.push({ c, spanPx, selected, score: selected ? Infinity : (homeIsSample(c) ? 1e6 : 0) + sp.w * sp.h * 1e4 });
  }
  if (!cands.length) {
    if (compoundLabelLayer.innerHTML) compoundLabelLayer.innerHTML = "";
    return;
  }
  cands.sort((a, b) => b.score - a.score);
  const maxLabels = Math.round((state.scale >= 700 ? 36 : state.scale >= 350 ? 28 : 18) * (budgetFactor || 1));
  const pad = typeof getLabelCollisionPad === "function" ? getLabelCollisionPad(2.2) : 2.2;
  const parts = [];
  const usedNorms = new Set();

  // Reserve the normal single-line placements first. In narrow gaps a
  // second pass can still show the name and the full value on two lines.
  const deferred = [];
  for (let i = 0; i < cands.length + deferred.length && parts.length < maxLabels; i += 1) {
    const stacked = i >= cands.length;
    const candidate = stacked ? deferred[i - cands.length] : cands[i];
    const { c, spanPx } = candidate;
    const norm = c._norm && c.dist?.id + "|" + c._norm;
    if (norm && usedNorms.has(norm)) continue;
    const cleanN = formatSmartBadgeName(c.name, 26, c.dist?.city || "");
    if (!cleanN) continue;
    const value = parcelText(c.unitPrice, c.dist, !homeIsSample(c), c.yieldHint, c.market);
    const ref = !homeHasPrice(c) && !timelineActive &&
      (c.market?.usage?.kind || c.market?.program?.kind || (c.market?.village && "村租参考") ||
        (candidate.selected && heldRentalArea(c.market) && "面积差异大 · 未折算"));
    const valStr = ref || (homeIsRegional(c) && value ? "区域 " + value : value);
    const partsForBadge = labelParts(cleanN, valStr);
    const fullTxt = partsForBadge.text;
    if (!fullTxt) continue;
    let badge = ref ? null : priceBadge(partsForBadge, c);
    if (candidate.selected && !stacked) {
      const focus = selectedParcelTag(c, partsForBadge, badge, placedBoxes, pad);
      if (focus) {
        parts.push(focus);
        if (norm) usedNorms.add(norm);
        continue;
      }
    }
    let added = badge?.width || 0;
    const { title, amount } = partsForBadge;
    const width = text => Math.ceil(measureSvgTextPx(text, 10, 780) + 10);
    const textWidth = width(stacked ? amount : fullTxt);
    const titleWidth = stacked ? width(title) : 0;
    const halfHeight = stacked ? 14.5 : 7.8;
    let w = Math.max(titleWidth, textWidth + added);
    const sMul = typeof getLabelSMul === "function" ? getLabelSMul("commParcel", { spanPx, isMatched: homeIsSample(c) }) : 1;
    const nodeScale = sMul / state.scale;
    const sx = state.x + c.cPt.x * state.scale, sy = state.y + c.cPt.y * state.scale;
    const box = { minX: sx - (w / 2) * sMul - pad, maxX: sx + (w / 2) * sMul + pad, minY: sy - halfHeight * sMul - pad, maxY: sy + halfHeight * sMul + pad };
    const collides = b => box.minX < b.maxX && box.maxX > b.minX && box.minY < b.maxY && box.maxY > b.minY;
    if (placedBoxes.some(collides)) {
      if (badge && labelCfg.origin === "auto") {
        w = Math.max(titleWidth, textWidth);
        box.minX = sx - (w / 2) * sMul - pad;
        box.maxX = sx + (w / 2) * sMul + pad;
        badge = null;
        added = 0;
      }
      if (placedBoxes.some(collides)) {
        if (!stacked && title && amount && !ref && state.scale >= 700 && spanPx >= 22) deferred.push(candidate);
        continue;
      }
    }
    placedBoxes.push(box);
    if (norm) usedNorms.add(norm);
    const text = stacked ? `${escapeHtml(title)} <tspan x="${added / 2}" y="10" class="compLabelVal">${escapeHtml(amount)}</tspan>` :
      badgeLabel(partsForBadge, "compLabelVal");
    const style = ref ? " reference" : homeIsSample(c) ? " matched" : homeIsRegional(c) ? " regional" : "";
    const origin = originMarkup(badge, -(textWidth + added) / 2 + 1.5, stacked ? 6.6 : 0);
    parts.push(`<g class="compLabelNode${style}${stacked ? " twoRow" : ""}" data-compkey="${escapeHtml(c.key)}" transform="translate(${c.cPt.x.toFixed(5)} ${c.cPt.y.toFixed(5)}) scale(${nodeScale.toFixed(7)})">
      <rect class="compLabelBg" x="${-w / 2}" y="${-halfHeight}" width="${w}" height="${halfHeight * 2}" rx="4"></rect>
      ${origin}<text class="compLabelTxt" x="${stacked ? 0 : added / 2}" y="${stacked ? -3 : 3.4}" text-anchor="middle">${text}</text></g>`);
  }
  compoundLabelLayer.innerHTML = parts.join("");
}

// Dragging a scale, toggling fill style or selecting a parcel changes paint only.
// Keep the geometry and matched records until their inputs or the padded viewport change.
let lastParcelPaint = "";
function refreshCompoundPaint() {
  if (!renderedCompoundsByKey.size) return;
  const cfg = activeColorConfig();
  const active = selectedMicroCompound?.key || "";
  const key = [metricMode, rentLayout, sampleViewKey(), activeHomeBand(), datedFilter(), offerDays(), layerPrefs.estimates, layerPrefs.regional, timelineActive && tlIndex, timelineActive && tlMode, layerPrefs.stepped,
    cfg.isDynamic, cfg.breaks.join(","), cfg.colors.join(","), active].join(":");
  if (key === lastParcelPaint) return;
  lastParcelPaint = key;
  for (const c of renderedCompoundsByKey.values()) {
    const node = c._node;
    node.classList.toggle("matched", homeIsSample(c));
    node.classList.toggle("regional", homeIsRegional(c));
    node.classList.toggle("scopeHidden", !scopePass(c));
    node.classList.toggle("noValue", !homeHasPrice(c));
    const fill = metricColorForUnitPrice(c.unitPrice, c.dist, true, c.yieldHint, c.market);
    if (node.getAttribute("fill") !== fill) node.setAttribute("fill", fill);
    node.classList.toggle("active", active === c.key);
  }
}

function parcelDistrictVersion() {
  return places.length + ":" + [...coveredProvinces].join(",");
}

function parcelDataVersion(distVer = parcelDistrictVersion()) {
  return `${marketVersion}:${sampleViewKey()}:${activeSaleBand()}:${offerDays()}:${microDataVersion}:${fangNormVersion}:${Boolean(streetPlatesCache)}:${distVer}`;
}

function prepareResidentialParcels() {
  if (!microFootprintLayer || !microPoiLayer) return;
  const minCompScale = osmThreshold();

  if (!fineModeEnabled || state.scale < minCompScale || !microCellCache.size) {
    lastParcelView = null;
    marketVisible.clear();
    renderedCompoundsByKey.clear();
    renderedPoisByKey.clear();
    lastMicroPolySig = "";
    lastMicroPolyBounds = null;
    if (microFootprintLayer.innerHTML) microFootprintLayer.innerHTML = "";
    if (compoundLabelLayer && compoundLabelLayer.innerHTML) compoundLabelLayer.innerHTML = "";
    if (microPoiLayer.childElementCount) microPoiLayer.replaceChildren();
    return;
  }

  const vb = visibleContentBounds();
  const distVer = parcelDistrictVersion();
  const polySig = parcelDataVersion(distVer);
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
    marketVisible.clear();
    renderedCompoundsByKey.clear();
    const padX = (vb.maxX - vb.minX) * 0.18;
    const padY = (vb.maxY - vb.minY) * 0.18;
    const padVb = { minX: vb.minX - padX, maxX: vb.maxX + padX, minY: vb.minY - padY, maxY: vb.maxY + padY };
    const estimates = new Map();
    const polyParts = [];
    const seenComp = new Set();

    for (const cell of microCellCache.values()) {
      for (let i = 0; i < (cell.res?.length || 0); i += 1) {
        const comp = cell.res[i];
        if (!comp?.pts || comp.pts.length < 3 || !comp.center) continue;
        // Compute & cache projected center + SVG polygon path + projected span ONCE per compound
        const cPt = comp._cPt || (comp._cPt = projectLonLat(comp.center[0], comp.center[1]));
        if (comp._bbox && !intersects(padVb, comp._bbox)) continue;
        const cKey = comp._key || (comp._key = comp.osmId ? "osm:" + comp.osmId :
          `${comp.name}:${comp.center[0].toFixed(4)}:${comp.center[1].toFixed(4)}`);
        if (seenComp.has(cKey)) continue;
        seenComp.add(cKey);

        const d = AtlasOsm.projectArea(comp, projectLonLat)._d;
        if (!intersects(padVb, comp._bbox)) continue;
        if (comp._distVer !== distVer) {
          const nd = containingRegion(cPt.x, cPt.y);
          comp._distId = nd?.id || "";
          comp._distVer = distVer;
        }
        const nearDist = comp._distId ? placeById.get(comp._distId) : null;
        if (!nearDist && !comp.osmId) continue;

        if (comp._matchVer !== fangNormVersion || comp._matchDist !== nearDist?.id) {
          comp._match = findMatchingFangCommunityForName(comp.name, nearDist, comp.center);
          comp._matchDist = nearDist?.id;
          comp._matchVer = fangNormVersion;
        }
        const market = marketFor(comp.osmId, comp.name, nearDist);
        const platform = comp._match?.item?.p || comp._match?.detail?.price || null;
        const use = saleChoice(market, platform);
        // Keep an alternate source available in the card while a filter is
        // active. A hidden polygon must never inherit a fabricated quote.
        const source = use || HomeMarket.choose(market, platform);
        const matched = source === "platform" ? comp._match : null;
        const zoneHit = typeof resolveStreetZoneAtContentPt === "function" ? resolveStreetZoneAtContentPt(nearDist, cPt.x, cPt.y) : null;
        const matchedPrice = matched ? platform : market?.[source]?.value || null;
        const anchored = zoneHit?.cell?.isReal;
        const publicRef = estateByOsm.get(comp.osmId);
        // Regional HK figures cover private homes only. Even if the public list
        // fails to load, don't assign private-market values to unidentified homes.
        const separate = nearDist?.stat?.key === "hk" || !!publicRef;
        const noEstimate = !matchedPrice && !separate ?
          (market?.usage?.kind || market?.program?.kind || (market?.village ? "城中村私宅" :
            specialHomeIds.has(comp.osmId) ? "需核对住房用途" :
            HomeMarket.villaHome(market, comp.name) ? "需核对别墅房型" : HomeMarket.noEstimate(comp.name))) : "";
        const evidence = matchedPrice || separate || noEstimate ? null : estimateMicroCompoundPrice(cPt, nearDist, comp.center[1], estimates, comp.name);
        const unitPrice = matchedPrice || evidence?.price || null;
        const yieldHint = comp._match?.detail?.estRentYield || null;
        const regional = !!evidence && !evidence.samples && !evidence.boards;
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
          unitPrice, evidence, regional, publicRef, noEstimate,
          directoryHint: outlineHint(comp, nearDist),
          priceNotice: priceNotices.get(comp.osmId),
          market: separate ? market : withRentEstimate(comp, market, nearDist, unitPrice, yieldHint, regional, !matchedPrice),
          fangQuote: comp._match?.item || null,
          priceSource: matchedPrice ? (matched ? "matched" : source) : regional ? "regional" : unitPrice ? "micro-est" : "none",
          matchedItem: matched?.item || null,
          matchDistrict: matched?.sk || "",
          matchedDetail: matched?.detail || null,
          yieldHint,
          isMatched: Boolean(matchedPrice),
        });
        polyParts.push('<path class="resCompound' + (matchedPrice ? " matched" : regional ? " regional" :
          unitPrice ? "" : publicRef ? " noValue publicShape" : " noValue") +
          '" fill-rule="evenodd" data-compkey="' + escapeHtml(cKey) + '" d="' + d + '"></path>');
      }
    }
    microFootprintLayer.innerHTML = polyParts.join("");
    for (const el of microFootprintLayer.children) renderedCompoundsByKey.get(el.dataset.compkey)._node = el;
    lastParcelPaint = "";
    lastMicroPolySig = polySig;
    lastMicroPolyBounds = padVb;
    if (selectedMicroCompound) refreshSelectedParcel();
    if (typeof applyMicroLayerFilterDimming === "function") applyMicroLayerFilterDimming();
  }

  return vb;
}

function renderMicroFootprintsAndPois(placedPoiBoxes) {
  const vb = prepareResidentialParcels();
  renderCommunityPins(placedPoiBoxes);
  if (!vb) return;
  refreshCompoundPaint();
  renderedPoisByKey.clear();
  const budgetFactor = getEffectiveLabelBudgetFactor();
  // A selected category leads the label queue. In the overview homes have priority.
  const placePrices = () => renderCompoundParcelLabels(vb, placedPoiBoxes, budgetFactor);
  if (scoutGroup === "all") placePrices();
  renderScoutMarkers(vb, placedPoiBoxes, budgetFactor, scoutGroup === "all" ? null : placePrices);
}
