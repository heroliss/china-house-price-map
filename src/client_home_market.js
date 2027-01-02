// The second-hand index and actual rental offers are independent of the
// existing weekly boards. Load at parcel zoom, even if a board is offline.
const marketByCity = new Map(HomeMarket.codes.map(code => [communityCityNames.get(code), code]));
const marketCache = new Map(), marketPending = new Map(), marketVisible = new Set();
const priceNotices = new Map(), outlineNameHints = new Map(), lookupTokens = new Map();
const comparableByDistrict = new Map();
const nearbyByDistrict = new Map();
let brokerQuarterScope = "";
const marketFile = code => `data/home-markets/${code}.json`;
let marketVersion = 0;
function outlineHint(c, district = c?.dist) {
  const hint = outlineNameHints.get(c?.osmId);
  return hint && hint.sk === district?.sk && hint.name === c.name ? hint : null;
}

function ensureHomeMarket(code) {
  if (!HomeMarket.codes.includes(code) || marketCache.has(code) || assetPaused(marketFile(code))) return;
  if (marketPending.has(code)) return marketPending.get(code);
  const job = loadAsset(marketFile(code), doc =>
    (!osmIndex?.timestamp || doc?.osm === osmIndex.timestamp.slice(0, 10)) &&
    HomeMarket.validAsync(doc, code, communityCityNames.get(code)))
    .then(doc => {
      if (!doc) return;
      const entries = new Map(), districts = new Map(), examples = new Map();
      for (const h of doc.homes) {
        const record = { ...h, code, period: doc.period, qPeriod: doc.qPeriod, norm: normalizeCommName(h.name) };
        for (const id of h.ids) entries.set(id, record);
        if (!h.center) continue;
        const sample = HomeMarket.neighborhoodSample(h);
        const [lon, lat] = wgs84ToGcj02Coord(h.center[0] / 1e5, h.center[1] / 1e5);
        if (HomeMarket.canLocate(h) || HomeMarket.canLocate(h, "room") || h.qDeal && HomeMarket.canLocate({ ...h, deal: h.qDeal })) {
          if (!examples.has(h.sk)) examples.set(h.sk, []);
          examples.get(h.sk).push({ lon, lat, home: record });
        }
        if (!sample) continue;
        if (!districts.has(h.sk)) districts.set(h.sk, []);
        districts.get(h.sk).push({ ...projectLonLat(lon, lat), ...sample, norm: record.norm });
      }
      for (const [sk, list] of districts) comparableByDistrict.set(sk, list);
      for (const [sk, list] of examples) nearbyByDistrict.set(sk, list);
      for (const note of doc.notices || []) priceNotices.set(note.id, note);
      for (const hint of doc.nameHints || []) outlineNameHints.set(hint.id, { ...hint, code });
      if (code === "sz") brokerQuarterScope = HomeMarket.quarterScope(doc.qPeriod);
      if (doc.lookup) lookupTokens.set(code, doc.lookup);
      marketCache.set(code, entries);
    }).finally(() => {
      marketPending.delete(code);
      if (marketVisible.has(code)) {
        marketVersion++;
        lastParcelView = null;
        lastViewportRangeKey = "";
        scheduleMicroLayerRefresh(30);
      }
    });
  marketPending.set(code, job);
  return job;
}

// Start the local directory and its location checks with the market file.
// Waiting for the debounced viewport loader used to expose provisional totals.
function ensureSampleSources(code, retry = false) {
  const companions = [];
  function load(missing, file, request) {
    if (!missing) return;
    if (retry) assetBackoff.set(file, 0);
    if (!assetPaused(file)) companions.push(request());
  }
  load(!streetPlatesCache, streetPlatesUrl, ensureStreetPlatesLoaded);
  if (PREWARMED_SHARD_CODES.has(code)) {
    load(!homeCenters, "data/osm/home-centers.json", ensureHomeCenters);
    load(!cityShardCache.has(code), `data/communities/${code}.json`, () => ensureCityShard(code));
  }
  if (companions.length) {
    Promise.all(companions).then(() => {
      if (!marketVisible.has(code)) return;
      invalidateStreetSeedsForVisible();
      scheduleMicroLayerRefresh(40);
    });
  }
  if (retry && !marketCache.has(code)) assetBackoff.set(marketFile(code), 0);
  ensureHomeMarket(code);
}

function marketBusy() {
  // A response can finish just before the scheduled map frame. Do not
  // export or lock the old polygon prices in that interval.
  if (marketVisible.size && lastMicroPolySig !== parcelDataVersion()) return true;
  for (const code of marketVisible) {
    if (marketPending.has(code) || streetPlatesLoading ||
        (PREWARMED_SHARD_CODES.has(code) && (cityShardLoading.has(code) || homeCentersLoading))) return true;
  }
  return false;
}

function marketFor(id, name, district) {
  if (!id || !district?.sk) return null;
  const code = marketByCity.get(district.sk.split("|")[0]);
  if (!code) return null;
  if (!marketVisible.has(code)) {
    marketVisible.add(code);
    ensureSampleSources(code);
  }
  const h = marketCache.get(code)?.get(id);
  return h && h.sk === district.sk && h.norm === normalizeCommName(name) ? offersInView(h) : null;
}

const sampleMenus = {
  resale: { auto: "综合", direct: "仅样本", observed: "成交或逐套挂牌", observed3: "成交或逐套挂牌，单项 ≥3 条",
    paired: "买租同看 · 整租有日期", paired3: "买租同看 · 双方各 ≥3 条",
    deals: "成交", deals3: "成交 ≥3", asking: "报价", verified: "逐套核对的挂牌", verified3: "逐套挂牌 ≥3 条" },
  room: { auto: "综合", layout: "仅单间挂牌", layout3: "单间 ≥3" },
  estRent: { auto: "综合", direct: "挂牌折算", multi: "折算 ≥3", layout: "同室数", layout3: "同室 ≥3" },
};
let datedLeasesOnly = false, quarterOnly = false;
let saleDays = 0, leaseDays = 0, roomDays = 0;
const offerViews = new WeakMap();
let rentalSize = -1, dealSize = -1;
const sampleScopes = { resale: "auto", estRent: "auto", room: "auto" };
const rentMap = () => !timelineActive && metricMode === "estRent";
const roomMap = () => rentMap() && rentLayout === "room";
const sampleMetric = () => roomMap() ? "room" : !timelineActive && ["resale", "estRent"].includes(metricMode) ? metricMode : "";
const activeSampleScope = () => sampleScopes[sampleMetric()] || "auto";
const verifiedScope = (key = activeSampleScope()) => key === "verified" || key === "verified3";
const dealScope = (key = activeSampleScope()) => key === "deals" || key === "deals3";
const quarterActive = () => quarterOnly && dealScope();
const quarterLabel = () => quarterActive() ? HomeMarket.saleQuarter.label : "";
const sampleViewKey = () => activeSampleScope() + (quarterActive() ? "/" + HomeMarket.saleQuarter.key : "");
const saleScope = (key = activeSampleScope()) => verifiedScope(key) || dealScope(key) || ["observed", "observed3"].includes(key);
const saleSizeLabel = () => verifiedScope() ? "挂牌面积" :
  activeSampleScope().startsWith("observed") ? "买卖面积" : "成交面积";
const activeSaleBand = () => saleScope() ? dealSize : -1;
const saleBandText = () => HomeMarket.saleAreas[activeSaleBand()] || "";
const datedFilter = () => sampleMetric() === "estRent" && datedLeasesOnly;
const offerDays = () => roomMap() ? roomDays : datedFilter() ? leaseDays : verifiedScope() ? saleDays : 0;
const offerWindowLabel = () => offerDays() ? (roomMap() ? "合租" : rentMap() ? "整租" : "在售") + " · 核对前 " + offerDays() + " 天" : "";

function offersInView(h) {
  const days = offerDays(), band = activeSaleBand(), quarterly = quarterActive();
  if (!h || (!days && !quarterly && band < 0)) return h;
  const kind = roomMap() ? "room" : rentMap() ? "rent" : "ask";
  const slot = (quarterly ? HomeMarket.saleQuarter.key : kind + days) + "/" + band;
  if (!offerViews.has(h)) offerViews.set(h, new Map());
  const cache = offerViews.get(h);
  if (!cache.has(slot)) {
    const recent = quarterly ? HomeMarket.forSaleQuarter(h) : HomeMarket.forWindow(h, days, kind);
    const filtered = HomeMarket.forSaleBand(recent, band);
    if (days) {
      filtered.windowLabel = offerWindowLabel();
      filtered.windowEnd = roomMap() ? h.shared?.at : rentMap() ? HomeMarket.leaseAnchor(h) : h.ask?.at;
    }
    cache.set(slot, filtered);
  }
  return cache.get(slot);
}

const sampleFilterOn = () => activeSampleScope() !== "auto" || datedFilter();
const saleChoice = (market, price) => HomeMarket.choose(market, price, activeSampleScope());
const pairedView = () => HomeMarket.pairedScope(activeSampleScope());
const directChoice = key => key.startsWith("observed") || HomeMarket.pairedScope(key);
const scopeAllowsPins = () => rentMap() ? layerPrefs.estimates && !sampleFilterOn() : !saleScope() && !pairedView();
const listedRent = () => rentMap() && activeSampleScope().startsWith("layout");
const activeRentalBand = () => listedRent() && !roomMap() ? rentalSize : -1;
const activeHomeBand = () => saleScope() ? activeSaleBand() : activeRentalBand();
const rentalBandText = () => HomeMarket.saleAreas[activeRentalBand()] || "";
const rentalBandSuffix = () => rentalBandText() ? " " + rentalBandText() + " " : "";
function leaseGroupInView(group) {
  const g = HomeMarket.layoutBand(group, activeRentalBand());
  return datedFilter() && !HomeMarket.hasDates(g) ? null : g;
}
const rentalOffer = market => rentLayout === "room" && !roomMap() ? null :
  HomeMarket.leaseFor(market, rentLayout, rentMap() ? activeSampleScope() : "direct", activeRentalBand());
const monthlyQuote = market => {
  const q = rentalOffer(market);
  return !!q && q !== market?.rent;
};
const rentCaption = market => roomMap() ? "合租单间挂牌" : (market ? monthlyQuote(market) : listedRent()) ?
  RENT_LAYOUTS[rentLayout].short + rentalBandSuffix() + "整租挂牌" : market?.rent?.largeOnly ? "大户型挂牌折算" : "整租挂牌折算";
// Only the single observation used to calculate the unit rent can be
// described as the original quote. A median's example can be a different flat.
function singleLeaseBasis(group) {
  const x = group?.count === 1 && group.example;
  if (!x || !(x.rooms > 0 && x.area > 0 && x.amount > 0)) return "";
  return `原挂牌 · ${x.rooms} 室 ${offerArea(x)} · ¥${fmt(x.amount)}/月`;
}
function heldRentalArea(market) {
  if (!market?.rent || !rentMap() || roomMap() || activeSampleScope() !== "auto" || rentalOffer(market)) return null;
  return HomeMarket.remoteLeaseArea(market.rent, HomeMarket.leaseSizes[rentLayout]);
}

function areaRangeText(a) {
  const num = n => Number(n.toFixed(2));
  return (a.min === a.max ? num(a.min) : num(a.min) + "–" + num(a.max)) + "㎡";
}

function areaHoldText(range, layout = rentLayout) {
  return `整租样本 ${areaRangeText(range)}，与${RENT_LAYOUTS[layout].short}参考面积 ${HomeMarket.leaseSizes[layout]}㎡ 相差过大。综合视图保留原价，暂不折算。`;
}

const homeRentEstimate = market => rentLayout !== "room" && !listedRent() && market?.rentEstimate && !monthlyQuote(market) && !heldRentalArea(market) ?
  market.rentEstimate : null;
function rentEstimateBasis(t) {
  if (!t.samples) return "区级月报与租售比";
  if (t.radius === 3) return `3 公里内 ${t.samples} 个小区${t.districtRent ? "与区级月报" : ""}`;
  return `附近 ${t.samples} 个小区${t.districtRent ? "与区级月报" : ""}`;
}
const homeIsSample = c => rentMap() ? !!rentalOffer(c.market) : !!c.isMatched;
const homeIsRegional = c => !homeIsSample(c) && !!c.regional && !(rentMap() && homeRentEstimate(c.market)?.samples);
const noHomeRentEstimate = market => market?.usage || market?.noRentEstimate || !!heldRentalArea(market);
const homeHasPrice = c => rentMap() ?
  !!rentalOffer(c.market) || (c.unitPrice > 0 && !noHomeRentEstimate(c.market)) : c.unitPrice > 0;
function monthlyForHome(price, dist, yieldHint, market) {
  const offer = rentalOffer(market);
  if (!offer && noHomeRentEstimate(market)) return null;
  const area = RENT_LAYOUTS[rentLayout].eqSqm;
  return (monthlyQuote(market) ? offer.value : HomeMarket.monthly(offer, area)) ?? HomeMarket.monthly(homeRentEstimate(market), area) ??
    estMonthlyRentFromUnit(price, yieldHint || effectiveRentYield(dist));
}
function scopePass(c) {
  if (datedFilter() && !HomeMarket.hasDates(rentalOffer(c.market))) return false;
  switch (activeSampleScope()) {
    case "deals": return HomeMarket.isDeal(c.priceSource);
    case "deals3": return HomeMarket.isDeal(c.priceSource) && c.market?.[c.priceSource]?.count >= 3;
    case "paired":
    case "paired3": return !!c.priceSource && HomeMarket.choose(c.market, null, activeSampleScope()) === c.priceSource;
    case "observed":
    case "observed3": return (HomeMarket.isDeal(c.priceSource) || c.priceSource === "ask") &&
      c.market?.[c.priceSource]?.count >= (activeSampleScope() === "observed3" ? 3 : 1);
    case "verified": return c.priceSource === "ask";
    case "verified3": return c.priceSource === "ask" && c.market?.ask?.count >= 3;
    case "asking": return ["ask", "matched", "board", "trend"].includes(c.priceSource);
    case "multi": return c.market?.rent?.count >= 3;
    case "layout3": return rentalOffer(c.market)?.count >= 3;
    case "layout":
    case "direct": return homeIsSample(c);
    default: return true;
  }
}
function marketOffline() {
  for (const code of marketVisible) {
    if ((!marketCache.has(code) && !marketPending.has(code)) || (!streetPlatesCache && !streetPlatesLoading)) return true;
    if (PREWARMED_SHARD_CODES.has(code) && ((!homeCenters && !homeCentersLoading) ||
        (!cityShardCache.has(code) && !cityShardLoading.has(code)))) return true;
  }
  return false;
}

function setSampleScope(value, preserveDates = false) {
  const metric = sampleMetric();
  if (!metric || !Object.hasOwn(sampleMenus[metric], value)) return;
  if (metric === "room" && value === "auto") {
    if (preserveDates && roomDays) value = "layout";
    else roomDays = 0;
  }
  if (metric === "estRent" && value === "auto" && !preserveDates) datedLeasesOnly = false;
  if (metric === "estRent" && !datedLeasesOnly) leaseDays = 0;
  if (metric === "resale" && !verifiedScope(value)) saleDays = 0;
  if (metric === "resale" && !dealScope(value)) quarterOnly = false;
  if (metric === "estRent" && !value.startsWith("layout")) rentalSize = -1;
  sampleScopes[metric] = value;
  if (metric === "resale" && !saleScope()) dealSize = -1;
  if (rentMap()) {
    syncEstRentMetricConfig();
    if (comparisonVisible()) renderHomeComparison();
    const r = activeId && placeById.get(activeId);
    if (r) renderDossier(r);
  }
  lastParcelView = null;
  lastParcelPaint = "";
  lastViewportRangeKey = "";
  lastAutoScaleRange = null;
  scaleAnchor = null;
  activeBin = -1;
  syncMarketScope();
  scheduleTransform({ forceLabels: true });
}

function syncMarketScope() {
  const select = document.getElementById("marketScope");
  const metric = sampleMetric();
  syncEstimateControls();
  document.getElementById("layerRentType").hidden = !rentMap();
  const layout = document.getElementById("sampleLayout");
  layout.hidden = !rentMap();
  for (const el of [layout, document.getElementById("layerLayout")]) {
    if (!rentMap()) continue;
    if (!el.options.length) {
      const long = el.id === "layerLayout";
      for (const cfg of Object.values(RENT_LAYOUTS)) el.add(new Option(long ? cfg.label : cfg.short, cfg.key));
      el.onchange = () => setRentLayout(el.value);
    }
    el.value = rentLayout;
  }
  const showQuarter = dealScope();
  document.getElementById("layerDealTime").hidden = !showQuarter;
  for (const id of ["dealPeriod", "layerDealPeriod"]) {
    const field = document.getElementById(id);
    field.hidden = !showQuarter;
    if (!showQuarter) continue;
    if (!field.options.length) {
      field.add(new Option("全部成交时段", ""));
      field.add(new Option(HomeMarket.saleQuarter.label, HomeMarket.saleQuarter.key));
      field.onchange = () => {
        quarterOnly = field.value === HomeMarket.saleQuarter.key;
        setSampleScope(activeSampleScope(), true);
      };
    }
    field.value = quarterActive() ? HomeMarket.saleQuarter.key : "";
    field.classList.toggle("active", quarterActive());
  }
  const deals = saleScope(), sizing = deals || listedRent() && !roomMap();
  const layer = document.getElementById("layerRentalSize");
  layer.hidden = !sizing;
  document.getElementById("sampleSize").hidden = !listedRent() || roomMap();
  document.getElementById("saleSizeFilter").hidden = !deals;
  if (sizing) {
    const label = deals ? saleSizeLabel() : "整租面积";
    layer.querySelector("label").textContent = label;
    document.querySelector("#saleSizeFilter label").textContent = label;
    const inline = document.getElementById(deals ? "saleSize" : "sampleSize");
    for (const el of [inline, document.getElementById("rentalSizeChoice")]) {
      el.setAttribute("aria-label", label + "，含起始面积，不含上限");
      if (!el.options.length) {
        el.add(new Option("面积不限", "-1"));
        HomeMarket.saleAreas.forEach((label, i) => el.add(new Option(label, String(i))));
        el.onchange = () => {
          if (saleScope()) dealSize = el.selectedIndex - 1;
          else rentalSize = el.selectedIndex - 1;
          setSampleScope(activeSampleScope(), true);
        };
      }
      el.value = String(activeHomeBand());
    }
  }
  document.getElementById("layerSampleFilter").hidden = !metric;
  if (metric && select.dataset.metric !== metric) {
    select.innerHTML = Object.entries(sampleMenus[metric]).map(([k, label]) =>
      `<option value="${k}">${label}${k === "deals3" ? " 笔" : k === "multi" || k === "layout3" ? " 条" : ""}</option>`).join("");
    select.dataset.metric = metric;
  }
  select.value = activeSampleScope();
}

function sampleTag(s) {
  if (s.estimated) return s.regional ? "区域参考" : "估算";
  if (rentMap() && rentalOffer(s.market)) {
    const q = rentalOffer(s.market);
    return (monthlyQuote(s.market) ? RENT_LAYOUTS[rentLayout].short : q.largeOnly ? "大户型折算" : "折算") + " " + q.count + (HomeMarket.hasDates(q) ? "" : " *");
  }
  if (s.priceSource === "contract") return "签约 " + s.market.contract.count;
  if (HomeMarket.isDeal(s.priceSource)) return "成交 " + s.market[s.priceSource].count;
  if (s.priceSource === "ask") return "挂牌 " + s.market.ask.count;
  return s.priceSource === "trend" ? "平台月均" : "平台价";
}

// The list deduplicates by development and may have point-only entries.
function outlineCoverage(view) {
  if (!view?.outlines) return "";
  const { outlines, unpriced, withheld, sampledOutlines: samples, checkedOutlines: checked } = view;
  const primary = rentMap() ? "有日期的挂牌" : "成交或逐套挂牌";
  const secondary = rentMap() ? "挂牌未标日期" : "仅平台参考";
  const sources = samples && !roomMap() ? `，${primary} ${checked} 处，${secondary} ${samples - checked} 处` : "";
  const ratio = Math.round(100 * samples / outlines);
  const estimated = outlines - samples - unpriced;
  const why = withheld ? "含 " + withheld + " 处单栋、宿舍、专项住房、混合用途或城中村等，缺少适用价格时只显示轮廓。" : "";
  const remote = rentMap() ? view.unpricedList?.filter(c => heldRentalArea(c.market)).length : 0;
  const size = remote ? `其中 ${remote} 处的面积不适合折算，仍可在“待核对”中查看原报价。` : "";
  const duplicates = view.repeatedSamples || [];
  const names = [...new Set(duplicates.filter(Boolean))];
  const where = names.length ? "（" + names.slice(0, 3).map(escapeHtml).join("、") + (names.length > 3 ? "等" : "") + "）" : "";
  const note = duplicates.length ? `<p>同一小区跨多个地块。列表已去掉 ${duplicates.length} 处重复样本${where}，地图保留所有轮廓。</p>` : "";
  return `<div class="outlineStats">
    <b>视野住宅轮廓 · ${outlines} 处</b>
    <p>${samples} 处有样本（${ratio}%）${sources}。${estimated} 处用估算或区域价，${unpriced} 处暂无价格。${size}${why}</p>
    <p>按地块代表点统计轮廓。列表略去暂无价格的地块，按小区去重，也可能包含仅有坐标的样本。</p>${note}
  </div>`;
}

// These segments partition the list by the value actually used. The
// source table below counts all evidence, including overlapping sources.
function sampleMix(c, rent) {
  const priced = rent ? [
    [roomMap() ? "单间挂牌" : "同室月租", c.datedMonthly, "total"], ["单价折算", c.monthly + c.converted - c.datedMonthly - c.undated, "offer"],
    ["未标日期", c.undated, "reference"],
  ] : [
    ["成交", c.paintedDeals, "total"], ["逐套挂牌", c.paintedOffers, "offer"],
    ["平台参考", c.direct - c.paintedDeals - c.paintedOffers, "reference"],
  ];
  const mix = [...priced, ["估算", c.total - c.direct - c.regional, "estimate"], ["区域参考", c.regional, "area"]]
    .filter(([, count]) => count > 0);
  return `<div class="sampleMix">
    <div class="sampleSegments" aria-hidden="true">${mix.map(([, count, key]) =>
      `<span class="sw-${key}" style="flex:${count}"></span>`).join("")}</div>
    <div class="sampleLegend">${mix.map(([label, count, key]) =>
      `<span class="sw-${key}">${label} <b>${count}</b></span>`).join("")}</div></div>`;
}

// The portal review day, the broker series and the regional price
// snapshot are independent. Only describe evidence used in this list.
function listingDateLines(items) {
  if (timelineActive || !sampleMetric()) return [];
  const rent = rentMap();
  let first = "", last = "", broker = "";
  for (const s of items) {
    if (s.estimated || !s.market) continue;
    if (!rent && s.priceSource === "deal") {
      const end = s.market.period?.last;
      if (end > broker) broker = end;
    }
    const q = rent ? rentalOffer(s.market) : s.priceSource === "ask" ? s.market.ask : null;
    if (!q?.at) continue;
    const start = q.since || q.at;
    if (!first || start < first) first = start;
    if (q.at > last) last = q.at;
  }
  const lines = [];
  if (last) lines.push((roomMap() ? "合租" : rent ? "整租" : "逐套出售") + "挂牌核对日 · " + (first === last ? last : first + " 至 " + last));
  if (broker) lines.push("经纪统计收录的最晚成交日 · " + broker);
  return lines;
}

function paintSampleBreakdown(c, view, items) {
  const box = document.getElementById("sampleBreakdown");
  const raw = listedRent(), rent = rentMap(), layout = RENT_LAYOUTS[rentLayout].short;
  const byRoom = [[layout + "挂牌", c.layout], [layout + " ≥3 条", c.robustLayout], [layout + "有日期", c.datedLayout]];
  const rows = roomMap() ? byRoom.slice(0, 2) : rent ? raw ? byRoom : [
    ["有整租挂牌", c.rental], ["实标面积", c.sized],
    ["实标面积且 ≥3 条", c.robustSized], ["实标面积及日期", c.datedSized],
    ...(activeSampleScope() === "auto" ? byRoom : []),
  ] : [
    ["成交或逐套挂牌", c.observed], ["任一来源 ≥3 条", c.robust],
    ...(c.paired ? [["买租都有样本", c.paired], ["买租各 ≥3 条", c.paired3]] : []),
    ["有公开成交", c.deals], ["成交 ≥3 笔", c.robustDeals],
    ["有挂牌或平台价", c.asks], ["逐套核对的挂牌", c.verified], ["房天下参考或榜单", c.fang],
    ...(c.trends ? [["58 二手月均参考", c.trends]] : []), ["成交与报价重叠", c.both],
    ...(c.contracts || c.centanet || c.ijSales ? [
      ["经纪成交统计", c.broker], ["房天下签约记录", c.contracts], ["中原成交记录", c.centanet], ["我爱我家成交", c.ijSales],
    ].filter(([, count]) => count) : []),
  ];
  const method = roomMap() ?
    "仅统计明确为合租、有日期的单间月租。主卧、次卧等合并取中位数，房间大小和费用可能不同。" +
    (raw ? "不含估算。" : "无单间报价时按租售比和 23㎡ 等效面积估算，标“≈”。") :
    rent ? raw ? rentalBandText() ?
    `只比较${layout}、${rentalBandText()}的整套挂牌。含起始面积，不含上限。缺少可靠面积的报价已排除。` :
    `只比较${layout}整套月租。可按房源所列面积筛选，缺少可靠面积的报价只在“面积不限”显示。` :
    activeSampleScope() === "auto" ?
      `优先选有日期的报价，再优先用${layout}整套月租。其余按 ${RENT_LAYOUTS[rentLayout].eqSqm}㎡ 折算，标“≈”。若目标面积超过样本最大面积的两倍或不到最小面积的一半，保留原报价，暂不折算。` :
      `整租单价按 ${RENT_LAYOUTS[rentLayout].eqSqm}㎡ 折算。包含面积相差较大的样本。选“同室数”可看整套原报价。` :
    (quarterActive() ?
      `仅统计 ${HomeMarket.saleQuarter.start} 至 ${HomeMarket.saleQuarter.end} 的成交${saleBandText() ? "，限 " + saleBandText() : ""}。逐笔记录按签约日期筛选。${brokerQuarterScope || "深圳经纪统计使用该季度的独立汇总。"}各渠道可能只覆盖部分日期，挂牌和租金另列。` :
      saleBandText() ?
      `只看 ${saleBandText()} 的成交或逐套挂牌，含下限、不含上限。缺少实标面积或可核对面积分组的记录已排除。` :
      pairedView() ?
      "同一小区有成交或逐套出售挂牌，也有标注日期和面积的整租挂牌。两组房源可能不同，单价分别取中位数。" :
      activeSampleScope().startsWith("observed") ?
      "只看成交或逐套挂牌，不含小区参考价、月均价与榜单。成交和挂牌分别判断是否达到 3 条。" :
      "上方按地图当前取值计数，每个小区只计一次。综合模式优先采用至少 3 笔成交，其次是至少 3 条逐套挂牌，再参考平台价或个案。") +
    (c.contracts || c.centanet || c.ijSales ? "各渠道成交可能重合，按单个来源判断笔数，不累加。" : "");
  const basis = !rent ? "各来源覆盖" : roomMap() ? "合租单间覆盖" : raw ? layout + rentalBandSuffix() + "整租覆盖" : "整租覆盖（不限室数）";
  const dates = rent && c.quoted ? `<p>当前采用 ${fmt(c.quoted)} 条${roomMap() ? "单间" : "整租"}报价，${c.unmarked ?
    `其中 ${fmt(c.unmarked)} 条未标发布日期，可能已过时。` : "房源均标有日期。"}</p>` : "";
  const priceType = roomMap() ? "采用的单间报价" : rent ? "采用的整租报价" : "不同来源的单价或逐套挂牌单价";
  const alert = c.wide ? `<p class="priceAlertLegend"><em class="priceAlert">价差</em> ${c.wide} 个小区${priceType}相差较大，最高至少是最低的 1.5 倍。点小区核对来源、面积和日期。</p>` : "";
  const pair = c.paired && sampleMetric() === "resale" && ["auto", "direct", "observed"].includes(activeSampleScope()) ?
    `<button type="button" class="pairedShortcut" data-paired-samples>买租同看 · ${c.paired} 个小区<span>整租含日期和面积 ›</span></button>` : "";
  const html = `<b>当前列表 · ${c.total} 个小区</b>${sampleMix(c, rent)}${pair}
    <p>${method}${c.small ? "列表中虚线框表示只采用了 1–2 条记录。" : ""}</p>${dates}${listingDateLines(items).map(line => `<p>${escapeHtml(line)}</p>`).join("")}
    ${offerDays() ? `<p>本次按小区最后核对日回看 ${offerDays()} 天，重新计算样本数和价格。${rent ? "更新不等于首次发布。" : "挂牌不等于已成交。"}</p>` : ""}
    <div class="sampleBasis">${basis} · 按小区计
      <button class="linkBtn" type="button" data-market-index aria-haspopup="dialog">各城样本 ›</button>
    </div>
    <dl>${rows.map(([label, n]) => `<dt>${label}</dt><dd><i aria-hidden="true" style="width:${(100 * n / c.total).toFixed(1)}%"></i><b>${n}</b></dd>`).join("")}</dl>
    <p>各行可重叠。挂牌条数可能包含同一套房在多处发布的记录。${c.small ? "本次填色中有 " + c.small + " 个小区仅 1–2 条样本。" : ""}</p>${alert}
    ${rent && c.ijRents ? `<p>另有 ${c.ijRents} 个小区可查租赁签约，页面未区分整租与合租，详见小区详情。</p>` : ""}${outlineCoverage(view)}`;
  if (box._last !== html) {
    box.innerHTML = html;
    box._last = html;
  }
}

function showSampleStats(open) {
  const btn = document.getElementById("sampleStats");
  btn.setAttribute("aria-expanded", String(open));
  btn.textContent = open ? "收起明细" : "覆盖明细";
  document.getElementById("sampleBreakdown").hidden = !open;
  if (open) refreshSampleChoices(directoryItems);
}

document.getElementById("sampleBreakdown").addEventListener("click", event => {
  if (!event.target.closest("[data-paired-samples]")) return;
  showSampleStats(false);
  setSampleScope("paired");
  refreshSampleChoices(directoryItems);
  document.getElementById("saleEvidenceChoice").focus({ preventScroll: true });
});

document.getElementById("sampleStats").onclick = () => showSampleStats(document.getElementById("sampleBreakdown").hidden);

function refreshSampleChoices(items) {
  syncMarketScope();
  const metric = sampleMetric(), scope = activeSampleScope();
  const panel = document.getElementById("sampleControls");
  const busy = marketBusy();
  panel.hidden = (!metric && !rentMap()) || (!marketVisible.size && scope === "auto" && !rentMap());
  if (panel.hidden) { showParcelTally(null); return; }
  const choices = document.getElementById("sampleChoices");
  choices.hidden = !metric || (!marketVisible.size && scope === "auto");
  if (metric && choices.dataset.metric !== metric) {
    choices.dataset.metric = metric;
    choices.innerHTML = Object.entries(sampleMenus[metric]).filter(([key]) => !verifiedScope(key) && !directChoice(key)).map(([key, label]) =>
      `<button type="button" data-home-scope="${key}">${label}</button>`).join("");
  }
  const tab = verifiedScope(scope) ? "asking" : directChoice(scope) ? "direct" : scope;
  for (const b of choices.children) {
    const key = b.dataset.homeScope;
    b.setAttribute("aria-pressed", String(tab === key));
    if (key.startsWith("layout") && metric === "estRent") {
      const label = RENT_LAYOUTS[rentLayout].short + (key === "layout" ? "月租" : " ≥3");
      if (b.textContent !== label) b.textContent = label;
    }
  }
  document.getElementById("retryHomes").hidden = !marketOffline();
  const summary = document.getElementById("sampleSummary");
  const evidence = document.getElementById("saleEvidence");
  evidence.hidden = metric !== "resale" || tab !== "direct";
  if (!evidence.hidden) document.getElementById("saleEvidenceChoice").value = scope;
  const review = document.getElementById("saleReview");
  review.hidden = metric !== "resale" || tab !== "asking";
  if (!review.hidden) {
    document.getElementById("verifiedOnly").checked = verifiedScope(scope);
    const menu = document.getElementById("saleDays");
    menu.hidden = !verifiedScope(scope);
    const minimum = document.getElementById("saleMinimum");
    minimum.hidden = menu.hidden;
    minimum.value = scope === "verified3" ? "3" : "1";
    menu.value = String(saleDays);
    document.getElementById("verifiedSummary").hidden = !menu.hidden;
    document.getElementById("verifiedSummary").textContent = "含平台小区参考价";
  }
  const timing = document.getElementById("leaseTime");
  timing.hidden = !rentMap() || choices.hidden;
  const c = metric && !choices.hidden ? HomeMarket.coverage(items, rentMap() ? rentLayout : "", scope, activeRentalBand()) : null;
  if (!timing.hidden) {
    document.getElementById("datedOnly").checked = datedFilter();
    const menu = document.getElementById("leaseDays");
    const room = roomMap();
    timing.querySelector("label").hidden = room;
    document.getElementById("roomDates").hidden = !room;
    menu.hidden = !room && !datedFilter();
    menu.setAttribute("aria-label", (room ? "合租" : "整租") + "房源标注日期范围");
    menu.value = String(room ? roomDays : leaseDays);
    document.getElementById("dateSummary").hidden = !menu.hidden;
    const old = c.undated;
    document.getElementById("dateSummary").textContent = old ? `* ${old} 个未标日期` : "";
  }
  const stats = document.getElementById("sampleStats");
  const blocked = !metric || choices.hidden || busy || marketOffline() || !items.length;
  stats.hidden = blocked;
  if (blocked && !document.getElementById("sampleBreakdown").hidden) showSampleStats(false);
  const fullView = !busy && fullSampleView();
  const footprints = fullView ? visibleParcels() : null;
  showParcelTally(footprints);
  if (rentMap() && !document.getElementById("parcelEvidence").hidden) {
    document.getElementById("dateSummary").hidden = true;
  }
  if (!metric || choices.hidden) {
    summary.textContent = rentLayout === "room" ?
      "此处暂无合租单间挂牌。标“≈”的租金按 23㎡ 等效面积估算。" : "此处暂无整租挂牌，有估算时可点小区核对依据。";
    return;
  }
  const method = roomMap() ? "合租单间 · " + c.quoted + " 条" : listedRent() ? RENT_LAYOUTS[rentLayout].short + rentalBandSuffix() + "月租" :
    rentMap() && scope === "auto" ? `${RENT_LAYOUTS[rentLayout].short} ${c.monthly} · 折算 ${c.converted}` :
    rentMap() ? "按 " + RENT_LAYOUTS[rentLayout].eqSqm + "㎡ 折算" :
    pairedView() ? "成交或挂牌 ＋ 整租" :
    scope === "verified3" ? "挂牌 ≥3 条" : scope === "verified" ? "逐套核对" : dealScope(scope) ? (scope === "deals3" ? "成交 ≥3 笔" : "成交") :
      [c.paintedDeals && `成交 ${c.paintedDeals}`, c.paintedOffers && `挂牌 ${c.paintedOffers}`,
        c.direct > c.paintedDeals + c.paintedOffers && `参考 ${c.direct - c.paintedDeals - c.paintedOffers}`]
        .filter(Boolean).join(" · ") || "暂无小区样本";
  const allSamples = sampleFilterOn() || !layerPrefs.estimates;
  const repeated = footprints?.repeatedSamples?.length;
  const merged = repeated ? " · 去重 " + repeated + " 处" : "";
  const separator = rentMap() ? repeated ? "\n" : " · " : c.direct ? "\n主价 · " : "\n";
  const sparse = !c.small ? "" : pairedView() ? `${c.small} 个仅 1–2 条买卖记录` :
    (c.small === c.direct ? "均为" : c.small + " 个仅") + (dealScope(scope) ? " 1–2 笔" : " 1–2 条");
  const tally = !c.total ? (footprints?.unpriced ? "当前视野暂无统一价格，展开上方列表核对。" : "当前筛选没有可用样本") :
    allSamples ? `${c.direct} 个小区 · ${saleBandText() ? saleBandText() + " " : ""}${method}${sparse ? " · " + sparse : ""}` :
    `列表样本 ${c.direct}/${c.total}${merged}${separator}${method}`;
  summary.textContent = busy ? "正在核对小区成交与租售报价…" : marketOffline() ? "部分小区样本加载失败，当前仅用已加载数据" : tally;
  if (!blocked && !document.getElementById("sampleBreakdown").hidden) paintSampleBreakdown(c, footprints, items);
}

document.getElementById("sampleChoices").onclick = event => setSampleScope(event.target.closest("button")?.dataset.homeScope);
document.getElementById("saleEvidenceChoice").onchange = event => setSampleScope(event.target.value);
document.getElementById("verifiedOnly").onchange = event => setSampleScope(event.target.checked ? "verified" : "asking");
document.getElementById("saleMinimum").onchange = event => setSampleScope(event.target.value === "3" ? "verified3" : "verified");
document.getElementById("datedOnly").onchange = event => {
  datedLeasesOnly = event.target.checked;
  setSampleScope(activeSampleScope(), true);
};
for (const id of ["saleDays", "leaseDays"]) {
  const menu = document.getElementById(id);
  const label = id === "saleDays" ? "挂牌" : "房源标注";
  const all = id === "saleDays" ? 365 : 183;
  menu.add(new Option("核对前 " + all + " 天", "0"));
  for (const days of [...HomeMarket.offerWindows].reverse()) menu.add(new Option("核对前 " + days + " 天", String(days)));
  menu.title = "各小区按最后核对日回溯，按" + label + "日期重新统计";
  menu.onchange = () => {
    const days = HomeMarket.offerWindows.includes(Number(menu.value)) ? Number(menu.value) : 0;
    if (id === "saleDays") saleDays = days;
    else if (roomMap()) roomDays = days;
    else leaseDays = days;
    setSampleScope(activeSampleScope(), true);
  };
}
document.getElementById("marketScope").onchange = e => setSampleScope(e.target.value);
document.getElementById("retryHomes").onclick = () => {
  for (const code of marketVisible) ensureSampleSources(code, true);
  renderLocalDirectory();
};
