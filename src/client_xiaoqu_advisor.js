// Selected community and district panels, including on-demand discovery.
let communityRequest = 0;
function invalidateCommunityRequest() {
  communityRequest++;
  loadingCommunityId = "";
}

// An early click may precede the city price shard or the district index.
// Keep the inspector on the same polygon while its price evidence changes.
function refreshSelectedParcel() {
  const previous = selectedMicroCompound;
  const latest = renderedCompoundsByKey.get(previous.key);
  if (!latest?.dist || latest.dist.id !== activeId || latest === previous) return;
  // Rebuilding a parcel for a late price or geometry shard must not
  // close the source the reader just opened or reopen one they closed.
  latest.openPanels = previous.openPanels;
  latest.signedLayout = previous.signedLayout;
  latest.leaseSwitch = previous.leaseSwitch;
  selectedMicroCompound = latest;
  const matched = latest.matchedItem;
  if (previous.directoryHint === latest.directoryHint && previous.priceNotice === latest.priceNotice &&
      previous.market === latest.market && previous.unitPrice === latest.unitPrice && previous.priceSource === latest.priceSource &&
      matched?.id === previous.matchedItem?.id && latest.plateName === previous.plateName &&
      previous.evidence?.basis === latest.evidence?.basis && previous.evidence?.radius === latest.evidence?.radius &&
      previous.evidence?.observations === latest.evidence?.observations && previous.evidence?.nearest === latest.evidence?.nearest &&
      previous.evidence?.listing?.price === latest.evidence?.listing?.price &&
      previous.evidence?.listing?.samples === latest.evidence?.listing?.samples &&
      previous.evidence?.listing?.radius === latest.evidence?.listing?.radius &&
      previous.evidence?.samples === latest.evidence?.samples &&
      previous.evidence?.boards === latest.evidence?.boards) return;
  const r = latest.dist;
  queueMicrotask(() => {
    if (selectedMicroCompound !== latest || activeId !== r.id) return;
    const dp = streetPlatesCache?.platesByDistrict?.[r.sk];
    if (matched) inspectCommunityItem(r, dp, matched, false, latest);
    else {
      invalidateCommunityRequest();
      selectedCommunityDetail = null;
      renderFocusedCommunity(r);
      renderBuyingAdviceUI(r);
    }
  });
}

function renderFocusedCommunity(r) {
  const mount = document.getElementById("focusedCommunity");
  if (!mount || activeId !== r.id) return;
  const detail = selectedCommunityDetail?.regionId === r.id ? selectedCommunityDetail : null;
  const comp = selectedMicroCompound?.dist?.id === r.id ? selectedMicroCompound : null;
  const provenance = comp?.matchedItem
    ? '<div class="metricBasis">按名称匹配平台样本。已知所属区县的样本限同区匹配，请核对地址和分期。</div>' : "";
  let html = detail ? renderCommunitySpecCardHtml(detail, detail.platePrice, comp)
    : comp ? renderMicroCompoundCardHtml(comp, r) : "";
  if (loadingCommunityId && !html) html = '<p class="filterHelp">正在读取小区资料…</p>';
  const source = Number.isSafeInteger(comp?.osmId) ? `<a class="parcelCredit" href="${AtlasOsm.sourceUrl(comp.osmId)}" target="_blank" rel="noopener noreferrer">查看 OpenStreetMap 地块 ↗</a>` : "";
  const quote = !detail?.isXf && r.rentGuide?.matches?.find(row =>
    row[1] === (comp?.name || detail?.name) && (!detail?.name || row[1] === detail.name));
  const living = livingPanelState(mount.querySelector(".livingBox"));
  // 板块分片可能在切换户型后再重绘一次。只恢复本小区原本就
  // 持有的键盘焦点，切换选择或离开卡片时不抢焦点。
  const active = document.activeElement;
  const refocus = comp && mount.contains(active) && active.closest(".leaseOptions")?.dataset.parcel === comp.key &&
    (active.dataset.quoteLayout || active.dataset.returnLayout);
  const previous = mount.querySelector(".nearHomes");
  mount.innerHTML = (html && !loadingCommunityId ? homeCompareActions(r) : "") +
    html + provenance + rentReferenceHtml(quote) + source;
  if (comp) {
    connectLeaseOptions(mount, comp);
    if (refocus && HomeMarket.layoutKeys.includes(refocus)) {
      mount.querySelector(`[data-quote-layout="${refocus}"],[data-return-layout="${refocus}"]`)?.focus({ preventScroll: true });
    }
    const panels = comp.openPanels ??= new Map();
    for (const el of mount.querySelectorAll("details[data-market-panel]")) {
      const key = el.dataset.marketPanel;
      if (panels.has(key)) el.open = panels.get(key);
      el.ontoggle = () => {
        if (el.isConnected && selectedMicroCompound?.openPanels === panels) panels.set(key, el.open);
      };
    }
  }
  restoreLivingPanel(mount.querySelector(".livingBox"), living);
  const current = mount.querySelector(".nearHomes");
  if (current) {
    if (previous?.dataset.homeId === current.dataset.homeId) current.open = previous.open;
    connectNearHomes(current, previous, comp);
  }
}

async function inspectCommunityItem(r, dp, item, fly = true, parcel = null) {
  if (!item || activeId !== r.id) return;
  const token = ++communityRequest;
  selectedMicroCompound = parcel;
  selectedCommunityDetail = null;
  loadingCommunityId = item.id;
  inspectorToTop();
  renderXqSubPanel(r, dp);
  const det = await loadCommunityDetailHybrid(item.c, item.id, item);
  if (token !== communityRequest || activeId !== r.id) return;
  loadingCommunityId = "";
  if (det) {
    selectedCommunityDetail = { ...det, regionId: r.id, price: item.p || det.price,
      name: item.n || det.name, rawSample: item.rp ?? item.p, sampleDate: publicSampleDate(item),
      sampleSlug: publicSampleRecord(item)?.slug, isWeekly: !!publicSampleRecord(item)?.ranking,
      detailDate: cityShardCache.get(item.c)?.details?.[item.id] ? sampleDay(cityShardCache.get(item.c).detailsAt) : "",
      platePrice: selectedPlateInfo?.p || r.price, comparison: selectedPlateInfo?.p ? "板块" : "区域",
      plateName: selectedPlateInfo?.n || parcel?.plateName || "", lng: det.lng ?? parcel?.center[0], lat: det.lat ?? parcel?.center[1] };
    if (det.lng && det.lat) ensureViewportMicroArea(det.lng, det.lat);
  }
  renderXqSubPanel(r, dp);
  renderBuyingAdviceUI(r);
  scheduleTransform({ forceLabels: true });
  if (fly && det?.lng && det.lat) focusLonLat(det.lng, det.lat, Math.max(state.scale, 420), true);
}

function onTapCommunityPin(xqId, xqC = "") {
  const pinMeta = visibleCommunityPins.get(`${xqC}:${xqId}`);
  const targetDist = pinMeta?.dist || (activeId ? placeById.get(activeId) : null);
  if (!targetDist) return;
  if (activeId !== targetDist.id) {
    if (pinMeta?.plateIdx >= 0 && typeof selectStreetPlate === "function") {
      selectStreetPlate(targetDist.id, pinMeta.plateIdx, false);
    } else {
      selectRegion(targetDist.id, false, true);
    }
  }
  const dp = targetDist.sk ? streetPlatesCache?.platesByDistrict?.[targetDist.sk] : null;
  const found = activePlateCommunities.find(x => x.id === xqId && x.c === xqC && !x.isXf)
    || (pinMeta ? { id: pinMeta.id, c: pinMeta.c, n: pinMeta.name, p: pinMeta.price, rp: pinMeta.rawSample, m: pinMeta.mom } : null);
  if (found) inspectCommunityItem(targetDist, dp, found, false);
}

function onTapResidentialCompound(compKey, { signed = false, history = false, signedLayout = 0 } = {}) {
  const comp = renderedCompoundsByKey.get(compKey);
  if (!comp) return;
  if (comp.publicRef && !comp.isMatched) return openEstates(comp.publicRef.key, comp.publicRef);
  const h = comp.market;
  const notes = h && (h.program || h.usage || h.village || h.layouts || h.rent || h.shared || h.guide || h.saleGuide || h.ijRents);
  if (!comp.dist || (!homeHasPrice(comp) && !notes)) {
    inspectMapFeature({ ...comp, layer: "land" });
    return;
  }
  comp.openPanels = new Map();
  comp.leaseSwitch = null;
  comp.signedLayout = signedLayout;
  if (signed) comp.openPanels.set("signed", true);
  if (history) comp.openPanels.set(rentMap() ? "rent" : "resale", true);
  const r = comp.dist;
  if (!r) return;
  if (comp.plateIdx >= 0 && typeof selectStreetPlate === "function") {
    selectStreetPlate(r.id, comp.plateIdx, false);
  } else if (activeId !== r.id) {
    selectRegion(r.id, false, true);
  }
  const dp = r.sk ? streetPlatesCache?.platesByDistrict?.[r.sk] : null;
  if (comp.matchedItem) {
    inspectCommunityItem(r, dp, comp.matchedItem, false, comp);
  } else {
    invalidateCommunityRequest();
    inspectorToTop();
    selectedCommunityDetail = null;
    selectedMicroCompound = comp;
    ensureViewportMicroArea(comp.center[0], comp.center[1]);
    renderXqSubPanel(r, dp);
    renderBuyingAdviceUI(r);
    scheduleTransform({ forceLabels: true });
    if (typeof updateNavBreadcrumb === "function") updateNavBreadcrumb();
  }
}

if (communityPinLayer) {
  communityPinLayer.addEventListener("mousemove", event => {
    if (dragging || mapShell.classList.contains("isMoving")) return;
    const node = event.target.closest ? event.target.closest(".xqPinNode") : null;
    if (!node) return;
    const xqKey = node.dataset.xqkey || `${node.dataset.xqc}:${node.dataset.xqid}`;
    const pin = renderedCommPinsByKey.get(xqKey);
    if (pin && typeof scheduleHoverRender === "function") {
      scheduleHoverRender(event, () => {
        if (typeof setHoverHighlight === "function") setHoverHighlight(null);
        if (typeof setSubHoverHighlight === "function") setSubHoverHighlight("", "");
        showRichCommunityTooltip(event, {
          key: `xq:${xqKey}`,
          name: pin.name,
          price: pin.price,
          mom: pin.mom,
          detail: pin,
          dist: pin.dist || (activeId ? placeById.get(activeId) : null),
          plateName: pin.plateName,
          lng: pin.lng,
          lat: pin.lat,
          isMatched: true,
        });
      });
    }
  });
  communityPinLayer.addEventListener("mouseleave", () => hideTip());
}

for (const layer of [microFootprintLayer, compoundLabelLayer]) {
  layer.addEventListener("mousemove", event => {
    if (dragging || mapShell.classList.contains("isMoving")) return;
    const node = event.target.closest ? event.target.closest(".resCompound, .compLabelNode") : null;
    if (!node) return;
    const comp = renderedCompoundsByKey.get(node.dataset.compkey);
    if (!comp) return;
    if (typeof scheduleHoverRender === "function") {
      scheduleHoverRender(event, () => {
        if (typeof setHoverHighlight === "function") setHoverHighlight(null);
        if (typeof setSubHoverHighlight === "function") setSubHoverHighlight(comp.d, "", "parcel");
        const freshDet = comp.matchedItem
          ? (knownDetail(comp.matchedItem) || comp.matchedDetail)
          : comp.matchedDetail;
        showRichCommunityTooltip(event, {
          key: `comp:${comp.key}`,
          name: comp.name,
          price: comp.unitPrice,
          mom: comp.matchedItem?.m || freshDet?.mom || "",
          detail: freshDet,
          dist: comp.dist,
          plateName: comp.plateName,
          lng: comp.center[0],
          lat: comp.center[1],
          isMatched: comp.isMatched, yieldHint: comp.yieldHint, evidence: comp.evidence, publicRef: comp.publicRef,
          market: comp.market, priceSource: comp.priceSource, fangQuote: comp.fangQuote,
        });
      });
    }
  });
  layer.addEventListener("mouseleave", () => {
    if (typeof setSubHoverHighlight === "function") setSubHoverHighlight("", "");
    hideTip();
  });
}

if (microPoiLayer) {
  microPoiLayer.addEventListener("mousemove", event => {
    if (dragging || mapShell.classList.contains("isMoving")) return;
    const node = event.target.closest ? event.target.closest(".microPoiNode") : null;
    if (!node) return;
    const poi = renderedPoisByKey.get(node.dataset.poikey);
    if (poi && typeof scheduleHoverRender === "function") {
      scheduleHoverRender(event, () => {
        if (typeof setHoverHighlight === "function") setHoverHighlight(null);
        if (typeof setSubHoverHighlight === "function") setSubHoverHighlight("", "");
        showRichPoiTooltip(event, poi);
      });
    }
  });
  microPoiLayer.addEventListener("mouseleave", () => hideTip());
}

function livingSiteKey(p) {
  return [p.kind, p.ref || "", p.lon, p.lat, p.boundary ? "area" : "point"].join("|");
}

function livingRow(key, label, list) {
  const p = list[0], st = osmCatalog[p.kind];
  // A row of bus hubs or shops must not bury the only station or market.
  const kinds = new Set();
  const buttons = [];
  for (let i = 0; i < list.length; ++i) {
    const poi = list[i];
    if (i >= 5 && kinds.has(poi.kind)) continue;
    kinds.add(poi.kind);
    const type = osmCatalog[poi.kind].label, name = escapeHtml(facilityName(poi));
    const meta = [type !== poi.name && type, poi.boundary && "用地范围"].filter(Boolean).join(" · ");
    buttons.push(`<button type="button" data-living="${key}" data-n="${i}" data-site="${escapeHtml(livingSiteKey(poi))}" title="在地图上查看${name}">${scoutBadge(poi.kind)}<span>${name}${meta ? `<small>${meta}</small>` : ""}</span><b>${formatScoutDistance(poi.distM)}</b></button>`);
  }
  const description = list.length <= 5 ? "由近及远" : buttons.length > 5 ? "最近 5 处及其他类型最近点" : "最近 5 处";
  const short = p.shortName === st.short || p.shortName === st.label ? (p.boundary ? "用地范围" : "未标名称") : p.shortName;
  const name = escapeHtml(facilityName(p)), distance = formatScoutDistance(p.distM);
  return `<details class="livingDetail" data-section="${key}">
    <summary title="${label} · ${st.label} · ${name}${p.boundary ? " · 用地范围" : ""}">${scoutBadge(p.kind)}<b>${st.short}</b><span>${escapeHtml(short)}</span><strong>${distance}</strong></summary>
    <div><p class="livingGroup">${label} · ${description}</p>${buttons.join("")}<p>${scoutAdvice(p.kind)}</p></div></details>`;
}

function renderLivingCircleCardHtml(gLon, gLat) {
  if (!Number.isFinite(gLon) || !Number.isFinite(gLat)) return "";
  let radiusUsed = 1.2;
  let lc = queryNearbyLivingCircle(gLon, gLat, 1.2);
  const cellLoaded = microCellCache.has(microCellKeyForGcj(gLon, gLat)) || (!!osmIndex && !osmLoading && !osmUnavailable);
  if (!lc.hasData && cellLoaded) {
    lc = queryNearbyLivingCircle(gLon, gLat, 2.0);
    radiusUsed = 2.0;
  }
  const coords = `data-lon="${gLon}" data-lat="${gLat}" data-radius="${radiusUsed}"`;
  if (!lc.hasData) {
    if (cellLoaded) {
      return '<div class="livingBox" ' + coords + '><div class="livingCatRow"><b>附近配套</b><span>2 公里内暂无相关标注，实际情况需另行核实。</span></div></div>';
    }
    return '<div class="livingBox" ' + coords + '><div class="livingCatRow"><b>附近配套</b><span>周边资料尚未加载或暂不可用。</span></div></div>';
  }
  const rows = Object.entries(livingSections).map(([key, label]) => {
    return lc[key].length ? livingRow(key, label, lc[key]) : "";
  }).join("");
  return `<div class="livingBox" ${coords}>
    <div class="scoutHead"><b>周边 ${radiusUsed} 公里</b><span>按直线距离 · 点击定位</span></div>
    ${rows}
    <p>${osmPartial || osmUnavailable || contextView.partial || contextView.failed ? "资料不全，可能漏标。" : ""}同类同名取最近一处，地铁口分别列出。用地按最近边界计算，范围内为 0 米。其他按代表点，入口和路线请另查。</p></div>`;
}

document.querySelector(".sideScroll").addEventListener("click", event => {
  const line = event.target.closest("[data-local-line]");
  if (line) {
    const { lon, lat } = line.closest(".homeLines").dataset;
    const p = lineNearby(Number(lon), Number(lat))[Number(line.dataset.localLine)];
    if (p && p.ref === line.dataset.ref) focusLine(p);
    else showToast("周边线路已更新，请重新选择");
    return;
  }
  const button = event.target.closest("[data-living]");
  if (!button) return;
  const { lon, lat, radius } = button.closest(".livingBox").dataset;
  const result = queryNearbyLivingCircle(Number(lon), Number(lat), Number(radius));
  const p = result[button.dataset.living]?.[Number(button.dataset.n)];
  if (!p || button.dataset.site !== livingSiteKey(p) || button.title !== "在地图上查看" + facilityName(p)) {
    refreshLivingSites();
    showToast("附近资料已更新，请重新选择设施");
    return;
  }
  navigationRequest++;
  cancelMoveAnimation();
  fineModeEnabled = true;
  coverageMode = false;
  setScoutFilter(osmCatalog[p.kind].group, p.kind);
  focusLonLat(p.lon, p.lat, Math.max(state.scale, 1050), false);
  inspectMapFeature(p, true);
  if (window.innerWidth <= 900) mapShell.scrollIntoView({ block: "start" });
});

// 只列当前筛选下会直接显示整套报价的户型。缺面积的报价可以看
// 同室数月租，但不能进入面积段。用户明确选了折算时不改取价方式。
function listedLayouts(comp) {
  const market = comp?.market, scope = activeSampleScope();
  if (!rentMap() || roomMap() || !market?.layouts ||
      !["auto", "layout", "layout3"].includes(scope)) return [];
  const list = [];
  for (const key of HomeMarket.layoutKeys) {
    const q = HomeMarket.leaseFor(market, key, scope, activeRentalBand());
    if (!q || q === market.rent || (scope === "layout3" && q.count < 3) ||
        (datedFilter() && !HomeMarket.hasDates(q))) continue;
    list.push({ key, q });
  }
  return list;
}

function leaseOptions(comp) {
  const list = listedLayouts(comp);
  const previous = comp?.leaseSwitch?.to === rentLayout && comp.leaseSwitch.from;
  const back = previous && !list.some(t => t.key === previous) && activeSampleScope() === "auto";
  if (!list.length || (!back && !list.some(t => t.key !== rentLayout))) return "";
  const title = back ? `<button type="button" class="linkBtn" data-return-layout="${previous}">返回${RENT_LAYOUTS[previous].short}</button>` :
    `<span>${list.some(t => t.q.count > 1) ? "月租中位数" : "整套月租"}</span>`;
  const buttons = list.map(({ key, q }) => {
    const label = RENT_LAYOUTS[key].short;
    const dated = HomeMarket.hasDates(q);
    const price = "¥" + fmt(q.value);
    const caption = `${label} · ${q.count} 条${dated ? "" : q.shBoard ? " · 公示" : " · 无日期"}`;
    const text = `切换地图到${label}整租，${q.count} 条，${q.count > 1 ? "月租中位数" : "月租"}${price}，${leaseAreaSummary(q)}，${leaseDateLabel(q)}`;
    return `<button type="button" aria-pressed="${key === rentLayout}" data-quote-layout="${key}"
      title="${escapeHtml(text)}" aria-label="${escapeHtml(text)}">
      <span>${caption}</span><b>${price}<small>/月</small></b></button>`;
  }).join("");
  return `<div class="leaseOptions" data-parcel="${escapeHtml(comp.key)}"><div class="leaseOptionHead"><strong>按挂牌户型看地图</strong>${title}</div>
    <div role="group" aria-label="切换整租户型" class="leaseChoices" data-count="${list.length}">${buttons}</div></div>`;
}

function connectLeaseOptions(mount, comp) {
  const panel = mount.querySelector(".leaseOptions");
  if (!panel) return;
  panel.onclick = e => {
    const btn = e.target.closest("[data-quote-layout],[data-return-layout]");
    if (!btn || !panel.isConnected || selectedMicroCompound?.key !== comp.key) return;
    const next = btn.dataset.quoteLayout || btn.dataset.returnLayout;
    if (next === rentLayout) return;
    if (btn.dataset.quoteLayout && !listedLayouts(comp).some(t => t.key === next)) return;
    const from = comp.leaseSwitch?.to === rentLayout ? comp.leaseSwitch.from : rentLayout;
    comp.leaseSwitch = next === from ? null : { from, to: next };
    setRentLayout(next);
    const active = document.querySelector("#focusedCommunity .leaseChoices [aria-pressed=true]");
    const focus = active || document.querySelector("#focusedCommunity [data-quote-layout]");
    if (focus && selectedMicroCompound?.key === comp.key) focus.focus({ preventScroll: true });
  };
}

function homePriceHeader({ name, price, r, yieldRate, comp, label, caption, report = "" }) {
  const m = comp?.market;
  const isLease = rentMap(), offer = isLease && rentalOffer(m);
  const held = isLease && heldRentalArea(m);
  const estimate = isLease ? !offer : comp && !comp.isMatched;
  let amount = price, note = caption, tag = label, original = "";
  if (isLease) {
    const layout = RENT_LAYOUTS[rentLayout];
    amount = monthlyForHome(price, r, yieldRate, m);
    tag = !offer ? "月租估算" : roomMap() ? "合租挂牌" : monthlyQuote(m) ? "同室数挂牌" : offer.largeOnly ? "大户型折算" : "挂牌折算";
    if (offer?.shBoard) tag = monthlyQuote(m) ? "公示整租" : "公示折算";
    if (held) {
      tag = "保留原报价";
      note = areaHoldText(held);
      original = singleLeaseBasis(m.rent);
    } else if (offer) {
      const n = offer.count;
      const type = roomMap() ? "单间" : monthlyQuote(m) ? layout.short + rentalBandSuffix() + "整租" : offer.largeOnly ? "仅五室及以上" : "整租";
      const exact = monthlyQuote(m);
      const size = exact && !roomMap() && n === 1 && offer.example?.area ? offerArea(offer.example) + " " : "";
      const basis = exact ? (n > 1 ? "月租中位数" : roomMap() ? offer.example.room + "报价" : size + "整套报价") : "按 " + layout.eqSqm + "㎡ 折算";
      if (!exact) original = singleLeaseBasis(offer);
      const remote = !exact && HomeMarket.remoteLeaseArea(offer, layout.eqSqm);
      note = `${type} ${n} 条 · ${basis} · ${leaseDateLabel(offer)}${n < 3 ? " · 样本少" : ""}`;
      if (exact && !roomMap()) {
        const known = HomeMarket.layoutAreas(offer)?.count || 0;
        if (known < n) note += " · " + groupAreaMissing(offer, known);
      }
      if (remote) note += " · 面积差大，样本 " + areaRangeText(remote);
    } else if (homeRentEstimate(m)) {
      note = `${layout.short} · ${layout.eqSqm}㎡ · 估算 · ${rentEstimateBasis(m.rentEstimate)}`;
    } else {
      note = layout.short + " · " + layout.eqSqm + "㎡ 等效面积 · " +
        (rentLayout === "room" ? "单间按租售比估算" : "缺少可折算的整租报价，按租售比估算");
    }
  }
  if (!held && !(amount > 0) && (m?.usage || m?.program || m?.village)) {
    tag = m.usage?.kind || m.program?.kind || "城中村私宅";
    note = !isLease && m.partSales ? "详见下方分期数据。请先确认楼栋所属分期，再对照成交价。" : m.usage ? "当前口径没有可用报价，请核对项目资料。" : "不按附近商品住房推算。下列资料仅供核对原公告或历史参考价。";
  }
  const display = held ? "暂不折算" : amount > 0 ? (estimate || (isLease && !monthlyQuote(m)) ? "≈ " : "") +
    (isLease ? "¥" : "") + fmt(amount) + (isLease ? "<small>/月</small>" : "<small>元/㎡</small>") : !isLease && m?.partSales ? m.partSales.length + " 组成交记录" : "暂无报价";
  return `<div class="homePrice">
    <div class="homeTitle"><strong>${escapeHtml(name)}</strong><span class="${estimate ? "estimated" : ""}">${escapeHtml(tag)}</span></div>
    <b class="parcelPrice">${display}</b>
    <div class="metricBasis">${escapeHtml(note || "").replace(/\b\d{4}-\d\d-\d\d\b/g, d => "<time>" + d + "</time>")}${!isLease && report || ""}</div>
    ${original ? `<div class="singleLeaseBasis">${escapeHtml(original)}</div>` : ""}
    ${isLease && comp ? leaseOptions(comp) : ""}
    ${isLease && price && (!m?.[comp?.priceSource] || !comp) ?
      '<div class="metricBasis">二手 ' + (comp && !comp.isMatched ? "≈ " : "") + fmt(price) + " 元/㎡ · " + escapeHtml(label) + "</div>" : ""}
  </div>`;
}

function communityBudget(price, yieldRate, market) {
  if (rentMap()) {
    const monthly = monthlyForHome(price, null, yieldRate, market);
    if (!(monthly > 0)) return "";
    return `<div class="localBudget rentCash">
      <div><small>押一付一</small><b>¥${fmt(monthly * 2)}</b></div>
      <div><small>押一付三</small><b>¥${fmt(monthly * 4)}</b></div>
      <div><small>一年租金</small><b>¥${fmt(monthly * 12)}</b></div>
    </div><div class="metricBasis">首次支付含一个月押金。年租按 12 个月计算，未计押金、中介及管理费。</div>`;
  }
  if (!(price > 0) || market?.usage) return "";
  const area = homeBudgetArea();
  const total = price * area;
  const monthly = Math.round(calcMonthlyPayment(total * (1 - calcDown), calcRate, 30));
  const offer = rentalOffer(market);
  const remote = HomeMarket.remoteLeaseArea(offer, area);
  const rent = remote ? null : HomeMarket.monthly(offer, area) ?? HomeMarket.monthly(homeRentEstimate(market), area) ?? estimatedAreaRent(price, yieldRate, area);
  const original = singleLeaseBasis(offer);
  const title = area + "㎡ " + (offer?.largeOnly ? "大户型折算" : offer ? "挂牌折算" : "估算月租");
  return `<div class="localBudget">
    <div><small>${area}㎡ 总价约</small><b>${(total / 10000).toFixed(1)} 万</b></div>
    <div><small>首付 ${Math.round(calcDown * 100)}% 月供</small><b>¥${fmt(monthly)}</b></div>
    ${rent ? `<div><small>${title}</small><b>¥${fmt(rent)}</b></div>` :
      remote ? `<div><small>${area}㎡ 月租</small><b>暂不折算</b></div>` : ""}
  </div>${original ? `<div class="singleLeaseBasis">${escapeHtml(original)}</div>` : ""}
  ${remote ? `<div class="metricBasis">整租样本 ${areaRangeText(remote)}，与 ${area}㎡ 相差过大。</div>` : ""}
  <div class="metricBasis">等额本息 30 年，年利率 ${calcRate}%。可在下方月供测算中调整。</div>`;
}

function renderCommunitySpecCardHtml(xq, platePrice, comp) {
  if (!xq) return "";
  const ageTxt = xq.year ? `${xq.year}年 (${Math.max(0, new Date().getFullYear() - xq.year)}年楼龄)` : "待查";
  const prTxt = xq.plotRatio;
  const scaleTxt = [xq.buildings ? `${xq.buildings}栋` : "", xq.households ? `${xq.households}户` : ""].filter(Boolean).join(" · ") || "待查";
  const alphaPct = xq.price && platePrice ? (((xq.price - platePrice) / platePrice) * 100) : null;
  const alphaStr = alphaPct !== null ? `较${xq.comparison} ${alphaPct >= 0 ? "+" : ""}${alphaPct.toFixed(1)}%` : "";
  const fields = [
    ["竣工 / 楼龄", ageTxt], ["容积率", prTxt], ["绿化率", xq.greenRate],
    ["建筑结构", xq.archType || xq.propType], ["社区规模", scaleTxt], ["物业费", xq.propertyFee],
  ].filter(([, value]) => value && value !== "待查");
  const sampleInfo = [xq.isXf ? "新房参考" : xq.isWeekly ? "平台样本 · 小区周榜" : "平台样本",
    xq.sampleDate ? "采集于 " + xq.sampleDate : ""].filter(Boolean).join(" · ");
  const original = boardUrl(xq.sampleSlug);
  const verify = original ? `<a class="parcelCredit" href="${original}" target="_blank" rel="noopener noreferrer">房天下 · 核对来源 ↗</a>` : "";

  const utilStr = [xq.water, xq.power, xq.heating, xq.gas].filter(Boolean).join(" / ");
  let parkRatioStr = xq.parking || "";
  if (xq.parkingCount && xq.households) {
    const ratio = (xq.parkingCount / xq.households).toFixed(2);
    parkRatioStr = `${xq.parkingCount} 个，户均 ${ratio} 个`;
  }

  const tagParts = [];
  if (utilStr) {
    const isCommercial = /商/.test(utilStr);
    tagParts.push('<span class="xqTag ' + (isCommercial ? "warn" : "good") + '">' + escapeHtml(utilStr) + '</span>');
  }
  if (parkRatioStr) tagParts.push('<span class="xqTag">车位：' + escapeHtml(parkRatioStr) + '</span>');
  if (xq.tenure) tagParts.push('<span class="xqTag">' + escapeHtml(xq.tenure) + '</span>');
  if (xq.rankNote) tagParts.push('<span class="xqTag good">' + escapeHtml(xq.rankNote) + '</span>');
  if (xq.developer) tagParts.push('<span class="xqTag">开发：' + escapeHtml(xq.developer.slice(0, 14)) + '</span>');
  if (xq.propertyCompany) tagParts.push('<span class="xqTag">物业：' + escapeHtml(xq.propertyCompany.slice(0, 14)) + '</span>');

  let scoreBarHtml = "";
  if (xq.subScores) {
    const labels = [["quality", "品质"], ["layout", "户型"], ["traffic", "交通"], ["edu", "教育"], ["life", "生活"]];
    const chips = labels.filter(([k]) => xq.subScores[k]).map(([k, lbl]) =>
      `<span class="xqScoreChip">${lbl} <b>${escapeHtml(xq.subScores[k])}</b></span>`
    ).join("");
    if (chips) scoreBarHtml = '<div class="xqScoreBar">' + chips + '</div>';
  }

  const sampleParts = [];
  if (xq.saleSamples?.length) {
    const s = xq.saleSamples[0];
    sampleParts.push(`在售样本：${s.layout} ${s.area}㎡ 约 ${s.totalWan}万`);
  }
  if (!roomMap() && xq.rentSamples?.length) {
    const rt = xq.rentSamples[0];
    sampleParts.push(`${rt.whole ? "整租参考" : "出租示例（租法未核）"} · ${escapeHtml(rt.layout)} ¥${fmt(rt.monthly)}/月` + (rt.whole && xq.estRentYield ? `（样本租售比 ${xq.estRentYield}%）` : ""));
  }

  let dealsHtml = "";
  if (xq.dealSamples?.length) {
    dealsHtml = '<div class="xqMiniList"><div style="font-weight:800;color:var(--ink)">近期签约成交参考</div>' +
      xq.dealSamples.slice(0, 2).map(d =>
        `<div class="xqMiniRow"><span>${escapeHtml(d.date)} · ${escapeHtml(d.layout)} ${escapeHtml(d.area)}㎡</span><b>${escapeHtml(d.totalWan)}万 (${fmt(d.unitPrice)}元/㎡)</b></div>`
      ).join("") + '</div>';
  }

  let nearHtml = "";
  if (xq.nearbyComms?.length) {
    nearHtml = '<div class="xqMiniList"><div style="font-weight:800;color:var(--ink)">附近同片区小区横向比价</div>' +
      xq.nearbyComms.slice(0, 3).map(nc =>
        `<div class="xqMiniRow"><span>${escapeHtml(nc.name)} (${escapeHtml(nc.year)}年建)</span><b>${fmt(nc.price)} 元/㎡</b></div>`
      ).join("") + '</div>';
  }

  const district = placeById.get(xq.regionId);
  const yieldRate = xq.estRentYield || effectiveRentYield(district);
  const caption = [sampleInfo, alphaStr, xq.rating && "评分 " + xq.rating].filter(Boolean).join(" · ");
  return '<div class="xqSpecCard">' +
    homePriceHeader({ name: xq.name, price: xq.price, comp, r: district, yieldRate,
      label: xq.isXf ? "新房参考" : "平台样本", caption }) +
    (xq.address ? '<div class="metricBasis">' + escapeHtml(xq.address) + '</div>' : '') +
    homeEvidence(comp) + (!xq.isXf ? comparableHomesHtml(comp) + rentReportHtml(district, true) : "") +
    communityBudget(xq.price, yieldRate, comp?.market) +
    scoreBarHtml +
    (fields.length ? '<div class="xqSpecGrid">' + fields.map(([label, value]) =>
      `<div class="xqSpecCell"><span>${label}</span><b>${escapeHtml(value)}</b></div>`).join("") + '</div>' : "") +
    (tagParts.length ? '<div class="xqTagRow">' + tagParts.join("") + '</div>' : '') +
    (xq.mainLayouts ? '<div style="font-size:11.3px;color:var(--ink-secondary)"><b>主力户型：</b>' + escapeHtml(xq.mainLayouts) + '</div>' : '') +
    (sampleParts.length ? '<div style="font-size:11.5px;color:var(--ink-secondary);line-height:1.45">' + escapeHtml(sampleParts.join(" ｜ ")) + '</div>' : '') +
    dealsHtml +
    (fields.length && xq.detailDate ? `<div class="metricBasis">楼盘资料采集于 ${xq.detailDate}</div>` : "") +
    verify +
    renderLivingCircleCardHtml(xq.lng, xq.lat) + homeLines(xq.lng, xq.lat) +
    nearHtml +
  '</div>';
}

function renderMicroCompoundCardHtml(comp, r) {
  if (!comp) return "";
  const uPrice = comp.unitPrice || 0;
  const report = !comp.isMatched && uPrice && document.getElementById("estimateReport") ?
    '<button type="button" class="linkBtn" data-estimate-report aria-haspopup="dialog">查看估算误差</button>' : "";
  const basis = observedPriceNote(comp) || (comp.isMatched ? "平台同名样本，需核对楼盘地址。" : !uPrice ? (comp.market?.partSales ? "分期成交分别列示。" : "暂无独立二手价格。") : estimateBasis(comp.evidence));
  const yieldRate = comp.yieldHint || effectiveRentYield(r);
  return '<div class="xqSpecCard">' +
    homePriceHeader({ name: comp.name, price: uPrice, comp, r, yieldRate, label: parcelBasis(comp), caption: basis, report }) +
    homeEvidence(comp) + comparableHomesHtml(comp) + rentReportHtml(r, true) + communityBudget(uPrice, yieldRate, comp.market) +
    renderLivingCircleCardHtml(comp.center?.[0], comp.center?.[1]) + homeLines(comp.center?.[0], comp.center?.[1]) +
  '</div>';
}

const PROVINCE_UMBRELLA_CODES = {
  "海南": "hn", "新疆": "xj", "内蒙古": "nm", "西藏": "lasa", "青海": "xn", "宁夏": "yinchuan",
};

function resolveFangCityInfo(r) {
  if (!r || !streetPlatesCache) return { code: "", altCountyCode: "", isUmbrella: false };
  const dict = streetPlatesCache.cityCodes || {};
  const targetCity = cityNameFor(r);
  const rawCity = targetCity.replace(/(特别行政区|自治州|地区|盟|市)$/, "");
  const cleanCity = stripEthnicAdminSuffix(targetCity);
  const cleanArea = stripEthnicAdminSuffix(r.name || "");
  const altCountyCode = (r.dataLevel !== "city" && cleanArea.length >= 2 && dict[cleanArea]) ? dict[cleanArea] : "";

  const direct = dict[targetCity] || dict[rawCity] || dict[cleanCity];
  if (direct) return { code: direct, altCountyCode, isUmbrella: false };

  for (const d of Object.values(streetPlatesCache.platesByDistrict || {})) {
    if (d.code && (d.city === rawCity || cityOf(r) && cityForSearch(d.city) === cityOf(r))) {
      return { code: d.code, altCountyCode, isUmbrella: false };
    }
  }
  const provKey = String(r.province || "").replace(/(省|市|壮族自治区|维吾尔自治区|回族自治区|自治区|特别行政区)$/g, "");
  if (PROVINCE_UMBRELLA_CODES[provKey]) {
    return { code: PROVINCE_UMBRELLA_CODES[provKey], altCountyCode, isUmbrella: true };
  }
  return { code: altCountyCode || "", altCountyCode: "", isUmbrella: false };
}

async function discoverDistrictOnDemandHybrid(cityCode, r, altCountyCode = "") {
  if (!liveExtras) return null;
  const dynKey = r.sk || `${r.city}|${r.name}`;
  const existingDp = streetPlatesCache.platesByDistrict?.[dynKey];

  // 1. Local / Worker Proxy (/api/district)
  if (HAS_LOCAL_API) {
    try {
      const altParam = altCountyCode ? `&altc=${encodeURIComponent(altCountyCode)}` : "";
      const res = await timedFetch(`/api/district?c=${encodeURIComponent(cityCode)}&d=${encodeURIComponent(r.name)}&anchor=${r.price || 0}${altParam}`);
      if (res.ok && (res.headers.get("content-type") || "").includes("json")) {
        const json = await res.json();
        if (json.ok && json.du) {
          r.sk = dynKey;
          if (!streetPlatesCache.platesByDistrict) streetPlatesCache.platesByDistrict = {};
          const mergedPlates = existingDp?.plates?.length
            ? existingDp.plates.map(pl => ({ ...pl, u: pl.u || (json.plates || []).find(jp => jp.n === pl.n)?.u }))
            : (json.plates || []);
          if (selectedPlateInfo && selectedPlateInfo.distId === r.id && !selectedPlateInfo.u) {
            const foundPl = mergedPlates[selectedPlateInfo.pIdx] || mergedPlates.find(x => x.n === selectedPlateInfo.n);
            if (foundPl?.u) selectedPlateInfo.u = foundPl.u;
          }
          streetPlatesCache.platesByDistrict[dynKey] = {
            city: (r.city || "").replace(/市$/, ""),
            code: json.code || cityCode,
            du: json.du,
            district: r.name,
            plates: mergedPlates,
          };
          indexDistrictSlugs(dynKey, streetPlatesCache.platesByDistrict[dynKey]);
          if (json.items?.length) {
            xqBrowserCache.plates[json.du] = { ts: Date.now(), items: json.items.map(x => ({ ...x, p: x.rp || x.p, rp: x.rp || x.p })) };
            persistXqBrowserCache();
          }
          return streetPlatesCache.platesByDistrict[dynKey];
        }
      }
    } catch (_) {}
  }

  // 2. Direct Browser CORS Fallback (for static GitHub Pages)
  try {
    const workerUrl = optionalWorker;
    const cityTarget = workerUrl ? `${workerUrl.replace(/\/$/, "")}/raw/city?c=${encodeURIComponent(cityCode)}` : `https://m.fang.com/fangjia/${cityCode}/`;
    const cityHtml = await fetchCorsHtml(cityTarget);
    const matched = findDistrictLink(readDistrictLinks(cityHtml, cityCode), r.name);
    const finalCode = (!matched && altCountyCode) ? altCountyCode : cityCode;
    const du = matched ? matched.du : `${finalCode}_list_pinggu`;
    let plates = existingDp?.plates || [];
    if (matched) {
      const dTarget = workerUrl ? `${workerUrl.replace(/\/$/, "")}/raw/plate?u=${encodeURIComponent(du)}` : `https://m.fang.com/fangjia/${du}/`;
      const dHtml = await fetchCorsHtml(dTarget);
      const discovered = readMarketPlates(dHtml, du).slice(0, 18);
      plates = plates.length
        ? plates.map(pl => ({ ...pl, u: pl.u || discovered.find(dp2 => dp2.n === pl.n)?.u }))
        : discovered;
      if (selectedPlateInfo && selectedPlateInfo.distId === r.id && !selectedPlateInfo.u) {
        const foundPl = plates[selectedPlateInfo.pIdx] || plates.find(x => x.n === selectedPlateInfo.n);
        if (foundPl?.u) selectedPlateInfo.u = foundPl.u;
      }
      const rawItems = parsePlateCommunitiesHtml(dHtml, 1).filter(it => validCommunityItem(it, finalCode)).map(x => ({ ...x, rp: x.p }));
      if (rawItems.length) {
        xqBrowserCache.plates[du] = { ts: Date.now(), items: rawItems };
        persistXqBrowserCache();
      }
    }
    r.sk = dynKey;
    if (!streetPlatesCache.platesByDistrict) streetPlatesCache.platesByDistrict = {};
    streetPlatesCache.platesByDistrict[dynKey] = { city: (r.city || "").replace(/市$/, ""), code: finalCode, du, district: r.name, plates };
    indexDistrictSlugs(dynKey, streetPlatesCache.platesByDistrict[dynKey]);
    return streetPlatesCache.platesByDistrict[dynKey];
  } catch (_) {}
  return null;
}

function resolveTargetXqScope(r, dp) {
  const cInfo = resolveFangCityInfo(r);
  const cityCode = dp?.code || cInfo.code;
  const sp = selectedPlateInfo && selectedPlateInfo.distId === r.id ? selectedPlateInfo : null;

  // Trigger on-demand discovery if:
  // 1) A street plate is clicked whose `.u` slug wasn't indexed yet (e.g. Xiangyang), OR
  // 2) A district/county (or provincial-direct county under an umbrella province like Hainan Lingshui) has no `dp` yet
  const needsDiscovery = !!cityCode && (
    (sp && !sp.u) ||
    (!dp && (r.dataLevel !== "city" || cInfo.isUmbrella))
  );
  if (needsDiscovery && !discoveredDistrictAttempted.has(`${r.id}:${cityCode}`)) {
    return { slug: "", label: r.name, code: cityCode, altCountyCode: cInfo.altCountyCode, refPrice: r.price, needsDiscovery: true };
  }

  if (sp) {
    const slug = sp.u || (dp?.du?.endsWith("_list_pinggu") ? "" : dp?.du) || "";
    return { slug, label: sp.u ? sp.n : r.name, code: cityCode, refPrice: sp.p || r.price };
  }
  if (r.dataLevel === "city" && !dp?.du) {
    return { slug: cityCode ? `${cityCode}_list_pinggu` : "", label: `${r.name}热门`, code: cityCode, refPrice: r.price };
  }
  if (dp?.du && !dp.du.endsWith("_list_pinggu")) {
    return { slug: dp.du, label: `${r.name}`, code: cityCode, refPrice: r.price };
  }
  if (dp?.plates?.[0]?.u) {
    return { slug: dp.plates[0].u, label: dp.plates[0].n, code: cityCode, refPrice: dp.plates[0].p || r.price };
  }
  return { slug: "", label: r.name, code: cityCode, refPrice: r.price };
}

function renderXqSubPanel(r, dp) {
  if (activeId !== r.id) return;
  renderFocusedCommunity(r);
  const mount = document.getElementById("xqMount");
  if (!mount) return;
  const scope = resolveTargetXqScope(r, dp);

  if (liveExtras && scope.needsDiscovery) {
    const attemptKey = `${r.id}:${scope.code}`;
    discoveredDistrictAttempted.add(attemptKey);
    mount.innerHTML = '<div class="xqBox"><div class="plateHead"><span>正在自动检索「' + escapeHtml(r.name) + '」街道与代表小区...</span><small>按需自动获取</small></div></div>';
    discoverDistrictOnDemandHybrid(scope.code, r, scope.altCountyCode).then(foundDp => {
      if (activeId !== r.id) return;
      if (foundDp) mountDistrictPlatesUI(r);
      else renderXqSubPanel(r, dp);
    });
    return;
  }

  if (!scope.slug) {
    mount.innerHTML = "";
    return;
  }

  if (activePlateSlug !== scope.slug) {
    mount.innerHTML = '<div class="xqBox"><div class="plateHead"><span>正在按需获取「' + escapeHtml(scope.label) + '」代表小区...</span><small>查询中</small></div></div>';
    const reqSlug = scope.slug;
    loadPlateCommunitiesHybrid(reqSlug, scope.code, { distId: r.id, plateIdx: selectedPlateInfo?.pIdx ?? -1, plateName: scope.label }).then(res => {
      const curDp = r.sk ? streetPlatesCache?.platesByDistrict?.[r.sk] : dp;
      const latestScope = resolveTargetXqScope(r, curDp);
      if (activeId !== r.id || latestScope.slug !== reqSlug) return;
      activePlateSlug = reqSlug;
      activePlateCommunities = res.items;
      activePlateSourceTag = res.sourceTag;
      renderXqSubPanel(r, curDp);
      scheduleMicroLayerRefresh(40);
    });
    return;
  }

  if (!activePlateCommunities.length) {
    mount.innerHTML = '<div class="xqBox"><div class="plateHead"><span>「' + escapeHtml(scope.label) + '」小区行情</span><small>' + escapeHtml(activePlateSourceTag) + '</small></div><div style="font-size:11.5px;color:var(--ink-muted)">暂未获取到该区域公开小区明细。</div></div>';
    return;
  }

  const isRent = typeof userIntent !== "undefined" && userIntent === "rent";
  const useYld = effectiveRentYield(r);
  mount.innerHTML =
    '<div class="xqBox">' +
      '<div class="plateHead"><span>「' + escapeHtml(scope.label) + '」代表小区 (' + activePlateCommunities.length + ')</span><small>' + escapeHtml(activePlateSourceTag) + ' · 点击查看资料</small></div>' +
      '<div class="xqRows">' +
      activePlateCommunities.map((it, idx) => {
        const diff = scope.refPrice ? Math.round(((it.p - scope.refPrice) / scope.refPrice) * 100) : 0;
        const alphaBadge = diff <= -10
          ? `<span class="levelBadge district">低${Math.abs(diff)}%</span>`
          : diff >= 12
            ? `<span class="levelBadge supplement">高${diff}%</span>`
            : `<span class="levelBadge">适中</span>`;
        const isAct = selectedCommunityDetail && selectedCommunityDetail.id === it.id;
        const dispPrice = isRent && typeof estMonthlyRentFromUnit === "function"
          ? fmtRentShort(estMonthlyRentFromUnit(it.p, useYld))
          : fmtWan(it.p);
        return '<div class="xqRow' + (isAct ? " active" : "") + '" data-xq-idx="' + idx + '">' +
          '<span class="rankNum">' + (idx + 1) + '</span>' +
          '<span class="xqName">' + escapeHtml(it.n) + '</span>' +
          alphaBadge +
          '<span class="price">' + dispPrice + '</span>' +
          '<span class="iconAct">' + (loadingCommunityId === it.id ? "加载..." : "查看") + '</span></div>';
      }).join("") +
      '</div></div>';

  mount.querySelectorAll(".xqRow").forEach(row => {
    row.onclick = () => inspectCommunityItem(r, dp, activePlateCommunities[Number(row.dataset.xqIdx)], true);
  });
}

function mountPlateCommunitiesUI(r, dp) {
  const scope = resolveTargetXqScope(r, dp);
  if (scope.slug !== activePlateSlug) {
    activePlateSlug = "";
    activePlateCommunities = [];
    if (selectedCommunityDetail?.regionId !== r.id) selectedCommunityDetail = null;
  }
  if (selectedMicroCompound && selectedMicroCompound.dist?.id !== r.id) {
    selectedMicroCompound = null;
  }
  renderXqSubPanel(r, dp);
  renderBuyingAdviceUI(r);
  scheduleMicroLayerRefresh(40);
}
