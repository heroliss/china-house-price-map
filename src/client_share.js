// Shares are built from explicitly public map state. Never forward arbitrary URL parameters.
function publicMapUrl(includeStops) {
  const url = new URL(location.href);
  url.search = "";
  url.hash = "";
  const q = url.searchParams;
  q.set("metric", metricMode);
  if (activeSampleScope() !== "auto") q.set("evidence", activeSampleScope());
  if (distanceRules.size && state.scale >= osmThreshold()) q.set("near", rulesForLink());
  if (metricMode === "estRent") q.set("layout", rentLayout);
  if (datedFilter()) q.set("dated", "1");
  if (rentMap() && !directoryPanel.hidden && !signedDirectory.hidden && signedDirectory.open) {
    q.set("signed", "1");
    if (signedRooms.value) q.set("signedRooms", signedRooms.value);
  }
  if (offerDays()) q.set("days", String(offerDays()));
  if (activeSaleBand() >= 0) q.set("saleBand", String(activeSaleBand()));
  if (activeRentalBand() >= 0) q.set("rentBand", String(activeRentalBand()));
  if (colorScaleMode === "global") q.set("scale", "global");
  else if (includeStops && !isDivergingMetric()) {
    q.set("cuts", activeColorConfig().breaks.slice(1, 8).map(v => Number(v.toFixed(9))).join(","));
  }
  if (timelineActive && tlMonths[tlIndex]) {
    q.set("month", tlMonths[tlIndex]);
    if (tlMode === "cumChg") q.set("change", "1");
  }
  return url;
}

function setLinkPosition(url, lon, lat, scale) {
  url.searchParams.set("lng", lon.toFixed(6));
  url.searchParams.set("lat", lat.toFixed(6));
  url.searchParams.set("z", scale.toFixed(2));
}

async function copyShareLink(r) {
  const url = publicMapUrl(colorScaleMode === "locked");
  const q = url.searchParams;
  q.set("region", r.city + "|" + r.name);
  q.set("province", r.province);
  let [lon, lat] = svgToLonLat(r.cx, r.cy);
  let scale = Math.max(state.scale, r.isDetail ? 22 : 5);
  const sample = selectedCommunityDetail;
  if (!selectedMicroCompound?.osmId && sample?.sampleDate && sample.regionId === r.id) {
    q.set("sample", communityKey(sample));
  }
  if (selectedMicroCompound?.osmId) {
    q.set("osm", String(selectedMicroCompound.osmId));
    [lon, lat] = selectedMicroCompound.center;
    scale = Math.max(scale, 720);
  } else if (selectedCommunityDetail?.lng && selectedCommunityDetail.lat) {
    lon = selectedCommunityDetail.lng;
    lat = selectedCommunityDetail.lat;
    scale = Math.max(scale, 380);
  } else if (selectedPlateInfo?.distId === r.id) {
    q.set("plate", selectedPlateInfo.n);
    const sub = getDistrictSubItems(r);
    const cell = sub && computeStreetSeedsForDistrict(r, sub)?.[selectedPlateInfo.pIdx];
    if (cell) [lon, lat] = svgToLonLat(cell.lx, cell.ly);
    scale = Math.max(scale, 30);
  }
  setLinkPosition(url, lon, lat, scale);
  try { history.replaceState(null, "", url.href); } catch (_) {}
  try {
    await navigator.clipboard.writeText(url.href);
    showToast("已复制地图链接");
  } catch (_) {
    if (location.href === url.href) showToast("无法访问剪贴板，可复制地址栏中的链接");
    else window.prompt("复制地图链接", url.href);
  }
}

// Unlike a dossier link this intentionally shares the actual viewport.
// Preview the position first. Keep a selectable link if clipboard access fails.
function previewViewportLink() {
  const dialog = scoutNode("viewShareDialog"), position = svgToContent(svgCenterPoint());
  const [lon, lat] = svgToLonLat(position.x, position.y);
  const z = state.scale;
  if (!AtlasGeo.validPoint(lon, lat) || lon < 70 || lon > 140 || lat < 2 || lat > 56) {
    showToast("请先将地图中心移到覆盖范围内");
    return;
  }
  const r = containingRegion(position.x, position.y);
  const place = r ? [...new Set([cityNameFor(r), r.name])].filter(Boolean).join(" · ") : "地图中心";
  scoutNode("viewShareCenter").textContent = place + " · " + lon.toFixed(5) + ", " + lat.toFixed(5);
  scoutNode("viewShareRules").textContent = [
    coverageOn() ? (coveragePairs ? "买租覆盖" : "地图取值") : "",
    coverageOn() && coverageFocus ? "突出" + scoutNode("coverageRatio").textContent : "",
    METRIC_CONFIGS[metricMode].short,
    activeSampleScope() === "auto" ? "" : sampleMenus[metricMode]?.[activeSampleScope()],
    metricMode === "estRent" ? RENT_LAYOUTS[rentLayout].short : "", rentalBandText() || saleBandText(),
    offerWindowLabel() || (datedFilter() ? "仅有房源日期" : ""), ruleSummary(),
  ].filter(Boolean).join(" · ");
  const output = scoutNode("viewShareUrl"), copy = scoutNode("copyViewShare");
  const lock = scoutNode("viewShareLock"), check = lock.querySelector("input");
  lock.hidden = isDivergingMetric() || colorScaleMode === "global" || !activeColorConfig().isDynamic;
  const hint = scoutNode("viewShareLockHint");
  const missing = fineModeEnabled && state.scale >= osmThreshold() && colorScaleMode !== "locked" &&
    (marketBusy() || marketOffline() || osmLoading || osmUnavailable || osmPartial);
  hint.hidden = !missing || isDivergingMetric() || colorScaleMode === "global";
  if (!hint.hidden) hint.textContent = "预览时小区数据尚未齐全，链接默认按打开时的视野分档。需要固定完整分档时，请在数据加载后重新分享。";
  check.checked = !lock.hidden && !missing;
  const url = publicMapUrl(!lock.hidden);
  setLinkPosition(url, lon, lat, z);
  if (coverageOn()) {
    url.searchParams.set("coverage", coveragePairs ? "pairs" : "price");
    if (coverageFocus) url.searchParams.set("highlight", coverageFocus);
  }
  const breaks = url.searchParams.get("cuts");
  const refresh = () => {
    if (breaks && check.checked) url.searchParams.set("cuts", breaks);
    else url.searchParams.delete("cuts");
    output.value = url.href;
    copy.textContent = "复制链接";
  };
  check.onchange = refresh;
  refresh();
  output.onclick = () => output.select();
  scoutNode("closeViewShare").onclick = () => dialog.close();
  copy.onclick = async () => {
    const text = output.value;
    try {
      await navigator.clipboard.writeText(text);
      if (output.value === text) copy.textContent = "已复制";
    } catch (_) {
      if (dialog.open && output.value === text) {
        output.focus();
        output.select();
        copy.textContent = "请手动复制";
      }
    }
  };
  dialog.showModal();
}

async function openSharedView() {
  const token = navigationRequest;
  const q = new URLSearchParams(location.search);
  if (q.has("estate")) return openSharedEstate(q.get("estate"), token);
  const metric = q.get("metric");
  const scope = q.get("evidence");
  datedLeasesOnly = metric === "estRent" && q.get("dated") === "1" && (scope === null || Object.hasOwn(sampleMenus.estRent, scope)) && q.get("layout") !== "room";
  const days = HomeMarket.offerWindows.find(n => String(n) === q.get("days")) || 0;
  leaseDays = datedLeasesOnly ? days : 0;
  saleDays = metric === "resale" && scope === "verified" ? days : 0;
  const saleSize = q.get("saleBand");
  dealSize = metric === "resale" && saleScope(scope) &&
    /^[0-4]$/.test(saleSize) ? Number(saleSize) : -1;
  const size = q.get("rentBand");
  rentalSize = metric === "estRent" && ["layout", "layout3"].includes(scope) &&
    HomeMarket.layoutKeys.includes(q.get("layout")) && /^[0-4]$/.test(size) ? Number(size) : -1;
  if (Object.hasOwn(sampleMenus, metric) && Object.hasOwn(sampleMenus[metric], scope)) sampleScopes[metric] = scope;
  if (metric === "estRent" && Object.hasOwn(RENT_LAYOUTS, q.get("layout"))) {
    rentLayout = q.get("layout");
    syncEstRentMetricConfig();
  }
  if (metric && Object.hasOwn(METRIC_CONFIGS, metric)) {
    document.querySelector('.metricTab[data-metric="' + metric + '"]')?.click();
  }
  const lng = Number(q.get("lng")), lat = Number(q.get("lat")), z = Number(q.get("z") || 4.5);
  const validLocation = AtlasGeo.validPoint(lng, lat) && lng >= 70 && lng <= 140 && lat >= 2 && lat <= 56 &&
    Number.isFinite(z) && z >= minScale && z <= maxScale;
  if (validLocation && z >= osmThreshold()) {
    if (q.get("signed") === "1" && !scope && !datedLeasesOnly && metric === "estRent" &&
        q.get("layout") !== "room" && !q.has("near") && !q.has("osm") && !q.has("region")) {
      requestSignedList(q.get("signedRooms"));
    }
    const near = q.get("near");
    if (near && near.length <= 120 && near.includes("stop.")) {
      await ensureMetroLoaded();
      if (token !== navigationRequest) return;
    }
    loadRules(near);
  }
  if (validLocation) focusLonLat(lng, lat, z, false);
  else if (q.has("view")) applyPreset(q.get("view"), false);

  if (q.has("month") && ["resale", "newPrice"].includes(metric)) {
    await toggleTimelineButton.onclick();
    if (token !== navigationRequest) return;
    const index = tlMonths.indexOf(q.get("month"));
    if (index >= 0 && timelineActive) {
      tlIndex = index;
      tlMode = q.get("change") === "1" ? "cumChg" : "price";
      syncTimelineUI();
    }
  }
  if (metric && metric === metricMode && !isDivergingMetric() && q.get("scale") === "global") {
    setColorScaleMode("global", true);
  } else if (metric && metric === metricMode && !isDivergingMetric() && q.has("cuts") &&
      (!q.has("month") || (timelineActive && tlMonths[tlIndex] === q.get("month")))) {
    const stops = AtlasMath.readScaleStops(q.get("cuts"), baseColorConfig().unit);
    if (stops) lockCurrentScale(stops, true);
  }
  if (!q.has("region")) {
    if (validLocation && z >= osmThreshold() && !q.has("osm") && !q.has("sample") && !q.has("plate")) {
      openSharedCoverage(q.get("coverage"), q.get("highlight"));
    }
    return;
  }
  const [city, name] = q.get("region").split("|");
  if (!city || !name) return;
  const match = r => r.city === city && (r.name === name || r.alias === name) && (!q.get("province") || r.province === q.get("province"));
  let target = places.find(match);
  if (!target) {
    const base = regions.find(r => r.name === city);
    const source = detailSources.find(s => s.prov === (q.get("province") || base?.province)) ||
      detailSources.find(s => s.names?.includes(city.replace(/市$/, "") + name));
    if (source) await loadDetailSource(source);
    target = places.find(match);
  }
  if (token !== navigationRequest) return;
  if (!target) { showToast("当前快照没有找到分享的区域"); return; }
  if (validLocation && /^-?[1-9]\d{0,14}$/.test(q.get("osm") || "")) {
    await goToOsmHome({ id: Number(q.get("osm")), lat, lon: lng, city: target, zoom: z });
    return;
  }
  const sample = /^(xf:)?([a-z0-9]{1,30}):(\d{1,22})$/.exec(q.get("sample") || "");
  if (sample && PREWARMED_SHARD_CODES.has(sample[2])) {
    const city = cityOf(target);
    if (city && cityForSearch(communityCityNames.get(sample[2])) === city) {
      const [shard] = await Promise.all([ensureCityShard(sample[2]), ensureStreetPlatesLoaded()]);
      if (token !== navigationRequest) return;
      for (const [slug, items] of Object.entries(shard?.plates || {})) {
        if (!items.some(it => communityKey(it) === sample[0])) continue;
        const hit = plateCommunitiesMemory.get(slug)?.items.find(it => communityKey(it) === sample[0]);
        if (!hit) continue;
        await flyToCommunitySearchHit({ ...hit, slug, cityName: shard.city, detail: knownDetail(hit) }, validLocation);
        return;
      }
      showToast("当前快照没有这个小区样本，已打开所在区域");
    }
  }
  if (q.has("plate") && target.sk) {
    const cache = await ensureStreetPlatesLoaded();
    if (token !== navigationRequest) return;
    const idx = cache?.platesByDistrict?.[target.sk]?.plates?.findIndex(p => p.n === q.get("plate")) ?? -1;
    if (idx >= 0) { selectStreetPlate(target.id, idx, !validLocation); return; }
  }
  selectRegion(target.id, !validLocation);
}

function downloadFile(blob, filename) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

function csvCell(value) {
  let s = String(value ?? "");
  if (typeof value === "string" && /^\s*[=+\-@]/.test(s) && !/^[+-]?\d+(\.\d+)?%?$/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}

function downloadCsv(data, name) {
  const csv = data.map(row => row.map(csvCell).join(",")).join("\r\n");
  downloadFile(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }), name.replaceAll("/", "每") + ".csv");
}

// Export the same filtered, sorted list that supplies the page buttons.
// Never include a personal location, cached response body or connection URL.
function exportParcelCsv() {
  renderLocalDirectory();
  if (!directoryItems.length) { showToast("没有符合筛选的小区"); return; }
  const cfg = activeColorConfig();
  const label = timelineActive ? tlMonths[tlIndex] + " 走势折算" :
    listedRent() ? rentCaption() : metricMode === "estRent" ? RENT_LAYOUTS[rentLayout].label + " 月租参考" :
      metricMode === "newPrice" ? "按区域比例推算新房价" : cfg.short;
  const data = [["省份", "城市", "区域", "小区", "板块参考", label + "(" + cfg.unit + ")", "当前数值是否估算",
    "二手参考(元/㎡)", "二手价格依据", "平台原始单价(元/㎡)", "小区样本快照日", "所属区域采集日",
    "地块来源", "开放地图许可", "本次范围", "平台样本来源", "2公里内同区参考样本数", "最近样本约距(米)", "2公里内板块参考点数", "售价估算依据", "另按周边挂牌估算(元/㎡)", "另按周边挂牌估算的小区数",
    "挂牌日期筛选", "挂牌回溯截止日", "二手来源", "二手样本数", "二手样本期间", "买卖面积筛选", "公开成交中位数(元/㎡)", "公开成交笔数", "公开成交期间", "公开成交来源", "成交平均面积(㎡)",
    "成交小区原名", "仅采用单组统计的片区", "其他写法未合并笔数",
    ...HomeMarket.saleAreas.flatMap(label => [label + "成交中位数(元/㎡)", label + "成交笔数"]),
    "平台签约中位数(元/㎡)", "平台签约笔数", "签约日期范围", "签约平均面积(㎡)", "签约小区原名", "签约核对日", "签约来源", "签约页面",
    "中原成交折合中位数(元/㎡)", "中原成交笔数", "中原成交日期", "中原成交平均面积(㎡)", "中原小区原名", "中原片区", "中原核对日", "中原来源", "中原成交示例页",
    "我爱我家成交中位数(元/㎡)", "我爱我家成交笔数", "我爱我家成交日期", "我爱我家成交平均面积(㎡)", "我爱我家小区原名", "我爱我家成交核对日", "我爱我家成交列表",
    "我爱我家租赁签约中位数（未区分整租与合租）", "租赁签约核对日", "租赁签约列表",
    "在售挂牌中位数(元/㎡)", "在售挂牌条数", "在售核对日", "在售挂牌来源", "挂牌日期范围", "示例挂牌链接", "示例挂牌日期核对页",
    "示例挂牌平台", "示例挂牌日期", "示例挂牌日期类型", "示例挂牌室数", "示例挂牌面积(㎡)", "示例挂牌单价(元/㎡)", "示例挂牌总价(万)", "挂牌面积中位数(㎡)", "在售最低单价(元/㎡)", "在售最高单价(元/㎡)", "成交和挂牌单价高低比≥1.5",
    "房天下小区参考价(元/㎡)", "房天下参考日期", "房天下页面",
    "住宅榜单参考价(元/㎡)", "榜单更新日", "榜单核对日", "榜单名次", "榜单来源", "榜单链接",
    "58 二手月均(元/㎡)", "参考月份", "月均核对日", "平台小区名", "月均参考来源", "逐月单价(元/㎡)",
    "各来源单价高低比", "最高单价来源", "最低单价来源",
    "整租中位单价(元/㎡·月)", "整租最低单价(元/㎡·月)", "整租最高单价(元/㎡·月)", "整租挂牌条数", "整租核对日", "整租来源", "整租房源日期范围", "示例来源", "示例卧室数", "示例面积(㎡)", "示例原始月租(元)", "示例房源链接", "示例房源日期", "示例日期类型", "月租计算依据",
    "附近整租样本小区数", "其中可比租售小区数", "最近整租小区约距(米)", "其中未标日期的整租小区数", "估租采用的区级月报单价(元/㎡·月)",
    "整套挂牌月租面积档", ...HomeMarket.layoutKeys.flatMap(key =>
      ["整租月租中位数(元)", "整租条数", "最低月租(元)", "最高月租(元)", "标注面积条数", "最小面积(㎡)", "面积中位数(㎡)", "最大面积(㎡)", "挂牌来源", "核对日期", "房源日期范围", "示例链接", "示例房源日期", "示例日期类型", "最低月租房源", "最低月租面积(㎡)", "最低月租示例日期", "最低月租日期类型"].map(label => RENT_LAYOUTS[key].short + label)),
    "小区历史参考来源", "参考价页码", "历史参考所在街镇", "2022年小区租金参考(元/㎡·月)", "2025年广州参考租金(元/㎡·月)", "2024年中山参考租金(元/㎡·月)", "2022年城中村各户型参考(元/月)",
    "专项住房类型", "专项住房披露日", "适用范围（非市场价）", "专项住房来源",
    "专项住房报告季度", "专项住房均价口径", "专项住房均价（元/㎡·月）",
    "项目用途提示", "项目适用范围", "用途资料来源", "用途资料链接", "相关分期的成交中位数（不合并）", "分期统计期间", "分期成交来源",
    "暂未采纳的价格记录", ...reportColumns,
    ...[...distanceRules].map(([k, m]) => m < 0 ? ruleText(k, m) + "（不排除漏标）" : ruleLabel(k) + "最近直线距离(米)")]];
  const dateKind = HomeMarket.dateBasis;
  for (const row of directoryItems) {
    const rec = directoryRecord(row);
    const region = row.dist;
    const sample = row.pin ? rec : rec?.matchedItem;
    const basis = row.pin ? "带坐标样本" : rec?.matchedItem ?
      (rec.matchDistrict ? "同区同名样本" : "同城同名样本") : parcelBasis(rec);
    const h = row.market, { rent, ask, deal, contract, centanet, ijSale, ijRents } = h || {};
    const fang = sample || rec?.fangQuote;
    const history = rentalGuide(h);
    const spread = HomeMarket.spread(h, fang?.p ?? fang?.price);
    const bucket = rentMap() ? rentalOffer(h) : rent || (h?.layouts && Object.values(h.layouts)[0]);
    const ex = bucket?.example;
    const raw = sample?.rp ?? sample?.p ?? sample?.price ?? sample?.rawSample;
    const osm = AtlasOsm.sourceUrl(rec?.osmId);
    data.push([
      region?.province, cityNameFor(region), region?.isDetail ? region.name : "", row.name, rec?.plateName,
      row.value, row.estimated || timelineActive || (metricMode !== "resale" && !monthlyQuote(h)) ? "是" : "否", row.price, basis,
      raw || "", publicSampleDate(sample), region?.priceDate,
      osm, osm ? "© OpenStreetMap 贡献者 · ODbL 1.0" : "",
      incompleteDistanceData() ? "视野内部分已加载小区" : "视野内已加载小区",
      priceLink(rec, sample), rec?.evidence?.samples, rec?.evidence?.nearest, rec?.evidence?.boards,
      localBasis(rec?.evidence), rec?.evidence?.listing?.price, rec?.evidence?.listing?.samples,
      h?.windowLabel, h?.windowEnd, priceChannel(row.pin ? row : rec), h?.[row.priceSource]?.count, saleDate(rec) || publicSampleDate(sample),
      saleBandText() || "不限", deal?.value, deal?.count, deal ? h.period.start + " 至 " + h.period.last : "", deal ? "open深楼市（星房谈） " + openSalesLink + " · 口径 " + openSalesScope : "", deal?.meanArea,
      deal?.name, deal?.partialPlate, deal?.omitted,
      ...HomeMarket.saleAreas.flatMap((_, i) => {
        const band = deal?.bands?.find(t => t.band === i);
        return [band?.value, band?.count];
      }),
      contract?.value, contract?.count, salePeriod(contract), contract?.meanArea, contract?.name, contract?.at,
      contract ? "房天下小区签约（公开报送，可能与经纪成交重合）" : "", contractLinks(h).join(" "),
      centanet?.value, centanet?.count, salePeriod(centanet), centanet?.meanArea, centanet?.name, centanet?.zone, centanet?.at,
      centanet ? "深圳中原（含其他渠道，按总价和面积折合，可能与其他来源重合）" : "", centanetLink(h),
      ijSale?.value, ijSale?.count, salePeriod(ijSale), ijSale?.meanArea, ijSale?.name, ijSale?.at, HomeMarket.agencyLink(h, ijSale),
      ijRents?.map(signedRentText).join("；"), ijRents?.map(g => g.at).join("；"), ijRents?.map(g => HomeMarket.agencyLink(h, g)).join(" "),
      ask?.value, ask?.count, rentObservation(ask), askSources(ask), salePeriod(ask), askLink(h), askDetailLink(h),
      ask ? askExampleLabel(ask) : "", ask?.example?.date, ask?.example ? askDateBasis(ask) : "", ask?.example?.rooms,
      ask?.example?.area, ask?.example?.amount, ask?.example?.total, ask?.medianArea, ask?.min, ask?.max, ask && (deal || contract || centanet || ijSale) ? (HomeMarket.priceGap(h) ? "是" : "否") : "",
      fang?.p ?? fang?.price, publicSampleDate(fang), fang ? boardUrl(publicSampleRecord(fang)?.slug) : "",
      h?.board?.value, h?.board?.date, h?.board?.at, h?.board?.rank, rankName(h?.board), rankLink(h),
      h?.trend?.value, h?.trend?.month, h?.trend?.at, h?.trend?.name, HomeMarket.trendUrl(h?.trend, h?.code),
      h?.trend && HomeMarket.trendSeries(h.trend).map(q => q.date + " " + q.value).join(" / "),
      spread ? Number(spread.multiple.toFixed(3)) : "", spread?.high, spread?.low,
      rent?.value, rent?.min, rent?.max, rent?.count, rentObservation(rent), leaseSources(rent), rent ? (salePeriod(rent) || "未标日期") : "", ex && leaseBrand(ex), ex?.rooms, ex?.area, ex?.amount, leaseLink(h, ex), ex ? ex.date || "未标日期" : "", dateKind(ex),
      monthlyQuote(h) ? rentCaption(h) + " · 整套月租中位数" : rentMap() ? (rentalOffer(h) ? rentCaption(h) : homeRentEstimate(h) ? rentEstimateBasis(homeRentEstimate(h)) + "估算" : "租售比推算") + " · " + RENT_LAYOUTS[rentLayout].eqSqm + "㎡" : "",
      homeRentEstimate(h)?.samples, homeRentEstimate(h)?.paired, homeRentEstimate(h)?.nearest, homeRentEstimate(h)?.undated, homeRentEstimate(h)?.districtRent,
      rentalBandText() || "不限", ...HomeMarket.layoutKeys.flatMap(key => {
        const g = leaseGroupInView(h?.layouts?.[key]);
        const a = HomeMarket.layoutAreas(g);
        const low = g?.low || (g && g.min === g.example.amount ? g.example : null);
        return [g?.value, g?.count, g?.min, g?.max, g ? a?.count || 0 : "", a?.min,
          a ? Number(a.median.toFixed(2)) : "", a?.max, leaseSources(g), rentObservation(g), g ? (salePeriod(g) || "未标日期") : "", g ? leaseLink(h, g.example) : "", g ? g.example.date || "未标日期" : "", dateKind(g?.example),
          low ? leaseLink(h, low) : "", low?.area, low ? low.date || "未标日期" : "", dateKind(low)];
      }),
      history?.url || (h?.village ? villageLink : ""), h?.guide?.page || h?.village?.page, h?.guide?.street || h?.village?.street,
      history?.year === 2022 ? history.summary : "", history?.year === 2025 ? history.summary : "", history?.year === 2024 ? history.summary : "",
      h?.village?.values.map((x, i) => x && villageTypes[i] + x).filter(Boolean).join(" · "),
      h?.program?.kind, h?.program?.date, h?.program?.note, h?.program?.url,
      h?.program?.operation?.period, h?.program?.operation?.basis, h?.program?.operation?.rate,
      h?.usage?.kind, h?.usage?.note, h?.usage?.source, h?.usage?.url,
      partSalesText(h?.partSales), h?.partSales ? h.period.start + " 至 " + h.period.last : "", h?.partSales ? openSalesLink : "",
      priceCheckNotes(rec).join("。"), ...rentReportFields(region),
      ...row.nearby.map(m => m == null ? "范围内未见标记" : m),
    ]);
  }
  downloadCsv(data, "视野小区-" + label);
  showToast("已导出 " + fmt(directoryItems.length) + " 个小区，含价格依据");
}

function exportCsv() {
  const list = currentFilteredList(search.value);
  if (!list.length) { showToast("没有可导出的区域，请调整筛选条件"); return; }
  const cfg = activeColorConfig();
  const label = cfg.short + "(" + cfg.unit + ")" + (timelineActive ? " " + tlMonths[tlIndex] : "");
  const data = [["省份", "城市或上级区域", "区域", "层级口径", label, "二手参考(元/㎡)", "新房参考(元/㎡)",
    "新房是否估算", "环比", "同比", "年租金回报率(%)", "房价收入比(年)", "距峰值(%)", "价格采集日", "指标采集日", "数据来源", "月度口径", "指标说明", "二手统计月", "新房统计月", "价差统计月", "价差二手均价", "价差新房均价", "月均价来源", "挂牌对照", "挂牌采集日", "二手复核说明", "新房复核说明", "新房采集日", "统计范围", "统计期", "原币单价", "原币", "折合人民币汇率", "登记笔数", "新房来源链接",
    "二手对照来源", "二手对照价格(元/㎡)", "二手对照统计月", "二手对照采集日", "二手对照原页", "与房天下同月的聚汇二手价(元/㎡)", "对照价说明",
    "租金统计范围", "租金起始月", "租金截至月", "原币月租单价", "租金折算汇率", "租金样本数", "租金统计链接", "租金统计采集日", ...reportColumns]];
  for (const r of list) data.push([
    r.province, cityNameFor(r), r.name, levelText(r), effectiveMetricValue(r), r.price, r.newPrice,
    r.newPrice ? (r.newPriceEstimated ? "是" : "否") : "", r.mom, r.yoy, r.rentYield, r.priceToIncome,
    r.drawdownPct, r.priceDate, r.fundDate, r.source,
    timelineActive ? (trendIsLocal(r) ? "月度样本" : "上级走势折算") : "",
    r.stat ? r.quality : isInherited(r) ? "使用城市均价" : r.price && !r.rentYield ? "租金按上级或城市中位数推算" : "",
    r.period, r.newPeriod, r.paired?.[0], r.paired?.[1], r.paired?.[2], r.marketUrl, r.fallbackPrice, r.fallbackDate,
    priceReview(r.review, "二手", r.period), priceReview(r.newReview, "新房", r.newPeriod), r.newDate,
    r.stat?.area, r.stat && publicPriceSummary(r.stat).statPeriod, r.stat?.raw, r.stat && publicPriceSummary(r.stat).unit,
    r.stat?.rate, r.stat?.count, r.newUrl,
    r.alternate?.source, r.alternate?.p, r.alternate?.period, r.alternate?.date, r.alternate?.url, r.alternate?.matched, r.alternate?.singleMatch ? "接近榜单唯一样本，仅供对照" : "",
    r.stat?.lease?.area, r.stat?.lease?.start, r.stat?.lease?.period, r.stat?.lease?.raw, r.stat?.lease?.rate,
    r.stat?.lease?.count, r.stat?.lease && leaseSourceUrl(r.stat), sampleDay(r.stat?.lease?.at), ...rentReportFields(r),
  ]);
  downloadCsv(data, "区域价格-" + label);
  showToast("已导出 " + list.length + " 个区域");
}

async function exportMapPng() {
  const button = document.getElementById("exportPng");
  button.disabled = true;
  let url;
  try {
    const clone = svg.cloneNode(true);
    const bounds = svg.getBoundingClientRect();
    const w = Math.round(bounds.width), h = Math.round(bounds.height);
    const date = document.querySelector(".brandMeta").textContent;
    const coverage = coverageOn();
    // Snapshot the key at the same time as the SVG. The user may move or
    // change the map while the standalone image is being decoded.
    const cfg = activeColorConfig();
    const title = coverage ? "住宅数据覆盖" : legendTitleEl.textContent;
    const coverageKey = coverage ? [...document.querySelectorAll(".coverageGrid span:not([hidden])")].map(el => ({
      name: el.innerText.trim(), fill: getComputedStyle(el, "::before").backgroundColor,
      stroke: getComputedStyle(el, "::before").borderColor,
    })) : [];
    const note = coverage ? document.getElementById("coverageStatus").textContent :
      date + (estateMarkers.childElementCount ? "   紫色为当地公开记录，单独计价" : "   市场参考与推算仅供比较");
    const root = document.documentElement;
    const palette = getComputedStyle(root);
    const color = name => palette.getPropertyValue(name).trim();
    clone.setAttribute("width", w);
    clone.setAttribute("height", h);
    clone.setAttribute("data-theme", root.dataset.theme);
    clone.setAttribute("class", mapShell.className);
    clone.style.cssText = root.style.cssText;
    Object.assign(clone.style, { display: "block", height: h + "px", width: w + "px", fontFamily: getComputedStyle(svg).fontFamily });
    clone.querySelectorAll("image, .detailDataset.hidden, #siteMarkerLayer, #hoverHighlight, #hoverSubHighlightGroup").forEach(el => el.remove());
    const style = document.createElementNS("http://www.w3.org/2000/svg", "style");
    style.textContent = document.querySelector("head style").textContent + "\n* { transition:none !important; animation:none !important }";
    clone.prepend(style);
    const xml = new XMLSerializer().serializeToString(clone);
    url = URL.createObjectURL(new Blob([xml], { type: "image/svg+xml;charset=utf-8" }));
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement("canvas");
    const scale = Math.min(2.5, 8192 / Math.max(w, h + 136), Math.sqrt(18000000 / (w * (h + 136))));
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round((h + 136) * scale);
    const ctx = canvas.getContext("2d");
    ctx.scale(scale, scale);
    ctx.fillStyle = color("--bg-panel");
    ctx.fillRect(0, 0, w, h + 136);
    ctx.fillStyle = color("--bg-ocean");
    ctx.fillRect(0, 44, w, h);
    ctx.drawImage(img, 0, 44, w, h);
    ctx.fillStyle = color("--ink");
    ctx.font = '600 15px "Microsoft YaHei", sans-serif';
    ctx.fillText("中国房价地图   " + title, 15, 28, w - 30);
    ctx.textAlign = "center";
    ctx.font = '12px "Microsoft YaHei", sans-serif';
    if (coverage) {
      const bw = (w - 30) / coverageKey.length;
      for (const [i, key] of coverageKey.entries()) {
        const x = 15 + i * bw;
        ctx.fillStyle = key.fill;
        ctx.fillRect(x, h + 57, bw - 4, 11);
        ctx.strokeStyle = key.stroke;
        ctx.strokeRect(x, h + 57, bw - 4, 11);
        ctx.fillStyle = color("--ink");
        ctx.fillText(key.name, x + bw / 2 - 2, h + 86, bw - 4);
      }
    } else {
      const bw = (w - 30) / 8;
      for (let i = 0; i < 8; i++) {
        ctx.fillStyle = cfg.colors[i];
        ctx.fillRect(15 + i * bw, h + 57, bw - 1, 11);
      }
      ctx.fillStyle = color("--ink-secondary");
      cfg.breaks.slice(1, 8).forEach((v, i) => ctx.fillText(metricTick(v), 15 + (i + 1) * bw, h + 86, bw - 2));
    }
    ctx.textAlign = "left";
    ctx.font = '11px "Microsoft YaHei", sans-serif';
    ctx.fillText(note + (tilesVisible ? " · 已省略道路底图" : ""), 15, h + 106, w - 30);
    ctx.fillText("© OpenStreetMap contributors · openstreetmap.org/copyright", 15, h + 123, w - 30);
    const result = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
    if (!result) throw new Error("PNG");
    downloadFile(result, "中国房价地图-" + (coverage ? title : cfg.short) + ".png");
    showToast(tilesVisible ? "已导出 PNG，未包含外部道路底图" : "已导出高清地图 PNG");
  } catch (err) {
    console.warn("PNG 导出失败", err);
    showToast("导出失败，请缩小窗口或减少显示的图层后重试");
  } finally {
    if (url) URL.revokeObjectURL(url);
    button.disabled = false;
  }
}
