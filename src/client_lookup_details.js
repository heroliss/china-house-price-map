// Only actual, dated observations enter this reader. The map, price model
// and search index never receive name-only records from the reader.
const bookTags = { deal: "成交", ask: "出售挂牌", rent: "整租", signed: "租赁签约" };
const bookKinds = ["all", ...Object.keys(bookTags), "both"];
const bookLocation = h => h.ids ? "有地图轮廓" : "仅有名称";
const bookKey = h => h.sk + "|" + h.name;
function bookRecord(h) {
  if (!h || h.usage || h.village || h.program || HomeMarket.noEstimate(h.name)) return null;
  const rent = HomeMarket.hasDates(h.rent) ? h.rent : null;
  const layouts = Object.values(h.layouts || {}).filter(g => HomeMarket.hasDates(g));
  const signed = h.ijRents || [];
  const source = HomeMarket.dealKey(h);
  if (!source && !h.qDeal && !h.ask && !rent && !layouts.length && !signed.length) return null;
  const names = [...new Set([h.name, h.offerName, h.deal?.name, h.qDeal?.name, h.contract?.name,
    h.centanet?.name, h.ijSale?.name, ...signed.map(t => t.name)].filter(Boolean))];
  const district = h.sk.split("|")[1];
  const terms = names.map(n => normalizeCommName(n));
  return { h, source, district, rent, layouts, signed, names, terms, key: bookKey(h) };
}

function bookMatch(record, filter) {
  const { district, terms } = record;
  const { kind, rooms, restricted, term, area, location, days, minimum = 1 } = filter;
  if (area && area !== district || location === "map" && !record.h.ids || location === "extra" && record.h.ids) return null;
  const qualified = [district + "区", district + "县", district + "镇", district + "街道"]
    .find(prefix => term.startsWith(prefix));
  const target = terms.includes(filter.fullTerm) ? filter.fullTerm : terms.includes(term) ? term :
    qualified ? term.slice(qualified.length) : term;
  const exact = target && terms.includes(target);
  const prefix = !target || exact || terms.some(n => n.startsWith(target));
  if (!prefix && !terms.some(n => n.includes(target)) && !district.includes(target)) return null;
  if (days && (kind === "ask" || kind === "rent")) {
    const view = HomeMarket.forWindow(record.h, days, kind);
    if (kind === "ask" ? !view.ask : !view.rent && !view.layouts) return null;
    record = { ...record, h: view, rent: view.rent, layouts: Object.values(view.layouts || {}).filter(HomeMarket.hasDates) };
  }
  const { h, rent, layouts, signed } = record;
  // A later quarterly release may contain the only known sale. Label it
  // explicitly instead of hiding it under “成交不限时段”.
  const quarterly = restricted || !record.source && !!h.qDeal;
  const home = quarterly ? HomeMarket.forSaleQuarter(h) : h;
  const source = quarterly ? HomeMarket.dealKey(home) : record.source;
  const deal = home[source];
  const whole = rooms && kind === "rent" ? layouts.find(g => g.example.rooms === rooms) : rent;
  const contracts = kind === "signed" ? signed.filter(g => (!rooms || g.rooms === rooms) && g.count >= minimum) : signed;
  // Comparing a monthly total with a square-metre rate gives a meaningless
  // ranking. In the rent tab the selector always fixes one unit and layout.
  const lease = whole || (kind !== "rent" && layouts[0]);
  const both = !!(deal || h.ask) && !!lease;
  if (kind === "deal" && !deal || kind === "ask" && !h.ask || kind === "rent" && !lease ||
      kind === "signed" && !contracts.length || kind === "both" && !both) return null;
  const primary = kind === "all" || kind === "both" ?
    (deal ? "deal" : h.ask ? "ask" : lease ? "rent" : "signed") : kind;
  const group = primary === "deal" ? deal : primary === "ask" ? h.ask : primary === "signed" ?
    contracts.reduce((a, b) => b.count > a.count ? b : a) : lease;
  if (group.count < minimum) return null;
  const monthly = primary === "rent" && group !== rent || primary === "signed";
  const unit = monthly ? "元/月" : primary === "rent" ? "元/㎡·月" : "元/㎡";
  const label = primary === "deal" && quarterly ? HomeMarket.saleQuarter.label + "成交" :
    primary === "signed" ? group.rooms + " 室签约" :
    monthly ? group.example.rooms + " 室整租" : bookTags[primary];
  return { record, home, source, primary, group, unit, label, both, contracts, filter, quarterly,
    relevance: exact ? 2 : prefix ? 1 : 0 };
}

function bookSort(a, b, order) {
  const difference = a.group.value - b.group.value;
  return (order === "strength" ? b.relevance - a.relevance : 0) ||
    (order === "low" ? difference : order === "high" ? -difference : order === "name" ? 0 :
      (a.filter.kind === "all" ? Number(b.both) - Number(a.both) : 0) || b.group.count - a.group.count) ||
    a.record.h.name.localeCompare(b.record.h.name, "zh-CN") || a.record.key.localeCompare(b.record.key);
}

// Specific hyperlinks are reconstructed by the same source functions as
// the detail panel. No network address from a data file is used as markup.
function bookMapUrl(row) {
  const { home, primary } = row;
  const q4 = primary === "deal" && row.quarterly;
  const h = q4 ? HomeMarket.forSaleQuarter(home) : home;
  const signed = primary === "signed";
  if (!h.center || (primary === "rent" ? h.ids?.length !== 1 : !HomeMarket.canLocate(h, signed ? "signed" : "market"))) return "";
  const url = new URL(location.pathname, location.origin);
  const [lon, lat] = wgs84ToGcj02Coord(h.center[0] / 1e5, h.center[1] / 1e5);
  setLinkPosition(url, lon, lat, 1350);
  const q = url.searchParams;
  q.set("region", h.sk);
  const region = cityForSearch(h.sk.split("|")[0]);
  if (region?.province) q.set("province", region.province);
  q.set("osm", h.ids[0]);
  if (row.filter.days) q.set("days", row.filter.days);
  if (signed || primary === "rent") {
    q.set("metric", "estRent");
    if (signed) {
      q.set("signed", "1");
      q.set("signedRooms", row.group.rooms);
    } else {
      q.set("dated", "1");
      if (row.group === row.record.rent) q.set("evidence", "direct");
      else {
        q.set("evidence", "layout");
        q.set("layout", HomeMarket.layoutKeys[row.group.example.rooms - 1]);
      }
    }
  } else {
    q.set("metric", "resale");
    q.set("evidence", primary === "ask" ? "verified" : "deals");
    if (q4) q.set("quarter", HomeMarket.saleQuarter.key);
  }
  return url.href;
}

function bookLinks(row) {
  const { h } = row.record;
  const url = new URL(location.pathname, location.origin);
  const q = url.searchParams;
  q.set("lookup", h.code);
  q.set("district", row.record.district);
  q.set("project", h.name);
  if (row.filter.kind !== "all") q.set("kind", row.filter.kind);
  if (row.filter.restricted) q.set("quarter", HomeMarket.saleQuarter.key);
  if (row.filter.rooms) q.set("rooms", row.filter.rooms);
  if (row.filter.days) q.set("days", row.filter.days);
  if (row.filter.minimum === 3) q.set("min", 3);
  return url.href;
}

function bookEvidence(row, full = true) {
  const items = [];
  const { home, record, source, filter } = row, { h } = record;
  const { kind, rooms } = filter;
  const include = group => full || kind === "all" || kind === group ||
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
    if (!row.quarterly && (full || kind === "all") &&
        (h.qDeal && h.qPeriod || HomeMarket.saleChannels.some(k => h[k]?.quarter))) sales(HomeMarket.forSaleQuarter(h), true);
  }
  if (include("ask") && h.ask) {
    const g = h.ask, x = g.example;
    const sample = x && (x.rooms + " 室 · " + x.area + "㎡ · " + fmt(x.amount) + " 元/㎡" +
      (x.total ? " · " + fmt(x.total) + " 万元" : "") + " · " + x.date + " " + askDateBasis(g));
    items.push({ key: "ask", group: g, caption: "出售挂牌", unit: "元/㎡", count: "套",
      channel: askSources(g), when: salePeriod(g), first: g.first, last: g.last, url: askLink(h),
      example: sample, exampleName: askExampleLabel(g), note: h.offerName || "", more: g.source === "kfang" ? [askDetailLink(h)] : [] });
  }
  if (include("rent")) {
    const group = record.rent, layouts = record.layouts;
    const groups = rooms && kind === "rent" ? layouts.filter(t => t.example.rooms === rooms) :
      kind === "rent" && !full ? [group] : [group, ...layouts];
    for (const g of groups) {
      if (!g) continue;
      const x = g.example;
      items.push({ key: "rent", group: g, caption: g === group ? "整租单价" : x.rooms + " 室整租",
        unit: g === group ? "元/㎡·月" : "元/月", count: "套", channel: leaseSources(g),
        when: leaseDateLabel(g), first: g.first, last: g.last, url: leaseLink(h, x), exampleName: leaseBrand(x),
        example: x.rooms + " 室" + (x.area ? " · " + x.area + "㎡" : "") + " · " + fmt(x.amount) + " 元/月 · " +
          x.date + " " + HomeMarket.dateBasis(x), note: h.offerName || "" });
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

function bookSheet(row) {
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
  const warning = h.ids ? (map ? "" : "该小区有轮廓，但没有可直接跳转的唯一位置。") :
    "尚未核定地图位置。按来源原名列出，不用于填色、距离或周边估算。";
  const note = names.slice(1).join("、");
  const range = row.filter.days ? "近 " + row.filter.days + " 天" + bookTags[row.primary] + "，按小区核对日回溯。" : "";
  return `<div class="bookHeading">
    <div><span>${esc(h.sk.replace("|", " · "))}</span><span class="bookPill ${h.ids ? "located" : ""}">${bookLocation(h)}</span></div>
    <h3 tabindex="-1">${esc(h.name)}</h3>
    ${note ? "<p>来源原名 · " + esc(note) + "</p>" : ""}
    <div class="bookActions">${link(map, "地图查看", "bookLocate")}<button class="linkBtn" type="button" data-book-copy>分享查价</button></div>
    ${range || warning ? "<p>" + range + warning + "</p>" : ""}
    </div>
    <div class="bookCards">${groups.map((t, i) => {
      const g = t.group, chosen = g === row.group;
      const sample = t.example ? "示例 · " + t.exampleName : t.channel;
      const links = [link(t.url, sample), ...(t.more || []).map((s, i) => link(s, t.key === "ask" ? "补充信息" : "签约页 " + (i + 2))),
        link(t.scope, "统计口径")].filter(Boolean);
      const heading = i === divider ? '<p class="bookAside">其他口径 · 不计入当前结果或导出</p>' : "";
      return `${heading}<article class="bookCard k-${t.key}${chosen ? " chosen" : ""}">
        <div><b>${t.caption}</b><span class="bookAmount${g.count <= 2 ? " thin" : ""}">${g.count} ${t.count}</span></div>
        <strong>${fmt(g.value)} <small>${t.unit}</small></strong>
        ${t.range ? '<p class="bookRange">报价范围 · ' + esc(t.range) + '</p>' : ""}
        <p>${esc(t.when)}${g.at ? " · " + esc(rentObservation(g)) + " 核对" : ""}</p>
        ${t.note ? "<p>" + esc(t.note) + "</p>" : ""}
        ${t.example ? "<p>" + esc(t.channel) + "</p>" : ""}
        <div class="bookSources">${links.join("")}</div>
        ${t.example ? "<p>示例房源 · " + esc(t.example) + "</p>" : ""}
      </article>`;
    }).join("")}</div>
    <p class="bookNote">各组分别取中位数。${hints}季度与长时段、不同来源和室数可能有重合，数量不能相加。挂牌示例不代表当前仍在售或在租。</p>`;
}

function exportBook(rows, city) {
  const data = [["城市", "区县", "小区", "位置依据", "价格类别", "中位数", "单位", "样本数", "计数单位", "报价范围",
    "日期说明", "核对日期", "来源", "示例房源来源", "示例房源", "来源链接", "口径与补充链接", "备注", "挂牌回溯天数", "最低样本数", "查价链接"]];
  for (const row of rows) {
    const { h, district } = row.record;
    for (const t of bookEvidence(row, false)) data.push([city, district, h.name, bookLocation(h), t.caption,
      t.group.value, t.unit, t.group.count, t.count, t.range, t.when, rentObservation(t.group), t.channel, t.exampleName,
      t.example, t.url, [t.scope, ...t.more || []].filter(Boolean).join(" "), t.note, row.filter.days || "", row.filter.minimum || 1, bookLinks(row)]);
  }
  downloadCsv(data, city + "小区查价");
}
