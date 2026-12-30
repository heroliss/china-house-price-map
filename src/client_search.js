// Results, community search and navigation to a selected hit.
function sortPlaces(list) {
  return list.sort((a, b) => {
    if (sortMode === "metricAsc") return (effectiveMetricValue(a) ?? 1e12) - (effectiveMetricValue(b) ?? 1e12);
    if (sortMode === "chgDesc") return (pctNum(b.yoy ?? b.mom) ?? -999) - (pctNum(a.yoy ?? a.mom) ?? -999);
    if (sortMode === "chgAsc") return (pctNum(a.yoy ?? a.mom) ?? 999) - (pctNum(b.yoy ?? b.mom) ?? 999);
    if (sortMode === "yieldDesc") return (b.rentYield ?? -1) - (a.rentYield ?? -1);
    if (sortMode === "ptiAsc") return (a.priceToIncome ?? 999) - (b.priceToIncome ?? 999);
    return (effectiveMetricValue(b) ?? -1e12) - (effectiveMetricValue(a) ?? -1e12);
  });
}

function currentFilteredList(filterText = "") {
  const q = filterText.trim().toLowerCase();
  const prov = provFilter.value;
  const hasMapDimFilter = Boolean(q || prov || marketFilterCount || activeBin >= 0 || scopeMode !== "all" || rangeFilterDim);

  places.forEach(r => {
    if (!r.el) return;
    if (!hasMapDimFilter) { r.el.classList.remove("dimmed"); return; }
    const ok = placeMatchesActiveFilters(r, q, prov);
    r.el.classList.toggle("dimmed", !ok);
  });
  applyMicroLayerFilterDimming();

  return sortPlaces(
    places.filter(r => !(r.isDetail && r.dataLevel === "city") && Number.isFinite(effectiveMetricValue(r)) && placeMatchesActiveFilters(r, q, prov))
  );
}

function withinSearchProvince(city) {
  return !provFilter.value || cityForSearch(city)?.province === provFilter.value;
}

// Keep unqualified names too. A leading city name can be part of the name
// itself, as in a residential area named after another city.
function qualifiedName(query) {
  for (let size = Math.min(query.length - 2, 12); size >= 2; size--) {
    const city = cityForSearch(query.slice(0, size));
    if (city) return { city, name: query.slice(size).trim() };
  }
  return null;
}

function searchLoadedCommunities(queryLower) {
  if (!queryLower || queryLower.length < 2) return [];
  const qualified = qualifiedName(queryLower);
  const hits = [], seen = new Set();
  const addItems = (slug, items) => {
    if (!Array.isArray(items)) return;
    for (const it of items) {
      const cityName = communityCityNames.get(it.c);
      if (!withinSearchProvince(cityName)) continue;
      const n = it.n.toLowerCase();
      const needle = qualified && qualified.city === cityForSearch(cityName) ? qualified.name : queryLower;
      if (!n.includes(needle) && !n.includes(queryLower)) continue;
      const key = communityKey(it);
      if (seen.has(key)) continue;
      seen.add(key);
      const det = knownDetail(it);
      hits.push({ ...it, m: it.m || det?.mom || "--%", slug, cityName, detail: det,
        exact: n === needle || n === queryLower });
    }
  };
  for (const [slug, rec] of plateCommunitiesMemory) addItems(slug, rec.items);
  for (const [slug, entry] of Object.entries(xqBrowserCache.plates)) {
    if (!plateCommunitiesMemory.has(slug) && isFresh(entry)) {
      addItems(slug, scaleCommunityItems(entry.items, streetMetaBySlug.get(slug)?.sf || 1));
    }
  }
  return hits.sort((a, b) => Number(b.exact) - Number(a.exact) ||
    Number(!!b.detail?.lng) - Number(!!a.detail?.lng) || b.p - a.p).slice(0, 6);
}

async function flyToCommunitySearchHit(hit, keepView = false) {
  if (!hit) return;
  const token = ++navigationRequest;
  fineModeEnabled = true;
  const cache = await ensureStreetPlatesLoaded();
  if (token !== navigationRequest) return;
  const meta = streetMetaBySlug.get(hit.slug);
  const districtKey = meta?.code === hit.c && meta.sk;
  const city = cityForSearch(hit.cityName);
  let r = districtKey ? await lookupDistrict(districtKey, hit.cityName) : null;
  if (token !== navigationRequest) return;
  // City-wide lists (e.g. *_list_pinggu) have no reliable plate association.
  if (r && meta.plateIdx >= 0) selectStreetPlate(r.id, meta.plateIdx, !keepView && !hit.detail?.lng);
  else {
    r ||= city;
    if (!r) { showToast("缺少可核对的位置，暂时无法定位"); return; }
    selectRegion(r.id, !keepView && !hit.detail?.lng);
    if (r === city && !hit.detail?.lng) showToast("该样本缺少小区坐标，已定位到城市");
  }
  if (window.innerWidth <= 900) mapShell.scrollIntoView({ block: "start" });
  const dp = r.sk ? cache?.platesByDistrict?.[r.sk] : null;
  await inspectCommunityItem(r, dp, hit, !keepView);
}

let searchShardsWarmed = false;
function renderRows(filterText = "", keepLimit = false) {
  if (!keepLimit) rowsRenderLimit = 120;
  searchClear.style.display = filterText ? "block" : "none";
  const q = filterText.trim().toLowerCase();
  if (q.length >= 2 && !streetPlatesCache && !streetPlatesLoading) {
    ensureStreetPlatesLoaded().then(j => { if (j && search.value.trim()) renderRows(search.value); });
  }
  if (q.length >= 2 && !searchShardsWarmed && typeof ensureCityShard === "function") {
    searchShardsWarmed = true;
    Promise.all([...PREWARMED_SHARD_CODES].map(c => ensureCityShard(c)))
      .then(() => { if (search.value.trim().length >= 2) renderRows(search.value); });
  }

  searchOsmNames(q);
  // The compact name index is present before any province geometry has been mounted.
  if (q.length >= 2) {
    const provsToLoad = new Set(detailSources.filter(s => s.names?.includes(q)).map(s => s.prov));
    if (provFilter.value) provsToLoad.add(provFilter.value);
    regions.forEach(r => {
      if (`${r.province || ""}${r.city}${r.name}`.toLowerCase().includes(q) && r.province) provsToLoad.add(r.province);
    });
    if (plateSearchIndex.length && provsToLoad.size < 3) {
      for (let i = 0; i < plateSearchIndex.length && provsToLoad.size < 3; i += 1) {
        if (plateSearchIndex[i].searchKey.includes(q)) {
          const bc = regions.find(c => c.city.includes(plateSearchIndex[i].city) || c.name.includes(plateSearchIndex[i].city));
          if (bc?.province) provsToLoad.add(bc.province);
        }
      }
    }
    const chosen = provFilter.value ? [provFilter.value] : [...provsToLoad].slice(0, 5);
    for (const prov of chosen) {
      const src = detailSources.find(s => s.prov === prov);
      if (src && !assetPaused(src.url)) loadDetailSource(src);
    }
  }

  const cfg = activeColorConfig();
  const matched = currentFilteredList(filterText);
  lastRowFiltered = matched;
  if (budgetPopover.classList.contains("open")) describeMarketFilters();
  updateKPIs(matched);
  renderLocalDirectory();
  const visibleRows = matched.slice(0, rowsRenderLimit);

  let plateHits = [];
  if (q.length >= 2 && plateSearchIndex.length) {
    plateHits = plateSearchIndex
      .filter(item => item.searchKey.includes(q) && withinSearchProvince(item.city))
      .sort((a, b) => b.p - a.p)
      .slice(0, 8);
  }
  const commHits = q.length >= 2 ? searchLoadedCommunities(q) : [];
  const metroHits = q.length >= 2 && typeof searchMetroStations === "function" ? searchMetroStations(q) : [];
  const nearbyHits = q.length >= 2 && q === activeNameQuery
    ? osmSearchHits.filter(h => (!provFilter.value || h.city.province === provFilter.value) &&
      !commHits.some(c => c.n === h.name && cityForSearch(c.cityName) === h.city && c.detail?.lng)).slice(0, 7) : [];
  const areaRows = nearbyHits.map(h => '<div class="row commHitRow" data-osm-way="' + h.id + '">' +
    '<span class="rankNum">区</span><span class="rowName"><small>' + escapeHtml(h.city.label) + '</small>' + escapeHtml(h.name) +
    '</span><span class="levelBadge">地块</span><span class="price">看位置</span><span class="rowDelta"></span>' +
    '<span class="rowBtns"><button type="button" class="iconAct" aria-label="定位' + escapeHtml(h.name) + '">定位</button></span></div>').join("") +
    (nearbyHits.length ? '<a class="parcelCredit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">地块 © OpenStreetMap 贡献者</a>' : "");
  lastRowCommHits = commHits;
  lastRowPlateHits = plateHits;
  lastRowMetroHits = metroHits;

  document.getElementById("listSummary").textContent = `匹配 ${fmt(matched.length)} 个区域` +
    (nearbyHits.length ? ` · ${nearbyHits.length} 地块` : "") +
    (metroHits.length ? ` + ${metroHits.length} 地铁站` : "") +
    (plateHits.length ? ` + ${plateHits.length} 街道` : "") +
    (commHits.length ? ` + ${commHits.length} 小区` : (!plateHits.length && !metroHits.length ? `（${cfg.short}）` : ""));

  const metroRowsHtml = metroHits.map((hit, idx) => {
    const lnTxt = hit.lines.slice(0, 2).map(l => l.n).join("/");
    const mainCl = hit.lines[0]?.cl || "#0284c7";
    return '<div class="row metroHitRow" data-metro-hit="' + idx + '">' +
      '<span class="rankNum">轨</span>' +
      '<span class="rowName"><small>' + escapeHtml(hit.city) + '</small>' + escapeHtml(typeof fmtMetroStationTitle === "function" ? fmtMetroStationTitle(hit.name) : hit.name + "站") + "</span>" +
      '<span class="metroLineChip" style="background:' + mainCl + '">' + escapeHtml(lnTxt || "地铁") + "</span>" +
      '<span class="price">' + (hit.hub ? "枢纽" : hit.transfer ? "换乘" : "站点") + "</span>" +
      '<span class="rowDelta"></span>' +
      '<span class="rowBtns"><button type="button" class="iconAct" data-metro-hit="' + idx + '">定位</button></span></div>';
  }).join("");

  const commRowsHtml = commHits.map((hit, idx) =>
    '<div class="row commHitRow" data-comm-hit="' + idx + '">' +
    '<span class="rankNum">区</span>' +
    '<span class="rowName"><small>' + escapeHtml(hit.cityName || hit.detail?.areaRegion || hit.c.toUpperCase()) + '</small>' + escapeHtml(hit.n) + "</span>" +
    '<span class="levelBadge district">' + (hit.isXf ? "新房" : "小区") + "</span>" +
    '<span class="price">' + (hit.p ? fmtWan(hit.p) : "--") + "</span>" +
    '<span class="rowDelta">' + escapeHtml(hit.m || "--%") + "</span>" +
    '<span class="rowBtns"><button type="button" class="iconAct" data-comm-hit="' + idx + '">查看</button></span></div>'
  ).join("");

  const plateRowsHtml = plateHits.map((hit, idx) =>
    '<div class="row plateHitRow" data-plate-hit="' + idx + '">' +
    '<span class="rankNum">街</span>' +
    '<span class="rowName"><small>' + escapeHtml(hit.city + "·" + hit.district.replace(/[区县市]$/, "")) + '</small>' + escapeHtml(hit.n) + "</span>" +
    '<span class="levelBadge supplement">街道</span>' +
    '<span class="price">' + fmtWan(hit.p) + "</span>" +
    '<span class="rowDelta">' + escapeHtml(hit.m || "--%") + "</span>" +
    '<span class="rowBtns"><button type="button" class="iconAct" data-plate-hit="' + idx + '">定位</button></span></div>'
  ).join("");

  const remaining = matched.length - visibleRows.length;
  const loadMoreHtml = remaining > 0
    ? '<button type="button" class="loadMoreBtn" data-load-more="1">展开更多区域（剩余 ' + fmt(remaining) + ' 个）</button>'
    : "";

  const noMatches = !matched.length && !areaRows && !metroRowsHtml && !commRowsHtml && !plateRowsHtml;
  const empty = noMatches ? '<div class="noResults"><b>没有匹配结果</b><p>试试省市或区县全名，也可以缩短小区名称，或清除筛选条件。</p><button type="button" data-clear-all>清除筛选</button></div>' : "";
  rows.innerHTML = empty + commRowsHtml + areaRows + plateRowsHtml + metroRowsHtml + visibleRows.map((r, idx) => {
    const val = effectiveMetricValue(r);
    const chgRaw = metricMode === "yoy" ? (r.mom || "--%") : (r.yoy || r.mom || "--%");
    const chgN = pctNum(chgRaw);
    const chgCls = chgN > 0 ? "rowDelta up" : chgN < 0 ? "rowDelta down" : "rowDelta";
    const inCmp = compareIds.includes(r.id);
    const displayName = r.city === r.name ? escapeHtml(r.name) : `<small>${escapeHtml(r.city.replace(/市$/, ""))}</small>${escapeHtml(r.name)}`;
    return '<div class="row' + (r.id === activeId ? " active" : "") + '" data-id="' + r.id + '">' +
      '<span class="rankNum">' + (idx + 1) + "</span>" +
      '<span class="rowName">' + displayName + "</span>" +
      '<span class="' + levelClass(r) + '">' + levelText(r).slice(0, 2) + "</span>" +
      '<span class="price">' + (val !== null ? cfg.fmtMap(val) : "--") + "</span>" +
      '<span class="' + chgCls + '">' + escapeHtml(chgRaw) + "</span>" +
      '<span class="rowBtns">' +
        '<button type="button" class="iconAct cmpBtn' + (inCmp ? " inCompare" : "") + '" data-id="' + r.id + '" title="加入或移出对比" aria-pressed="' + inCmp + '">对比</button>' +
        '<button type="button" class="iconAct locBtn" data-id="' + r.id + '" title="地图飞往该区域">定位</button>' +
      "</span></div>";
  }).join("") + loadMoreHtml;
}

// Single delegated click listener on #rows (eliminates 1,800 per-row closures & querySelectors)
rows.addEventListener("click", e => {
  if (e.target.closest("[data-clear-all]")) { clearAllFilters(); return; }
  const osmHit = e.target.closest("[data-osm-way]");
  if (osmHit) {
    const hit = osmSearchHits.find(h => String(h.id) === osmHit.dataset.osmWay);
    if (hit) goToOsmHome(hit);
    return;
  }
  const moreBtn = e.target.closest("[data-load-more]");
  if (moreBtn) { rowsRenderLimit += 200; renderRows(search.value, true); return; }
  const metroEl = e.target.closest("[data-metro-hit]");
  if (metroEl) {
    const hit = lastRowMetroHits[Number(metroEl.dataset.metroHit)];
    if (hit) {
      navigationRequest++;
      if (typeof metroVisible !== "undefined" && !metroVisible && toggleMetroButton) toggleMetroButton.click();
      focusLonLat(hit.lon, hit.lat, Math.max(state.scale, 440), true);
      showToast(`已定位 ${hit.city}·${typeof fmtMetroStationTitle === "function" ? fmtMetroStationTitle(hit.name) : hit.name + "站"}`);
    }
    return;
  }
  const commEl = e.target.closest("[data-comm-hit]");
  if (commEl) { flyToCommunitySearchHit(lastRowCommHits[Number(commEl.dataset.commHit)]); return; }
  const plateEl = e.target.closest("[data-plate-hit]");
  if (plateEl) { flyToPlateHit(lastRowPlateHits[Number(plateEl.dataset.plateHit)]); return; }
  const locBtn = e.target.closest(".locBtn");
  if (locBtn) { locateRegion(locBtn.dataset.id); return; }
  const cmpBtn = e.target.closest(".cmpBtn");
  if (cmpBtn) { toggleCompare(cmpBtn.dataset.id); return; }
  const rowEl = e.target.closest(".row[data-id]");
  if (rowEl) selectRegion(rowEl.dataset.id, false);
});
