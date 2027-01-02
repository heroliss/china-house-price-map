// These are session-only selections. Store only the summary per home, not
// detached DOM nodes, personal commute coordinates or a duplicate tile set.
const homeComparisons = new Map();
let compareHomes = false;
const comparisonVisible = () => compareOpen && compareHomes;

function comparisonCandidate(r) {
  const comp = selectedMicroCompound?.dist?.id === r.id ? selectedMicroCompound : null;
  const detail = selectedCommunityDetail?.regionId === r.id ? selectedCommunityDetail : null;
  if (!comp && !detail) return null;
  const item = comp?.matchedItem || detail;
  const [lon, lat] = comp?.center || [detail?.lng, detail?.lat];
  const osmId = comp?.osmId;
  const key = osmId ? "osm:" + osmId : item?.c && item.id ? communityKey(item) : comp?.key;
  if (!key) return null;
  const record = item && publicSampleRecord(item);
  const slug = record?.slug || detail?.sampleSlug;
  return {
    key, osmId, lon, lat, r, name: comp?.name || detail?.name,
    sample: item?.c && item.id && slug ? { c: item.c, id: item.id, isXf: !!item.isXf, slug } : null,
    price: detail?.price || comp?.unitPrice, year: detail?.year,
    basis: detail?.isXf ? "新房参考" : comp ? localBasis(comp.evidence) || parcelBasis(comp) : "平台样本",
    date: comp && !comp.unitPrice ? "" : saleDate(comp) || (record ? sampleDay(record.at) : detail?.sampleDate || r.period || r.priceDate),
    sk: comp?.market?.sk, ijRents: comp?.market?.ijRents,
    quarter: comp?.market?.quarterKey === HomeMarket.saleQuarter.key ? HomeMarket.saleQuarter.label : "",
    windowLabel: comp?.market?.windowLabel, windowEnd: comp?.market?.windowEnd,
    trend: comp?.market?.trend, pastTrend: comp?.market?.pastTrend, guide: comp?.market?.guide, saleGuide: comp?.market?.saleGuide, partSales: comp?.market?.partSales, unphased: comp?.market?.unphased, period: comp?.market?.period, listing: comp?.evidence?.listing?.price,
    usage: comp?.market?.usage, program: comp?.market?.program, village: comp?.market?.village,
    wide: HomeMarket.wideSpread(comp?.market, comp?.fangQuote?.p ?? comp?.fangQuote?.price),
    url: priceLink(comp, item) || boardUrl(slug), channel: comp ? priceChannel(comp) : "房天下",
    shared: comp?.market?.shared, offers: comp?.market?.rent, rentEstimate: comp?.market?.rentEstimate, layouts: comp?.market?.layouts, code: comp?.market?.code,
    count: comp?.market?.[comp.priceSource]?.count, bands: comp?.market?.deal?.bands,
    yieldRate: detail?.estRentYield || comp?.yieldHint || effectiveRentYield(r),
  };
}

function homeCompareActions(r) {
  const candidate = comparisonCandidate(r);
  if (!candidate) return "";
  const saved = homeComparisons.get(candidate.key);
  if (saved && (saved.price !== candidate.price || saved.basis !== candidate.basis || saved.date !== candidate.date ||
      saved.quarter !== candidate.quarter || saved.windowLabel !== candidate.windowLabel || saved.windowEnd !== candidate.windowEnd ||
      saved.ijRents !== candidate.ijRents || saved.guide !== candidate.guide || saved.saleGuide !== candidate.saleGuide || saved.partSales !== candidate.partSales || saved.unphased !== candidate.unphased || saved.listing !== candidate.listing ||
      saved.wide?.multiple !== candidate.wide?.multiple || saved.usage !== candidate.usage ||
      saved.program !== candidate.program || saved.village !== candidate.village || saved.bands !== candidate.bands || saved.offers !== candidate.offers || saved.shared !== candidate.shared || saved.rentEstimate !== candidate.rentEstimate || saved.layouts !== candidate.layouts || saved.yieldRate !== candidate.yieldRate)) {
    Object.assign(saved, candidate);
    if (comparisonVisible()) renderHomeComparison();
  }
  const added = homeComparisons.has(candidate.key);
  const share = candidate.osmId || candidate.sample ? '<button type="button" class="linkBtn" data-share-home>分享小区</button>' : "";
  return `<div class="homeActions">
    <button type="button" class="miniBtn" id="toggleHomeCompare" aria-pressed="${added}">${added ? "移出小区对比" : "加入小区对比"}</button>
    ${share}</div>`;
}

// Use the same lookup functions as the inspector, centred on each home. An
// in-flight comparison must not inherit tiles from a subsequent map position.
async function loadComparisonPlaces(home) {
  if (!AtlasGeo.validPoint(home.lon, home.lat)) { home.status = "暂无坐标"; return; }
  const index = await getOsmIndex();
  if (!index || homeComparisons.get(home.key) !== home) { home.status = "暂不可用"; return; }
  const [lon, lat] = gcj02ToWgs84Client(home.lon, home.lat);
  const dx = .019 / Math.cos(lat * Math.PI / 180);
  let partial = false;
  const ids = table => {
    if (!table) { partial = true; return []; }
    const hits = AtlasOsm.tiles(table, lon, lat, dx, .019);
    if (hits.length > 12) partial = true;
    return hits.slice(0, 12);
  };
  const [cells, areas, lines, metro] = await Promise.all([
    Promise.all(ids(index.tiles).map(i => getOsmTile(index, i))),
    Promise.all(ids(index.context).map(i => readSupplement(contextTiles, index.context, "data/osm/land-", contextLayers, i))),
    Promise.all(ids(index.lines).map(i => readSupplement(lineTiles, index.lines, "data/osm/line-", ["lines"], i))),
    ensureMetroLoaded(),
  ]);
  if (homeComparisons.get(home.key) !== home) return;
  const local = cells.filter(Boolean);
  const sites = indexSites(areas.filter(Boolean), local);
  const valid = lines.filter(Boolean);
  for (const tile of valid) for (const row of tile.lines) {
    if (!row?._bounds && !AtlasLines.bounds(row)) partial = true;
  }
  home.status = partial || !metro || sites.incomplete || [...cells, ...areas, ...lines].some(t => !t || t.incomplete) ?
    "数据不全" : "已加载";
  const result = queryNearbyLivingCircle(home.lon, home.lat, 2, {
    cells: [stationFacilities(), ...local].filter(Boolean), areas: sites,
  });
  home.places = {};
  for (const key of Object.keys(livingSections)) {
    const poi = result[key]?.[0];
    if (poi) home.places[key] = { name: facilityName(poi), kind: poi.kind, dist: poi.distM, boundary: poi.boundary };
  }
  for (const line of AtlasLines.nearest(valid, lon, lat)) {
    home.places[line.family] = { name: line.name, kind: line.type, dist: Math.round(line.distance) };
  }
}

function loadHomeComparison(home) {
  home.status = "加载中…";
  loadComparisonPlaces(home).catch(() => { home.status = "暂不可用"; }).finally(() => {
    if (homeComparisons.get(home.key) === home && comparisonVisible()) renderHomeComparison();
  });
}

function toggleHomeComparison(r) {
  const home = comparisonCandidate(r);
  if (!home) return;
  if (!homeComparisons.delete(home.key)) {
    if (homeComparisons.size >= 4) { showToast("最多同时比较 4 个小区，移除一个后可继续添加"); return; }
    homeComparisons.set(home.key, home);
    compareHomes = true;
    loadHomeComparison(home);
    showToast("已加入对比 · 仅本页保留");
  }
  updateCompareUI();
  syncHomeActions();
}

function syncHomeActions() {
  const r = placeById.get(activeId);
  const button = document.getElementById("toggleHomeCompare");
  if (!button || !r) return;
  const added = homeComparisons.has(comparisonCandidate(r)?.key);
  button.textContent = added ? "移出小区对比" : "加入小区对比";
  button.setAttribute("aria-pressed", String(added));
}

async function locateComparedHome(home) {
  compareOpen = false;
  updateCompareUI();
  const { osmId, lon, lat, r, sample } = home;
  if (home.manual) { focusSite(home); return; }
  if (osmId && AtlasGeo.validPoint(lon, lat)) {
    await goToOsmHome({ id: osmId, lon, lat, city: r, zoom: Math.max(840, state.scale) });
  } else if (sample) {
    const hit = plateCommunitiesMemory.get(sample.slug)?.items.find(it => communityKey(it) === communityKey(sample));
    if (hit) {
      await flyToCommunitySearchHit({ ...hit, slug: sample.slug, cityName: communityCityNames.get(hit.c), detail: knownDetail(hit) });
    } else selectRegion(r.id);
  } else if (AtlasGeo.validPoint(lon, lat)) focusLonLat(lon, lat, 840, false);
  else selectRegion(r.id);
  if (window.innerWidth <= 900) mapShell.scrollIntoView({ block: "start" });
}


function comparedLayout(home) {
  return leaseGroupInView(home.layouts?.[rentLayout]);
}
function comparedLease(home) {
  if (userIntent === "rent") {
    if (rentLayout === "room") return null;
    if (listedRent()) return comparedLayout(home);
    const market = { layouts: home.layouts, rent: home.offers };
    return heldRentalArea(market) ? home.offers : HomeMarket.leaseFor(market, rentLayout, activeSampleScope());
  }
  return home.offers || (home.layouts && Object.values(home.layouts)[0]);
}
function comparedHomeRows() {
  const area = homeBudgetArea();
  const homes = [...homeComparisons.values()];
  const quote = amount => amount ? "¥" + fmt(amount) : "—";
  const payment = h => Math.round(calcMonthlyPayment(h.price * area * (1 - calcDown), calcRate, 30));
  const rows = [
    ["所在区域", h => [!h.r ? "区域待核实" : h.r.city === h.r.name ? h.r.city : h.r.city + " · " + h.r.name]],
    ["单价参考", h => [h.price ? fmt(h.price) + " 元/㎡" : "—", h.basis + (h.count ? " · " + h.count + " 条" : "") + (h.date ? " · " + h.date : "")]],
  ];
  if (homes.some(h => h.quarter)) rows.push(["成交时段", h => [h.quarter || "未限定季度"]]);
  if (homes.some(h => h.windowLabel)) rows.push(["挂牌日期筛选", h =>
    h.windowLabel ? [h.windowLabel, h.windowEnd ? "截至 " + h.windowEnd : ""] : ["未缩短期限"]]);
  if (homes.some(h => h.wide)) rows.push(["单价差异提示", h => h.wide ?
    [fmt(h.wide.min) + "–" + fmt(h.wide.max) + " 元/㎡", spreadHint(h.wide)] : ["—"]]);
  if (homes.some(h => h.trend)) rows.push(["58 二手月均参考", h =>
    h.trend ? [fmt(h.trend.value) + " 元/㎡", h.trend.month + " · " + trendChange(h.trend)] : ["—"]]);
  if (homes.some(h => h.pastTrend)) rows.push(["历史月均 · 58 同城", h =>
    h.pastTrend ? [fmt(h.pastTrend.value) + " 元/㎡", h.pastTrend.month + " · 仅供对照"] : ["—"]]);
  if (homes.some(h => h.listing)) rows.push(["另按周边挂牌估算", h =>
    h.listing ? ["≈ " + fmt(h.listing) + " 元/㎡"] : ["—"]]);
  if (homes.some(h => h.ijRents)) rows.push(["我爱我家租赁签约", h =>
    h.ijRents ? [h.ijRents.map(signedRentText).join("；"), "签约中位数 · 未区分整租与合租"] : ["—"]]);
  if (homes.some(h => h.partSales)) rows.push(["分期成交中位数", h =>
    h.partSales ? [partSalesText(h.partSales), h.period.start + " 至 " + h.period.last + " · 不合并"] : ["—"], "partSales"]);
  if (homes.some(h => h.unphased)) rows.push(["待核分期的挂牌", h =>
    h.unphased ? [h.unphased.length + " 条示例", "见小区详情，不计入地块价"] : ["—"]]);
  if (homes.some(h => h.usage)) rows.push(["用途及比较限制", h =>
    h.usage ? [h.usage.kind + " · " + h.usage.source, h.usage.note] : ["—"], "usage"]);
  if (homes.some(h => h.program)) rows.push(["专项住房（非市场价）", h =>
    h.program ? [h.program.kind + " · " + h.program.date,
      [HomeMarket.operationText(h.program.operation), h.program.note].filter(Boolean).join("。")] : ["—"], "program"]);
  if (homes.some(h => h.saleGuide)) rows.push(["2021 年二手住房参考价", h => {
    const g = h.saleGuide;
    return g ? [fmt(g.value) + " 元/㎡", "历史对照 · " + g.street + " · 第 " + g.page + " 页 · 序号 " + g.number] : ["—"];
  }, "saleGuide"]);
  if (homes.some(h => h.guide)) rows.push(["官方租金 · 历史对照", h => {
    const g = rentalGuide(h);
    return g ? [g.summary + " 元/㎡·月", g.year + " 年 · " + h.guide.street + " · 第 " + h.guide.page + " 页"] : ["—"];
  }, "guide"]);
  if (homes.some(h => h.village)) rows.push(["2022 年城中村参考", h => {
    const v = h.village;
    if (!v) return ["—"];
    const ranges = v.values.map((x, i) => x && villageTypes[i] + " ¥" + fmt(x)).filter(Boolean);
    return ["历史月租 · 第 " + v.page + " 页", ranges.join(" · ")];
  }, "village"]);
  const band = HomeMarket.areaBand(area);
  const sameArea = h => h.bands?.find(t => t.band === band);
  if (homes.some(sameArea)) {
    rows.push([HomeMarket.saleAreas[band] + " 成交", h => {
      const t = sameArea(h);
      return t ? [fmt(t.value) + " 元/㎡", t.count + " 笔 · " + (t.count < 3 ? "个案参考" : "单价中位数")] : ["—"];
    }]);
  }
  if (homes.some(h => h.price)) {
    rows.push([area + "㎡ 总价", h => [h.price ? (h.price * area / 10000).toFixed(1) + " 万" : "—"]],
      ["估算月供", h => [h.partSales ? "需选定分期" : h.usage ? "需核实用途" : h.price ? quote(payment(h)) : "—"]]);
  }
  if (homes.some(h => h.shared)) {
    rows.push(["合租单间挂牌", h => {
      const g = h.shared;
      return g ? [quote(g.value) + "/月", g.count + " 条 · " + leaseDateLabel(g) +
        (g.count < 3 ? " · 个案参考" : " · 中位数")] : ["—"];
    }], ["单间报价示例", h => {
      const x = h.shared?.example;
      return x ? [quote(x.amount) + "/月", x.room + " · " + x.rooms + " 室合租 · " + leaseBrand(x) + " · " +
        x.date + " " + HomeMarket.dateBasis(x)] : ["—"];
    }, "room"]);
  }
  if (!roomMap() && homes.some(h => h.offers || (!h.usage && !h.manual && h.price && h.yieldRate))) {
    rows.push([area + "㎡ 月租", h => {
      if (h.offers && !(userIntent === "rent" && rentLayout === "room")) {
        const remote = HomeMarket.remoteLeaseArea(h.offers, area);
        if (remote && !(rentMap() && ["direct", "multi"].includes(activeSampleScope()))) {
          return ["—", "整租样本 " + areaRangeText(remote) + " · 暂不折算"];
        }
        const basis = [h.offers.count + " 条整租折算", remote && "面积差大", leaseDateLabel(h.offers), singleLeaseBasis(h.offers)];
        return [quote(HomeMarket.monthly(h.offers, area)), basis.filter(Boolean).join(" · ")];
      }
      if (h.rentEstimate && rentLayout !== "room") {
        return [quote(HomeMarket.monthly(h.rentEstimate, area)), "估算 · " + rentEstimateBasis(h.rentEstimate)];
      }
      if (h.usage) return ["—"];
      const rent = estimatedAreaRent(h.price, h.yieldRate, area);
      return [quote(rent), rent ? "估算" : ""];
    }]);
  }
  if (!roomMap() && homes.some(h => h.offers || h.layouts)) {
    if (userIntent === "rent" && rentLayout !== "room") {
      rows.push([RENT_LAYOUTS[rentLayout].short + rentalBandSuffix() + "整租挂牌", h => {
        const group = comparedLayout(h);
        return group ? [quote(group.value) + "/月", group.count + " 条 · " + leaseAreaSummary(group) + " · " + leaseDateLabel(group)] : ["—"];
      }]);
    }
    const offerInfo = x => x ? [quote(x.amount) + "/月",
      x.rooms + " 室 " + offerArea(x) + " · " + leaseBrand(x) + " · " +
      (x.mandate ? leaseMandate(x) : x.date ? x.date + " " + HomeMarket.dateBasis(x) : "日期不详")] : ["—"];
    rows.push(["整租原报价举例", h => offerInfo(comparedLease(h)?.example), "example"]);
    if (userIntent === "rent") {
      for (const [field, text] of [["low", "本组较低挂牌"], ["high", "本组最高挂牌"]]) {
        if (homes.some(h => comparedLayout(h)?.[field])) {
          rows.push([text, h => offerInfo(comparedLayout(h)?.[field]), field]);
        }
      }
    }
  }
  if (homes.some(h => h.askingRent)) {
    rows.push(["自填整租", h => [quote(h.askingRent), h.askingRent ? "元/月 · 原报价" : ""]]);
  }
  if (homes.some(h => h.year)) rows.push(["竣工", h => [h.year ? h.year + " 年" : "—"]]);
  if (commuteActive && commuteAnchor) {
    rows.push(["距通勤起点", h => [AtlasGeo.validPoint(h.lon, h.lat) ?
      formatScoutDistance(1000 * haversineKm(commuteAnchor.lon, commuteAnchor.lat, h.lon, h.lat)) : "—"], "private"]);
  }
  const nearest = key => h => {
    const p = h.places?.[key];
    if (!p) return [h.status && h.status !== "已加载" ? h.status : "—"];
    const type = osmCatalog[p.kind]?.label || p.kind;
    return [formatScoutDistance(p.dist), (p.name || type) + (p.boundary ? " · 范围" : "")];
  };
  for (const [key, name] of Object.entries({ exit: "地铁口", subway: "车站与枢纽", bus: "公交", shop: "商业与菜场",
    school: "教育", hospital: "医疗", park: "自然景观", culture: "文体", coast: "海岸线", river: "河道中心",
    environment: "环境核实", street: "主次干道", express: "高速与干线", rail: "地面轨道" })) {
    rows.push([name, nearest(key), "nearby"]);
  }
  return rows;
}

function homeComparisonNote() {
  const payment = [...homeComparisons.values()].some(h => h.price && !h.usage) ?
    `月供按首付 ${Math.round(calcDown * 100)}%、年利率 ${calcRate}%、30 年等额本息估算。` : "";
  return `${payment}周边取 2 公里内已标最近点、用地范围或线段。空白表示暂无记录。距离不代表步行路线、学区、景观或污染程度。`;
}

function exportHomeComparison() {
  const records = [...homeComparisons.values()];
  if (!records.length) return;
  const rows = [["比较项目", ...records.map(h => h.name)], ["周边资料", ...records.map(h => h.status)]];
  for (const [label, read, type] of comparedHomeRows()) {
    if (type !== "private") rows.push([label, ...records.map(h => read(h).filter(Boolean).join(" · "))]);
  }
  rows.push(["地块来源", ...records.map(h => AtlasOsm.sourceUrl(h.osmId))],
    ["二手样本来源", ...records.map(h => [h.channel, h.url || boardUrl(h.sample?.slug)].filter(Boolean).join(" "))],
    ...(records.some(h => h.trend) ? [["58 月均参考来源", ...records.map(h => HomeMarket.trendUrl(h.trend, h.code))]] : []),
    ...(records.some(h => h.ijRents) ? [["租赁签约来源", ...records.map(h => h.ijRents?.map(g => HomeMarket.agencyLink(h, g)).join(" ") || "")]] : []),
    ...(records.some(h => h.unphased) ? [["待核分期挂牌明细（不计价）", ...records.map(unphasedCsv)]] : []),
    ...(records.some(h => h.partSales) ? [["分期成交来源", ...records.map(h => h.partSales ? openSalesLink : "")]] : []),
    ...(records.some(h => h.saleGuide) ? [["2021 年二手住房参考价原表", ...records.map(resaleGuideUrl)]] : []),
    ...(records.some(h => h.guide) ? [["历史参考租金来源", ...records.map(h => rentalGuide(h)?.url || "")]] : []),
    ...(records.some(h => h.usage) ? [["用途资料来源", ...records.map(h => h.usage?.url || "")]] : []),
    ...(records.some(h => h.usage?.location) ? [["项目地址核对链接", ...records.map(h => h.usage?.location || "")]] : []),
    ...(records.some(h => h.program || h.village) ? [["专项住房或历史租金来源", ...records.map(h =>
      h.program?.url || (h.village ? villageLink : ""))]] : []),
    ...(records.some(h => h.shared) ? [["单间样本来源", ...records.map(h =>
      h.shared ? leaseSources(h.shared) + " " + leaseLink(h, h.shared.example) : "")]] : []),
    ["整租样本来源", ...records.map(h => {
      const group = comparedLease(h);
      return group ? leaseSources(group) + " " + leaseLink(h, group.example) : "";
    })],
    ...(userIntent === "rent" ? [["low", "本组较低挂牌来源"], ["high", "本组最高挂牌来源"]]
      .filter(([field]) => records.some(h => comparedLayout(h)?.[field]))
      .map(([field, text]) => [text, ...records.map(h => {
        const x = comparedLayout(h)?.[field];
        return x ? leaseLink(h, x) : "";
      })]) : []),
    ["距离来源", "© OpenStreetMap 贡献者 · https://www.openstreetmap.org/copyright"],
    ["说明", homeComparisonNote()]);
  downloadCsv(rows, "小区对比");
}

function renderHomeComparison() {
  const homes = [...homeComparisons.values()];
  const prev = compareSheet.querySelector(".homeCompareScroll");
  const offset = prev && [prev.scrollLeft, prev.scrollTop];
  const focus = compareSheet.contains(document.activeElement) && document.activeElement.dataset.homeAction;
  const busy = homes.some(h => h.status === "加载中…");
  const retry = homes.some(h => h.status === "数据不全" || h.status === "暂不可用");
  const heading = homes.map((h, i) => `<th scope="col">
    <button type="button" class="linkBtn" title="定位到${escapeHtml(h.name)}" data-home-action="locate-${i}">${escapeHtml(h.name)}</button>
    <button type="button" class="removeHome" aria-label="移除${escapeHtml(h.name)}" data-home-action="remove-${i}">×</button>
    ${h.manual ? `<button class="linkBtn editSite" type="button" data-home-action="edit-${i}" aria-label="编辑自选点 ${h.manual}">自选 ${h.manual} · 编辑</button>` : ""}
    ${h.status === "已加载" ? "" : `<small>${escapeHtml(h.status)}</small>`}</th>`).join("");
  const body = comparedHomeRows().map(([label, read, type]) => {
    const cells = homes.map(home => {
      const [a, b] = read(home);
      const ex = type === "room" ? home.shared?.example : type === "example" ? comparedLease(home)?.example :
        type === "low" || type === "high" ? comparedLayout(home)?.[type] : null;
      const url = ex ? leaseLink(home, ex) : type === "usage" ? home.usage?.url : type === "program" ? home.program?.url :
        type === "saleGuide" ? resaleGuideUrl(home) : type === "guide" ? rentalGuide(home)?.url : type === "partSales" && home.partSales ? openSalesLink : type === "village" && home.village ? villageLink : "";
      const value = url ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(a)} ↗</a>` : escapeHtml(a);
      return `<td>${value}${b ? `<small>${escapeHtml(b)}</small>` : ""}</td>`;
    });
    return `<tr${type === "nearby" ? ' class="nearbyRow"' : ""}><th scope="row">${escapeHtml(label)}</th>${cells.join("")}</tr>`;
  }).join("");
  compareSheet.innerHTML = `<div class="homeCompareHead"><b>小区对比</b><span>点击小区名定位</span>
      ${retry ? '<button class="linkBtn" type="button" data-home-action="retry">重试</button>' : ""}
      <button class="miniBtn" type="button" data-home-action="csv" ${busy ? "disabled" : ""}>导出对比</button></div>
    <div class="homeCompareScroll" tabindex="0" aria-label="小区对比表，可横向滚动" role="region">
      <table class="homeCompareTable" aria-label="小区价格和周边"><thead><tr><th scope="col">小区</th>${heading}</tr></thead><tbody>${body}</tbody></table>
    </div><p class="trendNote">${homeComparisonNote()}</p>`;
  const current = compareSheet.querySelector(".homeCompareScroll");
  if (offset) current.scrollTo(...offset);
  if (focus) (compareSheet.querySelector('[data-home-action="' + focus + '"]') || current).focus({ preventScroll: true });
}


function initCompareControls() {
  const toggle = document.getElementById("toggleCompareSheet");
  toggle.onclick = () => { compareOpen = !compareOpen; updateCompareUI(); };
  document.getElementById("compareSwitch").onclick = () => {
    compareHomes = !compareHomes;
    compareOpen = true;
    updateCompareUI();
  };
  document.getElementById("clearCompare").onclick = () => {
    const homes = compareHomes;
    if (homes) { homeComparisons.clear(); scheduleLabelRefreshOnly(); }
    else compareIds = [];
    compareOpen = false;
    updateCompareUI();
    if (homes) syncHomeActions();
    else {
      if (activeId) renderDossier(placeById.get(activeId));
      renderRows(search.value);
    }
    if (compareDock.classList.contains("hasItems")) toggle.focus({ preventScroll: true });
    else (document.getElementById("toggleHomeCompare") || document.getElementById("dossierCmpBtn") || search).focus({ preventScroll: true });
  };
  compareSheet.addEventListener("click", event => {
    const command = event.target.closest("[data-home-action]")?.dataset.homeAction;
    if (!command) return;
    if (command === "csv") return exportHomeComparison();
    if (command === "retry") {
      for (const url of assetBackoff.keys()) {
        if (url.startsWith("data/osm/") || url === metroUrl) assetBackoff.set(url, 0);
      }
      for (const home of homeComparisons.values()) {
        if (["数据不全", "暂不可用"].includes(home.status)) loadHomeComparison(home);
      }
      renderHomeComparison();
      return;
    }
    const [action, index] = command.split("-");
    const home = [...homeComparisons.values()][Number(index)];
    if (!home) return;
    if (action === "locate") locateComparedHome(home);
    else if (action === "edit" && home.manual) startSitePick(home);
    else if (action === "remove") {
      homeComparisons.delete(home.key);
      if (home.manual) scheduleLabelRefreshOnly();
      updateCompareUI();
      syncHomeActions();
      if (!homeComparisons.size) (compareIds.length ? toggle : document.getElementById("toggleHomeCompare") || search)
        .focus({ preventScroll: true });
    }
  });
  selected.addEventListener("click", e => {
    const r = placeById.get(activeId);
    if (!r) return;
    if (e.target.closest("#toggleHomeCompare")) toggleHomeComparison(r);
    else if (e.target.closest("[data-share-home]")) copyShareLink(r);
  });
}
