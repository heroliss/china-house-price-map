// Actual, separately attributed observations near the selected parcel.
// Opening a comparison preserves the original map, its filters and position.
function nearbyMapLink(item, region, tab) {
  const { home, source, lon, lat } = item;
  const url = new URL(location.href);
  url.search = "";
  url.hash = "";
  const q = url.searchParams;
  q.set("province", region.province);
  q.set("region", region.city + "|" + region.name);
  q.set("osm", home.ids[0]);
  setLinkPosition(url, lon, lat, 1320);
  const lease = source === "layout";
  q.set("metric", lease ? "estRent" : "resale");
  const scope = activeSampleScope();
  const retain = tab === "all" && (pairedView() || activeSaleBand() >= 0 || scope === "deals3" || scope === "observed3");
  const repeated = ["observed3", "verified3", "deals3"].includes(scope);
  const channel = (source === "ask" ? "verified" : "deals") + (repeated ? "3" : "");
  q.set("evidence", lease ? scope === "layout3" || scope === "multi" ? "layout3" : "layout" : retain ? scope : channel);
  if (quarterActive() && HomeMarket.isDeal(source)) q.set("quarter", HomeMarket.saleQuarter.key);
  if (!lease && activeSaleBand() >= 0) q.set("saleBand", String(activeSaleBand()));
  if (offerDays() && (lease || source === "ask")) q.set("days", String(offerDays()));
  if (lease) {
    q.set("layout", rentLayout);
    if (!roomMap()) q.set("dated", "1");
    if (activeRentalBand() >= 0) q.set("rentBand", activeRentalBand());
  }
  return url.href;
}

function nearbyHomeRow(item, region, tab) {
  const { home, source, group, km } = item;
  const lease = source === "layout";
  const sale = { market: home, priceSource: source };
  const type = roomMap() ? "合租单间" : lease ? "整租" : source === "ask" ? "挂牌" : source === "contract" ? "签约" : "成交";
  const amount = fmt(group.value) + (lease ? " 元/月" : " 元/㎡");
  const count = group.count + (HomeMarket.isDeal(source) ? " 笔" : " 条");
  const label = lease ? leaseBrand(group.example) : priceChannel(sale);
  const date = lease ? leaseDateLabel(group) : saleDate(sale);
  const areas = roomMap() ? "示例为" + group.example.room : lease ? leaseAreaSummary(group) : group.meanArea ? "平均 " + group.meanArea + "㎡" :
    group.medianArea ? "中位 " + group.medianArea + "㎡" : "";
  const link = lease ? leaseLink(home, group.example) : priceLink(sale);
  const name = escapeHtml(home.name);
  return `<li>
    <a class="nearHomeLink" href="${escapeHtml(nearbyMapLink(item, region, tab))}" target="_blank" rel="noopener noreferrer"
       aria-label="打开${name}的${type}样本地图（新标签页）">
      <strong>${name} ↗</strong><b>${amount}</b>
    </a>
    <div class="nearHomeMeta">${lineDistance(Math.round(km * 1000))} · ${type} ${count}${areas ? " · " + areas : ""}</div>
    ${pairedView() && home.rent ? `<div class="nearHomeMeta">整租挂牌 ${home.rent.count} 条 · ¥${home.rent.value} /㎡·月</div>` : ""}
    <div class="nearHomeProof">${escapeHtml(date)} <a target="_blank" rel="noopener noreferrer"
      href="${escapeHtml(link)}" aria-label="${name}的${escapeHtml(label)}来源">${escapeHtml(label)} ↗</a></div>
  </li>`;
}

// The DOM only contains one page. Keep the other verified records outside
// the markup, scoped to the selected polygon and current filters.
const nearHomeModels = new WeakMap();
const nearPageSize = 3;
function nearPricePanel(list, model) {
  if (model.room) return "";
  const kind = list[0].source;
  const source = HomeMarket.isDeal(kind) ? HomeMarket.dealKey(model.home) : kind;
  const group = model.lease ? model.monthly : model.home?.[source];
  const range = HomeMarket.nearPriceRange(list, group?.count >= model.minimum ? { source, group } : null);
  if (!range) return "";
  const { low, median, high, comparison, count } = range;
  const caption = model.lease ? "同室数整租 · 元/月" : range.type === "deal" ? "成交单价 · 元/㎡" : "出售挂牌 · 元/㎡";
  const data = [low, median, high].map((value, i) =>
    `<span>${["下四分位", "中位数", "上四分位"][i]}<b>${value.toLocaleString("zh-CN")}</b></span>`).join("");
  let rank = "";
  if (comparison) {
    const { lower, equal, local } = comparison;
    const higher = count - lower - equal;
    const note = [lower && lower + " 个更低", equal && equal + " 个相同", higher && higher + " 个更高"].filter(Boolean);
    const type = model.lease ? "整租" : range.type === "deal" ? "成交" : "挂牌";
    rank = `<div class="nearPriceCompare">本小区${type} ${fmt(local)}${group.count === 1 ? "（单条）" : ""} · 附近 ${note.join("、")}</div>`;
  }
  return `<div class="nearRange">
    <div><strong>${caption}</strong><span>${count} 个小区</span></div>
    <div class="nearPercentiles" title="按小区价格从低到高排列，每个小区计一次。左右两列是第 25 和第 75 百分位。">${data}</div>
    ${rank}
  </div>`;
}

function connectNearHomes(panel, previous, comp) {
  const model = nearHomeModels.get(comp);
  if (!model) return;
  const saved = previous?._nearView;
  const view = panel._nearView = saved?.key === model.key ? { ...saved } : { key: model.key, tab: "all", order: "sample", page: 0 };
  if (!model.series[view.tab]) view.tab = "all";
  const sort = panel.querySelector(".nearSort"), pager = panel.querySelector(".nearPages");
  const tabs = panel.querySelector(".nearTabs");
  sort.value = view.order;
  function paint() {
    const items = model.series[view.tab];
    const rows = view.order === "sample" ? items : items.slice().sort((a, b) => {
      const price = a.group.value - b.group.value;
      return (view.order === "low" ? price : view.order === "high" ? -price : 0) ||
        a.km - b.km || a.home.ids[0] - b.home.ids[0];
    });
    const pages = Math.ceil(rows.length / nearPageSize);
    view.page = Math.max(0, Math.min(pages - 1, view.page));
    const start = view.page * nearPageSize, page = rows.slice(start, start + nearPageSize);
    for (const el of tabs.children) el.setAttribute("aria-pressed", String(el.dataset.nearTab === view.tab));
    panel.querySelector(".nearSummary").innerHTML = nearPricePanel(rows, model);
    panel.querySelector("ul").innerHTML = page.map(item => nearbyHomeRow(item, model.region, view.tab)).join("");
    pager.hidden = pages <= 1;
    pager.firstElementChild.disabled = view.page === 0;
    pager.lastElementChild.disabled = view.page === pages - 1;
    pager.querySelector("span").textContent = `${start + 1}–${start + page.length} / ${rows.length}${rows.length === 1 ? " 个小区" : ""}`;
    panel.querySelector(".nearShowing").textContent = `同区 2 公里内 · ${rows.length} 个`;
  }
  tabs.onclick = event => {
    const tab = event.target.closest("[data-near-tab]")?.dataset.nearTab;
    if (!tab || !Object.hasOwn(model.series, tab)) return;
    view.tab = tab;
    view.page = 0;
    paint();
  };
  sort.onchange = () => {
    view.order = sort.value;
    view.page = 0;
    paint();
  };
  pager.onclick = event => {
    const button = event.target.closest("button");
    if (!button || button.disabled) return;
    view.page += Number(button.dataset.move);
    paint();
    if (button.disabled) pager.querySelector("button:not(:disabled)")?.focus({ preventScroll: true });
  };
  paint();
}

function comparableHomesHtml(comp) {
  if (!comp?.dist?.sk || !comp.osmId || !comp.center || !sampleMetric() || comp.publicRef ||
      comp.noEstimate || HomeMarket.villaHome(comp.market, comp.name) || comp.market?.usage ||
      comp.market?.program || comp.market?.village || HomeMarket.noEstimate(comp.name)) return "";
  const region = comp.dist, candidates = nearbyByDistrict.get(region.sk);
  if (!candidates?.length) return "";
  const selected = { sk: region.sk, id: comp.osmId, norm: normalizeCommName(comp.name) };
  const lease = rentMap(), room = roomMap(), scope = activeSampleScope();
  const peers = quarterActive() || offerDays() || activeSaleBand() >= 0 ? candidates.map(t => ({ ...t, home: offersInView(t.home) })) : candidates;
  const rows = HomeMarket.nearHomes(peers, selected, t => haversineKm(...comp.center, t.lon, t.lat),
    lease ? rentLayout : "", scope, activeRentalBand(), Infinity);
  if (!rows.length) return "";
  const series = HomeMarket.nearHomeSeries(rows, scope);
  const request = room ? "合租单间" : pairedView() ? "买租样本" : lease ? RENT_LAYOUTS[rentLayout].short + rentalBandSuffix() + "整租" :
    series.deals ? "成交与挂牌" : rows[0].source === "ask" ? "挂牌" : "成交";
  const sample = lease ? rentalOffer(comp.market) : comp.isMatched;
  const key = [comp.osmId, sampleMetric(), sampleViewKey(), rentLayout, activeHomeBand(), offerDays()].join("/");
  const monthly = lease && monthlyQuote(comp.market) && HomeMarket.hasDates(sample) ? sample : null;
  nearHomeModels.set(comp, { key, lease, room, region, series, monthly, home: comp.market,
    minimum: ["multi", "layout3", "deals3", "verified3", "observed3", "paired3"].includes(scope) ? 3 : 1 });
  const text = room ? "合租挂牌会注明房间，主次卧价格可能不同。" : pairedView() ? "整租与买卖记录可能不是同一套。" :
    lease ? "只列有日期的同室数整租，面积和装修可能不同。" :
    (quarterActive() ? "成交仅含" + quarterLabel() + "。" : "") + (saleBandText() ? "只列" + saleBandText() + "。" : "") + (series.deals ? "综合每个小区选一组，成交与挂牌可能覆盖同一小区。" : "");
  const tabs = series.deals ? [["all", "综合"], ["deals", "成交"], ["offers", "挂牌"]].map(([tab, label]) =>
    `<button type="button" data-near-tab="${tab}">${label} ${series[tab].length}</button>`).join("") : "";
  return `<details class="nearHomes" data-home-id="${comp.osmId}"${sample ? "" : " open"}>
    <summary>附近${request} <small>${rows.length} 个小区</small></summary>
    <div class="nearTabs" role="group" aria-label="附近小区价格类型"${tabs ? "" : " hidden"}>${tabs}</div>
    <div class="nearTools"><span class="nearShowing"></span>
      <select class="nearSort" aria-label="附近小区排序"${rows.length < 2 ? " hidden" : ""}>
        <option value="sample">样本优先</option><option value="distance">距离最近</option>
        <option value="low">${lease ? "月租" : "单价"}从低到高</option><option value="high">${lease ? "月租" : "单价"}从高到低</option>
      </select>
    </div>
    <div class="nearSummary"></div>
    <ul></ul>
    <div class="nearPages" hidden>
      <button type="button" data-move="-1" class="miniBtn" aria-label="附近小区上一页">上一页</button>
      <span role="status"></span>
      <button type="button" data-move="1" class="miniBtn" aria-label="附近小区下一页">下一页</button>
    </div>
    <p>按直线距离找小区。样本优先时，先列至少 3 条的。${text}${offerDays() ? "挂牌限核对前 " + offerDays() + " 天。" : ""}每小区取中位数，仅供对照。</p>
  </details>`;
}
