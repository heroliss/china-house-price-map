// Only place a plate on the map when a coordinate falls inside its own district.
function getDistrictGeoCache(r) {
  if (!r) return null;
  if (r._geoCache) return r._geoCache;
  const d = pathDataOf(r);
  if (!d) return null;
  const parsed = parseSvgPathRings(d);
  if (parsed) r._geoCache = parsed;
  return r._geoCache || null;
}

function getDistrictSubItems(r) {
  if (!r?.sk || !streetPlatesCache) return null;
  const dp = streetPlatesCache.platesByDistrict?.[r.sk];
  if (dp?.plates?.length) {
    return { items: dp.plates, isOfficialOnly: false, dp };
  }
  const off = streetPlatesCache.officialStreets?.[r.sk];
  if (off?.length) {
    return {
      items: off.map(s => ({ n: s.replace(/(街道办事处|办事处)$/, "街道"), p: r.price, isOfficialOnly: true })),
      isOfficialOnly: true,
      dp: null,
    };
  }
  return null;
}

let streetPlaces = null, streetPlacesLoading = null;
function ensureStreetPlaces() {
  if (streetPlaces) return Promise.resolve(streetPlaces);
  if (streetPlacesLoading) return streetPlacesLoading;
  streetPlacesLoading = loadAsset("data/osm/places.json", j => Array.isArray(j?.places) && j.places.length &&
    j.places.every(row => Array.isArray(row) && typeof row[2] === "string" && AtlasGeo.validPoint(row[0] / 1e5, row[1] / 1e5)))
    .then(data => {
      if (!data) return null;
      streetPlaces = new Map();
      for (const [lon, lat, name] of data.places) {
        const key = placeKey(name);
        if (!streetPlaces.has(key)) streetPlaces.set(key, []);
        streetPlaces.get(key).push({ ...projectLonLat(...wgs84ToGcj02Coord(lon / 1e5, lat / 1e5)), name });
      }
      microDataVersion++;
      invalidateStreetSeedsForVisible();
      if (state.scale >= MAP_ZOOM.streets) scheduleTransform({ forceLabels: true });
      return streetPlaces;
    }).finally(() => { streetPlacesLoading = null; });
  return streetPlacesLoading;
}

function lookupRealPlateAnchor(r, pl, dp, geo) {
  const { minX, maxX, minY, maxY } = geo.bbox;
  const inside = pt => pt.x >= minX && pt.x <= maxX && pt.y >= minY && pt.y <= maxY &&
    pointInRings2D(pt.x, pt.y, geo.rings);
  const key = placeKey(pl.n);
  if (key.length < 2) return null;
  const names = streetPlaces?.get(key);
  const place = uniquePlace(names?.filter(p => p.name === pl.n), inside) || uniquePlace(names, inside);
  if (place) return { x: place.x, y: place.y, source: "同名地名" };

  if (metroNetworkCache && !pl.isOfficialOnly) {
    const stations = [];
    for (const city of metroNetworkCache.cities) {
      if (city.c.replace(/市$/, "") !== r.city.replace(/市$/, "")) continue;
      for (const st of city.stations) {
        if (st.n.replace(/地铁站$/, "") === key) stations.push(st._pt || projectLonLat(...st.p));
      }
    }
    const station = uniquePlace(stations, inside);
    if (station) return { ...station, source: "同名地铁站" };
  }

  if (pl.u) {
    const points = [];
    for (const it of getKnownPlateCommunities(pl.u) || []) {
      const det = knownDetail(it);
      if (!det?.lng || !det.lat) continue;
      const pt = projectLonLat(det.lng, det.lat);
      if (inside(pt)) points.push(pt);
    }
    if (!points.length && !pl.isOfficialOnly) {
      const representative = homeAnchor(districtAnchors(r).plates.get(pl.u), projection.scale, true);
      if (representative) return { x: representative.x, y: representative.y, source: "同名小区聚集位置" };
    }
    if (points.length) {
      const x = points.reduce((sum, p) => sum + p.x, 0) / points.length;
      const y = points.reduce((sum, p) => sum + p.y, 0) / points.length;
      // Use a measured point. An average can land outside a concave district.
      const d2 = p => (p.x - x) ** 2 + (p.y - y) ** 2;
      return { ...points.sort((a, b) => d2(a) - d2(b))[0], source: "板块小区坐标" };
    }
  }
  return null;
}

function computeStreetSeedsForDistrict(r, subInfo) {
  if (!r || !subInfo?.items?.length) return null;
  const geo = getDistrictGeoCache(r);
  if (!geo) return null;
  const cacheKey = `${subInfo.items.length}:${+subInfo.isOfficialOnly}:${r._seedVer || 0}:${fangNormVersion}`;
  if (r._streetSeeds?.key === cacheKey) return r._streetSeeds.cells;

  const anchors = subInfo.items.map(item => lookupRealPlateAnchor(r, item, subInfo.dp, geo));
  // Preserve array indices for search and sharing. A missing coordinate stays null.
  // A colored neighbourhood is only a 2 km reference around an anchor. Never
  // extend it across the district or draw a price for an address-only street.
  const cells = anchors.map((pt, i) => {
    if (!pt) return null;
    const lat = svgToLonLat(pt.x, pt.y)[1];
    const radius = 2 * projection.scale / (111.32 * Math.cos(lat * Math.PI / 180));
    const cell = { ...pt, lx: pt.x, ly: pt.y, isReal: true, d: "", radius };
    if (subInfo.isOfficialOnly) return cell;
    let poly = Array.from({ length: 32 }, (_, n) => {
      const theta = n * Math.PI / 16;
      return [pt.x + radius * Math.cos(theta), pt.y + radius * Math.sin(theta)];
    });
    for (let j = 0; j < anchors.length; j++) {
      const other = anchors[j];
      if (!other || i === j) continue;
      const dx = pt.x - other.x, dy = pt.y - other.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < 1e-10) return null; // Distinct prices at the same point are ambiguous.
      if (d2 > 4 * radius * radius) continue;
      poly = clipConvexPolyHalfPlane(poly, (pt.x + other.x) / 2, (pt.y + other.y) / 2, dx, dy);
    }
    if (poly.length >= 3) cell.d = poly.map(([x, y], k) => (k ? "L" : "M") + x.toFixed(4) + " " + y.toFixed(4)).join("") + "Z";
    return cell;
  });
  r._streetSeeds = { key: cacheKey, cells };
  return cells;
}

function invalidateStreetSeedsForDistrict(distId) {
  const r = placeById.get(distId);
  if (r) { r._seedVer = (r._seedVer || 0) + 1; lastStreetZoneKey = ""; }
}

function invalidateStreetSeedsForVisible() {
  for (const r of places) if (r._streetSeeds) r._seedVer = (r._seedVer || 0) + 1;
  lastStreetZoneKey = "";
}

function resolveStreetZoneAtContentPt(r, cx, cy) {
  if (!r) return null;
  const subInfo = getDistrictSubItems(r);
  if (!subInfo?.items?.length) return null;
  const cells = computeStreetSeedsForDistrict(r, subInfo);
  if (!cells?.length) return null;
  if (subInfo.isOfficialOnly) return null;
  let bestK = -1, bestD2 = Infinity;
  for (let k = 0; k < cells.length; k += 1) {
    if (!cells[k]) continue;
    const d2 = (cx - cells[k].x) ** 2 + (cy - cells[k].y) ** 2;
    if (d2 <= cells[k].radius ** 2 && d2 < bestD2) { bestD2 = d2; bestK = k; }
  }
  if (bestK < 0) return null;
  return { plate: subInfo.items[bestK], plateIdx: bestK, cell: cells[bestK], subInfo };
}

function streetMetricValueForFilter(r, pl) {
  if (!r || !pl || pl.isOfficialOnly || !pl.p) return effectiveMetricValue(r);
  return parcelMetric(pl.p, r);
}

function streetZoneMatchesActiveFilters(r, pl, queryLower, provVal) {
  if (!r) return false;
  if (provVal && (r.province || r.city) !== provVal && r.city !== provVal) return false;
  if (scopeMode === "city" && r.dataLevel !== "city") return false;
  if (scopeMode === "fav" && !isFav(r)) return false;
  if (queryLower) {
    const hay = `${r.province || ""}${r.city}${r.name}${pl?.n || ""}`.toLowerCase();
    if (!hay.includes(queryLower)) return false;
  }
  const unitP = pl?.p || r.price;
  if (!passesMarketFilters(r, unitP)) return false;
  if (activeBin >= 0) {
    const cfg = activeColorConfig();
    if (binIndexFor(streetMetricValueForFilter(r, pl), cfg) !== activeBin) return false;
  }
  if (rangeFilterDim && colorScaleMode !== "global" && dynamicColorCfg) {
    const v = streetMetricValueForFilter(r, pl);
    if (v === null || v === undefined || v < dynamicColorCfg.rangeLow || v > dynamicColorCfg.rangeHigh) return false;
  }
  return true;
}

function applyMicroLayerFilterDimming() {
  const q = (search?.value || "").trim().toLowerCase();
  const prov = provFilter?.value || "";
  const hasRangeDim = Boolean(rangeFilterDim && colorScaleMode !== "global" && dynamicColorCfg);
  const hasFilter = Boolean(distanceRules.size || q || prov || marketFilterCount || activeBin >= 0 || scopeMode === "fav" || hasRangeDim);

  if (streetZoneLayer) {
    const zones = streetZoneLayer.querySelectorAll(".streetZone");
    for (let i = 0; i < zones.length; i += 1) {
      const z = zones[i];
      if (!hasFilter) { z.classList.remove("dimmed"); continue; }
      const r = placeById.get(z.dataset.distId);
      const subInfo = r ? getDistrictSubItems(r) : null;
      const pl = subInfo?.items?.[Number(z.dataset.plateIdx)];
      z.classList.toggle("dimmed", !streetZoneMatchesActiveFilters(r, pl, q, prov));
    }
  }
  if (typeof microFootprintLayer !== "undefined" && microFootprintLayer && typeof renderedCompoundsByKey !== "undefined") {
    const comps = microFootprintLayer.querySelectorAll(".resCompound");
    for (let i = 0; i < comps.length; i += 1) {
      const el = comps[i];
      if (!hasFilter) { el.classList.remove("dimmed"); continue; }
      const c = renderedCompoundsByKey.get(el.dataset.compkey);
      if (!c) continue;
      el.classList.toggle("dimmed", !matchesParcel(c, q, prov));
    }
  }
  for (const [selector, items, attr] of [
    [".xqPinNode", renderedCommPinsByKey, "xqkey"], [".compLabelNode", renderedCompoundsByKey, "compkey"]
  ]) {
    for (const el of svg.querySelectorAll(selector)) {
      const c = items.get(el.dataset[attr]);
      el.classList.toggle("dimmed", !!(hasFilter && c && !matchesParcel(c, q, prov)));
    }
  }
}

function matchesParcel(c, query, province) {
  const r = c.dist;
  if (province && (r?.province || r?.city) !== province && r?.city !== province) return false;
  if (query && ![r?.province, r?.city, r?.name, r?.alias, c.plateName, c.name].join("").toLowerCase().includes(query)) {
    const local = qualifiedName(query);
    if (!local || local.city !== (r?.isDetail ? cityForSearch(r.city) : r) ||
        !String(c.name || "").toLowerCase().includes(local.name)) return false;
  }
  const price = c.price ?? c.unitPrice;
  const value = parcelMetric(price, r, c.yieldHint ?? c.estRentYield, c.market);
  if (distanceRules.size && !distanceMatches(c)) return false;
  if (!passesMarketFilters(r, price, c.yieldHint ?? c.estRentYield, c.market)) return false;
  if (scopeMode === "fav" && !isFav(r)) return false;
  if (activeBin >= 0 && binIndexFor(value, activeColorConfig()) !== activeBin) return false;
  if (rangeFilterDim && colorScaleMode !== "global" && dynamicColorCfg &&
      (!Number.isFinite(value) || value < dynamicColorCfg.rangeLow || value > dynamicColorCfg.rangeHigh)) return false;
  return true;
}

function fillForStreetPlate(r, pl) {
  if (!pl || pl.isOfficialOnly || !pl.p) return fillForPlace(r);
  const cfg = activeColorConfig();
  const val = streetMetricValueForFilter(r, pl);
  return interpolateColorFromCfg(val, cfg) || fillForPlace(r);
}

function renderStreetSubRegions(vbOverride = null) {
  if (!streetZoneLayer || !streetZoneBoundaries || !streetZoneDefs) return;
  if (!fineModeEnabled || state.scale < MAP_ZOOM.streets) {
    if (streetZoneLayer.innerHTML) streetZoneLayer.innerHTML = "";
    if (streetZoneBoundaries.innerHTML) streetZoneBoundaries.innerHTML = "";
    setSubHoverHighlight("", "");
    lastStreetZoneKey = "";
    return;
  }
  if (!streetPlaces) ensureStreetPlaces();
  if (!homeCenters) ensureHomeCenters();
  if (!streetPlatesCache) {
    ensureStreetPlatesLoaded().then(j => { if (j) scheduleTransform({ forceLabels: true }); });
    return;
  }

  const vb = vbOverride || visibleContentBounds();
  const cPt = svgToContent(svgCenterPoint());
  const pxScale = (viewMetrics().scale || 1) * state.scale;
  const visibleSubDists = [];

  for (let i = 0; i < places.length; i += 1) {
    const r = places[i];
    if (!r.sk || r.dataLevel === "city" || !r.el || !coveredProvinces.has(r.province)) continue;
    if (r.cx < vb.minX - 32 || r.cx > vb.maxX + 32 || r.cy < vb.minY - 32 || r.cy > vb.maxY + 32) continue;
    const geo = getDistrictGeoCache(r);
    if (!geo || !intersects(vb, geo.bbox)) continue;
    const screenSpan = Math.max(geo.bbox.maxX - geo.bbox.minX, geo.bbox.maxY - geo.bbox.minY) * pxScale;
    if (screenSpan < 116 && r.id !== activeId) continue;
    const subInfo = getDistrictSubItems(r);
    if (!subInfo || subInfo.isOfficialOnly) continue;
    const dist2 = (r.cx - cPt.x) ** 2 + (r.cy - cPt.y) ** 2;
    visibleSubDists.push({ r, geo, subInfo, dist2 });
  }

  if (!visibleSubDists.length) {
    if (streetZoneLayer.innerHTML) streetZoneLayer.innerHTML = "";
    if (streetZoneBoundaries.innerHTML) streetZoneBoundaries.innerHTML = "";
    lastStreetZoneKey = "";
    return;
  }

  visibleSubDists.sort((a, b) => (a.r.id === activeId ? -1 : b.r.id === activeId ? 1 : a.dist2 - b.dist2));
  const limit = Math.min(24, visibleSubDists.length);
  const chosen = visibleSubDists.slice(0, limit);

  const zoneKey = chosen.map(x => `${x.r.id}:${x.r._seedVer || 0}:${x.subInfo.items.length}`).join("|")
    + `@${metricMode}:${rentLayout}:${timelineActive ? tlIndex + tlMode : ""}:${document.documentElement.dataset.theme || "light"}`;
  if (zoneKey === lastStreetZoneKey) return;
  lastStreetZoneKey = zoneKey;

  const newClips = [];
  const fillGroups = [];
  const borderGroups = [];

  for (let i = 0; i < chosen.length; i += 1) {
    const { r, geo, subInfo } = chosen[i];
    const cells = computeStreetSeedsForDistrict(r, subInfo);
    if (!cells?.some(c => c?.d)) continue;
    const clipId = `dclip-${r.id}`;
    if (!mountedDistrictClips.has(clipId)) {
      mountedDistrictClips.add(clipId);
      newClips.push('<clipPath id="' + clipId + '"><path d="' + geo.d + '" clip-rule="evenodd"></path></clipPath>');
    }
    const zonePaths = [];
    const mergedBorderD = [];
    for (let k = 0; k < cells.length; k += 1) {
      if (!cells[k]?.d) continue;
      const pl = subInfo.items[k];
      const fCol = fillForStreetPlate(r, pl);
      zonePaths.push('<path class="streetZone" data-dist-id="' + r.id + '" data-plate-idx="' + k + '" data-official="' + (pl.isOfficialOnly ? "1" : "0") + '" d="' + cells[k].d + '" fill="' + fCol + '"></path>');
      mergedBorderD.push(cells[k].d);
    }
    if (zonePaths.length) {
      fillGroups.push('<g clip-path="url(#' + clipId + ')">' + zonePaths.join("") + "</g>");
      borderGroups.push('<g clip-path="url(#' + clipId + ')"><path class="streetZoneBorder" d="' + mergedBorderD.join("") + '"></path></g>');
    }
  }

  if (newClips.length) streetZoneDefs.insertAdjacentHTML("beforeend", newClips.join(""));
  streetZoneLayer.innerHTML = fillGroups.join("");
  streetZoneBoundaries.innerHTML = borderGroups.join("");
  applyMicroLayerFilterDimming();
}

function renderStreetPlateCapsules(vb, inverse, placedBoxes) {
  if (!streetPlateLayer) return;
  if (!isLabelCatVisible("street") || !fineModeEnabled || state.scale < MAP_ZOOM.streets) {
    if (streetPlateLayer.innerHTML) streetPlateLayer.innerHTML = "";
    return;
  }
  if (!streetPlatesCache) {
    ensureStreetPlatesLoaded().then(j => { if (j) scheduleTransform({ forceLabels: true }); });
    return;
  }

  const densMul = Math.max(0.65, Math.min(1.55, labelCfg.density || 1));
  const maxPerDist = Math.max(2, Math.round((state.scale >= 160 ? 16 : state.scale >= 85 ? 9 : 4) * densMul));
  const visibleDists = [];
  for (let i = 0; i < places.length; i += 1) {
    const r = places[i];
    if (!r.sk || r.dataLevel === "city" || !r.el || !coveredProvinces.has(r.province)) continue;
    if (r.cx < vb.minX - 32 || r.cx > vb.maxX + 32 || r.cy < vb.minY - 32 || r.cy > vb.maxY + 32) continue;
    const geo = getDistrictGeoCache(r);
    if (!geo || !intersects(vb, geo.bbox)) continue;
    const subInfo = getDistrictSubItems(r);
    if (!subInfo?.items?.length) continue;
    if (subInfo.isOfficialOnly && state.scale < 115) continue;
    const span = Math.max(geo.bbox.maxX - geo.bbox.minX, geo.bbox.maxY - geo.bbox.minY);
    if (span * viewMetrics().scale * state.scale < 116 && r.id !== activeId) continue;
    visibleDists.push({ r, subInfo });
  }
  if (!visibleDists.length) {
    if (streetPlateLayer.innerHTML) streetPlateLayer.innerHTML = "";
    return;
  }

  visibleDists.sort((a, b) => (a.r.id === activeId ? -1 : b.r.id === activeId ? 1 : (a.subInfo.isOfficialOnly ? 1 : 0) - (b.subInfo.isOfficialOnly ? 1 : 0) || (b.r.price || 0) - (a.r.price || 0)));

  const pad = getLabelCollisionPad(2);
  const nodesHtml = [];
  const cap = Math.round((state.scale >= 90 ? 25 : 16) * getEffectiveLabelBudgetFactor());

  for (let dIdx = 0; dIdx < visibleDists.length && nodesHtml.length < cap; dIdx += 1) {
    const { r, subInfo } = visibleDists[dIdx];
    const cells = computeStreetSeedsForDistrict(r, subInfo);
    if (!cells?.length) continue;
    const limit = r.id === activeId ? Math.min(Math.round(18 * densMul), subInfo.items.length) : Math.min(maxPerDist, subInfo.items.length);

    let shown = 0;
    for (let k = 0; k < cells.length && shown < limit && nodesHtml.length < cap; k += 1) {
      const pl = subInfo.items[k];
      const cell = cells[k];
      if (!cell) continue;
      const px = cell.lx, py = cell.ly;
      if (px < vb.minX || px > vb.maxX || py < vb.minY || py > vb.maxY) continue;

      const sx = state.x + px * state.scale;
      const sy = state.y + py * state.scale;
      const capVal = pl.isOfficialOnly ? "" : (pl.period ? "" : "目录 ") + parcelText(pl.p, r, false);
      const cleanPlName = typeof formatSmartBadgeName === "function" ? formatSmartBadgeName(pl.n, 22, r.city) : pl.n;
      const partsForBadge = labelParts(cleanPlName, capVal);
      const txt = partsForBadge.text;
      if (!txt) continue;
      const txtPx = typeof measureSvgTextPx === "function" ? measureSvgTextPx(txt, 10.6, 760) : Math.ceil(txt.length * 10.2);
      const capW = Math.ceil(14.6 + txtPx + 7.5);
      const isSelectedPlate = Boolean(selectedPlateInfo && selectedPlateInfo.distId === r.id && selectedPlateInfo.n === pl.n);
      const sMul = getLabelSMul("street", { isSelected: isSelectedPlate });
      const capScale = sMul / state.scale;
      const halfW = (capW * sMul) / 2 + pad;
      const halfH = (18 * sMul) / 2 + pad;
      const box = { minX: sx - halfW, maxX: sx + halfW, minY: sy - halfH, maxY: sy + halfH };
      let collided = false;
      for (let j = 0; j < placedBoxes.length; j += 1) {
        const b = placedBoxes[j];
        if (box.minX < b.maxX && box.maxX > b.minX && box.minY < b.maxY && box.maxY > b.minY) {
          collided = true;
          break;
        }
      }
      if (collided) continue;
      placedBoxes.push(box);

      shown++;
      const dotColor = pl.isOfficialOnly ? "#64748b" : metricColorForUnitPrice(pl.p, r);
      const labelHtml = badgeLabel(partsForBadge, "plateValSpan");
      const dx = -capW / 2 + 8;
      const dPts = `${dx.toFixed(1)},-3.6 ${(dx + 3.6).toFixed(1)},0 ${dx.toFixed(1)},3.6 ${(dx - 3.6).toFixed(1)},0`;
      nodesHtml.push(
        '<g class="plateNode' + (isSelectedPlate ? " active" : "") + '" data-dist-id="' + r.id + '" data-plate-idx="' + k + '" data-official="' + (pl.isOfficialOnly ? "1" : "0") + '" transform="translate(' + px.toFixed(3) + " " + py.toFixed(3) + ") scale(" + capScale.toFixed(6) + ')">' +
        '<rect class="plateBg" x="' + (-capW / 2).toFixed(1) + '" y="-9" width="' + capW + '" height="18" rx="9"></rect>' +
        '<polygon points="' + dPts + '" fill="' + dotColor + '" pointer-events="none"></polygon>' +
        '<text class="plateTxt" x="' + (-capW / 2 + 14.4).toFixed(1) + '" y="3.7">' + labelHtml + "</text></g>"
      );
    }
  }
  streetPlateLayer.innerHTML = nodesHtml.join("");
}
