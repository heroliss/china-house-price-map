// 小区详情、来源链接和统计说明。列表、提示和导出复用同一组来源与日期标签。
const openSalesLink = "https://www.openshenzhen.cn/research/resale-deals";
const openSalesScope = "https://www.openshenzhen.cn/research/sources";
const villageLink = "https://zjj.sz.gov.cn/fwzljgcx/vue/main/village?page=2";
const villageTypes = ["单间", "一房一厅", "两房", "三房及以上"];
const szHomeRentLink = "https://zjj.sz.gov.cn/fwzljgcx/vue/main?page=2";
function rankName(ref) {
  return ref ? (ref.slug.endsWith("r5") ? "房天下住宅涨价榜" : "房天下住宅降价榜") : "";
}
function rankLink(h) {
  return h?.board ? `https://m.fang.com/top/esf-${h.code}/TriDetail/${h.board.slug}` : "";
}
function offerLink(h) {
  return h?.xfl ? `https://m.xflapp.com/xiaoqu/${HomeMarket.listingCode(h.code)}-${h.xfl}.html` : "";
}
const njChannel = "南京市租赁监管平台";
const njNotice = "南京市房屋租赁服务监管平台的核验标记只涉及房屋权属。价格由挂牌方提供，成交价和当前状态请另行核实。";
const suChannel = "苏找房";
const suNotice = "苏州市区房产交易网上服务平台公示的是拟售总价。按建筑面积计算单价，未标室数。同房源多家机构报价不一致时暂缓采用。";
const nbChannel = "宁波市房产交易信息服务网";
const nbNotice = "宁波公示价由挂牌方提供，面积为约数。整租卡片与详情面积不一致时，只按室数列月租。";
function hasNingboOffer(h) {
  return !!(h?.ask?.nbBoard || h?.rent?.nbBoard || Object.values(h?.layouts || {}).some(g => g.nbBoard));
}
function offerArea(sample, source = sample.source) {
  const approximate = source === "nbBoard";
  if (!sample.area) return approximate ? "面积待核" : "面积未标";
  return (approximate ? "约" : "") + sample.area + "㎡";
}
function groupAreaMissing(group, known) {
  if (!known) return group.nbBoard ? "面积待核" : "面积未标";
  return (group.count - known) + (group.nbBoard ? " 条缺可靠面积" : " 条未标面积");
}
function relatedCase(group) {
  if (group?.source !== "nbBoard") return "";
  const ref = group.example?.comparable;
  if (!ref) return "";
  return `挂牌页近 6 个月同类成交示例 · 约${ref.area}㎡ · ${ref.total} 万元 · ${fmt(ref.unit)} 元/㎡。未列成交日，不计入统计。`;
}
const shLeaseChannel = "上海市住房租赁公共服务平台";
const shLeaseNotice = "仅列核对时在委托或经营合同期内的整租公示。未标挂牌日，不计入近期挂牌或租赁签约。";
function leaseMandate(x) {
  const m = x?.mandate;
  return m ? m.type + " · 委托期 " + m.start + " 至 " + m.end : "";
}
function mandateAction(h) {
  const view = HomeMarket.entrustedGroup(h);
  if (!view) return "";
  const q = new URLSearchParams({ lookup: "sh", kind: "rent", mandate: "1", district: h.sk.split("|")[1], project: h.name });
  const label = h.entrusted ? "另有 " + view.rent.count + " 条房管局公示整租，与平台挂牌分列。" : "";
  return `<p>${label}<a data-other-home aria-haspopup="dialog" href="?${escapeHtml(q.toString())}">查房管局公示整租 ›</a></p>`;
}
function offerNote(h, group) {
  if (group.shBoard) return shLeaseNotice;
  const proof = UnitSites.leaseExample(h, group.example);
  return [proof && UnitSites.describeLease(proof), h.offerName, group.njBoard && njNotice, group.nbBoard && nbNotice, group.suBoard && suNotice, relatedCase(group)].filter(Boolean).join(" · ");
}
function askSources(q, xfl = "幸福里") {
  if (!q) return "";
  return [HomeMarket.xflSaleCount(q) && xfl, q.fang && "房天下", q.kfang && "看房网", q.agency && "我爱我家", q.njBoard && njChannel, q.nbBoard && nbChannel, q.suBoard && suChannel].filter(Boolean).join("、");
}
function askExampleLabel(q) {
  if (q?.source === "suBoard") return suChannel;
  if (q?.source === "nbBoard") return nbChannel;
  if (q?.source === "njBoard") return njChannel;
  if (q?.source === "agency") return "我爱我家";
  return q?.source === "fang" ? "房天下" : q?.source === "kfang" ? "看房网" : "幸福里";
}
function askDateBasis(q) {
  if (q?.source === "agency") return "页面标注";
  return q?.source === "fang" && !q.desktop ? "发布" : "挂牌";
}
function askDetailLink(h) {
  return HomeMarket.kfangSaleLink(h?.code, h?.ask, true);
}
function askLink(h) {
  if (h?.ask?.source === "suBoard") return HomeMarket.suBoardLink(h.code, h.ask);
  if (h?.ask?.source === "nbBoard") return HomeMarket.nbBoardLink(h.code, h.ask);
  if (h?.ask?.source === "njBoard") return HomeMarket.njBoardLink(h.code, h.ask);
  if (h?.ask?.source === "agency") return HomeMarket.agencySaleLink(h.code, h.ask);
  if (h?.ask?.source === "kfang") return HomeMarket.kfangSaleLink(h.code, h.ask);
  if (h?.ask?.source === "fang") return HomeMarket.fangSaleLink(h.code, h.ask);
  return h?.ask ? `https://m.xflapp.com/ershoufang/${HomeMarket.listingCode(h.code)}-${h.ask.id}.html` : "";
}
function unphasedText(q) {
  const e = q.example;
  return `${e.rooms}室 ${offerArea(e, q.source)} · ${fmt(e.amount)} 元/㎡ · ${askExampleLabel(q)}${askDateBasis(q)} ${e.date} · ${q.at} 核对`;
}
function unphasedCsv(h) {
  return h?.unphased?.map(q => unphasedText(q) + " " + askLink({ code: h.code, ask: q })).join(" / ") || "";
}
function centanetLink(h) {
  const q = h?.centanet;
  return q ? "https://sz.centanet.com/chengjiao/" + q.slug + "/" + (q.option ? q.option + "/" : q.page > 1 ? "g" + q.page + "/" : "") : "";
}
function contractLink(h, id = h?.contract?.id) {
  if (!id) return "";
  return id.startsWith("EX_") ? `https://m.fang.com/chengjiao/${h.code}/${id}.html` :
    `https://${h.code}.esf.fang.com/chushou/${id}.htm`;
}
function contractLinks(h) {
  return h?.contract ? [h.contract.id, ...(h.contract.more || [])].map(id => contractLink(h, id)) : [];
}
function salePeriod(ask) {
  return ask ? ask.first === ask.last ? ask.first : ask.first + " 至 " + ask.last : "";
}
function leaseLink(h, x = h?.rent?.example) {
  if (!x) return "";
  if (x.source === "shBoard") return HomeMarket.shBoardLink(h.code, x);
  if (x.source === "nbBoard") return HomeMarket.nbBoardLink(h.code, x, true);
  if (x.source === "njBoard") return HomeMarket.njBoardLink(h.code, x, true);
  if (x.source === "agency") return HomeMarket.agencyRentalLink(h.code, x);
  if (x.source === "kfang") return HomeMarket.kfangRentLink(h.code, x);
  if (x.source === "wuba") return HomeMarket.wubaLink(h.code, x);
  if (x.source === "anjuke") return HomeMarket.anjukeLink(h.code, x);
  if (x.source === "fang") return `https://m.fang.com/zf/${h.code}/${x.id}.html`;
  if (x.source === "celine") return `https://www.shenzhenhome.com/zh/listings/${x.id}`;
  return x.source === "istay" ? `https://istay.cn/zh/${h.code}/product/${x.id}` :
    `https://m.xflapp.com/zufang/${HomeMarket.listingCode(h.code)}-${x.id}.html`;
}
function leaseSources(rent) {
  if (!rent) return "";
  if (rent.shBoard) return shLeaseChannel;
  if (rent.kfang) return "看房网";
  return [!HomeMarket.hasDates(rent) && "幸福里", rent.fang && "房天下", rent.anjuke && "安居客", rent.wuba && "58 同城", rent.njBoard && njChannel, rent.nbBoard && nbChannel, rent.agency && "我爱我家", rent.istay && "iStay", rent.celine && "Celine 深圳租房"].filter(Boolean).join("、");
}
function leaseDateLabel(q) {
  if (q.shBoard) return "核对时委托有效 · 未标挂牌日";
  if (!HomeMarket.hasDates(q)) return "未标发布日期";
  if (q.njBoard === q.count) return "挂牌于 " + salePeriod(q);
  if (q.wuba || q.njBoard) return "房源标注日期 " + salePeriod(q);
  const updates = HomeMarket.updatedCount(q);
  return (updates === q.count ? "更新于 " : updates ? "发布或更新于 " : "发布于 ") + salePeriod(q);
}
function leaseDestination(x) {
  if (x.source !== "agency") return "";
  return x.id.startsWith("subway/") ? "地铁周边出租页" : "小区出租页";
}
function leaseBrand(x) {
  if (x.source === "shBoard") return "上海房管局公示";
  if (x.source === "nbBoard") return nbChannel;
  if (x.source === "njBoard") return njChannel;
  if (x.source === "kfang") return "看房网";
  if (x.source === "agency") return "我爱我家";
  if (x.source === "wuba") return "58 同城";
  if (x.source === "anjuke") return "安居客";
  if (x.source === "fang") return "房天下";
  return x.source === "istay" ? "iStay" : x.source === "celine" ? "Celine 深圳租房" : "幸福里";
}
function saleDate(c) {
  if (c?.priceSource !== "deal" && HomeMarket.isDeal(c?.priceSource)) return salePeriod(c.market[c.priceSource]);
  if (c?.priceSource === "deal") return c.market.period.start + " 至 " + c.market.period.last;
  if (c?.priceSource === "trend") return c.market.trend.month;
  if (c?.priceSource === "board") return c.market.board.date;
  if (c?.priceSource === "ask") return salePeriod(c.market.ask);
  return publicSampleDate(c?.matchedItem);
}
function rentObservation(q) {
  return q?.since ? q.since + " 至 " + q.at : q?.at || "";
}
function priceLink(c, sample) {
  if (c?.priceSource === "ijSale") return HomeMarket.agencyLink(c.market, c.market.ijSale);
  if (c?.priceSource === "centanet") return centanetLink(c.market);
  if (c?.priceSource === "contract") return contractLink(c.market);
  if (c?.priceSource === "deal") return openSalesLink;
  if (c?.priceSource === "trend") return HomeMarket.trendUrl(c.market.trend, c.market.code);
  if (c?.priceSource === "board") return rankLink(c.market);
  if (c?.priceSource === "ask") return askLink(c.market);
  return boardUrl(publicSampleRecord(sample || c?.matchedItem)?.slug);
}
function priceChannel(c) {
  if (c?.priceSource === "ijSale") return "我爱我家成交";
  if (c?.priceSource === "centanet") return "深圳中原成交";
  if (c?.priceSource === "contract") return "房天下小区签约";
  if (c?.priceSource === "deal") return "open深楼市（星房谈）";
  if (c?.priceSource === "trend") return "58 同城爱房 · 二手月均";
  if (c?.priceSource === "board") return rankName(c.market.board);
  if (c?.priceSource === "ask") return askSources(c.market?.ask);
  return c?.isMatched || c?.pin ? "房天下" : "";
}
function spreadHint(gap) {
  return `${gap.high}约为${gap.low}的 ${Number(gap.multiple.toFixed(2))} 倍，需核对日期、面积和用途`;
}

function observedPriceNote(c) {
  if (c?.priceSource === "trend") return "58 同城爱房 · " + saleDate(c) + " 二手月均参考 · 未披露样本量";
  if (c?.priceSource === "board") return "房天下住宅榜单参考价 · " + saleDate(c) + " · 未披露样本量";
  const stat = c?.market?.[c.priceSource];
  if (!stat) return "";
  const type = c.priceSource === "contract" ? "平台签约" : c.priceSource === "centanet" ? "中原成交" :
    c.priceSource === "ijSale" ? "我爱我家成交" : c.priceSource === "deal" ? "公开成交" : "在售挂牌";
  const n = stat.count;
  const date = c.priceSource === "deal" ? "统计期 " + saleDate(c) : saleDate(c);
  const band = HomeMarket.saleAreas[c.market.saleBand];
  return `${band ? band + " · " : ""}${n} ${HomeMarket.isDeal(c.priceSource) ? "笔" : "条"}${type}${stat.partialPlate ? "（单组）" : ""}${n > 1 ? " · 单价中位数" : ""}${n < 3 ? " · 样本少" : ""}${date ? " · " + date : ""}`;
}

function leaseAreaSummary(group) {
  const a = HomeMarket.layoutAreas(group);
  if (!a) return groupAreaMissing(group, 0);
  const num = n => Number(n.toFixed(2));
  const span = (group.nbBoard ? "约" : "") + areaRangeText(a);
  const missing = group.count - a.count;
  return span + (a.count > 2 && a.min !== a.max ? ` · 中位 ${num(a.median)}㎡` : "") +
    (missing ? " · " + groupAreaMissing(group, a.count) : "");
}

function partSalesText(rows) {
  return rows?.map(t => `${t.name} ${fmt(t.value)} 元/㎡（${t.count} 笔，平均 ${t.meanArea}㎡）`).join(" · ") || "";
}

function trendChange(t) {
  const change = back => {
    const delta = (t.value / t.points.at(-1 - back) - 1) * 100;
    return Math.abs(delta) < .05 ? "持平" : (delta > 0 ? "+" : "−") + Math.abs(delta).toFixed(1) + "%";
  };
  return "环比" + change(1) + (t.points.length === 13 ? " · 同比" + change(12) : "");
}

function priceTrend(t) {
  const items = HomeMarket.trendSeries(t);
  const low = Math.min(...t.points), high = Math.max(...t.points);
  // Use a labelled, non-zero range. Avoid magnifying a tiny difference.
  const range = Math.max(high - low, t.value * .08);
  const mid = (high + low) / 2;
  const limits = [Math.ceil(mid + range / 2), Math.floor(mid - range / 2)];
  const x = i => +(6 + i * 198 / (items.length - 1)).toFixed(2);
  const y = n => +(9 + 56 * (limits[0] - n) / (limits[0] - limits[1])).toFixed(2);
  return `<details class="priceTrend" data-market-panel="trend"><summary>${items.length} 个月走势 · ${trendChange(t)}</summary>
    <svg viewBox="0 0 264 88" aria-hidden="true" focusable="false">
      <path d="M6 9H208M6 37H208M6 65H208" stroke="currentColor" opacity=".2" stroke-dasharray="3 3"/>
      <polyline points="${items.map(({ value }, i) => x(i) + "," + y(value)).join(" ")}" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-width="2"/>
      ${items.map(({ value }, i) => `<circle cx="${x(i)}" cy="${y(value)}" r="${i === items.length - 1 ? 3.5 : 2}" fill="currentColor"/>`).join("")}
      <text x="261" y="13" text-anchor="end">${fmt(limits[0])}</text>
      <text x="261" y="69" text-anchor="end">${fmt(limits[1])}</text>
      <text x="6" y="84">${items[0].date}</text><text x="204" y="84" text-anchor="end">${t.month}</text>
    </svg>
    <details><summary>查看逐月单价（元/㎡）</summary><dl>${items.reverse().map(d =>
      `<div><dt>${d.date}</dt><dd>${fmt(d.value)}</dd></div>`).join("")}</dl></details>
  </details>`;
}

function signedRentText(g) {
  return g.rooms + " 室 · " + fmt(g.value) + " 元/月 · " + g.count + " 笔 · 平均 " + g.meanArea + "㎡ · " + salePeriod(g);
}

const saleRooms = unit => unit.rooms ? unit.rooms + " 室" : "室数未标";

function askSampleText(q) {
  const x = q?.example;
  if (!x) return "";
  return saleRooms(x) + " · " + offerArea(x, q.source) + " · " + fmt(x.amount) + " 元/㎡" +
    (x.total ? " · " + fmt(x.total) + " 万元" : "") + " · " + x.date + " " + askDateBasis(q);
}

function askEdgeRows(home, g) {
  if (!g?.low && !g?.high) return [];
  const rows = [];
  for (const [unit, caption] of [[g.low, "最低单价"], [g.high, g.count === 2 ? "第二套" : "最高单价"]]) {
    if (!unit) continue;
    const h = { code: home.code, ask: unit }, proof = UnitSites.example(home, unit);
    rows.push({ unit, caption, source: askExampleLabel(unit), sample: askSampleText(unit),
      url: askLink(h), proof: proof?.url || askDetailLink(h),
      note: [proof && UnitSites.describe(proof), relatedCase(unit)].filter(Boolean).join(" · ") });
  }
  return rows;
}

function askEdgeCsv(home) {
  return askEdgeRows(home, home?.ask).map(e =>
    [e.caption, e.source, e.sample, e.note, e.url, e.proof].filter(Boolean).join(" ")).join(" / ");
}

function askSampleCards(home, group, links) {
  const first = askUnitCard(home, group, links);
  const edges = askEdgeRows(home, group);
  if (!edges.length) return first;
  const pair = group.count === 2;
  const label = pair ? "第二套 · " + fmt(group.max) + " 元/㎡" :
    "按单价核对 · " + edges.map(e => e.caption).join("、");
  const help = pair ? "两套挂牌单价的平均值为本组中位数。" : "按单价排序，总价高低可能不同。";
  const cards = edges.map(e => {
    const proof = UnitSites.example(home, e.unit);
    const basis = proof ? `<p>${escapeHtml(UnitSites.describe(proof))} ${links(proof.url, proof.label)}</p>` : "";
    return askUnitCard(home, e.unit, links, e.caption + " · ") + basis;
  });
  return first + `<details class="askRange" data-market-panel="ask-range-${group.band ?? "all"}">
    <summary>${label}</summary>${cards.join("")}<p>${help}</p></details>`;
}

function askUnitCard(home, group, links, label = "") {
  const unit = group?.example;
  if (!unit) return "";
  const h = { code: home.code, ask: group };
  const detail = askDetailLink(h);
  const total = unit.total ? `<b>${unit.total} 万</b>` : "";
  const caption = group.source === "nbBoard" ? (group.id.startsWith("p-") ? "宁波个人挂牌" : "宁波经纪挂牌") :
    askExampleLabel(group) + (group.source !== "agency" ? "挂牌示例" :
    group.id.startsWith("station/") ? "地铁周边在售列表" : "小区在售列表");
  const related = relatedCase(group);
  return `<div class="askUnit">
    <div>${links(askLink(h), label + caption)}<span>${unit.date} ${askDateBasis(group)}</span></div>
    <div><strong>${saleRooms(unit)} · ${offerArea(unit, group.source)}</strong><span>${total}${fmt(unit.amount)} 元/㎡</span></div>
    ${detail ? links(detail, "核对挂牌日与用途") : ""}
    ${related ? `<aside class="relatedCase">${escapeHtml(related)}</aside>` : ""}
  </div>`;
}

function priceCheckNotes(c) {
  const note = priceNotices.get(c?.osmId);
  if (!note || note.sk !== c.dist?.sk || note.name !== c.name) return [];
  const reasons = {
    ask: "出售挂牌单价相差过大",
    rent: "整租挂牌折合单价相差过大",
    noProject: "房源标注了不同商圈，已排除不能核对同一项目编号的记录",
    saleName: "一条挂牌标题写海琴苑，详情写招商海琴花园。两处相邻，此条未计入任一小区",
    phaseMix: "部分房源的分期与项目户型资料不一致。已排除这两组挂牌，未按面积猜测归属",
    salePlace: "一条出售挂牌的标题与小区详情指向不同区，已排除该挂牌",
    tenure: "两条相近房源的整租与合租标注不一致，已同时排除",
    datedRent: "带日期的整租挂牌折合单价相差过大，另有未标日期的房源",
    contract: "房天下签约记录单价相差过大",
    centanet: "中原成交单价相差过大",
    ijSale: "我爱我家成交单价相差过大",
    ijRent: "我爱我家有同室数签约月租相差过大",
    ijArea: "我爱我家成交中有单价明显偏离区内水平的记录",
    ijPlace: "我爱我家部分成交的区县或板块归属未核清",
  };
  return Object.entries(note.issues).map(([kind, date]) => reasons[kind] + "（" + date + " 核对）");
}

function sharedRoomDetails(h, links, row) {
  const g = h.shared;
  if (!g) return "";
  const example = (x, name) => {
    const source = x.source === "agency" ? "地铁周边出租页" : "安居客房源";
    return `<div class="leaseExample">
      ${row(links(leaseLink(h, x), name) + " · " + x.room, "¥" + fmt(x.amount) + "/月")}
      <div class="leaseWhen">${source} · ${x.date} ${HomeMarket.dateBasis(x)}<br>${x.rooms} 室合租 · 标注 ${x.area}㎡</div>
    </div>`;
  };
  const kinds = [g.main && "主卧 " + g.main + " 条", g.secondary && "次卧 " + g.secondary + " 条",
    g.agency && "未标主次卧 " + g.agency + " 条"].filter(Boolean).join(" · ");
  const range = g.min < g.max ? ` · ¥${fmt(g.min)}–${fmt(g.max)}/月` : "";
  const variation = HomeMarket.quoteSpread(g, "room");
  const body = `<div class="roomOffer">
    ${row("房间类型", kinds)}
    ${range || (!roomMap() && g.count > 1) ? `<div class="leaseWhen">${range ? "报价范围" + range : ""}${!roomMap() && g.count > 1 ? (range ? "<br>" : "") + leaseDateLabel(g) : ""}</div>` : ""}
    ${variation ? `<p class="marketGap">${spreadHint(variation)}，不同房间的配置可能不同。</p>` : ""}
    ${example(g.example, "查看示例")}${g.low ? example(g.low, "本组最低") : ""}
    <div class="leaseWhen">${leaseSources(g)} · ${rentObservation(g)} 核对</div>
    <p>按一间房计租。${g.count < 3 ? "仅供个案参考。" : "多条取中位数。"}标注面积可能含公共空间，请核实房间大小、费用和是否仍可租。</p></div>`;
  return roomMap() ? body : `<details class="rentalGuide roomSummary" data-market-panel="room">
    <summary>合租单间 · ¥${fmt(g.value)}/月 · ${g.count} 条</summary>${body}</details>`;
}

// A compact comparison with exactly one identified source per row.
// Never compute a percentage change between overlapping sample windows.
function quarterEvidence(h, links, row, countText) {
  if (h.quarterKey || h.saleBand != null || rentMap()) return "";
  const current = HomeMarket.forSaleQuarter(h);
  const primary = HomeMarket.dealKey(current);
  if (!primary || !HomeMarket.saleChannels.some(k => current[k] && current[k] !== h[k])) return "";
  const sample = current[primary];
  const sources = [primary, ...HomeMarket.saleChannels.filter(k => k !== primary && current[k])];
  const lines = sources.map(priceSource => {
    const item = { market: current, priceSource }, g = current[priceSource];
    const name = priceChannel(item);
    const detail = priceSource === "deal" ? "全市记录截至 " + current.period.last :
      salePeriod(g) + " · " + g.at + " 核对";
    const note = g.partialPlate ? " · 仅" + escapeHtml(g.partialPlate) + "一组" : "";
    return `<div class="quarterLine">${row(links(priceLink(item), name) + countText(g.count, "笔"),
      fmt(g.value) + " 元/㎡")}<p>${escapeHtml(g.name)} · 平均 ${g.meanArea}㎡${note}<br>${detail}</p></div>`;
  }).join("");
  return `<details class="quarterInfo" data-market-panel="quarter">
    <summary>${HomeMarket.saleQuarter.label}成交 · ${fmt(sample.value)} 元/㎡ · ${sample.count} 笔</summary>
    ${lines}
    <p>${current.deal ? links(openSalesScope, "经纪成交口径") + " · " : ""}${HomeMarket.saleQuarter.start} 至 ${HomeMarket.saleQuarter.end}，各来源及快照的截止日可能不同，按渠道分别取中位数。摘要采用${priceChannel({ priceSource: primary })}。少于 3 笔仅供个案参考。不同来源或时段可能重叠，笔数不相加。</p>
  </details>`;
}

// Optional links point to the original directory record. They carry no
// coordinates, prices, personal filters or phase assignment for this parcel.
function otherHomeNames(h) {
  if (!h?.otherNames?.length || !h.code) return "";
  const links = h.otherNames.map(project => {
    const q = new URLSearchParams({ lookup: h.code, district: h.sk.split("|")[1], project });
    return `<a aria-haspopup="dialog" data-other-home href="?${escapeHtml(q.toString())}">${escapeHtml(project)}<span aria-hidden="true"> ›</span></a>`;
  }).join("");
  const partial = Object.values(h.layouts || {}).some(g =>
    UnitSites.leaseOrigins(h, g).some(proof => h.otherNames.includes(proof.parent)));
  const note = partial ? "仅采纳已确认分期的房源。点名称查看总名下其余记录。" : "点名称查原记录。分期或范围未确认，未计入此地块。";
  return `<aside class="otherHomeNames" aria-label="同区相近名称"><b>同区相近名称</b>${links}
    <p>${note}</p></aside>`;
}

function homeEvidence(c) {
  const checks = priceCheckNotes(c);
  const notice = checks.length ? `<div class="priceNotice"><b>暂未采纳</b> ${escapeHtml(checks.join("。"))}。这部分记录未用于定价或估算。</div>` : "";
  const h = c?.market;
  const related = otherHomeNames(c?.directoryHint || h) + mandateAction(h);
  if (!h) return notice + related;
  const { ask, deal, contract, centanet, ijSale, ijRents, rent, layouts, guide } = h;
  const links = (url, label) => url ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${label} ↗</a>` : label;
  const row = (label, value, prefix = "") =>
    `<div class="offerRow"><span>${prefix}${label}</span><b>${value}</b></div>`;
  const countText = (n, unit = "条") => `<small class="${n < 3 ? "limited" : ""}">${n} ${unit}</small>`;
  const quotes = [], notes = [];
  const park = SuzhouPark.place(h);
  if (park) quotes.push(`<p class="offerWindow">${escapeHtml(SuzhouPark.describe(park))}
    ${links(park.url, park.osm ? "核对地块" : "核对街道")} · ${links(SuzhouPark.codes, "区划依据")}</p>`);
  if (ask?.suBoard) notes.push(suNotice + (!park && h.sk === "苏州|虎丘" ? "平台的高新区对应地图虎丘区。" : ""));
  if (hasNingboOffer(h)) notes.push(nbNotice);
  if (ask?.njBoard || rent?.njBoard || Object.values(layouts || {}).some(g => g.njBoard)) notes.push(njNotice);
  if (h.code === "sz" && h.name.endsWith("商住楼") && h.rent?.anjuke) {
    notes.push("安居客把该套标为普通住宅。项目内可能有其他用途，请逐套核实登记用途和水电计费方式。");
  }
  if (h.quarterKey === HomeMarket.saleQuarter.key) {
    quotes.push(`<div class="offerWindow">成交时段 · ${HomeMarket.saleQuarter.label}</div>`);
    notes.push("成交仅含所选季度的样本，挂牌和租金保留各自的时间范围。");
  }
  const saleBand = HomeMarket.saleAreas[h.saleBand];
  if (saleBand && (HomeMarket.isDeal(c.priceSource) || c.priceSource === "ask")) {
    quotes.push(`<div class="offerWindow">${saleSizeLabel()} · ${saleBand} · 含下限，不含上限</div>`);
    notes.push("成交与逐套出售挂牌已按面积筛选。另列的租金与小区参考价不限面积。");
  }
  if (h.windowLabel && h.windowEnd) {
    quotes.push(`<div class="offerWindow">${h.windowLabel} · 截至 ${h.windowEnd}</div>`);
  }
  if (deal) {
    if (rentMap() || c.priceSource !== "deal") quotes.push(row(`公开成交 ${countText(deal.count, "笔")}`, fmt(deal.value) + " 元/㎡"));
    const period = h.period;
    if (deal.partialPlate) {
      notes.push(`仅采用${escapeHtml(deal.partialPlate)}片区“${escapeHtml(deal.name)}”这组的统计。另有 ${deal.omitted} 笔名称写法不同，缺少合并后的中位数，未计入。`);
    }
    notes.push(`${links(openSalesLink, "open深楼市（星房谈）")} · ${links(openSalesScope, "统计口径")} · ${period.start} 至 ${period.last} 的公开成交样本，来自 ${deal.channels} 个渠道，平均面积 ${deal.meanArea}㎡。截至全市最新记录日，不代表全部网签。`);
  }
  if (contract) {
    if (rentMap() || c.priceSource !== "contract") quotes.push(row(`平台签约 ${countText(contract.count, "笔")}`, fmt(contract.value) + " 元/㎡"));
    const source = contractLinks(h).map((url, i) => links(url, i ? "记录 " + (i + 1) :
      contract.id.startsWith("EX_") ? "房天下 · 签约详情" : "房天下 · 小区成交记录")).join("、");
    notes.push(`${source} · ${salePeriod(contract)} 签约，平均面积 ${contract.meanArea}㎡，${contract.at} 核对。取一组公开报送记录，未经官方网签核实，链接可能已更新或失效。`);
  }
  if (centanet) {
    const shown = !rentMap() && c.priceSource === "centanet";
    const unit = fmt(centanet.value) + " 元/㎡";
    if (!shown && !deal && !contract) quotes.push(row(`中原成交 ${countText(centanet.count, "笔")}`, unit));
    notes.push(`${links(centanetLink(h), "深圳中原 · 成交记录")} · ${escapeHtml(centanet.zone)} · ${salePeriod(centanet)} 共 ${centanet.count} 笔，平均 ${centanet.meanArea}㎡。用每笔总价除以面积${centanet.count > 1 ? "后取中位数" : ""}，约 ${unit}。含中原及其他渠道。跨页面同名、同日、同总价和面积只计一次。${centanet.at} 核对，示例页排序会变化。`);
  }
  if (ijSale) {
    const local = HomeMarket.agencyArea(h.code, h.sk.split("|")[1], ijSale.slug);
    if (rentMap() || c.priceSource !== "ijSale") quotes.push(row(`我爱我家成交 ${countText(ijSale.count, "笔")}`, fmt(ijSale.value) + " 元/㎡"));
    notes.push(`${links(HomeMarket.agencyLink(h, ijSale), "我爱我家 · 二手成交")}${local ? "（" + escapeHtml(local.zone) + "板块）" : ""} · ${escapeHtml(ijSale.name)}，${salePeriod(ijSale)} 共 ${ijSale.count} 笔，平均 ${ijSale.meanArea}㎡。仅取检索时总价、单价、面积和日期均公开的记录。${ijSale.at} 核对，示例列表与价格展示可能变化。`);
    const x = ijSale.place;
    if (x) {
      const page = links(HomeMarket.agencyPlaceLink(h.code, x), escapeHtml(x.zone) + " · 小区页");
      const sold = x.sold ? "和" + links(HomeMarket.agencySoldLink(h.code, x.sold), x.date + " 已售详情") : "";
      notes.push(`区位复核 · ${page}${sold}仅用于确认位置。成交价格取自有完整报价的成交列表，重复交易只计一次。${x.at} 核对。`);
    }
  }
  if (HomeMarket.saleChannels.filter(k => h[k]).length > 1) {
    notes.push("各来源可能包含同一笔成交，分别展示。笔数和价格均不合并。");
  }
  const quarter = quarterEvidence(h, links, row, countText);
  if (quarter) quotes.push(quarter);
  if (deal?.bands) {
    const target = h.saleBand ?? HomeMarket.areaBand(homeBudgetArea());
    const rows = deal.bands.map(b =>
      `<div${!rentMap() && b.band === target ? ' class="budgetBand"' : ""}>${row(
        HomeMarket.saleAreas[b.band] + countText(b.count, "笔"), fmt(b.value) + " 元/㎡")}</div>`).join("");
    const overall = h.overallDeal;
    const total = overall ? row("不限面积" + countText(overall.count, "笔"), fmt(overall.value) + " 元/㎡") : "";
    const hint = saleBand ? "地图只用所选面积的成交或挂牌。" : "可在小区列表选择「成交」，再按面积筛选地图。";
    quotes.push(`<details class="saleBands" data-market-panel="deals"><summary>经纪成交按面积分组 · ${deal.bands.length} 档</summary>
      ${rows}${total}<p>各档为成交单价中位数，含起始面积、不含上限。1–2 笔仅供个案参考。${hint}</p></details>`);
  }
  if (ask) {
    if (rentMap() || c.priceSource !== "ask") quotes.push(row(`在售挂牌 ${countText(ask.count)}`, fmt(ask.value) + " 元/㎡"));
    const sources = askSources(ask, links(offerLink(h), "幸福里"));
    if (ask.example) {
      quotes.push(askSampleCards(h, ask, links));
      if (ask.bands?.length) {
        const entries = ask.bands.map(group => {
          const label = HomeMarket.saleAreas[group.band] + " · " + countText(group.count);
          const heading = row(label, fmt(group.value) + " 元/㎡");
          return `<div class="askBand">${heading}${askSampleCards(h, group, links)}</div>`;
        });
        quotes.push(`<details class="saleBands askBands" data-market-panel="asks">
          <summary>按面积看出售挂牌 · ${ask.bands.length} 档</summary>
          <p>每档显示挂牌单价中位数和真实报价示例，两者可能不同。</p>
          ${entries.join("")}</details>`);
      }
    }
    const ref = ask.example ? "" : " · " + links(askLink(h), askExampleLabel(ask) + "挂牌示例");
    const period = ask.agency ? "挂牌标注日期 " + salePeriod(ask) : salePeriod(ask) + " 挂牌";
    if (ask.agency) {
      const nearby = ask.byStation || 0;
      const origin = [ask.agency > nearby && `小区在售列表 ${ask.agency - nearby} 条`,
        nearby && `地铁周边在售列表 ${nearby} 条`].filter(Boolean).join("、");
      notes.push(`我爱我家 · ${origin}。日期按页面标注，未确认首次上架时间。列表会更新，示例可能已撤下。` +
        (nearby ? "周边页已核对住宅原名、商圈、行政区和距检索站的直线距离。请按面积和总价查找。" : ""));
    }
    notes.push(`${sources}${ref} · ${period}，${rentObservation(ask)} 核对，面积中位数 ${ask.nbBoard ? "约" : ""}${ask.medianArea}㎡${ask.min === ask.max ? "" : "，范围 " + fmt(ask.min) + "–" + fmt(ask.max) + " 元/㎡"}。`);
  }
  let gap = "";
  const spread = HomeMarket.wideSpread(h, c.fangQuote?.p ?? c.fangQuote?.price);
  if (spread) {
    const { high, low, multiple } = spread;
    const areas = [deal && `成交平均 ${deal.meanArea}㎡`, contract && `签约平均 ${contract.meanArea}㎡`,
      centanet && `中原平均 ${centanet.meanArea}㎡`, ijSale && `我爱我家平均 ${ijSale.meanArea}㎡`,
      ask && `挂牌面积中位数 ${ask.nbBoard ? "约" : ""}${ask.medianArea}㎡`].filter(Boolean);
    gap = `<p class="marketGap">${high}${spread.kind ? "" : "单价"}约为${low}的 ${Number(multiple.toFixed(2))} 倍。${areas.length ? areas.join("，") + "。" : ""}楼栋、用途或日期可能不同，价差不代表议价空间。</p>`;
  }
  if (c.fangQuote?.p && !c.matchedItem) {
    const it = c.fangQuote;
    quotes.push(row("平台挂牌参考", fmt(it.p) + " 元/㎡"));
    notes.push(links(boardUrl(publicSampleRecord(it)?.slug), "房天下") + " · " + (publicSampleDate(it) || "未标日期") + " 的小区参考价。");
  }
  if (h.trend) {
    const t = h.trend;
    if (rentMap() || c.priceSource !== "trend") quotes.push(row(t.month + " 二手月均参考", fmt(t.value) + " 元/㎡"));
    quotes.push(priceTrend(t));
    notes.push(`${links(HomeMarket.trendUrl(t, h.code), "58 同城爱房")} · ${escapeHtml(t.zone)}「${escapeHtml(t.name)}」 · ${t.at} 核对。${t.month === t.at.slice(0, 7) ? "当月价格仍可能调整。" : ""}平台未披露月均价样本量，各月不计入成交或逐套挂牌。`);
  }
  if (h.board) {
    const ref = h.board;
    if (rentMap() || c.priceSource !== "board") quotes.push(row("住宅榜单参考", fmt(ref.value) + " 元/㎡"));
    notes.push(`${links(rankLink(h), rankName(ref))} · ${ref.date} 更新的第 ${ref.rank} 名，${ref.at} 核对。仅覆盖价格有变动的部分小区，排名会变化。平台未披露样本数量，未计入成交或逐套挂牌。`);
  }
  let lease = "";
  const rooms = sharedRoomDetails(h, links, row);
  if (rooms) {
    notes.push("单间按原名和单一地块核对。只含明确合租、核对前 " + (roomMap() && roomDays || 183) +
      " 天内标有日期的挂牌。不同房间合并统计，未用于整租、租售比或周边估算。" +
      (h.shared.anjuke ? "安居客用更新日，可能早已发布。" : "") +
      (h.shared.agency ? "我爱我家用发布日，链接指向地铁周边列表，请按小区名、房间和报价查找。" : ""));
  }
  if (!roomMap() && listedRent() && !leaseGroupInView(layouts?.[rentLayout])) {
    lease = `<div class="rentOffer">本小区暂无符合筛选条件的${rentCaption()}。</div>`;
  } else if (rent || layouts) {
    const chosen = !roomMap() && monthlyQuote(h);
    const primary = chosen ? rentLayout : rent ? "" : Object.keys(layouts)[0];
    const group = chosen ? rentalOffer(h) : primary ? layouts[primary] : rent;
    const variation = HomeMarket.quoteSpread(group, primary ? "layout" : "rent");
    if (rentMap() && !roomMap() && variation) {
      const unit = primary ? "元/月" : "元/㎡·月";
      quotes.push(`<p class="marketGap">${spreadHint(variation)}。本组范围 ${variation.min}–${variation.max} ${unit}。</p>`);
    }
    const showOffer = (x, caption = "") => {
      const destination = leaseDestination(x);
      const ordinal = destination && caption ? caption + " · " : "";
      const area = offerArea(x);
      const date = x.mandate ? leaseMandate(x) : x.date ? x.date + " " + HomeMarket.dateBasis(x) :
        x.source === "kfang" ? "整租详情已核对，未标上架日" :
        x.detailAt ? x.detailAt + " 核对房源页，未标上架日" : "未标日期，可能是旧挂牌";
      return `<div class="leaseExample">
        ${row(links(leaseLink(h, x), destination || caption || "原房源") + " · " + x.rooms + "室 " + area, "¥" + fmt(x.amount) + "/月")}
        <div class="leaseWhen">${ordinal}${leaseBrand(x)} · ${date}</div></div>`;
    };
    const examples = g => {
      const pair = g.count === 2 && g.high;
      const primary = showOffer(g.example, pair ? "第一套" : "");
      const rest = (g.low ? showOffer(g.low, "本组最低") : "") +
        (g.high ? showOffer(g.high, pair ? "第二套" : "本组最高") : "");
      const origins = UnitSites.leaseOrigins(h, g).map(proof =>
        `<p class="leaseOrigin">${escapeHtml(UnitSites.describeLease(proof))} ${links(proof.url, proof.label)}</p>`).join("");
      if (!pair) return primary + rest + origins;
      const note = g.min === g.max ? "两套月租相同" : `两套中位数 · ¥${fmt(g.value)}/月`;
      return `<div class="leasePair"><div class="leaseWhen">${note}</div>${primary}${rest}</div>${origins}`;
    };
    const sizes = g => {
      if (!g?.bands || activeRentalBand() >= 0) return "";
      const entries = g.bands.map(b => row(HomeMarket.saleAreas[b.band] + " " + countText(b.count),
        "¥" + fmt(b.value) + "/月")).join("");
      return `<details class="saleBands"><summary>按面积看月租</summary>${entries}
        <p>仅含标注面积的整租，按各档月租取中位数。含起始面积，不含上限。</p></details>`;
    };
    const label = (key, g) => RENT_LAYOUTS[key].short + rentalBandSuffix() + "整租 " + countText(g.count);
    const range = g => g.min === g.max ? "" : "，跨度 ¥" + fmt(g.min) + "–" + fmt(g.max);
    const monthly = chosen && group.min !== group.max ? "¥" + fmt(group.min) + "–" + fmt(group.max) + "/月" :
      chosen ? (group.count === 1 ? "单条报价" : "报价一致") : "¥" + fmt(group.value) + "/月";
    const main = primary ? row(label(primary, group), monthly) :
      row("整租挂牌 " + countText(rent.count), rent.value + " 元/㎡·月");
    const sizeNote = !primary && group.largeOnly ?
      `<p class="marketGap">折算只用了${group.count === 1 ? group.example.rooms + " 室" : "五室及以上"}的整租报价。小户型的实际月租可能相差很大。</p>` : "";
    const other = Object.entries(layouts || {}).map(([key, g]) => [key, leaseGroupInView(g)])
      .filter(([key, g]) => key !== primary && g)
      .map(([key, g]) => `<div class="leaseType">${row(label(key, g), "¥" + fmt(g.value) + "/月")}
        ${g.count > 1 ? `<div class="leaseWhen">${leaseAreaSummary(g)} · ${leaseDateLabel(g)}</div>` : ""}
        ${examples(g)}${sizes(g)}</div>`).join("");
    lease = `<div class="rentOffer">${main}
      ${group.count > 1 && HomeMarket.layoutAreas(group) ? `<div class="leaseWhen">${leaseAreaSummary(group)}</div>` : ""}
      ${sizeNote}${examples(group)}${sizes(group)}
      ${other ? " <details><summary>按户型看整套月租</summary>" + other + "</details>" : ""}</div>`;
    const note = HomeMarket.hasDates(group) ? leaseDateLabel(group) + "。" +
      (group.wuba ? "58 同城采用房源页标注的日期。" : "") +
      (HomeMarket.updatedCount(group) ? "更新日不代表首次上架时间。" : "") +
      (group.celine || group.istay ? "部分来源偏向中高端房源。" : "") : "未披露上架时间，不能据此判断当前是否可租。";
    const sources = group.shBoard ? shLeaseChannel : HomeMarket.hasDates(group) ? leaseSources(group) +
      (group.byStation ? `（其中地铁周边列表 ${group.byStation} 条）` : "") :
      group.kfang ? links(leaseLink(h, group.example), "看房网 · 住宅整租") : links(offerLink(h), "幸福里");
    const method = primary ? `${RENT_LAYOUTS[primary].short}${rentalBandSuffix()}取整套挂牌月租中位数${range(group)}。${rentalBandText() ? "含起始面积，不含上限。" : "面积可能不同。"}` :
      "整租单价取每条报价的月租除以面积后再取中位数。按面积折算时不限定户型。";
    if (group.shBoard) notes.push(`${sources} · ${rentObservation(group)} 核对。${shLeaseNotice}${method}`);
    else notes.push(`${sources} · ${rentObservation(group)} 核对挂牌。${note}${method}${datedFilter() ? "只用" : "同一指标优先用"}核对前 ${datedFilter() && leaseDays || 183} 天内有日期的报价，缺面积的报价只比较相同室数的月租。`);
    if (Object.values(layouts || {}).some(g => {
      const q = leaseGroupInView(g);
      return q?.low || q?.high && q.count > 2;
    })) {
      notes.push("本组最低、最高仅指本次纳入的同室数整租挂牌。请另行核实房源是否仍可租。");
    }
  }
  if (roomMap()) {
    const other = lease ? `<details class="rentalGuide" data-market-panel="whole"><summary>另看整租挂牌</summary>${lease}</details>` : "";
    lease = (rooms || (listedRent() ? '<div class="rentOffer">本小区暂无符合条件的单间挂牌。</div>' : "")) + other;
  } else if (rooms) lease += rooms;
  if (homeRentEstimate(h)) {
    const t = h.rentEstimate;
    if (t.samples) {
      const ratio = t.paired ? `其中 ${t.paired} 个小区同时有多条售房样本，用于计算租售比中位数` : "租售比沿用当地参考值";
      if (t.radius === 3) {
        notes.push(`无带面积的整租报价，近处多条挂牌不足。参考同区 3 公里内 ${t.samples} 个小区的 ${t.observations} 条有日期整租挂牌，最近约 ${lineDistance(t.nearest)}。按距离和各小区样本数加权，再结合租售比估算。`);
      } else notes.push(`无带面积的整租报价。按同区 2 公里内 ${t.samples} 个小区的整租单价和租售比估算，最近约 ${lineDistance(t.nearest)}。${ratio}。各参考小区至少 3 条整租样本。${t.undated ? "其中 " + t.undated + " 个小区的挂牌未标发布日期。" : ""}`);
    }
    if (t.districtRent) {
      const ref = rentReportFor(monthlyRentReports, c.dist);
      const origin = ref ? links(ref.url, `${monthlyRentReports.source} · ${ref.period} ${escapeHtml(ref.label)}`) : "区级月报";
      notes.push(`${t.samples ? "" : "周边可比整租不足。"}将 ${origin} 住宅均租（${t.districtRent} 元/㎡·月）与租售比推算的单价取几何平均${t.samples ? "，再结合周边整租挂牌" : ""}。该估算不计入本小区样本。`);
    }
  }
  const past = h.saleGuide;
  const saleHistory = past ? `<details class="rentalGuide resaleHistory" data-market-panel="resale">
    <summary>2021 年二手住房参考价 · ${escapeHtml(past.street)}街道</summary>
    ${row("历史参考", fmt(past.value) + " 元/㎡")}
    <p>${links(HomeMarket.saleEdition.notice, "深圳市住建局")} · ${HomeMarket.saleEdition.published} 公布。
    ${links(resaleGuideUrl(h), "查看原表")} · 第 ${past.page} 页，序号 ${past.number}。按同区同名匹配，仅供历史对照，未计入成交、挂牌或估算。</p>
  </details>` : "";
  const history = rentalGuide(h);
  const rentHistory = history ? `<details class="rentalGuide" data-market-panel="rent"${rentMap() && !h.rent && !h.layouts && !(roomMap() && h.shared) ? " open" : ""}>
    <summary>${history.year} 年官方参考租金 · ${escapeHtml(guide.street)}</summary>
    ${history.rates.map(t => row(t.label, fmt(t.value) + " 元/㎡·月")).join("")}
    <p>${links(history.url, history.publisher)} · 第 ${guide.page} 页。${history.note}仅供历史对照，不参与估租。</p>
  </details>` : "";
  let special = rentMap() ? rentHistory + saleHistory : saleHistory + rentHistory;
  if (ijRents) {
    const groups = ijRents.map(g => `<div class="leaseType${c.signedLayout === g.rooms ? " signedFocus" : ""}">${row(links(HomeMarket.agencyLink(h, g), g.rooms + " 室") + " " + countText(g.count, "笔"), fmt(g.value) + " 元/月")}
      <div class="leaseWhen">${salePeriod(g)} · 平均 ${g.meanArea}㎡<br>${escapeHtml(g.name)} · ${g.at} 核对</div></div>`).join("");
    special += `<details class="rentalGuide signedRent" data-market-panel="signed"${rentMap() && !h.rent && !h.layouts && !roomMap() ? " open" : ""}>
      <summary>我爱我家租赁签约 · 租法未注明</summary>
      <p>按室数列出签约月租中位数。页面未区分整租与合租，未用于地图填色、估租或挂牌筛选。样本少时请谨慎比较。</p>
      ${groups}<p>来自公开成交列表的检索记录，点室数查看对应列表。页面顺序和显示内容可能变化。</p>
    </details>`;
  }
  if (h.program) {
    const p = h.program;
    const source = p.operation ?
      `${links(p.url, "季度报告")} · 仅含项目内的专项住房，非对外招租报价。` :
      p.kind === "安居房项目" || p.kind === "保障房计划" ?
      `${links(p.url, "历史项目表")} · 只说明当年项目情况。` :
      `只适用于公告中的批次和对象。申请条件、房源及期限请查${links(p.url, "官方公告")}。`;
    special += `<div class="restrictedOffer"><strong>${escapeHtml(p.kind)} · ${p.date} 披露</strong>
      ${p.operation ? `<p>${escapeHtml(HomeMarket.operationText(p.operation))}</p>` : ""}
      <p>${escapeHtml(p.note)}</p><p>${source}未计入市场价。</p></div>`;
  }
  if (h.partSales) {
    const u = h.usage;
    const figures = h.partSales.map(t => row(`${escapeHtml(t.name)} ${countText(t.count, "笔")}<br><small>平均 ${t.meanArea}㎡ · ${t.channels} 个渠道</small>`, fmt(t.value) + " 元/㎡")).join("");
    special += `<div class="restrictedOffer partSales"><strong>分期成交 · 单价中位数</strong>
      <p>${escapeHtml(u.note)} ${links(u.url, escapeHtml(u.source))}</p>${figures}
      <p>${links(openSalesLink, "open深楼市（星房谈）")} · ${h.period.start} 至 ${h.period.last}。按来源原名分列，少于 3 笔仅供个案参考。记录未必对应当前轮廓内的楼栋，不合并为小区均价。</p></div>`;
    if (h.unphased) {
      const examples = h.unphased.map(q => `<p>${escapeHtml(unphasedText(q))}
        ${links(askLink({ code: h.code, ask: q }), "查原挂牌")}</p>`).join("");
      special += `<details class="restrictedOffer unphased" data-market-panel="unphased">
        <summary>待核分期的出售挂牌 · ${h.unphased.length} 条示例</summary>
        <p>平台使用项目总名，未逐套确认分期和登记用途。以下挂牌仅供核实，不计入地块售价、估价或买租对照。</p>
        ${examples}</details>`;
    }
  } else if (h.usage) {
    const u = h.usage;
    special += `<div class="restrictedOffer usageNote"><strong>${escapeHtml(u.kind)} · ${links(u.url, escapeHtml(u.source))}</strong>
      <p>${escapeHtml(u.note)}${u.location ? " " + links(u.location, "园区门牌核对") : ""}</p><p>仅展示已核到的价格，不按普通住宅推算月供或补齐缺失报价。</p></div>`;
  }
  if (h.village) {
    const v = h.village;
    const figures = v.values.map((amount, i) => amount ? row(villageTypes[i], "¥" + fmt(amount) + "/月") : "").join("");
    special += `<details class="restrictedOffer"${!h.rent && !h.layouts && !(roomMap() && h.shared) ? " open" : ""}>
      <summary>2022 年城中村参考月租</summary>${figures}
      <p>${links(villageLink, "深圳住建局")} · ${escapeHtml(v.street)}，第 ${v.page} 页。按户型统计的空房含税月租，总价仅供历史对照，不参与估价。</p></details>`;
  }
  if (!notes.length && !special && !lease && !h.pastTrend) return notice + related;
  const current = quotes.join("");
  const section = homeSections.get(c.osmId);
  const alias = [...new Set([h.offerName, deal?.name, contract?.name, centanet?.name]
    .filter(n => n && n !== h.numberName && normalizeCommName(n) !== h.norm))].join("、");
  if (section?.name === c.name) {
    const review = c.name === section.base + "小区" ? "已按地址核对小区全名" :
      section.name.endsWith("期") ? "已按位置和备案资料核对分期" : "已按位置核对分区，南北区分别统计";
    notes.push(`地块原名“${escapeHtml(section.base)}”，${links("https://github.com/heroliss/china-house-price-map/blob/main/scripts/lib/shenzhen-aliases.json", review)}。`);
  }
  if (h.numberName) notes.push(`来源原名“${escapeHtml(h.numberName)}”。分期、分区或院号写法不同，已核对同区唯一地块。`);
  if (alias) notes.push(`来源名称“${escapeHtml(alias)}” · ${links("https://github.com/heroliss/china-house-price-map/blob/main/scripts/lib/shenzhen-aliases.json", "查看别名核对依据")}`);
  const address = (ijSale || ijRents?.[0])?.name;
  if (address && address !== h.numberName && normalizeCommName(address) !== h.norm) {
    notes.push(`我爱我家使用含街道的名称“${escapeHtml(address)}”，${links("https://github.com/heroliss/china-house-price-map/blob/main/scripts/lib/agency-addresses.json", "查看地址核对依据")}。`);
  }
  const groups = [rent, ...Object.values(layouts || {})];
  const indexed = [(ask?.fang || groups.some(t => t?.fang)) && "房天下", groups.some(t => t?.anjuke) && "安居客",
    groups.some(t => t?.wuba) && "58 同城"].filter(Boolean);
  if (indexed.length) notes.push(indexed.join("、") + "的逐套报价来自公开网页检索记录。链接可能失效或返回列表，核对日不代表当天仍在售或在租。");
  if (groups.some(t => t?.agency)) {
    const byStation = groups.some(g => g?.byStation || (g?.agency && g.byStation === undefined &&
      [g, ...g.bands || []].some(b => [b.example, b.low, b.high].some(x => x?.source === "agency" && x.id.startsWith("subway/")))));
    notes.push("我爱我家整租取挂牌发布日。链接内容随平台更新，房源可能已撤下。" +
      (byStation ? "地铁周边出租页会列出多个小区，已按小区原名、站名和距离核对。请按示例中的室数、面积和月租查找。" +
        (h.code === "bj" ? "北京未标到站距离的房源还须核对商圈和行政区，且小区代表点距检索站不超过 1.2 公里。" : "") : ""));
  }
  if (deal || contract || centanet || ijSale || ask || rent || layouts) {
    notes.push("按同区名称或已核实的别名匹配。多条取中位数，少于 3 条只作个案参考。" +
      (ask || rent || layouts ? "挂牌可能已撤下，实际签约价可能不同。" : ""));
  }
  const prior = h.pastTrend;
  const archive = !prior ? "" : `<div class="priorTrend">
    ${row("历史月均 · " + prior.month, fmt(prior.value) + " 元/㎡")}
    <p>${links(HomeMarket.trendUrl(prior, h.code), "58 同城爱房")} · ${escapeHtml(prior.name)} · ${escapeHtml(prior.address)}。
    ${prior.at} 核对，月表截至 ${prior.month}，平台未披露样本量。仅作历史对照，不计入当前报价或估算。</p>
    ${priceTrend(prior)}
  </div>`;
  const proof = UnitSites.example(h);
  const site = proof ? `<div class="priceNotice"><b>单套归属</b> ${escapeHtml(UnitSites.describe(proof))}
    ${links(proof.url, proof.label)}</div>` : "";
  return `<section class="homeEvidence" aria-label="小区样本与来源">
    ${rentMap() ? lease + current + gap : current + gap + lease}
    ${site}${notice}${special}${archive}${related}
    ${notes.length ? `<details><summary>${!current && !lease && !special && h.rentEstimate ? "估租依据" : "样本日期与来源"}</summary>${notes.map(t => "<p>" + t + "</p>").join("")}</details>` : ""}</section>`;
}
