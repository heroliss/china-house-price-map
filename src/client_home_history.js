// A page of public reference values is never a row of current prices.
// Entry numbers in shared URLs index closed, checksum-verified editions.
const histEl = key => document.getElementById("history" + key);
const histDialog = histEl("Book");
const histLimit = 15;
const historyState = { request: 0, rows: [], hits: [], first: 0 };
const histTitle = spec => spec.city + " " + spec.year + " · " + spec.title;
const histSource = (spec, page) => spec.source + (spec.pdf ? "#page=" + page : "");
const histPage = (spec, page) => spec.pdf ? "PDF " + page + " 页" : "查原表";
function histLink(entry) {
  const url = new URL(location.pathname, location.origin);
  url.searchParams.set("history", historyState.key);
  url.searchParams.set("entry", entry);
  return url.href;
}

function historyInfo(spec) {
  const place = histEl("Publisher"), heading = spec.publisher + " · " + spec.year + " 年 · " + spec.unit;
  place.textContent = heading;
  const note = spec.sale ? "按 2021 年 2 月 8 日公布的二手住房参考价原表分列，同区同名的项目请核对街道与原序号。" :
    spec.village ? "按户型列出城中村私宅空房的含税月租总额。同村同户型若有多个价格，保留原表各行，不能求和。" :
    spec.code === "sz" ? "按建筑面积列出含税参考租金。可能含商务公寓、统建楼等项目。多层为 8 层及以下，高层为 8 层以上。" :
    publishedRentNotes[spec.code][1] + "仅收录住宅表中可核定名称、区域与数值的项目。未收录路段价和区域价。";
  const extra = spec.code === "sz" && !spec.sale ?
    " 相同区、街道、项目和数值只列一次。未列明区街的记录不收录。页码为整理时所在页，进入原表后可按名称检索。" : "";
  histEl("Basis").innerHTML = escapeHtml(note + extra + " 采用发布当时的区域名称。未列价格保留为空，记录数不代表小区数。") +
    (spec.notice ? ' <a href="' + escapeHtml(spec.notice) + '" target="_blank" rel="noopener noreferrer">发布说明 ↗</a>' : "");
  histDialog.querySelector("details").open = false;
}

function historyArea(spec, name, districts) {
  if (!name || districts.has(name)) return name;
  if (spec.code === "sz" && /^大鹏(新区|区)?$/.test(name)) return spec.sale ? "大鹏" : "大鹏新区";
  const short = spec.code === "zs" ? name.replace(/(街道|镇)$/, "") : name.replace(/区$/, "");
  return districts.has(short) ? short : name;
}

async function loadHistory(key, context = {}) {
  const spec = HomeHistory.edition(key);
  if (!spec) return;
  const version = ++historyState.request;
  const url = "data/home-history/" + key + ".json";
  const keep = () => version === historyState.request && histDialog.open;
  const { district, item, retry } = context;
  const area = histEl("District"), type = histEl("Type"), order = histEl("Order");
  Object.assign(historyState, { key, spec, rows: [], hits: [], first: 0, busy: true, failed: false, item, context });
  histEl("Edition").value = key;
  area.replaceChildren(new Option("全部区域", ""));
  type.replaceChildren(new Option("全部类型", ""), ...spec.columns.map((label, i) => new Option(label, String(i))));
  type.hidden = spec.sale === true;
  type.value = spec.sale ? "0" : "";
  order.value = "";
  historyInfo(spec);
  filterHistory();
  if (retry) assetBackoff.set(url, 0);
  const data = await loadAsset(url, doc => HomeHistory.validate(doc, key));
  if (!keep()) return;
  historyState.busy = false;
  if (!data) {
    historyState.failed = true;
    filterHistory();
    return;
  }
  const counts = new Map(), districts = new Set();
  historyState.rows = data.rows.map(([district, street, name, page, number, ...values], i) => {
    const label = [district, street, name].join("|");
    counts.set(label, (counts.get(label) || 0) + 1);
    districts.add(district);
    return { entry: i + 1, district, street, name, page, number, values, label,
      terms: [name, district, street].map(n => normalizeCommName(n)) };
  });
  for (const row of historyState.rows) row.multiple = counts.get(row.label) > 1;
  for (const d of [...districts].sort((a, b) => a.localeCompare(b, "zh-CN"))) area.add(new Option(d, d));
  const target = historyArea(spec, district, districts);
  if (target && item == null) {
    if (!districts.has(target)) {
      const missing = new Option("原表未列", target);
      missing.disabled = true;
      area.add(missing);
    }
    area.value = target;
  }
  filterHistory();
}

// Directory queries may include a city, district or street. Only strip
// a leading place if it belongs to the current row, preserving project names.
function histMatches(row, query, city) {
  const [name, area, street] = row.terms;
  const matches = term => row.terms.some(n => n.includes(term));
  if (!query || matches(query)) return true;
  let term = query;
  if (term.startsWith(city)) term = term.slice(city.length).replace(/^市/, "");
  if (matches(term)) return true;
  if (term.startsWith(area)) {
    term = term.slice(area.length);
    if (!area.endsWith("区")) term = term.replace(/^区/, "");
    if (matches(term)) return true;
  }
  const short = street.replace(/街道$/, "");
  return short && term.startsWith(short) && name.includes(term.slice(short.length).replace(/^街道/, ""));
}

function filterHistory() {
  const { busy, failed, item, rows } = historyState;
  const lock = busy || failed;
  const query = normalizeCommName(histEl("Query").value.trim());
  const selected = histEl("District").value;
  const missing = histEl("District").selectedOptions[0]?.disabled;
  const type = histEl("Type").value;
  const order = histEl("Order");
  for (const key of ["District", "Type"]) histEl(key).disabled = lock;
  order.disabled = lock || type === "";
  if (order.disabled) order.value = "";
  const hits = item != null ? rows.filter(r => String(r.entry) === item) : rows.filter(t =>
    (!selected || t.district === selected) && (type === "" || t.values[type] != null) &&
    histMatches(t, query, historyState.spec.city));
  if (order.value) {
    const direction = order.value === "low" ? 1 : -1;
    hits.sort((a, b) => direction * (a.values[type] - b.values[type]) || a.entry - b.entry);
  }
  historyState.hits = hits;
  historyState.first = 0;
  histEl("Count").textContent = busy ? "正在加载…" : failed ? "未加载" : fmt(hits.length) + " 条";
  const msg = histEl("Message");
  msg.hidden = busy || !failed && hits.length > 0 && item == null;
  msg.querySelector("span").textContent = failed ? "资料暂不可用或版本不符。" :
    missing ? "原表未单列该区域，可切换到全部区域。" :
    item != null ? (hits.length ? "仅显示分享的原表记录。" : "本表没有该条记录。") : "没有匹配项，可缩短名称。";
  histEl("Reset").textContent = failed ? "重试" : item != null ? "查看全表" : "清除条件";
  histEl("Export").disabled = !hits.length;
  histPageRender();
}

function histPageRender() {
  const { hits, first, spec } = historyState;
  const list = histEl("Rows");
  const esc = escapeHtml;
  const end = Math.min(hits.length, first + histLimit);
  const selected = histEl("Type").value;
  list.innerHTML = hits.slice(first, end).map(t => {
    const cells = spec.columns.map((name, i) => {
      const value = t.values[i];
      return `<div class="historyPrice${String(i) === selected ? " chosen" : ""}"><dt>${name}</dt>
        <dd>${value == null ? '<span aria-label="原表未列">—</span>' : fmt(value)}</dd></div>`;
    });
    return `<li><div class="historyName"><strong>${esc(t.name)}</strong>
      <small>${esc(t.district)} · ${esc(t.street)}${spec.pdf ? "" : " · 第 " + t.page + " 页"}${t.number ? " · 第 " + t.number + " 项" : ""}</small>
      ${t.multiple ? "<small>同名有多行，需核对原表</small>" : ""}</div>
      <dl aria-label="${spec.unit}">${cells.join("")}</dl><div class="historyActions">
        <a target="_blank" rel="noopener noreferrer" href="${esc(histSource(spec, t.page))}">${histPage(spec, t.page)} ↗</a>
        <button class="linkBtn" type="button" data-history-copy="${t.entry}" aria-label="复制${esc(t.name)}的历史记录链接">分享</button>
      </div></li>`;
  }).join("");
  list.scrollTop = 0;
  histEl("Prev").disabled = first === 0;
  histEl("Next").disabled = end >= hits.length;
  histEl("Range").textContent = hits.length ? (first + 1) + "–" + end + " / " + hits.length : "0";
}

function exportHistory() {
  const { hits, spec } = historyState;
  if (!hits.length) return;
  const header = ["官方历史资料", "区域", "街道或镇", "原表名称", "单位", ...spec.columns, "发布单位", "页码", "原序号", "原表", "查询链接"];
  const data = hits.map(t => [histTitle(spec), t.district, t.street, t.name, spec.unit, ...t.values,
    spec.publisher, t.page, t.number, histSource(spec, t.page), histLink(t.entry)]);
  downloadCsv([header, ...data], spec.city + spec.year + spec.title + "（历史参考）");
}

function openHistoryBook(params) {
  const key = params?.get("history");
  const city = lookup("City").value;
  const edition = HomeHistory.edition(key) ? key :
    Object.keys(HomeHistory.editions).find(k => HomeHistory.edition(k).code === city) || "sz-rent-2022";
  const matchCity = bookDialog.open && city === HomeHistory.edition(edition).code;
  const area = params?.get("district") || (matchCity ? book.area : "");
  const district = /^[\u3400-\u9fff]{1,16}$/.test(area) ? area : "";
  const item = params?.get("entry");
  histEl("Query").value = matchCity ? lookup("Query").value : "";
  histDialog.showModal();
  return loadHistory(edition, { district, item });
}

function initHistoryBook() {
  for (const [key, s] of Object.entries(HomeHistory.editions)) histEl("Edition").add(new Option(histTitle(s), key));
  document.getElementById("openHistoryBook").onclick = () => openHistoryBook();
  document.addEventListener("click", e => {
    const launcher = e.target.closest("[data-history-local]");
    if (!launcher) return;
    const { historyLocal: history, district } = launcher.dataset;
    if (HomeHistory.edition(history)) openHistoryBook(new URLSearchParams({ history, district }));
  });
  histEl("Close").onclick = () => histDialog.close();
  histDialog.onclose = () => {
    if (histDialog.open) return;
    historyState.request++;
    historyState.rows = [];
    historyState.hits = [];
    histEl("Rows").replaceChildren();
  };
  histEl("Edition").onchange = e => {
    const same = HomeHistory.edition(e.target.value).code === historyState.spec.code;
    if (!same) histEl("Query").value = "";
    const area = historyState.busy || historyState.failed ? historyState.context?.district : histEl("District").value;
    loadHistory(e.target.value, { district: same ? area : "" });
  };
  const edit = () => { historyState.item = null; filterHistory(); };
  histEl("District").onchange = histEl("Type").onchange = histEl("Order").onchange = edit;
  histEl("Query").oninput = edit;
  histEl("Reset").onclick = () => {
    if (historyState.failed) {
      loadHistory(historyState.key, { ...historyState.context, item: historyState.item, retry: true });
      return;
    }
    histEl("Query").value = histEl("District").value = histEl("Order").value = "";
    histEl("Type").value = historyState.spec.sale ? "0" : "";
    edit();
  };
  histEl("Rows").onclick = e => {
    const btn = e.target.closest("[data-history-copy]");
    if (btn) copyPublishedLink(btn, histLink(btn.dataset.historyCopy), histDialog, "历史表分享链接");
  };
  histEl("Prev").onclick = () => { historyState.first = Math.max(0, historyState.first - histLimit); histPageRender(); };
  histEl("Next").onclick = () => { historyState.first += histLimit; histPageRender(); };
  histEl("Export").onclick = exportHistory;
}
