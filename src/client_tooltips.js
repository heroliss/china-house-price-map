// Hover details and positioning across zoom levels.
function positionTooltip(clientX, clientY, measureNow = false) {
  const pad = 16;
  if (measureNow || !tipBoxSize.w) {
    tipBoxSize = { w: tooltip.offsetWidth || 330, h: tooltip.offsetHeight || 200 };
  }
  const w = tipBoxSize.w, h = tipBoxSize.h;
  const shellRect = viewMetrics().rect || { right: window.innerWidth };
  const maxRight = Math.min(window.innerWidth - 10, Math.max(shellRect.right - 8, window.innerWidth - 450));
  let x = clientX + pad;
  if (x + w > maxRight) x = Math.max(10, clientX - w - pad);
  if (x + w > window.innerWidth - 10) x = Math.max(10, window.innerWidth - w - 10);
  let y = clientY + pad;
  if (y + h > window.innerHeight - 10) y = Math.max(10, clientY - h - 14);
  if (y + h > window.innerHeight - 10) y = Math.max(10, window.innerHeight - h - 10);
  tooltip.style.transform = `translate3d(${Math.round(x)}px,${Math.round(y)}px,0)`;
}

function commuteDistBadgeHtml(gLon, gLat) {
  if (!commuteActive || !commuteAnchor || !Number.isFinite(gLon) || !Number.isFinite(gLat)) return "";
  const dKm = haversineKm(commuteAnchor.lon, commuteAnchor.lat, gLon, gLat);
  if (!Number.isFinite(dKm) || dKm < 0.02 || dKm > 1500) return "";
  const dStr = dKm < 1 ? `${Math.round(dKm * 1000)}m` : `${dKm.toFixed(1)}km`;
  return `<span class="tipBadge">距起点直线 ${dStr}</span>`;
}

function renderLivingChipsHtml(lc) {
  if (!lc || !lc.hasData) return "";
  const fmtD = m => (m >= 1000 ? `${(m / 1000).toFixed(1)}km` : `${m}m`);
  const chips = [];
  if (lc.subway.length) chips.push(`🚇 ${lc.subway[0].shortName} ${fmtD(lc.subway[0].distM)}`);
  if (lc.school.length) chips.push(`🏫 ${lc.school[0].shortName} ${fmtD(lc.school[0].distM)}${lc.school.length > 1 ? ` +${lc.school.length - 1}` : ""}`);
  if (lc.hospital.length) chips.push(`🏥 ${lc.hospital[0].shortName} ${fmtD(lc.hospital[0].distM)}`);
  if (lc.shop.length) chips.push(`🛒 ${lc.shop[0].shortName} ${fmtD(lc.shop[0].distM)}`);
  if (lc.park.length) chips.push(`🌳 ${lc.park[0].shortName} ${fmtD(lc.park[0].distM)}`);
  if (!chips.length) return "";
  return '<div class="tipSec"><b>周边直线距离</b><div class="tipAmenityRow">' +
    chips.slice(0, 4).map(c => '<span class="tipAmenityChip">' + escapeHtml(c) + '</span>').join("") +
    '</div></div>';
}

function buildBuyRentGridHtml(unitPrice, r, opts = {}) {
  if (!unitPrice || unitPrice <= 0) return "";
  const isRent = typeof userIntent !== "undefined" && userIntent === "rent";
  const yld = opts.rentYield || effectiveRentYield(r) || medianCityYield;
  const yldLabel = yld ? yld.toFixed(2) + "%" : "暂无";
  const lCfg = RENT_LAYOUTS[rentLayout] || RENT_LAYOUTS.two;
  const mRent = estMonthlyRentFromUnit(unitPrice, yld);
  const totWan = ((unitPrice * calcArea) / 10000).toFixed(1);
  const downWan = ((unitPrice * calcArea * calcDown) / 10000).toFixed(1);
  const mp = Math.round(calcMonthlyPayment(unitPrice * calcArea * (1 - calcDown), calcRate, 30));
  const safeSal = mRent ? Math.round((mRent / 0.3) / 100) * 100 : null;
  const eqMort = Math.round(calcMonthlyPayment(unitPrice * (lCfg.eqSqm || 65) * (1 - calcDown), calcRate, 30));
  const mToR = mRent ? (eqMort / mRent).toFixed(1) : null;
  // Visual horizontal meter: either relative position to district price, or 10-year peak-trough water level
  let meterHtml = "";
  if (r?.price && opts.showRelMeter && Math.abs(unitPrice - r.price) / r.price > 0.02) {
    const pct = Math.max(4, Math.min(96, 50 + ((unitPrice - r.price) / r.price) * 85));
    const diff = (((unitPrice - r.price) / r.price) * 100).toFixed(0);
    meterHtml = '<div class="tipMeterWrap"><div class="tipMeterHead"><span>相对全区均价</span><b>' + (diff >= 0 ? `偏高 +${diff}%` : `偏低 ${diff}%`) + '</b></div>' +
      '<div class="tipMeterTrack"><span class="tipMeterPin" style="left:' + pct.toFixed(1) + '%"></span></div></div>';
  } else if (r?.peakPrice && r?.troughPrice && r.peakPrice > r.troughPrice && r.price) {
    const pos = Math.max(4, Math.min(96, ((r.price - r.troughPrice) / (r.peakPrice - r.troughPrice)) * 100));
    const dd = r.drawdownPct ?? Number((((r.price - r.peakPrice) / r.peakPrice) * 100).toFixed(0));
    meterHtml = '<div class="tipMeterWrap"><div class="tipMeterHead"><span>十年房价水位</span><b>距峰值 ' + dd + '%</b></div>' +
      '<div class="tipMeterTrack"><span class="tipMeterPin" style="left:' + pos.toFixed(1) + '%"></span></div></div>';
  }

  if (isRent) {
    return '<div class="tipHeroBox">' +
        '<div class="tipHeroPrice">¥' + fmt(mRent) + '<small>/月 · 估算' + escapeHtml(lCfg.short || "两居") + '</small></div>' +
        '<div class="tipHeroSub"><b>若押一付三 ¥' + fmt(mRent * 4) + '</b>租金占 30% 时月收入 ¥' + fmt(safeSal || 0) + '</div>' +
      '</div>' +
      meterHtml +
      '<div class="tipGrid">' +
        '<div>二手参考 · 年租售比<b>' + fmt(unitPrice) + '元/㎡ · ' + yldLabel + '</b></div>' +
        '<div>同面积月供 · 月供/月租<b>¥' + fmt(eqMort) + ' · ' + (mToR ? mToR + "x" : "--") + '</b></div>' +
      '</div>';
  }
  const yldTitle = opts.rentYield ? "年租金回报率" : r?.rentYield ? "区域年租金回报率" : "估租采用的年回报率";
  const chgSub = opts.chgStr ? ` · ${escapeHtml(opts.chgStr)}` : "";
  return '<div class="tipHeroBox">' +
      '<div class="tipHeroPrice">' + fmt(unitPrice) + '<small>元/㎡' + chgSub + '</small></div>' +
      '<div class="tipHeroSub"><b>' + calcArea + '㎡ ' + totWan + '万</b>首付' + Math.round(calcDown * 100) + '% ' + downWan + '万</div>' +
    '</div>' +
    meterHtml +
    '<div class="tipGrid">' +
      '<div>30年月供 · 估算' + escapeHtml(lCfg.short || "两居") + '月租<b>¥' + fmt(mp) + ' · 租¥' + fmt(mRent) + '</b></div>' +
      '<div>' + yldTitle + '<b>' + escapeHtml(yldLabel) + '</b></div>' +
    '</div>';
}

function showRichCommunityTooltip(event, ctx) {
  if (!ctx || lastPointerType === "touch") return;
  lastTooltipRenderCtx = { type: "comm", clientX: event.clientX, clientY: event.clientY, ctx };
  const qCell = Number.isFinite(ctx.lng) ? `${Math.round(ctx.lng * 500)}:${Math.round(ctx.lat * 500)}` : "";
  const tipKey = `comm:${ctx.key}:${qCell}:${ctx.detail?.schemaV || 0}:${typeof microDataVersion !== "undefined" ? microDataVersion : 0}:${typeof userIntent !== "undefined" ? userIntent : "buy"}:${commuteActive ? "c" : ""}`;
  if (tooltip.style.display === "block" && tooltipPlaceId === tipKey) {
    positionTooltip(event.clientX, event.clientY, false);
    return;
  }

  const r = ctx.dist;
  const det = ctx.detail;
  const unitPrice = ctx.price || det?.price || r?.price || null;
  const crumbParts = [r?.city?.replace(/市$/, ""), r?.name !== r?.city ? r?.name : "", ctx.plateName].filter(Boolean);
  const badgeHtml = commuteDistBadgeHtml(ctx.lng, ctx.lat);
  const plateDiff = unitPrice && r?.price ? (((unitPrice - r.price) / r.price) * 100) : null;
  const rightTag = det?.rating
    ? `${det.rating}分 · ${ctx.isMatched ? "挂牌样本" : "周边估算"}`
    : (ctx.isMatched ? "挂牌样本" : "周边估算");

  const specTags = [];
  if (det?.year) specTags.push(`${det.year}年 (${Math.max(0, new Date().getFullYear() - det.year)}年楼龄)`);
  if (det?.plotRatio) specTags.push(`容积率 ${det.plotRatio}${det.plotRatio <= 2.5 ? "低密" : det.plotRatio >= 4.5 ? "高密" : ""}`);
  if (det?.greenRate) specTags.push(`绿化 ${det.greenRate}`);
  if (det?.archType) specTags.push(det.archType);
  if (det?.water || det?.power) specTags.push([det.water, det.power].filter(Boolean).join("/"));
  if (det?.parkingCount && det?.households) specTags.push(`车位1:${(det.parkingCount / det.households).toFixed(1)}`);
  else if (det?.parking) specTags.push(det.parking.slice(0, 12));
  if (det?.propertyFee) specTags.push(`物业 ${det.propertyFee}`);

  const lc = Number.isFinite(ctx.lng) && Number.isFinite(ctx.lat) && typeof queryNearbyLivingCircle === "function"
    ? queryNearbyLivingCircle(ctx.lng, ctx.lat, 1.2)
    : null;

  const samples = [];
  if (det?.saleSamples?.[0]) { const s = det.saleSamples[0]; samples.push(`在售 ${s.layout} ${s.area}㎡ ${s.totalWan}万`); }
  if (det?.rentSamples?.[0]) { const rt = det.rentSamples[0]; samples.push(`整租 ${rt.layout} ¥${fmt(rt.monthly)}/月`); }
  if (det?.dealSamples?.[0]) { const dl = det.dealSamples[0]; samples.push(`近成交 ${dl.date.slice(2)} ${dl.layout} ${dl.totalWan}万`); }

  tooltip.style.display = "block";
  tooltipPlaceId = tipKey;
  tooltip.innerHTML =
    '<div class="tipCrumb"><span>' + escapeHtml(crumbParts.join(" › ") || "小区详情") + '</span>' + badgeHtml + '</div>' +
    '<div class="tipTitleRow"><strong>' + escapeHtml(ctx.name) + '</strong><span class="tipBadge ' + (det?.rating >= 8.5 ? "good" : "") + '">' + escapeHtml(rightTag) + '</span></div>' +
    (det?.address ? '<div style="font-size:11px;color:#9eb9ca;margin-bottom:4px">📍 ' + escapeHtml(det.address) + '</div>' : '') +
    buildBuyRentGridHtml(unitPrice, r, { showRelMeter: true, chgStr: ctx.mom || (plateDiff !== null ? `较区${plateDiff >= 0 ? "+" : ""}${plateDiff.toFixed(0)}%` : ""), rentYield: det?.estRentYield }) +
    (specTags.length ? '<div class="tipTags">' + specTags.slice(0, 6).map(t => '<span class="tipTag">' + escapeHtml(t) + '</span>').join("") + '</div>' : '') +
    (samples.length ? '<div class="tipSec"><b>挂牌/成交：</b>' + escapeHtml(samples.join(" · ")) + '</div>' : '') +
    renderLivingChipsHtml(lc) +
    '<div class="tipFoot"><span>点击查看小区与附近配套</span><span>' + (ctx.isMatched ? "同城样本，需核对楼盘" : "参考周边均价，非独立报价") + '</span></div>';
  positionTooltip(event.clientX, event.clientY, true);
}

function showRichMetroTooltip(event, st) {
  if (!st || lastPointerType === "touch") return;
  lastTooltipRenderCtx = { type: "metro", clientX: event.clientX, clientY: event.clientY, st };
  const tipKey = `metro:${st.key}:${typeof userIntent !== "undefined" ? userIntent : "buy"}:${commuteActive ? "c" : ""}`;
  if (tooltip.style.display === "block" && tooltipPlaceId === tipKey) {
    positionTooltip(event.clientX, event.clientY, false);
    return;
  }

  const nearDist = typeof nearestRegionAtContentPt === "function" ? nearestRegionAtContentPt(st.pt.x, st.pt.y) : null;
  const zoneHit = nearDist ? resolveStreetZoneAtContentPt(nearDist, st.pt.x, st.pt.y) : null;
  const refPrice = zoneHit?.plate?.p || nearDist?.price || null;
  const badgeHtml = commuteDistBadgeHtml(st.lon, st.lat);
  const lineChips = (st.lines || []).map(ln =>
    `<span class="metroLineChip" style="background:${ln.cl}">${escapeHtml(ln.n)}</span>`
  ).join("");

  const nearComms = [];
  if (typeof renderedCommPinsByKey !== "undefined") {
    for (const pin of renderedCommPinsByKey.values()) {
      const dM = Math.round(haversineKm(st.lon, st.lat, pin.lng, pin.lat) * 1000);
      if (dM <= 1500) nearComms.push({ name: pin.name, price: pin.price, dM });
    }
  }
  if (nearComms.length < 3 && typeof renderedCompoundsByKey !== "undefined") {
    for (const comp of renderedCompoundsByKey.values()) {
      const dM = Math.round(haversineKm(st.lon, st.lat, comp.center[0], comp.center[1]) * 1000);
      if (dM <= 1200 && !nearComms.some(x => x.name === comp.name)) {
        nearComms.push({ name: comp.name, price: comp.unitPrice, dM });
      }
    }
  }
  nearComms.sort((a, b) => a.dM - b.dM);

  const crumb = [st.city, nearDist?.name !== nearDist?.city ? nearDist?.name : "", zoneHit?.plate?.n].filter(Boolean).join(" › ");
  const roleTag = st.hub ? "交通枢纽" : st.transfer ? `${st.lines.length}线换乘` : "地铁站";
  tooltip.style.display = "block";
  tooltipPlaceId = tipKey;
  tooltip.innerHTML =
    '<div class="tipCrumb"><span>' + escapeHtml(crumb || `${st.city} 轨道交通`) + '</span>' + badgeHtml + '</div>' +
    '<div class="tipTitleRow"><strong>' + escapeHtml(typeof fmtMetroStationTitle === "function" ? fmtMetroStationTitle(st.name) : st.name + "站") + '</strong><span class="tipBadge ' + (st.hub || st.transfer ? "good" : "") + '">' + escapeHtml(roleTag) + '</span></div>' +
    '<div class="tipAmenityRow" style="margin:0 0 6px">' + lineChips + '</div>' +
    buildBuyRentGridHtml(refPrice, nearDist, { showRelMeter: true }) +
    (nearComms.length
      ? '<div class="tipSec"><b>地铁站周边 1.2 km 内的小区</b>' + nearComms.slice(0, 3).map(c =>
          `<div class="tipRow"><span>${escapeHtml(c.name)} (${c.dM}m · 约${Math.max(1, Math.round(c.dM / 75))}分)</span><b>${c.price ? fmtWan(c.price) + "/㎡" : "--"}</b></div>`
        ).join("") + '</div>'
      : '') +
    '<div class="tipFoot"><span>点击查看地铁口片区与小区（通勤圈模式可设为起点）</span><span>官方线路色</span></div>';
  positionTooltip(event.clientX, event.clientY, true);
}

function showRichMetroLineTooltip(event, city, line) {
  if (!city || !line || lastPointerType === "touch") return;
  const tipKey = `mline:${city.ad}:${line.n}`;
  if (tooltip.style.display === "block" && tooltipPlaceId === tipKey) {
    positionTooltip(event.clientX, event.clientY, false);
    return;
  }
  tooltip.style.display = "block";
  tooltipPlaceId = tipKey;
  tooltip.innerHTML =
    '<div class="tipCrumb"><span>' + escapeHtml(city.c + " 轨道交通") + '</span><span class="tipBadge">' + (line.pts?.length || 0) + ' 座车站</span></div>' +
    '<div class="tipTitleRow"><strong>' + escapeHtml(line.fn || line.n) + '</strong><span class="metroLineChip" style="background:' + line.cl + '">' + escapeHtml(line.n) + '</span></div>' +
    '<div class="tipFoot"><span>放大地图可查看沿线全部官方色站点与周边房价</span><span>GCJ-02</span></div>';
  positionTooltip(event.clientX, event.clientY, true);
}

function showRichPoiTooltip(event, poi) {
  if (!poi || lastPointerType === "touch") return;
  lastTooltipRenderCtx = { type: "poi", clientX: event.clientX, clientY: event.clientY, poi };
  const tipKey = `poi:${poi.key}:${typeof userIntent !== "undefined" ? userIntent : "buy"}:${commuteActive ? "c" : ""}`;
  if (tooltip.style.display === "block" && tooltipPlaceId === tipKey) {
    positionTooltip(event.clientX, event.clientY, false);
    return;
  }

  const pt = poi._pt || projectLonLat(poi.lon, poi.lat);
  const nearDist = typeof nearestRegionAtContentPt === "function" ? nearestRegionAtContentPt(pt.x, pt.y) : null;
  const zoneHit = nearDist ? resolveStreetZoneAtContentPt(nearDist, pt.x, pt.y) : null;
  const refPrice = zoneHit?.plate?.p || nearDist?.price || null;
  const st = (typeof MICRO_POI_STYLE !== "undefined" && MICRO_POI_STYLE[poi.kind]) || { icon: "点", label: "周边配套" };
  const badgeHtml = commuteDistBadgeHtml(poi.lon, poi.lat);

  const nearComms = [];
  if (typeof renderedCommPinsByKey !== "undefined") {
    for (const pin of renderedCommPinsByKey.values()) {
      const dM = Math.round(haversineKm(poi.lon, poi.lat, pin.lng, pin.lat) * 1000);
      if (dM <= 1500) nearComms.push({ name: pin.name, price: pin.price, dM });
    }
  }
  if (nearComms.length < 3 && typeof renderedCompoundsByKey !== "undefined") {
    for (const comp of renderedCompoundsByKey.values()) {
      const dM = Math.round(haversineKm(poi.lon, poi.lat, comp.center[0], comp.center[1]) * 1000);
      if (dM <= 1200 && !nearComms.some(x => x.name === comp.name)) {
        nearComms.push({ name: comp.name, price: comp.unitPrice, dM });
      }
    }
  }
  nearComms.sort((a, b) => a.dM - b.dM);

  const crumb = [nearDist?.city?.replace(/市$/, ""), nearDist?.name !== nearDist?.city ? nearDist?.name : "", zoneHit?.plate?.n].filter(Boolean).join(" › ");
  tooltip.style.display = "block";
  tooltipPlaceId = tipKey;
  tooltip.innerHTML =
    '<div class="tipCrumb"><span>' + escapeHtml(crumb || "生活配套") + '</span>' + badgeHtml + '</div>' +
    '<div class="tipTitleRow"><strong>' + escapeHtml(poi.name) + '</strong><span class="tipBadge">' + escapeHtml(st.label) + '</span></div>' +
    buildBuyRentGridHtml(refPrice, nearDist, {}) +
    (nearComms.length
      ? '<div class="tipSec"><b>附近小区参考：</b>' + nearComms.slice(0, 3).map(c =>
          `<div class="tipRow"><span>${escapeHtml(c.name)} (${c.dM}m)</span><b>${c.price ? fmtWan(c.price) + "/㎡" : "--"}</b></div>`
        ).join("") + '</div>'
      : '') +
    '<div class="tipFoot"><span>周边1km住房与租住参考</span><span>' + poi.lon.toFixed(4) + '°, ' + poi.lat.toFixed(4) + '°</span></div>';
  positionTooltip(event.clientX, event.clientY, true);
}

function showRichStreetTooltip(event, r, plateIdx, cursorContentPt = null, fromCapsule = false) {
  if (!r || lastPointerType === "touch") return;
  const subInfo = getDistrictSubItems(r);
  const pl = subInfo?.items?.[plateIdx];
  if (!pl) { showTip(event, r, true); return; }

  const cpt = cursorContentPt || svgToContent(clientToSvg(event.clientX, event.clientY));
  const [gLon, gLat] = svgToLonLat(cpt.x, cpt.y);
  lastTooltipRenderCtx = { type: "street", clientX: event.clientX, clientY: event.clientY, distId: r.id, plateIdx, gLon, gLat, fromCapsule: !!fromCapsule };

  const revGeo = typeof lookupRevGeoSync === "function" ? lookupRevGeoSync(gLon, gLat) : null;
  const revParts = revGeo ? [revGeo.street, revGeo.community, revGeo.road].filter(Boolean) : [];
  const revLine = revParts.length ? `📍 ${[...new Set(revParts)].join(" · ")}` : "";
  const qCell = `${Math.round(gLon * 500)}:${Math.round(gLat * 500)}`;
  const tipKey = `street:${r.id}:${plateIdx}:${qCell}:${revLine}:${typeof fangNormVersion !== "undefined" ? fangNormVersion : 0}:${typeof microDataVersion !== "undefined" ? microDataVersion : 0}:${typeof userIntent !== "undefined" ? userIntent : "buy"}:${commuteActive ? "c" : ""}`;

  if (tooltip.style.display === "block" && tooltipPlaceId === tipKey) {
    positionTooltip(event.clientX, event.clientY, false);
    return;
  }

  if (typeof scheduleViewportCommunityHydration === "function" && state.scale >= MAP_ZOOM.streets) {
    scheduleViewportCommunityHydration(r, plateIdx);
  }
  if (!revGeo && typeof requestCursorRevGeo === "function" && state.scale >= 13) {
    requestCursorRevGeo(gLon, gLat, () => refreshOpenTooltipIfAny());
  }

  const unitPrice = pl.p || r.price;
  const diffPct = unitPrice && r.price && !pl.isOfficialOnly ? (((unitPrice - r.price) / r.price) * 100) : null;
  const anchor = computeStreetSeedsForDistrict(r, subInfo)?.[plateIdx];
  const posTag = pl.isOfficialOnly
    ? "沿用区域均价"
    : (diffPct !== null ? (diffPct >= 8 ? `高于区域 +${diffPct.toFixed(0)}%` : diffPct <= -8 ? `低于区域 ${diffPct.toFixed(0)}%` : "接近区域均价") : "街道板块");
  const posCls = diffPct !== null ? (diffPct <= -8 ? "good" : diffPct >= 12 ? "warn" : "") : "";
  const badgeHtml = commuteDistBadgeHtml(gLon, gLat);

  const crumbBase = [r.province !== r.city ? r.province : "", r.city?.replace(/市$/, ""), r.name !== r.city ? r.name : ""].filter(Boolean).join(" · ");
  const comms = pl.u && typeof getKnownPlateCommunities === "function"
    ? getKnownPlateCommunities(pl.u, subInfo.dp?.scaleFactor || 1)
    : (subInfo.dp?.du && typeof getKnownPlateCommunities === "function" ? getKnownPlateCommunities(subInfo.dp.du, subInfo.dp?.scaleFactor || 1) : null);
  const lc = typeof queryNearbyLivingCircle === "function" ? queryNearbyLivingCircle(gLon, gLat, 1.2) : null;

  tooltip.style.display = "block";
  tooltipPlaceId = tipKey;
  tooltip.innerHTML =
    '<div class="tipCrumb"><span>' + escapeHtml(crumbBase || r.city) + '</span>' + badgeHtml + '</div>' +
    '<div class="tipTitleRow"><strong>' + escapeHtml(`${r.name} · ${pl.n}`) + '</strong><span class="tipBadge ' + posCls + '">' + escapeHtml(posTag) + '</span></div>' +
    (revLine ? '<div style="font-size:11px;color:#9ed4f0;margin-bottom:4px">' + escapeHtml(revLine) + '</div>' : '') +
    buildBuyRentGridHtml(unitPrice, r, { showRelMeter: true, chgStr: pl.m || r.mom || "" }) +
    (comms?.length
      ? '<div class="tipSec"><b>本街道代表小区（Top ' + Math.min(4, comms.length) + '）：</b>' +
        comms.slice(0, 4).map((c, idx) =>
          `<div class="tipRow"><span>${idx + 1}. ${escapeHtml(c.n)}</span><b>${fmtWan(c.p)}/㎡ · ${calcArea}㎡约${((c.p * calcArea) / 10000).toFixed(0)}万</b></div>`
        ).join("") + '</div>'
      : (pl.u ? '<div class="tipSec" style="color:#93b6ca">此板块暂未载入小区样本</div>' : '')) +
    renderLivingChipsHtml(lc) +
    '<div class="tipFoot"><span>点击查看走势和预算测算</span><span>' + escapeHtml(anchor?.source || "位置参考") + '</span></div>';
  positionTooltip(event.clientX, event.clientY, true);
}

function refreshOpenTooltipIfAny() {
  if (!lastTooltipRenderCtx || tooltip.style.display === "none") return;
  const c = lastTooltipRenderCtx;
  const fakeEvent = { clientX: c.clientX, clientY: c.clientY };
  if (c.type === "street") {
    const r = placeById.get(c.distId);
    if (r) showRichStreetTooltip(fakeEvent, r, c.plateIdx, projectLonLat(c.gLon, c.gLat));
  } else if (c.type === "comm") {
    const det = c.ctx.detail?.c && c.ctx.detail?.id
      ? (xqBrowserCache.details[`${c.ctx.detail.c}:${c.ctx.detail.id}`]?.detail || c.ctx.detail)
      : c.ctx.detail;
    showRichCommunityTooltip(fakeEvent, { ...c.ctx, detail: det });
  } else if (c.type === "poi") {
    showRichPoiTooltip(fakeEvent, c.poi);
  }
}

function showTip(event, r, forceMacro = false) {
  if (!r || lastPointerType === "touch") return;
  if (!forceMacro && fineModeEnabled && state.scale >= MAP_ZOOM.streets && r.dataLevel !== "city" && streetPlatesCache) {
    const cpt = svgToContent(clientToSvg(event.clientX, event.clientY));
    const hit = resolveStreetZoneAtContentPt(r, cpt.x, cpt.y);
    if (hit) {
      setSubHoverHighlight(hit.cell.d, `dclip-${r.id}`);
      showRichStreetTooltip(event, r, hit.plateIdx, cpt);
      return;
    }
  }
  const cpt = svgToContent(clientToSvg(event.clientX, event.clientY));
  const [gLon, gLat] = svgToLonLat(cpt.x, cpt.y);
  lastTooltipRenderCtx = { type: "macro", clientX: event.clientX, clientY: event.clientY, distId: r.id };
  const cfg = activeColorConfig();
  const mVal = effectiveMetricValue(r);
  const title = r.city === r.name ? r.name : `${r.city} ${r.name}`;
  const crumb = [r.province !== r.city ? r.province : "", r.city].filter(Boolean).join(" · ");
  const badgeHtml = commuteDistBadgeHtml(gLon, gLat);

  // Top 3 hot street plates inside this district/city when loaded
  let hotPlatesHtml = "";
  if (streetPlatesCache && r.sk) {
    const dp = streetPlatesCache.platesByDistrict?.[r.sk];
    if (dp?.plates?.length) {
      hotPlatesHtml = '<div class="tipSec"><b>热门街道/商圈（' + dp.plates.length + '个）：</b>' +
        dp.plates.slice(0, 3).map(p => `${escapeHtml(p.n)} ${fmtWan(p.p)}`).join(" · ") + '</div>';
    }
  }

  tooltip.style.display = "block";
  const tipKey = `macro:${r.id}:${metricMode}:${typeof userIntent !== "undefined" ? userIntent : "buy"}:${commuteActive ? "c" : ""}`;
  let changed = false;
  if (tooltipPlaceId !== tipKey) {
    changed = true;
    tooltipPlaceId = tipKey;
    tooltip.innerHTML =
      '<div class="tipCrumb"><span>' + escapeHtml(crumb || r.city) + '</span>' + badgeHtml + '</div>' +
      '<div class="tipTitleRow"><strong>' + escapeHtml(title) + '</strong><span class="tipBadge">' + escapeHtml(levelText(r)) + '</span></div>' +
      (r.price ? (
        (metricMode !== "resale" && metricMode !== "estRent" ? '<div class="tipMain">' + cfg.short + "：" + (mVal !== null ? cfg.fmtRow(mVal) : "暂无") + '</div>' : '') +
        buildBuyRentGridHtml(r.price, r, { chgStr: r.yoy || r.mom || "" }) +
        hotPlatesHtml +
        '<div class="tipFoot"><span>放大地图自动展开街道分片与小区</span><span>' + escapeHtml((r.source || "").slice(0, 16)) + '</span></div>'
      ) : "<span>暂无公开均价样本</span>");
  }
  positionTooltip(event.clientX, event.clientY, changed);
}
function hideTip() {
  if (hoverRafId) { cancelAnimationFrame(hoverRafId); hoverRafId = 0; pendingHoverJob = null; }
  tooltip.style.display = "none";
  tooltipPlaceId = "";
  lastTooltipRenderCtx = null;
  setSubHoverHighlight("", "");
}
