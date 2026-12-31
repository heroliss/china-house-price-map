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

function renderLocalDirectory() {
  const hide = activeId || !fineModeEnabled || !kpiViewportLinked || state.scale < osmThreshold() ||
    search.value.trim() || scopeMode === "city";
  const samples = hide ? [] : parcelSamples(visibleContentBounds());
  const applicable = timelineActive ? tlMode !== "cumChg" : ["resale", "newPrice", "estRent"].includes(metricMode);
  directoryPanel.hidden = hide || (!samples.length && (!distanceRules.size || !applicable));
  if (directoryPanel.hidden) { directoryItems = currentDirectory = []; return; }
  const mid = svgToContent(svgCenterPoint());
  const sort = directorySort.value;
  const nearIdx = [...distanceRules.values()].findIndex(m => m > 0);
  const items = [];
  for (const s of samples) {
    if (!matchesParcel(s, "", provFilter.value)) continue;
    const rec = directoryRecord(s);
    const point = rec?.cPt || rec?.pt;
    const value = parcelMetric(s.price, s.dist, s.yieldHint);
    if (!point || !Number.isFinite(value)) continue;
    const d = (point.x - mid.x) ** 2 + (point.y - mid.y) ** 2;
    items.push({ ...s, value, distance: d, nearby: distanceMatches(rec) });
  }
  items.sort((a, b) => {
    if (sort === "proximity" && nearIdx >= 0) return a.nearby[nearIdx] - b.nearby[nearIdx] || a.distance - b.distance;
    if (sort === "asc") return a.value - b.value || a.distance - b.distance;
    if (sort === "desc") return b.value - a.value || a.distance - b.distance;
    if (sort === "samples" && !!a.estimated !== !!b.estimated) return a.estimated ? 1 : -1;
    return a.distance - b.distance;
  });
  const signature = [sort, rulesForLink(), metricMode, timelineActive && tlIndex, ...items.map(s => s.key)].join("|");
  if (signature !== directorySignature) {
    directorySignature = signature;
    directoryPage = 0;
  }
  const offset = directoryPage * directoryPageSize;
  const count = items.length;
  directoryItems = items;
  exportParcels.disabled = !count;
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
    const approximate = s.estimated || timelineActive || metricMode !== "resale";
    const color = metricColorForUnitPrice(s.price, s.dist, true, s.yieldHint);
    const formatted = metricMode === "estRent" && !timelineActive ? "¥" + fmt(s.value) + "/月" : fmt(s.value) + " 元/㎡";
    return `<button type="button" class="localEntry" data-entry="${i}">
      <i style="background:${color}"></i>
      <span title="${escapeHtml(s.name)}">${escapeHtml(s.name)}</span>
      <small class="${s.estimated ? "" : "hasSample"}">${s.regional ? "区域参考" : s.estimated ? "估算" : "有样本"}</small>
      <b>${approximate ? "≈" : ""}${formatted}</b>
      ${nearIdx >= 0 && s.nearby?.length ? `<span class="nearDistances">${[...distanceRules.keys()].flatMap((kind, i) =>
        s.nearby[i] == null ? [] : [escapeHtml(ruleLabel(kind)) + " " + formatScoutDistance(s.nearby[i])]).join(" · ")}</span>` : ""}</button>`;
  }).join("") || '<p class="filterHelp">' + (distanceRules.size && (pending || blocked) ?
    "暂无法判断哪些小区符合条件。" : "视野内没有符合当前筛选的小区。") + '</p>';
  if (directoryList._last !== markup) {
    directoryList._last = markup;
    const focus = document.activeElement?.dataset?.entry;
    directoryList.innerHTML = markup;
    if (focus) directoryList.querySelector('[data-entry="' + focus + '"]')?.focus({ preventScroll: true });
  }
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
