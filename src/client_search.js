// Results, community search and navigation to a selected hit.
function rankingChange(r) {
  return metricMode === "newPrice" ? r.newYoy : r.yoy;
}

function sortPlaces(list) {
  return list.sort((a, b) => {
    if (sortMode === "metricAsc") return (effectiveMetricValue(a) ?? 1e12) - (effectiveMetricValue(b) ?? 1e12);
    if (sortMode === "chgDesc") return (pctNum(rankingChange(b)) ?? -999) - (pctNum(rankingChange(a)) ?? -999);
    if (sortMode === "chgAsc") return (pctNum(rankingChange(a)) ?? 999) - (pctNum(rankingChange(b)) ?? 999);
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

  // A borrowed price may be useful for locating a named place or a saved
  // selection. Repeating it for every child distorts the default ranking.
  const includeParents = q || scopeMode === "fav";
  return sortPlaces(
    places.filter(r => !(r.isDetail && r.dataLevel === "city") && (includeParents || !isInherited(r)) &&
      Number.isFinite(effectiveMetricValue(r)) && placeMatchesActiveFilters(r, q, prov))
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
      addItems(slug, normalItems(entry.items));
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
  if (r && city && !hit.isXf && !hit.detail?.lng && !keepView && r.sk === districtKey) {
    await ensureHomeCenters();
    if (token !== navigationRequest) return;
    const norm = normalizeCommName(hit.n);
    const site = districtHome(r, norm);
    const sample = verifiedNameMatch(fangNormByCity.get(hit.c)?.get(norm), districtKey);
    if (site && sample?.sk === districtKey && sample.item.id === hit.id) {
      return goToOsmHome({ ...site, city });
    }
  }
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

let searchCatalog = null, searchCatalogLoading = null, lastCatalogQuery = "";
async function warmMatchingCities(q) {
  const sig = provFilter.value + "/" + q;
  if (lastCatalogQuery === sig) return;
  lastCatalogQuery = sig;
  if (q.length < 2) return;
  if (!searchCatalog) {
    searchCatalogLoading ||= loadAsset("data/china_community_names.json", j =>
      j && typeof j === "object" && Object.entries(j).every(([k, v]) => PREWARMED_SHARD_CODES.has(k) && typeof v === "string"))
      .finally(() => { searchCatalogLoading = null; });
    searchCatalog = await searchCatalogLoading;
    if (sig !== lastCatalogQuery) return;
  }
  const local = qualifiedName(q);
  const choices = [];
  for (const code of PREWARMED_SHARD_CODES) {
    const city = communityCityNames.get(code);
    if (!withinSearchProvince(city)) continue;
    const same = local && local.city === cityForSearch(city);
    const names = searchCatalog?.[code];
    const needle = same ? local.name : q;
    if (!names?.includes(needle) && !names?.includes(q) && !same) continue;
    const exact = names && ("\n" + names + "\n").includes("\n" + needle + "\n");
    choices.push({ code, rank: same ? 3 : exact ? 2 : 1 });
  }
  choices.sort((a,b) => b.rank - a.rank);
  const missing = choices.slice(0, 6).filter(x => !cityShardCache.has(x.code));
  if (!missing.length) return;
  const loaded = await Promise.all(missing.map(x => ensureCityShard(x.code)));
  if (sig !== lastCatalogQuery || q !== search.value.trim().toLowerCase()) return;
  if (loaded.some(Boolean)) {
    renderRows(search.value, true);
    scheduleMicroLayerRefresh(60);
  }
}
function renderRows(filterText = "", keepLimit = false) {
  if (!keepLimit) rowsRenderLimit = 120;
  searchClear.style.display = filterText ? "block" : "none";
  const q = filterText.trim().toLowerCase();
  if (q.length >= 2 && !streetPlatesCache && !streetPlatesLoading) {
    ensureStreetPlatesLoaded().then(j => { if (j && search.value.trim()) renderRows(search.value); });
  }
  warmMatchingCities(q);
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
    (commHits.length ? ` + ${commHits.length} 小区` : (!plateHits.length && !metroHits.length ? (!q && scopeMode === "all" ? " · 不含沿用价" : `（${cfg.short}）`) : ""));

  const metroRowsHtml = metroHits.map((hit, idx) => {
    const lnTxt = hit.lines.slice(0, 2).map(l => l.n).join("/");
    return '<div class="row metroHitRow" data-metro-hit="' + idx + '">' +
      '<span class="rankNum">轨</span>' +
      '<span class="rowName"><small>' + escapeHtml(hit.city) + '</small>' + escapeHtml(typeof fmtMetroStationTitle === "function" ? fmtMetroStationTitle(hit.name) : hit.name + "站") + "</span>" +
      metroLineChip(hit.lines[0], lnTxt) +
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
    '<span class="levelBadge supplement">' + (hit.period ? '板块' : '目录参考') + '</span>' +
    '<span class="price">' + fmtWan(hit.p) + "</span>" +
    '<span class="rowDelta">' + escapeHtml(hit.m || hit.period || "月份不详") + "</span>" +
    '<span class="rowBtns"><button type="button" class="iconAct" data-plate-hit="' + idx + '">定位</button></span></div>'
  ).join("");

  const remaining = matched.length - visibleRows.length;
  const loadMoreHtml = remaining > 0
    ? '<button type="button" class="loadMoreBtn" data-load-more="1">展开更多区域（剩余 ' + fmt(remaining) + ' 个）</button>'
    : "";

  // A name can be located without an observation for the current metric.
  // Keep these rows out of the price ranking, filters, KPI and export.
  const unpriced = !marketFilterCount && activeBin < 0 && q.length >= 2 ? places.filter(r =>
    !(r.isDetail && r.dataLevel === "city") && !Number.isFinite(effectiveMetricValue(r)) &&
    [r.name, r.alias].some(n => n && (r.city + n + "|" + r.city.replace(/市$/, "") + n).toLowerCase().includes(q)) &&
    placeMatchesActiveFilters(r, q, provFilter.value)
  ).sort((a, b) => a.name.length - b.name.length).slice(0, 6) : [];
  const nameRows = unpriced.map(r => `<div class="row" data-id="${r.id}">
    <span class="rankNum">区</span>
    <span class="rowName"><small>${escapeHtml(r.city)}</small>${escapeHtml(r.name)}</span>
    <span class="rowMissing">${r.priceType === "new-only" ? "仅有新房参考" : "暂无" + escapeHtml(cfg.short)}</span>
    <span class="rowBtns"><button type="button" class="iconAct locBtn" data-id="${r.id}">定位</button></span></div>`).join("");
  if (nameRows) document.getElementById("listSummary").textContent += " · 另有 " + unpriced.length + " 处可定位";
  const estateRows = estateSearchRows(q);
  const noMatches = !estateRows && !matched.length && !nameRows && !areaRows && !metroRowsHtml && !commRowsHtml && !plateRowsHtml;
  const empty = noMatches ? '<div class="noResults"><b>没有匹配结果</b><p>试试省市或区县全名，也可以缩短小区名称，或清除筛选条件。</p><button type="button" data-lookup aria-haspopup="dialog">按小区名查价</button> <button type="button" data-clear-all>清除筛选</button></div>' : "";
  rows.innerHTML = empty + nameRows + estateRows + commRowsHtml + areaRows + plateRowsHtml + metroRowsHtml + visibleRows.map((r, idx) => {
    const val = effectiveMetricValue(r);
    const showMom = metricMode === "yoy";
    const chgRaw = showMom ? r.mom : rankingChange(r);
    const chgTitle = showMom ? "二手房环比" : metricMode === "newPrice" ? "新房同比" : "二手房同比";
    const chgN = pctNum(chgRaw);
    const chgCls = chgN > 0 ? "rowDelta up" : chgN < 0 ? "rowDelta down" : "rowDelta";
    const inCmp = compareIds.includes(r.id);
    const displayName = r.city === r.name ? escapeHtml(r.name) : `<small>${escapeHtml(r.city.replace(/市$/, ""))}</small>${escapeHtml(r.name)}`;
    return '<div class="row' + (r.id === activeId ? " active" : "") + '" data-id="' + r.id + '">' +
      '<span class="rankNum">' + (idx + 1) + "</span>" +
      '<span class="rowName">' + displayName + "</span>" +
      '<span class="' + levelClass(r) + '">' + levelText(r).slice(0, 2) + "</span>" +
      '<span class="price">' + (val !== null ? cfg.fmtMap(val) : "--") + "</span>" +
      '<span class="' + chgCls + '" title="' + chgTitle + '">' +
        (chgN == null ? "—" : '<span class="visuallyHidden">' + chgTitle + '</span>' + escapeHtml(chgRaw)) + "</span>" +
      '<span class="rowBtns">' +
        '<button type="button" class="iconAct cmpBtn' + (inCmp ? " inCompare" : "") + '" data-id="' + r.id + '" title="加入或移出对比" aria-pressed="' + inCmp + '">对比</button>' +
        '<button type="button" class="iconAct locBtn" data-id="' + r.id + '" title="地图飞往该区域">定位</button>' +
      "</span></div>";
  }).join("") + loadMoreHtml;
}

// Single delegated click listener on #rows (eliminates 1,800 per-row closures & querySelectors)
rows.addEventListener("click", e => {
  if (e.target.closest("[data-clear-all]")) { clearAllFilters(); return; }
  const refHit = e.target.closest("[data-estate-row]");
  if (refHit) { showEstateByIndex(refHit.dataset.estateRow); return; }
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
      clearTimeout(searchDebounce);
      search.value = "";
      renderRows("");
      visitStation(hit.mKey);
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
