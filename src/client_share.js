// Shares are built from explicitly public map state. Never forward arbitrary URL parameters.
function publicMapUrl(includeStops) {
  const url = new URL(location.href);
  url.search = "";
  url.hash = "";
  const q = url.searchParams;
  q.set("metric", metricMode);
  if (distanceRules.size && state.scale >= osmThreshold()) q.set("near", rulesForLink());
  if (metricMode === "estRent") q.set("layout", rentLayout);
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
  scoutNode("viewShareRules").textContent = [METRIC_CONFIGS[metricMode].short, ruleSummary()].filter(Boolean).join(" · ");
  const output = scoutNode("viewShareUrl"), copy = scoutNode("copyViewShare");
  const lock = scoutNode("viewShareLock"), check = lock.querySelector("input");
  lock.hidden = isDivergingMetric() || colorScaleMode === "global" || !activeColorConfig().isDynamic;
  check.checked = !lock.hidden;
  const url = publicMapUrl(check.checked);
  setLinkPosition(url, lon, lat, z);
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
  if (!q.has("region")) return;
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
    metricMode === "estRent" ? RENT_LAYOUTS[rentLayout].label + " 估算月租" :
      metricMode === "newPrice" ? "按区域比例推算新房价" : cfg.short;
  const data = [["省份", "城市", "区域", "小区", "板块参考", label + "(" + cfg.unit + ")", "当前数值是否估算",
    "二手参考(元/㎡)", "二手价格依据", "平台原始单价(元/㎡)", "小区样本快照日", "所属区域采集日",
    "地块来源", "开放地图许可", "本次范围", "平台样本来源", "2公里内同区参考样本数", "最近样本约距(米)", "2公里内板块参考点数",
    ...[...distanceRules].map(([k, m]) => m < 0 ? ruleText(k, m) + "（不排除漏标）" : ruleLabel(k) + "最近直线距离(米)")]];
  for (const row of directoryItems) {
    const rec = directoryRecord(row);
    const region = row.dist;
    const sample = row.pin ? rec : rec?.matchedItem;
    const basis = row.regional ? "区域参考" : row.estimated ? "周边估算" : row.pin ? "带坐标样本" : rec?.matchDistrict ? "同区同名样本" : "同城同名样本";
    const raw = sample?.rp ?? sample?.p ?? sample?.price ?? sample?.rawSample;
    const osm = AtlasOsm.sourceUrl(rec?.osmId);
    data.push([
      region?.province, cityNameFor(region), region?.isDetail ? region.name : "", row.name, rec?.plateName,
      row.value, row.estimated || timelineActive || metricMode !== "resale" ? "是" : "否", row.price, basis,
      raw || "", publicSampleDate(sample), region?.priceDate,
      osm, osm ? "© OpenStreetMap 贡献者 · ODbL 1.0" : "",
      incompleteDistanceData() ? "视野内部分已加载小区" : "视野内已加载小区",
      boardUrl(publicSampleRecord(sample)?.slug), rec?.evidence?.samples, rec?.evidence?.nearest, rec?.evidence?.boards, ...row.nearby.map(m => m == null ? "范围内未见标记" : m),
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
    "租金统计范围", "租金起始月", "租金截至月", "原币月租单价", "租金折算汇率", "租金样本数", "租金统计链接", "租金统计采集日"]];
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
    r.stat?.lease?.count, r.stat?.lease && leaseSourceUrl(r.stat), sampleDay(r.stat?.lease?.at),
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
