// The reader uses the same published market as the map, plus an optional
// file without geometry. Keep at most two recent name-only files in memory.
const bookReaders = new Map();
const bookSize = 12;
const book = { version: 0, items: [], undated: [], entrusted: [], separate: [], info: [], hits: [], focus: -1, start: 0, kind: "all", failed: false };
const lookup = key => document.getElementById("lookup" + key);
const bookDialog = document.getElementById("homeLookup");
const bookCompact = () => window.matchMedia("(max-width: 700px)").matches;

async function loadBook(code, retry = false) {
  const current = ++book.version;
  const relevant = () => bookDialog.open && current === book.version && lookup("City").value === code;
  if (retry && !marketCache.has(code)) assetBackoff.set(marketFile(code), 0);
  const previousKey = book.selectedKey;
  book.busy = true;
  book.failed = book.deferred = false;
  book.items = [];
  book.undated = [];
  book.entrusted = [];
  book.separate = [];
  book.info = [];
  bookDialog.classList.remove("reading");
  bookDialog.querySelector(".lookupWarn").hidden = true;
  lookup("District").disabled = true;
  lookup("Caption").textContent = "";
  renderBook();
  await ensureHomeMarket(code);
  if (!relevant()) return;
  const articles = marketCache.get(code);
  const city = communityCityNames.get(code);
  const token = lookupTokens.get(code);
  let other = articles && bookReaders.get(code);
  if (other?.token !== token) other = null;
  // Project notices live entirely in the mapped market. A link to a
  // disclosure must work even if the name-only catalogue is unavailable.
  book.deferred = !!(articles && !other && book.kind === "notice");
  if (!book.deferred && token && !other) {
    const url = `data/home-lookup/${code}.json?v=${token}`;
    if (retry) assetBackoff.set(url, 0);
    other = await loadAsset(url, data => HomeMarket.validAsync(data, code, city, token));
    if (!relevant()) return;
    if (other) {
      bookReaders.set(code, other);
      if (bookReaders.size > 2) bookReaders.delete(bookReaders.keys().next().value);
    }
  }
  if (!articles || !other && !book.deferred) {
    const banner = bookDialog.querySelector(".lookupWarn");
    book.failed = true;
    banner.querySelector("span").textContent = !articles ? "该城市行情暂未加载，请重试。" :
      "补充目录未加载或版本不符。暂时只显示已匹配的记录。" + (retry || !token ? "可刷新页面重新核对。" : "");
    banner.hidden = false;
  }
  const mapped = [...new Set(articles?.values() || [])];
  const extra = (other?.homes || []).map(h => ({ ...h, code, period: other.period, qPeriod: other.qPeriod }));
  const all = [...mapped, ...extra];
  book.items = all.map(h => bookRecord(h)).filter(Boolean);
  if (code === "sh") book.entrusted = all.filter(h => HomeMarket.entrustedGroup(h))
    .map(h => bookRecord(h, false, false, true)).filter(Boolean);
  book.undated = mapped.map(h => bookRecord(h, true)).filter(Boolean);
  const projects = mapped.filter(h => h.usage || h.village || h.program);
  const notices = code === "sz" ? allocationRefs.map(h => ({ ...h, code })) : [];
  book.info = [...projects, ...notices].map(noticeRecord);
  book.separate = projects
    .flatMap(h => [bookRecord(h, false, true), bookRecord(h, true, true)]).filter(Boolean);
  book.busy = false;
  noticeOptions(!retry);
  const areas = [...new Set([...book.items, ...book.undated, ...book.entrusted, ...book.info].map(item => item.district))].sort((a, b) => a.localeCompare(b, "zh-CN"));
  const select = lookup("District");
  const hasPark = code === "suzhou" && [...book.items, ...book.undated].some(r => r.park);
  if (hasPark && !areas.includes(SuzhouPark.area)) areas.push(SuzhouPark.area);
  select.replaceChildren(new Option(hasPark ? "全部区域" : "全部区县", ""),
    ...areas.map(d => new Option(hasPark && d === SuzhouPark.area ? d + "（跨区）" : d, d)));
  select.disabled = !areas.length;
  if (areas.includes(book.area)) select.value = book.area;
  else if (!book.failed || !book.shared) book.area = "";
  else {
    // A shared record may only exist in the missing part of the directory.
    select.add(new Option(book.area + "（待加载）", book.area));
    select.value = book.area;
  }
  const count = book.items.reduce((n, r) => n + Number(!r.h.ids), 0);
  book.caption = articles ? city + " · " + fmt(book.items.length) + " 条" +
    (count ? " · 仅名称 " + fmt(count) : "") : city;
  const shared = book.shared;
  // 目录原名后来匹配到同区唯一编号地块。旧链接只承认档案中明确
  // 保留的来源原名，不能自行推断新编号、删掉「小区」或改动筛选。
  let keep = shared?.key || (retry ? previousKey : null);
  if (shared && !book.failed && !shared.expired && !book.items.some(t => t.key === keep)) {
    const matches = book.items.filter(t => t.h.numberName && t.h.sk + "|" + t.h.numberName === keep);
    if (matches.length === 1) keep = matches[0].key;
    else if (code === "suzhou" && book.area === SuzhouPark.area) {
      // 园区跨两个区。只接受带园区依据的精确原名，不能从已失效的其他区跳转过来。
      const projects = book.items.filter(t => t.park && city + "|" + SuzhouPark.area + "|" + t.h.name === keep);
      if (projects.length === 1) keep = projects[0].key;
    }
  }
  renderBook(keep);
  if (shared && book.failed && book.selectedKey !== shared.key) focusBook(-1, false);
  if (shared && !book.failed) {
    book.shared = null;
    // 仅接受唯一且有逐套归属依据的原名。总名仍有单独记录时，不替用户挑分期。
    const located = book.hits.length === 1 && book.hits[0].originKey === shared.key &&
      !book.items.some(t => t.key === shared.key);
    if (!shared.expired && (located || book.hits.some(t => t.record.key === keep))) {
      if (bookCompact()) focusBook(book.focus, true);
      else lookup("List").querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest" });
    } else {
      // Do not silently substitute a similarly named estate for an expired link.
      focusBook(-1, false);
      const banner = bookDialog.querySelector(".lookupWarn");
      banner.hidden = false;
      banner.querySelector("span").textContent = "这条记录已变动，请在当前目录中重新查询。";
      lookup("Retry").hidden = true;
    }
  }
}

const bookEntrusted = () => book.kind === "rent" && lookup("City").value === "sh" && lookup("Days").value === "mandate";
function bookMandateOption() {
  const select = lookup("Days");
  const existing = select.querySelector('[value="mandate"]');
  if (book.kind === "rent" && lookup("City").value === "sh" && !bookScope(lookup("Location").value)) {
    if (!existing) select.add(new Option("房管局公示", "mandate"));
  } else if (existing) {
    if (select.value === "mandate") select.value = "";
    existing.remove();
  }
}
const bookUndated = () => book.kind === "rent" && lookup("Days").value === "undated";
function bookOptions(code, requested = "") {
  const select = lookup("Location");
  const info = book.kind === "notice";
  select.replaceChildren(new Option(info ? "全部资料" : "全部位置", ""));
  if (!info) select.append(new Option("有地图轮廓", "map"), new Option("仅有名称", "extra"));
  select.title = info ? "选择项目资料范围" : "常规目录可按位置筛选，特殊项目单独查询";
  select.setAttribute("aria-label", info ? "项目资料范围" : "查价范围");
  const keys = code === "sz" ? Object.keys(bookScopes) : code === "dg" ? ["usage"] : [];
  if (keys.length) {
    const group = document.createElement("optgroup");
    group.label = info ? "项目资料" : "单列项目";
    for (const key of keys) group.append(new Option(bookScopes[key], key));
    select.append(group);
  }
  if (!info && keys.length) select.options[0].textContent = "常规目录";
  select.disabled = false;
  book.lastLocation = "";
  select.value = [...select.options].some(o => o.value === requested) ? requested : "";
}

function bookPool() {
  if (book.kind === "notice") return book.info;
  if (bookEntrusted()) return book.entrusted;
  const scope = bookScope(lookup("Location").value);
  if (scope) return book.separate.filter(t => t.review.scope === scope && t.undated === bookUndated());
  return bookUndated() ? book.undated : book.items;
}

function bookFilter() {
  const kind = book.kind;
  const rooms = kind === "rent" || kind === "signed" ? Number(lookup("Rooms").value) : 0;
  const city = communityCityNames.get(lookup("City").value);
  const raw = lookup("Query").value.trim();
  const fullTerm = normalizeCommName(raw);
  // 深圳湾花园 and 北京人家 start with a city name. Keep the full
  // query when it is a literal project prefix in the selected directory.
  let query = raw;
  if (city && raw.startsWith(city) && raw.length > city.length) {
    const pool = bookPool();
    if (!pool.some(t => t.terms.some(s => s.startsWith(fullTerm)))) query = raw.slice(city.length).replace(/^市?\s*/, "");
  }
  const undated = bookUndated();
  const mandate = bookEntrusted();
  const days = !undated && !mandate && !lookup("Days").hidden ? Number(lookup("Days").value) : 0;
  const minimum = lookup("Minimum").getAttribute("aria-pressed") === "true" ? 3 : 1;
  const size = lookup("Band");
  const band = size.hidden || !size.value ? -1 : Number(size.value);
  return { kind, rooms, days, undated, mandate, minimum, band, area: book.area, location: lookup("Location").value, restricted: kind === "deal" && !!lookup("Period").value,
    subject: kind === "notice" && !lookup("Subject").hidden ? lookup("Subject").value : "",
    term: normalizeCommName(query), fullTerm };
}

function bookSizeOptions() {
  const size = lookup("Band");
  size.hidden = !(book.kind === "deal" || book.kind === "ask" || book.kind === "rent" && lookup("Rooms").value);
  if (size.hidden) size.value = "";
}

function bookControls(next) {
  const prior = book.kind, code = lookup("City").value;
  const info = next === "notice" && ["sz", "dg"].includes(code);
  book.kind = info || bookKinds.includes(next) ? next : "all";
  const kind = book.kind;
  if (info && prior !== "notice") {
    book.priceScope = lookup("Location").value;
    bookOptions(code, bookScope(book.priceScope));
  } else if (!info && prior === "notice") {
    bookOptions(code, book.priceScope);
    book.priceScope = "";
  }
  noticeTabs();
  if (info) noticeOptions(true);
  for (const btn of bookDialog.querySelectorAll("[data-book]")) btn.setAttribute("aria-pressed", String(btn.dataset.book === kind));
  const rooms = lookup("Rooms");
  rooms.hidden = kind !== "rent" && kind !== "signed";
  if (!rooms.hidden) {
    const options = [new Option(kind === "rent" ? "整租单价" : "不限室数", "")];
    for (let i = 1; i <= (kind === "signed" ? 6 : 4); i++) options.push(new Option(i + " 室" + (kind === "rent" ? "月租" : ""), i));
    rooms.replaceChildren(...options);
  }
  const minimum = lookup("Minimum");
  minimum.hidden = kind === "all" || info;
  minimum.textContent = kind === "both" ? "各 ≥3" : "样本 ≥3";
  minimum.title = kind === "both" ? "同来源成交或逐套出售挂牌至少 3 条，有日期、有面积的整租至少 3 条" : "只看所选类别至少有 3 条样本的小区";
  if (minimum.hidden) minimum.setAttribute("aria-pressed", "false");
  lookup("Days").hidden = kind !== "rent" && kind !== "ask";
  const dates = lookup("Days");
  if (dates.hidden || kind !== "rent" && dates.value === "undated") dates.value = "";
  dates.options[0].textContent = kind === "rent" ? "有日期" : "全部日期";
  if (kind === "rent" && !dates.querySelector('option[value="undated"]')) dates.add(new Option("未标日期", "undated"));
  else if (kind !== "rent") dates.querySelector('option[value="undated"]')?.remove();
  bookMandateOption();
  lookup("Period").hidden = kind !== "deal";
  if (kind !== "deal") lookup("Period").value = "";
  bookSizeOptions();
  orderOptions();
}

function orderOptions() {
  const kind = book.kind;
  const previous = lookup("Order").value;
  const separate = bookScope(lookup("Location").value);
  const defaultLabel = kind === "notice" ? "公告优先" : kind === "all" && !separate ? "买租优先" : "样本优先";
  const order = [new Option(defaultLabel, "strength"), new Option("按名称", "name")];
  if (!separate && (kind === "ask" || kind === "deal" || kind === "rent" || kind === "signed" && lookup("Rooms").value)) order.push(new Option("价格从低到高", "low"), new Option("价格从高到低", "high"));
  lookup("Order").replaceChildren(...order);
  if (order.some(o => o.value === previous)) lookup("Order").value = previous;
}

function renderBook(keep) {
  const location = lookup("Location");
  const undated = bookUndated();
  if (undated && !location.disabled) {
    book.lastLocation = location.value;
    if (!bookScope(location.value)) location.value = "map";
  } else if (!undated && location.disabled) location.value = book.lastLocation || "";
  location.disabled = undated;
  if (!book.busy && book.deferred && book.kind !== "notice" && !bookScope(location.value) && !undated) {
    loadBook(lookup("City").value);
    return;
  }
  const filter = bookFilter(), order = lookup("Order").value;
  const eligible = bookPool();
  const separate = bookScope(location.value);
  bookDialog.querySelector('[data-book="both"]').disabled = !!separate;
  const group = location.querySelector("optgroup");
  if (group) group.disabled = book.kind === "both";
  if (!book.busy) {
    const city = communityCityNames.get(lookup("City").value);
    lookup("Caption").textContent = book.kind === "notice" ?
      city + " · " + (bookScopes[separate] || fmt(book.info.length) + " 条资料") : separate ? city + " · " + bookScopes[separate] + (filter.undated ? " · 未标日期" : " · 单列") :
      filter.mandate ? "上海 · 房管局公示整租" : filter.undated ? city + " · 未标日期的整租" : book.caption;
  }
  const hits = eligible.map(t => bookMatch(t, filter)).filter(Boolean);
  hits.sort((a, b) => bookSort(a, b, order));
  book.hits = hits;
  book.focus = Math.max(0, keep ? hits.findIndex(t => t.record.key === keep) : 0);
  book.start = Math.floor(book.focus / bookSize) * bookSize;
  const unknown = hits.filter(t => !t.home.ids).length;
  lookup("Count").textContent = book.busy ? "正在加载…" :
    fmt(hits.length) + (filter.undated ? " 条 · 未标日" : " 条") + (unknown && unknown < hits.length ? " · 仅名称 " + fmt(unknown) : "");
  lookup("Clear").hidden = !lookup("Query").value;
  lookup("Export").disabled = !hits.length;
  const scope = filter.restricted && lookup("City").value === "sz" ? brokerQuarterScope : "";
  const help = { rent: "整租单价按建筑面积折算。选择室数后，可按面积段查整套月租。未标日期的房源需单独选择。",
    signed: "租赁签约未标明整租或合租。按室数分别列出，指定室数后可按月租排序。",
    both: "默认按两边较少的样本数排序。「各 ≥3」要求同来源成交或出售挂牌至少 3 条，带日期和面积的整租至少 3 条。" };
  const windowHelp = filter.days ? "近 " + filter.days + " 天按各小区核对日回溯，重新统计挂牌价。" : "";
  lookup("Help").textContent = windowHelp + (scope || help[filter.kind] ||
    "默认列出成交、租赁签约和有日期的整套报价。未标日期的整租可单独查询。仅名称记录不参与地图填色和估算。");
  if (filter.band >= 0) lookup("Help").textContent = windowHelp + "面积段含下限，不含上限。仅统计能核实面积的" +
    (filter.kind === "rent" ? "同室数整租。" : "记录。") + (scope || "");
  if (filter.mandate) lookup("Help").textContent = shLeaseNotice +
    (filter.band >= 0 ? "面积段含下限，不含上限。" : "");
  if (filter.undated) lookup("Help").textContent = "只列已匹配地块、未标发布日期的整租。房源可能已下架，不计入有日期的报价或买租都有。";
  if (book.kind === "notice") {
    lookup("Help").textContent = "按公告和核对资料列出。项目资料不代表在售、在租或可申请，不计入市场价格。";
  } else if (separate) {
    lookup("Help").textContent = "单列项目只查原始样本，不做买租配对或价格排名。" +
      (filter.undated ? "整租未标发布日期，可能已下架。" : filter.band >= 0 || filter.days ? lookup("Help").textContent :
        "项目情况不一定适用每套房，请按房号核对用途和交易条件。");
  } else if (group && book.kind === "all" && !location.value) {
    lookup("Help").textContent = "仅名称记录不参与地图填色。切换「常规目录」可单查" +
      [...group.children].map(o => o.textContent).join("、") + "。";
  }
  if (book.entrusted.length && !separate && !filter.mandate && (book.kind === "rent" || book.kind === "all")) {
    const btn = document.createElement("button");
    btn.className = "linkBtn";
    btn.type = "button";
    btn.dataset.bookMandate = "";
    btn.textContent = "查房管局公示整租";
    lookup("Help").append(" ", btn);
  }
  showBookPage();
}

// Offer an explicit switch for an exact name missed by the regular
// directory. A suggestion must never itself count as a matching price.
function bookSuggestion() {
  if (book.busy || book.failed || book.hits.length || !book.info.length ||
      bookScope(lookup("Location").value) || book.kind !== "all" || lookup("Location").value) return "";
  const { area, fullTerm, term } = bookFilter();
  if (!fullTerm) return "";
  const match = book.separate.find(r => (!area || area === r.district) &&
    r.terms.some(n => [n, r.district + n, r.district + "区" + n].includes(term) || fullTerm === n));
  if (!match) {
    const project = book.info.find(r => (!area || area === r.district) &&
      r.terms.some(n => [n, r.district + n, r.district + "区" + n].includes(term) || fullTerm === n));
    return project ? `<button type="button" class="linkBtn" data-book-info="${project.review.scope}">查看同名项目资料</button>` : "";
  }
  const { scope } = match.review;
  const dated = book.separate.some(r => r.key === match.key && r.review.scope === scope && !r.undated);
  const rooms = !dated && !match.rent ? match.layouts[0]?.example.rooms : "";
  return `<button type="button" class="linkBtn" data-book-scope="${scope}" data-book-rooms="${rooms}" data-book-date="${dated ? "" : "undated"}">
    在「${bookScopes[scope]}」查看${dated ? "同名项目" : "未标日期的整租"}</button>`;
}

function showBookPage() {
  const { hits, start } = book;
  const list = lookup("List"), esc = escapeHtml;
  const end = Math.min(start + bookSize, hits.length);
  const empty = book.busy ? "正在核对目录和城市行情…" :
    book.failed ? "当前目录不完整，暂时无法确认其他记录。" : "没有符合条件的记录。可缩短名称、换区县或清除条件。";
  lookup("Page").textContent = hits.length ? (start + 1) + "–" + end + " / " + fmt(hits.length) : "";
  lookup("Prev").disabled = start === 0;
  lookup("Next").disabled = end >= hits.length;
  list.innerHTML = hits.slice(start, end).map((row, i) => {
    if (row.record.info) return noticeListItem(row, i + start);
    const { record, label, group, unit } = row;
    const other = record.review ? "<em>" + esc(record.review.kind) + "</em>" : record.h.ids ? "" :
      record.h.held ? '<em>仅名称 · 部分待核</em>' : '<em>仅名称</em>';
    const rent = record.rent || record.layouts[0];
    const paired = row.both && rent && (book.kind === "all" || book.kind === "both") ?
      `<small class="bookRent">${record.rent ? "整租" : rent.example.rooms + " 室"} ${fmt(rent.value)} ${record.rent ? "元/㎡·月" : "元/月"} · ${rent.count} 套</small>` : "";
    return `<button type="button" class="bookRow" data-book-open="${i + start}">
      <span><b>${esc(record.h.name)}</b><small>${esc(record.district)} ${other}</small></span>
      <span><b>${fmt(group.value)}<small> ${unit}</small></b><small>${label} · ${group.count} ${row.primary === "rent" || row.primary === "ask" ? "套" : "笔"}</small>${paired}</span>
    </button>`;
  }).join("") || `<div class="bookEmpty">${empty}${bookSuggestion()}${!book.busy ? '<button type="button" class="linkBtn" data-book-reset>清除条件</button>' : ""}</div>`;
  list.scrollTop = 0;
  focusBook(book.focus, false);
}

function focusBook(index, open) {
  const row = book.hits[index];
  const target = lookup("Detail");
  book.focus = index;
  book.selectedKey = row?.record.key || "";
  for (const btn of lookup("List").querySelectorAll("button[data-book-open]")) {
    btn.setAttribute("aria-pressed", String(Number(btn.dataset.bookOpen) === index));
  }
  target.innerHTML = row ? bookSheet(row) : "";
  target.scrollTop = 0;
  if (open && row) {
    bookDialog.classList.add("reading");
    if (bookCompact()) lookup("Back").focus({ preventScroll: true });
    else target.querySelector("h3").focus({ preventScroll: true });
  } else bookDialog.classList.remove("reading");
}

// Preview without losing the list focus. Enter opens the selected card.
function bookKeys(e) {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.isComposing || !book.hits.length) return;
  // Repeated native dialog cancellation may stop being cancelable.
  // In the narrow detail view Escape always returns to the same result.
  if (e.key === "Escape" && bookCompact() && bookDialog.classList.contains("reading")) {
    e.preventDefault();
    backToBook();
    return;
  }
  const query = e.target === lookup("Query");
  if (!query && !e.target.matches("[data-book-open]")) return;
  const current = query ? 0 : Number(e.target.dataset.bookOpen);
  const next = { ArrowDown: query ? 0 : current + 1, ArrowUp: current - 1,
    PageDown: current + bookSize, PageUp: current - bookSize, Home: 0, End: book.hits.length - 1 }[e.key];
  if (!Number.isInteger(next) || query && e.key !== "ArrowDown") return;
  e.preventDefault();
  const index = Math.min(book.hits.length - 1, Math.max(0, next));
  const start = Math.floor(index / bookSize) * bookSize;
  if (start !== book.start) {
    book.start = start;
    book.focus = index;
    showBookPage();
  } else focusBook(index, false);
  backToBook();
}

function backToBook() {
  bookDialog.classList.remove("reading");
  const btn = lookup("List").querySelector('[data-book-open="' + book.focus + '"]');
  btn?.focus({ preventScroll: true });
  btn?.scrollIntoView({ block: "nearest", behavior: "instant" });
}

function resetBookQuery() {
  book.area = "";
  book.priceScope = "";
  book.shared = null;
  lookup("Location").disabled = false;
  lookup("District").value = lookup("Location").value = lookup("Query").value = "";
  lookup("Period").value = lookup("Order").value = "";
  lookup("Retry").hidden = false;
  if (!book.failed) bookDialog.querySelector(".lookupWarn").hidden = true;
  bookControls("all");
}

function openHomeLookup(params) {
  closeAllPopovers();
  resetBookQuery();
  let query = params ? params.get("project") || "" : search.value.trim();
  const shared = params?.get("lookup");
  const prefix = !shared && [...marketByCity].find(([n]) => query.startsWith(n) && query.length >= n.length);
  if (prefix && (query === prefix[0] || query === prefix[0] + "市")) query = "";
  const code = shared || prefix?.[1] || selectedMicroCompound?.market?.code ||
    [...marketVisible].find(k => HomeMarket.codes.includes(k)) || "sz";
  const city = communityCityNames.get(code);
  lookup("City").value = code;
  bookOptions(code, params?.get("kind") === "both" ? "" : bookScope(params?.get("review")));
  noticeTabs();
  lookup("Query").value = query.slice(0, 64);
  if (params) {
    const district = params.get("district");
    bookControls(params.get("kind"));
    if (book.kind === "notice") book.priceScope = "";
    if (!lookup("Days").hidden && /^(30|90)$/.test(params.get("days"))) lookup("Days").value = params.get("days");
    if (book.kind === "rent" && params.get("undated") === "1" && !params.has("days")) lookup("Days").value = "undated";
    if (code === "sh" && book.kind === "rent" && params.get("mandate") === "1" &&
        !params.has("days") && !params.has("undated")) lookup("Days").value = "mandate";
    if (!lookup("Minimum").hidden && params.get("min") === "3") lookup("Minimum").setAttribute("aria-pressed", "true");
    if (book.kind === "deal" && params.get("quarter") === HomeMarket.saleQuarter.key) lookup("Period").value = HomeMarket.saleQuarter.key;
    if (!lookup("Rooms").hidden && [...lookup("Rooms").options].some(o => o.value === params.get("rooms"))) {
      lookup("Rooms").value = params.get("rooms");
      orderOptions();
    }
    bookSizeOptions();
    if (!lookup("Band").hidden && /^[0-4]$/.test(params.get("band"))) lookup("Band").value = params.get("band");
    if (district && /^[\u3400-\u9fff]{1,14}$/.test(district)) book.area = district;
    if (query && book.area) book.shared = { key: city + "|" + book.area + "|" + query,
      expired: params.has("review") && (!bookScope(params.get("review")) || params.get("review") !== lookup("Location").value) ||
        params.has("min") && (lookup("Minimum").hidden || params.get("min") !== "3") ||
        params.has("quarter") && params.get("quarter") !== lookup("Period").value ||
        params.has("rooms") && (lookup("Rooms").hidden || params.get("rooms") !== lookup("Rooms").value) ||
        params.has("band") && (lookup("Band").hidden || !lookup("Band").value || params.get("band") !== lookup("Band").value) ||
        params.has("mandate") && (params.get("mandate") !== "1" || !bookEntrusted()) ||
        params.has("undated") && (params.get("undated") !== "1" || book.kind !== "rent" || lookup("Days").value !== "undated") ||
        params.has("days") && (lookup("Days").hidden || params.get("days") !== lookup("Days").value) ||
        params.has("kind") && params.get("kind") !== book.kind };
  }
  bookDialog.showModal();
  if (!bookCompact()) lookup("Query").focus();
  return loadBook(code);
}

function copyBookRow(btn) {
  const row = book.hits[book.focus];
  if (row) return copyPublishedLink(btn, bookLinks(row), bookDialog, "查价分享链接");
}

async function copyPublishedLink(btn, link, dialog, label) {
  try {
    await navigator.clipboard.writeText(link);
    btn.textContent = "已复制链接";
  } catch (_) {
    if (!dialog.open || !btn.isConnected) return;
    const input = document.createElement("input");
    input.type = "text";
    input.setAttribute("aria-label", label);
    input.readOnly = true;
    input.value = link;
    btn.replaceWith(input);
    input.select();
  }
}

function initHomeLookup() {
  const city = lookup("City");
  for (const [name, code] of marketByCity) city.add(new Option(name, code));
  HomeMarket.saleAreas.forEach((label, i) => lookup("Band").add(new Option(label, String(i))));
  lookup("Period").add(new Option(HomeMarket.saleQuarter.label, HomeMarket.saleQuarter.key));
  document.addEventListener("click", e => {
    if (e.target.closest("[data-lookup]")) openHomeLookup();
    const other = e.target.closest("a[data-other-home]");
    if (other && !e.defaultPrevented && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && !e.button) {
      e.preventDefault();
      openHomeLookup(new URLSearchParams(other.search));
    }
  });
  bookDialog.onclose = () => {
    if (bookDialog.open) return;
    book.version++;
    book.hits = [];
    book.items = [];
    book.undated = [];
    book.entrusted = [];
    book.separate = [];
    book.info = [];
    book.busy = book.deferred = false;
    lookup("List").replaceChildren();
    lookup("Detail").replaceChildren();
  };
  bookDialog.addEventListener("cancel", event => {
    if (bookCompact() && bookDialog.classList.contains("reading")) {
      event.preventDefault();
      backToBook();
    }
  });
  const edit = () => {
    book.shared = null;
    if (!book.failed) bookDialog.querySelector(".lookupWarn").hidden = true;
    renderBook();
  };
  city.onchange = () => {
    book.shared = null;
    book.area = "";
    book.priceScope = "";
    lookup("Retry").hidden = false;
    lookup("District").replaceChildren(new Option("全部区县", ""));
    const prior = lookup("Location");
    const value = prior.disabled ? book.lastLocation : prior.value;
    if (book.kind === "notice" && !["sz", "dg"].includes(city.value)) bookControls("all");
    bookOptions(city.value, bookScope(value) ? "" : value);
    bookMandateOption();
    noticeTabs();
    if (book.kind === "notice") lookup("Subject").hidden = true;
    orderOptions();
    loadBook(city.value);
  };
  lookup("Query").oninput = edit;
  bookDialog.addEventListener("keydown", bookKeys);
  lookup("District").onchange = () => { book.area = lookup("District").value; edit(); };
  lookup("Location").onchange = () => { noticeOptions(true); bookMandateOption(); orderOptions(); edit(); };
  lookup("Subject").onchange = edit;
  lookup("Info").onclick = () => {
    bookControls(book.kind === "notice" ? "all" : "notice");
    edit();
  };
  for (const key of ["Order", "Period", "Days", "Band"]) lookup(key).onchange = edit;
  lookup("Minimum").onclick = () => {
    const button = lookup("Minimum");
    button.setAttribute("aria-pressed", String(button.getAttribute("aria-pressed") !== "true"));
    edit();
  };
  lookup("Rooms").onchange = () => {
    bookSizeOptions();
    if (book.kind === "signed") orderOptions();
    edit();
  };
  lookup("Clear").onclick = () => { lookup("Query").value = ""; edit(); lookup("Query").focus(); };
  lookup("Prev").onclick = () => { book.start = Math.max(0, book.start - bookSize); book.focus = book.start; showBookPage(); };
  lookup("Next").onclick = () => { book.start += bookSize; book.focus = book.start; showBookPage(); };
  lookup("Export").onclick = () => exportBook(book.hits, communityCityNames.get(city.value));
  lookup("Retry").onclick = () => loadBook(city.value, true);
  lookup("Back").onclick = backToBook;
  lookup("Close").onclick = () => bookDialog.close();
  bookDialog.addEventListener("click", e => {
    if (e.target === bookDialog) {
      const r = bookDialog.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) bookDialog.close();
      return;
    }
    const group = e.target.closest("[data-book]"), result = e.target.closest("[data-book-open]");
    if (group && group.dataset.book !== book.kind) { bookControls(group.dataset.book); edit(); }
    if (e.target.closest("[data-book-mandate]") && book.entrusted.length) {
      if (book.kind !== "rent") bookControls("rent");
      lookup("Days").value = "mandate";
      edit();
      lookup("Days").focus();
      return;
    }
    const project = e.target.closest("[data-book-info]");
    if (project) {
      bookControls("notice");
      lookup("Location").value = project.dataset.bookInfo;
      noticeOptions(true);
      edit();
      lookup("List").querySelector(".bookRow")?.focus();
    }
    if (e.target.closest("[data-notice-quote]")) {
      const item = book.hits[book.focus]?.record;
      if (!item?.info) return;
      bookControls("all");
      lookup("Location").value = item.review.scope;
      lookup("Query").value = item.h.name;
      lookup("District").value = book.area = item.district;
      book.shared = null;
      orderOptions();
      renderBook(item.key);
      focusBook(book.focus, true);
    }
    const suggestion = e.target.closest("[data-book-scope]");
    if (suggestion) {
      lookup("Location").value = suggestion.dataset.bookScope;
      const date = suggestion.dataset.bookDate;
      bookControls(date ? "rent" : "all");
      if (date) {
        lookup("Days").value = date;
        if (suggestion.dataset.bookRooms) lookup("Rooms").value = suggestion.dataset.bookRooms;
        bookSizeOptions();
      }
      edit();
      lookup("List").querySelector(".bookRow")?.focus();
    }
    if (result) focusBook(Number(result.dataset.bookOpen), true);
    if (e.target.closest("[data-book-reset]")) { resetBookQuery(); renderBook(); }
    const copy = e.target.closest("[data-book-copy]");
    if (copy) copyBookRow(copy);
  });
}
