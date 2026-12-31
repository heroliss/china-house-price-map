// This reference layer has native-currency figures with special denominators.
// They never supply a main-map price, a mortgage/rental basis or a comparison bin.
const estateCatalog = scoutNode("estateCatalog"), estateLauncher = scoutNode("estateLauncher");
const estateMarkers = scoutNode("estateMarkers"), estateByOsm = new Map();
const estateAssets = ["data/china_estate_references.json", "data/osm/estate-centers.json", "data/macau_estate_places.json"];
const hkHomePage = "https://www.housingauthority.gov.hk/tc/home-ownership/hos-secondary-market/transaction-records/";
const moHomePage = "https://nhp.dsf.gov.mo/zh-hant/about/selo/tax_selo";
const estateTitle = { hk: "香港 · 资助房第二市场", mo: "澳门 · 大厦申报均价" };
let estateStats, estateRecords = [], estateLoading, estateCity = "", estateFocus, estatesInView = [];
let estateMapKey = "", estatePartial = false;
const estateCache = new Map();

function estateAsset(index, validate) {
  if (estateCache.has(index)) return estateCache.get(index);
  return loadAsset(estateAssets[index], validate).then(data => {
    if (data) estateCache.set(index, data);
    return data;
  });
}

function estateLink(item) {
  if (item.key === "hk" && /^\d{1,2}$/.test(item.zone) && /^\d{5,18}$/.test(item.id)) {
    return hkHomePage + "transaction-records-search-detail-by-district.html?catId=2&para0=" + item.zone + "&para1=" + item.id;
  }
  const url = item.doc?.url;
  return /^https:\/\/(?:nhp|www)\.dsf\.gov\.mo\/uploads\/dsf\/\d{8}\/[0-9a-f]{32}\/20\d\d\/PFW\w+C_Result\.XLS$/.test(url) ? url : moHomePage;
}

function validEstateStats(doc) {
  return doc?.version === 1 && ["hk", "mo"].every(key => {
    const group = doc[key];
    return Array.isArray(group?.records) && group.records.length && group.records.every(r =>
      r && typeof r.n === "string" && r.n && typeof r.alias === "string" && typeof r.district === "string" &&
      Number.isSafeInteger(r.price) && r.price > 0 && Number.isSafeInteger(r.count) && r.count >= 3 &&
      (key === "hk" ? typeof r.last === "string" && /^\d{5,18}$/.test(r.id) && /^\d{1,2}$/.test(r.zone) :
        Number.isSafeInteger(r.zone) && typeof group.tables?.[r.table]?.label === "string" &&
        typeof group.tables[r.table].end === "string"));
  });
}

function ensureEstates() {
  if (estateStats && !estatePartial) return Promise.resolve(estateStats);
  if (estateLoading) return estateLoading;
  if (assetPaused(estateAssets[0]) ||
      (estateStats && estateAssets.every((url, i) => estateCache.has(i) || assetPaused(url)))) return Promise.resolve(estateStats);
  estateLoading = Promise.all([
    estateAsset(0, validEstateStats),
    estateAsset(1, data => ["hk", "mo"].every(k => Array.isArray(data?.[k]) &&
      data[k].every(p => Array.isArray(p) && p.length === 5 && AtlasOsm.e5(p[0], p[1]) && Number.isSafeInteger(p[3])))),
    estateAsset(2, data => Array.isArray(data?.points) &&
      data.points.every(p => Array.isArray(p) && p.length === 5 && AtlasOsm.e5(p[2], p[3]))),
  ]).then(([stats, centers, mo]) => {
    if (!stats) {
      scheduleMicroLayerRefresh(0);
      return estateStats;
    }
    estatePartial = !centers || !mo;
    estateStats = stats;
    const prior = estateFocus;
    estateByOsm.clear();
    estateRecords = matchEstates(stats, centers || { hk: [], mo: [] }, mo || { points: [] });
    estateRecords.forEach((r, i) => {
      r.index = i;
      const prefix = r.key === "hk" ? ["香港"] : ["澳门", "澳門"];
      const names = [r.n, r.alias], areas = [r.district, r.districtAlias || r.district];
      r.terms = [...new Set(["", ...prefix].flatMap(c =>
        ["", ...areas].flatMap(d => names.map(n => estateName(c + d + n)))))];
      const source = r.official || r.osm;
      if (!source) return;
      [r.lon, r.lat] = wgs84ToGcj02Coord(source.x / 1e5, source.y / 1e5);
      r.pt = projectLonLat(r.lon, r.lat);
      for (const id of r.osmIds || []) estateByOsm.set(id, r);
    });
    estateFocus = prior && estateRecords.find(row => row.key === prior.key && row.zone === prior.zone && row.n === prior.n);
    lastMicroPolySig = "";
    contextDraw = null;
    scheduleMicroLayerRefresh(0);
    if (search.value.trim().length >= 2) renderRows(search.value, true);
    if (estateCatalog.open) renderEstateResults();
    return stats;
  }).finally(() => { estateLoading = null; });
  return estateLoading;
}

function estateDossierLink(r) {
  const key = r.stat?.key;
  if (!estateTitle[key]) return "";
  return `<button type="button" class="estateDossier" data-public-estates="${key}">${key === "hk" ? "查房委会屋苑成交" : "查财政局大厦申报均价"}<span>按楼名查询 ↗</span></button>`;
}

function estateSearchRows(query) {
  if (query.length < 2 || provFilter.value && !["香港", "澳门"].includes(provFilter.value)) return "";
  if (!estateStats || estatePartial) ensureEstates();
  if (!estateStats) return "";
  const term = estateName(query);
  if (!term || ["香港", "澳门", "澳門"].includes(term)) return "";
  const hits = estateRecords.filter(r => (!provFilter.value || provFilter.value === (r.key === "hk" ? "香港" : "澳门")) &&
    r.terms.some(s => s.includes(term))).sort((a, b) =>
    Number(b.terms.includes(term)) - Number(a.terms.includes(term)) || b.count - a.count).slice(0, 5);
  if (hits.length) scoutNode("listSummary").textContent += " · " + hits.length + " 楼盘记录";
  return hits.map(r => `<div class="row" data-estate-row="${r.index}">
    <span class="rankNum">录</span><span class="rowName"><small>${r.key === "hk" ? "香港" : "澳门"} · ${escapeHtml(r.district)}</small>${escapeHtml(r.alias)}</span>
    <span class="levelBadge estateBadge">${r.key === "hk" ? "资助房" : "申报"}</span>
    <span class="price">${r.count} 宗</span><span class="rowDelta">${r.key === "hk" ? "中位数" : "均价"}</span>
    <span class="rowBtns"><button class="iconAct" type="button">查看</button></span></div>`).join("");
}

function estateVisible(r, view) {
  return !!r.pt && r.pt.x >= view.minX && r.pt.x <= view.maxX && r.pt.y >= view.minY && r.pt.y <= view.maxY;
}

function prepareEstateMarkers() {
  estateLauncher.hidden = true;
  estateMapKey = "";
  estatesInView = [];
  if (scoutAnchor.hidden || pickingSite) return;
  const view = visibleContentBounds();
  const [x, y] = svgToLonLat((view.minX + view.maxX) / 2, (view.minY + view.maxY) / 2);
  if (x > 113.79 && x < 114.49 && y > 22.13 && y < 22.58) estateMapKey = "hk";
  else if (x > 113.49 && x < 113.63 && y > 22.07 && y < 22.26) estateMapKey = "mo";
  if (!estateMapKey) return;
  if (!estateStats || estatePartial) ensureEstates();
  estatesInView = estateRecords.filter(r => r.key === estateMapKey && estateVisible(r, view));
  // A bounding box also includes Shenzhen and Zhuhai. Do not put a badge
  // there when this viewport does not actually contain a verified record.
  const local = containingRegion((view.minX + view.maxX) / 2, (view.minY + view.maxY) / 2);
  if (!estatesInView.length && local?.stat?.key !== estateMapKey) return;
  if (scoutPanel.hidden && featureInfo.hidden && !coverageOn() && (estateStats || assetPaused(estateAssets[0]))) {
    estateLauncher.hidden = false;
    estateLauncher.textContent = (estateMapKey === "hk" ? "资助房成交" : "大厦申报") +
      (!estateStats ? " · 暂缺" : estatesInView.length ? " · " + estatesInView.length + " 处" : " · 查名录");
  }
}

function renderEstateMarkers(placed) {
  const parts = [];
  if (estateMapKey && labelsVisible && isLabelCatVisible("comm") && !coverageOn() &&
      scoutNode("estateLabels").checked && scoutGroup === "all") {
    const s = getLabelSMul("commParcel", { spanPx: 45, isMatched: true });
    const pad = getLabelCollisionPad(3.5);
    const priority = r => r === estateFocus ? 100000 : r.count;
    const cap = Math.max(4, Math.round(viewMetrics().rect.width / 76));
    for (const r of [...estatesInView].sort((a, b) => priority(b) - priority(a))) {
      if (parts.length >= cap) break;
      const x = state.x + r.pt.x * state.scale, y = state.y + r.pt.y * state.scale;
      const tag = r.key === "hk" ? "资助" : "申报";
      const value = (r.key === "hk" ? "HK$" : "MOP ") + fmtWan(r.price, 2);
      const text = labelCfg.content === "values" ? value :
        formatSmartBadgeName(r.alias, 16) + (labelCfg.content !== "names" && (r === estateFocus || state.scale >= 850) ? " " + value : "");
      const width = Math.ceil(measureSvgTextPx(text, 11.3, 700) + 38);
      const hh = 11 * s + pad;
      let w = width;
      const free = () => {
        const box = { minX: x - w / 2 * s - pad, maxX: x + w / 2 * s + pad, minY: y - hh, maxY: y + hh };
        if (placed.some(b => intersects(b, box))) return false;
        placed.push(box);
        return true;
      };
      if (!free()) { w = 30; if (!free()) continue; }
      parts.push(`<g class="estateMarker${r === estateFocus ? " chosen" : ""}" data-estate="${r.index}" transform="translate(${r.pt.x} ${r.pt.y}) scale(${s / state.scale})">
        <title>${escapeHtml(r.n + " · " + value + "/实用㎡ · 公开记录单独统计")}</title><g transform="translate(${-w/2} 0)">
        <rect class="estateFrame" y="-11" width="${w}" height="22" rx="6"/>
        <rect fill="#55378c" x="1" y="-10" width="28" height="20" rx="5"/>
        <text x="15" y="3.5" text-anchor="middle" font-size="10" fill="white">${tag}</text>
        ${w > 30 ? `<text class="estateName" x="32" y="4" font-size="11.3">${escapeHtml(text)}</text>` : ""}</g></g>`);
    }
  }
  if (parts.length || estateMarkers.childElementCount) estateMarkers.innerHTML = parts.join("");
}


function estateSource(url, label) {
  return `<a href="${escapeHtml(url)}" rel="noopener noreferrer" target="_blank">${label} ↗</a>`;
}

function estateTooltip(r) {
  const hk = r.key === "hk";
  const source = hk ? r.scheme + " · " + estateStats.hk.start + " 至 " + estateStats.hk.end : r.doc.label;
  return `<div class="tipSec"><b>${fmt(r.price)} ${hk ? "港元" : "澳门元"}/实用㎡</b> · ${r.count} 宗${hk ? "中位数" : "均价"}<br>${escapeHtml(source)}</div>`;
}

function estateId(r) {
  return r.key === "hk" ? "hk." + r.id : "mo." + r.zone + "." + r.n;
}

async function shareEstate(r, button) {
  // Only the public record ID travels in a link, even if a home is being compared.
  const url = new URL(location.href);
  url.search = url.hash = "";
  url.searchParams.set("estate", estateId(r));
  try {
    await navigator.clipboard.writeText(url.href);
    button.textContent = "已复制";
    setTimeout(() => { button.textContent = "分享"; }, 1800);
  } catch (_) { window.prompt("复制公开记录链接", url.href); }
}

async function openSharedEstate(id, token) {
  if (id.length > 180 || !/^(hk\.\d{5,18}|mo\.\d{1,2}\..+)$/.test(id)) return;
  await ensureEstates();
  if (token !== navigationRequest || estateCatalog.open) return;
  const row = estateRecords.find(r => estateId(r) === id);
  if (row?.pt) {
    estateFocus = row;
    focusSite(row);
  }
  await openEstates(id.slice(0, 2), row);
  if (estateStats && !row && estateCatalog.open) {
    scoutNode("estateBasis").textContent = "本期未收录分享的楼盘，已显示最新名录。 " + scoutNode("estateBasis").textContent;
  }
}

function estateRecordHtml(r) {
  const hk = r.key === "hk";
  const tip = r.official ? "统计局同区楼宇点" : r.osm ? "同区同名 · OSM" : "仅名录";
  const info = hk ? escapeHtml(r.scheme) + " · <time>最近 " + escapeHtml(r.last) + "</time>" : escapeHtml(r.doc.label);
  return `<article class="estateEntry">
    <div><b>${escapeHtml(r.n)}</b><small>${escapeHtml(r.district)} · ${info}</small></div>
    <div class="estateQuote"><b>${fmt(r.price)}</b> ${hk ? "港元" : "澳门元"}/㎡<small>${r.count} 宗 · ${hk ? "中位数" : "申报均价"}</small></div>
    <div class="estateActions"><span>${tip}</span>${estateSource(estateLink(r), hk ? "屋苑原页" : "财政局表格")}
      <button type="button" class="miniBtn" data-estate-share="${r.index}" aria-label="分享${escapeHtml(r.n)}的公开记录">分享</button>
      ${r.pt ? `<button type="button" class="miniBtn" data-estate-goto="${r.index}" aria-label="在地图定位${escapeHtml(r.n)}">定位</button>` : ""}
    </div></article>`;
}

function renderEstateResults() {
  if (!estateStats || !estateCity) return;
  const area = estateStats[estateCity], hk = estateCity === "hk";
  const term = estateName(scoutNode("estateQuery").value);
  const range = scoutNode("estateRange").value;
  const view = visibleContentBounds();
  const list = estateRecords.filter(r => r.key === estateCity &&
    (range === "all" || (range === "map" ? r.pt : estateVisible(r, view))) &&
    (!term || r.terms.some(t => t.includes(term))));
  list.sort((a, b) => Number(b.terms.includes(term)) - Number(a.terms.includes(term)) ||
    (hk ? b.count - a.count : b.doc.end.localeCompare(a.doc.end) || a.doc.span - b.doc.span || b.count - a.count));
  scoutNode("estateBasis").textContent = hk ?
    area.start + " 至 " + area.end + " · 实用面积成交单价中位数，按临时合约月汇总，至少 3 宗。资助房有资格和补价条件，不能直接套用私人市场价格。" :
    "按实用面积计算的印花税申报均价，含已缴和未缴个案。每座楼用最近公开的一期，至少 3 宗。月份、季度和半年表分开标示。";
  scoutNode("estateTotal").textContent = list.length + " 处 · " + list.filter(r => r.pt).length + " 处可定位";
  const body = scoutNode("estateResults");
  body.innerHTML = list.map(estateRecordHtml).join("") ||
    '<p>这里还没有匹配的公开记录，可换个名称或切到全部记录。</p>';
  body.scrollTop = 0;
  scoutNode("estateFoot").innerHTML = (estatePartial ? "部分定位数据未加载。 " : "") +
    estateSource(hk ? hkHomePage + "index.html" : moHomePage, hk ? "香港房屋委员会" : "澳门财政局") +
    " · 采集于 " + escapeHtml(sampleDay(area.at)) + "。 " +
    (hk ? "" : estateSource("https://www.dsec.gov.mo/gis/unidade/?lang=cn", "澳门统计局") + " · ") +
    estateSource("https://www.openstreetmap.org/copyright", "© OSM 贡献者") + "。位置用于找楼，非入口。";
}

async function openEstates(key, item, local = false) {
  if (!estateTitle[key] || estateCatalog.open) return;
  estateCity = key;
  hideTip();
  scoutNode("estateTitle").textContent = estateTitle[key];
  scoutNode("estateQuery").value = item?.n || "";
  scoutNode("estateRange").value = local && estatesInView.length ? "view" : "all";
  scoutNode("estateTotal").textContent = "";
  scoutNode("estateBasis").textContent = "正在读取公开记录…";
  scoutNode("estateFoot").textContent = scoutNode("estateResults").textContent = "";
  estateCatalog.showModal();
  const stats = await ensureEstates();
  if (!estateCatalog.open || key !== estateCity) return;
  if (stats) renderEstateResults();
  else {
    scoutNode("estateBasis").textContent = "记录暂时不可用，请稍后重试。";
    scoutNode("estateResults").innerHTML = estateSource(key === "hk" ? hkHomePage + "index.html" : moHomePage, "查看原始统计");
  }
}

function showEstateByIndex(index) {
  const r = estateRecords[Number(index)];
  if (r) openEstates(r.key, r);
}

function initEstates() {
  estateLauncher.onclick = () => openEstates(estateMapKey, null, true);
  selected.addEventListener("click", e => {
    const el = e.target.closest("[data-public-estates]");
    if (el) openEstates(el.dataset.publicEstates);
  });
  scoutNode("estateClose").onclick = () => estateCatalog.close();
  scoutNode("estateQuery").oninput = renderEstateResults;
  scoutNode("estateRange").onchange = renderEstateResults;
  scoutNode("estateLabels").onchange = () => scheduleLabelRefreshOnly();
  scoutNode("estateResults").onclick = event => {
    const share = event.target.closest("[data-estate-share]");
    if (share) return shareEstate(estateRecords[Number(share.dataset.estateShare)], share);
    const item = event.target.closest("[data-estate-goto]");
    const r = item && estateRecords[Number(item.dataset.estateGoto)];
    if (!r?.pt) return;
    estateCatalog.close();
    estateFocus = r;
    if (coverageOn()) setCoverage(false);
    if (scoutGroup !== "all" || scoutKind) setScoutFilter("all");
    if (!scoutNode("estateLabels").checked || !isLabelCatVisible("comm") || !labelsVisible) {
      showToast("楼盘标记已隐藏。可在名录和标注设置中开启。");
    }
    focusSite(r);
    svg.focus({ preventScroll: true });
  };
}
