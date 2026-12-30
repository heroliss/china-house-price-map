// Load only the community samples needed for the current viewport.
function enqueueCommunityDetailHydration(item, sf, distId, plateIdx, plateName) {
  if (!liveExtras || !item?.c || !item?.id || microDetailBlockCount >= 3) return;
  const cacheKey = communityKey(item);
  const cached = knownDetail(item);
  if (cached && cached.lng && cached.lat && (cached.schemaV || 0) >= 2) return;
  if (microDetailQueuedSet.has(cacheKey)) return;
  microDetailQueuedSet.add(cacheKey);
  microDetailQueue.push({ item, sf: sf || 1, distId, plateIdx, plateName, cacheKey });
  drainMicroDetailQueue();
}

function drainMicroDetailQueue() {
  if (microDetailQueueRunning || !microDetailQueue.length || microDetailBlockCount >= 3) return;
  microDetailQueueRunning = true;
  const worker = async () => {
    while (microDetailQueue.length && microDetailBlockCount < 3) {
      const task = microDetailQueue.shift();
      if (!task) break;
      try {
        const det = await loadCommunityDetailHybrid(task.item.c, task.item.id, task.sf, task.item);
        if (det?.lng && det?.lat) {
          microDetailBlockCount = 0;
          if (typeof invalidateStreetSeedsForDistrict === "function" && task.distId) {
            invalidateStreetSeedsForDistrict(task.distId);
          }
          scheduleMicroLayerRefresh(220);
        }
      } catch (_) {
        microDetailBlockCount += 1;
      }
      await new Promise(r => setTimeout(r, 180));
    }
  };
  Promise.all([worker(), worker()]).finally(() => {
    microDetailQueueRunning = false;
    if (microDetailQueue.length && microDetailBlockCount < 3) drainMicroDetailQueue();
  });
}

let lastHydration = "";
function scheduleViewportCommunityHydration(priorityDist = null, priorityPlateIdx = -1) {
  if (microHydrationTimer) clearTimeout(microHydrationTimer);
  if (!fineModeEnabled || state.scale < MAP_ZOOM.streets) return;
  microHydrationTimer = setTimeout(async () => {
    microHydrationTimer = 0;
    if (!fineModeEnabled || state.scale < MAP_ZOOM.streets) return;
    await ensureStreetPlatesLoaded();
    if (!streetPlatesCache) return;

    for (const [code, shard] of cityShardCache.entries()) {
      if (shard && !shard._indexedWithSp) indexShardCommunities(code, shard);
    }

    const vb = visibleContentBounds();
    const cPt = svgToContent(svgCenterPoint());
    const targetDists = [];

    if (priorityDist && priorityDist.dataLevel !== "city") {
      targetDists.push(priorityDist);
    } else if (state.scale >= 22 && typeof getDistrictGeoCache === "function" && typeof intersects === "function") {
      const cands = [];
      for (let i = 0; i < places.length; i += 1) {
        const r = places[i];
        if (r.dataLevel === "city" || !r.el || !coveredProvinces.has(r.province)) continue;
        const geo = getDistrictGeoCache(r);
        if (!geo || !intersects(vb, geo.bbox)) continue;
        cands.push({ r, d2: (r.cx - cPt.x) ** 2 + (r.cy - cPt.y) ** 2 });
      }
      cands.sort((a, b) => a.d2 - b.d2);
      for (let i = 0; i < cands.length && targetDists.length < 3; i += 1) targetDists.push(cands[i].r);
    }
    if (!targetDists.length) {
      const focusDist = typeof nearestRegionAtContentPt === "function" ? nearestRegionAtContentPt(cPt.x, cPt.y) : null;
      if (focusDist && focusDist.dataLevel !== "city") targetDists.push(focusDist);
    }
    if (!targetDists.length) return;
    const signature = [liveExtras, priorityPlateIdx, ...targetDists.map(d => d.id),
      Math.round(cPt.x * 5), Math.round(cPt.y * 5), Math.floor(Math.log2(state.scale))].join("/");
    if (signature === lastHydration) return;
    lastHydration = signature;
    const shards = [...new Set(targetDists.map(d => streetPlatesCache.platesByDistrict?.[d.sk]?.code || resolveFangCityInfo(d).code))];
    const fresh = shards.filter(c => PREWARMED_SHARD_CODES.has(c) && !cityShardCache.has(c));
    if (fresh.length) {
      const loaded = await Promise.all(fresh.map(ensureCityShard));
      if (loaded.some(Boolean)) {
        invalidateStreetSeedsForVisible();
        scheduleMicroLayerRefresh(40);
      } else lastHydration = "";
    }
    if (!liveExtras || signature !== lastHydration) return;
    const before = fangNormVersion;
    const targetPlates = [];
    const seenSlugs = new Set();
    const maxPlatesTotal = priorityDist ? 3 : (state.scale >= 24 ? 6 : 3);

    for (let dIdx = 0; dIdx < targetDists.length && targetPlates.length < maxPlatesTotal; dIdx += 1) {
      const dist = targetDists[dIdx];
      let dp = dist.sk ? streetPlatesCache.platesByDistrict?.[dist.sk] : null;
      if (!dp && dIdx === 0) {
        const cInfo = resolveFangCityInfo(dist);
        const attemptKey = `${dist.id}:${cInfo.code}`;
        if (cInfo.code && !discoveredDistrictAttempted.has(attemptKey)) {
          discoveredDistrictAttempted.add(attemptKey);
          dp = await discoverDistrictOnDemandHybrid(cInfo.code, dist, cInfo.altCountyCode);
          if (dp && typeof renderStreetSubRegions === "function") {
            renderStreetSubRegions();
            scheduleTransform({ forceLabels: true });
          }
        }
      }
      if (!dp) continue;
      if (dp.code) ensureCityShard(dp.code);

      if (dIdx === 0 && priorityPlateIdx >= 0 && dp.plates?.[priorityPlateIdx]?.u) {
        const pl = dp.plates[priorityPlateIdx];
        seenSlugs.add(pl.u);
        targetPlates.push({ dist, dp, pl, pIdx: priorityPlateIdx, d2: -1 });
      }
      const subInfo = typeof getDistrictSubItems === "function" ? getDistrictSubItems(dist) : null;
      const cells = subInfo && typeof computeStreetSeedsForDistrict === "function" ? computeStreetSeedsForDistrict(dist, subInfo) : null;
      const distCands = [];
      for (let i = 0; i < (dp.plates?.length || 0); i += 1) {
        const pl = dp.plates[i];
        if (!pl?.u || seenSlugs.has(pl.u)) continue;
        const cell = cells?.[i];
        const inView = cell ? (cell.lx >= vb.minX && cell.lx <= vb.maxX && cell.ly >= vb.minY && cell.ly <= vb.maxY) : false;
        const d2 = cell ? ((cell.lx - cPt.x) ** 2 + (cell.ly - cPt.y) ** 2) : ((dist.cx - cPt.x) ** 2 + (dist.cy - cPt.y) ** 2);
        distCands.push({ dist, dp, pl, pIdx: i, inView, d2 });
      }
      distCands.sort((a, b) => (b.inView ? 1 : 0) - (a.inView ? 1 : 0) || a.d2 - b.d2);
      const perDistCap = dIdx === 0 ? 3 : 2;
      let addedHere = 0;
      for (let i = 0; i < distCands.length && addedHere < perDistCap && targetPlates.length < maxPlatesTotal; i += 1) {
        const item = distCands[i];
        seenSlugs.add(item.pl.u);
        targetPlates.push(item);
        addedHere += 1;
      }
      if (!addedHere && dp.du && !seenSlugs.has(dp.du) && targetPlates.length < maxPlatesTotal) {
        seenSlugs.add(dp.du);
        targetPlates.push({ dist, dp, pl: { n: dist.name, u: dp.du, p: dist.price }, pIdx: -1, d2: 0 });
      }
    }

    for (let tIdx = 0; tIdx < targetPlates.length; tIdx += 1) {
      if (!liveExtras || signature !== lastHydration) return;
      const { dist, dp, pl, pIdx } = targetPlates[tIdx];
      const res = await loadPlateCommunitiesHybrid(pl.u, dp.code, dp.scaleFactor || 1, { distId: dist.id, plateIdx: pIdx, plateName: pl.n });
      if (res?.items?.length) {
        if (typeof refreshOpenTooltipIfAny === "function") refreshOpenTooltipIfAny();
        if (state.scale >= 15 && tIdx === 0) {
          res.items.slice(0, 6).forEach(it => enqueueCommunityDetailHydration(it, dp.scaleFactor || 1, dist.id, pIdx, pl.n));
        } else if (state.scale >= 22 && tIdx <= 2) {
          res.items.slice(0, 4).forEach(it => enqueueCommunityDetailHydration(it, dp.scaleFactor || 1, dist.id, pIdx, pl.n));
        }
      }
    }
    if (fangNormVersion !== before) scheduleMicroLayerRefresh(120);
  }, 300);
}

function findMatchingFangCommunityForName(rawName, nearDist, center) {
  if (!nearDist || !streetPlatesCache) return null;
  if (!restoredPlateNames) {
    restoredPlateNames = true;
    for (const [slug, entry] of Object.entries(xqBrowserCache.plates)) {
      if (isFresh(entry) && Array.isArray(entry.items) && !plateCommunitiesMemory.has(slug)) {
        const sf = streetMetaBySlug.get(slug)?.sf || 1;
        rememberPlateCommunities(slug, scaleCommunityItems(entry.items, sf), sf);
      }
    }
  }
  const norm = normalizeCommName(rawName);
  if (norm.length < 2) return null;
  const code = streetPlatesCache.platesByDistrict?.[nearDist.sk]?.code || resolveFangCityInfo(nearDist).code;
  const entry = code && fangNormByCity.get(code)?.get(norm);
  if (!entry || (entry.sk && entry.sk !== nearDist.sk)) return null;
  const it = entry.item;
  const detail = knownDetail(it) || null;
  if (center && detail?.lng && detail?.lat && haversineKm(...center, detail.lng, detail.lat) > 1.5) return null;
  return { ...entry, detail };
}
