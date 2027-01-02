const citiesByName = new Map();
for (const r of regions) {
  for (const name of [r.name, r.label, r.name.replace(/市$/, "")]) {
    if (name && !citiesByName.has(name)) citiesByName.set(name, r);
  }
}
function cityForSearch(name) { return citiesByName.get(name); }

// The base layer stores the province in .city and the city in .name.
// A detail row has the municipality in .city and the local area in .name.
function cityOf(r) {
  if (!r) return null;
  if (!r.isDetail || r.dataLevel === "city") return r;
  const city = cityForSearch(r.city);
  return city && city.province === r.province ? city : null;
}
function cityNameFor(r) {
  return r?.isDetail && r.dataLevel !== "city" ? r.city : r?.name || "";
}

let navigationRequest = 0;
// Metrics, page elements and shared application state.
const METRIC_CONFIGS = {
  resale: {
    title: "二手住宅参考均价（万/㎡）",
    short: "二手参考",
    unit: "元/㎡",
    breaks: AtlasMath.priceBreaks,
    colors: AtlasMath.priceColors,
    labels: ["<0.42", "0.42–0.5", "0.5–0.6", "0.6–0.75", "0.75–1.05", "1.05–1.6", "1.6–3", "≥3"],
    getValue: r => r.resalePrice || r.price || null,
    fmtMap: v => fmtWan(v),
    fmtRow: v => fmt(v) + " 元/㎡",
  },
  newPrice: {
    title: "新建商品住宅均价（万/㎡）",
    short: "新房均价",
    unit: "元/㎡",
    breaks: AtlasMath.priceBreaks,
    colors: AtlasMath.priceColors,
    labels: ["<0.42", "0.42–0.5", "0.5–0.6", "0.6–0.75", "0.75–1.05", "1.05–1.6", "1.6–3", "≥3"],
    getValue: r => r.newPrice || null,
    fmtMap: v => fmtWan(v),
    fmtRow: v => fmt(v) + " 元/㎡",
  },
  estRent: {
    title: "预估月租金 · 整租两居（约65㎡主流两室，元/月）",
    short: "月租(两居)",
    unit: "元/月",
    breaks: [0, 1100, 1600, 2300, 3200, 4500, 6800, 10000, 60000],
    colors: ["#1f7a68", "#48a68f", "#8ad1b8", "#d7ebc2", "#f5d087", "#eb8d4e", "#c9443b", "#781530"],
    labels: ["<1.1k", "1.1k-1.6k", "1.6k-2.3k", "2.3k-3.2k", "3.2k-4.5k", "4.5k-6.8k", "6.8k-1万", "1万+"],
    getValue: r => (typeof estPlaceMonthlyRent === "function" ? estPlaceMonthlyRent(r) : null),
    fmtMap: v => (v >= 10000 ? "¥" + (v / 10000).toFixed(1) + "万" : "¥" + fmt(v)),
    fmtRow: v => "¥" + fmt(v) + "/月",
  },
  yoy: {
    title: "住宅价格同比涨跌幅（%）",
    short: "同比涨跌",
    unit: "%",
    breaks: [-100, -14, -9, -4, -0.5, 0.5, 3.5, 8, 500],
    colors: ["#0b6b53", "#1c9675", "#68c2a6", "#bce4d6", "#dfe6ea", "#f8c3b6", "#e77962", "#c4382c"],
    labels: ["<-14%", "-14~-9%", "-9~-4%", "-4~-0.5%", "持平", "+0.5~3.5%", "+3.5~8%", ">+8%"],
    getValue: r => pctNum(r.yoy),
    fmtMap: v => (v >= 0 ? "+" : "") + v.toFixed(1) + "%",
    fmtRow: v => (v >= 0 ? "+" : "") + v.toFixed(1) + "%",
  },
  rentYield: {
    title: "住宅年租金回报率 / 租售比（%）",
    short: "租金回报率",
    unit: "%",
    breaks: [0, 1.4, 1.75, 2.1, 2.45, 2.85, 3.3, 4.0, 25],
    colors: ["#b54838", "#dc8256", "#efc47b", "#dbe6a7", "#8ecfa8", "#48af8e", "#1d866c", "#0d5b48"],
    labels: ["<1.4%", "1.4-1.75", "1.75-2.1", "2.1-2.45", "2.45-2.85", "2.85-3.3", "3.3-4.0", "4.0%+"],
    getValue: r => (Number.isFinite(r.rentYield) ? r.rentYield : null),
    fmtMap: v => v.toFixed(2) + "%",
    fmtRow: v => v.toFixed(2) + "%",
  },
  priceToIncome: {
    title: "房价收入比（三口之家买90㎡所需年数）",
    short: "房价收入比",
    unit: "年",
    breaks: [0, 4.5, 6.0, 7.5, 9.5, 12.0, 15.0, 20.0, 80],
    colors: ["#1f7a68", "#48a68f", "#8ad1b8", "#d7ebc2", "#f5d087", "#eb8d4e", "#c9443b", "#781530"],
    labels: ["<4.5年", "4.5-6", "6-7.5", "7.5-9.5", "9.5-12", "12-15", "15-20", "20年+"],
    getValue: r => (Number.isFinite(r.priceToIncome) ? r.priceToIncome : null),
    fmtMap: v => v.toFixed(1) + "年",
    fmtRow: v => v.toFixed(1) + " 年",
  },
  drawdown: {
    title: "距近十年房价峰值回撤幅度（%）",
    short: "峰值回撤",
    unit: "%",
    breaks: [-100, -40, -32, -25, -18, -12, -6, -1.5, 100],
    colors: ["#0b5e52", "#178573", "#4cb59f", "#9ad9c7", "#dce8e5", "#f5cf86", "#eb8a4c", "#c8413a"],
    labels: ["<-40%", "-40~-32%", "-32~-25%", "-25~-18%", "-18~-12%", "-12~-6%", "-6~-1.5%", "近峰值"],
    getValue: r => (Number.isFinite(r.drawdownPct) ? r.drawdownPct : (r.peakPrice && r.price && r.peakPrice >= r.price ? Number((((r.price - r.peakPrice) / r.peakPrice) * 100).toFixed(1)) : null)),
    fmtMap: v => (v > 0 ? "+" : "") + v.toFixed(1) + "%",
    fmtRow: v => (v > 0 ? "+" : "") + v.toFixed(1) + "%",
  },
  spread: {
    title: "同月一二手价差（以二手均价为基准）",
    short: "一二手价差",
    unit: "%",
    breaks: [-100, -16, -8, -2, 3, 12, 22, 35, 300],
    colors: ["#1d5f8a", "#3a89b8", "#7ec4cf", "#d9e6eb", "#f4dca6", "#ee9f5c", "#d65a47", "#8a1c33"],
    labels: ["<-16%倒挂", "-16~-8%", "-8~-2%", "基本持平", "+3~12%", "+12~22%", "+22~35%", ">+35%溢价"],
    getValue: r => r.paired?.[1] && r.paired[2] ? Number(((r.paired[2] / r.paired[1] - 1) * 100).toFixed(1)) : null,
    fmtMap: v => (v >= 0 ? "+" : "") + v.toFixed(1) + "%",
    fmtRow: v => (v >= 0 ? "+" : "") + v.toFixed(1) + "%",
  },
};

const TIMELINE_CUM_CFG = {
  title: "近12个月区间累计涨跌幅（%）",
  short: "区间涨跌",
  unit: "%",
  breaks: [-100, -12, -7, -3, -0.5, 0.5, 3, 7, 200],
  colors: ["#0b6b53", "#1c9675", "#68c2a6", "#bce4d6", "#dfe6ea", "#f8c3b6", "#e77962", "#c4382c"],
  labels: ["<-12%", "-12~-7%", "-7~-3%", "-3~-0.5%", "持平", "+0.5~3%", "+3~7%", ">+7%"],
  fmtMap: v => (v >= 0 ? "+" : "") + v.toFixed(1) + "%",
  fmtRow: v => (v >= 0 ? "+" : "") + v.toFixed(1) + "%",
};

let places = [...regions];
let placeById = new Map(places.map(p => [p.id, p]));
const svg = document.getElementById("map"), mapViewport = document.getElementById("viewport"), mapShell = document.querySelector(".mapShell");
const tileBuffers = [document.getElementById("tileLayerA"), document.getElementById("tileLayerB")];
const detailLayer = document.getElementById("detailLayer"), detailBoundaries = document.getElementById("detailBoundaries"), streetZoneDefs = document.getElementById("streetZoneDefs"), streetZoneLayer = document.getElementById("streetZoneLayer"), streetZoneBoundaries = document.getElementById("streetZoneBoundaries"), commuteRingLayer = document.getElementById("commuteRingLayer"), commuteOriginLayer = document.getElementById("commuteOriginLayer"), dynamicLabels = document.getElementById("dynamicLabels"), streetPlateLayer = document.getElementById("streetPlateLayer");
const overlayOpacityInput = document.getElementById("overlayOpacity"), overlayOpacityValue = document.getElementById("overlayOpacityValue");
const labelScaleInput = document.getElementById("labelScale"), labelScaleValue = document.getElementById("labelScaleValue");
const labelDensityInput = document.getElementById("labelDensity"), labelDensityValue = document.getElementById("labelDensityValue");
const labelPopover = document.getElementById("labelPopover"), toggleLabelPanelBtn = document.getElementById("toggleLabelPanel");
const toggleLabelsButton = document.getElementById("toggleLabels"), toggleFineModeButton = document.getElementById("toggleFineMode"), toggleTilesButton = document.getElementById("toggleTiles"), toggleMetroButton = document.getElementById("toggleMetro"), toggleTimelineButton = document.getElementById("toggleTimeline"), toggleRadiusButton = document.getElementById("toggleRadius"), resetButton = document.getElementById("reset");
const hoverHighlight = document.getElementById("hoverHighlight"), hoverSubHighlightGroup = document.getElementById("hoverSubHighlightGroup"), hoverSubHighlight = document.getElementById("hoverSubHighlight"), selectedHighlight = document.getElementById("selectedHighlight"), selectedPulse = document.getElementById("selectedPulse");
const tooltip = document.getElementById("tooltip"), selected = document.getElementById("selected"), rows = document.getElementById("rows"), search = document.getElementById("search"), searchClear = document.getElementById("searchClear"), provFilter = document.getElementById("provFilter"), cityLabels = document.getElementById("cityLabels");
const legendTitleEl = document.getElementById("legendTitle"), legendDistBarEl = document.getElementById("legendDistBar"), swatchesEl = document.getElementById("swatches"), legendLabelsEl = document.getElementById("legendLabels"), clearBinFilterBtn = document.getElementById("clearBinFilter"), legendFilterTipEl = document.getElementById("legendFilterTip");
const scaleModeAutoBtn = document.getElementById("scaleModeAuto"), scaleModeGlobalBtn = document.getElementById("scaleModeGlobal"), scaleModeViewportBtn = document.getElementById("scaleModeViewport"), toggleRangeDimBtn = document.getElementById("toggleRangeDim");
const bgFocusBtn = document.getElementById("bgFocusBtn"), bgModeAutoBtn = document.getElementById("bgModeAuto"), bgModeMicroBtn = document.getElementById("bgModeMicro"), bgModeMacroBtn = document.getElementById("bgModeMacro"), legendLineSampleEl = document.getElementById("legendLineSample");
const tileStyleCleanBtn = document.getElementById("tileStyleClean"), tileStyleAmapBtn = document.getElementById("tileStyleAmap"), tileAttributionEl = document.getElementById("tileAttribution");
const rangeMinSlider = document.getElementById("rangeMinSlider"), rangeMaxSlider = document.getElementById("rangeMaxSlider"), dualTrackFill = document.getElementById("dualTrackFill"), rangeMinValEl = document.getElementById("rangeMinVal"), rangeMaxValEl = document.getElementById("rangeMaxVal");
const scaleBadge = document.getElementById("scaleBadge"), toastEl = document.getElementById("toast");
const compareDock = document.getElementById("compareDock"), compareSheet = document.getElementById("compareSheet"), compareCountEl = document.getElementById("compareCount");
const timelineDock = document.getElementById("timelineDock"), tlPlayBtn = document.getElementById("tlPlayBtn"), tlPlayIcon = document.getElementById("tlPlayIcon"), tlMonthLabel = document.getElementById("tlMonthLabel"), tlSlider = document.getElementById("tlSlider"), tlModeBtn = document.getElementById("tlModeBtn");
const radiusPopover = document.getElementById("radiusPopover"), radiusAnchorInfo = document.getElementById("radiusAnchorInfo"), radiusRingStats = document.getElementById("radiusRingStats"), radiusArbitrage = document.getElementById("radiusArbitrage");
const kpiScopeTitleEl = document.getElementById("kpiScopeTitle"), toggleKpiViewportBtn = document.getElementById("toggleKpiViewport"), favScopeBtn = document.getElementById("favScopeBtn");

const basePathsByProv = new Map();
regions.forEach(r => {
  r.el = document.getElementById(r.id);
  if (r.el && r.province) {
    if (!basePathsByProv.has(r.province)) basePathsByProv.set(r.province, []);
    basePathsByProv.get(r.province).push(r.el);
  }
});
let regionEls = regions.map(r => r.el).filter(Boolean);
let labelItems = Array.from(document.querySelectorAll(".cityLabel, .detailLabel")).map(el => {
  const id = el.dataset.id || "";
  const place = id ? placeById.get(id) : null;
  const isCity = el.classList.contains("cityLabel");
  return {
    el,
    place,
    isCity,
    x: Number(el.getAttribute("x")),
    y: Number(el.getAttribute("y")),
    minScale: isCity ? 0 : Number(el.dataset.minScale || 1.8),
    priority: isCity ? 1e9 : (place?.price || 0) * (place?.inherited ? 0.35 : 1),
  };
});

let state = { scale: 1, x: 0, y: 0 };
let metricMode = "resale", activeBin = -1, kpiViewportLinked = true;
let timelineActive = false, tlMonths = [], tlIndex = 11, tlMode = "price", tlTimer = 0;
let commuteActive = false, commuteAnchor = null;
let favKeys = new Set();
try {
  const savedFavs = JSON.parse(localStorage.getItem("atlas-favs") || "[]");
  if (Array.isArray(savedFavs)) favKeys = new Set(savedFavs.filter(k => typeof k === "string" && /^[^|]{1,64}\|[^|]{1,64}$/.test(k)));
} catch (_) {}
let scopeMode = "all", sortMode = "metricDesc", activeId = null, labelsVisible = true, fineModeEnabled = true, tilesVisible = false;
let compareIds = [], compareOpen = false, calcArea = 90, calcDown = 0.15, calcRate = 3.0;
let trendsCache = null, trendsLoading = null, streetPlatesCache = null, streetPlatesLoading = null, plateSearchIndex = [], scsFocused = false;
let selectedPlateInfo = null;
let overlayOpacity = Number(overlayOpacityInput.value) / 100;
let dragging = false, last = null, activePointers = new Map(), pinch = null, tapCandidate = null, lastPointerType = "mouse";
let lastTileKey = "", pendingTileKey = "", tileLoadToken = 0, activeTileBuffer = 0;
let renderFrame = 0, renderForceLabels = false, renderImmediateTiles = false, renderDeferHeavy = false;
let tileUpdateTimer = 0, viewportSettleTimer = 0, searchDebounce = 0, tooltipPlaceId = "", lastTooltipRenderCtx = null, viewMetricCache = null, moveAnimationToken = 0;
let hoverRafId = 0, pendingHoverJob = null, currentHoverId = "", currentSubHoverKey = "", currentSubHoverKind = "", tipBoxSize = { w: 330, h: 210 };
let rowsRenderLimit = 120, lastRowCommHits = [], lastRowPlateHits = [], lastRowMetroHits = [], lastRowFiltered = [];
let colorScaleMode = "auto"; // "auto" | "viewport" | "global" | "custom" | "locked"
let rangeFilterDim = false;
let dynamicColorCfg = null, lastViewportRangeKey = "", lastAutoScaleRange = null, scaleDragRaf = 0, dragSampleCache = null, dragSampleTs = 0;
let regionBgMode = "auto"; // "auto" | "micro" | "macro"
let lastFocusMix = 0;
let baseTileStyle = "clean"; // "clean" (Tencent neutral light / dark night) | "amap" (AMap classic)
try {
  const savedTs = localStorage.getItem("atlas-tile-style");
  if (savedTs === "clean" || savedTs === "amap") baseTileStyle = savedTs;
} catch (_) {}
const LABEL_CFG_KEY = "atlas-label-cfg-v1";
const LABEL_CFG_DEFAULTS = {
  master: 1.0,
  density: 1.0,
  autoMode: "smart",
  content: "both",
  origin: "auto",
  region: 1.0,
  street: 1.0,
  comm: 1.0,
  metro: 1.0,
  poi: 1.0,
  poiIcon: 1.0,
  poiSymbolsOnly: false,
  visRegion: true,
  visStreet: true,
  visComm: true,
  visMetro: true,
  visPoi: true,
};
let labelCfg = { ...LABEL_CFG_DEFAULTS };
let labelDragRaf = 0;
const mountedDistrictClips = new Set();
let lastStreetZoneKey = "";
let detailDatasetEls = [], underlaySealItems = [], coveredProvinces = new Set();
const loadedDetailSources = new Set(), loadingDetailSources = new Map();

function fmt(v) { return Number(v).toLocaleString("zh-CN"); }
const wanFormatters = [1, 2].map(maximumFractionDigits => new Intl.NumberFormat("zh-CN", { maximumFractionDigits }));
function fmtWan(v, decimals) {
  const w = Number(v) / 10000;
  return wanFormatters[decimals === 2 || w < 1 ? 1 : 0].format(w) + "万";
}
function escapeHtml(v) { return String(v ?? "").replace(/[&<>"]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch])); }
function pctNum(raw) {
  if (raw === undefined || raw === null || raw === "" || String(raw).includes("--") || String(raw).includes("估算")) return null;
  if (!/\d/.test(String(raw))) return null;
  const n = Number(String(raw).replace("%", "").replace(/[^\d.+-]/g, ""));
  return Number.isFinite(n) ? n : null;
}
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add("show");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => toastEl.classList.remove("show"), 2200);
}

function isInherited(r) { return !!(r && (r.inherited || r.dataLevel === "city-inherited" || String(r.quality || "").includes("用于区县底色"))); }
function isSupplement(r) { return !!(r && (r.dataLevel === "district-supplement" || (r.supplemental && !isInherited(r)))); }
function levelText(r) {
  if (!r?.price) return r?.newPrice ? "仅新房" : "待补充";
  if (r.stat) return isInherited(r) ? "上级参考" : r.stat.key === "tw" ? "登记样本" : "统计折算";
  if (isInherited(r)) return "沿用市均";
  if (isSupplement(r)) return "补充折算";
  if (r.dataLevel === "district" || String(r.quality || "").includes("区县")) return "区县样本";
  return "城市样本";
}
function levelClass(r) {
  if (isInherited(r)) return "levelBadge inherited";
  if (isSupplement(r)) return "levelBadge supplement";
  if (r.dataLevel === "district" || String(r.quality || "").includes("区县")) return "levelBadge district";
  return "levelBadge";
}

function favKeyOf(r) { return r ? `${r.city}|${r.formerName || r.name}` : ""; }
function isFav(r) { return !!(r && favKeys.has(favKeyOf(r))); }
function syncFavBadge() {
  if (favScopeBtn) favScopeBtn.textContent = favKeys.size ? `已收藏 (${favKeys.size})` : "已收藏";
}
async function loadSavedDistricts() {
  const provinces = new Set();
  for (const key of favKeys) {
    const [city, name] = key.split("|");
    if (!name || places.some(r => favKeyOf(r) === key)) continue;
    const target = city.replace(/市$/, "") + name;
    for (const source of detailSources) {
      if (source.names?.split("|").includes(target)) provinces.add(source);
    }
  }
  if (!provinces.size) return;
  const ok = await Promise.all([...provinces].map(loadDetailSource));
  if (scopeMode === "fav" && ok.includes(false)) showToast("部分收藏区县暂时无法加载，请稍后再试");
}
function toggleFav(r) {
  if (!r) return;
  const k = favKeyOf(r);
  if (favKeys.has(k)) { favKeys.delete(k); showToast("已取消收藏"); }
  else { favKeys.add(k); showToast("已加入区域收藏夹"); }
  try { localStorage.setItem("atlas-favs", JSON.stringify([...favKeys])); } catch (_) {}
  syncFavBadge();
  if (activeId === r.id) renderDossier(r);
  if (scopeMode === "fav") renderRows(search.value);
}
