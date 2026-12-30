// Selected community and district panels, including on-demand discovery.
let communityRequest = 0;
function invalidateCommunityRequest() {
  communityRequest++;
  loadingCommunityId = "";
}

function renderFocusedCommunity(r) {
  const mount = document.getElementById("focusedCommunity");
  if (!mount || activeId !== r.id) return;
  const detail = selectedCommunityDetail?.regionId === r.id ? selectedCommunityDetail : null;
  const comp = selectedMicroCompound?.dist?.id === r.id ? selectedMicroCompound : null;
  const provenance = comp?.isMatched
    ? '<div class="metricBasis">按名称匹配挂牌样本。已知所属区县的样本限同区匹配，请核对地址和分期。</div>' : "";
  let html = detail ? renderCommunitySpecCardHtml(detail, detail.platePrice)
    : comp ? renderMicroCompoundCardHtml(comp, r) : "";
  if (loadingCommunityId && !html) html = '<p class="filterHelp">正在读取小区资料…</p>';
  const source = Number.isSafeInteger(comp?.osmId) ? `<a class="parcelCredit" href="https://www.openstreetmap.org/way/${comp.osmId}" target="_blank" rel="noopener noreferrer">查看 OpenStreetMap 地块 ↗</a>` : "";
  mount.innerHTML = html + provenance + source;
}

async function inspectCommunityItem(r, dp, item, fly = true, parcel = null) {
  if (!item || activeId !== r.id) return;
  const token = ++communityRequest;
  selectedMicroCompound = parcel;
  selectedCommunityDetail = null;
  loadingCommunityId = item.id;
  inspectorToTop();
  renderXqSubPanel(r, dp);
  const sf = dp?.scaleFactor || 1;
  const det = await loadCommunityDetailHybrid(item.c, item.id, sf, item);
  if (token !== communityRequest || activeId !== r.id) return;
  loadingCommunityId = "";
  if (det) {
    selectedCommunityDetail = { ...det, regionId: r.id, price: item.p || det.price,
      rawSample: item.rp, sampleDate: publicSampleDate(item),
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

function onTapResidentialCompound(compKey) {
  const comp = renderedCompoundsByKey.get(compKey);
  if (!comp) return;
  const r = comp.dist || (activeId ? placeById.get(activeId) : null);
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
          isMatched: comp.isMatched,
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

function renderLivingCircleCardHtml(gLon, gLat) {
  if (!Number.isFinite(gLon) || !Number.isFinite(gLat)) return "";
  let radiusUsed = 1.2;
  let lc = queryNearbyLivingCircle(gLon, gLat, 1.2);
  const cellLoaded = microCellCache.has(microCellKeyForGcj(gLon, gLat)) || (!!osmIndex && !osmLoading && !osmUnavailable);
  if (!lc.hasData && cellLoaded) {
    lc = queryNearbyLivingCircle(gLon, gLat, 2.0);
    radiusUsed = 2.0;
  }
  if (!lc.hasData) {
    if (cellLoaded) {
      return '<div class="livingBox"><div class="livingCatRow"><b>附近配套</b><span>2 公里内暂无相关标注，实际情况需另行核实。</span></div></div>';
    }
    return '<div class="livingBox"><div class="livingCatRow"><b>附近配套</b><span>周边资料尚未加载或暂不可用。</span></div></div>';
  }
  const fmtD = m => (m >= 1000 ? `${(m / 1000).toFixed(1)}km` : `${m}m`);
  const row = (icon, title, list) => list.length
    ? `<div class="livingCatRow"><b>${icon} ${title} (${list.length})</b><span>${escapeHtml(list.slice(0, 3).map(x => `${x.shortName}(${fmtD(x.distM)})`).join("、"))}</span></div>`
    : "";
  const rowsHtml = [
    row("🚇", "地铁/车站", lc.subway),
    row("🏫", "学校教育", lc.school),
    row("🏥", "医疗医院", lc.hospital),
    row("🛒", "商超菜场", lc.shop),
    row("🌳", "公园绿地", lc.park),
  ].filter(Boolean).join("");
  if (!rowsHtml) return "";
  return '<div class="livingBox"><div style="font-size:11.5px;font-weight:800;color:var(--ink)">附近配套 · 直线距离（周边 ' + radiusUsed + 'km）</div>' + rowsHtml + '</div>';
}

function communityBudget(price, yieldRate) {
  if (!(price > 0)) return "";
  const total = price * calcArea;
  const monthly = Math.round(calcMonthlyPayment(total * (1 - calcDown), calcRate, 30));
  const rent = estMonthlyRentFromUnit(price, yieldRate);
  const layout = RENT_LAYOUTS[rentLayout] || RENT_LAYOUTS.two;
  return `<div class="localBudget">
    <div><small>${calcArea}㎡ 总价约</small><b>${(total / 10000).toFixed(1)} 万</b></div>
    <div><small>首付 ${Math.round(calcDown * 100)}% 月供</small><b>¥${fmt(monthly)}</b></div>
    ${rent ? `<div><small>${layout.short}估算月租</small><b>¥${fmt(rent)}</b></div>` : ""}
  </div><div class="metricBasis">等额本息 30 年，年利率 ${calcRate}%。可在下方月供测算中调整。</div>`;
}

function renderCommunitySpecCardHtml(xq, platePrice) {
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
  const sampleInfo = [xq.isXf ? "新房参考" : "挂牌样本", xq.sampleDate,
    xq.rawSample && xq.rawSample !== xq.price ? `原值 ${fmt(xq.rawSample)} 元/㎡，已按区域口径调整` : ""].filter(Boolean).join(" · ");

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
  if (xq.rentSamples?.length) {
    const rt = xq.rentSamples[0];
    sampleParts.push(`整租参考：${rt.layout} ¥${fmt(rt.monthly)}/月` + (xq.estRentYield ? `（样本租售比 ${xq.estRentYield}%）` : ""));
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

  return '<div class="xqSpecCard">' +
    '<div class="plateHead">' +
      '<span>' + escapeHtml(xq.name) + (xq.rating ? ' <small style="color:var(--brand-ink);font-weight:800">' + escapeHtml(xq.rating) + "分</small>" : "") + '</span>' +
      '<small>' + escapeHtml(sampleInfo) + '</small>' +
    '</div>' +
    '<div style="font-size:12px;color:var(--ink)"><b>' + (xq.price ? fmt(xq.price) + " 元/㎡" : "暂无均价") + '</b>' +
      (alphaStr ? ' · <span style="color:var(--ink-secondary)">' + alphaStr + '</span>' : '') +
      (xq.address ? '<div style="font-size:11px;color:var(--ink-muted);margin-top:2px">地址：' + escapeHtml(xq.address) + '</div>' : '') +
    '</div>' +
    communityBudget(xq.price, xq.estRentYield || effectiveRentYield(placeById.get(xq.regionId))) +
    scoreBarHtml +
    (fields.length ? '<div class="xqSpecGrid">' + fields.map(([label, value]) =>
      `<div class="xqSpecCell"><span>${label}</span><b>${escapeHtml(value)}</b></div>`).join("") + '</div>' : "") +
    (tagParts.length ? '<div class="xqTagRow">' + tagParts.join("") + '</div>' : '') +
    (xq.mainLayouts ? '<div style="font-size:11.3px;color:var(--ink-secondary)"><b>主力户型：</b>' + escapeHtml(xq.mainLayouts) + '</div>' : '') +
    (sampleParts.length ? '<div style="font-size:11.5px;color:var(--ink-secondary);line-height:1.45">' + escapeHtml(sampleParts.join(" ｜ ")) + '</div>' : '') +
    dealsHtml +
    renderLivingCircleCardHtml(xq.lng, xq.lat) +
    nearHtml +
  '</div>';
}

function renderMicroCompoundCardHtml(comp, r) {
  if (!comp) return "";
  const uPrice = comp.unitPrice || r?.price || 0;
  const basis = comp.isMatched ? "同城名称匹配，需核对楼盘地址。" :
    comp.plateName ? `按区域和附近样本估算，临近${comp.plateName}。` : "按所属区域与附近样本估算，暂无独立挂牌样本。";
  return '<div class="xqSpecCard">' +
    '<div class="plateHead"><span>' + escapeHtml(comp.name) + '</span><small>' + (comp.isMatched ? "挂牌样本" : "周边估算") + '</small></div>' +
    '<div class="parcelPrice"><b>' + (uPrice ? (comp.isMatched ? "" : "≈") + fmt(uPrice) + ' 元/㎡' : '暂无均价') + '</b></div>' +
    '<div class="metricBasis">' + escapeHtml(basis) + '</div>' +
    communityBudget(uPrice, comp.yieldHint || effectiveRentYield(r)) +
    renderLivingCircleCardHtml(comp.center?.[0], comp.center?.[1]) +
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
            scaleFactor: existingDp?.scaleFactor || json.scaleFactor || 1,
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
    let sf = existingDp?.scaleFactor || 1;
    if (!existingDp && matched?.fp > 500 && r.price > 500 && Math.abs(r.price / matched.fp - 1) > 0.05) {
      sf = Number(Math.max(0.78, Math.min(1.32, r.price / matched.fp)).toFixed(3));
    }
    let plates = existingDp?.plates || [];
    if (matched) {
      const dTarget = workerUrl ? `${workerUrl.replace(/\/$/, "")}/raw/plate?u=${encodeURIComponent(du)}` : `https://m.fang.com/fangjia/${du}/`;
      const dHtml = await fetchCorsHtml(dTarget);
      const discovered = readMarketPlates(dHtml, du, sf).slice(0, 18);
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
    streetPlatesCache.platesByDistrict[dynKey] = { city: (r.city || "").replace(/市$/, ""), code: finalCode, du, district: r.name, scaleFactor: sf, plates };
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
    return { slug: "", label: r.name, code: cityCode, altCountyCode: cInfo.altCountyCode, refPrice: r.price, sf: 1, needsDiscovery: true };
  }

  if (sp) {
    const slug = sp.u || (dp?.du?.endsWith("_list_pinggu") ? "" : dp?.du) || "";
    return { slug, label: sp.u ? sp.n : r.name, code: cityCode, refPrice: sp.p || r.price, sf: dp?.scaleFactor || 1 };
  }
  if (r.dataLevel === "city" && !dp?.du) {
    return { slug: cityCode ? `${cityCode}_list_pinggu` : "", label: `${r.name}热门`, code: cityCode, refPrice: r.price, sf: 1 };
  }
  if (dp?.du && !dp.du.endsWith("_list_pinggu")) {
    return { slug: dp.du, label: `${r.name}`, code: cityCode, refPrice: r.price, sf: dp.scaleFactor || 1 };
  }
  if (dp?.plates?.[0]?.u) {
    return { slug: dp.plates[0].u, label: dp.plates[0].n, code: cityCode, refPrice: dp.plates[0].p || r.price, sf: dp.scaleFactor || 1 };
  }
  return { slug: "", label: r.name, code: cityCode, refPrice: r.price, sf: 1 };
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
    loadPlateCommunitiesHybrid(reqSlug, scope.code, scope.sf, { distId: r.id, plateIdx: selectedPlateInfo?.pIdx ?? -1, plateName: scope.label }).then(res => {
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
