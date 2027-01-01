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
  if (!lc?.hasData) return "";
  const chips = ["exit", "subway", "bus", "shop", "school", "hospital", "park", "culture", "environment"]
    .map(key => lc[key]?.[0]).filter(Boolean).slice(0, 4);
  return '<div class="tipSec"><b>周边直线距离</b><div class="tipAmenityRow">' +
    chips.map(p => `<span class="tipAmenityChip">${scoutBadge(p.kind)} ${escapeHtml(p.shortName)} ${formatScoutDistance(p.distM)}</span>`).join("") + "</div></div>";
}

function buildBuyRentGridHtml(unitPrice, r, opts = {}) {
  const held = heldRentalArea(opts.market);
  if (held) return `<div class="tipSec"><b>面积差大 · 暂不折算</b>整租样本 ${escapeHtml(areaRangeText(held))}，点开看原报价。</div>`;
  if (!unitPrice || unitPrice <= 0) return "";
  const isRent = typeof userIntent !== "undefined" && userIntent === "rent";
  const yld = opts.rentYield || effectiveRentYield(r) || medianCityYield;
  const offer = rentalOffer(opts.market);
  const nearby = homeRentEstimate(opts.market);
  const localRent = !offer && !opts.rentYield && r?.stat?.lease;
  const yldLabel = monthlyQuote(opts.market) ? fmt(offer.count) + " 条" : offer ? "¥" + offer.value + "/㎡" : nearby ? rentEstimateBasis(nearby) : localRent ? "¥" + (localRent.raw * localRent.rate).toFixed(1) + "/㎡" :
    yld ? yld.toFixed(2) + "%" : "暂无";
  const lCfg = RENT_LAYOUTS[rentLayout] || RENT_LAYOUTS.two;
  const mRent = monthlyForHome(unitPrice, r, yld, opts.market);
  const leaseLabel = monthlyQuote(opts.market) ? lCfg.short + "挂牌" : offer ? lCfg.eqSqm + "㎡ 折算" : "估算" + escapeHtml(lCfg.short || "两居");
  if (opts.market?.usage || (isRent && !(mRent > 0))) {
    const rent = isRent && mRent > 0;
    const value = isRent && !rent ? (roomMap() ? "暂无合租单间" : "暂无对应整租") : rent ?
      "¥" + fmt(mRent) + "<small>/月 · " + leaseLabel + "</small>" : fmt(unitPrice) + "<small>元/㎡</small>";
    return '<div class="tipHeroBox"><div class="tipHeroPrice">' + value + '</div></div>';
  }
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
        '<div class="tipHeroPrice">¥' + fmt(mRent) + '<small>/月 · ' + leaseLabel + '</small></div>' +
        '<div class="tipHeroSub"><b>若押一付三 ¥' + fmt(mRent * 4) + '</b>租金占 30% 时月收入 ¥' + fmt(safeSal || 0) + '</div>' +
      '</div>' +
      meterHtml +
      '<div class="tipGrid">' +
         '<div>' + (monthlyQuote(opts.market) ? (roomMap() ? "二手参考 · 单间挂牌" : "二手参考 · 同室数挂牌") : offer ? "二手参考 · 整租挂牌单价" : nearby ? "二手参考 · 估租依据" : localRent ? "住宅参考 · 月租单价" : "二手参考 · 年租售比") + '<b>' + fmt(unitPrice) + '元/㎡ · ' + yldLabel + '</b></div>' +
        (monthlyQuote(opts.market) ?
          '<div>' + (roomMap() ? "单间" : "整套") + '月租范围<b>¥' + fmt(offer.min) + (offer.min === offer.max ? " · 单一报价" : "–" + fmt(offer.max)) + '</b></div>' :
          '<div>同面积月供 · 月供/月租<b>¥' + fmt(eqMort) + ' · ' + (mToR ? mToR + "x" : "--") + '</b></div>') +
      '</div>';
  }
  const yldTitle = offer ? (roomMap() ? "单间挂牌 · " : "整租挂牌 · ") + offer.count + " 条" : nearby ? (nearby.samples ? "周边整租估算" : "区级月报估算") : localRent ? "月租单价 · " + localRent.area : opts.rentYield ? "年租金回报率" : r?.rentYield ? "区域年租金回报率" : "估租采用的年回报率";
  const chgSub = opts.chgStr ? ` · ${escapeHtml(opts.chgStr)}` : "";
  return '<div class="tipHeroBox">' +
      '<div class="tipHeroPrice">' + fmt(unitPrice) + '<small>元/㎡' + chgSub + '</small></div>' +
      '<div class="tipHeroSub"><b>' + calcArea + '㎡ ' + totWan + '万</b>首付' + Math.round(calcDown * 100) + '% ' + downWan + '万</div>' +
    '</div>' +
    meterHtml +
    '<div class="tipGrid">' +
      '<div>30年月供 · ' + leaseLabel + '月租<b>¥' + fmt(mp) + ' · 租¥' + fmt(mRent) + '</b></div>' +
      '<div>' + escapeHtml(yldTitle) + '<b>' + escapeHtml(yldLabel) + '</b></div>' +
    '</div>';
}

const homeTipKey = () => [marketVersion, metricMode, rentLayout, sampleViewKey(), activeHomeBand(), datedFilter(), offerDays()].join(":");
function showRichCommunityTooltip(event, ctx) {
  if (!ctx || lastPointerType === "touch") return;
  lastTooltipRenderCtx = { type: "comm", clientX: event.clientX, clientY: event.clientY, ctx };
  const qCell = Number.isFinite(ctx.lng) ? `${Math.round(ctx.lng * 500)}:${Math.round(ctx.lat * 500)}` : "";
  const tipKey = `comm:${homeTipKey()}:${ctx.key}:${ctx.publicRef?.price || ctx.price || 0}:${qCell}:${ctx.detail?.schemaV || 0}:${typeof microDataVersion !== "undefined" ? microDataVersion : 0}:${typeof userIntent !== "undefined" ? userIntent : "buy"}:${commuteActive ? "c" : ""}`;
  if (tooltip.style.display === "block" && tooltipPlaceId === tipKey) {
    positionTooltip(event.clientX, event.clientY, false);
    return;
  }

  const r = ctx.dist;
  const det = ctx.detail;
  const unitPrice = ctx.price || det?.price || null;
  const reference = !unitPrice && ctx.publicRef;
  const crumbParts = [r?.city?.replace(/市$/, ""), r?.name !== r?.city ? r?.name : "", ctx.plateName].filter(Boolean);
  const badgeHtml = commuteDistBadgeHtml(ctx.lng, ctx.lat);
  const plateDiff = unitPrice && r?.price ? (((unitPrice - r.price) / r.price) * 100) : null;
  const offer = userIntent === "rent" && rentalOffer(ctx.market);
  const chosen = ctx.market?.[ctx.priceSource];
  const wide = !rentMap() && HomeMarket.wideSpread(ctx.market, ctx.fangQuote?.p ?? ctx.fangQuote?.price);
  const rightTag = offer ? (roomMap() ? "单间挂牌 · " : "整租挂牌 · ") + offer.count + " 条" : reference ? (reference.key === "hk" ? "资助房成交" : "印花税申报") : (det?.rating ? det.rating + "分 · " : "") + parcelBasis(ctx);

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
  if (offer) {
    const ex = offer.example;
    samples.push(roomMap() ? `合租 ${ex.room} · ${ex.rooms}室 · ¥${fmt(ex.amount)}/月` : `整租 ${ex.rooms}室 ${ex.area ? ex.area + "㎡ " : ""}¥${fmt(ex.amount)}/月`);
  }
  if (det?.saleSamples?.[0]) { const s = det.saleSamples[0]; samples.push(`在售 ${s.layout} ${s.area}㎡ ${s.totalWan}万`); }
  if (!roomMap() && det?.rentSamples?.[0]) { const rt = det.rentSamples[0]; samples.push(`${rt.whole ? "整租" : "出租（租法未核）"} ${rt.layout} ¥${fmt(rt.monthly)}/月`); }
  if (det?.dealSamples?.[0]) { const dl = det.dealSamples[0]; samples.push(`近成交 ${dl.date.slice(2)} ${dl.layout} ${dl.totalWan}万`); }

  tooltip.style.display = "block";
  tooltipPlaceId = tipKey;
  tooltip.innerHTML =
    '<div class="tipCrumb"><span>' + escapeHtml(crumbParts.join(" › ") || "小区详情") + '</span>' + badgeHtml + '</div>' +
    '<div class="tipTitleRow"><strong>' + escapeHtml(ctx.name) + '</strong><span class="tipBadge ' + (det?.rating >= 8.5 ? "good" : "") + '">' + escapeHtml(rightTag) + '</span></div>' +
    (det?.address ? '<div style="font-size:11px;color:#9eb9ca;margin-bottom:4px">📍 ' + escapeHtml(det.address) + '</div>' : '') +
    (reference ? estateTooltip(reference) : unitPrice ? buildBuyRentGridHtml(unitPrice, r, { showRelMeter: true, chgStr: ctx.mom || (plateDiff !== null ? `较区${plateDiff >= 0 ? "+" : ""}${plateDiff.toFixed(0)}%` : ""), rentYield: ctx.yieldHint || det?.estRentYield, market: ctx.market }) :
      offer ? '<div class="tipFoot">' + (roomMap() ? "单间" : "整租") + '挂牌 · ' + leaseDateLabel(offer) + '</div>' :
      ctx.market?.partSales ? "" :
      ctx.market?.program ? '<div class="tipFoot">有专项住房资料，点击核对适用范围</div>' :
      ctx.market?.village ? '<div class="tipFoot">有 2022 年城中村参考租金，仅供历史对照</div>' :
      '<div class="tipFoot">暂无可用价格</div>') +
    (ctx.market?.partSales ? '<div class="tipSec"><b>分期成交 · 分别核对</b>' +
      ctx.market.partSales.map(t => `<br>${escapeHtml(t.name)} · ${fmt(t.value)} 元/㎡（${t.count} 笔）`).join("") + '</div>' :
      ctx.market?.usage ? '<div class="tipFoot">' + escapeHtml(ctx.market.usage.kind) + ' · 点击核对项目及适用房源</div>' : '') +
    (rentMap() && ctx.market?.ijRents ? '<div class="tipFoot">另有租赁签约 · 未注明整租或合租</div>' : '') +
    (sampleMetric() === "resale" && ctx.market?.saleGuide ? '<div class="tipFoot">可对照 2021 年二手住房参考价</div>' : '') +
    (rentMap() && ctx.market?.guide ? '<div class="tipFoot">可对照 ' + rentalGuide(ctx.market).year + ' 年官方参考租金</div>' : '') +
    (wide ? '<div class="tipFoot">价差较大 · ' + escapeHtml(spreadHint(wide)) + '</div>' : '') +
    (specTags.length ? '<div class="tipTags">' + specTags.slice(0, 6).map(t => '<span class="tipTag">' + escapeHtml(t) + '</span>').join("") + '</div>' : '') +
    (samples.length ? '<div class="tipSec"><b>挂牌/成交：</b>' + escapeHtml(samples.join(" · ")) + '</div>' : '') +
    renderLivingChipsHtml(lc) +
    '<div class="tipFoot"><span>' + (reference ? "点击查看公开记录" : "点击查看小区与附近配套") + '</span><span>' +
    (reference ? "单独统计" : offer ? leaseDateLabel(offer) : ctx.priceSource === "trend" ? chosen.month + " · 平台月均" :
       ctx.priceSource === "board" ? chosen.date + " · 平台榜单" : chosen ? chosen.count + " 条" + (chosen.count < 3 ? " · 样本较少" : " · 单价中位数") : ctx.isMatched ? "平台样本，需核对楼盘" :
      ctx.evidence?.samples ? localBasis(ctx.evidence) + " · " + ctx.evidence.samples + " 个小区" : ctx.evidence?.boards ? "参考附近板块" : unitPrice ? "仅参考区域均价" : "无独立价格") + '</span></div>';
  positionTooltip(event.clientX, event.clientY, true);
}

// The same loaded, filtered set feeds the map, directory and station/amenity tooltips.
function nearbyHomesHtml(lon, lat, view = visibleParcels(), interactive = false) {
  const radiusKm = 1.2;
  const homes = new Map();
  function add(name, price, lng, latitude, estimate, record) {
    if (!matchesParcel(record, search.value.trim().toLowerCase(), provFilter.value)) return;
    if (rentMap()) price = monthlyForHome(price, record.dist, record.yieldHint ?? record.estRentYield, record.market);
    if (!name || !(price > 0) || !Number.isFinite(price)) return;
    const km = haversineKm(lon, lat, lng, latitude);
    if (!Number.isFinite(km) || km > radiusKm) return;
    const key = name.trim();
    const old = homes.get(key);
    if (old && (old.km < km || (old.km === km && !old.estimate))) return;
    homes.set(key, { name, price, km, estimate, record });
  }
  for (const pin of view.pins) add(pin.name, pin.price, pin.lng, pin.lat, rentMap(), pin);
  for (const c of view.compounds) add(c.name, c.unitPrice, c.center[0], c.center[1], !homeIsSample(c), c);
  if (!homes.size) return "";
  const items = [...homes.values()].sort((a, b) => a.km - b.km).slice(0, 3);
  const rows = items.map(c => {
    const prefix = c.estimate ? (c.record.regional ? "区域 " : "≈") : monthlyQuote(c.record.market) ? "报·" : rentMap() ? "折·" : c.record.priceSource === "contract" ? "签约·" : HomeMarket.isDeal(c.record.priceSource) ? "成交 " : "挂牌 ";
    const value = prefix + (rentMap() ? fmtRentShort(c.price) : fmtWan(c.price, 2) + "/㎡");
    const html = `<span>${escapeHtml(c.name)} · ${Math.round(c.km * 1000)} m</span><b>${value}</b>`;
    return interactive && c.record.key
      ? `<button class="tipRow" type="button" data-near-home="${escapeHtml(c.record.key)}" data-near-pin="${!c.record.center}">${html}</button>`
      : `<div class="tipRow">${html}</div>`;
  }).join("");
  const note = items.some(c => c.estimate && !c.record.regional) ? " · ≈ 估算" : "";
  return `<div class="tipSec"><b>视野内${listedRent() ? rentCaption() : rentMap() ? RENT_LAYOUTS[rentLayout].short + "月租参考" : "二手参考"} · 直线 ${radiusKm} km 内${note}</b>${rows}</div>`;
}

function showRichMetroTooltip(event, st) {
  if (!st || lastPointerType === "touch") return;
  lastTooltipRenderCtx = { type: "metro", clientX: event.clientX, clientY: event.clientY, st };
  const tipKey = `metro:${homeTipKey()}:${st.key}:${typeof userIntent !== "undefined" ? userIntent : "buy"}:${commuteActive ? "c" : ""}`;
  if (tooltip.style.display === "block" && tooltipPlaceId === tipKey) {
    positionTooltip(event.clientX, event.clientY, false);
    return;
  }

  const nearDist = typeof nearestRegionAtContentPt === "function" ? nearestRegionAtContentPt(st.pt.x, st.pt.y) : null;
  const zoneHit = nearDist ? resolveStreetZoneAtContentPt(nearDist, st.pt.x, st.pt.y) : null;
  const refPrice = zoneHit?.plate?.p || nearDist?.price || null;
  const badgeHtml = commuteDistBadgeHtml(st.lon, st.lat);
  const lineChips = (st.lines || []).map(ln => metroLineChip(ln)).join("");

  const crumb = [st.city, nearDist?.name !== nearDist?.city ? nearDist?.name : "", zoneHit?.plate?.n].filter(Boolean).join(" › ");
  const roleTag = st.hub ? "交通枢纽" : st.transfer ? `${st.lines.length}线换乘` : "地铁站";
  tooltip.style.display = "block";
  tooltipPlaceId = tipKey;
  tooltip.innerHTML =
    '<div class="tipCrumb"><span>' + escapeHtml(crumb || `${st.city} 轨道交通`) + '</span>' + badgeHtml + '</div>' +
    '<div class="tipTitleRow"><strong>' + escapeHtml(typeof fmtMetroStationTitle === "function" ? fmtMetroStationTitle(st.name) : st.name + "站") + '</strong><span class="tipBadge ' + (st.hub || st.transfer ? "good" : "") + '">' + escapeHtml(roleTag) + '</span></div>' +
    '<div class="tipAmenityRow" style="margin:0 0 6px">' + lineChips + '</div>' +
    buildBuyRentGridHtml(refPrice, nearDist, { showRelMeter: true }) +
    nearbyHomesHtml(st.lon, st.lat) +
    '<div class="tipFoot"><span>点击沿线看房或设为通勤起点</span><span>线路示意</span></div>';
  positionTooltip(event.clientX, event.clientY, true);
}

function showRichMetroLineTooltip(event, city, line) {
  if (!city || !line || lastPointerType === "touch") return;
  lastTooltipRenderCtx = null;
  const tipKey = `mline:${city.ad}:${line.n}`;
  if (tooltip.style.display === "block" && tooltipPlaceId === tipKey) {
    positionTooltip(event.clientX, event.clientY, false);
    return;
  }
  tooltip.style.display = "block";
  tooltipPlaceId = tipKey;
  tooltip.innerHTML =
    '<div class="tipCrumb"><span>' + escapeHtml(city.c + " 轨道交通") + '</span><span class="tipBadge">' + (line.pts?.length || 0) + ' 座车站</span></div>' +
    '<div class="tipTitleRow"><strong>' + escapeHtml(line.fn || line.n) + '</strong>' + metroLineChip(line) + '</div>' +
    '<div class="tipFoot"><span>放大地图可查看沿线全部官方色站点与周边房价</span><span>GCJ-02</span></div>';
  positionTooltip(event.clientX, event.clientY, true);
}

function showRichPoiTooltip(event, poi) {
  if (!poi || lastPointerType === "touch") return;
  lastTooltipRenderCtx = { type: "poi", clientX: event.clientX, clientY: event.clientY, poi };
  const tipKey = `poi:${homeTipKey()}:${poi.key}:${typeof userIntent !== "undefined" ? userIntent : "buy"}:${commuteActive ? "c" : ""}`;
  if (tooltip.style.display === "block" && tooltipPlaceId === tipKey) {
    positionTooltip(event.clientX, event.clientY, false);
    return;
  }

  const pt = poi._pt || projectLonLat(poi.lon, poi.lat);
  const nearDist = typeof nearestRegionAtContentPt === "function" ? nearestRegionAtContentPt(pt.x, pt.y) : null;
  const zoneHit = nearDist ? resolveStreetZoneAtContentPt(nearDist, pt.x, pt.y) : null;
  const refPrice = zoneHit?.plate?.p || nearDist?.price || null;
  const st = osmCatalog[poi.kind] || { label: "周边配套" };
  const badgeHtml = commuteDistBadgeHtml(poi.lon, poi.lat);

  const crumb = [nearDist?.city?.replace(/市$/, ""), nearDist?.name !== nearDist?.city ? nearDist?.name : "", zoneHit?.plate?.n].filter(Boolean).join(" › ");
  tooltip.style.display = "block";
  tooltipPlaceId = tipKey;
  tooltip.innerHTML =
    '<div class="tipCrumb"><span>' + escapeHtml(crumb || "生活配套") + '</span>' + badgeHtml + '</div>' +
    '<div class="tipTitleRow"><strong>' + escapeHtml(facilityName(poi)) + '</strong><span class="tipBadge">' + escapeHtml(st.label) + '</span></div>' +
    buildBuyRentGridHtml(refPrice, nearDist, {}) +
    nearbyHomesHtml(poi.lon, poi.lat) +
    '<div class="tipFoot">' + escapeHtml(scoutAdvice(poi.kind)) + "</div>" +
    '<div class="tipFoot"><span>所在区域价格参考</span><span>' + poi.lon.toFixed(4) + '°, ' + poi.lat.toFixed(4) + '°</span></div>';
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
  const diffPct = unitPrice && r.price && !r.inherited && pl.period && pl.period === r.period && !pl.isOfficialOnly ? (((unitPrice - r.price) / r.price) * 100) : null;
  const anchor = computeStreetSeedsForDistrict(r, subInfo)?.[plateIdx];
  const posTag = pl.isOfficialOnly
    ? "沿用区域均价"
    : !pl.period ? "目录参考" : (diffPct !== null ? (diffPct >= 8 ? `高于区域 +${diffPct.toFixed(0)}%` : diffPct <= -8 ? `低于区域 ${diffPct.toFixed(0)}%` : "接近区域均价") : "街道板块");
  const posCls = diffPct !== null ? (diffPct <= -8 ? "good" : diffPct >= 12 ? "warn" : "") : "";
  const badgeHtml = commuteDistBadgeHtml(gLon, gLat);

  const crumbBase = [r.province !== r.city ? r.province : "", r.city?.replace(/市$/, ""), r.name !== r.city ? r.name : ""].filter(Boolean).join(" · ");
  const comms = pl.u && typeof getKnownPlateCommunities === "function"
    ? getKnownPlateCommunities(pl.u)
    : (subInfo.dp?.du && typeof getKnownPlateCommunities === "function" ? getKnownPlateCommunities(subInfo.dp.du) : null);
  const lc = typeof queryNearbyLivingCircle === "function" ? queryNearbyLivingCircle(gLon, gLat, 1.2) : null;

  tooltip.style.display = "block";
  tooltipPlaceId = tipKey;
  tooltip.innerHTML =
    '<div class="tipCrumb"><span>' + escapeHtml(crumbBase || r.city) + '</span>' + badgeHtml + '</div>' +
    '<div class="tipTitleRow"><strong>' + escapeHtml(`${r.name} · ${pl.n}`) + '</strong><span class="tipBadge ' + posCls + '">' + escapeHtml(posTag) + '</span></div>' +
    (revLine ? '<div style="font-size:11px;color:#9ed4f0;margin-bottom:4px">' + escapeHtml(revLine) + '</div>' : '') +
    buildBuyRentGridHtml(unitPrice, r, { showRelMeter: diffPct !== null, chgStr: pl.period && pl.m || "" }) +
    (pl.isOfficialOnly ? "" : '<div class="tipSec">房天下 · ' +
      escapeHtml(pl.period || "目录参考 · 未注明月份") + '</div>') +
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
    if (r) showRichStreetTooltip(fakeEvent, r, c.plateIdx, projectLonLat(c.gLon, c.gLat), c.fromCapsule);
  } else if (c.type === "comm") {
    const det = c.ctx.detail?.c && c.ctx.detail?.id
      ? (xqBrowserCache.details[`${c.ctx.detail.c}:${c.ctx.detail.id}`]?.detail || c.ctx.detail)
      : c.ctx.detail;
    showRichCommunityTooltip(fakeEvent, { ...c.ctx, detail: det });
  } else if (c.type === "metro" || c.type === "poi") {
    // Tile completion can change the nearest homes without moving the pointer.
    const item = c.type === "metro" ? renderedMetroStationsByKey.get(c.st.key) : renderedPoisByKey.get(c.poi.key);
    if (!item) { hideTip(); return; }
    tooltipPlaceId = "";
    if (c.type === "metro") showRichMetroTooltip(fakeEvent, item);
    else showRichPoiTooltip(fakeEvent, item);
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
        '<div class="tipFoot"><span>' + escapeHtml(r.stat ? publicPriceSummary(r.stat).statPeriod :
          r.period ? (r.oldPeriod ? "较早数据 · " : "二手参考 · ") + r.period : "放大可看街道与小区") + '</span><span>' + escapeHtml((r.source || "").slice(0, 16)) + '</span></div>'
      ) : r.newPrice ? '<div class="tipMain">新房参考 ' + fmt(r.newPrice) + ' 元/㎡</div><div class="tipFoot">暂无可核实的二手房均价</div>' :
        "<span>暂无公开均价样本</span>");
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
