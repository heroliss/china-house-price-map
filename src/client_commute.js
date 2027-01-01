// Geographical lookup and straight-line radius comparisons.
// The labels, lookup radius and drawn rings share one set of distances.
function ringTier(key, outer, middle, inner) {
  const rings = [outer, middle, inner];
  const unit = km => km < 1 ? Math.round(km * 1000) + "m" : km + "km";
  return {
    key, rings, shortDesc: [inner, middle, outer].map(unit).join("/"),
    labels: [`0–${unit(inner)}`, `${unit(inner)}–${unit(middle)}`, `${unit(middle)}–${unit(outer)}`],
    title: `${unit(outer)} 内价格较低的样本 · 直线距离`,
  };
}
const COMMUTE_RING_TIERS = {
  doorway: ringTier("doorway", 0.4, 0.25, 0.1),
  walk: ringTier("walk", 0.8, 0.5, 0.2),
  doorstep: ringTier("doorstep", 1.5, 1, 0.5),
  micro: ringTier("micro", 3, 2, 1),
  near: ringTier("near", 5, 3, 1),
  street: ringTier("street", 10, 5, 2),
  urban: ringTier("urban", 20, 10, 5),
  suburb: ringTier("suburb", 30, 20, 10),
  metro: ringTier("metro", 50, 30, 15),
  region: ringTier("region", 100, 60, 30),
  cluster: ringTier("cluster", 200, 120, 60),
  macro: ringTier("macro", 400, 250, 120),
  national: ringTier("national", 800, 500, 250),
};

let commuteRingMode = "auto"; // "auto" | "micro" | "street" | "urban" | "metro"
let commuteFreeClick = true;
let draggingCommutePin = false;
let lastResolvedCommuteTierKey = "";
const commutePanelKey = tier => [tier.key, userIntent, rentLayout, activeSampleScope(), activeRentalBand(), datedFilter(), offerDays(), marketVersion, microDataVersion, fangNormVersion].join(":");

function syncCommuteTitleBadge(tier) {
  const titleEl = document.getElementById("radiusTitleSpan");
  if (!titleEl || !tier) return;
  titleEl.textContent = commuteRingMode === "auto"
    ? `都市通勤圈 · 自动 (${tier.shortDesc})`
    : `都市通勤圈 · 锁定 (${tier.shortDesc})`;
}

function wgs84ToGcj02Client(lon, lat) {
  return typeof wgs84ToGcj02Coord === "function" ? wgs84ToGcj02Coord(lon, lat) : [lon, lat];
}

function getActiveCommuteTier() {
  if (commuteRingMode !== "auto" && COMMUTE_RING_TIERS[commuteRingMode]) {
    return COMMUTE_RING_TIERS[commuteRingMode];
  }
  // Compute real screen pixels per kilometer so the outer ring spans ~35%-60% of the map viewport (~290-560px diameter)
  const refLat = commuteAnchor?.lat || 31;
  const refLon = commuteAnchor?.lon || 114;
  const p0 = projectLonLat(refLon, refLat);
  const pN = projectLonLat(refLon, refLat + 1 / 111.12);
  const uy = Math.max(0.01, Math.abs(pN.y - p0.y));
  const vb = svg.viewBox.baseVal;
  const cw = mapShell?.clientWidth || 960;
  const ch = mapShell?.clientHeight || 820;
  const svgToCss = vb && vb.width > 0 ? Math.min(cw / vb.width, ch / vb.height) : 0.55;
  const pxPerKm = uy * state.scale * svgToCss;
  const targetOuterPx = Math.max(165, Math.min(cw, ch) * 0.225);
  const idealOuterKm = targetOuterPx / Math.max(0.04, pxPerKm);

  if (idealOuterKm <= 0.56) return COMMUTE_RING_TIERS.doorway;
  if (idealOuterKm <= 1.10) return COMMUTE_RING_TIERS.walk;
  if (idealOuterKm <= 2.12) return COMMUTE_RING_TIERS.doorstep;
  if (idealOuterKm <= 3.87) return COMMUTE_RING_TIERS.micro;
  if (idealOuterKm <= 7.07) return COMMUTE_RING_TIERS.near;
  if (idealOuterKm <= 14.1) return COMMUTE_RING_TIERS.street;
  if (idealOuterKm <= 24.5) return COMMUTE_RING_TIERS.urban;
  if (idealOuterKm <= 38.7) return COMMUTE_RING_TIERS.suburb;
  if (idealOuterKm <= 70.7) return COMMUTE_RING_TIERS.metro;
  if (idealOuterKm <= 141.4) return COMMUTE_RING_TIERS.region;
  if (idealOuterKm <= 282.8) return COMMUTE_RING_TIERS.cluster;
  if (idealOuterKm <= 565.7) return COMMUTE_RING_TIERS.macro;
  return COMMUTE_RING_TIERS.national;
}

// Index actual polygon bounds. Centroid distance alone picks the wrong side of
// irregular coastlines and administrative borders, especially around Shenzhen.
const PLACE_GRID_STEP = 20;
const regionCells = new Map();
let indexedPlaceCount = 0;

function spatialKey(x, y) {
  return Math.floor(x / PLACE_GRID_STEP) + "," + Math.floor(y / PLACE_GRID_STEP);
}

function indexRegionBounds() {
  for (; indexedPlaceCount < places.length; indexedPlaceCount++) {
    const r = places[indexedPlaceCount];
    if (!r.price) continue;
    const b = getDistrictGeoCache(r)?.bbox;
    if (!b) continue;
    for (let i = Math.floor(b.minX / PLACE_GRID_STEP); i <= Math.floor(b.maxX / PLACE_GRID_STEP); i++) {
      for (let j = Math.floor(b.minY / PLACE_GRID_STEP); j <= Math.floor(b.maxY / PLACE_GRID_STEP); j++) {
        const k = i + "," + j;
        if (!regionCells.has(k)) regionCells.set(k, []);
        regionCells.get(k).push(r);
      }
    }
  }
}

function containingRegion(x, y, citiesOnly = false) {
  indexRegionBounds();
  const candidates = regionCells.get(spatialKey(x, y));
  if (!candidates) return null;
  // Details are appended after the base layer. Prefer them when visible.
  for (let i = candidates.length - 1; i >= 0; i--) {
    const r = candidates[i];
    if (r.isDetail && (citiesOnly || !fineModeEnabled || !coveredProvinces.has(r.province))) continue;
    const { bbox, rings } = r._geoCache;
    if (x < bbox.minX || y < bbox.minY || x > bbox.maxX || y > bbox.maxY) continue;
    if (pointInRings2D(x, y, rings)) return r;
  }
  return null;
}

function nearestRegionAtContentPt(x, y) {
  const actual = containingRegion(x, y);
  if (actual) return actual;
  let best = null, bestD2 = Infinity;
  for (const r of places) {
    if (!r.price || Boolean(r.isDetail) !== coveredProvinces.has(r.province)) continue;
    const d2 = (r.cx - x) ** 2 + (r.cy - y) ** 2;
    if (d2 < bestD2) { bestD2 = d2; best = r; }
  }
  return best;
}

function setCommuteAnchorFreeContentPt(x, y, customLabel = "", hitRegion = null, updatePanelNow = true) {
  const [lon, lat] = svgToLonLat(x, y);
  const nearR = hitRegion || containingRegion(x, y);
  const regionLabel = nearR ? (nearR.city === nearR.name ? nearR.name : `${nearR.city.replace(/市$/, "")}·${nearR.name}`) : "地图自选点";
  const label = customLabel || (nearR ? `${regionLabel}自选点` : "地图自选点");
  commuteAnchor = {
    id: nearR?.id || "",
    lon,
    lat,
    x,
    y,
    prov: nearR?.province || "",
    name: label,
    price: nearR?.price || null,
    rentYield: nearR ? effectiveRentYield(nearR) : medianCityYield,
    custom: true,
  };
  renderCommuteOverlay();
  if (updatePanelNow) updateCommutePanel();
}

function setCommuteAnchorLonLat(lon, lat, customLabel = "", flyScale = 0) {
  const pt = projectLonLat(lon, lat);
  setCommuteAnchorFreeContentPt(pt.x, pt.y, customLabel, null, true);
  if (flyScale > 0) {
    focusLonLat(lon, lat, Math.max(state.scale, flyScale), true);
  }
}

async function searchCommutePoiCandidates(q, useFallback = true) {
  const query = String(q || "").trim();
  if (!query) return [];
  const results = [];

  // Prefer observed station coordinates. Schematic label positions must not become a commute origin.
  await Promise.all([ensureStreetPlatesLoaded(), ensureMetroLoaded(), ensureStreetPlaces()]);
  const normalized = query.replace(/[·\s]/g, "").replace(/站$/, "");
  if (!normalized) return [];
  for (const station of stationFacilities()?.nodes || []) {
    const name = station.name.replace(/站$/, "");
    const city = station.cities.find(c => normalized === name || normalized === c + name || normalized === c + "市" + name);
    if (city) results.push({ name: city + "·" + station.name, sub: "轨道站点", lon: station.lon, lat: station.lat });
  }
  if (results.length) return results.slice(0, 5);
  const plates = plateSearchIndex.filter(h => h.n === normalized || h.city + h.n === normalized || h.city + "市" + h.n === normalized).slice(0, 5);
  for (const hit of plates) {
    const dist = await lookupDistrict(hit.sk, hit.city);
    const sub = dist && getDistrictSubItems(dist);
    const anchor = sub && computeStreetSeedsForDistrict(dist, sub)?.[hit.pIdx];
    if (anchor?.isReal) {
      const [lon, lat] = svgToLonLat(anchor.lx, anchor.ly);
      results.push({ name: `${hit.city}·${hit.district}·${hit.n}`, sub: "板块参考点", lon, lat });
    }
  }

  // Remote lookup is opt-in and only runs on a submitted query.
  if (liveExtras && !results.length) try {
    if (HAS_LOCAL_API) {
      const r = await timedFetch(`/api/poi?q=${encodeURIComponent(query)}`);
      if (r.ok) {
        const j = await r.json();
        if (j.ok && Array.isArray(j.results)) results.push(...j.results);
      }
    } else {
      let gotNet = false;
      try {
        const nom = await timedFetch(`https://nominatim.openstreetmap.org/search?format=json&limit=4&countrycodes=cn,hk,mo,tw&accept-language=zh-CN&q=${encodeURIComponent(query)}`);
        if (nom.ok) {
          const arr = await nom.json();
          (arr || []).forEach(it => {
            const [gLon, gLat] = wgs84ToGcj02Client(Number(it.lon), Number(it.lat));
            const parts = String(it.display_name || "").split(",").map(s => s.trim()).filter(Boolean);
            results.push({ name: parts[0] || query, sub: parts.slice(1, 4).join(" · "), lon: gLon, lat: gLat });
            gotNet = true;
          });
        }
      } catch (_) {}
      if (!gotNet) {
        const ph = await timedFetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=4`);
        if (ph.ok) {
          const pj = await ph.json();
          (pj.features || []).forEach(f => {
            const coords = f.geometry?.coordinates;
            if (!Array.isArray(coords) || coords.length < 2) return;
            const [gLon, gLat] = wgs84ToGcj02Client(Number(coords[0]), Number(coords[1]));
            const p = f.properties || {};
            results.push({
              name: p.name || query,
              sub: [p.state, p.city, p.district, p.street].filter(Boolean).join(" · "),
              lon: gLon,
              lat: gLat,
            });
          });
        }
      }
    }
  } catch (_) {}

  // 3. Match loaded districts/cities fallback
  if (useFallback && !results.length) {
    for (const p of places) {
      if (`${p.city}${p.name}`.includes(query)) {
        const [lon, lat] = svgToLonLat(p.cx, p.cy);
        results.push({ name: p.city === p.name ? p.name : `${p.city}·${p.name}`, sub: p.province || "", lon, lat });
        if (results.length >= 4) break;
      }
    }
  }
  return results.filter(r => AtlasGeo.validPoint(r.lon, r.lat)).slice(0, 5);
}

function updateCommutePanelMultiScale() {
  if (!commuteActive || !commuteAnchor || !radiusAnchorInfo) return;
  const { lon, lat, name, price, prov, rentYield } = commuteAnchor;
  const tier = getActiveCommuteTier();
  lastResolvedCommuteTierKey = commutePanelKey(tier);
  const [rOuter, rMid, rInner] = tier.rings; // e.g. [10, 5, 2] -> inner=2, mid=5, outer=10

  // Auto-load target & neighboring metro provinces for cross-city accuracy
  if (prov) {
    const provs = [prov, ...(CROSS_PROVINCE_METRO_NEIGHBORS[prov] || [])];
    provs.forEach(pv => {
      const src = detailSources.find(s => s.prov === pv);
      if (src && !loadedDetailSources.has(src.id) && !loadingDetailSources.has(src.id)) {
        loadDetailSource(src).then(ok => { if (ok) updateCommutePanel(); });
      }
    });
  }
  if (rOuter <= 25 && !streetPlatesCache && !streetPlatesLoading) {
    ensureStreetPlatesLoaded().then(j => { if (j) updateCommutePanel(); });
  }

  const isRent = userIntent === "rent";
  const anchorVal = isRent
    ? (price ? estMonthlyRentFromUnit(price, rentYield || medianCityYield, rentLayout) : null)
    : price;

  const b1 = [], b2 = [], b3 = [], arbitrage = [];
  const seenArbNames = new Set();

  // At street zoom a restricted scope must never be backfilled with
  // district means, plate estimates, or prices from unrelated old pins.
  const limited = rOuter <= 8 && state.scale >= osmThreshold() && sampleFilterOn();
  if (rOuter <= 8) {
    const seenCommArb = new Set();
    const pushCommSample = (nameTxt, cLon, cLat, uPrice, yldVal, meta, market = null) => {
      if (!Number.isFinite(cLon) || !Number.isFinite(cLat) || (!uPrice && !(isRent && rentalOffer(market)))) return;
      const dKm = haversineKm(lon, lat, cLon, cLat);
      if (dKm > rOuter) return;
      const val = isRent ? monthlyForHome(uPrice, null, yldVal || rentYield || medianCityYield, market) : uPrice;
      if (!val) return;
      const ck = market?.ids?.length ? "home:" + market.ids[0] : `${nameTxt}:${cLon.toFixed(3)}:${cLat.toFixed(3)}`;
      if (seenCommArb.has(ck)) return;
      seenCommArb.add(ck);
      if (dKm <= rInner) b1.push(val);
      else if (dKm <= rMid) b2.push(val);
      else if (dKm <= rOuter) b3.push(val);
      const arbLabel = `小区·${nameTxt}`;
      if (anchorVal && dKm > .01 && dKm <= rOuter && val < anchorVal * 0.90 && !seenArbNames.has(arbLabel)) {
        seenArbNames.add(arbLabel);
        arbitrage.push({
          label: arbLabel,
          dKm,
          val,
          savePct: Math.max(1, Math.round((1 - val / anchorVal) * 100)),
          ...meta,
        });
      }
    };
    const covered = new Set();
    for (const comp of renderedCompoundsByKey.values()) {
      if (!comp.center || !scopePass(comp) || (!comp.isMatched && !(isRent && rentalOffer(comp.market)))) continue;
      const hit = comp.matchedItem || comp.fangQuote;
      if (hit) covered.add(communityKey(hit));
      const note = isRent ? (rentalOffer(comp.market) ? rentCaption(comp.market) : "估租") : parcelBasis(comp);
      pushCommSample(comp.name, comp.center[0], comp.center[1], comp.unitPrice, comp.yieldHint || effectiveRentYield(comp.dist),
        { compKey: comp.key, note }, comp.market);
    }
    if (scopeAllowsPins() && typeof visibleCommunityPins !== "undefined") {
      for (const pin of visibleCommunityPins.values()) {
        if (covered.has(pin.key)) continue;
        pushCommSample(pin.name, pin.lng, pin.lat, pin.price, pin.estRentYield, { xqId: pin.id, xqC: pin.c });
      }
    }
    if (!limited && typeof xqBrowserCache !== "undefined" && xqBrowserCache.details) {
      for (const entry of Object.values(xqBrowserCache.details)) {
        const d = isFresh(entry) ? entry.detail : null;
        if (d?.lng && d?.lat && (d.price || d.rawPrice) && !covered.has(communityKey(d))) {
          pushCommSample(d.name, d.lng, d.lat, d.price || d.rawPrice, d.estRentYield, { xqId: d.id, xqC: d.c });
        }
      }
    }
  }

  // Only geolocated plates can contribute to distance statistics.
  if (!limited && rOuter <= 25 && streetPlatesCache?.platesByDistrict) {
    for (let i = 0; i < places.length; i += 1) {
      const dist = places[i];
      if (!dist.sk || dist.dataLevel === "city") continue;
      const [dLon, dLat] = svgToLonLat(dist.cx, dist.cy);
      if (haversineKm(lon, lat, dLon, dLat) > rOuter + 18) continue;
      const dp = streetPlatesCache.platesByDistrict[dist.sk];
      if (!dp?.plates?.length) continue;
      const subInfo = typeof getDistrictSubItems === "function" ? getDistrictSubItems(dist) : null;
      const cells = subInfo && typeof computeStreetSeedsForDistrict === "function" ? computeStreetSeedsForDistrict(dist, subInfo) : null;
      const dYld = effectiveRentYield(dist);
      dp.plates.forEach((pl, k) => {
        if (!cells?.[k]?.isReal) return;
        const { lx: ptX, ly: ptY } = cells[k];
        const [pLon, pLat] = svgToLonLat(ptX, ptY);
        const dKm = haversineKm(lon, lat, pLon, pLat);
        const val = isRent ? estMonthlyRentFromUnit(pl.p, dYld, rentLayout) : pl.p;
        if (!val) return;
        if (dKm <= rInner) b1.push(val);
        else if (dKm <= rMid) b2.push(val);
        else if (dKm <= rOuter) b3.push(val);
        const arbLabel = `${dist.name.replace(/[区县市]$/, "")}·${pl.n}`;
        if (anchorVal && dKm > .01 && dKm <= rOuter && val < anchorVal * 0.90 && !seenArbNames.has(arbLabel)) {
          seenArbNames.add(arbLabel);
          arbitrage.push({
            label: arbLabel,
            dKm,
            val,
            savePct: Math.round((1 - val / anchorVal) * 100),
            distId: dist.id,
            pIdx: k,
          });
        }
      });
    }
  }

  // B. Include Districts / Cities
  const preferDistricts = rOuter <= 100;
  const loaded = new Set(detailSources.filter(s => loadedDetailSources.has(s.id)).map(s => s.prov));
  for (let i = 0; !limited && i < places.length; i += 1) {
    const r = places[i];
    if (!r.price || isInherited(r) || Boolean(r.isDetail) !== (preferDistricts && loaded.has(r.province))) continue;
    const [rLon, rLat] = svgToLonLat(r.cx, r.cy);
    const dKm = haversineKm(lon, lat, rLon, rLat);
    const val = isRent ? estPlaceMonthlyRent(r, rentLayout) : r.price;
    if (!val) continue;
    if (dKm <= rInner) b1.push(val);
    else if (dKm <= rMid) b2.push(val);
    else if (dKm <= rOuter) b3.push(val);
    const arbLabel = r.city === r.name ? r.name : `${r.city.replace(/市$/, "")}·${r.name}`;
    if (anchorVal && dKm > .01 && dKm <= rOuter && val < anchorVal * 0.90 && !isInherited(r) && !seenArbNames.has(arbLabel)) {
      seenArbNames.add(arbLabel);
      arbitrage.push({
        label: arbLabel,
        dKm,
        val,
        savePct: Math.round((1 - val / anchorVal) * 100),
        id: r.id,
      });
    }
  }

  const fmtCell = v => (!v ? "--" : (isRent ? fmtRentShort(v) : fmtWan(v)));
  const coordStr = `${lon.toFixed(3)}°, ${lat.toFixed(3)}°`;
  const refStr = anchorVal ? (isRent ? `周边月租约 ${fmtRentShort(anchorVal)}` : `周边均价约 ${fmt(price)} 元/㎡`) : "";

  radiusAnchorInfo.innerHTML =
    `起点：<b>${escapeHtml(name)}</b> <small style="color:var(--ink-muted)">(${coordStr})</small>` +
    (refStr ? `<br><span>${escapeHtml(refStr)} · 可点图任意处或拖拽起点图钉</span>` : `<br><span>可直接点击地图任意位置或按住起点图钉拖拽</span>`);

  const m1 = medianNum(b1), m2 = medianNum(b2), m3 = medianNum(b3);
  radiusRingStats.innerHTML =
    '<div class="ringStatCell"><span>' + tier.labels[0] + '</span><b>' + fmtCell(m1) + '</b><small>' + b1.length + ' 个样本</small></div>' +
    '<div class="ringStatCell"><span>' + tier.labels[1] + '</span><b>' + fmtCell(m2) + '</b><small>' + b2.length + ' 个样本</small></div>' +
    '<div class="ringStatCell"><span>' + tier.labels[2] + '</span><b>' + fmtCell(m3) + '</b><small>' + b3.length + ' 个样本</small></div>';

  arbitrage.sort((a, b) => b.savePct - a.savePct || a.dKm - b.dKm);
  const topArb = arbitrage.slice(0, 5);
  radiusArbitrage.innerHTML = topArb.length
    ? '<div style="font-size:12px;font-weight:800;color:var(--ink-secondary);margin-top:2px">'  + escapeHtml(tier.title) + (limited ? " · 已加载小区" : "") + '</div>'  +
      topArb.map((item, idx) =>
        '<div class="arbItem" data-arb-idx="' + idx + '"><span><b>' + escapeHtml(item.label) + '</b> <small style="color:var(--ink-muted)">' + (item.note ? escapeHtml(item.note) + " · " : "") + (item.dKm < 1 ? Math.round(item.dKm * 1000) + "m" : item.dKm.toFixed(1) + "km") + '</small></span><span><b style="color:var(--down)">低' + item.savePct + '%</b> · ' + fmtCell(item.val) + '</span></div>'
      ).join("")
    : '<div style="font-size:12px;color:var(--ink-muted)">未找到比起点参考价低 10% 以上的样本。可移动起点或扩大直线半径。</div>';

  radiusArbitrage.querySelectorAll(".arbItem").forEach(el => {
    el.onclick = () => {
      const it = topArb[Number(el.dataset.arbIdx)];
      if (!it) return;
      if (it.xqId && typeof onTapCommunityPin === "function") {
        onTapCommunityPin(it.xqId, it.xqC || "");
      } else if (it.compKey && typeof onTapResidentialCompound === "function") {
        onTapResidentialCompound(it.compKey);
      } else if (it.distId !== undefined && it.pIdx !== undefined) {
        selectStreetPlate(it.distId, it.pIdx, true);
      } else if (it.id) {
        locateRegion(it.id);
      }
    };
  });
}

function initCommuteControlsUX() {
  const freeBtn = document.getElementById("toggleFreeClickBtn");
  const myLocBtn = document.getElementById("commuteMyLocBtn");
  const poiInput = document.getElementById("commutePoiInput");
  const poiBtn = document.getElementById("commutePoiBtn");
  const candBox = document.getElementById("commutePoiCandidates");

  const syncFreeCursor = () => {
    svg.classList.toggle("commuteFreeClick", Boolean(commuteActive && commuteFreeClick));
    if (freeBtn) {
      freeBtn.classList.toggle("active", commuteFreeClick);
      freeBtn.textContent = commuteFreeClick ? "点图自由设圆心: 开" : "点图自由设圆心: 关";
    }
  };

  if (freeBtn) {
    freeBtn.onclick = () => {
      commuteFreeClick = !commuteFreeClick;
      syncFreeCursor();
      showToast(commuteFreeClick ? "已开启：点击地图任意位置即可设为通勤起点" : "已关闭点图设圆心（仍可拖拽起点图钉）");
    };
  }

  document.querySelectorAll(".ringModeBtn").forEach(btn => {
    btn.onclick = () => {
      commuteRingMode = btn.dataset.rmode;
      document.querySelectorAll(".ringModeBtn").forEach(b => b.classList.toggle("active", b === btn));
      renderCommuteOverlay();
      updateCommutePanel();
    };
  });

  if (myLocBtn) {
    myLocBtn.onclick = () => {
      if (!navigator.geolocation) {
        showToast("当前浏览器不支持地理定位，可直接点击地图或输入地点");
        return;
      }
      myLocBtn.textContent = "定位中...";
      navigator.geolocation.getCurrentPosition(
        pos => {
          myLocBtn.textContent = "定位当前处";
          const [gLon, gLat] = wgs84ToGcj02Client(pos.coords.longitude, pos.coords.latitude);
          setCommuteAnchorLonLat(gLon, gLat, "我的当前位置", 20);
          showToast("已将您的当前位置设为通勤起点");
        },
        () => {
          myLocBtn.textContent = "定位当前处";
          showToast("无法获取定位权限，请直接点击地图或输入写字楼/地铁站名称");
        },
        { timeout: 7000 }
      );
    };
  }

  const doPoiSearch = async () => {
    const q = poiInput?.value.trim();
    if (!q) {
      showToast("请输入写字楼、地铁站或街道名称，或直接点击地图任意位置");
      return;
    }
    poiBtn.disabled = true;
    poiBtn.textContent = "检索...";
    try {
      const list = await searchCommutePoiCandidates(q);
      if (!list.length) {
        candBox.style.display = "none";
        showToast("未找到该地点，您可开启「底图」后直接在地图上点击设圆心");
        return;
      }
      if (list.length === 1) {
        candBox.style.display = "none";
        setCommuteAnchorLonLat(list[0].lon, list[0].lat, list[0].name, 65);
        showToast(`已将通勤圆心设为：${list[0].name}`);
        return;
      }
      candBox.style.display = "flex";
      candBox.innerHTML = list.map((it, i) =>
        '<button type="button" class="poiCandItem" data-pidx="' + i + '"><b>' + escapeHtml(it.name) + '</b>' + (it.sub ? '<small>' + escapeHtml(it.sub) + '</small>' : '') + '</button>'
      ).join("");
      candBox.querySelectorAll(".poiCandItem").forEach(el => {
        el.onclick = () => {
          const picked = list[Number(el.dataset.pidx)];
          candBox.style.display = "none";
          setCommuteAnchorLonLat(picked.lon, picked.lat, picked.name, 65);
          showToast(`已将通勤圆心设为：${picked.name}`);
        };
      });
    } finally {
      poiBtn.disabled = false;
      poiBtn.textContent = "设圆心";
    }
  };

  if (poiBtn) poiBtn.onclick = doPoiSearch;
  if (poiInput) poiInput.onkeydown = e => { if (e.key === "Enter" && !e.isComposing) doPoiSearch(); };
  window.__syncCommuteFreeCursor = syncFreeCursor;
}

function initMatchmakerUX() {
  initCommuteControlsUX();
  syncEstRentMetricConfig();
  document.querySelectorAll(".intentBtn[data-intent]").forEach(btn => {
    btn.onclick = () => setIntentMode(btn.dataset.intent);
    const on = btn.dataset.intent === userIntent;
    btn.classList.toggle("active", on);
    btn.setAttribute("aria-pressed", String(on));
  });
  const mmBtn = document.getElementById("openMatchmakerBtn");
  if (mmBtn) mmBtn.onclick = () => toggleMatchmaker();

  mmBtn?.setAttribute("aria-expanded", "false");
  if (userIntent === "rent") {
    setIntentMode("rent", true);
  } else {
    renderMatchmakerPanel();
    updateNavBreadcrumb();
  }
}
