// Actual, separately attributed observations near the selected parcel.
// Opening a comparison preserves the original map, its filters and position.
function nearbyMapLink(item, region) {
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
  q.set("evidence", lease ? "layout" : pairedView() ? activeSampleScope() : source === "ask" ? "verified" : "deals");
  if (!lease && activeSaleBand() >= 0) {
    q.set("evidence", activeSampleScope());
    q.set("saleBand", String(activeSaleBand()));
  }
  if (offerDays() && (lease || source === "ask")) q.set("days", String(offerDays()));
  if (lease) {
    q.set("layout", rentLayout);
    if (!roomMap()) q.set("dated", "1");
    if (activeRentalBand() >= 0) q.set("rentBand", activeRentalBand());
  }
  return url.href;
}

function nearbyHomeRow(item, region) {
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
    <a class="nearHomeLink" href="${escapeHtml(nearbyMapLink(item, region))}" target="_blank" rel="noopener noreferrer"
       aria-label="打开${name}的${type}样本地图（新标签页）">
      <strong>${name} ↗</strong><b>${amount}</b>
    </a>
    <div class="nearHomeMeta">${lineDistance(Math.round(km * 1000))} · ${type} ${count}${areas ? " · " + areas : ""}</div>
    ${pairedView() && home.rent ? `<div class="nearHomeMeta">整租挂牌 ${home.rent.count} 条 · ¥${home.rent.value} /㎡·月</div>` : ""}
    <div class="nearHomeProof">${escapeHtml(date)} <a target="_blank" rel="noopener noreferrer"
      href="${escapeHtml(link)}" aria-label="${name}的${escapeHtml(label)}来源">${escapeHtml(label)} ↗</a></div>
  </li>`;
}

function comparableHomesHtml(comp) {
  if (!comp?.dist?.sk || !comp.osmId || !comp.center || !sampleMetric() || comp.publicRef ||
      comp.noEstimate || comp.market?.usage || comp.market?.program || comp.market?.village || HomeMarket.noEstimate(comp.name)) return "";
  const region = comp.dist;
  const candidates = nearbyByDistrict.get(region.sk);
  if (!candidates?.length) return "";
  const selected = { sk: region.sk, id: comp.osmId, norm: normalizeCommName(comp.name) };
  const lease = rentMap();
  const scope = activeSampleScope();
  const peers = offerDays() || activeSaleBand() >= 0 ? candidates.map(t => ({ ...t, home: offersInView(t.home) })) : candidates;
  const rows = HomeMarket.nearHomes(peers, selected, t => haversineKm(...comp.center, t.lon, t.lat),
    lease ? rentLayout : "", scope, activeRentalBand());
  if (!rows.length) return "";
  const request = roomMap() ? "合租单间" : pairedView() ? "买租样本" : lease ? RENT_LAYOUTS[rentLayout].short + rentalBandSuffix() + "整租" :
    rows.every(t => t.source === "ask") ? "挂牌" : rows.some(t => t.source === "ask") ? "成交与挂牌" : "成交";
  const text = roomMap() ? "只看有日期的合租挂牌，主次卧可能不同。" : pairedView() ? "整租挂牌均有日期和面积，可能与买卖记录不是同一套。" : lease ? "整套挂牌均有日期，按原价对照。" :
    saleBandText() ? "仅对照" + saleBandText() + "的" + request + "。" :
    request === "挂牌" ? "只列有日期的挂牌。" : request === "成交" ? "仅供核对成交。" : "同等条件下优先成交。";
  const sample = lease ? rentalOffer(comp.market) : comp.isMatched;
  return `<details class="nearHomes" data-home-id="${comp.osmId}"${sample ? "" : " open"}>
    <summary>附近${request} <small>${rows.length} 个小区</small></summary>
    <p>同区直线 2 公里内，优先列出至少 3 条记录的小区。${text}${offerDays() ? "限核对前 " + offerDays() + " 天。" : ""}多条取中位数。</p>
    <ul>${rows.map(t => nearbyHomeRow(t, region)).join("")}</ul>
    <p>仅供对照，不计入本小区样本。点名称另开地图。</p>
  </details>`;
}
