// Project notices are a separate directory. They may have no quoted home,
// or mention rent tiers for only a specific group of applicants.
function noticeRecord(h) {
  const r = bookReview(h);
  if (!r) return null;
  if (h.program) r.note = h.program.note;
  if (h.allocation) r.source = h.program.date + " · " + h.allocation.agency;
  const names = [h.name, ...(h.offerName ? [h.offerName] : [])];
  return { h, district: h.sk.split("|")[1], terms: names.map(n => normalizeCommName(n)),
    info: true, review: r, key: bookKey(h), undated: false };
}

function noticeMatch(record, filter, relevance) {
  const { h, review } = record;
  if (filter.subject === "operation" ? !h.program?.operation :
      filter.subject && filter.subject !== review.kind) return null;
  return { filter, record, home: h, primary: "notice", relevance };
}

function noticeOrder(a, b, order) {
  const date = row => row.home.program?.date || (row.home.village ? "2022" : "");
  return (order === "name" ? 0 : b.relevance - a.relevance || date(b).localeCompare(date(a))) ||
    a.home.name.localeCompare(b.home.name, "zh-CN") || a.record.key.localeCompare(b.record.key);
}

function noticeTabs() {
  const info = book.kind === "notice";
  const supported = ["sz", "dg"].includes(lookup("City").value);
  const button = lookup("Info");
  button.hidden = !supported || !info && book.kind !== "all";
  button.textContent = info ? "返回查价" : "项目资料";
  button.title = info ? "返回市场报价和成交" : "查看保障住房、项目用途和历史参考资料";
  bookDialog.querySelector(".lookupKinds").hidden = info;
  lookup("Back").textContent = info ? "‹ 返回项目列表" : "‹ 返回查价结果";
  lookup("Close").setAttribute("aria-label", info ? "关闭项目资料" : "关闭小区查价");
  lookup("Title").textContent = info ? "项目资料" : "小区查价";
  lookup("Query").placeholder = info ? "搜项目名或分期" : "搜小区名、分期或原名";
  lookup("Export").title = info ? "导出已筛选的项目资料" : "导出已筛选的查价记录";
  lookup("Subject").hidden = !info;
}

function noticeOptions(reset = false) {
  const select = lookup("Subject");
  if (book.kind !== "notice") return;
  const saved = reset ? "" : select.value;
  const scope = bookScope(lookup("Location").value);
  const options = book.info.filter(item => !scope || item.review.scope === scope);
  const kinds = [...new Set(options.map(item => item.review.kind))].sort((a, b) => a.localeCompare(b, "zh-CN"));
  const op = options.some(t => t.h.program?.operation);
  select.replaceChildren(new Option("全部类型", ""));
  if (op) select.add(new Option("运营季报", "operation"));
  for (const kind of kinds) select.add(new Option(kind, kind));
  select.hidden = kinds.length < 2 && !op;
  if (saved === "operation" ? op : kinds.includes(saved)) select.value = saved;
}

function noticeListItem(row, index) {
  const { h, review, district } = row.record;
  const esc = escapeHtml, op = h.program?.operation;
  const summary = h.allocation ? "配租标准" : op ? "运营季报" : h.program ? "公告" : h.village ? "历史参考" : "项目说明";
  const when = h.program?.date || (h.village ? "2022 年" : "查看来源");
  return `<button type="button" class="bookRow" data-book-open="${index}">
    <span><b>${esc(h.name)}</b><small>${esc(district)} <em>${esc(review.kind)}</em></small></span>
    <span><b>${summary}</b><small>${esc(when)}</small></span></button>`;
}

function noticeHint(h) {
  if (h.allocation) return "只按公告原名和批次核对，未对应到具体住宅地块。单套租金可能因楼层、朝向、装修等因素调整。";
  if (h.program?.operation) return "只反映该报告期和统计范围内的住房。实际签约请核对费用构成及承租条件。";
  if (h.program) return "仅适用于原文所列批次和对象。房源、资格和申请时间以最新公告为准。";
  if (h.village) return "2022 年空房含税参考月租，按户型列出。只供历史对照。";
  return "项目用途和范围可能与单套房屋不同，请按楼栋和房号复核。";
}

function noticeValues(h) {
  if (h.allocation) {
    const { fee, rate } = h.allocation;
    const rates = ["配租标准 " + rate + " 元/㎡·月"];
    if (fee !== null) rates.push("物业管理费 " + fee + " 元/㎡·月");
    return rates;
  }
  if (h.program?.operation) return [HomeMarket.operationText(h.program.operation)];
  if (h.village) return h.village.values.flatMap((v, i) => v ? [villageTypes[i] + " " + fmt(v) + " 元/月"] : []);
  return [];
}

function noticeSheet(row) {
  const { h, review } = row.record, esc = escapeHtml;
  const link = (url, label, style = "") => url ?
    `<a href="${esc(url)}" class="${style}" target="_blank" rel="noopener noreferrer">${esc(label)} ↗</a>` : "";
  const source = review.source;
  const map = bookMapUrl(row);
  const quote = h.ids && book.separate.find(t => t.key === row.record.key && t.review.scope === review.scope && !t.undated);
  return `<div class="bookHeading">
    <div><span>${esc(h.sk.replace("|", " · "))}</span><span class="bookPill located">${esc(review.kind)}</span></div>
    <h3 tabindex="-1">${esc(h.name)}</h3>
    <div class="bookActions">${link(map, "地图查看", "bookLocate")}
      <button type="button" class="linkBtn" data-book-copy>分享资料</button>
      ${quote ? '<button type="button" class="linkBtn" data-notice-quote>查看单列样本</button>' : ""}
    </div>
    ${h.allocation ? "<p>按公告原名收录 · 未定位</p>" : ""}
    ${!map && h.ids?.length > 1 ? "<p>项目跨多个地块，未指定单一位置。</p>" : ""}
  </div>
  <article class="bookCard noticeCard">
    <b>${esc(source)}</b>
    ${noticeValues(h).map(v => `<strong>${esc(v)}</strong>`).join("")}
    <p>${esc(review.note)}</p>
    <div>${link(review.url, h.program?.operation ? "查看季度报告" : "查看原文")}${link(review.location, "核对地址")}</div>
  </article><p class="noticeCaution">${noticeHint(h)}项目资料不计入市场样本。</p>`;
}

function exportNotices(rows, city) {
  const table = [["城市", "区县", "项目名称", "资料范围", "类型", "披露日期", "口径", "公告或核对说明", "运营或历史参考值",
    "配租标准(元/㎡·月)", "物业管理费(元/㎡·月)", "统计期", "签约或在租", "运营均价(元/㎡·月)", "适用范围", "来源", "地址核对", "项目资料链接", "地图查看"]];
  for (const row of rows) {
    const { h, district, review } = row.record;
    const op = h.program?.operation;
    table.push([city, district, h.name, bookScopes[review.scope], review.kind, h.program?.date || "",
      review.source, review.note, noticeValues(h).join(" / "), h.allocation?.rate, h.allocation?.fee, op?.period, op?.basis, op?.rate,
      noticeHint(h), review.url, review.location, bookLinks(row), bookMapUrl(row)]);
  }
  downloadCsv(table, city + "项目资料");
}
