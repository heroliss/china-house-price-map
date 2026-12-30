const METRIC_CONFIGS = {
  resale: {
    title: "二手住宅挂牌均价（万/㎡）",
    short: "二手挂牌",
    unit: "元/㎡",
    breaks: [0, 5500, 8000, 12000, 18000, 30000, 55000, 90000, 250000],
    colors: ["#21558a", "#2e84be", "#38b6ad", "#7ed18b", "#f2c14e", "#ef7c33", "#d63b36", "#821435"],
    labels: ["<0.55万", "0.55-0.8", "0.8-1.2", "1.2-1.8", "1.8-3.0", "3.0-5.5", "5.5-9.0", "9.0万+"],
    getValue: r => r.resalePrice || r.price || null,
    fmtMap: v => fmtWan(v),
    fmtRow: v => fmt(v) + " 元/㎡",
  },
  newPrice: {
    title: "新建商品住宅均价（万/㎡）",
    short: "新房均价",
    unit: "元/㎡",
    breaks: [0, 5500, 8000, 12000, 18000, 30000, 55000, 90000, 250000],
    colors: ["#21558a", "#2e84be", "#38b6ad", "#7ed18b", "#f2c14e", "#ef7c33", "#d63b36", "#821435"],
    labels: ["<0.55万", "0.55-0.8", "0.8-1.2", "1.2-1.8", "1.8-3.0", "3.0-5.5", "5.5-9.0", "9.0万+"],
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
    title: "住宅价格同比涨跌幅（%，红涨绿跌）",
    short: "同比涨跌",
    unit: "%",
    breaks: [-100, -14, -9, -4, -0.5, 0.5, 3.5, 8, 500],
    colors: ["#0b6b53", "#1c9675", "#68c2a6", "#bce4d6", "#dfe6ea", "#f8c3b6", "#e77962", "#c4382c"],
    labels: ["<-14%", "-14~-9%", "-9~-4%", "-4~-0.5%", "持平", "+0.5~3.5%", "+3.5~8%", ">+8%"],
    getValue: r => pctNum(r.yoy ?? r.mom),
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
    title: "距近十年房价峰值回撤幅度（%，深绿超跌·红抗跌）",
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
    title: "一二手价差率（(新房-二手)/二手，蓝倒挂·橙溢价）",
    short: "一二手价差",
    unit: "%",
    breaks: [-100, -16, -8, -2, 3, 12, 22, 35, 300],
    colors: ["#1d5f8a", "#3a89b8", "#7ec4cf", "#d9e6eb", "#f4dca6", "#ee9f5c", "#d65a47", "#8a1c33"],
    labels: ["<-16%倒挂", "-16~-8%", "-8~-2%", "基本持平", "+3~12%", "+12~22%", "+22~35%", ">+35%溢价"],
    getValue: r => (r.newPrice && r.price ? Number((((r.newPrice - r.price) / r.price) * 100).toFixed(1)) : null),
    fmtMap: v => (v >= 0 ? "+" : "") + v.toFixed(1) + "%",
    fmtRow: v => (v >= 0 ? "+" : "") + v.toFixed(1) + "%",
  },
};

const TIMELINE_CUM_CFG = {
  title: "近12个月区间累计涨跌幅（%，红涨绿跌）",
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
const svg = document.getElementById("map"), viewport = document.getElementById("viewport"), mapShell = document.querySelector(".mapShell");
const tileBuffers = [document.getElementById("tileLayerA"), document.getElementById("tileLayerB")];
const detailLayer = document.getElementById("detailLayer"), detailBoundaries = document.getElementById("detailBoundaries"), streetZoneDefs = document.getElementById("streetZoneDefs"), streetZoneLayer = document.getElementById("streetZoneLayer"), streetZoneBoundaries = document.getElementById("streetZoneBoundaries"), commuteRingLayer = document.getElementById("commuteRingLayer"), commuteOriginLayer = document.getElementById("commuteOriginLayer"), dynamicLabels = document.getElementById("dynamicLabels"), streetPlateLayer = document.getElementById("streetPlateLayer");
const overlayOpacityInput = document.getElementById("overlayOpacity"), overlayOpacityValue = document.getElementById("overlayOpacityValue");
const labelScaleInput = document.getElementById("labelScale"), labelScaleValue = document.getElementById("labelScaleValue");
const labelDensityInput = document.getElementById("labelDensity"), labelDensityValue = document.getElementById("labelDensityValue");
const labelPopover = document.getElementById("labelPopover"), toggleLabelPanelBtn = document.getElementById("toggleLabelPanel");
const lblAutoSmartBtn = document.getElementById("lblAutoSmart"), lblAutoStrongBtn = document.getElementById("lblAutoStrong"), lblAutoFixedBtn = document.getElementById("lblAutoFixed");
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

const collator = new Intl.Collator("zh-Hans-CN");
const labelScaleBase = 1.38;
let state = { scale: 1, x: 0, y: 0 };
let metricMode = "resale", activeBin = -1, budgetActive = false, budgetMaxUnitPrice = Infinity;
let smartActive = false, smartProfile = "", kpiViewportLinked = true;
let timelineActive = false, tlMonths = [], tlIndex = 11, tlMode = "price", tlTimer = 0;
let commuteActive = false, commuteAnchor = null;
let favKeys = new Set();
try {
  const savedFavs = JSON.parse(localStorage.getItem("atlas-favs") || "[]");
  if (Array.isArray(savedFavs)) favKeys = new Set(savedFavs);
} catch (_) {}
let scopeMode = "all", sortMode = "metricDesc", activeId = null, labelsVisible = true, fineModeEnabled = true, tilesVisible = false;
let compareIds = [], compareOpen = false, calcArea = 90, calcDown = 0.15, calcRate = 3.0;
let trendsCache = null, trendsLoading = null, streetPlatesCache = null, streetPlatesLoading = null, plateSearchIndex = [], scsFocused = false;
let selectedPlateInfo = null;
let overlayOpacity = Number(overlayOpacityInput.value) / 100, labelScale = (Number(labelScaleInput.value) / 100) * labelScaleBase;
let dragging = false, last = null, activePointers = new Map(), pinch = null, tapCandidate = null, lastPointerType = "mouse";
let lastTileKey = "", pendingTileKey = "", tileLoadToken = 0, activeTileBuffer = 0;
let renderFrame = 0, renderForceLabels = false, renderImmediateTiles = false, renderDeferHeavy = false;
let tileUpdateTimer = 0, labelSettleTimer = 0, viewportSettleTimer = 0, searchDebounce = 0, tooltipPlaceId = "", lastTooltipRenderCtx = null, viewMetricCache = null, moveAnimationToken = 0;
let hoverRafId = 0, pendingHoverJob = null, currentHoverId = "", currentSubHoverKey = "", currentSubHoverKind = "", tipBoxSize = { w: 330, h: 210 };
let rowsRenderLimit = 120, lastRowCommHits = [], lastRowPlateHits = [], lastRowMetroHits = [], lastRowFiltered = [];
let colorScaleMode = "auto"; // "auto" | "viewport" | "global" | "custom"
let customRangeLow = null, customRangeHigh = null, rangeFilterDim = false;
let dynamicColorCfg = null, lastViewportRangeKey = "", lastAutoScaleRange = null, scaleDragRaf = 0, dragSampleCache = null, dragSampleTs = 0;
let regionBgMode = "auto"; // "auto" | "micro" | "macro"
let customOpacityTouched = false, lastFocusMix = 0;
let baseTileStyle = "clean"; // "clean" (Tencent neutral light / dark night) | "amap" (AMap classic)
try {
  const savedTs = localStorage.getItem("atlas-tile-style");
  if (savedTs === "clean" || savedTs === "amap") baseTileStyle = savedTs;
} catch (_) {}
const LABEL_CFG_KEY = "atlas-label-cfg-v1";
const LABEL_CFG_DEFAULTS = {
  master: 1.0,
  density: 1.0,
  autoMode: "smart", // "smart" | "strong" | "fixed"
  region: 1.0,
  street: 1.0,
  comm: 1.0,
  metro: 1.0,
  poi: 1.0,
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
let detailDatasetEls = [], rowEls = [], underlaySealItems = [], coveredProvinces = new Set();
const loadedDetailSources = new Set(), loadingDetailSources = new Set();

function fmt(v) { return Number(v).toLocaleString("zh-CN"); }
function fmtWan(v) { const w = Number(v) / 10000; const d = w < 1 ? 2 : 1; return Number(w.toFixed(d)).toLocaleString("zh-CN", { maximumFractionDigits: d }) + "万"; }
function escapeHtml(v) { return String(v ?? "").replace(/[&<>"]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch])); }
function pctNum(raw) {
  if (raw === undefined || raw === null || raw === "" || String(raw).includes("--") || String(raw).includes("估算")) return null;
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
  if (!r?.price) return "待补充";
  if (isInherited(r)) return "沿用市均";
  if (isSupplement(r)) return "补充折算";
  if (r.dataLevel === "district" || String(r.quality || "").includes("区县")) return "区县实测";
  return "城市实测";
}
function levelClass(r) {
  if (isInherited(r)) return "levelBadge inherited";
  if (isSupplement(r)) return "levelBadge supplement";
  if (r.dataLevel === "district" || String(r.quality || "").includes("区县")) return "levelBadge district";
  return "levelBadge";
}

function favKeyOf(r) { return r ? `${r.city}|${r.name}` : ""; }
function isFav(r) { return !!(r && favKeys.has(favKeyOf(r))); }
function syncFavBadge() {
  if (favScopeBtn) favScopeBtn.textContent = favKeys.size ? `已收藏 (${favKeys.size})` : "已收藏";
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

function computeSmartScore(r, profile = smartProfile) {
  if (!r || !r.price || isInherited(r)) return null;
  const pti = Number.isFinite(r.priceToIncome) ? r.priceToIncome : 11;
  const yld = Number.isFinite(r.rentYield) ? r.rentYield : 2.1;
  const dd = Number.isFinite(r.drawdownPct) ? r.drawdownPct : -18;
  const yoyN = pctNum(r.yoy ?? r.mom) ?? -2;

  const sAfford = Math.max(0, Math.min(100, ((22 - pti) / 17.5) * 100));
  const sPrice = Math.max(0, Math.min(100, ((45000 - r.price) / 40000) * 100));
  const sYield = Math.max(0, Math.min(100, ((yld - 1.1) / 3.2) * 100));
  const sDeep = Math.max(0, Math.min(100, ((-dd - 5) / 38) * 100));
  const sStab = Math.max(0, Math.min(100, ((yoyN + 14) / 20) * 100));

  let raw = 50;
  if (profile === "afford") raw = sAfford * 0.55 + sPrice * 0.25 + sYield * 0.20;
  else if (profile === "yield") raw = sYield * 0.62 + sStab * 0.20 + sAfford * 0.18;
  else if (profile === "value") raw = sDeep * 0.52 + sYield * 0.30 + sAfford * 0.18;
  return Math.round(Math.max(10, Math.min(99, raw)));
}

function baseColorConfig() {
  if (timelineActive && tlMode === "cumChg") return TIMELINE_CUM_CFG;
  if (timelineActive) return metricMode === "newPrice" ? METRIC_CONFIGS.newPrice : METRIC_CONFIGS.resale;
  return METRIC_CONFIGS[metricMode];
}

function getBaseMetricDomainKnots(baseCfg) {
  const b = baseCfg.breaks;
  const k = [...b];
  if (timelineActive && tlMode === "cumChg") { k[0] = -20; k[8] = 14; }
  else if (metricMode === "resale" || metricMode === "newPrice") { k[0] = 2500; k[8] = 220000; }
  else if (metricMode === "estRent") { k[0] = Math.round(b[1] * 0.45); k[8] = Math.round(b[7] * 2.5); }
  else if (metricMode === "yoy") { k[0] = -24; k[8] = 18; }
  else if (metricMode === "rentYield") { k[0] = 0.8; k[8] = 5.5; }
  else if (metricMode === "priceToIncome") { k[0] = 2.5; k[8] = 32; }
  else if (metricMode === "drawdown") { k[0] = -55; k[8] = 4; }
  else if (metricMode === "spread") { k[0] = -28; k[8] = 55; }
  return k;
}

function niceMetricVal(val) {
  if (timelineActive && tlMode === "cumChg") return Number(val.toFixed(1));
  if (metricMode === "resale" || metricMode === "newPrice") {
    if (val < 10000) return Math.round(val / 200) * 200;
    if (val < 40000) return Math.round(val / 500) * 500;
    if (val < 100000) return Math.round(val / 500) * 500;
    return Math.round(val / 1000) * 1000;
  }
  if (metricMode === "estRent") return Math.max(100, Math.round(val / 50) * 50);
  if (metricMode === "rentYield") return Number(val.toFixed(2));
  return Number(val.toFixed(1));
}

function niceBreakVal(val, span) {
  if (timelineActive && tlMode === "cumChg") return Number(val.toFixed(1));
  if (metricMode === "resale" || metricMode === "newPrice") {
    const q = span <= 4500 ? 100 : span <= 12000 ? 200 : span <= 32000 ? 500 : span <= 85000 ? 1000 : 2000;
    return Math.max(1000, Math.round(val / q) * q);
  }
  if (metricMode === "estRent") {
    const q = span <= 800 ? 20 : span <= 2500 ? 50 : 100;
    return Math.max(100, Math.round(val / q) * q);
  }
  if (metricMode === "rentYield") return Number(val.toFixed(2));
  return Number(val.toFixed(1));
}

function minBreakStep(span) {
  if (timelineActive && tlMode === "cumChg") return 0.2;
  if (metricMode === "resale" || metricMode === "newPrice") {
    return span <= 4500 ? 100 : span <= 12000 ? 200 : span <= 32000 ? 500 : 1000;
  }
  if (metricMode === "estRent") return span <= 800 ? 20 : 50;
  if (metricMode === "rentYield") return 0.05;
  return 0.2;
}

function minMetricSpan() {
  if (timelineActive && tlMode === "cumChg") return 2.5;
  if (metricMode === "resale" || metricMode === "newPrice") return 1800;
  if (metricMode === "estRent") return 360;
  if (metricMode === "rentYield") return 0.4;
  if (metricMode === "priceToIncome") return 2.0;
  return 4.0;
}

function fmtScaleTick(val, withUnit = false) {
  if (timelineActive && tlMode === "cumChg") return (val >= 0 ? "+" : "") + val.toFixed(1) + (withUnit ? "%" : "");
  if (metricMode === "resale" || metricMode === "newPrice") {
    const w = val / 10000;
    const d = Math.abs(w * 10 - Math.round(w * 10)) > 0.04 ? 2 : (w < 1 ? 2 : 1);
    const s = Number(w.toFixed(d)).toString();
    return withUnit ? `${s}万` : s;
  }
  if (metricMode === "estRent") {
    if (val >= 10000) return (val / 10000).toFixed(1).replace(/\.0$/, "") + "万";
    if (val >= 1000) return (val / 1000).toFixed(1).replace(/\.0$/, "") + "k";
    return String(Math.round(val));
  }
  if (metricMode === "rentYield") return val.toFixed(2).replace(/0$/, "") + (withUnit ? "%" : "");
  if (metricMode === "priceToIncome") return val.toFixed(1).replace(/\.0$/, "") + (withUnit ? "年" : "");
  return (val > 0 ? "+" : "") + val.toFixed(1).replace(/\.0$/, "") + (withUnit ? "%" : "");
}

function sliderPosToMetricVal(pos, baseCfg) {
  const k = getBaseMetricDomainKnots(baseCfg);
  const t = Math.max(0, Math.min(1, Number(pos) / 1000));
  const scaled = t * 8;
  const idx = Math.min(7, Math.floor(scaled));
  const frac = scaled - idx;
  return niceMetricVal(k[idx] + (k[idx + 1] - k[idx]) * frac);
}

function metricValToSliderPos(val, baseCfg) {
  const k = getBaseMetricDomainKnots(baseCfg);
  if (val <= k[0]) return 0;
  if (val >= k[8]) return 1000;
  for (let i = 0; i < 8; i += 1) {
    if (val >= k[i] && val <= k[i + 1]) {
      const frac = (val - k[i]) / Math.max(1e-9, k[i + 1] - k[i]);
      return Math.round(((i + frac) / 8) * 1000);
    }
  }
  return 1000;
}

function sampleQuantileSorted(arr, frac) {
  if (!arr.length) return 0;
  const pos = Math.max(0, Math.min(1, frac)) * (arr.length - 1);
  const i0 = Math.floor(pos), i1 = Math.min(arr.length - 1, i0 + 1);
  return arr[i0] + (arr[i1] - arr[i0]) * (pos - i0);
}

function buildCustomColorConfig(baseCfg, lowVal, highVal, sortedSamples = null, quantileWeight = 0.50) {
  const span = Math.max(minMetricSpan(), highVal - lowVal);
  const lo = niceBreakVal(lowVal, span);
  const hi = Math.max(lo + minMetricSpan(), niceBreakVal(lo + span, span));
  const effSpan = hi - lo;
  const stepQ = minBreakStep(effSpan);
  const inRange = Array.isArray(sortedSamples) && sortedSamples.length >= 6 && quantileWeight > 0
    ? sortedSamples.filter(v => v >= lo && v <= hi)
    : [];
  const useQ = inRange.length >= 6 && quantileWeight > 0;

  const mids = [lo];
  for (let i = 1; i <= 5; i += 1) {
    const frac = i / 6;
    const linVal = lo + effSpan * frac;
    const raw = useQ ? (linVal * (1 - quantileWeight) + sampleQuantileSorted(inRange, frac) * quantileWeight) : linVal;
    mids.push(niceBreakVal(raw, effSpan));
  }
  mids.push(hi);

  // Enforce strict monotonicity across all 7 knots so zero duplicate tick labels occur
  const minGap = Math.min(stepQ, effSpan / 7);
  for (let i = 1; i <= 5; i += 1) {
    if (mids[i] <= mids[i - 1] + minGap * 0.5) mids[i] = Number((mids[i - 1] + minGap).toFixed(2));
  }
  for (let i = 5; i >= 1; i -= 1) {
    if (mids[i] >= mids[i + 1] - minGap * 0.5) mids[i] = Number((mids[i + 1] - minGap).toFixed(2));
  }

  const breaks = [baseCfg.breaks[0], ...mids, baseCfg.breaks[8]];
  const labels = [
    `<${fmtScaleTick(mids[0], true)}`,
    `${fmtScaleTick(mids[0])}-${fmtScaleTick(mids[1])}`,
    `${fmtScaleTick(mids[1])}-${fmtScaleTick(mids[2])}`,
    `${fmtScaleTick(mids[2])}-${fmtScaleTick(mids[3])}`,
    `${fmtScaleTick(mids[3])}-${fmtScaleTick(mids[4])}`,
    `${fmtScaleTick(mids[4])}-${fmtScaleTick(mids[5])}`,
    `${fmtScaleTick(mids[5])}-${fmtScaleTick(mids[6])}`,
    `${fmtScaleTick(mids[6], true)}+`,
  ];
  return { ...baseCfg, breaks, labels, rangeLow: lo, rangeHigh: hi, isDynamic: true };
}

function activeColorConfig() {
  const base = baseColorConfig();
  if (colorScaleMode !== "global" && dynamicColorCfg && dynamicColorCfg._baseRef === base) {
    return dynamicColorCfg;
  }
  return base;
}

const parsedHexRgbCache = new Map();
function hexToRgbTuple(hex) {
  let c = parsedHexRgbCache.get(hex);
  if (c) return c;
  const h = String(hex || "#38b6ad").replace("#", "");
  c = [parseInt(h.slice(0, 2), 16) || 0, parseInt(h.slice(2, 4), 16) || 0, parseInt(h.slice(4, 6), 16) || 0];
  parsedHexRgbCache.set(hex, c);
  return c;
}

function interpolateColorFromCfg(val, cfg) {
  if (val === null || val === undefined || !Number.isFinite(val)) return null;
  if (!cfg.isDynamic) {
    const idx = binIndexFor(val, cfg);
    return idx >= 0 ? cfg.colors[idx] : null;
  }
  // C0-continuous piecewise RGB interpolation across actual quantile-spaced knots breaks[1..7]
  const b = cfg.breaks;
  const lastColorIdx = cfg.colors.length - 1;
  let pos = 0;
  if (val <= b[1]) {
    const tailLo = Math.max(1e-6, b[2] - b[1]);
    pos = 0.5 * Math.max(0, 1 + (val - b[1]) / tailLo);
  } else if (val >= b[7]) {
    const tailHi = Math.max(1e-6, b[7] - b[6]);
    pos = 6.5 + 0.5 * Math.min(1, (val - b[7]) / tailHi);
  } else {
    for (let k = 1; k <= 6; k += 1) {
      if (val <= b[k + 1] || k === 6) {
        const u = Math.max(0, Math.min(1, (val - b[k]) / Math.max(1e-9, b[k + 1] - b[k])));
        pos = (k - 0.5) + u;
        break;
      }
    }
  }
  pos = Math.max(0, Math.min(lastColorIdx, pos));
  const i0 = Math.floor(pos), i1 = Math.min(lastColorIdx, i0 + 1);
  const t = pos - i0;
  const cA = hexToRgbTuple(cfg.colors[i0]), cB = hexToRgbTuple(cfg.colors[i1]);
  const r = Math.round(cA[0] + (cB[0] - cA[0]) * t);
  const g = Math.round(cA[1] + (cB[1] - cA[1]) * t);
  const bl = Math.round(cA[2] + (cB[2] - cA[2]) * t);
  return `rgb(${r},${g},${bl})`;
}

function metricColorForUnitPrice(unitPrice, dist = null) {
  if (!unitPrice || !Number.isFinite(unitPrice)) return "#38b6ad";
  const cfg = activeColorConfig();
  let val = unitPrice;
  if (!timelineActive && metricMode === "estRent" && typeof estMonthlyRentFromUnit === "function") {
    val = estMonthlyRentFromUnit(unitPrice, dist ? effectiveRentYield(dist) : 2.15);
  } else if (!timelineActive && metricMode === "newPrice" && dist?.newPrice && dist?.price) {
    val = Math.round(unitPrice * (dist.newPrice / dist.price));
  } else if (!timelineActive && metricMode !== "resale" && metricMode !== "newPrice" && dist) {
    val = effectiveMetricValue(dist);
  }
  return interpolateColorFromCfg(val, cfg) || colorForResaleVal(unitPrice);
}

function syncDualSliderDom() {
  if (!rangeMinSlider || !rangeMaxSlider || !dualTrackFill) return;
  const base = baseColorConfig();
  const cfg = activeColorConfig();
  const lo = cfg.isDynamic ? cfg.rangeLow : base.breaks[1];
  const hi = cfg.isDynamic ? cfg.rangeHigh : base.breaks[7];
  const pMin = cfg.isDynamic ? metricValToSliderPos(lo, base) : 0;
  const pMax = cfg.isDynamic ? metricValToSliderPos(hi, base) : 1000;
  rangeMinSlider.value = String(pMin);
  rangeMaxSlider.value = String(pMax);
  dualTrackFill.style.left = (pMin / 10).toFixed(1) + "%";
  dualTrackFill.style.right = (100 - pMax / 10).toFixed(1) + "%";
  const stops = base.colors.join(",");
  dualTrackFill.style.background = `linear-gradient(90deg, ${stops})`;
  if (rangeMinValEl) rangeMinValEl.textContent = fmtScaleTick(lo, true);
  if (rangeMaxValEl) rangeMaxValEl.textContent = fmtScaleTick(hi, true) + (cfg.isDynamic ? "" : "+");
  if (scaleModeAutoBtn) scaleModeAutoBtn.classList.toggle("active", colorScaleMode === "auto");
  if (scaleModeGlobalBtn) scaleModeGlobalBtn.classList.toggle("active", colorScaleMode === "global");
  if (scaleModeViewportBtn) scaleModeViewportBtn.classList.toggle("active", colorScaleMode === "viewport");
  if (toggleRangeDimBtn) toggleRangeDimBtn.classList.toggle("active", rangeFilterDim);
}

function collectVisibleMetricSamples() {
  const vb = visibleContentBounds();
  const vals = [];
  if (fineModeEnabled && state.scale >= 36 && (metricMode === "resale" || metricMode === "newPrice" || metricMode === "estRent") && !timelineActive) {
    if (typeof renderedCommPinsByKey !== "undefined") {
      for (const pin of renderedCommPinsByKey.values()) {
        if (!pin.price || !pin.pt) continue;
        if (pin.pt.x < vb.minX || pin.pt.x > vb.maxX || pin.pt.y < vb.minY || pin.pt.y > vb.maxY) continue;
        let v = pin.price;
        if (metricMode === "estRent" && typeof estMonthlyRentFromUnit === "function") {
          v = estMonthlyRentFromUnit(pin.price, pin.estRentYield || effectiveRentYield(pin.dist));
        } else if (metricMode === "newPrice" && pin.dist?.newPrice && pin.dist?.price) {
          v = Math.round(pin.price * (pin.dist.newPrice / pin.dist.price));
        }
        if (Number.isFinite(v)) { vals.push(v); vals.push(v); }
      }
    }
    if (typeof renderedCompoundsByKey !== "undefined") {
      for (const c of renderedCompoundsByKey.values()) {
        if (!c.unitPrice || !c.cPt) continue;
        if (c.cPt.x < vb.minX || c.cPt.x > vb.maxX || c.cPt.y < vb.minY || c.cPt.y > vb.maxY) continue;
        let v = c.unitPrice;
        if (metricMode === "estRent" && typeof estMonthlyRentFromUnit === "function") {
          v = estMonthlyRentFromUnit(c.unitPrice, effectiveRentYield(c.dist));
        } else if (metricMode === "newPrice" && c.dist?.newPrice && c.dist?.price) {
          v = Math.round(c.unitPrice * (c.dist.newPrice / c.dist.price));
        }
        if (Number.isFinite(v)) vals.push(v);
      }
    }
  }
  if (vals.length < 5 && fineModeEnabled && state.scale >= 8.5 && streetPlatesCache && streetZoneLayer) {
    const zones = streetZoneLayer.querySelectorAll(".streetZone");
    for (let i = 0; i < zones.length; i += 1) {
      const r = placeById.get(zones[i].dataset.distId);
      const sub = r ? getDistrictSubItems(r) : null;
      const pIdx = Number(zones[i].dataset.plateIdx);
      const pl = sub?.items?.[pIdx];
      const cells = sub ? computeStreetSeedsForDistrict(r, sub) : null;
      const cell = cells?.[pIdx];
      if (cell && (cell.lx < vb.minX || cell.lx > vb.maxX || cell.ly < vb.minY || cell.ly > vb.maxY)) continue;
      const v = streetMetricValueForFilter(r, pl);
      if (Number.isFinite(v)) vals.push(v);
    }
  }
  if (vals.length < 4) {
    const wantDetail = fineModeEnabled && state.scale >= 2.8 && coveredProvinces.size > 0;
    for (let i = 0; i < places.length; i += 1) {
      const r = places[i];
      if (wantDetail && r.dataLevel === "city" && coveredProvinces.has(r.province)) continue;
      if (!wantDetail && r.dataLevel !== "city") continue;
      if (r.cx < vb.minX || r.cx > vb.maxX || r.cy < vb.minY || r.cy > vb.maxY) continue;
      const v = effectiveMetricValue(r);
      if (Number.isFinite(v)) vals.push(v);
    }
  }
  return vals;
}

function fastRecolorVisibleMap() {
  const cfg = activeColorConfig();
  for (let i = 0; i < places.length; i += 1) {
    const r = places[i];
    if (r.el && !r.el.classList.contains("coveredByDetail")) r.el.setAttribute("fill", fillForPlace(r));
  }
  for (let i = 0; i < underlaySealItems.length; i += 1) {
    const u = underlaySealItems[i];
    if (u.el) u.el.setAttribute("fill", fillForPlace(u.place));
  }
  if (streetZoneLayer) {
    const zones = streetZoneLayer.querySelectorAll(".streetZone");
    for (let i = 0; i < zones.length; i += 1) {
      const z = zones[i];
      const r = placeById.get(z.dataset.distId);
      const sub = r ? getDistrictSubItems(r) : null;
      const pl = sub?.items?.[Number(z.dataset.plateIdx)];
      z.setAttribute("fill", fillForStreetPlate(r, pl));
    }
  }
  if (typeof microFootprintLayer !== "undefined" && microFootprintLayer && typeof renderedCompoundsByKey !== "undefined") {
    const comps = microFootprintLayer.querySelectorAll(".resCompound");
    for (let i = 0; i < comps.length; i += 1) {
      const el = comps[i];
      const c = renderedCompoundsByKey.get(el.dataset.compkey);
      if (c?.unitPrice) el.setAttribute("fill", metricColorForUnitPrice(c.unitPrice, c.dist));
    }
    if (typeof lastMicroPolySig !== "undefined") lastMicroPolySig = "";
  }
  if (streetPlateLayer) {
    const nodes = streetPlateLayer.querySelectorAll(".plateNode");
    for (let i = 0; i < nodes.length; i += 1) {
      const n = nodes[i];
      if (n.dataset.official === "1") continue;
      const r = placeById.get(n.dataset.distId);
      const sub = r ? getDistrictSubItems(r) : null;
      const pl = sub?.items?.[Number(n.dataset.plateIdx)];
      const marker = n.querySelector("polygon") || n.querySelector("circle");
      if (marker && pl?.p) marker.setAttribute("fill", metricColorForUnitPrice(pl.p, r));
    }
  }
  if (typeof communityPinLayer !== "undefined" && communityPinLayer && typeof renderedCommPinsByKey !== "undefined") {
    const pins = communityPinLayer.querySelectorAll(".xqPinNode:not(.active)");
    for (let i = 0; i < pins.length; i += 1) {
      const el = pins[i];
      const pin = renderedCommPinsByKey.get(el.dataset.xqkey);
      if (!pin?.price) continue;
      const col = metricColorForUnitPrice(pin.price, pin.dist);
      const tip = el.querySelector(".xqPinTip");
      const bar = el.querySelector(".xqPinBar");
      if (tip) tip.setAttribute("fill", col);
      if (bar) bar.setAttribute("fill", col);
    }
  }
  if (rangeFilterDim) currentFilteredList(search.value);
  legendLabelsEl.innerHTML = cfg.labels.map(l => "<span>" + escapeHtml(l) + "</span>").join("");
  if (swatchesEl) {
    const btns = swatchesEl.querySelectorAll(".swatchBtn");
    for (let i = 0; i < btns.length && i < cfg.labels.length; i += 1) {
      btns[i].title = "点击筛选 " + cfg.labels[i];
    }
  }
  updateLegendDistBar();
}

function snapCustomRangeToViewport() {
  const base = baseColorConfig();
  const samples = collectVisibleMetricSamples();
  if (samples.length < 3) {
    showToast("当前画面可采样样本不足，请先放大或平移至有数据区域");
    return;
  }
  samples.sort((a, b) => a - b);
  const lo = sampleQuantileSorted(samples, 0.06);
  const hi = sampleQuantileSorted(samples, 0.94);
  colorScaleMode = "custom";
  activeBin = -1;
  dynamicColorCfg = buildCustomColorConfig(base, lo, hi, samples, 0.45);
  dynamicColorCfg._baseRef = base;
  customRangeLow = dynamicColorCfg.rangeLow;
  customRangeHigh = dynamicColorCfg.rangeHigh;
  syncDualSliderDom();
  renderCustomScaleTip();
  fastRecolorVisibleMap();
  showToast(`已将自定义色阶贴合至当前视野 (${fmtScaleTick(dynamicColorCfg.rangeLow, true)} ~ ${fmtScaleTick(dynamicColorCfg.rangeHigh, true)})`);
}

function renderCustomScaleTip() {
  if (!legendFilterTipEl || !dynamicColorCfg) return;
  legendFilterTipEl.innerHTML =
    `自定义 (${fmtScaleTick(dynamicColorCfg.rangeLow, true)}~${fmtScaleTick(dynamicColorCfg.rangeHigh, true)}) ` +
    '<button type="button" class="linkBtn" id="snapRangeBtn">贴合画面</button>';
  const sb = document.getElementById("snapRangeBtn");
  if (sb) sb.onclick = snapCustomRangeToViewport;
}

function setColorScaleMode(nextMode, silent = false) {
  colorScaleMode = nextMode;
  lastViewportRangeKey = "";
  lastAutoScaleRange = null;
  if (nextMode === "global") {
    dynamicColorCfg = null;
    customRangeLow = null;
    customRangeHigh = null;
    rangeFilterDim = false;
    activeBin = -1;
    refreshLegendUI();
    fastRecolorVisibleMap();
    currentFilteredList(search.value);
    if (legendFilterTipEl) legendFilterTipEl.textContent = "全国固定色阶 · 跨城同标尺对比";
    if (!silent) showToast("已锁定「全国固定」统一色阶");
  } else if (nextMode === "auto") {
    activeBin = -1;
    rangeFilterDim = false;
    if (state.scale < 5.2) {
      dynamicColorCfg = null;
      customRangeLow = null;
      customRangeHigh = null;
      refreshLegendUI();
      fastRecolorVisibleMap();
      if (legendFilterTipEl) legendFilterTipEl.textContent = "智能色阶：全国总览基准（放大自动拉开局部色差）";
    } else {
      updateViewportAdaptiveScale(true);
    }
    if (!silent) showToast("已开启「智能色阶」· 宏观用全国标尺，放大自动拉开局部高对比色差");
  } else if (nextMode === "viewport") {
    activeBin = -1;
    updateViewportAdaptiveScale(true);
    if (!silent) showToast("已开启「视野极差」· 按当前画面分位最大化拉开8档色差");
  }
}

function updateViewportAdaptiveScale(force = false) {
  if (activeBin >= 0 && !force) return;
  const base = baseColorConfig();

  if (colorScaleMode === "global") {
    const samples = collectVisibleMetricSamples();
    if (legendFilterTipEl) {
      if (state.scale >= 15 && samples.length >= 6) {
        const counts = new Array(base.colors.length).fill(0);
        for (let i = 0; i < samples.length; i += 1) {
          const b = binIndexFor(samples[i], base);
          if (b >= 0) counts[b] += 1;
        }
        const maxShare = Math.max(...counts) / samples.length;
        if (maxShare >= 0.65) {
          legendFilterTipEl.innerHTML = '<button type="button" class="homoHintBtn" id="homoHintBtn">局部同色？切智能色阶拉开色差</button>';
          const hb = document.getElementById("homoHintBtn");
          if (hb) hb.onclick = () => setColorScaleMode("auto");
          return;
        }
      }
      legendFilterTipEl.textContent = "全国固定色阶 · 拖动首尾滑块可自定义";
    }
    return;
  }

  if (colorScaleMode === "auto" && state.scale < 5.2) {
    if (dynamicColorCfg !== null) {
      dynamicColorCfg = null;
      customRangeLow = null;
      customRangeHigh = null;
      lastViewportRangeKey = "";
      lastAutoScaleRange = null;
      refreshLegendUI();
      fastRecolorVisibleMap();
    } else {
      syncDualSliderDom();
    }
    if (legendFilterTipEl) legendFilterTipEl.textContent = "智能色阶：全国总览基准（放大自动拉开局部色差）";
    return;
  }

  if (colorScaleMode !== "auto" && colorScaleMode !== "viewport") return;

  const samples = collectVisibleMetricSamples();
  if (samples.length < 3) return;
  samples.sort((a, b) => a - b);

  const isViewportTight = colorScaleMode === "viewport";
  const qLo = samples.length >= 8 ? (isViewportTight ? 0.04 : 0.06) : 0;
  const qHi = samples.length >= 8 ? (isViewportTight ? 0.96 : 0.94) : 1;
  let lo = sampleQuantileSorted(samples, qLo);
  let hi = sampleQuantileSorted(samples, qHi);
  const minS = minMetricSpan();
  if (hi - lo < minS) {
    const mid = (lo + hi) / 2;
    lo = mid - minS * 0.5;
    hi = mid + minS * 0.5;
  }

  const tier = state.scale >= 36 ? "micro" : state.scale >= 8.5 ? "street" : "dist";
  const metricSig = `${metricMode}:${timelineActive ? tlIndex + tlMode : ""}`;
  if (!force && colorScaleMode === "auto" && lastAutoScaleRange && lastAutoScaleRange.tier === tier && lastAutoScaleRange.metricSig === metricSig && dynamicColorCfg?._baseRef === base) {
    const prevSpan = Math.max(minS, lastAutoScaleRange.hi - lastAutoScaleRange.lo);
    if (Math.abs(lo - lastAutoScaleRange.lo) < prevSpan * 0.065 && Math.abs(hi - lastAutoScaleRange.hi) < prevSpan * 0.065) {
      return;
    }
  }

  const qWeight = isViewportTight ? 0.58 : 0.52;
  const built = buildCustomColorConfig(base, lo, hi, samples, qWeight);
  built._baseRef = base;
  const rKey = `${colorScaleMode}:${built.breaks.slice(1, 8).join(",")}:${metricSig}`;
  if (!force && rKey === lastViewportRangeKey) return;
  lastViewportRangeKey = rKey;
  lastAutoScaleRange = { lo: built.rangeLow, hi: built.rangeHigh, tier, metricSig };
  dynamicColorCfg = built;
  customRangeLow = built.rangeLow;
  customRangeHigh = built.rangeHigh;
  syncDualSliderDom();
  if (legendFilterTipEl) {
    const prefix = isViewportTight ? "视野极差" : "智能色阶";
    legendFilterTipEl.textContent = `${prefix} · ${fmtScaleTick(built.rangeLow, true)} ~ ${fmtScaleTick(built.rangeHigh, true)}（分位增强）`;
  }
  fastRecolorVisibleMap();
}

function timelineValueForPlace(r) {
  if (!trendsCache || !tlMonths.length || !r?.trendKey) {
    return tlMode === "cumChg" ? null : (metricMode === "newPrice" ? r.newPrice : r.price);
  }
  const tObj = trendsCache[r.trendKey];
  if (!tObj?.series?.length) return tlMode === "cumChg" ? null : r.price;
  const targetM = tlMonths[tlIndex] || tlMonths[tlMonths.length - 1];
  const col = metricMode === "newPrice" ? 2 : 1;
  const firstRow = tObj.series.find(s => s[col]) || tObj.series.find(s => s[1]);
  const lastRow = [...tObj.series].reverse().find(s => s[col]) || [...tObj.series].reverse().find(s => s[1]);
  let curRow = tObj.series.find(s => s[0] === targetM);
  if (!curRow) {
    curRow = tObj.series.reduce((best, s) => (!best || Math.abs(s[0].localeCompare(targetM)) < Math.abs(best[0].localeCompare(targetM)) ? s : best), null);
  }
  const baseVal = col === 2 ? (r.newPrice || r.price) : r.price;
  const lastVal = lastRow?.[col] || lastRow?.[1];
  const curVal = curRow?.[col] || curRow?.[1];
  const firstVal = firstRow?.[col] || firstRow?.[1];
  if (!curVal) return null;
  if (tlMode === "cumChg") {
    if (!firstVal) return null;
    return Number((((curVal - firstVal) / firstVal) * 100).toFixed(1));
  }
  const sf = baseVal && lastVal ? baseVal / lastVal : 1;
  return Math.round(curVal * sf);
}

function effectiveMetricValue(r) {
  if (timelineActive) return timelineValueForPlace(r);
  return METRIC_CONFIGS[metricMode].getValue(r);
}

function binIndexFor(val, cfg) {
  if (val === null || val === undefined || !Number.isFinite(val)) return -1;
  const b = cfg.breaks;
  for (let i = 0; i < b.length - 1; i += 1) {
    if (val >= b[i] && val < b[i + 1]) return i;
  }
  return cfg.colors.length - 1;
}

function fillForPlace(r) {
  const cfg = activeColorConfig();
  const val = effectiveMetricValue(r);
  const col = interpolateColorFromCfg(val, cfg);
  if (!col) return document.documentElement.dataset.theme === "dark" ? "#1a2d3d" : "#dce5ea";
  return col;
}

function mapLabelForPlace(r) {
  const cfg = activeColorConfig();
  const val = effectiveMetricValue(r);
  if (val === null || val === undefined || !Number.isFinite(val)) return r.label;
  return r.label + " " + cfg.fmtMap(val) + (!timelineActive && isInherited(r) && metricMode === "resale" ? " 市均" : "");
}

function placeMatchesStreetQuery(r, queryLower) {
  if (!queryLower || !streetPlatesCache || !r.sk) return false;
  const dp = streetPlatesCache.platesByDistrict?.[r.sk];
  if (dp?.plates?.some(p => p.n.toLowerCase().includes(queryLower))) return true;
  const os = streetPlatesCache.officialStreets?.[r.sk];
  if (os?.some(s => s.toLowerCase().includes(queryLower))) return true;
  return false;
}

function placeMatchesActiveFilters(r, queryLower, provVal) {
  if (provVal && (r.province || r.city) !== provVal && r.city !== provVal) return false;
  if (scopeMode === "city" && r.dataLevel !== "city") return false;
  if (scopeMode === "district" && (r.dataLevel === "city" || isInherited(r))) return false;
  if (scopeMode === "fav" && !isFav(r)) return false;
  if (queryLower && !`${r.province || ""}${r.city}${r.name}`.toLowerCase().includes(queryLower) && !placeMatchesStreetQuery(r, queryLower)) return false;
  if (budgetActive) {
    const unitPrice = metricMode === "newPrice" ? (r.newPrice || r.price) : r.price;
    if (!unitPrice || unitPrice > budgetMaxUnitPrice) return false;
  }
  if (smartActive && smartProfile) {
    const sc = computeSmartScore(r, smartProfile);
    if (sc === null || sc < 66) return false;
  }
  if (activeBin >= 0) {
    const cfg = activeColorConfig();
    if (binIndexFor(effectiveMetricValue(r), cfg) !== activeBin) return false;
  }
  if (rangeFilterDim && colorScaleMode !== "global" && dynamicColorCfg) {
    const v = effectiveMetricValue(r);
    if (v === null || v === undefined || v < dynamicColorCfg.rangeLow || v > dynamicColorCfg.rangeHigh) return false;
  }
  return true;
}

function updateLegendDistBar(sampleList) {
  if (!legendDistBarEl) return;
  const cfg = activeColorConfig();
  const counts = new Array(cfg.colors.length).fill(0);
  let total = 0;
  if (!sampleList && colorScaleMode !== "global") {
    const visVals = collectVisibleMetricSamples();
    for (let i = 0; i < visVals.length; i += 1) {
      const b = binIndexFor(visVals[i], cfg);
      if (b >= 0) { counts[b] += 1; total += 1; }
    }
  }
  if (!total) {
    const list = sampleList && sampleList.length ? sampleList : places.filter(r => r.dataLevel === "city");
    for (let i = 0; i < list.length; i += 1) {
      const b = binIndexFor(effectiveMetricValue(list[i]), cfg);
      if (b >= 0) { counts[b] += 1; total += 1; }
    }
  }
  if (!total) { legendDistBarEl.innerHTML = ""; return; }
  legendDistBarEl.innerHTML = counts.map((c, i) => {
    if (!c) return "";
    const pct = ((c / total) * 100).toFixed(1);
    return '<span class="legendDistSeg" style="width:' + pct + '%;background:' + cfg.colors[i] + '" title="' + cfg.labels[i] + "：" + c + " 个 (" + pct + '%)"></span>';
  }).join("");
}

function refreshLegendUI() {
  const cfg = activeColorConfig();
  const tlSuffix = timelineActive && tlMonths[tlIndex] ? ` · ${tlMonths[tlIndex]}` : "";
  legendTitleEl.textContent = cfg.title + tlSuffix;
  const explainEl = document.getElementById("legendExplain");
  if (explainEl && typeof METRIC_BEGINNER_TIPS !== "undefined") {
    explainEl.textContent = timelineActive
      ? "拖动下方时光轴滑块或点击播放，可回看近一年全国房价月度变化。"
      : (METRIC_BEGINNER_TIPS[metricMode] || "");
  }
  swatchesEl.innerHTML = cfg.colors.map((c, i) =>
    '<button type="button" class="swatchBtn' + (activeBin === i ? " active" : (activeBin >= 0 ? " muted" : "")) + '" data-bin="' + i + '" style="background:' + c + '" title="点击筛选 ' + cfg.labels[i] + '"></button>'
  ).join("");
  legendLabelsEl.innerHTML = cfg.labels.map(l => "<span>" + escapeHtml(l) + "</span>").join("");
  clearBinFilterBtn.style.display = activeBin >= 0 ? "inline" : "none";
  swatchesEl.querySelectorAll(".swatchBtn").forEach(btn => {
    btn.onclick = () => {
      const b = Number(btn.dataset.bin);
      activeBin = activeBin === b ? -1 : b;
      refreshLegendUI();
      recolorAndFilterAll();
    };
  });
  updateLegendDistBar();
  syncDualSliderDom();
}

function recolorMapOnly() {
  lastStreetZoneKey = "";
  places.forEach(r => {
    if (r.el) r.el.setAttribute("fill", fillForPlace(r));
  });
  underlaySealItems.forEach(u => {
    if (u.el) u.el.setAttribute("fill", fillForPlace(u.place));
  });
  scheduleTransform({ forceLabels: true });
}

function recolorAndFilterAll() {
  lastStreetZoneKey = "";
  places.forEach(r => {
    if (r.el) r.el.setAttribute("fill", fillForPlace(r));
  });
  underlaySealItems.forEach(u => {
    if (u.el) u.el.setAttribute("fill", fillForPlace(u.place));
  });
  labelItems.forEach(item => {
    if (!item.isCity && item.place) {
      item.el.textContent = mapLabelForPlace(item.place);
    }
  });
  renderRows(search.value);
  scheduleTransform({ forceLabels: true });
}

function populateProvinceSelect() {
  const provs = [...new Set(regions.map(r => r.province || r.city).filter(Boolean))];
  provFilter.innerHTML = '<option value="">全部省份 (' + provs.length + ")</option>" + provs.map(p => '<option value="' + escapeHtml(p) + '">' + escapeHtml(p) + "</option>").join("");
}

function medianNum(arr) {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

function updateKPIs(filteredList, opts = {}) {
  const hasExplicitFilter = Boolean(search.value.trim() || provFilter.value || budgetActive || smartActive || activeBin >= 0 || scopeMode !== "all");
  let sample = [];
  let scopeLabel = "全国城市基准 (372城)";

  if (hasExplicitFilter && filteredList?.length) {
    sample = filteredList;
    scopeLabel = "当前筛选结果统计";
  } else if (kpiViewportLinked && state.scale >= 2.4) {
    const vb = visibleContentBounds();
    const wantDetail = fineModeEnabled && state.scale >= 2.8 && coveredProvinces.size > 0;
    sample = places.filter(r => {
      if (!r.price) return false;
      if (wantDetail && r.dataLevel === "city" && coveredProvinces.has(r.province)) return false;
      if (!wantDetail && r.dataLevel !== "city") return false;
      return r.cx >= vb.minX && r.cx <= vb.maxX && r.cy >= vb.minY && r.cy <= vb.maxY;
    });
    if (sample.length >= 2) scopeLabel = `当前视野实时统计 (${state.scale.toFixed(1)}x)`;
  }

  if (!sample.length) {
    sample = places.filter(r => r.dataLevel === "city" && r.price);
    scopeLabel = `全国城市基准 (${sample.length}城)`;
  }

  if (kpiScopeTitleEl) kpiScopeTitleEl.textContent = scopeLabel;
  if (toggleKpiViewportBtn) toggleKpiViewportBtn.textContent = kpiViewportLinked ? "视野联动: 开" : "锁定全国";

  const isRent = typeof userIntent !== "undefined" && userIntent === "rent" && typeof estPlaceMonthlyRent === "function";
  const kpiItems = document.querySelectorAll("#kpiStrip .kpiLabel");
  if (isRent) {
    const lCfg = RENT_LAYOUTS[rentLayout] || RENT_LAYOUTS.two;
    const rents = sample.map(r => estPlaceMonthlyRent(r, rentLayout)).filter(Boolean);
    const medRent = medianNum(rents);
    const unitRents = sample.map(r => r.price ? (r.price * ((effectiveRentYield(r) || 2.1) / 100)) / 12 : null).filter(Boolean);
    const medUnitR = medianNum(unitRents);
    if (kpiItems[0]) kpiItems[0].textContent = `中位月租(${lCfg.short})`;
    if (kpiItems[1]) kpiItems[1].textContent = "中位单平月租";
    if (kpiItems[2]) kpiItems[2].textContent = "舒适月薪门槛";
    document.getElementById("kpiMedian").textContent = medRent ? "¥" + fmt(medRent) : "--";
    document.getElementById("kpiYield").textContent = medUnitR ? "¥" + medUnitR.toFixed(1) + "/㎡" : "--";
    document.getElementById("kpiPti").textContent = medRent ? "¥" + fmt(Math.round((medRent / 0.3) / 100) * 100) : "--";
    document.getElementById("kpiCount").textContent = fmt(sample.length) + " 个";
  } else {
    if (kpiItems[0]) kpiItems[0].textContent = "中位单价";
    if (kpiItems[1]) kpiItems[1].textContent = "中位租金回报";
    if (kpiItems[2]) kpiItems[2].textContent = "中位收入比";
    const prices = sample.map(r => (timelineActive && tlMode === "price" ? effectiveMetricValue(r) : (metricMode === "newPrice" ? r.newPrice : r.price))).filter(Boolean);
    const yields = sample.map(r => r.rentYield).filter(Number.isFinite);
    const ptis = sample.map(r => r.priceToIncome).filter(Number.isFinite);
    const medP = medianNum(prices);
    const medY = medianNum(yields);
    const medI = medianNum(ptis);
    document.getElementById("kpiMedian").textContent = medP ? fmt(medP) + " 元" : "--";
    document.getElementById("kpiYield").textContent = medY ? medY.toFixed(2) + "%" : "--";
    document.getElementById("kpiPti").textContent = medI ? medI.toFixed(1) + " 年" : "--";
    document.getElementById("kpiCount").textContent = fmt(sample.length) + " 个";
  }
  if (!opts || !opts.skipDistBar) updateLegendDistBar(sample);
}

async function ensureTrendsLoaded() {
  if (trendsCache) return trendsCache;
  if (trendsLoading) return trendsLoading;
  trendsLoading = fetch(trendsUrl)
    .then(res => (res.ok ? res.json() : { trends: {} }))
    .then(json => { trendsCache = json.trends || {}; return trendsCache; })
    .catch(() => { trendsCache = {}; return trendsCache; });
  return trendsLoading;
}

function strHash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function colorForResaleVal(v) {
  const cfg = METRIC_CONFIGS.resale;
  const idx = binIndexFor(v, cfg);
  return idx >= 0 ? cfg.colors[idx] : "#6bc0c4";
}

async function ensureStreetPlatesLoaded() {
  if (streetPlatesCache) return streetPlatesCache;
  if (streetPlatesLoading) return streetPlatesLoading;
  streetPlatesLoading = fetch(streetPlatesUrl)
    .then(res => (res.ok ? res.json() : { platesByDistrict: {}, officialStreets: {} }))
    .then(json => {
      streetPlatesCache = json || { platesByDistrict: {}, officialStreets: {} };
      const idx = [];
      for (const [sk, d] of Object.entries(streetPlatesCache.platesByDistrict || {})) {
        (d.plates || []).forEach((pl, pIdx) => {
          idx.push({
            sk,
            city: d.city,
            district: d.district,
            code: d.code,
            scaleFactor: d.scaleFactor || 1,
            pIdx,
            n: pl.n,
            u: pl.u,
            p: pl.p,
            rp: pl.rp,
            m: pl.m,
            searchKey: `${d.city}${d.district}${pl.n}`.toLowerCase(),
          });
        });
      }
      plateSearchIndex = idx;
      return streetPlatesCache;
    })
    .catch(() => {
      streetPlatesCache = { platesByDistrict: {}, officialStreets: {} };
      return streetPlatesCache;
    });
  return streetPlatesLoading;
}

function mountDistrictPlatesUI(r) {
  ensureStreetPlatesLoaded().then(cache => {
    if (activeId !== r.id) return;
    const mount = document.getElementById("plateMount");
    if (!mount) return;

    const isRent = typeof userIntent !== "undefined" && userIntent === "rent" && typeof estMonthlyRentFromUnit === "function";
    const useYld = typeof effectiveRentYield === "function" ? effectiveRentYield(r) : 2.1;

    if (r.dataLevel === "city") {
      const shortCity = r.city.replace(/市$/, "");
      const cityPlates = [];
      for (const [sk, d] of Object.entries(cache.platesByDistrict || {})) {
        if (d.city === shortCity || r.name.includes(d.city)) {
          (d.plates || []).forEach((pl, pIdx) => {
            cityPlates.push({ sk, city: d.city, district: d.district, pIdx, ...pl });
          });
        }
      }
      cityPlates.sort((a, b) => b.p - a.p);
      const top = cityPlates.slice(0, 10);
      if (typeof renderBuyingAdviceUI === "function") renderBuyingAdviceUI(r);
      if (!top.length) {
        mount.innerHTML = '<div id="xqMount"></div>';
        if (typeof mountPlateCommunitiesUI === "function") mountPlateCommunitiesUI(r, null);
        return;
      }
      mount.innerHTML =
        '<div class="plateBox">' +
        '<div class="plateHead"><span>全市热门街道 / 商圈板块 Top ' + top.length + '</span><small>点击下钻至区县与街道</small></div>' +
        '<div class="plateGrid">' +
        top.map((pl, i) =>
          '<button type="button" class="plateChip" data-hit-idx="' + i + '">' +
          '<span class="plateChipName">' + escapeHtml(pl.district.replace(/[区县市]$/, "") + "·" + pl.n) + '</span>' +
          '<span class="plateChipVal">' + (isRent ? fmtRentShort(estMonthlyRentFromUnit(pl.p, useYld)) : fmtWan(pl.p)) + '</span></button>'
        ).join("") +
        '</div><div id="xqMount"></div></div>';
      mount.querySelectorAll(".plateChip").forEach(btn => {
        btn.onclick = () => flyToPlateHit(top[Number(btn.dataset.hitIdx)]);
      });
      if (typeof mountPlateCommunitiesUI === "function") mountPlateCommunitiesUI(r, null);
      return;
    }

    const sk = r.sk || "";
    const dp = sk ? cache.platesByDistrict?.[sk] : null;
    const offStreets = sk ? cache.officialStreets?.[sk] : null;
    let html = "";

    if (dp?.plates?.length) {
      const calNote = isRent ? `${RENT_LAYOUTS[rentLayout].label}月租参考` : (dp.scaleFactor && dp.scaleFactor !== 1 ? `同城标尺校准 ×${dp.scaleFactor}` : "商圈/街道挂牌参考");
      let bannerHtml = "";
      if (selectedPlateInfo && selectedPlateInfo.distId === r.id) {
        const sp = selectedPlateInfo;
        const diffPct = r.price ? (((sp.p - r.price) / r.price) * 100) : null;
        if (isRent) {
          const spRent = estMonthlyRentFromUnit(sp.p, useYld);
          const diffTxt = diffPct !== null ? (diffPct >= 0 ? `较全区月租 +${diffPct.toFixed(1)}%` : `较全区月租 ${diffPct.toFixed(1)}%`) : "";
          bannerHtml =
            '<div class="plateSelectedBanner">' +
            '<strong>' + escapeHtml(sp.n) + ' 板块 · ' + RENT_LAYOUTS[rentLayout].label + '约 ¥' + fmt(spRent) + '/月</strong>' +
            '<br><span>' + [diffTxt, `押一付三约 ¥${fmt(spRent * 4)}`, `二手均价 ${fmt(sp.p)} 元/㎡`].filter(Boolean).join(" · ") + '</span>' +
            '</div>';
        } else {
          const diffTxt = diffPct !== null ? (diffPct >= 0 ? `较全区均价 +${diffPct.toFixed(1)}%` : `较全区均价 ${diffPct.toFixed(1)}%`) : "";
          const totWan = ((sp.p * calcArea) / 10000).toFixed(1);
          const mp = Math.round(calcMonthlyPayment(sp.p * calcArea * (1 - calcDown), calcRate, 30));
          bannerHtml =
            '<div class="plateSelectedBanner">' +
            '<strong>' + escapeHtml(sp.n) + ' 街道/板块：' + fmt(sp.p) + ' 元/㎡</strong>' +
            (sp.m ? ' <span style="color:var(--ink-secondary)">(' + escapeHtml(sp.m) + ')</span>' : '') +
            '<br><span>' + [diffTxt, `${calcArea}㎡约 ${totWan}万 · 月供 ¥${fmt(mp)}`, sp.rp ? `原采集值 ${fmt(sp.rp)} 元/㎡` : ""].filter(Boolean).join(" · ") + '</span>' +
            '</div>';
        }
      }
      html +=
        '<div class="plateBox">' +
        '<div class="plateHead"><span>核心街道 / 商圈板块' + (isRent ? "月租" : "房价") + ' (' + dp.plates.length + ')</span><small>' + escapeHtml(calNote) + '</small></div>' +
        bannerHtml +
        '<div class="plateGrid">' +
        dp.plates.map((pl, idx) =>
          '<button type="button" class="plateChip' + (selectedPlateInfo && selectedPlateInfo.distId === r.id && selectedPlateInfo.n === pl.n ? " active" : "") + '" data-pidx="' + idx + '">' +
          '<span class="plateChipName">' + escapeHtml(pl.n) + '</span>' +
          '<span class="plateChipVal">' + (isRent ? fmtRentShort(estMonthlyRentFromUnit(pl.p, useYld)) : fmtWan(pl.p)) + '</span></button>'
        ).join("") +
        '</div><div id="xqMount"></div></div>';
    } else {
      html += '<div id="xqMount"></div>';
    }

    if (offStreets?.length) {
      html +=
        '<details class="calcBox"' + (!dp?.plates?.length ? " open" : "") + '>' +
        '<summary><span>下辖行政街道 / 乡镇名录（共 ' + offStreets.length + ' 个）</span><span>展开 ▾</span></summary>' +
        '<div class="streetDirList">' + offStreets.map(s => '<span class="streetTag">' + escapeHtml(s) + '</span>').join("") + '</div>' +
        '</details>';
    }

    mount.innerHTML = html;
    mount.querySelectorAll(".plateChip[data-pidx]").forEach(btn => {
      btn.onclick = () => selectStreetPlate(r.id, Number(btn.dataset.pidx), false);
    });
    if (typeof mountPlateCommunitiesUI === "function") mountPlateCommunitiesUI(r, dp);
  });
}

function renderTrendSvg(trendObj, place) {
  if (!trendObj || !Array.isArray(trendObj.series) || trendObj.series.length < 2) return "";
  const series = trendObj.series;
  // Scale series slightly if displaying a district so curve reflects the city trajectory proportionally
  const lastResale = [...series].reverse().find(s => s[1])?.[1];
  const scaleFactor = place.dataLevel !== "city" && place.price && lastResale ? place.price / lastResale : 1;
  const ptsR = [], ptsN = [];
  const vals = [];
  series.forEach((row, idx) => {
    const r = row[1] ? Math.round(row[1] * scaleFactor) : null;
    const n = row[2] ? Math.round(row[2] * scaleFactor) : null;
    if (r) { ptsR.push({ idx, month: row[0], v: r }); vals.push(r); }
    if (n) { ptsN.push({ idx, month: row[0], v: n }); vals.push(n); }
  });
  if (vals.length < 2) return "";
  const minV = Math.min(...vals) * 0.96;
  const maxV = Math.max(...vals) * 1.04;
  const spanV = Math.max(100, maxV - minV);
  const W = 356, H = 88, padL = 6, padR = 6, padT = 10, padB = 18;
  const xFor = i => padL + (i / (series.length - 1)) * (W - padL - padR);
  const yFor = v => padT + (1 - (v - minV) / spanV) * (H - padT - padB);
  const poly = arr => arr.map((p, i) => (i ? "L" : "M") + xFor(p.idx).toFixed(1) + " " + yFor(p.v).toFixed(1)).join("");
  const rPath = ptsR.length >= 2 ? poly(ptsR) : "";
  const nPath = ptsN.length >= 2 ? poly(ptsN) : "";
  const areaPath = ptsR.length >= 2 ? `${rPath}L${xFor(ptsR[ptsR.length - 1].idx).toFixed(1)} ${H - padB}L${xFor(ptsR[0].idx).toFixed(1)} ${H - padB}Z` : "";
  const firstM = series[0][0].slice(2), midM = series[Math.floor(series.length / 2)][0].slice(2), lastM = series[series.length - 1][0].slice(2);
  const rawMax = Math.max(...vals), rawMin = Math.min(...vals);
  const isDirectDistTrend = String(place.trendKey || "").startsWith("dist:");
  const titleNote = isDirectDistTrend ? "本区近12个月实测走势" : (scaleFactor !== 1 ? "所属城市近12月走势折算" : "近12个月均价走势");
  return '<div class="trendBox">' +
    '<div class="trendHead"><strong style="font-size:12px">' + titleNote + ' <span style="font-weight:600;color:var(--ink-muted)">(' + fmtWan(rawMin) + '~' + fmtWan(rawMax) + ')</span></strong>' +
    '<div class="trendLegend"><span><i class="legendLine" style="background:#0c6e8c"></i>二手</span>' + (nPath ? '<span><i class="legendLine" style="background:#eb8a4c"></i>新房</span>' : '') + '</div></div>' +
    '<svg class="trendSvg" viewBox="0 0 ' + W + " " + H + '">' +
    '<defs><linearGradient id="trendGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#0c6e8c" stop-opacity="0.22"/><stop offset="100%" stop-color="#0c6e8c" stop-opacity="0.0"/></linearGradient></defs>' +
    '<line x1="' + padL + '" y1="' + padT + '" x2="' + (W - padR) + '" y2="' + padT + '" stroke="var(--line)" stroke-dasharray="2 2"/>' +
    '<line x1="' + padL + '" y1="' + (H - padB) + '" x2="' + (W - padR) + '" y2="' + (H - padB) + '" stroke="var(--line)"/>' +
    (areaPath ? '<path d="' + areaPath + '" fill="url(#trendGrad)"/>' : '') +
    (nPath ? '<path d="' + nPath + '" fill="none" stroke="#eb8a4c" stroke-width="1.8" stroke-dasharray="3.5 2.5"/>' : '') +
    (rPath ? '<path d="' + rPath + '" fill="none" stroke="#0c6e8c" stroke-width="2.2"/>' : '') +
    ptsR.map(p => '<circle cx="' + xFor(p.idx).toFixed(1) + '" cy="' + yFor(p.v).toFixed(1) + '" r="2.6" fill="#0c6e8c"><title>' + p.month + " 二手：" + fmt(p.v) + ' 元/㎡</title></circle>').join("") +
    '<text x="' + padL + '" y="' + (H - 3) + '" font-size="11" fill="var(--ink-muted)">' + firstM + '</text>' +
    '<text x="' + (W / 2) + '" y="' + (H - 3) + '" font-size="11" text-anchor="middle" fill="var(--ink-muted)">' + midM + '</text>' +
    '<text x="' + (W - padR) + '" y="' + (H - 3) + '" font-size="11" text-anchor="end" fill="var(--ink-muted)">' + lastM + '</text>' +
    '</svg></div>';
}

function calcMonthlyPayment(principal, annualRatePct, years = 30) {
  const r = annualRatePct / 100 / 12;
  const n = years * 12;
  if (!r) return principal / n;
  return (principal * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);
}

function renderEmptyDossier() {
  const hotNames = ["深圳", "上海", "北京", "广州", "杭州", "成都", "石家庄", "武汉"];
  const hotChips = hotNames.map(n => {
    const found = places.find(p => p.name.includes(n) || p.city.includes(n));
    return found ? '<button type="button" class="quickChip" data-pick="' + found.id + '">' + escapeHtml(n.replace(/市$/, "")) + "</button>" : "";
  }).join("");
  const isRent = typeof userIntent !== "undefined" && userIntent === "rent";
  selected.innerHTML =
    '<div class="dossierTitle">' + (isRent ? "点击地图或用「帮我找房」选租住片区" : "点击地图或用「帮我找房」选置业片区") + '</div>' +
    '<div class="sourceFoot">' +
      (isRent
        ? "支持查看全国各城、区县、街道及代表小区的预估月租金、押一付三成本、舒适月薪门槛与实地看租避坑清单。"
        : "支持从全国城市一路放大至区县、街道与代表小区，查看首付月供、近12个月走势及五维买房体检建议。") +
    '</div>' +
    '<div class="quickPick">' + hotChips + "</div>";
  selected.querySelectorAll(".quickChip").forEach(btn => {
    btn.onclick = () => locateRegion(btn.dataset.pick);
  });
  if (typeof updateNavBreadcrumb === "function") updateNavBreadcrumb();
}

function renderDossier(r) {
  if (!r) { renderEmptyDossier(); return; }
  if (typeof updateNavBreadcrumb === "function") updateNavBreadcrumb();
  const isRent = typeof userIntent !== "undefined" && userIntent === "rent" && typeof estPlaceMonthlyRent === "function";
  const inCmp = compareIds.includes(r.id);
  const favOn = isFav(r);
  const momN = pctNum(r.mom);
  const yoyN = pctNum(r.yoy);
  const momCls = momN > 0 ? "pill up" : momN < 0 ? "pill down" : "pill neutral";
  const yoyCls = yoyN > 0 ? "pill up" : yoyN < 0 ? "pill down" : "pill neutral";
  const spreadPct = r.newPrice && r.price ? (((r.newPrice - r.price) / r.price) * 100) : null;
  const spreadTxt = spreadPct !== null
    ? (spreadPct < -1 ? `一二手倒挂 ${spreadPct.toFixed(1)}%` : `新房溢价 +${spreadPct.toFixed(1)}%`)
    : "";

  const totalWan = r.price ? ((r.price * calcArea) / 10000) : 0;
  const downWan = totalWan * calcDown;
  const loanYuan = Math.max(0, r.price * calcArea * (1 - calcDown));
  const monthlyPay = r.price ? Math.round(calcMonthlyPayment(loanYuan, calcRate, 30)) : 0;
  const useYld = typeof effectiveRentYield === "function" ? effectiveRentYield(r) : r.rentYield;
  const estMonthlyRent = r.price && useYld ? Math.round((r.price * calcArea * (useYld / 100)) / 12) : null;

  let rangeHtml = "";
  if (!isRent && r.peakPrice && r.troughPrice && r.peakPrice > r.troughPrice && r.price) {
    const pos = Math.max(2, Math.min(98, ((r.price - r.troughPrice) / (r.peakPrice - r.troughPrice)) * 100));
    const dd = r.drawdownPct ?? Number((((r.price - r.peakPrice) / r.peakPrice) * 100).toFixed(1));
    rangeHtml =
      '<div class="rangeBox">' +
      '<div class="rangeTop"><span>十年房价水位尺</span><strong class="down">距峰值 ' + (dd <= 0 ? dd : "+" + dd) + '%</strong></div>' +
      '<div class="rangeTrack"><span class="rangePin" style="left:' + pos.toFixed(1) + '%"></span></div>' +
      '<div class="rangeEnds"><span>低点 ' + fmt(r.troughPrice) + (r.troughDate ? " (" + r.troughDate + ")" : "") + '</span><span>峰值 ' + fmt(r.peakPrice) + (r.peakDate ? " (" + r.peakDate + ")" : "") + "</span></div>" +
      "</div>";
  }

  const crumb = [r.province, r.city !== r.province ? r.city : "", r.name !== r.city ? r.name : ""].filter(Boolean).join(" · ");
  const titleLabel = r.city === r.name ? r.name : `${r.city} ${r.name}`;

  let heroAndMetricsHtml = "";
  if (r.price && isRent) {
    const lCfg = RENT_LAYOUTS[rentLayout] || RENT_LAYOUTS.two;
    const layoutRent = estPlaceMonthlyRent(r, rentLayout) || 0;
    const unitRent = ((r.price * ((useYld || 2.1) / 100)) / 12).toFixed(1);
    const sameAreaMortgage = Math.round(calcMonthlyPayment(r.price * lCfg.eqSqm * (1 - calcDown), calcRate, 30));
    const safeSalary = Math.round((layoutRent / 0.3) / 100) * 100;
    const layoutBtns = Object.values(RENT_LAYOUTS).map(l =>
      '<button type="button" class="rentLayoutBtn' + (rentLayout === l.key ? " active" : "") + '" data-dlayout="' + l.key + '">' + l.label + "</button>"
    ).join("");

    heroAndMetricsHtml =
      '<div class="priceHeroRow">' +
        '<div><div class="priceHero">¥' + fmt(layoutRent) + '<small>/月 · ' + escapeHtml(lCfg.label) + '</small></div>' +
        '<div class="rentLayoutBar">' + layoutBtns + '</div></div>' +
        '<div class="deltaGroup">' +
          '<span class="pill neutral">' + escapeHtml(lCfg.desc) + '</span>' +
        "</div>" +
      "</div>" +
      '<div class="metricGrid4">' +
        '<div class="mCell"><span>单平月租参考</span><b>¥' + unitRent + ' / ㎡·月</b><em>年租售比 ' + (useYld ? useYld.toFixed(2) + "%" : "--") + '</em></div>' +
        '<div class="mCell"><span>押一付三首期</span><b>约 ¥' + fmt(layoutRent * 4) + '</b><em>含1月押金+3月房租</em></div>' +
        '<div class="mCell"><span>舒适月薪安全线</span><b>≥ ¥' + fmt(safeSalary) + '/月</b><em>房租占收入 ≤30% 轻松线</em></div>' +
        '<div class="mCell"><span>买同款月供对比</span><b>¥' + fmt(sameAreaMortgage) + '/月</b><em>' + (sameAreaMortgage > layoutRent ? "租房月省 ¥" + fmt(sameAreaMortgage - layoutRent) : "月供接近房租") + '</em></div>' +
      "</div>";
  } else if (r.price) {
    const ptiNote = r.priceToIncome
      ? (r.priceToIncome <= 8 ? "安家压力较小" : r.priceToIncome <= 14 ? "中等供房负担" : "购房门槛偏高")
      : "家庭可支配收入口径";
    heroAndMetricsHtml =
      '<div class="priceHeroRow">' +
        '<div class="priceHero">' + fmt(r.price) + '<small>元/㎡</small></div>' +
        '<div class="deltaGroup">' +
          '<span class="' + momCls + '">环比 ' + escapeHtml(r.mom || "--%") + '</span>' +
          (r.yoy ? '<span class="' + yoyCls + '">同比 ' + escapeHtml(r.yoy) + '</span>' : '') +
          (spreadTxt ? '<span class="pill neutral">' + spreadTxt + '</span>' : '') +
        "</div>" +
      "</div>" +
      '<div class="metricGrid4">' +
        '<div class="mCell"><span>二手挂牌均价</span><b>' + fmt(r.resalePrice || r.price) + ' 元/㎡</b><em>90㎡总价约 ' + ((r.price * 90) / 10000).toFixed(0) + '万</em></div>' +
        '<div class="mCell"><span>新房' + (r.newPriceEstimated ? "估算" : "参考") + '均价</span><b>' + (r.newPrice ? fmt(r.newPrice) + " 元/㎡" : "暂无") + '</b><em>' + (r.newYoy ? "同比 " + escapeHtml(r.newYoy) : (r.newPriceEstimated ? "同城比例折算" : "在售新盘均价")) + '</em></div>' +
        '<div class="mCell"><span>年租金回报率</span><b>' + (r.rentYield ? r.rentYield.toFixed(2) + "%" : "暂无") + '</b><em>' + (estMonthlyRent ? calcArea + "㎡月租约 ¥" + fmt(estMonthlyRent) : "住宅租售比") + '</em></div>' +
        '<div class="mCell"><span>房价收入比 (90㎡)</span><b>' + (r.priceToIncome ? r.priceToIncome.toFixed(1) + " 年" : "暂无") + '</b><em>' + ptiNote + '</em></div>' +
      "</div>";
  }

  let cashBarHtml = "";
  if (r.price && estMonthlyRent && monthlyPay) {
    const maxM = Math.max(monthlyPay, estMonthlyRent, 1);
    const payPct = Math.max(12, Math.round((monthlyPay / maxM) * 100));
    const rentPct = Math.max(10, Math.round((estMonthlyRent / maxM) * 100));
    const mRatio = (monthlyPay / estMonthlyRent).toFixed(2);
    const diffMonth = monthlyPay - estMonthlyRent;
    cashBarHtml =
      '<div class="cashCompareBox">' +
        '<div class="cashHead"><span>月度现金流直观对比（' + calcArea + '㎡）</span><b>月供/月租 ' + mRatio + 'x' + (diffMonth > 100 ? ' · 租月省 ¥' + fmt(diffMonth) : '') + '</b></div>' +
        '<div class="cashBarRow"><span>买房月供</span><div class="cashBarTrack"><div class="cashBarFill" style="width:' + payPct + '%;background:linear-gradient(90deg,#0c6e8c,#38bdf8)"></div></div><b>¥' + fmt(monthlyPay) + '/月</b></div>' +
        '<div class="cashBarRow"><span>同款月租</span><div class="cashBarTrack"><div class="cashBarFill" style="width:' + rentPct + '%;background:linear-gradient(90deg,#0c7b5e,#34d399)"></div></div><b>¥' + fmt(estMonthlyRent) + '/月</b></div>' +
      '</div>';
  }

  selected.innerHTML =
    '<div class="dossierHead">' +
      '<div><div class="dossierCrumb">' + escapeHtml(crumb || r.city) + '</div>' +
      '<div class="dossierTitle">' + escapeHtml(titleLabel) + ' <span class="' + levelClass(r) + '">' + levelText(r) + "</span></div></div>" +
      '<div class="dossierActions">' +
        '<button type="button" class="miniBtn' + (favOn ? " active" : "") + '" id="dossierFavBtn" title="收藏或取消收藏该区域">' + (favOn ? "已收藏" : "收藏") + "</button>" +
        '<button type="button" class="miniBtn' + (inCmp ? " active" : "") + '" id="dossierCmpBtn">' + (inCmp ? "已加对比" : "＋对比") + "</button>" +
        '<button type="button" class="miniBtn" id="dossierShareBtn" title="复制该区域定位分享链接">分享</button>' +
      "</div>" +
    "</div>" +
    (r.price ? (
      heroAndMetricsHtml +
      cashBarHtml +
      rangeHtml +
      '<div id="plateMount"></div>' +
      '<div id="adviceMount"></div>' +
      '<div id="trendMount"></div>' +
      '<details class="calcBox">' +
        '<summary><span>购房首付 · 月供 · 租买比测算（' + calcArea + '㎡ 总价约 ' + totalWan.toFixed(1) + '万）</span><span>展开 ▾</span></summary>' +
        '<div class="calcControls">' +
          '<label>面积<select id="calcAreaSel">' + [60, 75, 90, 110, 130, 160].map(a => '<option value="' + a + '"' + (a === calcArea ? " selected" : "") + '>' + a + " ㎡</option>").join("") + '</select></label>' +
          '<label>首付比例<select id="calcDownSel">' + [[0.15, "15% 首套最低"], [0.2, "20% 常规"], [0.3, "30% 改善"], [0.5, "50% 高首付"]].map(([v, t]) => '<option value="' + v + '"' + (v === calcDown ? " selected" : "") + '>' + t + "</option>").join("") + '</select></label>' +
          '<label>年化利率<select id="calcRateSel">' + [[2.6, "2.6% 公积金"], [3.0, "3.0% 商贷LPR"], [3.2, "3.2% 商贷"], [3.5, "3.5% 二套"]].map(([v, t]) => '<option value="' + v + '"' + (v === calcRate ? " selected" : "") + '>' + t + "</option>").join("") + '</select></label>' +
        "</div>" +
        '<div class="calcResult">' +
          '<div class="calcVal"><span>预估首付</span><b>' + downWan.toFixed(1) + ' 万</b></div>' +
          '<div class="calcVal"><span>30年等额本息</span><b>¥' + fmt(monthlyPay) + '/月</b></div>' +
          '<div class="calcVal"><span>月供/月租比</span><b>' + (estMonthlyRent ? (monthlyPay / estMonthlyRent).toFixed(2) + "x" : "--") + '</b></div>' +
        "</div>" +
      "</details>" +
      '<div class="sourceFoot">口径：' + escapeHtml([r.quality, r.source, r.estimateBasis].filter(Boolean).join(" · ")) + "</div>"
    ) : '<div class="sourceFoot">该区域暂无独立公开商品住宅均价样本。</div>');

  document.getElementById("dossierFavBtn").onclick = () => toggleFav(r);
  document.getElementById("dossierCmpBtn").onclick = () => toggleCompare(r.id);
  document.getElementById("dossierShareBtn").onclick = () => copyShareLink(r);
  selected.querySelectorAll("[data-dlayout]").forEach(btn => {
    btn.onclick = () => { if (typeof setRentLayout === "function") setRentLayout(btn.dataset.dlayout); };
  });

  const areaSel = document.getElementById("calcAreaSel");
  if (areaSel) {
    areaSel.onchange = e => { calcArea = Number(e.target.value); renderDossier(r); };
    document.getElementById("calcDownSel").onchange = e => { calcDown = Number(e.target.value); renderDossier(r); };
    document.getElementById("calcRateSel").onchange = e => { calcRate = Number(e.target.value); renderDossier(r); };
  }

  mountDistrictPlatesUI(r);
  if (typeof renderBuyingAdviceUI === "function") renderBuyingAdviceUI(r);

  if (r.trendKey) {
    ensureTrendsLoaded().then(trends => {
      if (activeId !== r.id) return;
      const mount = document.getElementById("trendMount");
      if (mount && trends[r.trendKey]) mount.innerHTML = renderTrendSvg(trends[r.trendKey], r);
    });
  }
}

function toggleCompare(id) {
  const idx = compareIds.indexOf(id);
  if (idx >= 0) {
    compareIds.splice(idx, 1);
  } else {
    if (compareIds.length >= 4) {
      showToast("对比篮最多同时对比 4 个区域");
      return;
    }
    compareIds.push(id);
    showToast("已加入对比篮");
  }
  updateCompareUI();
  if (activeId === id) renderDossier(placeById.get(id));
  renderRows(search.value);
}

function renderCompareOverlaySvg(items, trends) {
  if (!trends || items.length < 2) return "";
  const palette = ["#0c6e8c", "#d97706", "#0c7b5e", "#7c3aed"];
  const seriesList = items.map((r, idx) => {
    const t = r.trendKey ? trends[r.trendKey] : null;
    if (!t?.series?.length) return null;
    const base = t.series.find(s => s[1])?.[1];
    if (!base) return null;
    const pts = t.series.map((s, i) => (s[1] ? { i, m: s[0], idxVal: Number(((s[1] / base) * 100).toFixed(1)) } : null)).filter(Boolean);
    return pts.length >= 2 ? { r, color: palette[idx % palette.length], pts, months: t.series.map(s => s[0]) } : null;
  }).filter(Boolean);
  if (seriesList.length < 2) return "";

  const allVals = seriesList.flatMap(s => s.pts.map(p => p.idxVal));
  const minV = Math.min(94, Math.min(...allVals) - 1.5);
  const maxV = Math.max(106, Math.max(...allVals) + 1.5);
  const span = Math.max(4, maxV - minV);
  const W = 760, H = 104, padL = 34, padR = 14, padT = 10, padB = 18;
  const maxLen = Math.max(...seriesList.map(s => s.months.length));
  const xFor = i => padL + (i / Math.max(1, maxLen - 1)) * (W - padL - padR);
  const yFor = v => padT + (1 - (v - minV) / span) * (H - padT - padB);
  const y100 = yFor(100);
  const refMonths = seriesList[0].months;

  return '<div class="trendBox" style="margin-bottom:10px">' +
    '<div class="trendHead"><strong style="font-size:12px">近12个月走势同图对比（首月基准 = 100）</strong>' +
    '<div class="trendLegend">' + seriesList.map(s => '<span><i class="legendLine" style="background:' + s.color + '"></i>' + escapeHtml(s.r.city === s.r.name ? s.r.name : s.r.city.replace(/市$/, "") + s.r.name) + ' (' + s.pts[s.pts.length - 1].idxVal + ')</span>').join("") + '</div></div>' +
    '<svg class="trendSvg" style="height:104px" viewBox="0 0 ' + W + " " + H + '">' +
    '<line x1="' + padL + '" y1="' + y100.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + y100.toFixed(1) + '" stroke="var(--line-strong)" stroke-dasharray="3 3"/>' +
    '<text x="' + (padL - 4) + '" y="' + (y100 + 3).toFixed(1) + '" font-size="11" text-anchor="end" fill="var(--ink-muted)">100</text>' +
    seriesList.map(s => '<path d="' + s.pts.map((p, k) => (k ? "L" : "M") + xFor(p.i).toFixed(1) + " " + yFor(p.idxVal).toFixed(1)).join("") + '" fill="none" stroke="' + s.color + '" stroke-width="2.2"/>').join("") +
    '<text x="' + padL + '" y="' + (H - 3) + '" font-size="11" fill="var(--ink-muted)">' + refMonths[0].slice(2) + '</text>' +
    '<text x="' + ((W + padL) / 2) + '" y="' + (H - 3) + '" font-size="11" text-anchor="middle" fill="var(--ink-muted)">' + refMonths[Math.floor(refMonths.length / 2)].slice(2) + '</text>' +
    '<text x="' + (W - padR) + '" y="' + (H - 3) + '" font-size="11" text-anchor="end" fill="var(--ink-muted)">' + refMonths[refMonths.length - 1].slice(2) + '</text>' +
    '</svg></div>';
}

function updateCompareUI() {
  compareDock.classList.toggle("hasItems", compareIds.length > 0);
  compareCountEl.textContent = `对比篮 (${compareIds.length}/4)`;
  if (!compareIds.length) { compareOpen = false; compareSheet.classList.remove("open"); return; }
  if (!compareOpen) { compareSheet.classList.remove("open"); return; }
  compareSheet.classList.add("open");
  const items = compareIds.map(id => placeById.get(id)).filter(Boolean);
  const overlayChart = trendsCache ? renderCompareOverlaySvg(items, trendsCache) : '<div id="cmpTrendMount"></div>';
  compareSheet.innerHTML =
    overlayChart +
    '<table class="cmpTable">' +
      '<thead><tr><th>对比维度</th>' + items.map(r => '<td class="cmpHeadCell">' + escapeHtml(r.city === r.name ? r.name : r.city + " " + r.name) + ' <button type="button" class="linkBtn cmpRm" data-id="' + r.id + '">移除</button></td>').join("") + '</tr></thead>' +
      '<tbody>' +
        '<tr><th>二手挂牌均价</th>' + items.map(r => "<td><b>" + (r.price ? fmt(r.price) + " 元/㎡" : "--") + "</b></td>").join("") + "</tr>" +
        '<tr><th>新房参考均价</th>' + items.map(r => "<td>" + (r.newPrice ? fmt(r.newPrice) + " 元/㎡" + (r.newPriceEstimated ? " (估)" : "") : "--") + "</td>").join("") + "</tr>" +
        '<tr><th>环比 / 同比</th>' + items.map(r => "<td>" + escapeHtml(r.mom || "--") + (r.yoy ? " / " + escapeHtml(r.yoy) : "") + "</td>").join("") + "</tr>" +
        '<tr><th>距十年峰值</th>' + items.map(r => "<td>" + (r.drawdownPct !== undefined ? r.drawdownPct + "%" : "--") + "</td>").join("") + "</tr>" +
        '<tr><th>年租金回报率</th>' + items.map(r => "<td>" + (r.rentYield ? r.rentYield.toFixed(2) + "%" : "--") + "</td>").join("") + "</tr>" +
        '<tr><th>房价收入比</th>' + items.map(r => "<td>" + (r.priceToIncome ? r.priceToIncome.toFixed(1) + " 年" : "--") + "</td>").join("") + "</tr>" +
        '<tr><th>90㎡总价 / 月供</th>' + items.map(r => {
          if (!r.price) return "<td>--</td>";
          const tot = ((r.price * 90) / 10000).toFixed(1);
          const mp = Math.round(calcMonthlyPayment(r.price * 90 * 0.85, 3.0, 30));
          return `<td>${tot}万 / ¥${fmt(mp)}</td>`;
        }).join("") + "</tr>" +
      "</tbody></table>";
  compareSheet.querySelectorAll(".cmpRm").forEach(b => { b.onclick = () => toggleCompare(b.dataset.id); });
  if (!trendsCache && items.length >= 2) {
    ensureTrendsLoaded().then(tr => {
      const m = document.getElementById("cmpTrendMount");
      if (m && compareOpen) m.outerHTML = renderCompareOverlaySvg(items, tr);
    });
  }
}

function copyShareLink(r) {
  const url = new URL(location.href);
  url.searchParams.set("region", `${r.city}|${r.name}`);
  url.searchParams.set("metric", metricMode);
  let targetLon, targetLat, targetZ = Math.max(state.scale, 3.5);
  if (typeof selectedCommunityDetail !== "undefined" && selectedCommunityDetail?.lng && selectedCommunityDetail?.lat) {
    targetLon = selectedCommunityDetail.lng;
    targetLat = selectedCommunityDetail.lat;
    targetZ = Math.max(state.scale, 28);
  } else if (selectedPlateInfo && selectedPlateInfo.distId === r.id) {
    url.searchParams.set("plate", selectedPlateInfo.n);
    const subInfo = getDistrictSubItems(r);
    const cells = subInfo ? computeStreetSeedsForDistrict(r, subInfo) : null;
    const cell = cells?.[selectedPlateInfo.pIdx];
    [targetLon, targetLat] = cell ? svgToLonLat(cell.lx, cell.ly) : svgToLonLat(r.cx, r.cy);
    targetZ = Math.max(state.scale, 16);
  } else {
    url.searchParams.delete("plate");
    [targetLon, targetLat] = svgToLonLat(r.cx, r.cy);
  }
  url.searchParams.set("lng", targetLon.toFixed(4));
  url.searchParams.set("lat", targetLat.toFixed(4));
  url.searchParams.set("z", targetZ.toFixed(2));
  history.replaceState(null, "", url.toString());
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(url.toString()).then(() => showToast("已复制当前片区/街道分享链接"));
  } else {
    showToast("地址栏已更新为分享链接");
  }
}

function computeMicroFocusMix() {
  if (!fineModeEnabled || regionBgMode === "macro") return 0;
  if (regionBgMode === "micro") return state.scale >= 14 ? 1 : 0;
  const compCnt = typeof renderedCompoundsByKey !== "undefined" ? renderedCompoundsByKey.size : 0;
  const pinCnt = typeof renderedCommPinsByKey !== "undefined" ? renderedCommPinsByKey.size : 0;
  if (state.scale <= 155 || (compCnt < 2 && pinCnt < 4)) return 0;
  const zoomT = smoothStep01(155, 315, state.scale);
  const dataW = compCnt >= 5 ? 1 : compCnt >= 2 ? 0.85 : 0.55;
  return zoomT * dataW;
}

function isMicroInteractionActive() {
  if (!fineModeEnabled) return false;
  if (regionBgMode === "micro" && state.scale >= 16) return true;
  const compCnt = typeof renderedCompoundsByKey !== "undefined" ? renderedCompoundsByKey.size : 0;
  const pinCnt = typeof renderedCommPinsByKey !== "undefined" ? renderedCommPinsByKey.size : 0;
  if (lastFocusMix >= 0.18) return true;
  if (state.scale >= 88 && (compCnt >= 2 || pinCnt >= 3)) return true;
  return false;
}

function updateEffectiveLayerOpacities() {
  const mix = computeMicroFocusMix();
  lastFocusMix = mix;
  const isZero = overlayOpacity <= 0.005;
  const baseMacro = (tilesVisible || customOpacityTouched) ? overlayOpacity : Math.max(overlayOpacity, 0.86);
  let effMacro = isZero ? 0 : baseMacro * (1 - mix);
  if (effMacro < 0.012) effMacro = 0;

  const streetEmerge = smoothStep01(8.8, 22, state.scale);
  const streetFillOp = 0.90 * streetEmerge;
  const streetBorderOp = 0.76 * streetEmerge * (1 - 0.78 * mix);

  const opMul = isZero
    ? 0
    : (overlayOpacity <= 0.30 ? (overlayOpacity / 0.30) : (1.0 + ((overlayOpacity - 0.30) / 0.70) * 0.48));
  const baseComp = tilesVisible ? (0.48 + 0.20 * mix) : (0.54 + 0.20 * mix);
  const effComp = isZero ? 0 : Math.min(0.92, baseComp * opMul);
  const hoverComp = isZero ? 0 : Math.min(0.92, effComp + 0.18);
  const strokeComp = isZero ? 0.18 : (0.60 + 0.18 * mix);

  const hoverFillOp = 0.13 * (1 - smoothStep01(30, 72, state.scale)) * (1 - mix);
  const hoverStrokeOp = 0.96 * (1 - smoothStep01(72, 135, state.scale)) * (1 - mix);
  const hasMicroSel = Boolean(
    (typeof selectedCommunityDetail !== "undefined" && selectedCommunityDetail) ||
    (typeof selectedMicroCompound !== "undefined" && selectedMicroCompound)
  );
  const selFillOp = (hasMicroSel && state.scale >= 24) ? 0 : (0.14 * (1 - smoothStep01(20, 56, state.scale)) * (1 - mix));
  const selStrokeOp = (hasMicroSel && state.scale >= 45 ? 0.22 : 0.96) * (1 - 0.74 * mix);
  const selPulseOp = (hasMicroSel && state.scale >= 36) ? 0 : (0.22 * (1 - smoothStep01(24, 65, state.scale)) * (1 - mix));

  const rootStyle = document.documentElement.style;
  rootStyle.setProperty("--overlay-opacity", overlayOpacity.toFixed(2));
  rootStyle.setProperty("--effective-overlay-opacity", effMacro.toFixed(3));
  rootStyle.setProperty("--street-fill-opacity", streetFillOp.toFixed(3));
  rootStyle.setProperty("--street-border-opacity", streetBorderOp.toFixed(2));
  rootStyle.setProperty("--compound-fill-opacity", effComp.toFixed(3));
  rootStyle.setProperty("--compound-hover-opacity", hoverComp.toFixed(3));
  rootStyle.setProperty("--compound-stroke-opacity", strokeComp.toFixed(2));
  rootStyle.setProperty("--macro-hover-fill-op", hoverFillOp.toFixed(3));
  rootStyle.setProperty("--macro-hover-stroke-op", hoverStrokeOp.toFixed(3));
  rootStyle.setProperty("--macro-sel-fill-op", selFillOp.toFixed(3));
  rootStyle.setProperty("--macro-sel-stroke-op", selStrokeOp.toFixed(3));
  rootStyle.setProperty("--macro-sel-pulse-op", selPulseOp.toFixed(3));

  const microInteract = isMicroInteractionActive();
  if (mapShell) {
    mapShell.classList.toggle("microFocusActive", mix >= 0.55);
    mapShell.classList.toggle("microInteractOn", microInteract);
  }
  if (microInteract) {
    if (currentHoverId) setHoverHighlight(null);
    if (currentSubHoverKey && currentSubHoverKind === "zone") setSubHoverHighlight("", "");
    if (lastTooltipRenderCtx && (lastTooltipRenderCtx.type === "macro" || (lastTooltipRenderCtx.type === "street" && !lastTooltipRenderCtx.fromCapsule))) {
      hideTip();
    }
  }

  if (bgFocusBtn) {
    const isFocusOn = mix >= 0.55 || regionBgMode === "micro";
    bgFocusBtn.classList.toggle("bgFocusActive", isFocusOn);
    bgFocusBtn.classList.toggle("active", regionBgMode === "macro");
    if (regionBgMode === "micro") bgFocusBtn.textContent = "底色:仅小区";
    else if (regionBgMode === "macro") bgFocusBtn.textContent = "底色:常显";
    else bgFocusBtn.textContent = mix >= 0.55 ? "已淡出底色·聚焦小区" : "底色:自动淡出";
  }
  if (legendLineSampleEl) legendLineSampleEl.style.display = mix >= 0.55 ? "none" : "";
  if (bgModeAutoBtn) bgModeAutoBtn.classList.toggle("active", regionBgMode === "auto");
  if (bgModeMicroBtn) bgModeMicroBtn.classList.toggle("active", regionBgMode === "micro");
  if (bgModeMacroBtn) bgModeMacroBtn.classList.toggle("active", regionBgMode === "macro");
}

function setRegionBgMode(nextMode, silent = false) {
  if (nextMode !== "auto" && nextMode !== "micro" && nextMode !== "macro") return;
  regionBgMode = nextMode;
  if (typeof lastMicroPolySig !== "undefined") lastMicroPolySig = "";
  updateEffectiveLayerOpacities();
  if (nextMode === "micro" && typeof ensureViewportMicroArea === "function" && state.scale >= 16) {
    ensureViewportMicroArea();
  }
  scheduleTransform({ forceLabels: true });
  if (!silent) {
    const msg = nextMode === "auto"
      ? "区域底色：自动淡出（放大看小区时自动关闭大区底色）"
      : nextMode === "micro"
        ? "区域底色：仅看小区色（已关闭大区域背景填充）"
        : "区域底色：始终保留（放大时继续叠加区县与街道底色）";
    showToast(msg);
  }
}

function applyOverlayOpacity() {
  overlayOpacityValue.textContent = Math.round(overlayOpacity * 100) + "%";
  updateEffectiveLayerOpacities();
}
function loadLabelCfg() {
  try {
    const raw = JSON.parse(localStorage.getItem(LABEL_CFG_KEY) || "null");
    if (!raw || typeof raw !== "object") return;
    const clampR = (v, lo, hi, fb) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Number(v))) : fb);
    labelCfg.master = clampR(raw.master, 0.5, 2.0, 1.0);
    labelCfg.density = clampR(raw.density, 0.55, 1.6, 1.0);
    labelCfg.autoMode = (raw.autoMode === "smart" || raw.autoMode === "strong" || raw.autoMode === "fixed") ? raw.autoMode : "smart";
    labelCfg.region = clampR(raw.region, 0.5, 2.0, 1.0);
    labelCfg.street = clampR(raw.street, 0.5, 2.0, 1.0);
    labelCfg.comm = clampR(raw.comm, 0.5, 2.0, 1.0);
    labelCfg.metro = clampR(raw.metro, 0.5, 2.0, 1.0);
    labelCfg.poi = clampR(raw.poi, 0.5, 2.0, 1.0);
    labelCfg.visRegion = raw.visRegion !== false;
    labelCfg.visStreet = raw.visStreet !== false;
    labelCfg.visComm = raw.visComm !== false;
    labelCfg.visMetro = raw.visMetro !== false;
    labelCfg.visPoi = raw.visPoi !== false;
    labelScale = labelCfg.master * labelScaleBase;
  } catch (_) {}
}

function saveLabelCfg() {
  try { localStorage.setItem(LABEL_CFG_KEY, JSON.stringify(labelCfg)); } catch (_) {}
}

function smoothStep01(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / Math.max(1e-6, e1 - e0)));
  return t * t * (3 - 2 * t);
}

function getCssNormFactor() {
  const vm = (typeof viewMetrics === "function" ? viewMetrics().scale : 1) || 1;
  return 1.0465 / Math.max(0.56, Math.min(1.42, vm));
}

function isLabelCatVisible(cat) {
  if (!labelsVisible) return false;
  if (cat === "region" || cat === "city") return labelCfg.visRegion;
  if (cat === "street") return labelCfg.visStreet;
  if (cat === "comm" || cat === "commPin" || cat === "commParcel") return labelCfg.visComm;
  if (cat === "metro") return labelCfg.visMetro;
  if (cat === "poi") return labelCfg.visPoi;
  return true;
}

function getLabelCollisionPad(basePad = 2.2) {
  const d = Math.max(0.55, Math.min(1.6, labelCfg.density || 1.0));
  return Math.max(0.8, Math.min(7.0, basePad / Math.pow(d, 0.85)));
}

function getLabelDensityBudgetFactor() {
  const vp = typeof getViewportLabelFactor === "function" ? getViewportLabelFactor() : 1;
  const d = Math.max(0.55, Math.min(1.6, labelCfg.density || 1.0));
  return vp * Math.pow(d, 1.15);
}

function getMetroDotUserMul() {
  return Math.max(0.45, Math.min(2.4, (labelCfg.master || 1) * (labelCfg.metro || 1)));
}

function getAutoZoomLabelCurve(cat, extra = {}) {
  const selBoost = extra.isSelected || extra.isActive ? 1.10 : 1.0;
  if (labelCfg.autoMode === "fixed") return selBoost;
  const logZ = Math.log2(Math.max(0.8, state.scale));
  let raw = 1.0;

  if (cat === "city") {
    raw = 0.92 + 0.20 * smoothStep01(-0.2, 1.35, logZ);
  } else if (cat === "region") {
    raw = (0.85 + 0.22 * smoothStep01(1.45, 3.1, logZ) - 0.16 * smoothStep01(3.9, 5.15, logZ))
      * (extra.isInherited ? 0.93 : 1.02)
      * (extra.isActive ? 1.12 : 1.0);
  } else if (cat === "street") {
    raw = (0.84 + 0.20 * smoothStep01(3.05, 4.6, logZ) - 0.14 * smoothStep01(6.3, 8.4, logZ))
      * (extra.isSelected ? 1.10 : 1.0);
  } else if (cat === "commPin") {
    raw = (0.82 + 0.46 * smoothStep01(4.0, 9.6, logZ)) * (extra.isSelected ? 1.12 : 1.0);
  } else if (cat === "commParcel") {
    const zoomPart = 0.84 + 0.36 * smoothStep01(5.0, 9.6, logZ);
    const parcelPart = 0.88 + 0.26 * smoothStep01(10, 150, extra.spanPx || 30);
    raw = zoomPart * parcelPart * (extra.isMatched ? 1.04 : 0.98);
  } else if (cat === "metro") {
    const role = extra.hub ? 1.07 : extra.transfer ? 1.03 : 0.97;
    raw = (0.85 + 0.36 * smoothStep01(3.4, 9.4, logZ)) * role;
  } else if (cat === "poi") {
    const role = extra.kind === "rail" ? 1.08 : extra.kind === "exit" ? 0.90 : (extra.kind === "shop" || extra.kind === "park") ? 0.96 : 1.0;
    raw = (0.84 + 0.35 * smoothStep01(3.9, 9.4, logZ)) * role;
  }

  const amp = labelCfg.autoMode === "strong" ? 1.45 : 1.0;
  return Math.max(0.55, Math.min(1.65, 1 + (raw - 1) * amp));
}

function getLabelSMul(cat, extra = {}) {
  const catMul = (cat === "city" || cat === "region") ? labelCfg.region
    : cat === "street" ? labelCfg.street
    : (cat === "commPin" || cat === "commParcel" || cat === "comm") ? labelCfg.comm
    : cat === "metro" ? labelCfg.metro
    : labelCfg.poi;
  const val = getCssNormFactor() * (labelCfg.master || 1) * (catMul || 1) * getAutoZoomLabelCurve(cat, extra);
  return Math.max(0.38, Math.min(3.2, val));
}

function refreshAllMapLabelsOnly() {
  const sharedPlacedBoxes = [];
  if (typeof renderCommunityPins === "function") renderCommunityPins(sharedPlacedBoxes);
  if (typeof renderMetroNetwork === "function") renderMetroNetwork(sharedPlacedBoxes);
  updateVisibleLabels(sharedPlacedBoxes);
  if (typeof renderMicroFootprintsAndPois === "function") renderMicroFootprintsAndPois(sharedPlacedBoxes);
  if (commuteActive) renderCommuteOverlay();
}

function scheduleLabelRefreshOnly() {
  if (labelDragRaf) return;
  labelDragRaf = requestAnimationFrame(() => {
    labelDragRaf = 0;
    refreshAllMapLabelsOnly();
  });
}

function syncLabelPanelDOM() {
  const masterPct = Math.round(labelCfg.master * 100);
  const densPct = Math.round(labelCfg.density * 100);
  if (labelScaleInput) labelScaleInput.value = String(masterPct);
  if (labelScaleValue) labelScaleValue.textContent = masterPct + "%";
  if (labelDensityInput) labelDensityInput.value = String(densPct);
  if (labelDensityValue) labelDensityValue.textContent = densPct + "%";
  if (toggleLabelsButton) {
    toggleLabelsButton.classList.toggle("active", labelsVisible);
    toggleLabelsButton.textContent = labelsVisible ? "总开关:开" : "总开关:关";
  }
  if (lblAutoSmartBtn) lblAutoSmartBtn.classList.toggle("active", labelCfg.autoMode === "smart");
  if (lblAutoStrongBtn) lblAutoStrongBtn.classList.toggle("active", labelCfg.autoMode === "strong");
  if (lblAutoFixedBtn) lblAutoFixedBtn.classList.toggle("active", labelCfg.autoMode === "fixed");

  document.querySelectorAll(".lblPresetBtn[data-lpreset]").forEach(btn => {
    btn.classList.toggle("active", Number(btn.dataset.lpreset) === masterPct);
  });

  const cats = [
    ["region", "visRegion", "catToggleRegion", "lblScaleRegion", "lblValRegion", "省市/区县"],
    ["street", "visStreet", "catToggleStreet", "lblScaleStreet", "lblValStreet", "街道/商圈"],
    ["comm", "visComm", "catToggleComm", "lblScaleComm", "lblValComm", "小区/地块"],
    ["metro", "visMetro", "catToggleMetro", "lblScaleMetro", "lblValMetro", "地铁/线路"],
    ["poi", "visPoi", "catTogglePoi", "lblScalePoi", "lblValPoi", "学校/配套"],
  ];
  for (let i = 0; i < cats.length; i += 1) {
    const [key, visKey, btnId, slId, valId, title] = cats[i];
    const pct = Math.round((labelCfg[key] || 1) * 100);
    const on = Boolean(labelsVisible && labelCfg[visKey]);
    const sl = document.getElementById(slId);
    const vl = document.getElementById(valId);
    const bt = document.getElementById(btnId);
    if (sl) sl.value = String(pct);
    if (vl) vl.textContent = pct + "%";
    if (bt) {
      bt.classList.toggle("active", on);
      bt.classList.toggle("off", !on);
      bt.textContent = `${on ? "✓" : "✕"} ${title}`;
    }
  }
}

function applyLabelScale() {
  labelScale = (labelCfg.master || 1) * labelScaleBase;
  document.documentElement.style.setProperty("--label-scale", labelScale.toFixed(2));
  syncLabelPanelDOM();
}

function viewMetrics() {
  if (viewMetricCache) return viewMetricCache;
  const rect = svg.getBoundingClientRect(), box = svg.viewBox.baseVal;
  const scale = Math.min(rect.width / box.width, rect.height / box.height) || 1;
  const drawnW = box.width * scale, drawnH = box.height * scale;
  return (viewMetricCache = { rect, box, scale, offsetX: rect.left + (rect.width - drawnW) / 2, offsetY: rect.top + (rect.height - drawnH) / 2 });
}
function clientToSvg(clientX, clientY) { const m = viewMetrics(); return { x: m.box.x + (clientX - m.offsetX) / m.scale, y: m.box.y + (clientY - m.offsetY) / m.scale }; }
function clientDeltaToSvg(dx, dy) { const m = viewMetrics(); return { x: dx / m.scale, y: dy / m.scale }; }
function svgToContent(point) { return { x: (point.x - state.x) / state.scale, y: (point.y - state.y) / state.scale }; }
function svgVisibleBox() {
  const m = viewMetrics();
  if (!m.rect || m.rect.width <= 0 || m.rect.height <= 0) {
    return { minX: m.box.x, minY: m.box.y, maxX: m.box.x + m.box.width, maxY: m.box.y + m.box.height };
  }
  const tl = clientToSvg(m.rect.left, m.rect.top);
  const br = clientToSvg(m.rect.right, m.rect.bottom);
  return {
    minX: Math.min(tl.x, br.x),
    minY: Math.min(tl.y, br.y),
    maxX: Math.max(tl.x, br.x),
    maxY: Math.max(tl.y, br.y),
  };
}
function svgCenterPoint() { const box = svg.viewBox.baseVal; return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; }
function invalidateViewMetrics() { viewMetricCache = null; }

function clampValue(v, min, max) { return Math.max(min, Math.min(max, v)); }
function clampPan() {
  const view = svgVisibleBox(), viewW = view.maxX - view.minX, viewH = view.maxY - view.minY;
  const padX = Math.min(90, viewW * 0.16), padY = Math.min(90, viewH * 0.16);
  const limX1 = view.maxX - padX - mapBounds.maxX * state.scale;
  const limX2 = view.minX + padX - mapBounds.minX * state.scale;
  const limY1 = view.maxY - padY - mapBounds.maxY * state.scale;
  const limY2 = view.minY + padY - mapBounds.minY * state.scale;
  state.x = clampValue(state.x, Math.min(limX1, limX2), Math.max(limX1, limX2));
  state.y = clampValue(state.y, Math.min(limY1, limY2), Math.max(limY1, limY2));
}

function mercatorToLat(y) { return ((Math.atan(Math.exp((y * Math.PI) / 180)) * 2 - Math.PI / 2) * 180) / Math.PI; }
function svgToLonLat(x, y) {
  const lon = (x - projection.ox) / projection.scale + projection.minX;
  const mercY = projection.minY + (projection.oy - y) / projection.scale;
  return [lon, mercatorToLat(mercY)];
}
function projectLonLat(lon, lat) {
  const rad = (lat * Math.PI) / 180;
  const mercY = (Math.log(Math.tan(Math.PI / 4 + rad / 2)) * 180) / Math.PI;
  return { x: projection.ox + (lon - projection.minX) * projection.scale, y: projection.oy - (mercY - projection.minY) * projection.scale };
}
function lonToTileX(lon, z) { return Math.floor(((lon + 180) / 360) * Math.pow(2, z)); }
function latToTileY(lat, z) { const rad = (lat * Math.PI) / 180; return Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * Math.pow(2, z)); }
function tileXToLon(x, z) { return (x / Math.pow(2, z)) * 360 - 180; }
function tileYToLat(y, z) { const n = Math.PI - (2 * Math.PI * y) / Math.pow(2, z); return (Math.atan(Math.sinh(n)) * 180) / Math.PI; }
function tileUrl(x, y, z) {
  if (baseTileStyle === "clean") {
    const sub = (x + y) & 3;
    const invY = Math.pow(2, z) - 1 - y;
    const sid = document.documentElement.dataset.theme === "dark" ? 4 : 8;
    return "https://rt" + sub + ".map.gtimg.com/tile?z=" + z + "&x=" + x + "&y=" + invY + "&type=vector&styleid=" + sid;
  }
  const sub = ((x + y) % 4) + 1;
  return "https://webrd0" + sub + ".is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x=" + x + "&y=" + y + "&z=" + z;
}

function syncTileStyleUI() {
  if (mapShell) mapShell.classList.toggle("amapTiles", baseTileStyle === "amap");
  if (tileStyleCleanBtn) tileStyleCleanBtn.classList.toggle("active", baseTileStyle === "clean");
  if (tileStyleAmapBtn) tileStyleAmapBtn.classList.toggle("active", baseTileStyle === "amap");
  if (tileAttributionEl) tileAttributionEl.textContent = baseTileStyle === "clean" ? "底图 © 腾讯地图" : "底图 © 高德地图";
}

function setBaseTileStyle(nextStyle, silent = false) {
  if (nextStyle !== "clean" && nextStyle !== "amap") return;
  baseTileStyle = nextStyle;
  try { localStorage.setItem("atlas-tile-style", baseTileStyle); } catch (_) {}
  syncTileStyleUI();
  if (tilesVisible) {
    lastTileKey = "";
    pendingTileKey = "";
    requestTileUpdate(true);
  }
  if (!silent) {
    showToast(baseTileStyle === "clean" ? "底图风格：清爽素雅（中性配色，无偏红干扰）" : "底图风格：经典高德标准底图");
  }
}

function clearTiles() {
  tileLoadToken += 1; lastTileKey = ""; pendingTileKey = "";
  tileBuffers.forEach((b, i) => { b.innerHTML = ""; b.classList.toggle("active", i === activeTileBuffer); });
}
function swapTileBuffer(nextIndex, tileKey, markup) {
  const next = tileBuffers[nextIndex], prev = tileBuffers[activeTileBuffer];
  next.innerHTML = markup; next.classList.add("active"); prev.classList.remove("active");
  activeTileBuffer = nextIndex; lastTileKey = tileKey; pendingTileKey = "";
  setTimeout(() => { if (tileBuffers[activeTileBuffer] !== prev) prev.innerHTML = ""; }, 180);
}
function preloadTileUrls(urls, token, onReady) {
  if (!urls.length) { onReady(); return; }
  let done = false, loaded = 0;
  const finish = () => { if (done || token !== tileLoadToken) return; loaded += 1; if (loaded >= urls.length) { done = true; onReady(); } };
  urls.forEach(url => { const image = new Image(); image.decoding = "async"; image.onload = finish; image.onerror = finish; image.src = url; });
  setTimeout(() => { if (done || token !== tileLoadToken) return; done = true; onReady(); }, 1800);
}

function visibleContentBounds() {
  const view = svgVisibleBox();
  const corners = [{ x: view.minX, y: view.minY }, { x: view.maxX, y: view.minY }, { x: view.maxX, y: view.maxY }, { x: view.minX, y: view.maxY }].map(svgToContent);
  return { minX: Math.min(...corners.map(p => p.x)), maxX: Math.max(...corners.map(p => p.x)), minY: Math.min(...corners.map(p => p.y)), maxY: Math.max(...corners.map(p => p.y)) };
}
function intersects(a, b) { return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY; }

function updateTiles() {
  if (!tilesVisible) { if (lastTileKey || pendingTileKey) clearTiles(); return; }
  const b = visibleContentBounds(), nw = svgToLonLat(b.minX, b.minY), se = svgToLonLat(b.maxX, b.maxY);
  const west = Math.max(-180, Math.min(nw[0], se[0])), east = Math.min(180, Math.max(nw[0], se[0]));
  const north = Math.max(-85, Math.min(85, Math.max(nw[1], se[1]))), south = Math.max(-85, Math.min(85, Math.min(nw[1], se[1])));
  let z = Math.max(4, Math.min(18, Math.round(5.1 + Math.log2(state.scale))));
  let x0 = lonToTileX(west, z), x1 = lonToTileX(east, z), y0 = latToTileY(north, z), y1 = latToTileY(south, z);
  const padTiles = 1;
  while ((x1 - x0 + 1 + padTiles * 2) * (y1 - y0 + 1 + padTiles * 2) > 144 && z > 4) { z -= 1; x0 = lonToTileX(west, z); x1 = lonToTileX(east, z); y0 = latToTileY(north, z); y1 = latToTileY(south, z); }
  const n = Math.pow(2, z);
  const xStart = Math.max(0, x0 - padTiles), xEnd = Math.min(n - 1, x1 + padTiles), yStart = Math.max(0, y0 - padTiles), yEnd = Math.min(n - 1, y1 + padTiles);
  const styleTag = baseTileStyle === "clean" ? ("clean-" + (document.documentElement.dataset.theme || "light")) : "amap";
  const tileKey = [styleTag, z, xStart, xEnd, yStart, yEnd].join(":");
  if (tileKey === lastTileKey || tileKey === pendingTileKey) return;
  pendingTileKey = tileKey;
  const token = ++tileLoadToken, tiles = [], urls = [];
  for (let x = xStart; x <= xEnd; x++) {
    for (let y = yStart; y <= yEnd; y++) {
      const p1 = projectLonLat(tileXToLon(x, z), tileYToLat(y, z)), p2 = projectLonLat(tileXToLon(x + 1, z), tileYToLat(y + 1, z)), url = tileUrl(x, y, z);
      const tw = p2.x - p1.x, th = p2.y - p1.y;
      const seamPad = Math.min(tw * 0.0025, 0.4 / Math.max(1, state.scale));
      urls.push(url);
      tiles.push('<image class="tileImage" href="' + url + '" x="' + p1.x.toFixed(6) + '" y="' + p1.y.toFixed(6) + '" width="' + (tw + seamPad).toFixed(6) + '" height="' + (th + seamPad).toFixed(6) + '" preserveAspectRatio="none"></image>');
    }
  }
  const markup = tiles.join(""), nextIndex = activeTileBuffer ? 0 : 1;
  preloadTileUrls(urls, token, () => {
    if (token !== tileLoadToken || pendingTileKey !== tileKey || !tilesVisible) return;
    requestAnimationFrame(() => swapTileBuffer(nextIndex, tileKey, markup));
  });
}
function requestTileUpdate(immediate = false) {
  if (tileUpdateTimer) { clearTimeout(tileUpdateTimer); tileUpdateTimer = 0; }
  if (!tilesVisible || immediate) { updateTiles(); return; }
  tileUpdateTimer = setTimeout(() => { tileUpdateTimer = 0; updateTiles(); }, 90);
}

// ============================================================================
// Sub-District Street / Plate Voronoi Tessellation (Clipped Watertight to District)
// ============================================================================

function parseSvgPathRings(d) {
  const rings = [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const subRe = /M([^MZ]+)Z/gi;
  let m;
  while ((m = subRe.exec(String(d || "")))) {
    const nums = m[1].match(/-?\d+(?:\.\d+)?/g);
    if (!nums || nums.length < 6) continue;
    const ring = [];
    for (let i = 0; i < nums.length - 1; i += 2) {
      const x = Number(nums[i]), y = Number(nums[i + 1]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      ring.push([x, y]);
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
    if (ring.length >= 3) rings.push(ring);
  }
  if (!rings.length || !Number.isFinite(minX)) return null;
  return { rings, bbox: { minX, minY, maxX, maxY }, d: String(d) };
}

function pointInRing2D(px, py, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
    if (((yi > py) !== (yj > py)) && (px < ((xj - xi) * (py - yi)) / ((yj - yi) || 1e-9) + xi)) inside = !inside;
  }
  return inside;
}

function pointInRings2D(px, py, rings) {
  let inside = false;
  for (let i = 0; i < rings.length; i += 1) {
    if (pointInRing2D(px, py, rings[i])) inside = !inside;
  }
  return inside;
}

function getDistrictGeoCache(r) {
  if (!r) return null;
  if (r._geoCache) return r._geoCache;
  const d = pathDataOf(r);
  if (!d) return null;
  const parsed = parseSvgPathRings(d);
  if (parsed) r._geoCache = parsed;
  return r._geoCache || null;
}

function getDistrictSubItems(r) {
  if (!r?.sk || !streetPlatesCache) return null;
  const dp = streetPlatesCache.platesByDistrict?.[r.sk];
  if (dp?.plates?.length) {
    return { items: dp.plates, isOfficialOnly: false, dp };
  }
  const off = streetPlatesCache.officialStreets?.[r.sk];
  if (off?.length) {
    return {
      items: off.slice(0, 14).map(s => ({ n: s.replace(/(街道办事处|办事处)$/, "街道"), p: r.price, isOfficialOnly: true })),
      isOfficialOnly: true,
      dp: null,
    };
  }
  return null;
}

function lookupRealPlateAnchor(r, pl, dp, bbox) {
  const padX = Math.max(0.25, (bbox.maxX - bbox.minX) * 0.12);
  const padY = Math.max(0.25, (bbox.maxY - bbox.minY) * 0.12);
  const inBox = pt => pt.x >= bbox.minX - padX && pt.x <= bbox.maxX + padX && pt.y >= bbox.minY - padY && pt.y <= bbox.maxY + padY;

  // 1. Average real hydrated Fang community coordinates in this plate
  if (pl.u && typeof getKnownPlateCommunities === "function") {
    const comms = getKnownPlateCommunities(pl.u, dp?.scaleFactor || 1);
    if (comms?.length) {
      let sx = 0, sy = 0, cnt = 0;
      for (let i = 0; i < comms.length; i += 1) {
        const it = comms[i];
        const det = (typeof xqBrowserCache !== "undefined" ? xqBrowserCache.details[`${it.c}:${it.id}`]?.detail : null)
          || (typeof cityShardCache !== "undefined" ? cityShardCache.get(it.c)?.details?.[it.id] : null);
        if (det?.lng && det?.lat) {
          const pt = projectLonLat(det.lng, det.lat);
          if (inBox(pt)) { sx += pt.x; sy += pt.y; cnt += 1; }
        }
      }
      if (cnt > 0) return { x: sx / cnt, y: sy / cnt };
    }
  }

  // 2. Match OSM neighborhood/village/suburb place nodes in microCellCache
  if (typeof microCellCache !== "undefined" && microCellCache.size) {
    const cleanPl = String(pl.n || "").replace(/(街道|镇|乡|社区|片区|板块|中心区|村)$/, "");
    if (cleanPl.length >= 2) {
      for (const cell of microCellCache.values()) {
        for (let i = 0; i < (cell.pois?.length || 0); i += 1) {
          const p = cell.pois[i];
          if (p.kind !== "place") continue;
          const cleanP = String(p.name || "").replace(/(街道|镇|乡|社区|村)$/, "");
          if (cleanP === cleanPl || (cleanPl.length >= 2 && (cleanP.includes(cleanPl) || cleanPl.includes(cleanP)))) {
            const pt = projectLonLat(p.lon, p.lat);
            if (inBox(pt)) return pt;
          }
        }
      }
    }
  }
  return null;
}

function clipConvexPolyHalfPlane(poly, mx, my, nx, ny) {
  if (!poly || poly.length < 3) return [];
  const out = [];
  for (let i = 0; i < poly.length; i += 1) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const da = (a[0] - mx) * nx + (a[1] - my) * ny;
    const db = (b[0] - mx) * nx + (b[1] - my) * ny;
    if (da >= 0) {
      out.push(a);
      if (db < 0) {
        const t = da / (da - db);
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
    } else if (db >= 0) {
      const t = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

function polyCentroid2D(poly) {
  if (!poly || !poly.length) return [0, 0];
  let sx = 0, sy = 0;
  for (let i = 0; i < poly.length; i += 1) { sx += poly[i][0]; sy += poly[i][1]; }
  return [sx / poly.length, sy / poly.length];
}

function computeStreetSeedsForDistrict(r, subInfo) {
  if (!r || !subInfo?.items?.length) return null;
  const geo = getDistrictGeoCache(r);
  if (!geo) return null;
  const cacheKey = `${subInfo.items.length}:${subInfo.isOfficialOnly ? 1 : 0}:${r._seedVer || 0}`;
  if (r._streetSeeds && r._streetSeeds.key === cacheKey) return r._streetSeeds.cells;

  const { rings, bbox } = geo;
  const bw = Math.max(0.05, bbox.maxX - bbox.minX), bh = Math.max(0.05, bbox.maxY - bbox.minY);
  const M = subInfo.items.length;

  // Deterministic interior sample points inside the real district polygon
  const samples = [];
  const gridN = Math.min(18, Math.max(8, Math.ceil(Math.sqrt(M * 16))));
  let rng = strHash(r.sk || r.id) || 1337;
  const nextRand = () => { rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0; return rng / 4294967296; };

  for (let gx = 0; gx < gridN; gx += 1) {
    for (let gy = 0; gy < gridN; gy += 1) {
      const sx = bbox.minX + ((gx + 0.2 + nextRand() * 0.6) / gridN) * bw;
      const sy = bbox.minY + ((gy + 0.2 + nextRand() * 0.6) / gridN) * bh;
      if (pointInRings2D(sx, sy, rings)) samples.push([sx, sy]);
    }
  }
  if (!samples.length) samples.push([r.cx, r.cy]);

  const seeds = new Array(M);
  const usedReal = [];
  for (let k = 0; k < M; k += 1) {
    const real = lookupRealPlateAnchor(r, subInfo.items[k], subInfo.dp, bbox);
    if (real) {
      seeds[k] = { x: real.x, y: real.y, isReal: true };
      usedReal.push([real.x, real.y]);
    }
  }

  // Place remaining seeds via farthest-point sampling inside district polygon
  const chosenPts = [...usedReal];
  for (let k = 0; k < M; k += 1) {
    if (seeds[k]) continue;
    let bestPt = samples[k % samples.length];
    if (!chosenPts.length) {
      bestPt = samples[Math.floor(nextRand() * samples.length)];
    } else {
      let bestMinD2 = -1;
      for (let s = 0; s < samples.length; s += 1) {
        const pt = samples[s];
        let minD2 = Infinity;
        for (let c = 0; c < chosenPts.length; c += 1) {
          const d2 = (pt[0] - chosenPts[c][0]) ** 2 + (pt[1] - chosenPts[c][1]) ** 2;
          if (d2 < minD2) minD2 = d2;
        }
        if (minD2 > bestMinD2) { bestMinD2 = minD2; bestPt = pt; }
      }
    }
    seeds[k] = { x: bestPt[0], y: bestPt[1], isReal: false };
    chosenPts.push(bestPt);
  }

  // 2 passes of Lloyd relaxation for synthetic seeds so sub-regions balance smoothly across district shape
  if (samples.length >= M * 2) {
    for (let iter = 0; iter < 2; iter += 1) {
      const accX = new Float64Array(M), accY = new Float64Array(M), cnt = new Int32Array(M);
      for (let s = 0; s < samples.length; s += 1) {
        const pt = samples[s];
        let bestK = 0, bestD2 = Infinity;
        for (let k = 0; k < M; k += 1) {
          const d2 = (pt[0] - seeds[k].x) ** 2 + (pt[1] - seeds[k].y) ** 2;
          if (d2 < bestD2) { bestD2 = d2; bestK = k; }
        }
        accX[bestK] += pt[0]; accY[bestK] += pt[1]; cnt[bestK] += 1;
      }
      for (let k = 0; k < M; k += 1) {
        if (seeds[k].isReal || !cnt[k]) continue;
        const nx = accX[k] / cnt[k], ny = accY[k] / cnt[k];
        if (pointInRings2D(nx, ny, rings)) { seeds[k].x = nx; seeds[k].y = ny; }
      }
    }
  }

  // Build convex Voronoi polygons bounded by padded district bbox (watertight clipped via SVG clipPath!)
  const pad = Math.max(bw, bh) * 0.25 + 0.2;
  const baseRect = [
    [bbox.minX - pad, bbox.minY - pad],
    [bbox.maxX + pad, bbox.minY - pad],
    [bbox.maxX + pad, bbox.maxY + pad],
    [bbox.minX - pad, bbox.maxY + pad],
  ];
  const cells = seeds.map((sd, i) => {
    let poly = baseRect;
    for (let j = 0; j < M; j += 1) {
      if (i === j) continue;
      const dx = sd.x - seeds[j].x, dy = sd.y - seeds[j].y;
      if (dx * dx + dy * dy < 1e-10) continue;
      poly = clipConvexPolyHalfPlane(poly, (sd.x + seeds[j].x) / 2, (sd.y + seeds[j].y) / 2, dx, dy);
      if (poly.length < 3) break;
    }
    const d = poly.length >= 3
      ? poly.map((p, idx) => (idx ? "L" : "M") + p[0].toFixed(3) + " " + p[1].toFixed(3)).join("") + "Z"
      : "";
    let lx = sd.x, ly = sd.y;
    if (!pointInRings2D(lx, ly, rings)) {
      const [cx2, cy2] = polyCentroid2D(poly);
      if (pointInRings2D(cx2, cy2, rings)) { lx = cx2; ly = cy2; }
    }
    return { x: sd.x, y: sd.y, lx, ly, isReal: sd.isReal, d };
  });

  r._streetSeeds = { key: cacheKey, cells };
  return cells;
}

function invalidateStreetSeedsForDistrict(distId) {
  const r = placeById.get(distId);
  if (r) { r._seedVer = (r._seedVer || 0) + 1; lastStreetZoneKey = ""; }
}

function invalidateStreetSeedsForVisible() {
  const vb = visibleContentBounds();
  for (let i = 0; i < places.length; i += 1) {
    const r = places[i];
    if (r.dataLevel === "city" || !r._streetSeeds) continue;
    if (r.cx >= vb.minX - 5 && r.cx <= vb.maxX + 5 && r.cy >= vb.minY - 5 && r.cy <= vb.maxY + 5) {
      r._seedVer = (r._seedVer || 0) + 1;
    }
  }
  lastStreetZoneKey = "";
}

function resolveStreetZoneAtContentPt(r, cx, cy) {
  if (!r) return null;
  const subInfo = getDistrictSubItems(r);
  if (!subInfo?.items?.length) return null;
  const cells = computeStreetSeedsForDistrict(r, subInfo);
  if (!cells?.length) return null;
  let bestK = 0, bestD2 = Infinity;
  for (let k = 0; k < cells.length; k += 1) {
    const d2 = (cx - cells[k].x) ** 2 + (cy - cells[k].y) ** 2;
    if (d2 < bestD2) { bestD2 = d2; bestK = k; }
  }
  return { plate: subInfo.items[bestK], plateIdx: bestK, cell: cells[bestK], subInfo };
}

function streetMetricValueForFilter(r, pl) {
  if (!pl || pl.isOfficialOnly || !pl.p) return effectiveMetricValue(r);
  if (timelineActive) {
    const distVal = effectiveMetricValue(r);
    return tlMode === "cumChg" ? distVal : (distVal && r.price ? Math.round(distVal * (pl.p / r.price)) : pl.p);
  }
  if (metricMode === "resale") return pl.p;
  if (metricMode === "newPrice") return r.newPrice && r.price ? Math.round(pl.p * (r.newPrice / r.price)) : (r.newPrice || pl.p);
  if (metricMode === "estRent") return typeof estMonthlyRentFromUnit === "function" ? estMonthlyRentFromUnit(pl.p, effectiveRentYield(r)) : null;
  if (metricMode === "yoy") return pctNum(pl.m) ?? pctNum(r.yoy ?? r.mom);
  if (metricMode === "rentYield") {
    const baseY = effectiveRentYield(r);
    return baseY && r.price ? Number((baseY * Math.pow(Math.max(0.5, Math.min(2.2, pl.p / r.price)), -0.35)).toFixed(2)) : baseY;
  }
  if (metricMode === "priceToIncome") return r.priceToIncome && r.price ? Number((r.priceToIncome * (pl.p / r.price)).toFixed(1)) : r.priceToIncome;
  return effectiveMetricValue(r);
}

function streetZoneMatchesActiveFilters(r, pl, queryLower, provVal) {
  if (!r) return false;
  if (provVal && (r.province || r.city) !== provVal && r.city !== provVal) return false;
  if (scopeMode === "city" && r.dataLevel !== "city") return false;
  if (scopeMode === "fav" && !isFav(r)) return false;
  if (queryLower) {
    const hay = `${r.province || ""}${r.city}${r.name}${pl?.n || ""}`.toLowerCase();
    if (!hay.includes(queryLower)) return false;
  }
  const unitP = pl?.p || r.price;
  if (budgetActive) {
    const cmpPrice = metricMode === "newPrice" ? (r.newPrice && r.price && unitP ? Math.round(unitP * (r.newPrice / r.price)) : unitP) : unitP;
    if (!cmpPrice || cmpPrice > budgetMaxUnitPrice) return false;
  }
  if (smartActive && smartProfile) {
    const sc = computeSmartScore(r, smartProfile);
    if (sc === null || sc < 66) return false;
  }
  if (activeBin >= 0) {
    const cfg = activeColorConfig();
    if (binIndexFor(streetMetricValueForFilter(r, pl), cfg) !== activeBin) return false;
  }
  if (rangeFilterDim && colorScaleMode !== "global" && dynamicColorCfg) {
    const v = streetMetricValueForFilter(r, pl);
    if (v === null || v === undefined || v < dynamicColorCfg.rangeLow || v > dynamicColorCfg.rangeHigh) return false;
  }
  return true;
}

function applyMicroLayerFilterDimming() {
  const q = (search?.value || "").trim().toLowerCase();
  const prov = provFilter?.value || "";
  const hasRangeDim = Boolean(rangeFilterDim && colorScaleMode !== "global" && dynamicColorCfg);
  const hasFilter = Boolean(q || prov || budgetActive || smartActive || activeBin >= 0 || scopeMode === "fav" || hasRangeDim);

  if (streetZoneLayer) {
    const zones = streetZoneLayer.querySelectorAll(".streetZone");
    for (let i = 0; i < zones.length; i += 1) {
      const z = zones[i];
      if (!hasFilter) { z.classList.remove("dimmed"); continue; }
      const r = placeById.get(z.dataset.distId);
      const subInfo = r ? getDistrictSubItems(r) : null;
      const pl = subInfo?.items?.[Number(z.dataset.plateIdx)];
      z.classList.toggle("dimmed", !streetZoneMatchesActiveFilters(r, pl, q, prov));
    }
  }
  if (typeof microFootprintLayer !== "undefined" && microFootprintLayer && typeof renderedCompoundsByKey !== "undefined") {
    const comps = microFootprintLayer.querySelectorAll(".resCompound");
    for (let i = 0; i < comps.length; i += 1) {
      const el = comps[i];
      if (!hasFilter) { el.classList.remove("dimmed"); continue; }
      const c = renderedCompoundsByKey.get(el.dataset.compkey);
      if (!c) continue;
      let ok = true;
      if (prov && c.dist && (c.dist.province || c.dist.city) !== prov && c.dist.city !== prov) ok = false;
      if (ok && q && !`${c.dist?.city || ""}${c.dist?.name || ""}${c.plateName || ""}${c.name}`.toLowerCase().includes(q)) ok = false;
      if (ok && budgetActive && (!c.unitPrice || c.unitPrice > budgetMaxUnitPrice)) ok = false;
      const cVal = metricMode === "estRent" && c.unitPrice && typeof estMonthlyRentFromUnit === "function"
        ? estMonthlyRentFromUnit(c.unitPrice, effectiveRentYield(c.dist))
        : (metricMode === "resale" ? c.unitPrice : effectiveMetricValue(c.dist));
      if (ok && activeBin >= 0) {
        const cfg = activeColorConfig();
        if (binIndexFor(cVal, cfg) !== activeBin) ok = false;
      }
      if (ok && hasRangeDim) {
        if (!Number.isFinite(cVal) || cVal < dynamicColorCfg.rangeLow || cVal > dynamicColorCfg.rangeHigh) ok = false;
      }
      el.classList.toggle("dimmed", !ok);
    }
  }
}

function fillForStreetPlate(r, pl) {
  if (!pl || pl.isOfficialOnly || !pl.p) return fillForPlace(r);
  const cfg = activeColorConfig();
  const val = streetMetricValueForFilter(r, pl);
  return interpolateColorFromCfg(val, cfg) || fillForPlace(r);
}

function renderStreetSubRegions(vbOverride = null) {
  if (!streetZoneLayer || !streetZoneBoundaries || !streetZoneDefs) return;
  if (!fineModeEnabled || state.scale < 8.5) {
    if (streetZoneLayer.innerHTML) streetZoneLayer.innerHTML = "";
    if (streetZoneBoundaries.innerHTML) streetZoneBoundaries.innerHTML = "";
    setSubHoverHighlight("", "");
    lastStreetZoneKey = "";
    return;
  }
  if (!streetPlatesCache) {
    ensureStreetPlatesLoaded().then(() => { renderStreetSubRegions(); scheduleTransform({ forceLabels: true }); });
    return;
  }

  const vb = vbOverride || visibleContentBounds();
  const cPt = svgToContent(svgCenterPoint());
  const pxScale = (viewMetrics().scale || 1) * state.scale;
  const visibleSubDists = [];

  for (let i = 0; i < places.length; i += 1) {
    const r = places[i];
    if (!r.sk || r.dataLevel === "city" || !r.el || !coveredProvinces.has(r.province)) continue;
    if (r.cx < vb.minX - 32 || r.cx > vb.maxX + 32 || r.cy < vb.minY - 32 || r.cy > vb.maxY + 32) continue;
    const geo = getDistrictGeoCache(r);
    if (!geo || !intersects(vb, geo.bbox)) continue;
    const screenSpan = Math.max(geo.bbox.maxX - geo.bbox.minX, geo.bbox.maxY - geo.bbox.minY) * pxScale;
    if (screenSpan < 90 && r.id !== activeId) continue;
    const subInfo = getDistrictSubItems(r);
    if (!subInfo || subInfo.items.length < 2) continue;
    const dist2 = (r.cx - cPt.x) ** 2 + (r.cy - cPt.y) ** 2;
    visibleSubDists.push({ r, geo, subInfo, dist2 });
  }

  if (!visibleSubDists.length) {
    if (streetZoneLayer.innerHTML) streetZoneLayer.innerHTML = "";
    if (streetZoneBoundaries.innerHTML) streetZoneBoundaries.innerHTML = "";
    lastStreetZoneKey = "";
    return;
  }

  visibleSubDists.sort((a, b) => (a.r.id === activeId ? -1 : b.r.id === activeId ? 1 : a.dist2 - b.dist2));
  const limit = state.scale >= 12 ? Math.min(24, visibleSubDists.length) : Math.min(16, visibleSubDists.length);
  const chosen = visibleSubDists.slice(0, limit);

  const zoneKey = chosen.map(x => `${x.r.id}:${x.r._seedVer || 0}:${x.subInfo.items.length}`).join("|")
    + `@${metricMode}:${rentLayout}:${timelineActive ? tlIndex + tlMode : ""}:${document.documentElement.dataset.theme || "light"}`;
  if (zoneKey === lastStreetZoneKey) return;
  lastStreetZoneKey = zoneKey;

  const newClips = [];
  const fillGroups = [];
  const borderGroups = [];

  for (let i = 0; i < chosen.length; i += 1) {
    const { r, geo, subInfo } = chosen[i];
    const cells = computeStreetSeedsForDistrict(r, subInfo);
    if (!cells?.length) continue;
    const clipId = `dclip-${r.id}`;
    if (!mountedDistrictClips.has(clipId)) {
      mountedDistrictClips.add(clipId);
      newClips.push('<clipPath id="' + clipId + '"><path d="' + geo.d + '" clip-rule="evenodd"></path></clipPath>');
    }
    const zonePaths = [];
    const mergedBorderD = [];
    for (let k = 0; k < cells.length; k += 1) {
      if (!cells[k].d) continue;
      const pl = subInfo.items[k];
      const fCol = fillForStreetPlate(r, pl);
      zonePaths.push('<path class="streetZone" data-dist-id="' + r.id + '" data-plate-idx="' + k + '" data-official="' + (pl.isOfficialOnly ? "1" : "0") + '" d="' + cells[k].d + '" fill="' + fCol + '"></path>');
      mergedBorderD.push(cells[k].d);
    }
    if (zonePaths.length) {
      fillGroups.push('<g clip-path="url(#' + clipId + ')">' + zonePaths.join("") + "</g>");
      borderGroups.push('<g clip-path="url(#' + clipId + ')"><path class="streetZoneBorder" d="' + mergedBorderD.join("") + '"></path></g>');
    }
  }

  if (newClips.length) streetZoneDefs.insertAdjacentHTML("beforeend", newClips.join(""));
  streetZoneLayer.innerHTML = fillGroups.join("");
  streetZoneBoundaries.innerHTML = borderGroups.join("");
  applyMicroLayerFilterDimming();
}

function renderStreetPlateCapsules(vb, inverse, placedBoxes) {
  if (!streetPlateLayer) return;
  if (!isLabelCatVisible("street") || !fineModeEnabled || state.scale < 8.5) {
    if (streetPlateLayer.innerHTML) streetPlateLayer.innerHTML = "";
    return;
  }
  if (!streetPlatesCache) {
    ensureStreetPlatesLoaded().then(() => scheduleTransform({ forceLabels: true }));
    return;
  }

  const densMul = Math.max(0.65, Math.min(1.55, labelCfg.density || 1));
  const maxPerDist = Math.max(2, Math.round((state.scale >= 30 ? 18 : state.scale >= 18 ? 12 : state.scale >= 12 ? 7 : 4) * densMul));
  const visibleDists = [];
  for (let i = 0; i < places.length; i += 1) {
    const r = places[i];
    if (!r.sk || r.dataLevel === "city" || !r.el || !coveredProvinces.has(r.province)) continue;
    if (r.cx < vb.minX - 32 || r.cx > vb.maxX + 32 || r.cy < vb.minY - 32 || r.cy > vb.maxY + 32) continue;
    const geo = getDistrictGeoCache(r);
    if (!geo || !intersects(vb, geo.bbox)) continue;
    const subInfo = getDistrictSubItems(r);
    if (!subInfo?.items?.length) continue;
    if (subInfo.isOfficialOnly && state.scale < 15) continue;
    visibleDists.push({ r, subInfo });
  }
  if (!visibleDists.length) {
    if (streetPlateLayer.innerHTML) streetPlateLayer.innerHTML = "";
    return;
  }

  visibleDists.sort((a, b) => (a.r.id === activeId ? -1 : b.r.id === activeId ? 1 : (a.subInfo.isOfficialOnly ? 1 : 0) - (b.subInfo.isOfficialOnly ? 1 : 0) || (b.r.price || 0) - (a.r.price || 0)));

  const pad = getLabelCollisionPad(2);
  const nodesHtml = [];

  for (let dIdx = 0; dIdx < visibleDists.length; dIdx += 1) {
    const { r, subInfo } = visibleDists[dIdx];
    const cells = computeStreetSeedsForDistrict(r, subInfo);
    if (!cells?.length) continue;
    const limit = r.id === activeId ? Math.min(Math.round(18 * densMul), subInfo.items.length) : Math.min(maxPerDist, subInfo.items.length);

    for (let k = 0; k < limit; k += 1) {
      const pl = subInfo.items[k];
      const cell = cells[k];
      if (!cell) continue;
      const px = cell.lx, py = cell.ly;
      if (px < vb.minX || px > vb.maxX || py < vb.minY || py > vb.maxY) continue;

      const sx = state.x + px * state.scale;
      const sy = state.y + py * state.scale;
      const isRentCap = typeof userIntent !== "undefined" && userIntent === "rent" && typeof estMonthlyRentFromUnit === "function";
      const capVal = pl.isOfficialOnly
        ? ""
        : (isRentCap ? fmtRentShort(estMonthlyRentFromUnit(pl.p, effectiveRentYield(r))) : fmtWan(pl.p));
      const cleanPlName = typeof formatSmartBadgeName === "function" ? formatSmartBadgeName(pl.n, 22, r.city) : pl.n;
      const txt = capVal ? `${cleanPlName} ${capVal}` : cleanPlName;
      const txtPx = typeof measureSvgTextPx === "function" ? measureSvgTextPx(txt, 10.6, 760) : Math.ceil(txt.length * 10.2);
      const capW = Math.ceil(14.6 + txtPx + 7.5);
      const isSelectedPlate = Boolean(selectedPlateInfo && selectedPlateInfo.distId === r.id && selectedPlateInfo.n === pl.n);
      const sMul = getLabelSMul("street", { isSelected: isSelectedPlate });
      const capScale = sMul / state.scale;
      const halfW = (capW * sMul) / 2 + pad;
      const halfH = (18 * sMul) / 2 + pad;
      const box = { minX: sx - halfW, maxX: sx + halfW, minY: sy - halfH, maxY: sy + halfH };
      let collided = false;
      for (let j = 0; j < placedBoxes.length; j += 1) {
        const b = placedBoxes[j];
        if (box.minX < b.maxX && box.maxX > b.minX && box.minY < b.maxY && box.maxY > b.minY) {
          collided = true;
          break;
        }
      }
      if (collided && !isSelectedPlate) continue;
      placedBoxes.push(box);

      const dotColor = pl.isOfficialOnly ? "#64748b" : metricColorForUnitPrice(pl.p, r);
      const labelHtml = capVal
        ? `${escapeHtml(cleanPlName)} <tspan class="plateValSpan">${escapeHtml(capVal)}</tspan>`
        : escapeHtml(cleanPlName);
      const dx = -capW / 2 + 8;
      const dPts = `${dx.toFixed(1)},-3.6 ${(dx + 3.6).toFixed(1)},0 ${dx.toFixed(1)},3.6 ${(dx - 3.6).toFixed(1)},0`;
      nodesHtml.push(
        '<g class="plateNode' + (isSelectedPlate ? " active" : "") + '" data-dist-id="' + r.id + '" data-plate-idx="' + k + '" data-official="' + (pl.isOfficialOnly ? "1" : "0") + '" transform="translate(' + px.toFixed(3) + " " + py.toFixed(3) + ") scale(" + capScale.toFixed(6) + ')">' +
        '<rect class="plateBg" x="' + (-capW / 2).toFixed(1) + '" y="-9" width="' + capW + '" height="18" rx="9"></rect>' +
        '<polygon points="' + dPts + '" fill="' + dotColor + '" pointer-events="none"></polygon>' +
        '<text class="plateTxt" x="' + (-capW / 2 + 14.4).toFixed(1) + '" y="3.7">' + labelHtml + "</text></g>"
      );
    }
  }
  streetPlateLayer.innerHTML = nodesHtml.join("");
}

// Fast viewport-culled & unified priority collision-decluttered label layout
function updateVisibleLabels(sharedBoxes = null) {
  if (toggleLabelsButton) {
    toggleLabelsButton.classList.toggle("active", labelsVisible);
    toggleLabelsButton.textContent = labelsVisible ? "总开关:开" : "总开关:关";
  }
  if (toggleFineModeButton) toggleFineModeButton.classList.toggle("active", fineModeEnabled);
  const placedBoxes = Array.isArray(sharedBoxes) ? sharedBoxes : [];
  if (!labelsVisible) {
    cityLabels.style.display = "none";
    labelItems.forEach(item => { if (!item.isCity) item.el.style.display = "none"; });
    if (streetPlateLayer) streetPlateLayer.innerHTML = "";
    if (typeof compoundLabelLayer !== "undefined" && compoundLabelLayer) compoundLabelLayer.innerHTML = "";
    return placedBoxes;
  }
  const vb = visibleContentBounds();
  const inverse = 1 / state.scale;
  const showRegionLabels = isLabelCatVisible("region");
  cityLabels.style.display = (showRegionLabels && state.scale < 2.6) ? "" : "none";
  const hideMacroDistLabels = !showRegionLabels || (fineModeEnabled && state.scale >= 145 && (
    regionBgMode === "micro" ||
    (regionBgMode === "auto" && (lastFocusMix >= 0.45 || (typeof renderedCompoundsByKey !== "undefined" && renderedCompoundsByKey.size >= 3)))
  ));
  const cityScale = getLabelSMul("city") / state.scale;
  const candidates = [];

  for (let i = 0; i < labelItems.length; i += 1) {
    const item = labelItems[i];
    if (item.isCity) {
      if (showRegionLabels && state.scale < 2.6) {
        item.el.setAttribute("transform", `translate(${item.x} ${item.y}) scale(${cityScale.toFixed(6)}) translate(${-item.x} ${-item.y})`);
      }
      continue;
    }
    if (hideMacroDistLabels) {
      if (item.el.style.display !== "none") item.el.style.display = "none";
      continue;
    }
    // Hide base city label once detail district layer is visible over that province
    if (!item.isDetail && fineModeEnabled && coveredProvinces.has(item.place?.province) && state.scale >= 4.4) {
      if (item.el.style.display !== "none") item.el.style.display = "none";
      continue;
    }
    if (item.isDetail && (!fineModeEnabled || state.scale < 2.8 || !coveredProvinces.has(item.place?.province))) {
      if (item.el.style.display !== "none") item.el.style.display = "none";
      continue;
    }
    if (state.scale < item.minScale || item.x < vb.minX || item.x > vb.maxX || item.y < vb.minY || item.y > vb.maxY) {
      if (item.el.style.display !== "none") item.el.style.display = "none";
      continue;
    }
    candidates.push(item);
  }

  // At street zoom (>=14x), place street capsules BEFORE district labels & soften background district labels
  const streetFirst = fineModeEnabled && state.scale >= 14;
  mapShell.classList.toggle("streetModeOn", streetFirst);
  if (streetFirst) renderStreetPlateCapsules(vb, inverse, placedBoxes);

  candidates.sort((a, b) => b.priority - a.priority);
  const pad = getLabelCollisionPad(2.5);

  for (let i = 0; i < candidates.length; i += 1) {
    const item = candidates[i];
    const sx = state.x + item.x * state.scale;
    const sy = state.y + item.y * state.scale;
    const sMul = getLabelSMul("region", { isInherited: isInherited(item.place), isActive: item.place?.id === activeId });
    const txt = item.el.textContent || "";
    const halfW = (typeof measureSvgTextPx === "function" ? measureSvgTextPx(txt, 11.3, 750) * 0.5 : txt.length * 5.8) * sMul + pad;
    const halfH = (11.3 * 0.66) * sMul + pad;
    const box = { minX: sx - halfW, maxX: sx + halfW, minY: sy - halfH, maxY: sy + halfH };
    let collided = false;
    for (let j = 0; j < placedBoxes.length; j += 1) {
      const b = placedBoxes[j];
      if (box.minX < b.maxX && box.maxX > b.minX && box.minY < b.maxY && box.maxY > b.minY) {
        collided = true;
        break;
      }
    }
    if (collided && (item.place?.id !== activeId || streetFirst)) {
      item.el.style.display = "none";
    } else {
      placedBoxes.push(box);
      const nodeScale = sMul / state.scale;
      item.el.setAttribute("transform", `translate(${item.x} ${item.y}) scale(${nodeScale.toFixed(6)}) translate(${-item.x} ${-item.y})`);
      item.el.style.display = "block";
    }
  }

  if (!streetFirst) renderStreetPlateCapsules(vb, inverse, placedBoxes);
  return placedBoxes;
}

function updateScaleBadge() {
  if (loadingDetailSources.size > 0) {
    scaleBadge.textContent = `正在加载区县细节 (${loadingDetailSources.size})...`;
  } else if (fineModeEnabled && state.scale >= 24) {
    const compCnt = typeof renderedCompoundsByKey !== "undefined" ? renderedCompoundsByKey.size : 0;
    const pinCnt = typeof renderedCommPinsByKey !== "undefined" ? renderedCommPinsByKey.size : 0;
    scaleBadge.textContent = `小区地块与生活圈 (${state.scale.toFixed(1)}x)` + (compCnt || pinCnt ? ` · ${compCnt}地块/${pinCnt}小区` : " · 悬停看街道/小区详情");
  } else if (fineModeEnabled && state.scale >= 7.5) {
    scaleBadge.textContent = `区县 + 街道分片视图 (${state.scale.toFixed(1)}x) · 已载入 ${loadedDetailSources.size} 省`;
  } else if (fineModeEnabled && state.scale >= 2.8) {
    scaleBadge.textContent = `区县级细化 (${state.scale.toFixed(1)}x) · 已载入 ${loadedDetailSources.size} 省`;
  } else {
    scaleBadge.textContent = `城市级视图 (${state.scale.toFixed(1)}x) · 放大至 2.8x 自动展开区县`;
  }
}

function haversineKm(lon1, lat1, lon2, lat2) {
  const toRad = d => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1), dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function renderCommuteOverlay(hoverSvgPt = null) {
  if (!commuteRingLayer) return;
  if (!commuteActive || !commuteAnchor) {
    if (commuteRingLayer.innerHTML) commuteRingLayer.innerHTML = "";
    if (commuteOriginLayer && commuteOriginLayer.innerHTML) commuteOriginLayer.innerHTML = "";
    return;
  }
  const { lon, lat, x, y, name } = commuteAnchor;
  const inv = getLabelSMul("poi", { kind: "rail" }) / state.scale;
  const tier = typeof getActiveCommuteTier === "function" ? getActiveCommuteTier() : { key: "metro", rings: [50, 30, 15] };
  if (typeof syncCommuteTitleBadge === "function") syncCommuteTitleBadge(tier);
  if (typeof lastResolvedCommuteTierKey !== "undefined" && lastResolvedCommuteTierKey !== tier.key) {
    lastResolvedCommuteTierKey = tier.key;
    clearTimeout(renderCommuteOverlay._panelTimer);
    renderCommuteOverlay._panelTimer = setTimeout(() => updateCommutePanel(), 90);
  }
  const pEast = projectLonLat(lon + 1 / (111.32 * Math.max(0.2, Math.cos((lat * Math.PI) / 180))), lat);
  const pNorth = projectLonLat(lon, lat + 1 / 111.12);
  const ux = Math.abs(pEast.x - x), uy = Math.abs(pNorth.y - y);

  let html = tier.rings.map(km => {
    const rx = (ux * km).toFixed(3), ry = (uy * km).toFixed(3), ly = (y - uy * km).toFixed(3);
    const ringLbl = km < 1 ? `${Math.round(km * 1000)}m` : `${km}km`;
    return '<ellipse class="commuteRing" cx="' + x.toFixed(3) + '" cy="' + y.toFixed(3) + '" rx="' + rx + '" ry="' + ry + '"></ellipse>' +
      '<text class="commuteRingLabel" x="' + x.toFixed(3) + '" y="' + ly + '" text-anchor="middle" transform="translate(' + x.toFixed(3) + " " + ly + ") scale(" + inv.toFixed(6) + ") translate(" + (-x).toFixed(3) + " " + (-Number(ly)).toFixed(3) + ')">' + ringLbl + "</text>";
  }).join("");

  if (hoverSvgPt) {
    const [hLon, hLat] = svgToLonLat(hoverSvgPt.x, hoverSvgPt.y);
    const distKm = haversineKm(lon, lat, hLon, hLat);
    if (distKm >= 0.03 && distKm <= 1200) {
      const mx = (x + hoverSvgPt.x) / 2, my = (y + hoverSvgPt.y) / 2;
      const txt = distKm < 1 ? `${Math.round(distKm * 1000)} m` : (distKm < 10 ? `${distKm.toFixed(2)} km` : `${distKm.toFixed(1)} km`);
      const bw = Math.ceil((typeof measureSvgTextPx === "function" ? measureSvgTextPx(txt, 11.5, 800) : txt.length * 8) + 16);
      html += '<line class="rulerLine" x1="' + x.toFixed(3) + '" y1="' + y.toFixed(3) + '" x2="' + hoverSvgPt.x.toFixed(3) + '" y2="' + hoverSvgPt.y.toFixed(3) + '"></line>' +
        '<g transform="translate(' + mx.toFixed(3) + " " + my.toFixed(3) + ") scale(" + inv.toFixed(6) + ')"><rect x="' + (-bw / 2).toFixed(1) + '" y="-9.5" width="' + bw + '" height="19" rx="9.5" fill="var(--ink)" opacity="0.92"></rect><text class="rulerBadge" x="0" y="4" text-anchor="middle">' + txt + "</text></g>";
    }
  }
  commuteRingLayer.innerHTML = html;

  if (commuteOriginLayer) {
    const shortOrigin = typeof formatSmartBadgeName === "function" ? formatSmartBadgeName(name || "起点", 22) : String(name || "起点").slice(0, 22);
    const tagTxt = `起点·${shortOrigin} (可拖)`;
    const tagW = Math.ceil((typeof measureSvgTextPx === "function" ? measureSvgTextPx(tagTxt, 11, 800) : tagTxt.length * 10) + 18);
    commuteOriginLayer.innerHTML =
      '<g class="commuteOriginPin" transform="translate(' + x.toFixed(3) + " " + y.toFixed(3) + ") scale(" + inv.toFixed(6) + ')">' +
        '<circle cx="0" cy="0" r="14" fill="var(--brand)" opacity="0.22"></circle>' +
        '<circle cx="0" cy="0" r="7.5" fill="var(--brand)" stroke="#ffffff" stroke-width="2.2"></circle>' +
        '<circle cx="0" cy="0" r="2.6" fill="#ffffff"></circle>' +
        '<rect x="' + (-tagW / 2).toFixed(1) + '" y="-30" width="' + tagW + '" height="19" rx="9.5" fill="#0f222d" stroke="#38bdf8" stroke-width="1.3"></rect>' +
        '<text x="0" y="-16.8" text-anchor="middle" font-size="11" font-weight="800" fill="#ffffff" pointer-events="none">' + escapeHtml(tagTxt) + "</text>" +
      "</g>";
  }
}

function applyTransform(options = {}) {
  clampPan();
  viewport.setAttribute("transform", "translate(" + state.x + " " + state.y + ") scale(" + state.scale + ")");
  if (commuteActive) renderCommuteOverlay();
  if (options.deferHeavy) {
    if (tilesVisible && !tileUpdateTimer) {
      tileUpdateTimer = setTimeout(() => { tileUpdateTimer = 0; updateTiles(); }, 120);
    }
    return;
  }
  updateDetailVisibility();
  if (!options.skipLoadDetails) maybeLoadDetails();
  renderStreetSubRegions();
  const sharedPlacedBoxes = [];
  if (typeof renderCommunityPins === "function") renderCommunityPins(sharedPlacedBoxes);
  if (typeof renderMetroNetwork === "function") renderMetroNetwork(sharedPlacedBoxes);
  updateVisibleLabels(sharedPlacedBoxes);
  if (typeof renderMicroFootprintsAndPois === "function") renderMicroFootprintsAndPois(sharedPlacedBoxes);
  updateEffectiveLayerOpacities();
  updateViewportAdaptiveScale(false);
  if (typeof scheduleViewportCommunityHydration === "function") scheduleViewportCommunityHydration();
  if (typeof scheduleViewportMicroArea === "function") scheduleViewportMicroArea();
  if (!commuteActive) renderCommuteOverlay();
  updateScaleBadge();
  if (typeof updateNavBreadcrumb === "function") updateNavBreadcrumb();
  if (kpiViewportLinked) updateKPIs(null, { skipDistBar: colorScaleMode !== "global" });
  if (tilesVisible || lastTileKey) requestTileUpdate(!!options.immediateTiles);
}

function scheduleTransform(options = {}) {
  renderForceLabels = renderForceLabels || !!options.forceLabels;
  renderImmediateTiles = renderImmediateTiles || !!options.immediateTiles;
  renderDeferHeavy = renderDeferHeavy || !!options.deferHeavy;
  if (renderFrame) return;
  renderFrame = requestAnimationFrame(() => {
    renderFrame = 0;
    const forceLabels = renderForceLabels, immediateTiles = renderImmediateTiles, deferHeavy = renderDeferHeavy && !renderForceLabels && !renderImmediateTiles;
    renderForceLabels = false; renderImmediateTiles = false; renderDeferHeavy = false;
    applyTransform({ forceLabels, immediateTiles, deferHeavy });
  });
}
function queueLabelSettle() { if (labelSettleTimer) clearTimeout(labelSettleTimer); labelSettleTimer = setTimeout(() => { labelSettleTimer = 0; scheduleTransform({ forceLabels: true }); }, 110); }
function setMoving(active) { mapShell.classList.toggle("isMoving", !!active); }
function finishViewportMove() { if (viewportSettleTimer) { clearTimeout(viewportSettleTimer); viewportSettleTimer = 0; } setMoving(false); scheduleTransform({ forceLabels: true, immediateTiles: true }); }
function queueViewportSettle(delay = 130) { setMoving(true); if (viewportSettleTimer) clearTimeout(viewportSettleTimer); viewportSettleTimer = setTimeout(() => { viewportSettleTimer = 0; finishViewportMove(); }, delay); }

function zoom(factor, clientX, clientY) {
  const rect = svg.getBoundingClientRect(), anchor = clientToSvg(clientX ?? (rect.left + rect.width / 2), clientY ?? (rect.top + rect.height / 2));
  const content = svgToContent(anchor), nextScale = Math.max(minScale, Math.min(maxScale, state.scale * factor));
  state.x = anchor.x - content.x * nextScale;
  state.y = anchor.y - content.y * nextScale;
  state.scale = nextScale;
  scheduleTransform({ deferHeavy: true });
  queueViewportSettle(115);
}
function cancelMoveAnimation() { moveAnimationToken += 1; }
function animateToState(target, duration = 560) {
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  if (reduced) {
    state.scale = target.scale; state.x = target.x; state.y = target.y;
    finishViewportMove();
    return;
  }
  const token = ++moveAnimationToken, start = { scale: state.scale, x: state.x, y: state.y }, startTime = performance.now();
  const ease = t => 1 - Math.pow(1 - t, 3);
  setMoving(true);
  function step(now) {
    if (token !== moveAnimationToken) return;
    const p = Math.min(1, (now - startTime) / duration), e = ease(p);
    state.scale = start.scale + (target.scale - start.scale) * e;
    state.x = start.x + (target.x - start.x) * e;
    state.y = start.y + (target.y - start.y) * e;
    scheduleTransform({ deferHeavy: p < 1 });
    if (p < 1) requestAnimationFrame(step);
    else { state.scale = target.scale; state.x = target.x; state.y = target.y; finishViewportMove(); }
  }
  requestAnimationFrame(step);
}
function animateFocusContentPoint(x, y, scale) {
  const center = svgCenterPoint(), targetScale = Math.max(minScale, Math.min(maxScale, scale));
  animateToState({ scale: targetScale, x: center.x - x * targetScale, y: center.y - y * targetScale });
}
function focusLonLat(lon, lat, scale, animate = true) {
  const p = projectLonLat(lon, lat);
  const center = svgCenterPoint(), targetScale = Math.max(minScale, Math.min(maxScale, scale));
  const target = { scale: targetScale, x: center.x - p.x * targetScale, y: center.y - p.y * targetScale };
  if (animate) animateToState(target);
  else { state = target; applyTransform({ forceLabels: true, immediateTiles: true }); }
}

function pathDataOf(r) { return r ? (r.d || r.el?.getAttribute("d") || "") : ""; }
function setHighlightPath(el, r) { const d = pathDataOf(r); if (d) el.setAttribute("d", d); else el.removeAttribute("d"); }
function setHoverHighlight(r) {
  const nextId = (!r || r.id === activeId) ? "" : r.id;
  if (nextId === currentHoverId) return;
  currentHoverId = nextId;
  setHighlightPath(hoverHighlight, nextId ? r : null);
}
function setSubHoverHighlight(pathD, clipId = "", kind = "zone") {
  if (!hoverSubHighlight || !hoverSubHighlightGroup) return;
  const nextKind = pathD ? kind : "";
  const nextKey = pathD ? `${nextKind}:${clipId}:${pathD.slice(0, 48)}:${pathD.length}` : "";
  if (nextKey === currentSubHoverKey) return;
  currentSubHoverKey = nextKey;
  currentSubHoverKind = nextKind;
  hoverSubHighlight.classList.toggle("parcelHover", nextKind === "parcel");
  if (!pathD) {
    hoverSubHighlight.removeAttribute("d");
    hoverSubHighlightGroup.removeAttribute("clip-path");
    return;
  }
  if (clipId) hoverSubHighlightGroup.setAttribute("clip-path", `url(#${clipId})`);
  else hoverSubHighlightGroup.removeAttribute("clip-path");
  hoverSubHighlight.setAttribute("d", pathD);
}
function setSelectedHighlight(r) { setHighlightPath(selectedHighlight, r); setHighlightPath(selectedPulse, r); }

function scheduleHoverRender(event, jobFn) {
  if (lastPointerType === "touch" || dragging || mapShell.classList.contains("isMoving")) return;
  pendingHoverJob = jobFn;
  if (hoverRafId) return;
  hoverRafId = requestAnimationFrame(() => {
    hoverRafId = 0;
    const fn = pendingHoverJob;
    pendingHoverJob = null;
    if (fn && !dragging && !mapShell.classList.contains("isMoving")) fn();
  });
}

function bindRegionElement(el) {
  const r = placeById.get(el.id);
  if (!r) return;
  el.addEventListener("mousemove", event => {
    scheduleHoverRender(event, () => { setHoverHighlight(r); showTip(event, r); });
  });
  el.addEventListener("mouseleave", () => { setHoverHighlight(null); hideTip(); });
}

function setDatasetBounds(el, source) {
  el.dataset.minScale = String(source.minScale || 2.8);
  if (source.prov) el.dataset.prov = source.prov;
  if (source.bounds) {
    el.dataset.minX = source.bounds.minX; el.dataset.minY = source.bounds.minY;
    el.dataset.maxX = source.bounds.maxX; el.dataset.maxY = source.bounds.maxY;
  }
}

function addDetailDataset(source, payload) {
  if (document.getElementById("detail-" + source.id)) return;
  const group = document.createElementNS("http://www.w3.org/2000/svg", "g");
  group.id = "detail-" + source.id;
  group.classList.add("detailDataset");
  group.dataset.isProvinceLayer = "1";
  setDatasetBounds(group, source);
  group.innerHTML = "<g>" + payload.regions.map(r =>
    '<path id="' + r.id + '" class="region detailRegion' + (r.underlaySeal ? " underlaySeal" : (isInherited(r) ? " inheritedRegion" : "")) + '" fill-rule="evenodd" d="' + r.d + '" fill="' + fillForPlace(r) + '"></path>'
  ).join("") + "</g>";
  detailLayer.appendChild(group);

  const boundary = document.createElementNS("http://www.w3.org/2000/svg", "g");
  boundary.id = "detail-boundary-" + source.id;
  boundary.classList.add("detailDataset");
  setDatasetBounds(boundary, source);
  boundary.innerHTML = payload.outlines.map(r => '<path class="cityBoundary" d="' + r.d + '"></path>').join("");
  detailBoundaries.appendChild(boundary);

  const labels = document.createElementNS("http://www.w3.org/2000/svg", "g");
  labels.id = "detail-label-" + source.id;
  labels.classList.add("detailDataset");
  setDatasetBounds(labels, source);
  labels.innerHTML = payload.regions.filter(r => r.price && !r.underlaySeal).map(r =>
    '<text class="detailLabel" data-id="' + r.id + '" x="' + r.cx + '" y="' + r.cy + '" data-min-scale="' + Math.max(r.labelMinScale, source.labelScale || 4.4) + '" text-anchor="middle">' + escapeHtml(mapLabelForPlace(r)) + "</text>"
  ).join("");
  dynamicLabels.appendChild(labels);

  detailDatasetEls.push(group, boundary, labels);
  payload.regions.forEach(r => {
    r.el = document.getElementById(r.id);
    delete r.d; // Free path string memory once mounted in DOM
    if (r.underlaySeal) {
      underlaySealItems.push({ el: r.el, place: r });
      return;
    }
    places.push(r);
    placeById.set(r.id, r);
    if (r.el) {
      bindRegionElement(r.el);
      regionEls.push(r.el);
    }
  });

  Array.from(labels.querySelectorAll(".detailLabel")).forEach(el => {
    const place = placeById.get(el.dataset.id);
    labelItems.push({
      el,
      place,
      isCity: false,
      isDetail: true,
      x: Number(el.getAttribute("x")),
      y: Number(el.getAttribute("y")),
      minScale: Number(el.dataset.minScale || 4.4),
      priority: (place?.price || 0) * (isInherited(place) ? 0.4 : 1.2),
    });
  });

  if (mapShell.classList.contains("isMoving")) {
    group.classList.add("hidden"); boundary.classList.add("hidden"); labels.classList.add("hidden");
    renderRows(search.value);
    return;
  }
  updateDetailVisibility();
  renderRows(search.value);
  applyTransform({ forceLabels: true, skipLoadDetails: true });
}

async function loadDetailSource(source) {
  if (loadedDetailSources.has(source.id) || loadingDetailSources.has(source.id)) return;
  loadingDetailSources.add(source.id);
  updateScaleBadge();
  try {
    const response = await fetch(source.url);
    if (!response.ok) throw new Error(response.status);
    const payload = await response.json();
    loadedDetailSources.add(source.id);
    addDetailDataset(source, payload);
  } catch (error) {
    console.warn("detail layer failed", source.id, error);
  } finally {
    loadingDetailSources.delete(source.id);
    updateScaleBadge();
  }
}

function expandedBounds(bounds, ratio = 0.35) {
  const w = bounds.maxX - bounds.minX, h = bounds.maxY - bounds.minY;
  return { minX: bounds.minX - w * ratio, minY: bounds.minY - h * ratio, maxX: bounds.maxX + w * ratio, maxY: bounds.maxY + h * ratio };
}
function datasetVisible(el, bounds) {
  if (!fineModeEnabled) return false;
  if (state.scale < Number(el.dataset.minScale || 2.8)) return false;
  if (!el.dataset.minX) return true;
  const sourceBounds = { minX: Number(el.dataset.minX), minY: Number(el.dataset.minY), maxX: Number(el.dataset.maxX), maxY: Number(el.dataset.maxY) };
  return intersects(expandedBounds(bounds, 0.25), sourceBounds);
}
function updateDetailVisibility() {
  const bounds = visibleContentBounds();
  const nextCovered = new Set();
  detailDatasetEls.forEach(el => {
    const vis = datasetVisible(el, bounds);
    el.classList.toggle("hidden", !vis);
    if (vis && el.dataset.isProvinceLayer && el.dataset.prov) nextCovered.add(el.dataset.prov);
  });
  // Hide coarse base-layer polygons for provinces covered by active detail layers so zero border doubling occurs
  for (const [prov, pathEls] of basePathsByProv.entries()) {
    const shouldHide = nextCovered.has(prov);
    if (shouldHide !== coveredProvinces.has(prov)) {
      for (let i = 0; i < pathEls.length; i += 1) pathEls[i].classList.toggle("coveredByDetail", shouldHide);
    }
  }
  coveredProvinces = nextCovered;
}
function sourceDistance(source, bounds) {
  if (!source.bounds) return 0;
  const cx = (bounds.minX + bounds.maxX) / 2, cy = (bounds.minY + bounds.maxY) / 2;
  const sx = (source.bounds.minX + source.bounds.maxX) / 2, sy = (source.bounds.minY + source.bounds.maxY) / 2;
  return Math.hypot(cx - sx, cy - sy);
}
function maybeLoadDetails() {
  if (!fineModeEnabled || !detailSources.length) return;
  const bounds = visibleContentBounds();
  detailSources
    .filter(source => !loadedDetailSources.has(source.id) && !loadingDetailSources.has(source.id) && state.scale >= source.minScale && (!source.bounds || intersects(expandedBounds(bounds, 0.14), source.bounds)))
    .sort((a, b) => sourceDistance(a, bounds) - sourceDistance(b, bounds))
    .slice(0, maxDetailLoadsPerPass)
    .forEach(loadDetailSource);
}

function applyPreset(id, animate = true) {
  const preset = viewPresets.find(item => item.id === id);
  if (!preset) return;
  document.querySelectorAll(".presetButton").forEach(button => button.classList.toggle("active", button.dataset.preset === id));
  focusLonLat(preset.center[0], preset.center[1], preset.scale || 4.5, animate);
}

function updateCommutePanel() {
  if (typeof updateCommutePanelMultiScale === "function") {
    updateCommutePanelMultiScale();
  }
}

function setCommuteAnchorFromRegion(r) {
  if (!r) return;
  const [lon, lat] = svgToLonLat(r.cx, r.cy);
  commuteAnchor = {
    id: r.id,
    lon,
    lat,
    x: r.cx,
    y: r.cy,
    prov: r.province,
    name: r.city === r.name ? r.name : `${r.city.replace(/市$/, "")} ${r.name}`,
    price: r.price,
    rentYield: typeof effectiveRentYield === "function" ? effectiveRentYield(r) : r.rentYield,
    custom: false,
  };
  renderCommuteOverlay();
  updateCommutePanel();
}

function selectRegion(id, center = false, preservePlate = false) {
  if (!preservePlate && selectedPlateInfo && selectedPlateInfo.distId !== id) {
    selectedPlateInfo = null;
  }
  activeId = id;
  hideTip();
  const prevRow = rows.querySelector(".row.active");
  if (prevRow && prevRow.dataset.id !== id) prevRow.classList.remove("active");
  const nextRow = id ? rows.querySelector(`.row[data-id="${id}"]`) : null;
  if (nextRow) nextRow.classList.add("active");
  const r = placeById.get(id);
  if (!r) { renderEmptyDossier(); return; }
  setSelectedHighlight(r);
  setHoverHighlight(null);
  updateEffectiveLayerOpacities();
  renderDossier(r);
  if (commuteActive && !commuteAnchor) setCommuteAnchorFromRegion(r);
  if (center) {
    const targetScale = r.dataLevel === "city" ? Math.max(state.scale, 4.6) : Math.max(state.scale, 15.5);
    animateFocusContentPoint(r.cx, r.cy, targetScale);
  } else {
    updateVisibleLabels();
  }
}

function selectStreetPlate(distId, plateIdx, fly = false) {
  const r = placeById.get(distId);
  if (!r || !streetPlatesCache) return;
  const dp = streetPlatesCache.platesByDistrict?.[r.sk];
  const pl = dp?.plates?.[plateIdx];
  if (!pl) return;
  fineModeEnabled = true;
  selectedPlateInfo = { distId, pIdx: plateIdx, n: pl.n, u: pl.u, code: dp.code, p: pl.p, rp: pl.rp, m: pl.m, scaleFactor: dp.scaleFactor || 1 };
  selectRegion(distId, false, true);
  if (fly) {
    animateFocusContentPoint(r.cx, r.cy, Math.max(state.scale, 16.5));
  }
}

async function flyToPlateHit(hit) {
  if (!hit) return;
  fineModeEnabled = true;
  let dist = places.find(p => p.sk === hit.sk);
  if (!dist) {
    const baseCity = regions.find(c => c.city.includes(hit.city) || c.name.includes(hit.city));
    const src = baseCity ? detailSources.find(s => s.prov === baseCity.province) : null;
    if (src) {
      await loadDetailSource(src);
      dist = places.find(p => p.sk === hit.sk);
    }
  }
  if (dist) {
    selectStreetPlate(dist.id, hit.pIdx, true);
  }
}

function locateRegion(id) {
  const r = placeById.get(id);
  if (!r) return;
  selectRegion(id, true);
}

function positionTooltip(clientX, clientY, measureNow = false) {
  const pad = 16;
  if (measureNow || !tipBoxSize.w) {
    tipBoxSize = { w: tooltip.offsetWidth || 330, h: tooltip.offsetHeight || 200 };
  }
  const w = tipBoxSize.w, h = tipBoxSize.h;
  const shellRect = viewMetrics().rect || { right: window.innerWidth };
  const maxRight = Math.min(window.innerWidth - 10, Math.max(shellRect.right - 8, window.innerWidth - 450));
  let x = clientX + pad;
  if (x + w > maxRight) x = Math.max(10, clientX - w - pad);
  if (x + w > window.innerWidth - 10) x = Math.max(10, window.innerWidth - w - 10);
  let y = clientY + pad;
  if (y + h > window.innerHeight - 10) y = Math.max(10, clientY - h - 14);
  if (y + h > window.innerHeight - 10) y = Math.max(10, window.innerHeight - h - 10);
  tooltip.style.transform = `translate3d(${Math.round(x)}px,${Math.round(y)}px,0)`;
}

function commuteDistBadgeHtml(gLon, gLat) {
  if (!commuteActive || !commuteAnchor || !Number.isFinite(gLon) || !Number.isFinite(gLat)) return "";
  const dKm = haversineKm(commuteAnchor.lon, commuteAnchor.lat, gLon, gLat);
  if (!Number.isFinite(dKm) || dKm < 0.02 || dKm > 1500) return "";
  const dStr = dKm < 1 ? `${Math.round(dKm * 1000)}m` : `${dKm.toFixed(1)}km`;
  const estMin = dKm < 1.2 ? Math.max(2, Math.round(dKm * 14)) : Math.max(6, Math.round(dKm * 2.2 + 5));
  return `<span class="tipBadge">距起点 ${dStr} · 约${estMin}分</span>`;
}

function renderLivingChipsHtml(lc) {
  if (!lc || !lc.hasData) return "";
  const fmtD = m => (m >= 1000 ? `${(m / 1000).toFixed(1)}km` : `${m}m`);
  const chips = [];
  if (lc.subway.length) chips.push(`🚇 ${lc.subway[0].shortName} ${fmtD(lc.subway[0].distM)}`);
  if (lc.school.length) chips.push(`🏫 ${lc.school[0].shortName} ${fmtD(lc.school[0].distM)}${lc.school.length > 1 ? ` +${lc.school.length - 1}` : ""}`);
  if (lc.hospital.length) chips.push(`🏥 ${lc.hospital[0].shortName} ${fmtD(lc.hospital[0].distM)}`);
  if (lc.shop.length) chips.push(`🛒 ${lc.shop[0].shortName} ${fmtD(lc.shop[0].distM)}`);
  if (lc.park.length) chips.push(`🌳 ${lc.park[0].shortName} ${fmtD(lc.park[0].distM)}`);
  if (!chips.length) return "";
  return '<div class="tipSec"><b>15分钟生活圈：</b><div class="tipAmenityRow">' +
    chips.slice(0, 4).map(c => '<span class="tipAmenityChip">' + escapeHtml(c) + '</span>').join("") +
    '</div></div>';
}

function buildBuyRentGridHtml(unitPrice, r, opts = {}) {
  if (!unitPrice || unitPrice <= 0) return "";
  const isRent = typeof userIntent !== "undefined" && userIntent === "rent";
  const yld = opts.rentYield || (typeof effectiveRentYield === "function" ? effectiveRentYield(r) : r?.rentYield) || 2.15;
  const lCfg = typeof RENT_LAYOUTS !== "undefined" ? (RENT_LAYOUTS[rentLayout] || RENT_LAYOUTS.two) : { label: "整租两居", short: "两居", eqSqm: 65 };
  const mRent = typeof estMonthlyRentFromUnit === "function" ? estMonthlyRentFromUnit(unitPrice, yld) : Math.round((unitPrice * 65 * (yld / 100)) / 12);
  const totWan = ((unitPrice * calcArea) / 10000).toFixed(1);
  const downWan = ((unitPrice * calcArea * calcDown) / 10000).toFixed(1);
  const mp = Math.round(calcMonthlyPayment(unitPrice * calcArea * (1 - calcDown), calcRate, 30));
  const safeSal = mRent ? Math.round((mRent / 0.3) / 100) * 100 : null;
  const eqMort = Math.round(calcMonthlyPayment(unitPrice * (lCfg.eqSqm || 65) * (1 - calcDown), calcRate, 30));
  const mToR = mRent ? (eqMort / mRent).toFixed(1) : null;
  const newP = opts.newPrice ?? (r?.newPrice && r?.price ? Math.round(unitPrice * (r.newPrice / r.price)) : r?.newPrice);
  const spreadTxt = newP && unitPrice ? (newP < unitPrice * 0.98 ? `倒挂 ${(((newP - unitPrice) / unitPrice) * 100).toFixed(0)}%` : `新房 ${fmtWan(newP)}`) : "";

  // Visual horizontal meter: either relative position to district price, or 10-year peak-trough water level
  let meterHtml = "";
  if (r?.price && opts.showRelMeter && Math.abs(unitPrice - r.price) / r.price > 0.02) {
    const pct = Math.max(4, Math.min(96, 50 + ((unitPrice - r.price) / r.price) * 85));
    const diff = (((unitPrice - r.price) / r.price) * 100).toFixed(0);
    meterHtml = '<div class="tipMeterWrap"><div class="tipMeterHead"><span>相对全区均价</span><b>' + (diff >= 0 ? `偏高 +${diff}%` : `洼地 ${diff}%`) + '</b></div>' +
      '<div class="tipMeterTrack"><span class="tipMeterPin" style="left:' + pct.toFixed(1) + '%"></span></div></div>';
  } else if (r?.peakPrice && r?.troughPrice && r.peakPrice > r.troughPrice && r.price) {
    const pos = Math.max(4, Math.min(96, ((r.price - r.troughPrice) / (r.peakPrice - r.troughPrice)) * 100));
    const dd = r.drawdownPct ?? Number((((r.price - r.peakPrice) / r.peakPrice) * 100).toFixed(0));
    meterHtml = '<div class="tipMeterWrap"><div class="tipMeterHead"><span>十年房价水位</span><b>距峰值 ' + dd + '%</b></div>' +
      '<div class="tipMeterTrack"><span class="tipMeterPin" style="left:' + pos.toFixed(1) + '%"></span></div></div>';
  }

  if (isRent) {
    return '<div class="tipHeroBox">' +
        '<div class="tipHeroPrice">¥' + fmt(mRent) + '<small>/月 · ' + escapeHtml(lCfg.short || "两居") + '</small></div>' +
        '<div class="tipHeroSub"><b>押一付三 ¥' + fmt(mRent * 4) + '</b>舒适月薪 ≥¥' + fmt(safeSal || 0) + '</div>' +
      '</div>' +
      meterHtml +
      '<div class="tipGrid">' +
        '<div>二手参考 · 年租售比<b>' + fmt(unitPrice) + '元/㎡ · ' + Number(yld).toFixed(2) + '%</b></div>' +
        '<div>买同款月供 · 租买比<b>¥' + fmt(eqMort) + ' · ' + (mToR ? mToR + "x" : "--") + '</b></div>' +
      '</div>';
  }
  const ptiTxt = r?.priceToIncome ? `收入比 ${r.priceToIncome.toFixed(1)}年` : "";
  const chgSub = opts.chgStr ? ` · ${escapeHtml(opts.chgStr)}` : "";
  return '<div class="tipHeroBox">' +
      '<div class="tipHeroPrice">' + fmt(unitPrice) + '<small>元/㎡' + chgSub + '</small></div>' +
      '<div class="tipHeroSub"><b>' + calcArea + '㎡ ' + totWan + '万</b>首付' + Math.round(calcDown * 100) + '% ' + downWan + '万</div>' +
    '</div>' +
    meterHtml +
    '<div class="tipGrid">' +
      '<div>30年月供 · ' + escapeHtml(lCfg.short || "两居") + '月租<b>¥' + fmt(mp) + ' · 租¥' + fmt(mRent) + '</b></div>' +
      '<div>' + escapeHtml(spreadTxt || `租售比 ${Number(yld).toFixed(2)}%`) + '<b>' + escapeHtml(ptiTxt || `租售比 ${Number(yld).toFixed(2)}%`) + '</b></div>' +
    '</div>';
}

function showRichCommunityTooltip(event, ctx) {
  if (!ctx || lastPointerType === "touch") return;
  lastTooltipRenderCtx = { type: "comm", clientX: event.clientX, clientY: event.clientY, ctx };
  const qCell = Number.isFinite(ctx.lng) ? `${Math.round(ctx.lng * 500)}:${Math.round(ctx.lat * 500)}` : "";
  const tipKey = `comm:${ctx.key}:${qCell}:${ctx.detail?.schemaV || 0}:${typeof microDataVersion !== "undefined" ? microDataVersion : 0}:${typeof userIntent !== "undefined" ? userIntent : "buy"}:${commuteActive ? "c" : ""}`;
  if (tooltip.style.display === "block" && tooltipPlaceId === tipKey) {
    positionTooltip(event.clientX, event.clientY, false);
    return;
  }

  const r = ctx.dist;
  const det = ctx.detail;
  const unitPrice = ctx.price || det?.price || r?.price || null;
  const crumbParts = [r?.city?.replace(/市$/, ""), r?.name !== r?.city ? r?.name : "", ctx.plateName].filter(Boolean);
  const badgeHtml = commuteDistBadgeHtml(ctx.lng, ctx.lat);
  const plateDiff = unitPrice && r?.price ? (((unitPrice - r.price) / r.price) * 100) : null;
  const rightTag = det?.rating
    ? `${det.rating}分 · ${ctx.isMatched ? "实测小区" : "微区位参考"}`
    : (ctx.isMatched ? "实测小区" : "微区位参考");

  const specTags = [];
  if (det?.year) specTags.push(`${det.year}年 (${Math.max(0, 2026 - det.year)}年楼龄)`);
  if (det?.plotRatio) specTags.push(`容积率 ${det.plotRatio}${det.plotRatio <= 2.5 ? "低密" : det.plotRatio >= 4.5 ? "高密" : ""}`);
  if (det?.greenRate) specTags.push(`绿化 ${det.greenRate}`);
  if (det?.archType) specTags.push(det.archType);
  if (det?.water || det?.power) specTags.push([det.water, det.power].filter(Boolean).join("/"));
  if (det?.parkingCount && det?.households) specTags.push(`车位1:${(det.parkingCount / det.households).toFixed(1)}`);
  else if (det?.parking) specTags.push(det.parking.slice(0, 12));
  if (det?.propertyFee) specTags.push(`物业 ${det.propertyFee}`);

  const lc = Number.isFinite(ctx.lng) && Number.isFinite(ctx.lat) && typeof queryNearbyLivingCircle === "function"
    ? queryNearbyLivingCircle(ctx.lng, ctx.lat, 1.2)
    : null;

  const samples = [];
  if (det?.saleSamples?.[0]) { const s = det.saleSamples[0]; samples.push(`在售 ${s.layout} ${s.area}㎡ ${s.totalWan}万`); }
  if (det?.rentSamples?.[0]) { const rt = det.rentSamples[0]; samples.push(`整租 ${rt.layout} ¥${fmt(rt.monthly)}/月`); }
  if (det?.dealSamples?.[0]) { const dl = det.dealSamples[0]; samples.push(`近成交 ${dl.date.slice(2)} ${dl.layout} ${dl.totalWan}万`); }

  tooltip.style.display = "block";
  tooltipPlaceId = tipKey;
  tooltip.innerHTML =
    '<div class="tipCrumb"><span>' + escapeHtml(crumbParts.join(" › ") || "小区详情") + '</span>' + badgeHtml + '</div>' +
    '<div class="tipTitleRow"><strong>' + escapeHtml(ctx.name) + '</strong><span class="tipBadge ' + (det?.rating >= 8.5 ? "good" : "") + '">' + escapeHtml(rightTag) + '</span></div>' +
    (det?.address ? '<div style="font-size:11px;color:#9eb9ca;margin-bottom:4px">📍 ' + escapeHtml(det.address) + '</div>' : '') +
    buildBuyRentGridHtml(unitPrice, r, { showRelMeter: true, chgStr: ctx.mom || (plateDiff !== null ? `较区${plateDiff >= 0 ? "+" : ""}${plateDiff.toFixed(0)}%` : ""), rentYield: det?.estRentYield }) +
    (specTags.length ? '<div class="tipTags">' + specTags.slice(0, 6).map(t => '<span class="tipTag">' + escapeHtml(t) + '</span>').join("") + '</div>' : '') +
    (samples.length ? '<div class="tipSec"><b>挂牌/成交：</b>' + escapeHtml(samples.join(" · ")) + '</div>' : '') +
    renderLivingChipsHtml(lc) +
    '<div class="tipFoot"><span>点击锁定右侧完整五维雷达与体检报告</span><span>' + (ctx.isMatched ? "GCJ-02 实测" : "板块+配套微区位测算") + '</span></div>';
  positionTooltip(event.clientX, event.clientY, true);
}

function showRichMetroTooltip(event, st) {
  if (!st || lastPointerType === "touch") return;
  lastTooltipRenderCtx = { type: "metro", clientX: event.clientX, clientY: event.clientY, st };
  const tipKey = `metro:${st.key}:${typeof userIntent !== "undefined" ? userIntent : "buy"}:${commuteActive ? "c" : ""}`;
  if (tooltip.style.display === "block" && tooltipPlaceId === tipKey) {
    positionTooltip(event.clientX, event.clientY, false);
    return;
  }

  const nearDist = typeof nearestRegionAtContentPt === "function" ? nearestRegionAtContentPt(st.pt.x, st.pt.y) : null;
  const zoneHit = nearDist ? resolveStreetZoneAtContentPt(nearDist, st.pt.x, st.pt.y) : null;
  const refPrice = zoneHit?.plate?.p || nearDist?.price || null;
  const badgeHtml = commuteDistBadgeHtml(st.lon, st.lat);
  const lineChips = (st.lines || []).map(ln =>
    `<span class="metroLineChip" style="background:${ln.cl}">${escapeHtml(ln.n)}</span>`
  ).join("");

  const nearComms = [];
  if (typeof renderedCommPinsByKey !== "undefined") {
    for (const pin of renderedCommPinsByKey.values()) {
      const dM = Math.round(haversineKm(st.lon, st.lat, pin.lng, pin.lat) * 1000);
      if (dM <= 1500) nearComms.push({ name: pin.name, price: pin.price, dM });
    }
  }
  if (nearComms.length < 3 && typeof renderedCompoundsByKey !== "undefined") {
    for (const comp of renderedCompoundsByKey.values()) {
      const dM = Math.round(haversineKm(st.lon, st.lat, comp.center[0], comp.center[1]) * 1000);
      if (dM <= 1200 && !nearComms.some(x => x.name === comp.name)) {
        nearComms.push({ name: comp.name, price: comp.unitPrice, dM });
      }
    }
  }
  nearComms.sort((a, b) => a.dM - b.dM);

  const crumb = [st.city, nearDist?.name !== nearDist?.city ? nearDist?.name : "", zoneHit?.plate?.n].filter(Boolean).join(" › ");
  const roleTag = st.hub ? "交通枢纽" : st.transfer ? `${st.lines.length}线换乘` : "地铁站";
  tooltip.style.display = "block";
  tooltipPlaceId = tipKey;
  tooltip.innerHTML =
    '<div class="tipCrumb"><span>' + escapeHtml(crumb || `${st.city} 轨道交通`) + '</span>' + badgeHtml + '</div>' +
    '<div class="tipTitleRow"><strong>' + escapeHtml(typeof fmtMetroStationTitle === "function" ? fmtMetroStationTitle(st.name) : st.name + "站") + '</strong><span class="tipBadge ' + (st.hub || st.transfer ? "good" : "") + '">' + escapeHtml(roleTag) + '</span></div>' +
    '<div class="tipAmenityRow" style="margin:0 0 6px">' + lineChips + '</div>' +
    buildBuyRentGridHtml(refPrice, nearDist, { showRelMeter: true }) +
    (nearComms.length
      ? '<div class="tipSec"><b>地铁口 1.2km 步行圈小区：</b>' + nearComms.slice(0, 3).map(c =>
          `<div class="tipRow"><span>${escapeHtml(c.name)} (${c.dM}m · 约${Math.max(1, Math.round(c.dM / 75))}分)</span><b>${c.price ? fmtWan(c.price) + "/㎡" : "--"}</b></div>`
        ).join("") + '</div>'
      : '') +
    '<div class="tipFoot"><span>点击查看地铁口片区与小区（通勤圈模式可设为起点）</span><span>官方线路色</span></div>';
  positionTooltip(event.clientX, event.clientY, true);
}

function showRichMetroLineTooltip(event, city, line) {
  if (!city || !line || lastPointerType === "touch") return;
  const tipKey = `mline:${city.ad}:${line.n}`;
  if (tooltip.style.display === "block" && tooltipPlaceId === tipKey) {
    positionTooltip(event.clientX, event.clientY, false);
    return;
  }
  tooltip.style.display = "block";
  tooltipPlaceId = tipKey;
  tooltip.innerHTML =
    '<div class="tipCrumb"><span>' + escapeHtml(city.c + " 轨道交通") + '</span><span class="tipBadge">' + (line.pts?.length || 0) + ' 座车站</span></div>' +
    '<div class="tipTitleRow"><strong>' + escapeHtml(line.fn || line.n) + '</strong><span class="metroLineChip" style="background:' + line.cl + '">' + escapeHtml(line.n) + '</span></div>' +
    '<div class="tipFoot"><span>放大地图可查看沿线全部官方色站点与周边房价</span><span>GCJ-02</span></div>';
  positionTooltip(event.clientX, event.clientY, true);
}

function showRichPoiTooltip(event, poi) {
  if (!poi || lastPointerType === "touch") return;
  lastTooltipRenderCtx = { type: "poi", clientX: event.clientX, clientY: event.clientY, poi };
  const tipKey = `poi:${poi.key}:${typeof userIntent !== "undefined" ? userIntent : "buy"}:${commuteActive ? "c" : ""}`;
  if (tooltip.style.display === "block" && tooltipPlaceId === tipKey) {
    positionTooltip(event.clientX, event.clientY, false);
    return;
  }

  const pt = poi._pt || projectLonLat(poi.lon, poi.lat);
  const nearDist = typeof nearestRegionAtContentPt === "function" ? nearestRegionAtContentPt(pt.x, pt.y) : null;
  const zoneHit = nearDist ? resolveStreetZoneAtContentPt(nearDist, pt.x, pt.y) : null;
  const refPrice = zoneHit?.plate?.p || nearDist?.price || null;
  const st = (typeof MICRO_POI_STYLE !== "undefined" && MICRO_POI_STYLE[poi.kind]) || { icon: "点", label: "周边配套" };
  const badgeHtml = commuteDistBadgeHtml(poi.lon, poi.lat);

  const nearComms = [];
  if (typeof renderedCommPinsByKey !== "undefined") {
    for (const pin of renderedCommPinsByKey.values()) {
      const dM = Math.round(haversineKm(poi.lon, poi.lat, pin.lng, pin.lat) * 1000);
      if (dM <= 1500) nearComms.push({ name: pin.name, price: pin.price, dM });
    }
  }
  if (nearComms.length < 3 && typeof renderedCompoundsByKey !== "undefined") {
    for (const comp of renderedCompoundsByKey.values()) {
      const dM = Math.round(haversineKm(poi.lon, poi.lat, comp.center[0], comp.center[1]) * 1000);
      if (dM <= 1200 && !nearComms.some(x => x.name === comp.name)) {
        nearComms.push({ name: comp.name, price: comp.unitPrice, dM });
      }
    }
  }
  nearComms.sort((a, b) => a.dM - b.dM);

  const crumb = [nearDist?.city?.replace(/市$/, ""), nearDist?.name !== nearDist?.city ? nearDist?.name : "", zoneHit?.plate?.n].filter(Boolean).join(" › ");
  tooltip.style.display = "block";
  tooltipPlaceId = tipKey;
  tooltip.innerHTML =
    '<div class="tipCrumb"><span>' + escapeHtml(crumb || "生活配套") + '</span>' + badgeHtml + '</div>' +
    '<div class="tipTitleRow"><strong>' + escapeHtml(poi.name) + '</strong><span class="tipBadge">' + escapeHtml(st.label) + '</span></div>' +
    buildBuyRentGridHtml(refPrice, nearDist, {}) +
    (nearComms.length
      ? '<div class="tipSec"><b>附近小区参考：</b>' + nearComms.slice(0, 3).map(c =>
          `<div class="tipRow"><span>${escapeHtml(c.name)} (${c.dM}m)</span><b>${c.price ? fmtWan(c.price) + "/㎡" : "--"}</b></div>`
        ).join("") + '</div>'
      : '') +
    '<div class="tipFoot"><span>周边1km住房与租住参考</span><span>' + poi.lon.toFixed(4) + '°, ' + poi.lat.toFixed(4) + '°</span></div>';
  positionTooltip(event.clientX, event.clientY, true);
}

function showRichStreetTooltip(event, r, plateIdx, cursorContentPt = null, fromCapsule = false) {
  if (!r || lastPointerType === "touch") return;
  const subInfo = getDistrictSubItems(r);
  const pl = subInfo?.items?.[plateIdx];
  if (!pl) { showTip(event, r, true); return; }

  const cpt = cursorContentPt || svgToContent(clientToSvg(event.clientX, event.clientY));
  const [gLon, gLat] = svgToLonLat(cpt.x, cpt.y);
  lastTooltipRenderCtx = { type: "street", clientX: event.clientX, clientY: event.clientY, distId: r.id, plateIdx, gLon, gLat, fromCapsule: !!fromCapsule };

  const revGeo = typeof lookupRevGeoSync === "function" ? lookupRevGeoSync(gLon, gLat) : null;
  const revParts = revGeo ? [revGeo.street, revGeo.community, revGeo.road].filter(Boolean) : [];
  const revLine = revParts.length ? `📍 ${[...new Set(revParts)].join(" · ")}` : "";
  const qCell = `${Math.round(gLon * 500)}:${Math.round(gLat * 500)}`;
  const tipKey = `street:${r.id}:${plateIdx}:${qCell}:${revLine}:${typeof fangNormVersion !== "undefined" ? fangNormVersion : 0}:${typeof microDataVersion !== "undefined" ? microDataVersion : 0}:${typeof userIntent !== "undefined" ? userIntent : "buy"}:${commuteActive ? "c" : ""}`;

  if (tooltip.style.display === "block" && tooltipPlaceId === tipKey) {
    positionTooltip(event.clientX, event.clientY, false);
    return;
  }

  if (typeof scheduleViewportCommunityHydration === "function" && state.scale >= 9.5) {
    scheduleViewportCommunityHydration(r, plateIdx);
  }
  if (!revGeo && typeof requestCursorRevGeo === "function" && state.scale >= 13) {
    requestCursorRevGeo(gLon, gLat, () => refreshOpenTooltipIfAny());
  }

  const unitPrice = pl.p || r.price;
  const diffPct = unitPrice && r.price && !pl.isOfficialOnly ? (((unitPrice - r.price) / r.price) * 100) : null;
  const posTag = pl.isOfficialOnly
    ? "行政街道/乡镇"
    : (diffPct !== null ? (diffPct >= 8 ? `核心溢价 +${diffPct.toFixed(0)}%` : diffPct <= -8 ? `低价洼地 ${diffPct.toFixed(0)}%` : "板块主流带") : "街道板块");
  const posCls = diffPct !== null ? (diffPct <= -8 ? "good" : diffPct >= 12 ? "warn" : "") : "";
  const badgeHtml = commuteDistBadgeHtml(gLon, gLat);

  const crumbBase = [r.province !== r.city ? r.province : "", r.city?.replace(/市$/, ""), r.name !== r.city ? r.name : ""].filter(Boolean).join(" · ");
  const comms = pl.u && typeof getKnownPlateCommunities === "function"
    ? getKnownPlateCommunities(pl.u, subInfo.dp?.scaleFactor || 1)
    : (subInfo.dp?.du && typeof getKnownPlateCommunities === "function" ? getKnownPlateCommunities(subInfo.dp.du, subInfo.dp?.scaleFactor || 1) : null);
  const lc = typeof queryNearbyLivingCircle === "function" ? queryNearbyLivingCircle(gLon, gLat, 1.2) : null;

  tooltip.style.display = "block";
  tooltipPlaceId = tipKey;
  tooltip.innerHTML =
    '<div class="tipCrumb"><span>' + escapeHtml(crumbBase || r.city) + '</span>' + badgeHtml + '</div>' +
    '<div class="tipTitleRow"><strong>' + escapeHtml(`${r.name} · ${pl.n}`) + '</strong><span class="tipBadge ' + posCls + '">' + escapeHtml(posTag) + '</span></div>' +
    (revLine ? '<div style="font-size:11px;color:#9ed4f0;margin-bottom:4px">' + escapeHtml(revLine) + '</div>' : '') +
    buildBuyRentGridHtml(unitPrice, r, { showRelMeter: true, chgStr: pl.m || r.mom || "" }) +
    (comms?.length
      ? '<div class="tipSec"><b>本街道代表小区（Top ' + Math.min(4, comms.length) + '）：</b>' +
        comms.slice(0, 4).map((c, idx) =>
          `<div class="tipRow"><span>${idx + 1}. ${escapeHtml(c.n)}</span><b>${fmtWan(c.p)}/㎡ · ${calcArea}㎡约${((c.p * calcArea) / 10000).toFixed(0)}万</b></div>`
        ).join("") + '</div>'
      : (pl.u ? '<div class="tipSec" style="color:#93b6ca">正在后台载入该街道代表小区与坐标...</div>' : '')) +
    renderLivingChipsHtml(lc) +
    '<div class="tipFoot"><span>点击右侧展开五维雷达、走势与买房/租房诊断</span><span>' + (pl.isOfficialOnly ? "行政区划" : "标尺校准") + '</span></div>';
  positionTooltip(event.clientX, event.clientY, true);
}

function refreshOpenTooltipIfAny() {
  if (!lastTooltipRenderCtx || tooltip.style.display === "none") return;
  const c = lastTooltipRenderCtx;
  const fakeEvent = { clientX: c.clientX, clientY: c.clientY };
  if (c.type === "street") {
    const r = placeById.get(c.distId);
    if (r) showRichStreetTooltip(fakeEvent, r, c.plateIdx, projectLonLat(c.gLon, c.gLat));
  } else if (c.type === "comm") {
    const det = c.ctx.detail?.c && c.ctx.detail?.id
      ? (xqBrowserCache.details[`${c.ctx.detail.c}:${c.ctx.detail.id}`]?.detail || c.ctx.detail)
      : c.ctx.detail;
    showRichCommunityTooltip(fakeEvent, { ...c.ctx, detail: det });
  } else if (c.type === "poi") {
    showRichPoiTooltip(fakeEvent, c.poi);
  }
}

function showTip(event, r, forceMacro = false) {
  if (!r || lastPointerType === "touch") return;
  if (!forceMacro && fineModeEnabled && state.scale >= 7.5 && r.dataLevel !== "city" && streetPlatesCache) {
    const cpt = svgToContent(clientToSvg(event.clientX, event.clientY));
    const hit = resolveStreetZoneAtContentPt(r, cpt.x, cpt.y);
    if (hit) {
      setSubHoverHighlight(hit.cell.d, `dclip-${r.id}`);
      showRichStreetTooltip(event, r, hit.plateIdx, cpt);
      return;
    }
  }
  const cpt = svgToContent(clientToSvg(event.clientX, event.clientY));
  const [gLon, gLat] = svgToLonLat(cpt.x, cpt.y);
  lastTooltipRenderCtx = { type: "macro", clientX: event.clientX, clientY: event.clientY, distId: r.id };
  const cfg = activeColorConfig();
  const mVal = effectiveMetricValue(r);
  const title = r.city === r.name ? r.name : `${r.city} ${r.name}`;
  const crumb = [r.province !== r.city ? r.province : "", r.city].filter(Boolean).join(" · ");
  const badgeHtml = commuteDistBadgeHtml(gLon, gLat);

  // Top 3 hot street plates inside this district/city when loaded
  let hotPlatesHtml = "";
  if (streetPlatesCache && r.sk) {
    const dp = streetPlatesCache.platesByDistrict?.[r.sk];
    if (dp?.plates?.length) {
      hotPlatesHtml = '<div class="tipSec"><b>热门街道/商圈（' + dp.plates.length + '个）：</b>' +
        dp.plates.slice(0, 3).map(p => `${escapeHtml(p.n)} ${fmtWan(p.p)}`).join(" · ") + '</div>';
    }
  }

  tooltip.style.display = "block";
  const tipKey = `macro:${r.id}:${metricMode}:${typeof userIntent !== "undefined" ? userIntent : "buy"}:${commuteActive ? "c" : ""}`;
  let changed = false;
  if (tooltipPlaceId !== tipKey) {
    changed = true;
    tooltipPlaceId = tipKey;
    tooltip.innerHTML =
      '<div class="tipCrumb"><span>' + escapeHtml(crumb || r.city) + '</span>' + badgeHtml + '</div>' +
      '<div class="tipTitleRow"><strong>' + escapeHtml(title) + '</strong><span class="tipBadge">' + escapeHtml(levelText(r)) + '</span></div>' +
      (r.price ? (
        (metricMode !== "resale" && metricMode !== "estRent" ? '<div class="tipMain">' + cfg.short + "：" + (mVal !== null ? cfg.fmtRow(mVal) : "暂无") + '</div>' : '') +
        buildBuyRentGridHtml(r.price, r, { chgStr: r.yoy || r.mom || "" }) +
        hotPlatesHtml +
        '<div class="tipFoot"><span>放大地图自动展开街道分片与小区</span><span>' + escapeHtml((r.source || "").slice(0, 16)) + '</span></div>'
      ) : "<span>暂无公开均价样本</span>");
  }
  positionTooltip(event.clientX, event.clientY, changed);
}
function hideTip() {
  if (hoverRafId) { cancelAnimationFrame(hoverRafId); hoverRafId = 0; pendingHoverJob = null; }
  tooltip.style.display = "none";
  tooltipPlaceId = "";
  lastTooltipRenderCtx = null;
  setSubHoverHighlight("", "");
}

function sortPlaces(list) {
  if (smartActive && smartProfile) {
    return list.sort((a, b) => (computeSmartScore(b, smartProfile) ?? -1) - (computeSmartScore(a, smartProfile) ?? -1));
  }
  return list.sort((a, b) => {
    if (sortMode === "metricAsc") return (effectiveMetricValue(a) ?? 1e12) - (effectiveMetricValue(b) ?? 1e12);
    if (sortMode === "chgDesc") return (pctNum(b.yoy ?? b.mom) ?? -999) - (pctNum(a.yoy ?? a.mom) ?? -999);
    if (sortMode === "chgAsc") return (pctNum(a.yoy ?? a.mom) ?? 999) - (pctNum(b.yoy ?? b.mom) ?? 999);
    if (sortMode === "yieldDesc") return (b.rentYield ?? -1) - (a.rentYield ?? -1);
    if (sortMode === "ptiAsc") return (a.priceToIncome ?? 999) - (b.priceToIncome ?? 999);
    return (effectiveMetricValue(b) ?? -1e12) - (effectiveMetricValue(a) ?? -1e12);
  });
}

function currentFilteredList(filterText = "") {
  const q = filterText.trim().toLowerCase();
  const prov = provFilter.value;
  const hasMapDimFilter = Boolean(q || prov || budgetActive || smartActive || activeBin >= 0 || scopeMode === "fav");

  places.forEach(r => {
    if (!r.el) return;
    if (!hasMapDimFilter) { r.el.classList.remove("dimmed"); return; }
    const ok = placeMatchesActiveFilters(r, q, prov);
    r.el.classList.toggle("dimmed", !ok);
  });
  applyMicroLayerFilterDimming();

  return sortPlaces(
    places.filter(r => effectiveMetricValue(r) !== null && placeMatchesActiveFilters(r, q, prov))
  );
}

function searchLoadedCommunities(queryLower) {
  if (!queryLower || queryLower.length < 2) return [];
  const hits = [];
  const seen = new Set();
  const addItems = (slug, items, sf = 1) => {
    if (!Array.isArray(items)) return;
    for (let i = 0; i < items.length; i += 1) {
      const it = items[i];
      if (!it?.n || !it.id || !it.c) continue;
      if (!it.n.toLowerCase().includes(queryLower)) continue;
      const key = `${it.c}:${it.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const det = (typeof xqBrowserCache !== "undefined" ? xqBrowserCache.details[key]?.detail : null)
        || (typeof cityShardCache !== "undefined" ? cityShardCache.get(it.c)?.details?.[it.id] : null);
      hits.push({
        id: it.id,
        c: it.c,
        n: it.n,
        p: Math.round((it.rp || it.p || det?.rawPrice || 0) * (sf || 1)) || it.p || det?.price || null,
        m: it.m || det?.mom || "--%",
        slug,
        detail: det || null,
      });
      if (hits.length >= 12) return;
    }
  };
  if (typeof plateCommunitiesMemory !== "undefined") {
    for (const [slug, rec] of plateCommunitiesMemory.entries()) addItems(slug, rec.items, rec.sf || 1);
  }
  if (typeof xqBrowserCache !== "undefined" && xqBrowserCache.plates) {
    for (const [slug, entry] of Object.entries(xqBrowserCache.plates)) addItems(slug, entry?.items, 1);
  }
  if (typeof cityShardCache !== "undefined") {
    for (const shard of cityShardCache.values()) {
      if (!shard?.plates) continue;
      for (const [slug, items] of Object.entries(shard.plates)) addItems(slug, items, 1);
    }
  }
  return hits.sort((a, b) => (b.detail?.lng ? 1 : 0) - (a.detail?.lng ? 1 : 0) || (b.p || 0) - (a.p || 0)).slice(0, 6);
}

async function flyToCommunitySearchHit(hit) {
  if (!hit) return;
  fineModeEnabled = true;
  let det = hit.detail;
  if (!det?.lng || !det?.lat) {
    det = await loadCommunityDetailHybrid(hit.c, hit.id, 1, hit);
  }
  let matchedPlate = plateSearchIndex.find(p => p.u === hit.slug);
  if (!matchedPlate && hit.slug) {
    matchedPlate = plateSearchIndex.find(p => p.code === hit.c && hit.slug.startsWith(`${p.code}_list_`));
  }
  if (matchedPlate) {
    await flyToPlateHit(matchedPlate);
  } else if (det?.lng && det?.lat) {
    focusLonLat(det.lng, det.lat, Math.max(state.scale, 28), true);
  }
  const r = activeId ? placeById.get(activeId)
    : (det?.lng && det?.lat && typeof nearestRegionAtContentPt === "function" ? nearestRegionAtContentPt(...Object.values(projectLonLat(det.lng, det.lat))) : null);
  if (r) {
    if (activeId !== r.id) selectRegion(r.id, false, true);
    const dp = r.sk ? streetPlatesCache?.platesByDistrict?.[r.sk] : null;
    inspectCommunityItem(r, dp, { id: hit.id, c: hit.c, n: hit.n, p: hit.p || det?.price, m: hit.m }, true);
  }
}

let searchShardsWarmed = false;
function renderRows(filterText = "", keepLimit = false) {
  if (!keepLimit) rowsRenderLimit = 120;
  searchClear.style.display = filterText ? "block" : "none";
  const q = filterText.trim().toLowerCase();
  if (q.length >= 2 && !streetPlatesCache && !streetPlatesLoading) {
    ensureStreetPlatesLoaded().then(() => { if (search.value.trim()) renderRows(search.value); });
  }
  if (q.length >= 2 && !searchShardsWarmed && typeof ensureCityShard === "function") {
    searchShardsWarmed = true;
    Promise.all(["sz", "gz", "sh", "bj", "dg", "hz", "cd", "nanjing", "suzhou", "wuhan", "fs", "cq"].map(c => ensureCityShard(c)))
      .then(() => { if (search.value.trim().length >= 2) renderRows(search.value); });
  }

  // Auto-load matching province detail layer(s) when searching a city/district/street so sub-city results appear even from 1.26x national view
  if (q.length >= 2) {
    const provsToLoad = new Set();
    regions.forEach(r => {
      if (`${r.province || ""}${r.city}${r.name}`.toLowerCase().includes(q) && r.province) provsToLoad.add(r.province);
    });
    if (plateSearchIndex.length && provsToLoad.size < 3) {
      for (let i = 0; i < plateSearchIndex.length && provsToLoad.size < 3; i += 1) {
        if (plateSearchIndex[i].searchKey.includes(q)) {
          const bc = regions.find(c => c.city.includes(plateSearchIndex[i].city) || c.name.includes(plateSearchIndex[i].city));
          if (bc?.province) provsToLoad.add(bc.province);
        }
      }
    }
    if (provsToLoad.size <= 3) {
      provsToLoad.forEach(prov => {
        const src = detailSources.find(s => s.prov === prov);
        if (src && !loadedDetailSources.has(src.id) && !loadingDetailSources.has(src.id)) loadDetailSource(src);
      });
    }
  }

  const cfg = activeColorConfig();
  const matched = currentFilteredList(filterText);
  lastRowFiltered = matched;
  updateKPIs(matched);
  const visibleRows = matched.slice(0, rowsRenderLimit);

  let plateHits = [];
  if (q.length >= 2 && plateSearchIndex.length) {
    plateHits = plateSearchIndex
      .filter(item => item.searchKey.includes(q))
      .sort((a, b) => b.p - a.p)
      .slice(0, 8);
  }
  const commHits = q.length >= 2 ? searchLoadedCommunities(q) : [];
  const metroHits = q.length >= 2 && typeof searchMetroStations === "function" ? searchMetroStations(q) : [];
  lastRowCommHits = commHits;
  lastRowPlateHits = plateHits;
  lastRowMetroHits = metroHits;

  document.getElementById("listSummary").textContent = `匹配 ${fmt(matched.length)} 个区域` +
    (metroHits.length ? ` + ${metroHits.length} 地铁站` : "") +
    (plateHits.length ? ` + ${plateHits.length} 街道` : "") +
    (commHits.length ? ` + ${commHits.length} 小区` : (!plateHits.length && !metroHits.length ? (smartActive ? "（按智能评分排序）" : `（当前按${cfg.short}）`) : ""));

  const metroRowsHtml = metroHits.map((hit, idx) => {
    const lnTxt = hit.lines.slice(0, 2).map(l => l.n).join("/");
    const mainCl = hit.lines[0]?.cl || "#0284c7";
    return '<div class="row metroHitRow" data-metro-hit="' + idx + '">' +
      '<span class="rankNum">轨</span>' +
      '<span class="rowName"><small>' + escapeHtml(hit.city) + '</small>' + escapeHtml(typeof fmtMetroStationTitle === "function" ? fmtMetroStationTitle(hit.name) : hit.name + "站") + "</span>" +
      '<span class="metroLineChip" style="background:' + mainCl + '">' + escapeHtml(lnTxt || "地铁") + "</span>" +
      '<span class="price">' + (hit.hub ? "枢纽" : hit.transfer ? "换乘" : "站点") + "</span>" +
      '<span class="rowDelta"></span>' +
      '<span class="rowBtns"><button type="button" class="iconAct" data-metro-hit="' + idx + '">定位</button></span></div>';
  }).join("");

  const commRowsHtml = commHits.map((hit, idx) =>
    '<div class="row commHitRow" data-comm-hit="' + idx + '">' +
    '<span class="rankNum">区</span>' +
    '<span class="rowName"><small>' + escapeHtml(hit.detail?.areaRegion || hit.c.toUpperCase()) + '</small>' + escapeHtml(hit.n) + "</span>" +
    '<span class="levelBadge district">小区</span>' +
    '<span class="price">' + (hit.p ? fmtWan(hit.p) : "--") + "</span>" +
    '<span class="rowDelta">' + escapeHtml(hit.m || "--%") + "</span>" +
    '<span class="rowBtns"><button type="button" class="iconAct" data-comm-hit="' + idx + '">体检</button></span></div>'
  ).join("");

  const plateRowsHtml = plateHits.map((hit, idx) =>
    '<div class="row plateHitRow" data-plate-hit="' + idx + '">' +
    '<span class="rankNum">街</span>' +
    '<span class="rowName"><small>' + escapeHtml(hit.city + "·" + hit.district.replace(/[区县市]$/, "")) + '</small>' + escapeHtml(hit.n) + "</span>" +
    '<span class="levelBadge supplement">街道</span>' +
    '<span class="price">' + fmtWan(hit.p) + "</span>" +
    '<span class="rowDelta">' + escapeHtml(hit.m || "--%") + "</span>" +
    '<span class="rowBtns"><button type="button" class="iconAct" data-plate-hit="' + idx + '">定位</button></span></div>'
  ).join("");

  const remaining = matched.length - visibleRows.length;
  const loadMoreHtml = remaining > 0
    ? '<button type="button" class="loadMoreBtn" data-load-more="1">展开更多区域（剩余 ' + fmt(remaining) + ' 个）</button>'
    : "";

  rows.innerHTML = metroRowsHtml + commRowsHtml + plateRowsHtml + visibleRows.map((r, idx) => {
    const val = effectiveMetricValue(r);
    const chgRaw = smartActive && smartProfile ? (`${computeSmartScore(r, smartProfile)}分`) : (metricMode === "yoy" ? (r.mom || "--%") : (r.yoy || r.mom || "--%"));
    const chgN = smartActive ? 1 : pctNum(chgRaw);
    const chgCls = smartActive ? "rowDelta down" : (chgN > 0 ? "rowDelta up" : chgN < 0 ? "rowDelta down" : "rowDelta");
    const inCmp = compareIds.includes(r.id);
    const displayName = r.city === r.name ? escapeHtml(r.name) : `<small>${escapeHtml(r.city.replace(/市$/, ""))}</small>${escapeHtml(r.name)}`;
    return '<div class="row' + (r.id === activeId ? " active" : "") + '" data-id="' + r.id + '">' +
      '<span class="rankNum">' + (idx + 1) + "</span>" +
      '<span class="rowName">' + displayName + "</span>" +
      '<span class="' + levelClass(r) + '">' + levelText(r).slice(0, 2) + "</span>" +
      '<span class="price">' + (val !== null ? cfg.fmtMap(val) : "--") + "</span>" +
      '<span class="' + chgCls + '">' + escapeHtml(chgRaw) + "</span>" +
      '<span class="rowBtns">' +
        '<button type="button" class="iconAct cmpBtn' + (inCmp ? " inCompare" : "") + '" data-id="' + r.id + '" title="加入或移出对比">PK</button>' +
        '<button type="button" class="iconAct locBtn" data-id="' + r.id + '" title="地图飞往该区域">定位</button>' +
      "</span></div>";
  }).join("") + loadMoreHtml;
}

// Single delegated click listener on #rows (eliminates 1,800 per-row closures & querySelectors)
rows.addEventListener("click", e => {
  const moreBtn = e.target.closest("[data-load-more]");
  if (moreBtn) { rowsRenderLimit += 200; renderRows(search.value, true); return; }
  const metroEl = e.target.closest("[data-metro-hit]");
  if (metroEl) {
    const hit = lastRowMetroHits[Number(metroEl.dataset.metroHit)];
    if (hit) {
      if (typeof metroVisible !== "undefined" && !metroVisible && toggleMetroButton) toggleMetroButton.click();
      focusLonLat(hit.lon, hit.lat, Math.max(state.scale, 34), true);
      showToast(`🚇 已定位 ${hit.city}·${typeof fmtMetroStationTitle === "function" ? fmtMetroStationTitle(hit.name) : hit.name + "站"}`);
    }
    return;
  }
  const commEl = e.target.closest("[data-comm-hit]");
  if (commEl) { flyToCommunitySearchHit(lastRowCommHits[Number(commEl.dataset.commHit)]); return; }
  const plateEl = e.target.closest("[data-plate-hit]");
  if (plateEl) { flyToPlateHit(lastRowPlateHits[Number(plateEl.dataset.plateHit)]); return; }
  const locBtn = e.target.closest(".locBtn");
  if (locBtn) { locateRegion(locBtn.dataset.id); return; }
  const cmpBtn = e.target.closest(".cmpBtn");
  if (cmpBtn) { toggleCompare(cmpBtn.dataset.id); return; }
  const rowEl = e.target.closest(".row[data-id]");
  if (rowEl) selectRegion(rowEl.dataset.id, false);
});

function exportCsv() {
  const list = currentFilteredList(search.value);
  const header = ["省份", "城市", "区域", "层级口径", "二手挂牌均价(元/㎡)", "新房参考均价(元/㎡)", "环比", "同比", "年租金回报率(%)", "房价收入比(年)", "距十年峰值(%)", "数据来源"];
  const lines = [header.join(",")];
  list.forEach(r => {
    lines.push([
      r.province || r.city, r.city, r.name, levelText(r),
      r.price || "", r.newPrice || "", r.mom || "", r.yoy || "",
      r.rentYield ?? "", r.priceToIncome ?? "", r.drawdownPct ?? "",
      `"${String(r.source || "").replace(/"/g, '""')}"`
    ].join(","));
  });
  const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `china-house-prices-${metricMode}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
  showToast(`已导出 ${list.length} 条区域数据 CSV`);
}

function exportMapPng() {
  try {
    const rect = svg.getBoundingClientRect();
    const clone = svg.cloneNode(true);
    clone.setAttribute("width", String(Math.round(rect.width)));
    clone.setAttribute("height", String(Math.round(rect.height)));
    clone.setAttribute("data-theme", document.documentElement.dataset.theme || "light");
    clone.style.setProperty("--label-scale", labelScale.toFixed(2));
    clone.querySelectorAll("image.tileImage").forEach(el => el.remove()); // Avoid cross-origin taint if tiles active
    const styleEl = document.createElementNS("http://www.w3.org/2000/svg", "style");
    styleEl.textContent = Array.from(document.querySelectorAll("style")).map(s => s.textContent).join("\n");
    clone.insertBefore(styleEl, clone.firstChild);
    const bgRect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    const vis = svgVisibleBox();
    bgRect.setAttribute("x", vis.minX); bgRect.setAttribute("y", vis.minY); bgRect.setAttribute("width", vis.maxX - vis.minX); bgRect.setAttribute("height", vis.maxY - vis.minY);
    bgRect.setAttribute("fill", getComputedStyle(document.documentElement).getPropertyValue("--bg-ocean").trim() || "#e6eff5");
    clone.insertBefore(bgRect, clone.firstChild.nextSibling);
    const xml = new XMLSerializer().serializeToString(clone);
    const img = new Image();
    const scale = 2;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(rect.width * scale);
    canvas.height = Math.round(rect.height * scale);
    const ctx = canvas.getContext("2d");
    img.onload = () => {
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const a = document.createElement("a");
      a.download = `china-house-map-${metricMode}.png`;
      a.href = canvas.toDataURL("image/png");
      a.click();
      showToast("已导出高清地图 PNG");
    };
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(xml);
  } catch (e) {
    showToast("导出失败：" + e.message);
  }
}

// Pointer & Zoom Gestures
function pointerDistance(a, b) { return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); }
function pointerMidpoint(a, b) { return { clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2 }; }
function beginPinch() {
  const points = [...activePointers.values()];
  if (points.length < 2) { pinch = null; return; }
  tapCandidate = null;
  const center = pointerMidpoint(points[0], points[1]), anchor = clientToSvg(center.clientX, center.clientY);
  pinch = { distance: Math.max(1, pointerDistance(points[0], points[1])), scale: state.scale, content: svgToContent(anchor) };
}
function endPointer(event) {
  if (typeof draggingCommutePin !== "undefined" && draggingCommutePin) {
    draggingCommutePin = false;
    svg.classList.remove("draggingPin");
    if (activePointers.has(event.pointerId)) {
      activePointers.delete(event.pointerId);
      try { svg.releasePointerCapture(event.pointerId); } catch (_) {}
    }
    updateCommutePanel();
    return;
  }
  const candidate = tapCandidate && tapCandidate.pointerId === event.pointerId ? tapCandidate : null;
  const isTap = !!(candidate && activePointers.size === 1 && !candidate.moved && Math.hypot(event.clientX - candidate.clientX, event.clientY - candidate.clientY) <= 7);
  if (activePointers.has(event.pointerId)) {
    activePointers.delete(event.pointerId);
    try { svg.releasePointerCapture(event.pointerId); } catch (_) {}
  }
  if (activePointers.size === 1) {
    const [remaining] = activePointers.values();
    last = { clientX: remaining.clientX, clientY: remaining.clientY };
    dragging = true; pinch = null;
  } else {
    dragging = false; pinch = null; svg.classList.remove("dragging"); finishViewportMove();
  }
  if (candidate) {
    tapCandidate = null;
    if (isTap) {
      if (commuteActive && typeof commuteFreeClick !== "undefined" && commuteFreeClick && typeof setCommuteAnchorFreeContentPt === "function") {
        const cpt = svgToContent(clientToSvg(event.clientX, event.clientY));
        const hitR = candidate.id ? placeById.get(candidate.id) : (candidate.plateDistId ? placeById.get(candidate.plateDistId) : null);
        let customLbl = "";
        if (candidate.mKey && typeof renderedMetroStationsByKey !== "undefined") {
          const mst = renderedMetroStationsByKey.get(candidate.mKey);
          if (mst) customLbl = typeof fmtMetroStationTitle === "function" ? fmtMetroStationTitle(mst.name) : `${mst.name}站`;
        } else if (candidate.compKey && typeof renderedCompoundsByKey !== "undefined") {
          const cmp = renderedCompoundsByKey.get(candidate.compKey);
          if (cmp) customLbl = cmp.name;
        } else if (candidate.plateDistId && streetPlatesCache) {
          const sub = getDistrictSubItems(hitR);
          const pl = sub?.items?.[candidate.plateIdx];
          if (pl) customLbl = `${hitR.name.replace(/[区县市]$/, "")}·${pl.n}`;
        } else if (candidate.xqId && typeof renderedCommPinsByKey !== "undefined") {
          const pin = renderedCommPinsByKey.get(`${candidate.xqC || ""}:${candidate.xqId}`);
          if (pin) customLbl = pin.name;
        }
        setCommuteAnchorFreeContentPt(cpt.x, cpt.y, customLbl, hitR, true);
      }
      if (candidate.mKey && typeof onTapMetroStation === "function") onTapMetroStation(candidate.mKey);
      else if (candidate.xqId && typeof onTapCommunityPin === "function") onTapCommunityPin(candidate.xqId, candidate.xqC || "");
      else if (candidate.compKey && typeof onTapResidentialCompound === "function") onTapResidentialCompound(candidate.compKey);
      else if (candidate.poiKey && typeof renderedPoisByKey !== "undefined") {
        const poi = renderedPoisByKey.get(candidate.poiKey);
        if (poi) {
          const pt = projectLonLat(poi.lon, poi.lat);
          const nr = typeof nearestRegionAtContentPt === "function" ? nearestRegionAtContentPt(pt.x, pt.y) : null;
          if (nr) selectRegion(nr.id, false);
          showToast(`${poi.name} · 已在右侧展开所属片区与小区`);
        }
      } else if (candidate.plateDistId) {
        if (candidate.isOfficial) selectRegion(candidate.plateDistId, false);
        else selectStreetPlate(candidate.plateDistId, candidate.plateIdx, false);
      } else if (candidate.id) selectRegion(candidate.id, false);
    }
  }
}

regionEls.forEach(bindRegionElement);
if (streetZoneLayer) {
  streetZoneLayer.addEventListener("mousemove", event => {
    if (isMicroInteractionActive()) return;
    const zone = event.target.closest ? event.target.closest(".streetZone") : null;
    if (!zone) return;
    const r = placeById.get(zone.dataset.distId);
    if (!r) return;
    const pIdx = Number(zone.dataset.plateIdx);
    const zD = zone.getAttribute("d") || "";
    scheduleHoverRender(event, () => {
      if (isMicroInteractionActive()) return;
      if (state.scale < 36) setHoverHighlight(r);
      else setHoverHighlight(null);
      setSubHoverHighlight(zD, `dclip-${r.id}`, "zone");
      showRichStreetTooltip(event, r, pIdx, svgToContent(clientToSvg(event.clientX, event.clientY)), false);
    });
  });
  streetZoneLayer.addEventListener("mouseleave", () => {
    setHoverHighlight(null);
    setSubHoverHighlight("", "");
    hideTip();
  });
}
if (streetPlateLayer) {
  streetPlateLayer.addEventListener("mousemove", event => {
    const node = event.target.closest ? event.target.closest(".plateNode") : null;
    if (!node || !streetPlatesCache) return;
    const r = placeById.get(node.dataset.distId);
    const pIdx = Number(node.dataset.plateIdx);
    if (!r) return;
    scheduleHoverRender(event, () => {
      setHoverHighlight(null);
      const subInfo = getDistrictSubItems(r);
      const cells = subInfo ? computeStreetSeedsForDistrict(r, subInfo) : null;
      if (state.scale < 68 && !isMicroInteractionActive() && cells?.[pIdx]?.d) {
        setSubHoverHighlight(cells[pIdx].d, `dclip-${r.id}`, "zone");
      } else {
        setSubHoverHighlight("", "");
      }
      showRichStreetTooltip(event, r, pIdx, cells?.[pIdx] ? { x: cells[pIdx].lx, y: cells[pIdx].ly } : null, true);
    });
  });
  streetPlateLayer.addEventListener("mouseleave", () => {
    setSubHoverHighlight("", "");
    hideTip();
  });
}
svg.addEventListener("mousemove", event => {
  if (commuteActive && commuteAnchor && !dragging) {
    renderCommuteOverlay(svgToContent(clientToSvg(event.clientX, event.clientY)));
  }
});
svg.addEventListener("mouseleave", () => { if (commuteActive) renderCommuteOverlay(null); });
svg.addEventListener("wheel", event => { event.preventDefault(); cancelMoveAnimation(); invalidateViewMetrics(); hideTip(); setHoverHighlight(null); zoom(event.deltaY < 0 ? 1.18 : 0.85, event.clientX, event.clientY); }, { passive: false });
svg.addEventListener("dblclick", event => { event.preventDefault(); cancelMoveAnimation(); invalidateViewMetrics(); hideTip(); setHoverHighlight(null); zoom(1.65, event.clientX, event.clientY); });
svg.addEventListener("pointerdown", event => {
  lastPointerType = event.pointerType || "mouse";
  if (event.pointerType === "mouse" && event.button !== 0) return;
  event.preventDefault(); cancelMoveAnimation(); invalidateViewMetrics(); hideTip();
  if (svg.setPointerCapture) svg.setPointerCapture(event.pointerId);
  const originPin = event.target.closest ? event.target.closest(".commuteOriginPin") : null;
  if (originPin && commuteActive && commuteAnchor) {
    draggingCommutePin = true;
    dragging = false;
    tapCandidate = null;
    activePointers.set(event.pointerId, { clientX: event.clientX, clientY: event.clientY });
    svg.classList.add("draggingPin");
    return;
  }
  setMoving(true);
  const metroNode = event.target.closest ? event.target.closest(".metroStNode") : null;
  const xqPin = !metroNode && event.target.closest ? event.target.closest(".xqPinNode") : null;
  const poiNode = !metroNode && !xqPin && event.target.closest ? event.target.closest(".microPoiNode") : null;
  const plateNode = !metroNode && !xqPin && !poiNode && event.target.closest ? event.target.closest(".plateNode") : null;
  const resComp = !metroNode && !xqPin && !poiNode && !plateNode && event.target.closest ? event.target.closest(".resCompound") : null;
  const stZone = !metroNode && !xqPin && !poiNode && !plateNode && !resComp && event.target.closest ? event.target.closest(".streetZone") : null;
  const target = !metroNode && !xqPin && !poiNode && !plateNode && !resComp && !stZone && event.target.closest ? event.target.closest(".region") : null;
  tapCandidate = metroNode
    ? { mKey: metroNode.dataset.mkey, pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, moved: false }
    : xqPin
    ? { xqId: xqPin.dataset.xqid, xqC: xqPin.dataset.xqc || "", pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, moved: false }
    : poiNode
      ? { poiKey: poiNode.dataset.poikey, pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, moved: false }
      : plateNode
        ? { plateDistId: plateNode.dataset.distId, plateIdx: Number(plateNode.dataset.plateIdx), isOfficial: plateNode.dataset.official === "1", pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, moved: false }
        : resComp
          ? { compKey: resComp.dataset.compkey, pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, moved: false }
          : stZone
            ? { plateDistId: stZone.dataset.distId, plateIdx: Number(stZone.dataset.plateIdx), isOfficial: stZone.dataset.official === "1", pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, moved: false }
            : target
              ? { id: target.id, pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, moved: false }
              : (commuteActive && typeof commuteFreeClick !== "undefined" && commuteFreeClick
                  ? { freeClickOnly: true, pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, moved: false }
                  : null);
  activePointers.set(event.pointerId, { clientX: event.clientX, clientY: event.clientY });
  if (activePointers.size >= 2) { dragging = false; beginPinch(); }
  else { dragging = true; last = { clientX: event.clientX, clientY: event.clientY }; }
  svg.classList.add("dragging");
});
window.addEventListener("pointermove", event => {
  if (event.pointerType) lastPointerType = event.pointerType;
  if (activePointers.has(event.pointerId)) activePointers.set(event.pointerId, { clientX: event.clientX, clientY: event.clientY });
  if (typeof draggingCommutePin !== "undefined" && draggingCommutePin && commuteActive) {
    event.preventDefault();
    const cpt = svgToContent(clientToSvg(event.clientX, event.clientY));
    setCommuteAnchorFreeContentPt(cpt.x, cpt.y, "", null, false);
    return;
  }
  if (tapCandidate && tapCandidate.pointerId === event.pointerId && Math.hypot(event.clientX - tapCandidate.clientX, event.clientY - tapCandidate.clientY) > 7) tapCandidate.moved = true;
  if (activePointers.size >= 2) {
    event.preventDefault(); tapCandidate = null;
    const points = [...activePointers.values()], center = pointerMidpoint(points[0], points[1]), anchor = clientToSvg(center.clientX, center.clientY);
    if (!pinch) beginPinch();
    const nextScale = Math.max(minScale, Math.min(maxScale, (pinch.scale * pointerDistance(points[0], points[1])) / pinch.distance));
    state.x = anchor.x - pinch.content.x * nextScale; state.y = anchor.y - pinch.content.y * nextScale; state.scale = nextScale;
    scheduleTransform({ deferHeavy: true }); queueViewportSettle(115);
    return;
  }
  if (!dragging) return;
  event.preventDefault();
  const delta = clientDeltaToSvg(event.clientX - last.clientX, event.clientY - last.clientY);
  state.x += delta.x; state.y += delta.y;
  last = { clientX: event.clientX, clientY: event.clientY };
  scheduleTransform({ deferHeavy: true }); queueViewportSettle();
});
window.addEventListener("pointerup", endPointer);
window.addEventListener("pointercancel", endPointer);
window.addEventListener("scroll", invalidateViewMetrics, { passive: true });
window.addEventListener("resize", () => { invalidateViewMetrics(); scheduleTransform({ forceLabels: true, immediateTiles: true }); });
if (typeof ResizeObserver !== "undefined" && mapShell) {
  let roTimer = 0;
  new ResizeObserver(() => {
    invalidateViewMetrics();
    if (roTimer) clearTimeout(roTimer);
    roTimer = setTimeout(() => {
      roTimer = 0;
      invalidateViewMetrics();
      scheduleTransform({ forceLabels: true, immediateTiles: true });
    }, 60);
  }).observe(mapShell);
}

// UI Control Bindings
document.getElementById("zoomIn").onclick = () => { cancelMoveAnimation(); zoom(1.28); };
document.getElementById("zoomOut").onclick = () => { cancelMoveAnimation(); zoom(0.78); };
resetButton.onclick = () => {
  cancelMoveAnimation();
  scsFocused = false;
  document.querySelectorAll(".presetButton").forEach(b => b.classList.toggle("active", b.dataset.preset === "national"));
  focusLonLat(initialCenter[0], initialCenter[1], initialScale, true);
};
toggleLabelsButton.onclick = () => {
  labelsVisible = !labelsVisible;
  syncLabelPanelDOM();
  scheduleLabelRefreshOnly();
  showToast(labelsVisible ? "已开启全图文字标注" : "已隐藏全图文字标注");
};
if (toggleFineModeButton) {
  toggleFineModeButton.onclick = () => {
    fineModeEnabled = !fineModeEnabled;
    toggleFineModeButton.classList.toggle("active", fineModeEnabled);
    showToast(fineModeEnabled ? "已开启区县及街道板块细化下钻" : "已切换为纯城市汇总边界视图");
    applyTransform({ forceLabels: true });
  };
}
toggleTilesButton.onclick = () => {
  tilesVisible = !tilesVisible;
  toggleTilesButton.classList.toggle("active", tilesVisible);
  mapShell.classList.toggle("mapTilesOn", tilesVisible);
  updateEffectiveLayerOpacities();
  requestTileUpdate(true);
};
if (bgFocusBtn) {
  bgFocusBtn.onclick = () => {
    const next = regionBgMode === "auto" ? "micro" : regionBgMode === "micro" ? "macro" : "auto";
    setRegionBgMode(next);
  };
}
if (bgModeAutoBtn) bgModeAutoBtn.onclick = () => setRegionBgMode("auto");
if (bgModeMicroBtn) bgModeMicroBtn.onclick = () => setRegionBgMode("micro");
if (bgModeMacroBtn) bgModeMacroBtn.onclick = () => setRegionBgMode("macro");
if (tileStyleCleanBtn) tileStyleCleanBtn.onclick = () => setBaseTileStyle("clean");
if (tileStyleAmapBtn) tileStyleAmapBtn.onclick = () => setBaseTileStyle("amap");
if (toggleMetroButton) {
  toggleMetroButton.onclick = () => {
    if (typeof metroVisible !== "undefined") {
      metroVisible = !metroVisible;
      toggleMetroButton.classList.toggle("active", metroVisible);
      showToast(metroVisible ? "已开启全国 58 城地铁线路网（放大至区县自动展开）" : "已隐藏地铁线路与站点图层");
      applyTransform({ forceLabels: true });
    }
  };
}
if (scaleModeAutoBtn) scaleModeAutoBtn.onclick = () => setColorScaleMode("auto");
if (scaleModeGlobalBtn) scaleModeGlobalBtn.onclick = () => setColorScaleMode("global");
if (scaleModeViewportBtn) scaleModeViewportBtn.onclick = () => setColorScaleMode("viewport");
if (toggleRangeDimBtn) {
  toggleRangeDimBtn.onclick = () => {
    rangeFilterDim = !rangeFilterDim;
    if (rangeFilterDim && (!dynamicColorCfg || colorScaleMode === "global")) {
      const base = baseColorConfig();
      const lo = sliderPosToMetricVal(Number(rangeMinSlider?.value || 0), base);
      const hi = sliderPosToMetricVal(Number(rangeMaxSlider?.value || 1000), base);
      const sortedS = collectVisibleMetricSamples().sort((a, b) => a - b);
      colorScaleMode = "custom";
      dynamicColorCfg = buildCustomColorConfig(base, lo, hi, sortedS, 0.45);
      dynamicColorCfg._baseRef = base;
    }
    syncDualSliderDom();
    currentFilteredList(search.value);
    showToast(rangeFilterDim ? "已开启「超界置灰」· 仅高亮双滑块区间内的片区与小区" : "已关闭超界置灰（纯色阶拉伸对比）");
  };
}

function handleDualRangeInput(which) {
  if (!rangeMinSlider || !rangeMaxSlider) return;
  let pMin = Number(rangeMinSlider.value), pMax = Number(rangeMaxSlider.value);
  if (pMax - pMin < 24) {
    if (which === "min") { pMin = Math.max(0, pMax - 24); rangeMinSlider.value = String(pMin); }
    else { pMax = Math.min(1000, pMin + 24); rangeMaxSlider.value = String(pMax); }
  }
  const base = baseColorConfig();
  const lo = sliderPosToMetricVal(pMin, base);
  const hi = sliderPosToMetricVal(pMax, base);
  const nowTs = Date.now();
  if (!dragSampleCache || nowTs - dragSampleTs > 450) {
    dragSampleCache = collectVisibleMetricSamples().sort((a, b) => a - b);
    dragSampleTs = nowTs;
  }
  colorScaleMode = "custom";
  activeBin = -1;
  lastAutoScaleRange = null;
  dynamicColorCfg = buildCustomColorConfig(base, lo, hi, dragSampleCache, 0.45);
  dynamicColorCfg._baseRef = base;
  customRangeLow = dynamicColorCfg.rangeLow;
  customRangeHigh = dynamicColorCfg.rangeHigh;
  dualTrackFill.style.left = (pMin / 10).toFixed(1) + "%";
  dualTrackFill.style.right = (100 - pMax / 10).toFixed(1) + "%";
  if (rangeMinValEl) rangeMinValEl.textContent = fmtScaleTick(dynamicColorCfg.rangeLow, true);
  if (rangeMaxValEl) rangeMaxValEl.textContent = fmtScaleTick(dynamicColorCfg.rangeHigh, true);
  if (scaleModeAutoBtn) scaleModeAutoBtn.classList.remove("active");
  if (scaleModeGlobalBtn) scaleModeGlobalBtn.classList.remove("active");
  if (scaleModeViewportBtn) scaleModeViewportBtn.classList.remove("active");
  renderCustomScaleTip();
  if (scaleDragRaf) return;
  scaleDragRaf = requestAnimationFrame(() => {
    scaleDragRaf = 0;
    fastRecolorVisibleMap();
  });
}
if (rangeMinSlider && rangeMaxSlider) {
  rangeMinSlider.addEventListener("input", () => handleDualRangeInput("min"));
  rangeMaxSlider.addEventListener("input", () => handleDualRangeInput("max"));
  rangeMinSlider.addEventListener("change", () => { if (rangeFilterDim) renderRows(search.value); });
  rangeMaxSlider.addEventListener("change", () => { if (rangeFilterDim) renderRows(search.value); });
}

const displayPopover = document.getElementById("displayPopover"), budgetPopover = document.getElementById("budgetPopover");
function closeAllPopovers(except = null) {
  [
    [displayPopover, document.getElementById("toggleDisplay")],
    [labelPopover, toggleLabelPanelBtn],
    [budgetPopover, document.getElementById("toggleBudget")],
    [radiusPopover, toggleRadiusButton],
  ].forEach(([panel, btn]) => {
    if (!panel || panel === except) return;
    panel.classList.remove("open");
    if (btn && (panel === displayPopover || panel === labelPopover)) btn.classList.remove("active");
  });
}

if (toggleLabelPanelBtn && labelPopover) {
  toggleLabelPanelBtn.onclick = () => {
    closeAllPopovers(labelPopover);
    labelPopover.classList.toggle("open");
    toggleLabelPanelBtn.classList.toggle("active", labelPopover.classList.contains("open"));
  };
}
const openLabelFromMoreBtn = document.getElementById("openLabelPanelFromMore");
if (openLabelFromMoreBtn && labelPopover) {
  openLabelFromMoreBtn.onclick = () => {
    closeAllPopovers(labelPopover);
    labelPopover.classList.add("open");
    if (toggleLabelPanelBtn) toggleLabelPanelBtn.classList.add("active");
  };
}

document.getElementById("toggleDisplay").onclick = () => {
  closeAllPopovers(displayPopover);
  displayPopover.classList.toggle("open");
  document.getElementById("toggleDisplay").classList.toggle("active", displayPopover.classList.contains("open"));
};

const budgetTotalInput = document.getElementById("budgetTotal"), budgetAreaInput = document.getElementById("budgetArea");
const tabModeBudget = document.getElementById("tabModeBudget"), tabModeSmart = document.getElementById("tabModeSmart");
const budgetPane = document.getElementById("budgetPane"), smartPane = document.getElementById("smartPane");

function syncBudgetFilter() {
  if (smartActive && smartProfile) {
    const names = { afford: "刚需低负担友好", yield: "高租售比现金流", value: "超跌筑底性价比" };
    const matched = places.filter(r => (computeSmartScore(r, smartProfile) ?? 0) >= 66).length;
    document.getElementById("budgetSummary").innerHTML =
      `当前模型：<b>${names[smartProfile]}</b>（综合评分 ≥66 高亮），全国共匹配 <b>${fmt(matched)}</b> 个优选区域。`;
    renderRows(search.value);
    return;
  }
  const tot = Number(budgetTotalInput.value), area = Number(budgetAreaInput.value);
  document.getElementById("budgetTotalVal").textContent = tot + "万";
  document.getElementById("budgetAreaVal").textContent = area + "㎡";
  budgetMaxUnitPrice = Math.round((tot * 10000) / area);
  const matched = places.filter(r => r.price && r.price <= budgetMaxUnitPrice).length;
  document.getElementById("budgetSummary").innerHTML =
    `折合最高单价 <b>${fmt(budgetMaxUnitPrice)} 元/㎡</b>，全国当前共 <b>${fmt(matched)}</b> 个区域在预算内。`;
  if (budgetActive) renderRows(search.value);
}

if (tabModeBudget && tabModeSmart) {
  tabModeBudget.onclick = () => {
    smartActive = false; budgetActive = true;
    tabModeBudget.classList.add("active"); tabModeSmart.classList.remove("active");
    budgetPane.style.display = "flex"; smartPane.style.display = "none";
    document.getElementById("toggleBudget").classList.add("active");
    syncBudgetFilter();
  };
  tabModeSmart.onclick = () => {
    budgetActive = false; smartActive = true;
    if (!smartProfile) smartProfile = "afford";
    tabModeSmart.classList.add("active"); tabModeBudget.classList.remove("active");
    budgetPane.style.display = "none"; smartPane.style.display = "flex";
    document.querySelectorAll(".profileBtn").forEach(b => b.classList.toggle("active", b.dataset.profile === smartProfile));
    document.getElementById("toggleBudget").classList.add("active");
    syncBudgetFilter();
  };
  document.querySelectorAll(".profileBtn").forEach(btn => {
    btn.onclick = () => {
      smartProfile = btn.dataset.profile;
      smartActive = true; budgetActive = false;
      document.querySelectorAll(".profileBtn").forEach(b => b.classList.toggle("active", b === btn));
      document.getElementById("toggleBudget").classList.add("active");
      syncBudgetFilter();
    };
  });
}

document.getElementById("toggleBudget").onclick = () => {
  closeAllPopovers(budgetPopover);
  const open = budgetPopover.classList.toggle("open");
  if (open && !budgetActive && !smartActive) {
    if (smartPane && smartPane.style.display !== "none") { smartActive = true; if (!smartProfile) smartProfile = "afford"; }
    else budgetActive = true;
  }
  document.getElementById("toggleBudget").classList.toggle("active", budgetActive || smartActive);
  syncBudgetFilter();
  renderRows(search.value);
};
document.getElementById("clearBudget").onclick = () => {
  budgetActive = false; smartActive = false;
  budgetPopover.classList.remove("open");
  document.getElementById("toggleBudget").classList.remove("active");
  renderRows(search.value);
};
budgetTotalInput.oninput = () => { budgetActive = true; smartActive = false; document.getElementById("toggleBudget").classList.add("active"); syncBudgetFilter(); };
budgetAreaInput.oninput = () => { budgetActive = true; smartActive = false; document.getElementById("toggleBudget").classList.add("active"); syncBudgetFilter(); };

// Commute Radius Ring Controls
if (toggleRadiusButton && radiusPopover) {
  toggleRadiusButton.onclick = () => {
    if (commuteActive && !radiusPopover.classList.contains("open")) {
      closeAllPopovers(radiusPopover);
      radiusPopover.classList.add("open");
      return;
    }
    closeAllPopovers(radiusPopover);
    commuteActive = !commuteActive;
    toggleRadiusButton.classList.toggle("active", commuteActive);
    radiusPopover.classList.toggle("open", commuteActive);
    if (typeof window.__syncCommuteFreeCursor === "function") window.__syncCommuteFreeCursor();
    if (commuteActive) {
      if (!commuteAnchor) {
        if (state.scale >= 6.5) {
          const centerCpt = svgToContent(svgCenterPoint());
          setCommuteAnchorFreeContentPt(centerCpt.x, centerCpt.y, "", null, true);
        } else {
          const seed = (activeId && placeById.get(activeId)) || places.find(p => p.name === "南山区" || p.name.includes("深圳"));
          if (seed) setCommuteAnchorFromRegion(seed);
        }
      } else {
        renderCommuteOverlay();
        updateCommutePanel();
      }
      showToast("通勤圈已开启 · 可点击地图任意处设起点、拖拽起点图钉，放大自动细化至1km圈");
    } else {
      renderCommuteOverlay(null);
    }
  };
  document.getElementById("closeRadius").onclick = () => {
    commuteActive = false;
    toggleRadiusButton.classList.remove("active");
    radiusPopover.classList.remove("open");
    if (typeof window.__syncCommuteFreeCursor === "function") window.__syncCommuteFreeCursor();
    renderCommuteOverlay(null);
  };
}

// 12-Month Timeline Time-Machine Controls
function stopTimelinePlay() {
  if (tlTimer) { clearInterval(tlTimer); tlTimer = 0; }
  if (tlPlayIcon) tlPlayIcon.innerHTML = '<polygon points="6 4 20 12 6 20 6 4"/>';
}
function syncTimelineUI() {
  if (!tlMonths.length) return;
  tlSlider.max = String(tlMonths.length - 1);
  tlSlider.value = String(tlIndex);
  tlMonthLabel.textContent = tlMonths[tlIndex] || "--";
  tlModeBtn.textContent = tlMode === "cumChg" ? "累计涨跌%" : "当月均价";
  tlModeBtn.classList.toggle("active", tlMode === "cumChg");
  refreshLegendUI();
  recolorAndFilterAll();
}
if (toggleTimelineButton && timelineDock) {
  toggleTimelineButton.onclick = async () => {
    timelineActive = !timelineActive;
    toggleTimelineButton.classList.toggle("active", timelineActive);
    timelineDock.classList.toggle("open", timelineActive);
    if (!timelineActive) {
      stopTimelinePlay();
      refreshLegendUI();
      recolorAndFilterAll();
      return;
    }
    const tr = await ensureTrendsLoaded();
    const sampleSeries = tr["上海|上海"]?.series || tr["北京|北京"]?.series || Object.values(tr)[0]?.series || [];
    tlMonths = sampleSeries.map(s => s[0]);
    tlIndex = Math.max(0, tlMonths.length - 1);
    syncTimelineUI();
    showToast("已开启近12个月房价时光机 · 可拖动或自动播放");
  };
  tlSlider.oninput = () => {
    stopTimelinePlay();
    tlIndex = Number(tlSlider.value);
    syncTimelineUI();
  };
  tlModeBtn.onclick = () => {
    tlMode = tlMode === "price" ? "cumChg" : "price";
    activeBin = -1;
    syncTimelineUI();
  };
  tlPlayBtn.onclick = () => {
    if (tlTimer) { stopTimelinePlay(); return; }
    if (!tlMonths.length) return;
    if (tlIndex >= tlMonths.length - 1) tlIndex = 0;
    tlPlayIcon.innerHTML = '<rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/>';
    syncTimelineUI();
    tlTimer = setInterval(() => {
      if (tlIndex < tlMonths.length - 1) {
        tlIndex += 1;
        syncTimelineUI();
      } else {
        stopTimelinePlay();
      }
    }, 640);
  };
  document.getElementById("tlCloseBtn").onclick = () => {
    if (timelineActive) toggleTimelineButton.click();
  };
}

if (toggleKpiViewportBtn) {
  toggleKpiViewportBtn.onclick = () => {
    kpiViewportLinked = !kpiViewportLinked;
    updateKPIs();
    showToast(kpiViewportLinked ? "统计栏已开启随地图视野实时联动" : "统计栏已锁定全国城市基准");
  };
}

clearBinFilterBtn.onclick = () => { activeBin = -1; refreshLegendUI(); recolorAndFilterAll(); };
document.getElementById("scsInset").onclick = () => {
  scsFocused = !scsFocused;
  if (scsFocused) focusLonLat(112.5, 15.2, 2.2, true);
  else focusLonLat(initialCenter[0], initialCenter[1], initialScale, true);
};

// Metric Switcher
document.querySelectorAll(".metricTab").forEach(tab => {
  tab.onclick = () => {
    metricMode = tab.dataset.metric;
    if (metricMode === "estRent" && typeof syncEstRentMetricConfig === "function") syncEstRentMetricConfig();
    activeBin = -1;
    lastViewportRangeKey = "";
    lastAutoScaleRange = null;
    dragSampleCache = null;
    if (colorScaleMode === "custom") { colorScaleMode = "auto"; dynamicColorCfg = null; rangeFilterDim = false; }
    document.querySelectorAll(".metricTab").forEach(t => {
      const on = t === tab;
      t.classList.toggle("active", on);
      t.setAttribute("aria-selected", on ? "true" : "false");
    });
    if (colorScaleMode === "viewport" || (colorScaleMode === "auto" && state.scale >= 5.2)) updateViewportAdaptiveScale(true);
    else if (colorScaleMode === "auto") dynamicColorCfg = null;
    refreshLegendUI();
    recolorAndFilterAll();
  };
});

document.querySelectorAll(".presetButton").forEach(btn => btn.addEventListener("click", () => applyPreset(btn.dataset.preset)));
overlayOpacityInput.addEventListener("input", () => {
  overlayOpacity = Number(overlayOpacityInput.value) / 100;
  customOpacityTouched = true;
  mapShell.classList.add("customOpacityOn");
  applyOverlayOpacity();
});
labelScaleInput.addEventListener("input", () => {
  labelCfg.master = Number(labelScaleInput.value) / 100;
  applyLabelScale();
  saveLabelCfg();
  scheduleLabelRefreshOnly();
});
labelScaleInput.addEventListener("dblclick", () => {
  labelCfg.master = 1.0;
  applyLabelScale();
  saveLabelCfg();
  scheduleLabelRefreshOnly();
});
if (labelDensityInput) {
  labelDensityInput.addEventListener("input", () => {
    labelCfg.density = Number(labelDensityInput.value) / 100;
    syncLabelPanelDOM();
    saveLabelCfg();
    scheduleLabelRefreshOnly();
  });
  labelDensityInput.addEventListener("dblclick", () => {
    labelCfg.density = 1.0;
    syncLabelPanelDOM();
    saveLabelCfg();
    scheduleLabelRefreshOnly();
  });
}
document.querySelectorAll(".lblPresetBtn[data-lpreset]").forEach(btn => {
  btn.onclick = () => {
    labelCfg.master = Number(btn.dataset.lpreset) / 100;
    applyLabelScale();
    saveLabelCfg();
    scheduleLabelRefreshOnly();
  };
});
function setLabelAutoMode(mode) {
  labelCfg.autoMode = mode;
  syncLabelPanelDOM();
  saveLabelCfg();
  scheduleLabelRefreshOnly();
  const msg = mode === "smart"
    ? "缩放自适应：智能呼吸（拉远紧凑、拉近自然变大）"
    : mode === "strong"
      ? "缩放自适应：强层次对比（远近与地块大小动态幅度更大）"
      : "缩放自适应：固定尺寸（完全按手动滑块锁定屏幕大小）";
  showToast(msg);
}
if (lblAutoSmartBtn) lblAutoSmartBtn.onclick = () => setLabelAutoMode("smart");
if (lblAutoStrongBtn) lblAutoStrongBtn.onclick = () => setLabelAutoMode("strong");
if (lblAutoFixedBtn) lblAutoFixedBtn.onclick = () => setLabelAutoMode("fixed");
const resetLabelCfgBtn = document.getElementById("resetLabelCfg");
if (resetLabelCfgBtn) {
  resetLabelCfgBtn.onclick = () => {
    labelsVisible = true;
    labelCfg = { ...LABEL_CFG_DEFAULTS };
    applyLabelScale();
    saveLabelCfg();
    scheduleLabelRefreshOnly();
    showToast("已恢复全部地图标签默认尺寸与自适应模式");
  };
}
document.querySelectorAll(".lblCatRow input[data-lcat]").forEach(sl => {
  const cat = sl.dataset.lcat;
  sl.addEventListener("input", () => {
    labelCfg[cat] = Number(sl.value) / 100;
    syncLabelPanelDOM();
    saveLabelCfg();
    scheduleLabelRefreshOnly();
  });
  sl.addEventListener("dblclick", () => {
    labelCfg[cat] = 1.0;
    syncLabelPanelDOM();
    saveLabelCfg();
    scheduleLabelRefreshOnly();
  });
});
const catVisKeyMap = { region: "visRegion", street: "visStreet", comm: "visComm", metro: "visMetro", poi: "visPoi" };
document.querySelectorAll(".lblCatToggle[data-lcat]").forEach(btn => {
  const cat = btn.dataset.lcat;
  const visKey = catVisKeyMap[cat];
  btn.onclick = () => {
    if (!labelsVisible) labelsVisible = true;
    labelCfg[visKey] = !labelCfg[visKey];
    syncLabelPanelDOM();
    saveLabelCfg();
    scheduleLabelRefreshOnly();
  };
});

// Theme Toggle
function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem("atlas-theme", theme); } catch (_) {}
  document.getElementById("themeIcon").innerHTML = theme === "dark"
    ? '<circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/>'
    : '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>';
  syncTileStyleUI();
  recolorMapOnly();
  if (tilesVisible && baseTileStyle === "clean") requestTileUpdate(true);
  scheduleLabelRefreshOnly();
}
document.getElementById("toggleTheme").onclick = () => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
document.getElementById("toggleSidebar").onclick = () => {
  document.body.classList.toggle("sidebarCollapsed");
  setTimeout(() => { invalidateViewMetrics(); scheduleTransform({ forceLabels: true, immediateTiles: true }); }, 260);
};
document.getElementById("exportCsv").onclick = exportCsv;
document.getElementById("exportPng").onclick = exportMapPng;

// Sidebar Search, Scope, Sort & Compare
search.addEventListener("input", () => {
  clearTimeout(searchDebounce);
  searchDebounce = setTimeout(() => renderRows(search.value), 70);
});
searchClear.onclick = () => { search.value = ""; renderRows(""); search.focus(); };
provFilter.onchange = () => renderRows(search.value);
document.querySelectorAll(".scopePill").forEach(btn => {
  btn.onclick = () => {
    scopeMode = btn.dataset.scope;
    document.querySelectorAll(".scopePill").forEach(b => b.classList.toggle("active", b === btn));
    renderRows(search.value);
  };
});
document.querySelectorAll(".sortBar button").forEach(btn => {
  btn.onclick = () => {
    sortMode = btn.dataset.sort;
    document.querySelectorAll(".sortBar button").forEach(b => b.classList.toggle("active", b === btn));
    renderRows(search.value);
  };
});
document.getElementById("toggleCompareSheet").onclick = () => { compareOpen = !compareOpen; updateCompareUI(); };
document.getElementById("clearCompare").onclick = () => { compareIds = []; updateCompareUI(); if (activeId) renderDossier(placeById.get(activeId)); renderRows(search.value); };

// Keyboard Shortcuts
window.addEventListener("keydown", e => {
  if (e.target.matches("input, select, textarea")) {
    if (e.key === "Escape") { e.target.blur(); }
    return;
  }
  if (e.key === "/") { e.preventDefault(); search.focus(); }
  else if (e.key === "+" || e.key === "=") { cancelMoveAnimation(); zoom(1.25); }
  else if (e.key === "-") { cancelMoveAnimation(); zoom(0.8); }
  else if (e.key === "r" || e.key === "R") { resetButton.click(); }
  else if (e.key === "Escape") {
    closeAllPopovers();
    compareOpen = false; updateCompareUI();
  }
});

// Boot Sequence & URL Deep-Link Hydration
syncFavBadge();
populateProvinceSelect();
try {
  const savedTheme = localStorage.getItem("atlas-theme");
  if (savedTheme === "dark" || (!savedTheme && window.matchMedia?.("(prefers-color-scheme: dark)")?.matches)) {
    document.documentElement.dataset.theme = "dark";
  }
} catch (_) {}
setTheme(document.documentElement.dataset.theme || "light");
loadLabelCfg();
applyOverlayOpacity();
applyLabelScale();
refreshLegendUI();
renderEmptyDossier();
focusLonLat(initialCenter[0], initialCenter[1], initialScale, false);
renderRows("");
if (typeof initMatchmakerUX === "function") initMatchmakerUX();

const params = new URLSearchParams(location.search);
const urlMetric = params.get("metric");
if (urlMetric && METRIC_CONFIGS[urlMetric]) {
  document.querySelector(`.metricTab[data-metric="${urlMetric}"]`)?.click();
}
const urlPreset = params.get("view");
if (urlPreset) {
  setTimeout(() => applyPreset(urlPreset, true), 60);
} else if (params.get("lat") && params.get("lng")) {
  focusLonLat(Number(params.get("lng")), Number(params.get("lat")), Number(params.get("z") || 4.5), false);
}
const urlRegion = params.get("region");
const urlPlate = params.get("plate");
if (urlRegion) {
  const [c, n] = urlRegion.split("|");
  const selectUrlTarget = async () => {
    let found = places.find(p => (p.city === c && p.name === n) || p.name === c);
    if (!found) {
      const baseCity = regions.find(r => r.city === c || r.name === c);
      const src = baseCity ? detailSources.find(s => s.prov === baseCity.province) : null;
      if (src) {
        await loadDetailSource(src);
        found = places.find(p => (p.city === c && p.name === n) || p.name === n);
      }
    }
    if (!found) return;
    if (urlPlate) {
      await ensureStreetPlatesLoaded();
      const dp = found.sk ? streetPlatesCache?.platesByDistrict?.[found.sk] : null;
      const pIdx = dp?.plates?.findIndex(p => p.n === urlPlate) ?? -1;
      if (pIdx >= 0) { selectStreetPlate(found.id, pIdx, !params.get("lat")); return; }
    }
    selectRegion(found.id, !params.get("lat"));
  };
  setTimeout(selectUrlTarget, 120);
}
