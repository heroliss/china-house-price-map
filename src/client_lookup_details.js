// Keep undated whole-home listings in a separate, opt-in view. The map,
// price model and search index never receive name-only records from the reader.
const bookTags = { deal: "成交", ask: "出售挂牌", rent: "整租", signed: "租赁签约" };
const bookKinds = ["all", ...Object.keys(bookTags), "both"];
const bookLocation = h => h.ids ? "有地图轮廓" : "仅有名称";
const bookKey = h => h.sk + "|" + h.name;
// These are project-specific notices. Never use a whole development's
// listing to infer the eligibility, tenure or use of an individual unit.
const bookScopes = { village: "城中村", program: "保障项目", usage: "项目核查" };
const bookScope = value => Object.hasOwn(bookScopes, value) ? value : "";
function bookReview(h) {
  if (h.usage) return { ...h.usage, scope: "usage" };
  if (h.program) return { ...h.program, scope: "program",
    source: h.program.date + (h.program.operation ? " · 运营季报" : " · 项目公告"),
    note: "项目曾列入保障住房公告，平台报价不代表配租、配售价格或资格。" + h.program.note };
  if (h.village) return { scope: "village", kind: "城中村", url: villageLink, source: "深圳市住建局 · 2022 年",
    note: "原表第 " + h.village.page + " 页 · " + h.village.street + "。同村楼栋、权属及交易条件可能不同，请逐套核对。" };
  return null;
}

// 只有项目总名的房源不证明楼栋、性质或资格。只作提示，不拷贝公告租金。
function bookBuildingNotice(h) {
  if (h.ids || h.code !== "sz") return null;
  const ref = allocationRefs.find(n => n.sk === h.sk && n.name.startsWith(h.name) &&
    /^\d+(?:-\d+)?栋(?:[A-Z]+座)?$/.test(n.name.slice(h.name.length)));
  return ref && { url: ref.program.url, date: ref.program.date,
    note: "配租公告列的是「" + ref.name + "」。此处房源只核到项目总名，楼栋和资格未核实，不能套用公告租金。" };
}

function bookRecord(h, undated = false, separate = false, mandate = false) {
  if (!h || HomeMarket.noEstimate(h.name) || !!(h.usage || h.village || h.program) !== separate) return null;
  const view = mandate ? HomeMarket.entrustedGroup(h) : h;
  if (!view || mandate && (undated || separate)) return null;
  const usable = g => !!g && (mandate ? !!g.shBoard : undated ? !HomeMarket.hasDates(g) && ["xfl", "kfang"].includes(g.example?.source) : HomeMarket.hasDates(g));
  const rent = usable(view.rent) ? view.rent : null;
  const layouts = Object.values(view.layouts || {}).filter(usable);
  if (undated && (!h.ids || !rent && !layouts.length)) return null;
  const signed = h.ijRents || [];
  const source = HomeMarket.dealKey(h);
  if (!source && !h.qDeal && !h.ask && !rent && !layouts.length && !signed.length) return null;
  const names = mandate ? [h.name] : [...new Set([h.name, h.numberName, h.offerName, h.deal?.name, h.qDeal?.name, h.contract?.name,
    h.centanet?.name, h.ijSale?.name, ...signed.map(t => t.name)].filter(Boolean))];
  const district = h.sk.split("|")[1];
  const park = SuzhouPark.place(h);
  const terms = names.map(n => normalizeCommName(n));
  return { h, source, district, park, rent, layouts, undated, mandate, signed, names, terms, key: bookKey(h),
    building: bookBuildingNotice(h), review: separate ? bookReview(h) : null };
}

function bookMatch(record, filter) {
  const { district, terms } = record;
  const { kind, rooms, restricted, term, area, location, days, minimum = 1, band = -1 } = filter;
  if (kind === "notice") {
    if (!record.info || location && record.review.scope !== location) return null;
  } else if (record.info || (record.review?.scope || "") !== bookScope(location) || record.review && kind === "both") return null;
  if (!!filter.mandate !== !!record.mandate || filter.mandate && (kind !== "rent" || days || filter.undated)) return null;
  if (!!filter.undated !== record.undated || filter.undated && (kind !== "rent" || days)) return null;
  if (area && area !== district && (area !== SuzhouPark.area || !record.park)) return null;
  if (location === "map" && !record.h.ids || location === "extra" && record.h.ids) return null;
  const areas = [district + "区", district + "县", district + "镇", district + "街道"];
  if (record.park) {
    areas.push(SuzhouPark.area, "园区");
    if (record.park.street) areas.push(record.park.street + "街道");
  }
  const qualified = areas.find(prefix => term.startsWith(prefix));
  const target = terms.includes(filter.fullTerm) ? filter.fullTerm : terms.includes(term) ? term :
    qualified ? term.slice(qualified.length) : term;
  const exact = target && terms.includes(target);
  const prefix = !target || exact || terms.some(n => n.startsWith(target));
  // 旧链接可能使用了整租的小区栏原名。精确命中后只查这组整租，
  // 不能把总名设为一个分期或相邻别墅的买卖别名。
  const rentalName = !prefix && !terms.some(n => n.includes(target)) && !district.includes(target);
  if (rentalName && (record.undated || !["all", "rent"].includes(kind) ||
      record.mandate || !record.h.ids || !UnitSites.rentals.some(r => r.name === record.h.name && normalizeCommName(r.parent) === target))) return null;
  if (kind === "notice") return noticeMatch(record, filter, exact ? 2 : prefix ? 1 : 0);
  if (days && (kind === "ask" || kind === "rent")) {
    const view = HomeMarket.forWindow(record.h, days, kind);
    if (kind === "ask" ? !view.ask : !view.rent && !view.layouts) return null;
    record = { ...record, h: view, rent: view.rent, layouts: Object.values(view.layouts || {}).filter(HomeMarket.hasDates) };
  }
  // First choose the time window, then the area group, then the
  // minimum sample count. Never infer a band from a group's mean area.
  if (band !== -1) {
    if (!Number.isInteger(band) || !HomeMarket.saleAreas[band]) return null;
    if (kind === "rent" && rooms) {
      const layout = HomeMarket.layoutBand(record.layouts.find(g => g.example.rooms === rooms), band);
      if (!layout) return null;
      record = { ...record, layouts: [layout] };
    } else if (kind === "ask") {
      const { ask } = HomeMarket.forSaleBand(record.h, band);
      if (!ask) return null;
      record = { ...record, h: { ...record.h, ask } };
    } else if (kind !== "deal") return null;
  }
  const { h, rent, layouts, signed } = record;
  // A later quarterly release may contain the only known sale. Label it
  // explicitly instead of hiding it under “成交不限时段”.
  const quarterly = restricted || !record.source && !!h.qDeal;
  const period = quarterly ? HomeMarket.forSaleQuarter(h) : h;
  const home = kind === "deal" && band >= 0 ? HomeMarket.forSaleBand(period, band) : period;
  const source = quarterly || home !== h ? HomeMarket.dealKey(home) : record.source;
  const deal = home[source];
  const whole = rooms && kind === "rent" ? layouts.find(g => g.example.rooms === rooms) : rent;
  const contracts = kind === "signed" ? signed.filter(g => (!rooms || g.rooms === rooms) && g.count >= minimum) : signed;
  // Comparing a monthly total with a square-metre rate gives a meaningless
  // ranking. In the rent tab the selector always fixes one unit and layout.
  const lease = whole || (kind !== "rent" && layouts[0]);
  let originKey;
  if (rentalName) {
    const proof = UnitSites.leaseOrigins(h, lease).find(r => normalizeCommName(r.parent) === target);
    if (!proof) return null;
    originKey = h.sk + "|" + proof.parent;
    filter = { ...filter, kind: "rent", rooms: lease === rent ? 0 : lease.example.rooms };
  }
  const both = !rentalName && !record.review && !record.undated && !record.mandate && !!(deal || h.ask) && !!lease;
  if (kind === "deal" && !deal || kind === "ask" && !h.ask || kind === "rent" && !lease ||
      kind === "signed" && !contracts.length || kind === "both" && !both) return null;
  // Use the map's observed-price preference, including the switch to a
  // well-sampled asking group when there are only one or two transactions.
  const combined = kind === "all" || kind === "both";
  const purchase = combined && (deal || h.ask) && HomeMarket.choose(home, null, "observed", minimum);
  if (kind === "both" && (!purchase || minimum > 1 && !(rent?.count >= minimum))) return null;
  const primary = rentalName ? "rent" : combined ? (purchase === "ask" ? "ask" : purchase ? "deal" : lease ? "rent" : "signed") : kind;
  const group = primary === "deal" ? deal : primary === "ask" ? h.ask : primary === "signed" ?
    contracts.reduce((a, b) => b.count > a.count ? b : a) : lease;
  if (group.count < minimum) return null;
  const monthly = primary === "rent" && group !== rent || primary === "signed";
  const unit = monthly ? "元/月" : primary === "rent" ? "元/㎡·月" : "元/㎡";
  const label = record.mandate ? (monthly ? group.example.rooms + " 室" : "整租") + " · 公示" :
    record.undated ? (monthly ? group.example.rooms + " 室" : "整租") + " · 未标日" :
    primary === "deal" && quarterly ? HomeMarket.saleQuarter.label + "成交" :
    primary === "signed" ? group.rooms + " 室签约" :
    monthly ? group.example.rooms + " 室整租" : bookTags[primary];
  return { record, home, source, primary, group, unit, label, both, contracts, filter, quarterly, originKey,
    relevance: exact || rentalName ? 2 : prefix ? 1 : 0 };
}

function bookStrength(row) {
  if (row.filter.kind !== "both") return row.group.count;
  return Math.min(row.group.count, (row.record.rent || row.record.layouts[0]).count);
}

function bookSort(a, b, order) {
  if (a.record.info) return noticeOrder(a, b, order);
  const difference = a.group.value - b.group.value;
  return (order === "strength" ? b.relevance - a.relevance : 0) ||
    (order === "low" ? difference : order === "high" ? -difference : order === "name" ? 0 :
      (a.filter.kind === "all" ? Number(b.both) - Number(a.both) : 0) || bookStrength(b) - bookStrength(a) || b.group.count - a.group.count) ||
    a.record.h.name.localeCompare(b.record.h.name, "zh-CN") || a.record.key.localeCompare(b.record.key);
}

// Specific hyperlinks are reconstructed by the same source functions as
// the detail panel. No network address from a data file is used as markup.
function bookMapUrl(row) {
  if (row.record.review && !row.record.info || row.record.mandate && row.record.h.entrusted) return "";
  const { home, primary } = row;
  const q4 = primary === "deal" && row.quarterly;
  const h = q4 ? HomeMarket.forSaleQuarter(home) : home;
  const signed = primary === "signed";
  const point = row.record.info ? h.reviewPoint || h.center : h.center;
  if (!point || (primary === "rent" || row.record.info ? h.ids?.length !== 1 : !HomeMarket.canLocate(h, signed ? "signed" : "market"))) return "";
  const url = new URL(location.pathname, location.origin);
  const [lon, lat] = wgs84ToGcj02Coord(point[0] / 1e5, point[1] / 1e5);
  setLinkPosition(url, lon, lat, 1350);
  const q = url.searchParams;
  q.set("region", h.sk);
  const region = cityForSearch(h.sk.split("|")[0]);
  if (region?.province) q.set("province", region.province);
  q.set("osm", h.ids[0]);
  if (row.record.info) return url.href;
  if (row.filter.days) q.set("days", row.filter.days);
  if (row.filter.band >= 0) q.set(primary === "rent" ? "rentBand" : "saleBand", row.filter.band);
  if (signed || primary === "rent") {
    q.set("metric", "estRent");
    if (signed) {
      q.set("signed", "1");
      q.set("signedRooms", row.group.rooms);
    } else {
      if (!row.record.undated && !row.record.mandate) q.set("dated", "1");
      if (row.group === row.record.rent) q.set("evidence", row.filter.minimum === 3 ? "multi" : "direct");
      else {
        q.set("evidence", row.filter.minimum === 3 ? "layout3" : "layout");
        q.set("layout", HomeMarket.layoutKeys[row.group.example.rooms - 1]);
      }
    }
  } else {
    q.set("metric", "resale");
    const strict = row.filter.minimum === 3;
    const paired = row.filter.kind === "both" && !q4 && row.record.rent;
    const mode = paired ? "paired" : primary === "ask" ? "verified" : "deals";
    q.set("evidence", mode + (strict ? "3" : ""));
    if (q4) q.set("quarter", HomeMarket.saleQuarter.key);
  }
  return url.href;
}

function bookLinks(row) {
  const { h } = row.record;
  const url = new URL(location.pathname, location.origin);
  const q = url.searchParams;
  q.set("lookup", h.code);
  q.set("district", row.record.park && row.filter.area === SuzhouPark.area ? SuzhouPark.area : row.record.district);
  q.set("project", h.name);
  if (row.filter.kind !== "all") q.set("kind", row.filter.kind);
  if (row.filter.restricted) q.set("quarter", HomeMarket.saleQuarter.key);
  if (row.filter.rooms) q.set("rooms", row.filter.rooms);
  if (row.filter.days) q.set("days", row.filter.days);
  if (row.record.review) q.set("review", row.record.review.scope);
  if (row.record.undated) q.set("undated", "1");
  if (row.record.mandate) q.set("mandate", "1");
  if (row.filter.band >= 0) q.set("band", row.filter.band);
  if (row.filter.minimum === 3) q.set("min", 3);
  return url.href;
}

function bookRentSource(x) {
  return [leaseBrand(x), leaseDestination(x)].filter(Boolean).join(" · ");
}
function bookRentSample(x) {
  return x.rooms + " 室" + (x.area || x.source === "nbBoard" ? " · " + offerArea(x) : "") +
    " · " + fmt(x.amount) + " 元/月" + (x.mandate ? " · " + leaseMandate(x) : x.date ? " · " + x.date + " " + HomeMarket.dateBasis(x) : "");
}

function bookRentEdges(h, group) {
  const rows = [];
  for (const [x, caption] of [[group.low, "本组最低"], [group.high, group.count === 2 ? "第二套" : "本组最高"]]) {
    if (!x) continue;
    const proof = UnitSites.leaseExample(h, x);
    rows.push({ caption, url: leaseLink(h, x), source: bookRentSource(x), sample: bookRentSample(x),
      note: proof && UnitSites.describeLease(proof), proof: proof?.url });
  }
  return rows;
}

function bookEvidence(row, full = true) {
  const items = [];
  const { home, record, source, filter } = row, { h } = record;
  const { kind, rooms, band = -1 } = filter;
  const include = group => full && band === -1 || kind === "all" || kind === group ||
    kind === "both" && group !== "signed";
  function sales(market, quarter) {
    const channels = HomeMarket.saleChannels.filter(k => market[k]);
    const top = HomeMarket.dealKey(market);
    if (top && top !== channels[0]) channels.unshift(...channels.splice(channels.indexOf(top), 1));
    for (const priceSource of channels) {
      const g = market[priceSource], t = { market, priceSource };
      const broker = priceSource === "deal";
      const date = saleDate(t);
      const note = [g.name !== h.name && g.name, "平均 " + g.meanArea + "㎡",
        broker && g.channels + " 个渠道", g.omitted && "仅" + g.partialPlate + "一组，另有 " + g.omitted + " 笔未合并"].filter(Boolean);
      items.push({ key: "deal", group: g, caption: quarter ? HomeMarket.saleQuarter.label + "成交" : "买卖成交",
        unit: "元/㎡", count: "笔", channel: priceChannel(t), first: broker ? market.period.start : g.first,
        last: broker ? market.period.last : g.last, when: broker ? "统计期 " + date + " · 以全市最新记录日为限" : date,
        note: note.join(" · "), url: priceLink(t), scope: broker ? openSalesScope : "",
        more: priceSource === "contract" ? contractLinks(market).slice(1) : [] });
    }
  }
  if (include("deal")) {
    if (source) sales(home, row.quarterly);
    if (band === -1 && !row.quarterly && (full || kind === "all") &&
        (h.qDeal && h.qPeriod || HomeMarket.saleChannels.some(k => h[k]?.quarter))) sales(HomeMarket.forSaleQuarter(h), true);
  }
  if (include("ask") && h.ask) {
    const g = h.ask, proof = UnitSites.example(h);
    const edges = askEdgeRows(h, g);
    const notes = [proof && UnitSites.describe(proof), offerNote(h, g)].filter(Boolean);
    const more = [proof?.url, askDetailLink(h), ...edges.map(e => e.proof)];
    items.push({ key: "ask", group: g, caption: "出售挂牌", unit: "元/㎡", count: "套",
      channel: askSources(g), when: salePeriod(g), first: g.first, last: g.last, url: askLink(h),
      example: askSampleText(g), exampleName: askExampleLabel(g), note: notes.join(" · "),
      edges, more: [...new Set(more.filter(Boolean))] });
  }
  if (include("rent")) {
    const group = record.rent, layouts = record.layouts;
    const groups = rooms && kind === "rent" ? layouts.filter(t => t.example.rooms === rooms) :
      kind === "rent" && !full ? [group] : [group, ...layouts];
    for (const g of groups) {
      if (!g) continue;
      const x = g.example;
      const proof = UnitSites.leaseExample(h, x);
      const edges = bookRentEdges(h, g);
      items.push({ key: "rent", group: g, caption: g === group ? "整租单价" : x.rooms + " 室整租",
        unit: g === group ? "元/㎡·月" : "元/月", count: "套", channel: leaseSources(g),
        when: leaseDateLabel(g), first: g.first, last: g.last, url: leaseLink(h, x), exampleName: bookRentSource(x),
        example: bookRentSample(x), note: g.shBoard && full ? "" : offerNote(h, g), edges,
        more: [...new Set([proof?.url, ...edges.map(e => e.proof)].filter(Boolean))] });
    }
  }
  if (include("signed")) {
    for (const g of row.contracts) items.push({ key: "signed", group: g, caption: g.rooms + " 室租赁签约",
      unit: "元/月", count: "笔", channel: "我爱我家", first: g.first, last: g.last, when: salePeriod(g),
      url: HomeMarket.agencyLink(h, g), note: "平均 " + g.meanArea + "㎡ · 未说明整租或合租" });
  }
  for (const entry of items) {
    const { min, max } = entry.group;
    if (min > 0 && max > min) entry.range = fmt(min) + "–" + fmt(max) + " " + entry.unit;
  }
  // Keep the matching category first. Cards for other evidence are for
  // context only and are omitted from a category-filtered download.
  return items.filter(t => full || t.group.count >= (filter.minimum || 1)).sort((a, b) => Number(b.group === row.group) - Number(a.group === row.group));
}

function bookHold(h) {
  if (!h.held) return "";
  const labels = Object.entries(h.held).map(([key, date]) => HomeMarket.holdCategories[key] + "（" + date + " 核对）");
  return "因同组价差过大，暂不展示" + labels.join("、") + "。其余样本按各自来源列出。";
}

// 同一天核对的单日记录只写一次日期。区间和公示委托期沿用各自的口径。
function bookQuoteDate(t) {
  const g = t.group;
  if (!g.at) return t.when;
  if (!g.since && g.first === g.at && g.last === g.at) return t.when + " · 当日核对";
  return t.when + " · " + rentObservation(g) + " 核对";
}
function bookQuoteFacts(text) {
  const parts = text.split(" · ").map((fact, i) =>
    "<span>" + (i ? "<i> · </i>" : "") + escapeHtml(fact) + "</span>");
  return '<p class="bookQuoteFacts">' + parts.join("") + "</p>";
}

function bookSheet(row) {
  if (row.record.info) return noticeSheet(row);
  const esc = escapeHtml;
  const { h, names } = row.record, map = bookMapUrl(row);
  const link = (href, label, cls = "") => href ?
    `<a target="_blank" rel="noopener noreferrer" class="${cls}" href="${esc(href)}">${esc(label)} ↗</a>` : "";
  const groups = bookEvidence(row);
  const relevant = row.filter.kind === "all" ? null : new Set(bookEvidence(row, false).map(t => t.group));
  if (relevant) groups.sort((a, b) => Number(relevant.has(b.group)) - Number(relevant.has(a.group)));
  const divider = relevant ? groups.findIndex(t => !relevant.has(t.group)) : -1;
  const hints = groups.some(t => t.group.count <= 2) ?
    "虚线标记表示只有一两条，适合核对个案。" : "";
  const { review, building, park } = row.record;
  const warning = row.record.mandate && h.entrusted && h.ids ? "地图保留该小区的平台报价，两组价格分列。" :
    review ? "" : h.ids ? (map ? "" : "该小区有轮廓，但没有可直接跳转的唯一位置。") :
    "尚未核定地图位置。按来源原名列出，不用于填色、距离或周边估算。";
  const note = names.slice(1).join("、");
  const nameLabel = h.numberName && names.length === 2 ? "同一编号的来源原名" : note && names.slice(1).every(name =>
    [h.deal, h.qDeal, h.contract, h.centanet, h.ijSale].some(g => g?.name === name)) ? "成交原名" : "其他来源名称";
  const size = HomeMarket.saleAreas[row.filter.band];
  const areaNotice = size ? size + " · 含下限，不含上限。" : "";
  const range = row.record.mandate ? "公示租金为报价，不代表签约金额或当前仍可租。" : row.record.undated ? "房源未标上架日。核对日只表示查看网页的时间，房源可能已经下架。" :
    row.filter.days ? "近 " + row.filter.days + " 天" + bookTags[row.primary] + "，按小区核对日回溯。" : "";
  const leaseHint = map && row.primary === "rent" && row.group === row.record.rent ?
    "地图按所选面积折算月租，详情可核对原始单价。" : "";
  return `<div class="bookHeading">
    <div><span>${esc(h.sk.replace("|", " · "))}</span><span class="bookPill ${h.ids ? "located" : ""}">${bookLocation(h)}</span></div>
    <h3 tabindex="-1">${esc(h.name)}</h3>
    ${park ? `<p>${esc(SuzhouPark.describe(park))} ${link(park.url, park.osm ? "核对地块" : "核对街道")} ${link(SuzhouPark.codes, "区划依据")}</p>` : ""}
    ${building ? `<div class="bookReview"><b>楼栋待核</b><p>${esc(building.note)}</p>
      ${link(building.url, building.date + " · 配租公告")}</div>` : ""}
    ${h.held ? `<div class="bookReview"><b>部分价格待核</b><p>${esc(bookHold(h))}</p></div>` : ""}
    ${review ? `<div class="bookReview"><b>${esc(review.kind)} · 单列</b>
      <p>${esc(review.note)}</p>${link(review.url, review.source)}${review.location ? " " + link(review.location, "区位核对") : ""}</div>` : ""}
    ${note ? "<p>" + nameLabel + " · " + esc(note) + "</p>" : ""}
    ${!row.record.mandate && HomeMarket.entrustedGroup(h) ? mandateAction(h) : ""}
    <div class="bookActions">${link(map, "地图查看", "bookLocate")}<button class="linkBtn" type="button" data-book-copy>分享查价</button></div>
    ${areaNotice || range || warning || leaseHint ? "<p>" + areaNotice + range + warning + leaseHint + "</p>" : ""}
    </div>
    <div class="bookCards">${groups.map((t, i) => {
      const g = t.group, chosen = g === row.group;
      const pair = (t.key === "rent" || t.key === "ask") && g.count === 2 && g.high;
      const sampleLabel = pair ? "第一套" : "示例";
      const sample = t.example ? sampleLabel + " · " + t.exampleName : t.channel;
      const links = [link(t.url, sample), ...(t.more || []).map((s, i) => link(s, t.key === "ask" ? "补充信息" : t.key === "rent" ? "归属依据" : "签约页 " + (i + 2))),
        link(t.scope, "统计口径")].filter(Boolean);
      const heading = i === divider ? '<p class="bookAside">其他口径 · 不计入当前结果或导出</p>' : "";
      return `${heading}<article class="bookCard k-${t.key}${chosen ? " chosen" : ""}">
        <div><b>${t.caption}</b><span class="bookAmount${g.count <= 2 ? " thin" : ""}">${g.count} ${t.count}</span></div>
        <strong>${fmt(g.value)} <small>${t.unit}</small></strong>
        ${t.range ? '<p class="bookRange">报价范围 · ' + esc(t.range) + '</p>' : ""}
        <p>${esc(bookQuoteDate(t))}</p>
        ${t.note ? "<p>" + esc(t.note) + "</p>" : ""}
        ${t.example && t.channel !== t.exampleName ? "<p>来源 · " + esc(t.channel) + "</p>" : ""}
        <div class="bookSources">${links.join("")}</div>
        ${t.example ? bookQuoteFacts((pair ? "" : "示例房源 · ") + t.example) : ""}
        ${(t.edges || []).map(e => `<div class="bookQuoteEdge">
          <div class="bookSources">${link(e.url, e.caption + " · " + e.source)}</div>
          ${bookQuoteFacts(e.sample)}${e.note && !t.note?.includes(e.note) ? "<p>" + esc(e.note) + "</p>" : ""}
        </div>`).join("")}
        ${pair && g.min !== g.max ? "<p>" + (t.key === "ask" ? "挂牌单价" : "整套月租") + "中位数按两套报价取平均。</p>" : ""}
      </article>`;
    }).join("")}</div>
    <p class="bookNote">各组分别取中位数。${hints}季度与长时段、不同来源和室数可能有重合，数量不能相加。挂牌示例不代表当前仍在售或在租。</p>`;
}

function exportBook(rows, city) {
  if (rows[0]?.record.info) return exportNotices(rows, city);
  const data = [["城市", "区县", "小区", "位置依据", "价格类别", "中位数", "单位", "样本数", "计数单位", "报价范围",
    "日期说明", "核对日期", "来源", "示例房源来源", "示例房源", "来源链接", "口径与补充链接", "备注", "挂牌回溯天数", "最低样本数", "查价链接", "面积段（含下限，不含上限）"]];
  const separate = !!rows[0]?.record.review;
  if (separate) data[0].push("单列项目", "项目提示", "核对依据", "项目来源", "地址核对");
  for (const row of rows) {
    const { h, district, review, building, park } = row.record;
    for (const t of bookEvidence(row, false)) data.push([city, district, h.name, bookLocation(h), t.caption,
      t.group.value, t.unit, t.group.count, t.count, t.range, t.when, rentObservation(t.group), t.channel, t.exampleName,
      t.example, t.url, [t.scope, ...t.more || [], ...(t.edges || []).map(e => e.url), building?.url, park?.url, park && SuzhouPark.codes].filter(Boolean).join(" "),
      [t.note, park && SuzhouPark.describe(park), h.numberName && "同一编号的来源原名 " + h.numberName, ...(t.edges || []).map(e => [e.caption, e.source, e.sample,
        e.note && !t.note?.includes(e.note) && e.note].filter(Boolean).join(" · ")), building?.note, bookHold(h)].filter(Boolean).join(" "), row.filter.days || "", row.filter.minimum || 1, bookLinks(row),
      HomeMarket.saleAreas[row.filter.band] || "",
      ...(review ? [review.kind, review.note, review.source, review.url, review.location] : [])]);
  }
  downloadCsv(data, city + (rows[0]?.record.mandate ? "房管局公示整租" : separate ? "单列项目查价" : "小区查价"));
}
