// A browsable, keyboard-accessible alternative to tapping small SVG footprints.
const directoryPanel = document.getElementById("localDirectory");
const directoryList = document.getElementById("directoryEntries");
const directorySort = document.getElementById("directorySort");
const directoryPrev = document.getElementById("directoryPrev");
const directoryNext = document.getElementById("directoryNext");
const directoryPageSize = 6;
const exportParcels = document.getElementById("exportParcels");
let directoryItems = [];
let directoryPage = 0, directorySignature = "", currentDirectory = [];

function directoryRecord(sample) {
  return sample.pin ? visibleCommunityPins.get(sample.key) : renderedCompoundsByKey.get(sample.key);
}

// In the coverage view a swatch describes the polygon, not its price.
// Keep the directory order, the price badge and the keyboard focus intact.
function syncDirectorySwatches() {
  if (directoryPanel.hidden) return;
  const on = coverageOn();
  for (const button of directoryList.children) {
    const row = currentDirectory[button.dataset.entry];
    if (!row) continue;
    const mark = button.firstElementChild;
    if (!on) {
      if (mark.hasAttribute("data-cover-kind")) {
        delete mark.dataset.coverKind;
        for (const key of ["title", "aria-label", "role", "data-cover-review"]) mark.removeAttribute(key);
      }
      continue;
    }
    const home = directoryRecord(row);
    const kind = row.pin || !home ? "pin" : coveragePairs ? coveragePairKind(home) : coverageOrigin(home);
    const pending = kind === "paired" && !!home.market.usage;
    const legend = document.querySelector('#coverageOrigins button[data-cover-kind="' + kind + '"] span');
    const label = legend ? "地块覆盖 · " + legend.textContent + (pending ? "，用途待核" : "") : "仅有点位，不计入地块覆盖";
    if (mark.dataset.coverKind !== kind) mark.dataset.coverKind = kind;
    if (mark.title !== label) {
      mark.title = label;
      mark.setAttribute("role", "img");
      mark.setAttribute("aria-label", label);
    }
    if (mark.hasAttribute("data-cover-review") !== pending) mark.toggleAttribute("data-cover-review", pending);
  }
}

function renderLocalDirectory() {
  syncMarketScope();
  const hide = activeId || !fineModeEnabled || !kpiViewportLinked || state.scale < osmThreshold() ||
    search.value.trim() || scopeMode === "city";
  const samples = hide ? [] : parcelSamples(visibleContentBounds());
  const applicable = timelineActive ? tlMode !== "cumChg" : ["resale", "newPrice", "estRent"].includes(metricMode);
  const scopeActive = sampleFilterOn();
  const onlyOutlines = !hide && !samples.length && fullSampleView() && visibleParcels().unpriced;
  directoryPanel.hidden = hide || (!samples.length && !onlyOutlines && !scopeActive && !marketOffline() && (!distanceRules.size || !applicable));
  if (directoryPanel.hidden) { directoryItems = currentDirectory = []; return; }
  const mid = svgToContent(svgCenterPoint());
  const countOption = document.getElementById("countSort");
  countOption.hidden = !sampleMetric();
  if (countOption.hidden && directorySort.value === "count") directorySort.value = "samples";
  const paired = pairedView();
  document.getElementById("leaseSort").hidden = !paired;
  if (!paired && directorySort.value === "lease") directorySort.value = "samples";
  const sort = directorySort.value;
  const nearIdx = [...distanceRules.values()].findIndex(m => m > 0);
  const items = [];
  for (const s of samples) {
    if (!matchesParcel(s, "", provFilter.value)) continue;
    const rec = directoryRecord(s);
    const point = rec?.cPt || rec?.pt;
    const value = parcelMetric(s.price, s.dist, s.yieldHint, s.market);
    if (!point || !Number.isFinite(value)) continue;
    const d = (point.x - mid.x) ** 2 + (point.y - mid.y) ** 2;
    // Resolve a layout and its area band once per item, never in the comparator.
    const quote = s.estimated ? null : rentMap() ? rentalOffer(s.market) : s.market?.[s.priceSource];
    const observations = quote?.count || 0;
    const rank = s.estimated ? -1 : (rentMap() && HomeMarket.hasDates(quote) ? 3 : 0) +
      (observations >= 3 ? 2 : observations ? 1 : 0);
    const wide = !s.estimated && sampleMetric() && (rentMap() ?
      HomeMarket.quoteSpread(quote, quote === s.market?.rent ? "rent" : "layout") :
      HomeMarket.wideSpread(s.market, rec.fangQuote?.p ?? rec.fangQuote?.price));
    items.push({ ...s, value, distance: d, nearby: distanceMatches(rec), observations, rank, wide });
  }
  items.sort((a, b) => {
    if (sort === "proximity" && nearIdx >= 0) return a.nearby[nearIdx] - b.nearby[nearIdx] || a.distance - b.distance;
    if (sort === "lease") return a.market.rent.value - b.market.rent.value || a.value - b.value;
    if (sort === "asc") return a.value - b.value || a.distance - b.distance;
    if (sort === "desc") return b.value - a.value || a.distance - b.distance;
    if (sort === "count" && a.observations !== b.observations) return b.observations - a.observations;
    if ((sort === "samples" || sort === "count") && a.rank !== b.rank) return b.rank - a.rank;
    return a.distance - b.distance;
  });
  const signature = [sort, rulesForLink(), metricMode, rentLayout, activeSampleScope(), activeHomeBand(), datedFilter(), offerDays(), timelineActive && tlIndex, ...items.map(s => s.key)].join("|");
  if (signature !== directorySignature) {
    directorySignature = signature;
    directoryPage = 0;
  }
  const offset = directoryPage * directoryPageSize;
  const count = items.length;
  directoryItems = items;
  refreshSampleChoices(items);
  exportParcels.disabled = !count || marketBusy();
  currentDirectory = items.slice(offset, offset + directoryPageSize);
  const cfg = activeColorConfig();
  const prefix = timelineActive ? tlMonths[tlIndex] : cfg.short;
  document.getElementById("directoryCount").textContent = (incompleteDistanceData() ? "已加载小区 · " : "视野小区 · ") + prefix;
  const title = document.getElementById("distanceTitle");
  title.hidden = !distanceRules.size;
  const pending = osmLoading || waitingForDistance();
  const blocked = (lineRulesActive() && !lineView.key) || excludeUnavailable();
  const caution = pending ? "正在加载周边…" : blocked ? "数据不足，请放大或重试" :
    incompleteDistanceData() ? "部分数据未加载，可能遗漏" : hasExclusion() ? distanceNote() : "直线距离";
  title.textContent = ruleSummary() + " · " + caution +
    (!blocked && areaRulesActive() ? " · 含最近用地范围" : "");
  const markup = currentDirectory.map((s, i) => {
    const warning = s.wide ? `<em class="priceAlert" title="${escapeHtml(spreadHint(s.wide))}">价差</em>` : "";
    const small = s.observations > 0 && s.observations < 3;
    const origin = !s.estimated && sampleMetric() ? sampleOrigin(s) : "";
    const caution = small ? "样本不足 3 条，仅作个案参考" : "";
    const basis = origin && (rentMap()
      ? { trade: roomMap() ? "合租单间挂牌" : "同室数整租挂牌", offer: "整租单价折算月租", reference: "未标发布日期的整租挂牌" }
      : { trade: "成交记录", offer: "逐套出售挂牌", reference: "平台参考价，未披露样本量" })[origin];
    const hint = [basis, caution].filter(Boolean).join("，");
    const approximate = s.estimated || timelineActive || (metricMode !== "resale" && !monthlyQuote(s.market));
    const color = metricColorForUnitPrice(s.price, s.dist, true, s.yieldHint, s.market);
    const formatted = metricMode === "estRent" && !timelineActive ? "¥" + fmt(s.value) + "/月" : fmt(s.value) + " 元/㎡";
    const lease = paired && s.market?.rent;
    return `<button type="button" class="localEntry" data-entry="${i}">
      <i style="background:${color}"></i>
      <span title="${escapeHtml(s.name)}">${warning}${escapeHtml(s.name)}</span>
      <small${origin ? ` data-cover-kind="${origin}"` : ""}${small ? ' class="smallSample"' : ""}
        ${hint ? `title="${hint}" aria-label="${sampleTag(s)}，${hint}"` : ""}>${sampleTag(s)}</small>
      <b>${approximate ? "≈" : ""}${formatted}</b>
      ${lease ? `<span class="pairedLease"><span>整租挂牌 ${lease.count} 条 · 最新 ${lease.last}</span>
        <strong>¥${lease.value} /㎡·月</strong></span>` : ""}
      ${nearIdx >= 0 && s.nearby?.length ? `<span class="nearDistances">${[...distanceRules.keys()].flatMap((kind, i) =>
        s.nearby[i] == null ? [] : [escapeHtml(ruleLabel(kind)) + " " + formatScoutDistance(s.nearby[i])]).join(" · ")}</span>` : ""}</button>`;
  }).join("") || '<p class="filterHelp">' + (distanceRules.size && (pending || blocked) ?
    "暂无法判断哪些小区符合条件。" : onlyOutlines ? "未定价地块不参与排序和导出。" : "视野内没有符合当前筛选的小区。") + '</p>';
  if (directoryList._last !== markup) {
    directoryList._last = markup;
    const focus = document.activeElement?.dataset?.entry;
    directoryList.innerHTML = markup;
    if (focus) directoryList.querySelector('[data-entry="' + focus + '"]')?.focus({ preventScroll: true });
  }
  if (coverageOn()) syncDirectorySwatches();
  document.getElementById("directoryRange").textContent = count
    ? `${offset + 1}–${offset + currentDirectory.length} / ${fmt(count)} 个` : "";
  directoryPrev.disabled = directoryPage === 0;
  directoryNext.disabled = offset + currentDirectory.length >= count;
  directoryPrev.hidden = directoryNext.hidden = count <= directoryPageSize;
}

exportParcels.onclick = exportParcelCsv;
directorySort.onchange = renderLocalDirectory;
directoryPrev.onclick = () => { directoryPage--; renderLocalDirectory(); };
directoryNext.onclick = () => { directoryPage++; renderLocalDirectory(); };

function entryFromEvent(event) {
  return currentDirectory[event.target.closest("[data-entry]")?.dataset.entry];
}
function previewEntry(event) {
  const item = entryFromEvent(event);
  const record = item && directoryRecord(item);
  if (record?.d) setSubHoverHighlight(record.d, "", "parcel");
  else setSubHoverHighlight("", "");
}
for (const type of ["pointerover", "focusin"]) directoryList.addEventListener(type, previewEntry);
for (const type of ["pointerleave", "focusout"]) directoryList.addEventListener(type, () => setSubHoverHighlight("", ""));
directoryList.onclick = event => {
  const item = entryFromEvent(event);
  const record = item && directoryRecord(item);
  if (!record) return;
  setSubHoverHighlight("", "");
  if (item.pin) onTapCommunityPin(record.id, record.c);
  else onTapResidentialCompound(record.key);
};
