// The reader uses the same published market as the map, plus an optional
// file without geometry. Keep at most two recent name-only files in memory.
const bookReaders = new Map();
const bookSize = 12;
const book = { version: 0, items: [], hits: [], focus: -1, start: 0, kind: "all", failed: false };
const lookup = key => document.getElementById("lookup" + key);
const bookDialog = document.getElementById("homeLookup");
const bookCompact = () => window.matchMedia("(max-width: 700px)").matches;

async function loadBook(code, retry = false) {
  const current = ++book.version;
  const relevant = () => bookDialog.open && current === book.version && lookup("City").value === code;
  if (retry && !marketCache.has(code)) assetBackoff.set(marketFile(code), 0);
  const previousKey = book.selectedKey;
  book.busy = true;
  book.failed = false;
  book.items = [];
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
  if (token && !other) {
    const url = `data/home-lookup/${code}.json?v=${token}`;
    if (retry) assetBackoff.set(url, 0);
    other = await loadAsset(url, data => HomeMarket.validAsync(data, code, city, token));
    if (!relevant()) return;
    if (other) {
      bookReaders.set(code, other);
      if (bookReaders.size > 2) bookReaders.delete(bookReaders.keys().next().value);
    }
  }
  if (!articles || !other) {
    const banner = bookDialog.querySelector(".lookupWarn");
    book.failed = true;
    banner.querySelector("span").textContent = !articles ? "该城市行情暂未加载，请重试。" :
      "补充目录未加载或版本不符。暂时只显示已匹配的记录。" + (retry || !token ? "可刷新页面重新核对。" : "");
    banner.hidden = false;
  }
  const mapped = [...new Set(articles?.values() || [])];
  const extra = (other?.homes || []).map(h => ({ ...h, code, period: other.period, qPeriod: other.qPeriod }));
  book.items = [...mapped, ...extra].map(bookRecord).filter(Boolean);
  book.busy = false;
  const areas = [...new Set(book.items.map(item => item.district))].sort((a, b) => a.localeCompare(b, "zh-CN"));
  const select = lookup("District");
  select.replaceChildren(new Option("全部区县", ""), ...areas.map(d => new Option(d, d)));
  select.disabled = !areas.length;
  if (areas.includes(book.area)) select.value = book.area;
  else if (!book.failed || !book.shared) book.area = "";
  else {
    // A shared record may only exist in the missing part of the directory.
    select.add(new Option(book.area + "（待加载）", book.area));
    select.value = book.area;
  }
  const count = book.items.reduce((n, r) => n + Number(!r.h.ids), 0);
  lookup("Caption").textContent = articles ? city + " · " + fmt(book.items.length) + " 条" +
    (count ? " · 仅名称 " + fmt(count) : "") : city;
  const shared = book.shared;
  const keep = shared?.key || (retry ? previousKey : null);
  renderBook(keep);
  if (shared && book.failed && book.selectedKey !== shared.key) focusBook(-1, false);
  if (shared && !book.failed) {
    book.shared = null;
    if (!shared.expired && book.hits.some(t => t.record.key === shared.key)) {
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

function bookFilter() {
  const kind = book.kind;
  const rooms = kind === "rent" || kind === "signed" ? Number(lookup("Rooms").value) : 0;
  const city = communityCityNames.get(lookup("City").value);
  const raw = lookup("Query").value.trim();
  const query = raw.startsWith(city + "市") ? raw.slice(city.length + 1) :
    raw.startsWith(city) && /^(?:[\u3400-\u9fff]{2,6}[区县镇]|\s)/.test(raw.slice(city.length)) ? raw.slice(city.length) : raw;
  const days = !lookup("Days").hidden ? Number(lookup("Days").value) : 0;
  const minimum = lookup("Minimum").getAttribute("aria-pressed") === "true" ? 3 : 1;
  return { kind, rooms, days, minimum, area: book.area, location: lookup("Location").value, restricted: kind === "deal" && !!lookup("Period").value,
    term: normalizeCommName(query), fullTerm: normalizeCommName(raw) };
}

function bookControls(next) {
  book.kind = bookKinds.includes(next) ? next : "all";
  const kind = book.kind;
  for (const btn of bookDialog.querySelectorAll("[data-book]")) btn.setAttribute("aria-pressed", String(btn.dataset.book === kind));
  const rooms = lookup("Rooms");
  rooms.hidden = kind !== "rent" && kind !== "signed";
  if (!rooms.hidden) {
    const options = [new Option(kind === "rent" ? "整租单价" : "不限室数", "")];
    for (let i = 1; i <= (kind === "signed" ? 6 : 4); i++) options.push(new Option(i + " 室" + (kind === "rent" ? "月租" : ""), i));
    rooms.replaceChildren(...options);
  }
  const minimum = lookup("Minimum");
  minimum.hidden = kind === "all" || kind === "both";
  if (minimum.hidden) minimum.setAttribute("aria-pressed", "false");
  lookup("Days").hidden = kind !== "rent" && kind !== "ask";
  if (lookup("Days").hidden) lookup("Days").value = "";
  lookup("Period").hidden = kind !== "deal";
  if (kind !== "deal") lookup("Period").value = "";
  orderOptions();
}

function orderOptions() {
  const kind = book.kind;
  const previous = lookup("Order").value;
  const order = [new Option(kind === "all" ? "买租优先" : "样本优先", "strength"), new Option("按名称", "name")];
  if (kind === "ask" || kind === "deal" || kind === "rent" || kind === "signed" && lookup("Rooms").value) order.push(new Option("价格从低到高", "low"), new Option("价格从高到低", "high"));
  lookup("Order").replaceChildren(...order);
  if (order.some(o => o.value === previous)) lookup("Order").value = previous;
}

function renderBook(keep) {
  const filter = bookFilter(), order = lookup("Order").value;
  const hits = book.items.map(t => bookMatch(t, filter)).filter(Boolean);
  hits.sort((a, b) => bookSort(a, b, order));
  book.hits = hits;
  book.focus = Math.max(0, keep ? hits.findIndex(t => t.record.key === keep) : 0);
  book.start = Math.floor(book.focus / bookSize) * bookSize;
  const unknown = hits.filter(t => !t.home.ids).length;
  lookup("Count").textContent = book.busy ? "正在加载…" :
    fmt(hits.length) + " 条" + (unknown && unknown < hits.length ? " · 仅名称 " + fmt(unknown) : "");
  lookup("Clear").hidden = !lookup("Query").value;
  lookup("Export").disabled = !hits.length;
  const scope = filter.restricted && lookup("City").value === "sz" ? brokerQuarterScope : "";
  const help = { rent: "整租单价按建筑面积折算。切换室数可看该户型的整套月租，未标日期的报价不参与查价。",
    signed: "租赁签约未标明整租或合租。按室数分别列出，指定室数后可按月租排序。",
    both: "同时有买卖成交或逐套出售挂牌，以及标注日期的整租挂牌。不同来源、日期和户型可能不相同。" };
  const windowHelp = filter.days ? "近 " + filter.days + " 天按各小区核对日回溯，重新统计挂牌价。" : "";
  lookup("Help").textContent = windowHelp + (scope || help[filter.kind] ||
    "只列买卖成交、租赁签约和有日期的整套报价。仅有名称的条目不参与地图填色和估算。");
  showBookPage();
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
    const { record, label, group, unit } = row;
    const other = record.h.ids ? "" : '<em>仅名称</em>';
    const rent = record.rent || record.layouts[0];
    const paired = row.both && rent && (book.kind === "all" || book.kind === "both") ?
      `<small class="bookRent">${record.rent ? "整租" : rent.example.rooms + " 室"} ${fmt(rent.value)} ${record.rent ? "元/㎡·月" : "元/月"} · ${rent.count} 套</small>` : "";
    return `<button type="button" class="bookRow" data-book-open="${i + start}">
      <span><b>${esc(record.h.name)}</b><small>${esc(record.district)} ${other}</small></span>
      <span><b>${fmt(group.value)}<small> ${unit}</small></b><small>${label} · ${group.count} ${row.primary === "rent" || row.primary === "ask" ? "套" : "笔"}</small>${paired}</span>
    </button>`;
  }).join("") || `<div class="bookEmpty">${empty}${!book.busy ? '<button type="button" class="linkBtn" data-book-reset>清除条件</button>' : ""}</div>`;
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
  book.shared = null;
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
  if (prefix) query = query.slice(prefix[0].length).replace(/^市?\s*/, "");
  const code = shared || prefix?.[1] || selectedMicroCompound?.market?.code ||
    [...marketVisible].find(k => HomeMarket.codes.includes(k)) || "sz";
  const city = communityCityNames.get(code);
  lookup("City").value = code;
  lookup("Query").value = query.slice(0, 64);
  if (params) {
    const district = params.get("district");
    bookControls(params.get("kind"));
    if (!lookup("Days").hidden && /^(30|90)$/.test(params.get("days"))) lookup("Days").value = params.get("days");
    if (!lookup("Minimum").hidden && params.get("min") === "3") lookup("Minimum").setAttribute("aria-pressed", "true");
    if (book.kind === "deal" && params.get("quarter") === HomeMarket.saleQuarter.key) lookup("Period").value = HomeMarket.saleQuarter.key;
    if (!lookup("Rooms").hidden && [...lookup("Rooms").options].some(o => o.value === params.get("rooms"))) {
      lookup("Rooms").value = params.get("rooms");
      orderOptions();
    }
    if (district && /^[\u3400-\u9fff]{1,14}$/.test(district)) book.area = district;
    if (query && book.area) book.shared = { key: city + "|" + book.area + "|" + query,
      expired: params.has("quarter") && params.get("quarter") !== lookup("Period").value ||
        params.has("rooms") && (lookup("Rooms").hidden || params.get("rooms") !== lookup("Rooms").value) ||
        params.has("days") && (lookup("Days").hidden || params.get("days") !== lookup("Days").value) ||
        params.has("kind") && params.get("kind") !== book.kind };
  }
  bookDialog.showModal();
  if (!bookCompact()) lookup("Query").focus();
  return loadBook(code);
}

async function copyBookRow(btn) {
  const row = book.hits[book.focus];
  if (!row) return;
  const link = bookLinks(row);
  try {
    await navigator.clipboard.writeText(link);
    btn.textContent = "已复制链接";
  } catch (_) {
    if (!bookDialog.open || !btn.isConnected) return;
    const input = document.createElement("input");
    input.type = "text";
    input.setAttribute("aria-label", "查价分享链接");
    input.readOnly = true;
    input.value = link;
    btn.replaceWith(input);
    input.select();
  }
}

function initHomeLookup() {
  const city = lookup("City");
  for (const [name, code] of marketByCity) city.add(new Option(name, code));
  lookup("Period").add(new Option(HomeMarket.saleQuarter.label, HomeMarket.saleQuarter.key));
  document.addEventListener("click", e => {
    if (e.target.closest("[data-lookup]")) openHomeLookup();
  });
  bookDialog.onclose = () => {
    if (bookDialog.open) return;
    book.version++;
    book.hits = [];
    book.items = [];
    book.busy = false;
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
    lookup("Retry").hidden = false;
    lookup("District").replaceChildren(new Option("全部区县", ""));
    loadBook(city.value);
  };
  lookup("Query").oninput = edit;
  bookDialog.addEventListener("keydown", bookKeys);
  lookup("District").onchange = () => { book.area = lookup("District").value; edit(); };
  for (const key of ["Order", "Period", "Location", "Days"]) lookup(key).onchange = edit;
  lookup("Minimum").onclick = () => {
    const button = lookup("Minimum");
    button.setAttribute("aria-pressed", String(button.getAttribute("aria-pressed") !== "true"));
    edit();
  };
  lookup("Rooms").onchange = () => {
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
    if (result) focusBook(Number(result.dataset.bookOpen), true);
    if (e.target.closest("[data-book-reset]")) { resetBookQuery(); renderBook(); }
    const copy = e.target.closest("[data-book-copy]");
    if (copy) copyBookRow(copy);
  });
}
