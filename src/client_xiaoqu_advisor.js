// ============================================================================
// 4th-Tier On-Demand Community (Xiaoqu) Engine + 5D Buying Advisor + BYOK AI
// ============================================================================

const communityPinLayer = document.getElementById("communityPinLayer");
const microFootprintLayer = document.getElementById("microFootprintLayer");
const compoundLabelLayer = document.getElementById("compoundLabelLayer");
const microPoiLayer = document.getElementById("microPoiLayer");
const metroLineLayer = document.getElementById("metroLineLayer");
const metroStationLayer = document.getElementById("metroStationLayer");
const XQ_CACHE_KEY = "atlas-xq-cache-v2";
const MICRO_CACHE_KEY = "atlas-micro-v1";
const XQ_TTL_MS = 7 * 24 * 3600 * 1000;
const cityShardCache = new Map();
const cityShardLoading = new Map();
const plateCommunitiesMemory = new Map();
const microCellCache = new Map();
const microCellLoading = new Set();
const revGeoCache = new Map();
const revGeoInFlight = new Set();
const renderedCommPinsByKey = new Map();
const renderedCompoundsByKey = new Map();
const renderedPoisByKey = new Map();
const renderedMetroStationsByKey = new Map();
let metroVisible = true;
let metroNetworkCache = null;
let metroNetworkLoading = null;
let lastMetroLineKey = "";

let xqBrowserCache = { plates: {}, details: {} };
try {
  const rawXq = JSON.parse(localStorage.getItem(XQ_CACHE_KEY) || "null");
  if (rawXq && rawXq.plates && rawXq.details) xqBrowserCache = rawXq;
} catch (_) {}

try {
  const rawMicro = JSON.parse(localStorage.getItem(MICRO_CACHE_KEY) || "null");
  if (rawMicro && typeof rawMicro === "object") {
    for (const [k, v] of Object.entries(rawMicro)) {
      if (v && Date.now() - (v.ts || 0) < XQ_TTL_MS && Array.isArray(v.res) && Array.isArray(v.pois)) {
        microCellCache.set(k, v);
      }
    }
  }
} catch (_) {}

let activePlateCommunities = [];
let activePlateSlug = "";
let activePlateSourceTag = "";
let selectedCommunityDetail = null;
let selectedMicroCompound = null;
let loadingCommunityId = "";
let microAreaFetchTimer = 0;
let microHydrationTimer = 0;
let microLayerRefreshTimer = 0;
let microDetailQueueRunning = false;
const microDetailQueue = [];
const microDetailQueuedSet = new Set();
let microDetailBlockCount = 0;
let lastRevGeoNetTs = 0;
let revGeoDwellTimer = 0;
let lastRevGeoReqKey = "";
const discoveredDistrictAttempted = new Set();
const microCellCooldown = new Map();
let microGlobalPauseUntil = 0;
let microDataVersion = 1;
const livingCircleMemo = new Map();
const fangNormIndex = new Map();
const fangNormByCity = new Map();
let fangNormVersion = 1;
let lastMicroPolySig = "";
let lastMicroPolyBounds = null;
const svgTextPxCache = new Map();
let svgTextMeasureCtx = null;

function measureSvgTextPx(text, fontPx = 11, fontWeight = 750) {
  const s = String(text || "");
  if (!s) return 0;
  const key = `${fontPx}:${fontWeight}:${s}`;
  const hit = svgTextPxCache.get(key);
  if (hit !== undefined) return hit;

  let floorW = 0;
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    const code = s.charCodeAt(i);
    if (code > 255 && ch !== "·" && ch !== "・") floorW += fontPx * 1.03;
    else if (ch === " " || ch === "." || ch === "," || ch === "·" || ch === "・" || ch === "/") floorW += fontPx * 0.46;
    else if (code >= 48 && code <= 57) floorW += fontPx * 0.62;
    else floorW += fontPx * 0.68;
  }

  let canvasW = 0;
  try {
    if (!svgTextMeasureCtx && typeof document !== "undefined") {
      const c = document.createElement("canvas");
      svgTextMeasureCtx = c.getContext("2d");
    }
    if (svgTextMeasureCtx) {
      svgTextMeasureCtx.font = `${fontWeight} ${fontPx}px "PingFang SC","HarmonyOS Sans SC","Microsoft YaHei UI","Microsoft YaHei","Noto Sans CJK SC",system-ui,sans-serif`;
      canvasW = svgTextMeasureCtx.measureText(s).width * 1.04;
    }
  } catch (_) {}

  const val = Math.ceil(Math.max(floorW, canvasW));
  if (svgTextPxCache.size > 3000) svgTextPxCache.clear();
  svgTextPxCache.set(key, val);
  return val;
}

function fmtMetroStationTitle(name) {
  const s = String(name || "").trim();
  if (!s) return "";
  return s.endsWith("站") ? s : s + "站";
}

function formatSmartBadgeName(rawName, maxChars = 28, cityHint = "") {
  let s = String(rawName || "").trim();
  if (!s) return "";
  // Strip trailing redundant bilingual English translations after CJK names (e.g. HK/Macau OSM nodes)
  s = s.replace(/^([\u4e00-\u9fff0-9·・()（）\-]{2,}?)\s+[A-Za-z][A-Za-z0-9\s.,'&\-()/]{3,}$/, "$1").trim();
  // Preserve short subway exit label if present; keep short qualifiers (<=6 chars) in parentheses
  const exitM = s.match(/^([^()（）]+)[(（]([A-Z0-9]{1,3}出?口)[)）]$/i);
  if (exitM) {
    s = `${exitM[1].replace(/站$/, "")}·${exitM[2].replace(/出口/i, "口")}`;
  } else {
    s = s.replace(/[(（]([^()（）]+)[)）]/g, (full, inner) => {
      const t = inner.trim();
      if (!t || t.length > 6 || /建设|规划|未开通|暂缓|原名|曾用名|在建|待定/.test(t)) return "";
      return full;
    }).trim() || s;
  }
  // Only strip redundant macro province/city/district prefixes when names are genuinely verbose (>12 chars)
  if (s.length > 12) {
    const noProv = s.replace(/^(?:广东省|江苏省|浙江省|四川省|湖北省|湖南省|福建省|山东省|河南省|河北省|陕西省|安徽省|江西省|辽宁省|吉林省|黑龙江省|山西省|云南省|贵州省|海南省|甘肃省|青海省|广西壮族自治区|新疆维吾尔自治区|内蒙古自治区|宁夏回族自治区|西藏自治区)/, "");
    if (noProv.length >= 4) s = noProv;
  }
  if (s.length > 12) {
    const hintPrefix = cityHint ? cityHint.replace(/市$/, "") : "";
    if (hintPrefix && s.startsWith(hintPrefix + "市") && s.length - hintPrefix.length - 1 >= 4) {
      s = s.slice(hintPrefix.length + 1);
    } else {
      const noCity = s.replace(/^(?:深圳市|广州市|东莞市|佛山市|惠州市|珠海市|中山市|江门市|肇庆市|北京市|上海市|天津市|重庆市|杭州市|南京市|苏州市|成都市|武汉市|长沙市|西安市|郑州市|济南市|青岛市|宁波市|无锡市|合肥市|福州市|厦门市|沈阳市|大连市)/, "");
      if (noCity.length >= 4) s = noCity;
    }
  }
  if (s.length > 12) {
    const noDist = s.replace(/^(?:南山区|福田区|罗湖区|宝安区|龙岗区|龙华区|坪山区|光明区|盐田区|大鹏新区|天河区|海珠区|越秀区|荔湾区|白云区|番禺区|浦东新区|海淀区|朝阳区|西城区|东城区)/, "");
    if (noDist.length >= 4) s = noDist;
  }
  if (s.length > maxChars) return s.slice(0, maxChars - 1) + "…";
  return s;
}

function scheduleMicroLayerRefresh(delay = 220) {
  if (microLayerRefreshTimer) return;
  microLayerRefreshTimer = setTimeout(() => {
    microLayerRefreshTimer = 0;
    if (typeof scheduleTransform === "function") scheduleTransform({ forceLabels: true });
    if (typeof refreshOpenTooltipIfAny === "function") refreshOpenTooltipIfAny();
  }, delay);
}

function persistMicroCache() {
  try {
    const entries = [...microCellCache.entries()].sort((a, b) => (b[1].ts || 0) - (a[1].ts || 0)).slice(0, 24);
    const obj = {};
    for (const [k, v] of entries) obj[k] = v;
    localStorage.setItem(MICRO_CACHE_KEY, JSON.stringify(obj));
  } catch (_) {}
}

function persistXqBrowserCache() {
  try {
    // Keep cache compact (max 70 plates & 160 community details)
    const pKeys = Object.keys(xqBrowserCache.plates);
    if (pKeys.length > 70) delete xqBrowserCache.plates[pKeys[0]];
    const dKeys = Object.keys(xqBrowserCache.details);
    if (dKeys.length > 160) delete xqBrowserCache.details[dKeys[0]];
    localStorage.setItem(XQ_CACHE_KEY, JSON.stringify(xqBrowserCache));
  } catch (_) {}
}

function gcj02ToWgs84Client(gLon, gLat) {
  return typeof gcj02ToWgs84Coord === "function" ? gcj02ToWgs84Coord(gLon, gLat) : [gLon, gLat];
}

function stripTagsClient(s) {
  return typeof cleanText === "function" ? cleanText(s) : String(s || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function normalizeCommName(name) {
  let s = String(name || "")
    .replace(/[(（【\[][^()（）【】\[\]]*[)）】\]]/g, "")
    .replace(/[·・.\-_\s()（）【】\[\]]+/g, "")
    .replace(/Ⅱ|II/gi, "2")
    .replace(/Ⅲ|III/gi, "3")
    .replace(/Ⅳ|IV/gi, "4")
    .replace(/Ⅰ/g, "1")
    .replace(/[壹一](?=[期区号栋])/g, "1")
    .replace(/[贰二两](?=[期区号栋])/g, "2")
    .replace(/[叁三](?=[期区号栋])/g, "3")
    .replace(/[肆四](?=[期区号栋])/g, "4")
    .replace(/[伍五](?=[期区号栋])/g, "5")
    .toLowerCase()
    .trim();
  const sufRe = /(?:住宅小区|生活小区|住宅区|生活区|安置区|花园|花苑|豪园|名苑|雅苑|公馆|公寓|华府|尚府|悦府|尊府|天邸|世家|山庄|庄园|新村|家园|佳园|翠园|豪庭|华庭|雅居|名居|大厦|广场|中心|国际|小区|[1-9]期|[东南西北中abcd1-9]区)$/i;
  const trailNumRe = /([\u4e00-\u9fff])[1-5]$/;
  for (let pass = 0; pass < 3; pass += 1) {
    let next = s.replace(sufRe, "");
    if (next === s) next = s.replace(trailNumRe, "$1");
    if (next.length >= 2 && next !== s) s = next;
    else break;
  }
  return s;
}

const PREWARMED_SHARD_CODES = new Set([
  "sz", "gz", "sh", "bj", "hz", "cd", "nanjing", "suzhou", "wuhan", "cq",
  "dg", "fs", "sjz", "tj", "xian", "zz", "jn", "cs", "sy",
]);
const HAS_LOCAL_API = location.hostname === "localhost" || location.hostname === "127.0.0.1" || (!location.hostname.endsWith(".github.io") && location.protocol.startsWith("http"));

function indexShardCommunities(cityCode, shard) {
  if (!shard?.plates) return;
  const hasSp = Boolean(typeof streetPlatesCache !== "undefined" && streetPlatesCache?.platesByDistrict);
  if (shard._indexedWithSp && hasSp) return;
  const slugMeta = new Map();
  if (hasSp) {
    for (const dp of Object.values(streetPlatesCache.platesByDistrict)) {
      if (dp.code !== cityCode) continue;
      const sf = dp.scaleFactor || 1;
      if (dp.du) slugMeta.set(dp.du, { sf, plateName: dp.district || "" });
      for (let i = 0; i < (dp.plates?.length || 0); i += 1) {
        const pl = dp.plates[i];
        if (pl.u) slugMeta.set(pl.u, { sf, plateName: pl.n || "" });
      }
    }
  }
  for (const [slug, rawItems] of Object.entries(shard.plates)) {
    if (!Array.isArray(rawItems) || !rawItems.length) continue;
    const meta = slugMeta.get(slug) || { sf: 1, plateName: "" };
    const scaled = rawItems.map(it => ({
      ...it,
      p: Math.round((it.rp || it.p) * meta.sf),
      rp: meta.sf !== 1 ? (it.rp || it.p) : undefined,
    }));
    rememberPlateCommunities(slug, scaled, meta.sf, { plateName: meta.plateName });
  }
  shard._indexedWithSp = hasSp;
}

async function ensureCityShard(cityCode) {
  if (!cityCode || !PREWARMED_SHARD_CODES.has(cityCode)) return null;
  if (cityShardCache.has(cityCode)) {
    const hit = cityShardCache.get(cityCode);
    if (hit && !hit._indexedWithSp) indexShardCommunities(cityCode, hit);
    return hit;
  }
  if (cityShardLoading.has(cityCode)) return cityShardLoading.get(cityCode);
  const p = fetch(`data/communities/${cityCode}.json`)
    .then(r => (r.ok ? r.json() : null))
    .then(j => {
      cityShardCache.set(cityCode, j);
      if (j) indexShardCommunities(cityCode, j);
      return j;
    })
    .catch(() => { cityShardCache.set(cityCode, null); return null; });
  cityShardLoading.set(cityCode, p);
  return p;
}

async function fetchCorsHtml(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP_${res.status}`);
  const buf = await res.arrayBuffer();
  const head = new TextDecoder("latin1").decode(buf.slice(0, 500));
  return /charset=['"]?gb/i.test(head) ? new TextDecoder("gb18030").decode(buf) : new TextDecoder("utf-8").decode(buf);
}

// 4-Channel Hybrid Loader for Street-Plate Communities
function rememberPlateCommunities(slug, items, sf = 1, meta = {}) {
  if (!slug || !Array.isArray(items) || !items.length) return;
  const prev = plateCommunitiesMemory.get(slug) || {};
  const merged = { ...prev, ...meta, items, sf, ts: Date.now() };
  plateCommunitiesMemory.set(slug, merged);
  const slugCode = slug.split("_")[0] || "";
  let addedNew = false;
  for (let i = 0; i < items.length; i += 1) {
    const it = items[i];
    const norm = it._norm || (it._norm = normalizeCommName(it.n));
    if (norm.length >= 2) {
      const entry = { item: it, plateName: merged.plateName || "", pIdx: merged.pIdx ?? -1, sf };
      if (!fangNormIndex.has(norm)) addedNew = true;
      fangNormIndex.set(norm, entry);
      const cCode = it.c || slugCode;
      if (cCode) {
        let cityMap = fangNormByCity.get(cCode);
        if (!cityMap) { cityMap = new Map(); fangNormByCity.set(cCode, cityMap); }
        cityMap.set(norm, entry);
      }
    }
  }
  if (addedNew) fangNormVersion += 1;
}

function getKnownPlateCommunities(slug, sf = 1) {
  if (!slug) return null;
  const inMem = plateCommunitiesMemory.get(slug);
  if (inMem?.items?.length) return inMem.items;
  const cached = xqBrowserCache.plates[slug];
  if (cached?.items?.length) {
    const scaled = cached.items.map(it => ({ ...it, p: Math.round((it.rp || it.p) * (sf || 1)), rp: sf && sf !== 1 ? (it.rp || it.p) : undefined }));
    rememberPlateCommunities(slug, scaled, sf);
    return scaled;
  }
  const code = slug.split("_")[0];
  const shard = cityShardCache.get(code);
  if (shard?.plates?.[slug]?.length) {
    const scaled = shard.plates[slug].map(it => ({ ...it, p: Math.round((it.rp || it.p) * (sf || 1)), rp: sf && sf !== 1 ? (it.rp || it.p) : undefined }));
    rememberPlateCommunities(slug, scaled, sf);
    return scaled;
  }
  return null;
}

async function loadPlateCommunitiesHybrid(slug, cityCode, scaleFactor = 1, meta = {}) {
  const sf = scaleFactor || 1;
  const applyScale = items => items.map(it => ({
    ...it,
    p: Math.round((it.rp || it.p) * sf),
    rp: sf !== 1 ? (it.rp || it.p) : undefined,
  }));

  // 1. Browser 7d cache
  const mem = xqBrowserCache.plates[slug];
  if (mem && Date.now() - mem.ts < XQ_TTL_MS && mem.items?.length) {
    const out = applyScale(mem.items);
    rememberPlateCommunities(slug, out, sf, meta);
    return { items: out, sourceTag: "本地缓存" };
  }

  // 2. Pre-warmed static shard (data/communities/<city>.json)
  const code = cityCode || slug.split("_")[0];
  const shard = await ensureCityShard(code);
  if (shard?.plates?.[slug]?.length) {
    const rawItems = shard.plates[slug].map(x => ({ ...x, rp: x.rp || x.p }));
    xqBrowserCache.plates[slug] = { ts: Date.now(), items: rawItems };
    persistXqBrowserCache();
    const out = applyScale(rawItems);
    rememberPlateCommunities(slug, out, sf, meta);
    return { items: out, sourceTag: "预热分片" };
  }

  // 3. Local / Worker Proxy (/api/plate)
  if (HAS_LOCAL_API) {
    try {
      const apiRes = await fetch(`/api/plate?u=${encodeURIComponent(slug)}&sf=1`);
      if (apiRes.ok && (apiRes.headers.get("content-type") || "").includes("json")) {
        const json = await apiRes.json();
        if (json.ok && json.items?.length) {
          const rawItems = json.items.map(x => ({ ...x, rp: x.rp || x.p }));
          xqBrowserCache.plates[slug] = { ts: Date.now(), items: rawItems };
          persistXqBrowserCache();
          const out = applyScale(rawItems);
          rememberPlateCommunities(slug, out, sf, meta);
          return { items: out, sourceTag: json.cached ? "服务缓存" : "按需实时" };
        }
      }
    } catch (_) {}
  }

  // 4. Direct Browser CORS Fallback (for pure static GitHub Pages)
  try {
    const workerUrl = new URLSearchParams(location.search).get("worker");
    const target = workerUrl ? `${workerUrl.replace(/\/$/, "")}/raw/plate?u=${encodeURIComponent(slug)}` : `https://m.fang.com/fangjia/${slug}/`;
    const html = await fetchCorsHtml(target);
    let rawItems = parsePlateCommunitiesHtml(html, 1).map(x => ({ ...x, rp: x.p }));
    if (!rawItems.length && !workerUrl) {
      const cityPrefix = slug.split("_list_")[0];
      if (cityPrefix) {
        try {
          const rHtml = await fetchCorsHtml(`https://m.fang.com/fangjia/${cityPrefix}/`);
          rawItems = parsePlateCommunitiesHtml(rHtml, 1).map(x => ({ ...x, rp: x.p }));
        } catch (_) {}
        if (!rawItems.length) {
          try {
            const xHtml = await fetchCorsHtml(`https://m.fang.com/xf/${cityPrefix}/`);
            rawItems = parseXfEstatesFallbackHtml(xHtml, 1);
          } catch (_) {}
        }
      }
    }
    if (rawItems.length) {
      xqBrowserCache.plates[slug] = { ts: Date.now(), items: rawItems };
      persistXqBrowserCache();
      const out = applyScale(rawItems);
      rememberPlateCommunities(slug, out, sf, meta);
      return { items: out, sourceTag: "跨域直连" };
    }
  } catch (_) {}

  return { items: [], sourceTag: "暂无样本" };
}

// 4-Channel Hybrid Loader for Single Community Specs & Coordinates
async function loadCommunityDetailHybrid(cityCode, xqId, scaleFactor = 1, fallbackItem = null) {
  const sf = scaleFactor || 1;
  const cacheKey = `${cityCode}:${xqId}`;
  const scaleDet = d => ({
    ...d,
    name: d.name || fallbackItem?.n || "",
    price: d.rawPrice ? Math.round(d.rawPrice * sf) : (fallbackItem?.p || null),
  });

  // 1. Browser 7d cache
  const mem = xqBrowserCache.details[cacheKey];
  if (mem && Date.now() - mem.ts < XQ_TTL_MS && mem.detail) {
    return scaleDet(mem.detail);
  }

  // 2. Pre-warmed static shard
  const shard = await ensureCityShard(cityCode);
  if (shard?.details?.[xqId]) {
    xqBrowserCache.details[cacheKey] = { ts: Date.now(), detail: shard.details[xqId] };
    persistXqBrowserCache();
    return scaleDet(shard.details[xqId]);
  }

  // 3. Local / Worker Proxy (/api/community)
  if (HAS_LOCAL_API) {
    try {
      const xfFlag = fallbackItem?.isXf ? "&xf=1" : "";
      const apiRes = await fetch(`/api/community?c=${encodeURIComponent(cityCode)}&id=${encodeURIComponent(xqId)}&sf=1${xfFlag}`);
      if (apiRes.ok && (apiRes.headers.get("content-type") || "").includes("json")) {
        const json = await apiRes.json();
        if (json.ok && json.detail) {
          xqBrowserCache.details[cacheKey] = { ts: Date.now(), detail: json.detail };
          persistXqBrowserCache();
          return scaleDet(json.detail);
        }
      }
    } catch (_) {}
  }

  // 4. Direct Browser CORS Fallback
  try {
    const workerUrl = new URLSearchParams(location.search).get("worker");
    const target = workerUrl
      ? `${workerUrl.replace(/\/$/, "")}/raw/community?c=${encodeURIComponent(cityCode)}&id=${encodeURIComponent(xqId)}`
      : (fallbackItem?.isXf ? `https://m.fang.com/xf/${cityCode}/${xqId}.html` : `https://m.fang.com/xiaoqu/${cityCode}/${xqId}.html`);
    const html = await fetchCorsHtml(target);
    const det = parseCommunityDetailHtml(html, cityCode, xqId, 1);
    xqBrowserCache.details[cacheKey] = { ts: Date.now(), detail: det };
    persistXqBrowserCache();
    return scaleDet(det);
  } catch (_) {}

  return fallbackItem ? { id: xqId, c: cityCode, name: fallbackItem.n, price: fallbackItem.p, mom: fallbackItem.m } : null;
}

// ============================================================================
// High-Zoom Micro-Area Engine (OSM Residential Compounds + 15-Min Living Circle + Cursor RevGeo)
// ============================================================================

const MICRO_POI_STYLE = {
  rail: {
    icon: "铁",
    label: "高铁/火车站",
    color: "#be123c",
    inkLight: "#9f1239",
    inkDark: "#fda4af",
    minScale: 15,
    svg: '<path d="M-2.9-3.2h5.8c.7 0 1.2.5 1.2 1.2v3.3c0 .7-.5 1.2-1.2 1.2h-5.8c-.7 0-1.2-.5-1.2-1.2V-2c0-.7.5-1.2 1.2-1.2zm.3 1.2v1.6h5.2V-2h-5.2zm-.2 2.9a.7.7 0 1 0 0 1.4.7.7 0 0 0 0-1.4zm5.6 0a.7.7 0 1 0 0 1.4.7.7 0 0 0 0-1.4zM-2 2.7l-1 1.2h1l.7-.8h2.6l.7.8h1l-1-1.2" fill="#fff"/>',
  },
  subway: {
    icon: "轨",
    label: "地铁/车站",
    color: "#0284c7",
    inkLight: "#075985",
    inkDark: "#7dd3fc",
    minScale: 22,
    svg: '<path d="M-2.7-3h5.4c.7 0 1.2.5 1.2 1.2v3c0 .7-.5 1.2-1.2 1.2h-5.4c-.7 0-1.2-.5-1.2-1.2v-3c0-.7.5-1.2 1.2-1.2zm.3 1.2v1.6h4.8v-1.6h-4.8zm.4 3.4l-.8 1h.9l.6-.7h2.6l.6.7h.9l-.8-1" fill="#fff"/>',
  },
  exit: {
    icon: "口",
    label: "地铁出入口",
    color: "#0369a1",
    inkLight: "#0369a1",
    inkDark: "#7dd3fc",
    minScale: 52,
    svg: '<path d="M-2.6-2.2h3.4v1.1h-2.3v2.2h2.3v1.1h-3.4v-4.4zm3.2.6L3.4 0 .6 1.6V.5H-1v-1h1.6v-1.1z" fill="#fff"/>',
  },
  hospital: {
    icon: "医",
    label: "医院医疗",
    color: "#dc2626",
    inkLight: "#991b1b",
    inkDark: "#fca5a5",
    minScale: 26,
    svg: '<path d="M-1.1-3.3h2.2v2.2h2.2v2.2H1.1v2.2h-2.2V1.1h-2.2v-2.2h2.2z" fill="#fff"/>',
  },
  school: {
    icon: "校",
    label: "学校教育",
    color: "#7c3aed",
    inkLight: "#5b21b6",
    inkDark: "#ddd6fe",
    minScale: 30,
    svg: '<path d="M0-3.1L-4-1 0 1.1 4-1 0-3.1zm-2.4 2.7v1.8c0 .6 1.1 1.2 2.4 1.2s2.4-.6 2.4-1.2v-1.8L0 1.9-2.4-.4z" fill="#fff"/>',
  },
  shop: {
    icon: "商",
    label: "商超菜场",
    color: "#d97706",
    inkLight: "#92400e",
    inkDark: "#fde68a",
    minScale: 30,
    svg: '<path d="M-2.8-1.3h5.6l.5 4.4h-6.6l.5-4.4zm1.3 0v-.8a1.5 1.5 0 0 1 3 0v.8h-.8v-.8a.7.7 0 0 0-1.4 0v.8h-.8z" fill="#fff"/>',
  },
  park: {
    icon: "园",
    label: "公园绿地",
    color: "#059669",
    inkLight: "#065f46",
    inkDark: "#6ee7b7",
    minScale: 32,
    svg: '<path d="M0-3.6L-3 0h1.3L-3.4 2.3h2.7v1.3h1.4V2.3h2.7L1.7 0H3z" fill="#fff"/>',
  },
};

async function fetchMicroCellData(s, w, n, e) {
  const key = `${s.toFixed(3)}:${w.toFixed(3)}:${n.toFixed(3)}:${e.toFixed(3)}`;
  const cached = microCellCache.get(key);
  if (cached && Date.now() - cached.ts < XQ_TTL_MS) return cached;
  if (microCellLoading.has(key)) return null;
  const cd = microCellCooldown.get(key) || 0;
  if (Date.now() < cd || Date.now() < microGlobalPauseUntil) return null;
  microCellLoading.add(key);

  try {
    if (HAS_LOCAL_API) {
      try {
        const apiRes = await fetch(`/api/microarea?s=${s.toFixed(4)}&w=${w.toFixed(4)}&n=${n.toFixed(4)}&e=${e.toFixed(4)}`);
        if (apiRes.ok && (apiRes.headers.get("content-type") || "").includes("json")) {
          const json = await apiRes.json();
          if (json.ok && Array.isArray(json.res) && Array.isArray(json.pois)) {
            const payload = { ts: Date.now(), res: json.res, pois: json.pois };
            microCellCache.set(key, payload);
            microDataVersion += 1;
            persistMicroCache();
            return payload;
          }
          // Server explicitly returned transient/cooldown: back off cleanly instead of double-hammering Overpass from browser
          microCellCooldown.set(key, Date.now() + 90000);
          return null;
        }
      } catch (_) {}
    }

    // Browser CORS Overpass fallback (for GitHub Pages pure static mode)
    const q = `[out:json][timeout:6];
      way["landuse"="residential"]["name"](${s.toFixed(4)},${w.toFixed(4)},${n.toFixed(4)},${e.toFixed(4)})->.res;
      .res out body geom qt 90;
      (
        node["place"~"suburb|town|village|quarter|neighbourhood"]["name"](${s.toFixed(4)},${w.toFixed(4)},${n.toFixed(4)},${e.toFixed(4)});
        node["station"="subway"]["name"](${s.toFixed(4)},${w.toFixed(4)},${n.toFixed(4)},${e.toFixed(4)});
        node["railway"~"station|subway_entrance"]["name"](${s.toFixed(4)},${w.toFixed(4)},${n.toFixed(4)},${e.toFixed(4)});
        nwr["amenity"~"school|kindergarten|hospital|clinic|marketplace"]["name"](${s.toFixed(4)},${w.toFixed(4)},${n.toFixed(4)},${e.toFixed(4)});
        nwr["shop"~"mall|supermarket|department_store"]["name"](${s.toFixed(4)},${w.toFixed(4)},${n.toFixed(4)},${e.toFixed(4)});
        nwr["leisure"="park"]["name"](${s.toFixed(4)},${w.toFixed(4)},${n.toFixed(4)},${e.toFixed(4)});
      )->.pois;
      .pois out center qt 125;`;
    const endpoints = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];
    for (const ep of endpoints) {
      const ctrl = new AbortController();
      const tm = setTimeout(() => ctrl.abort(), 7000);
      try {
        const res = await fetch(ep, {
          method: "POST",
          body: "data=" + encodeURIComponent(q),
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          signal: ctrl.signal,
        });
        clearTimeout(tm);
        if (res.status === 429) {
          microGlobalPauseUntil = Date.now() + 18000;
          continue;
        }
        if (!res.ok) continue;
        const raw = await res.json();
        const resList = [], poiList = [], seenRes = new Set(), seenPoi = new Set();
        for (const el of raw.elements || []) {
          const name = String(el.tags?.name || "").trim();
          if (!name) continue;
          if (el.tags?.landuse === "residential" && Array.isArray(el.geometry) && el.geometry.length >= 3) {
            const pts = [];
            let sLon = 0, sLat = 0;
            const step = el.geometry.length > 26 ? Math.ceil(el.geometry.length / 26) : 1;
            for (let i = 0; i < el.geometry.length; i += step) {
              const g = el.geometry[i];
              if (!Number.isFinite(g.lon) || !Number.isFinite(g.lat)) continue;
              const [gLon, gLat] = wgs84ToGcj02Coord(g.lon, g.lat);
              pts.push([gLon, gLat]); sLon += gLon; sLat += gLat;
            }
            if (pts.length >= 3) {
              const cLon = Number((sLon / pts.length).toFixed(6)), cLat = Number((sLat / pts.length).toFixed(6));
              const rk = `${name}:${cLon.toFixed(3)}:${cLat.toFixed(3)}`;
              if (!seenRes.has(rk)) { seenRes.add(rk); resList.push({ name, pts, center: [cLon, cLat] }); }
            }
            continue;
          }
          const kind = classifyMicroPoiTags(el.tags);
          if (!kind) continue;
          const pLat = Number(el.lat ?? el.center?.lat), pLon = Number(el.lon ?? el.center?.lon);
          if (!Number.isFinite(pLon) || !Number.isFinite(pLat)) continue;
          const [gLon, gLat] = wgs84ToGcj02Coord(pLon, pLat);
          const pk = `${kind}:${name}:${gLon.toFixed(3)}:${gLat.toFixed(3)}`;
          if (seenPoi.has(pk)) continue;
          seenPoi.add(pk);
          poiList.push({ kind, name, lon: gLon, lat: gLat });
        }
        const payload = { ts: Date.now(), res: resList, pois: poiList };
        microCellCache.set(key, payload);
        microDataVersion += 1;
        persistMicroCache();
        return payload;
      } catch (_) {
        clearTimeout(tm);
      }
    }
    microCellCooldown.set(key, Date.now() + 90000);
    microGlobalPauseUntil = Math.max(microGlobalPauseUntil, Date.now() + 15000);
  } finally {
    microCellLoading.delete(key);
  }
  return null;
}

function microCellKeyForGcj(gLon, gLat) {
  const step = 0.03;
  const [wLon, wLat] = gcj02ToWgs84Client(gLon, gLat);
  const s = Math.floor(wLat / step) * step, w = Math.floor(wLon / step) * step;
  return `${s.toFixed(3)}:${w.toFixed(3)}:${(s + step).toFixed(3)}:${(w + step).toFixed(3)}`;
}

function ensureViewportMicroArea(forceGcjLon = null, forceGcjLat = null) {
  if (!fineModeEnabled && forceGcjLon === null) return;
  const minMicroScale = (typeof regionBgMode !== "undefined" && regionBgMode === "micro") ? 16 : 24;
  if (forceGcjLon === null && state.scale < minMicroScale) return;
  const step = 0.03;
  const targets = [];

  if (Number.isFinite(forceGcjLon) && Number.isFinite(forceGcjLat)) {
    const [wLon, wLat] = gcj02ToWgs84Client(forceGcjLon, forceGcjLat);
    const s = Math.floor(wLat / step) * step, w = Math.floor(wLon / step) * step;
    targets.push({ s, w, n: s + step, e: w + step, d: 0 });
    // Include adjacent cell if the target point is near a 0.03deg cell border (within ~1.2km)
    if (wLat - s < 0.011) targets.push({ s: s - step, w, n: s, e: w + step, d: 0.5 });
    else if (s + step - wLat < 0.011) targets.push({ s: s + step, w, n: s + 2 * step, e: w + step, d: 0.5 });
    if (wLon - w < 0.011) targets.push({ s, w: w - step, n: s + step, e: w, d: 0.6 });
    else if (w + step - wLon < 0.011) targets.push({ s, w: w + step, n: s + step, e: w + 2 * step, d: 0.6 });
  } else {
    const vb = visibleContentBounds();
    const cPt = svgToContent(svgCenterPoint());
    const [cLon, cLat] = gcj02ToWgs84Client(...svgToLonLat(cPt.x, cPt.y));
    const nw = gcj02ToWgs84Client(...svgToLonLat(vb.minX, vb.minY));
    const se = gcj02ToWgs84Client(...svgToLonLat(vb.maxX, vb.maxY));
    const minLat = Math.min(nw[1], se[1]), maxLat = Math.max(nw[1], se[1]);
    const minLon = Math.min(nw[0], se[0]), maxLon = Math.max(nw[0], se[0]);
    const s0 = Math.floor(minLat / step) * step, s1 = Math.floor(maxLat / step) * step;
    const w0 = Math.floor(minLon / step) * step, w1 = Math.floor(maxLon / step) * step;
    for (let s = s0; s <= s1 + 1e-6; s += step) {
      for (let w = w0; w <= w1 + 1e-6; w += step) {
        const d = Math.hypot((w + step / 2) - cLon, (s + step / 2) - cLat);
        targets.push({ s, w, n: s + step, e: w + step, d });
      }
    }
    targets.sort((a, b) => a.d - b.d);
  }

  const pendingTargets = targets.filter(t => {
    const k = `${t.s.toFixed(3)}:${t.w.toFixed(3)}:${t.n.toFixed(3)}:${t.e.toFixed(3)}`;
    if (microCellCache.has(k) || microCellLoading.has(k)) return false;
    return Date.now() >= (microCellCooldown.get(k) || 0);
  }).slice(0, 2);
  if (!pendingTargets.length || Date.now() < microGlobalPauseUntil) return;

  // Polite serialized fetch (1 cell at a time) so Overpass never hits IP slot 429
  (async () => {
    let anyFetched = false;
    for (let i = 0; i < pendingTargets.length; i += 1) {
      const t = pendingTargets[i];
      if (i > 0) await new Promise(r => setTimeout(r, 240));
      const res = await fetchMicroCellData(t.s, t.w, t.n, t.e);
      if (res) anyFetched = true;
    }
    if (!anyFetched) return;
    if (typeof invalidateStreetSeedsForVisible === "function") invalidateStreetSeedsForVisible();
    scheduleMicroLayerRefresh(60);
    if (activeId && (selectedCommunityDetail || selectedMicroCompound)) {
      const r = placeById.get(activeId);
      const dp = r?.sk ? streetPlatesCache?.platesByDistrict?.[r.sk] : null;
      if (r) renderXqSubPanel(r, dp);
    }
  })();
}

function scheduleViewportMicroArea() {
  if (microAreaFetchTimer) clearTimeout(microAreaFetchTimer);
  const minMicroScale = (typeof regionBgMode !== "undefined" && regionBgMode === "micro") ? 16 : 24;
  if (!fineModeEnabled || state.scale < minMicroScale) return;
  microAreaFetchTimer = setTimeout(() => {
    microAreaFetchTimer = 0;
    ensureViewportMicroArea();
  }, 420);
}

function queryNearbyLivingCircle(gLon, gLat, radiusKm = 1.2) {
  const empty = { hasData: false, subway: [], school: [], hospital: [], shop: [], park: [] };
  if (!Number.isFinite(gLon) || !Number.isFinite(gLat) || (!microCellCache.size && !metroNetworkCache)) return empty;
  const memoKey = `${Math.round(gLon * 500)}:${Math.round(gLat * 500)}:${radiusKm}:${microDataVersion}`;
  const memoHit = livingCircleMemo.get(memoKey);
  if (memoHit) return memoHit;

  const out = { hasData: false, subway: [], school: [], hospital: [], shop: [], park: [] };
  const seen = { subway: new Set(), school: new Set(), hospital: new Set(), shop: new Set(), park: new Set() };

  // 1. Official 58-city metro stations first (instant, line-numbered, zero Overpass latency)
  if (metroNetworkCache?.cities?.length) {
    const maxR = Math.max(1.5, radiusKm);
    for (let ci = 0; ci < metroNetworkCache.cities.length; ci += 1) {
      const city = metroNetworkCache.cities[ci];
      const bb = city.bbox;
      if (!bb || gLon < bb[0] || gLon > bb[2] || gLat < bb[1] || gLat > bb[3]) continue;
      for (let si = 0; si < city.stations.length; si += 1) {
        const st = city.stations[si];
        if (Math.abs(st.p[1] - gLat) > 0.025 || Math.abs(st.p[0] - gLon) > 0.030) continue;
        const dKm = haversineKm(gLon, gLat, st.p[0], st.p[1]);
        if (dKm <= maxR) {
          out.hasData = true;
          if (seen.subway.has(st.n)) continue;
          seen.subway.add(st.n);
          const lineTag = st.ls.slice(0, 2).map(li => city.lines[li]?.b).filter(Boolean).join("/");
          const disp = lineTag ? `${st.n}(${lineTag}号线)` : st.n;
          out.subway.push({ name: st.n, shortName: disp, distM: Math.round(dKm * 1000), color: city.lines[st.ls[0]]?.cl || "#0284c7" });
        }
      }
    }
  }

  // 2. Micro-area Overpass POIs (schools, hospitals, shops, parks, rail stations & fallback subways)
  for (const cell of microCellCache.values()) {
    if (!cell?.pois?.length) continue;
    for (let i = 0; i < cell.pois.length; i += 1) {
      const p = cell.pois[i];
      const bucket = p.kind === "rail" ? "subway" : p.kind;
      if (!out[bucket]) continue;
      if (Math.abs(p.lat - gLat) > 0.025 || Math.abs(p.lon - gLon) > 0.030) continue;
      const dKm = haversineKm(gLon, gLat, p.lon, p.lat);
      const maxR = bucket === "subway" ? Math.max(1.5, radiusKm) : radiusKm;
      if (dKm <= maxR) {
        out.hasData = true;
        const cleanN = p._short || (p._short = formatSmartBadgeName(p.name, 24));
        if (seen[bucket].has(cleanN)) continue;
        seen[bucket].add(cleanN);
        out[bucket].push({ name: p.name, shortName: p.kind === "rail" ? `${cleanN}[铁路]` : cleanN, distM: Math.round(dKm * 1000) });
      }
    }
  }
  for (const k of ["subway", "school", "hospital", "shop", "park"]) {
    out[k].sort((a, b) => a.distM - b.distM);
  }
  if (livingCircleMemo.size > 400) livingCircleMemo.clear();
  livingCircleMemo.set(memoKey, out);
  return out;
}

function formatLivingCircleSnippet(lc, maxCats = 4) {
  if (!lc || !lc.hasData) return "";
  const fmtD = m => (m >= 1000 ? `${(m / 1000).toFixed(1)}km` : `${m}m`);
  const parts = [];
  if (lc.subway.length) parts.push(`🚇 ${lc.subway[0].shortName}(${fmtD(lc.subway[0].distM)})${lc.subway.length > 1 ? ` 等${lc.subway.length}站` : ""}`);
  if (lc.school.length) parts.push(`🏫 ${lc.school[0].shortName}(${fmtD(lc.school[0].distM)})${lc.school.length > 1 ? ` 等${lc.school.length}校` : ""}`);
  if (lc.hospital.length) parts.push(`🏥 ${lc.hospital[0].shortName}(${fmtD(lc.hospital[0].distM)})`);
  if (lc.shop.length) parts.push(`🛒 ${lc.shop[0].shortName}(${fmtD(lc.shop[0].distM)})${lc.shop.length > 1 ? ` 等${lc.shop.length}处` : ""}`);
  if (lc.park.length) parts.push(`🌳 ${lc.park[0].shortName}(${fmtD(lc.park[0].distM)})`);
  return parts.slice(0, maxCats).join(" · ");
}

function lookupRevGeoSync(gLon, gLat) {
  if (!Number.isFinite(gLon) || !Number.isFinite(gLat)) return null;
  const qLon = Math.round(gLon / 0.0018) * 0.0018;
  const qLat = Math.round(gLat / 0.0018) * 0.0018;
  return revGeoCache.get(`${qLon.toFixed(4)}:${qLat.toFixed(4)}`) || null;
}

function requestCursorRevGeo(gLon, gLat, onResolved) {
  if (!Number.isFinite(gLon) || !Number.isFinite(gLat)) return null;
  const qLon = Math.round(gLon / 0.0018) * 0.0018;
  const qLat = Math.round(gLat / 0.0018) * 0.0018;
  const key = `${qLon.toFixed(4)}:${qLat.toFixed(4)}`;
  const cached = revGeoCache.get(key);
  if (cached) return cached;
  if (state.scale < 13 || key === lastRevGeoReqKey) return null;
  lastRevGeoReqKey = key;

  if (revGeoDwellTimer) clearTimeout(revGeoDwellTimer);
  revGeoDwellTimer = setTimeout(async () => {
    revGeoDwellTimer = 0;
    if (revGeoCache.has(key) || revGeoInFlight.has(key)) return;
    const now = Date.now();
    if (!HAS_LOCAL_API && now - lastRevGeoNetTs < 1150) return;
    lastRevGeoNetTs = now;
    revGeoInFlight.add(key);
    try {
      let info = null;
      if (HAS_LOCAL_API) {
        const res = await fetch(`/api/revgeo?lon=${gLon.toFixed(5)}&lat=${gLat.toFixed(5)}`);
        if (res.ok && (res.headers.get("content-type") || "").includes("json")) {
          const j = await res.json();
          if (j.ok && j.info) info = j.info;
        }
      }
      if (!info) {
        // Use Photon reverse geocoding in browser CORS mode (returns Access-Control-Allow-Origin: *)
        const [wLon, wLat] = gcj02ToWgs84Client(gLon, gLat);
        const ctrl = new AbortController();
        const tm = setTimeout(() => ctrl.abort(), 5500);
        try {
          const pr = await fetch(`https://photon.komoot.io/reverse?lat=${wLat}&lon=${wLon}`, { signal: ctrl.signal });
          if (pr.ok) {
            const pj = await pr.json();
            const p = pj.features?.[0]?.properties || {};
            info = {
              name: String(p.name || "").trim(),
              category: String(p.osm_value || p.type || "").trim(),
              road: String(p.street || "").trim(),
              community: String(p.locality || p.quarter || "").trim(),
              street: String(p.district || p.city || "").trim(),
              postcode: String(p.postcode || "").trim(),
            };
          }
        } finally { clearTimeout(tm); }
      }
      if (info) {
        if (revGeoCache.size > 240) revGeoCache.delete(revGeoCache.keys().next().value);
        revGeoCache.set(key, info);
        if (typeof onResolved === "function") onResolved(info);
      }
    } catch (_) {
    } finally {
      revGeoInFlight.delete(key);
    }
  }, 420);
  return null;
}

// ============================================================================
// Automatic Viewport Community Hydration Queue (Zero 3-Click Barrier)
// ============================================================================

function enqueueCommunityDetailHydration(item, sf, distId, plateIdx, plateName) {
  if (!item?.c || !item?.id || microDetailBlockCount >= 3) return;
  const cacheKey = `${item.c}:${item.id}`;
  const cached = xqBrowserCache.details[cacheKey]?.detail || cityShardCache.get(item.c)?.details?.[item.id];
  if (cached && cached.lng && cached.lat && (cached.schemaV || 0) >= 2) return;
  if (microDetailQueuedSet.has(cacheKey)) return;
  microDetailQueuedSet.add(cacheKey);
  microDetailQueue.push({ item, sf: sf || 1, distId, plateIdx, plateName, cacheKey });
  drainMicroDetailQueue();
}

function drainMicroDetailQueue() {
  if (microDetailQueueRunning || !microDetailQueue.length || microDetailBlockCount >= 3) return;
  microDetailQueueRunning = true;
  const worker = async () => {
    while (microDetailQueue.length && microDetailBlockCount < 3) {
      const task = microDetailQueue.shift();
      if (!task) break;
      try {
        const det = await loadCommunityDetailHybrid(task.item.c, task.item.id, task.sf, task.item);
        if (det?.lng && det?.lat) {
          microDetailBlockCount = 0;
          if (typeof invalidateStreetSeedsForDistrict === "function" && task.distId) {
            invalidateStreetSeedsForDistrict(task.distId);
          }
          scheduleMicroLayerRefresh(220);
        }
      } catch (_) {
        microDetailBlockCount += 1;
      }
      await new Promise(r => setTimeout(r, 180));
    }
  };
  Promise.all([worker(), worker()]).finally(() => {
    microDetailQueueRunning = false;
    if (microDetailQueue.length && microDetailBlockCount < 3) drainMicroDetailQueue();
  });
}

function scheduleViewportCommunityHydration(priorityDist = null, priorityPlateIdx = -1) {
  if (microHydrationTimer) clearTimeout(microHydrationTimer);
  if (!fineModeEnabled || state.scale < 11.5) return;
  microHydrationTimer = setTimeout(async () => {
    microHydrationTimer = 0;
    if (!fineModeEnabled || state.scale < 11.5) return;
    await ensureStreetPlatesLoaded();
    if (!streetPlatesCache) return;

    for (const [code, shard] of cityShardCache.entries()) {
      if (shard && !shard._indexedWithSp) indexShardCommunities(code, shard);
    }

    const vb = visibleContentBounds();
    const cPt = svgToContent(svgCenterPoint());
    const targetDists = [];

    if (priorityDist && priorityDist.dataLevel !== "city") {
      targetDists.push(priorityDist);
    } else if (state.scale >= 22 && typeof getDistrictGeoCache === "function" && typeof intersects === "function") {
      const cands = [];
      for (let i = 0; i < places.length; i += 1) {
        const r = places[i];
        if (r.dataLevel === "city" || !r.el || !coveredProvinces.has(r.province)) continue;
        const geo = getDistrictGeoCache(r);
        if (!geo || !intersects(vb, geo.bbox)) continue;
        cands.push({ r, d2: (r.cx - cPt.x) ** 2 + (r.cy - cPt.y) ** 2 });
      }
      cands.sort((a, b) => a.d2 - b.d2);
      for (let i = 0; i < cands.length && targetDists.length < 3; i += 1) targetDists.push(cands[i].r);
    }
    if (!targetDists.length) {
      const focusDist = typeof nearestRegionAtContentPt === "function" ? nearestRegionAtContentPt(cPt.x, cPt.y) : null;
      if (focusDist && focusDist.dataLevel !== "city") targetDists.push(focusDist);
    }
    if (!targetDists.length) return;

    const targetPlates = [];
    const seenSlugs = new Set();
    const maxPlatesTotal = priorityDist ? 3 : (state.scale >= 24 ? 6 : 3);

    for (let dIdx = 0; dIdx < targetDists.length && targetPlates.length < maxPlatesTotal; dIdx += 1) {
      const dist = targetDists[dIdx];
      let dp = dist.sk ? streetPlatesCache.platesByDistrict?.[dist.sk] : null;
      if (!dp && dIdx === 0) {
        const cInfo = resolveFangCityInfo(dist);
        const attemptKey = `${dist.id}:${cInfo.code}`;
        if (cInfo.code && !discoveredDistrictAttempted.has(attemptKey)) {
          discoveredDistrictAttempted.add(attemptKey);
          dp = await discoverDistrictOnDemandHybrid(cInfo.code, dist, cInfo.altCountyCode);
          if (dp && typeof renderStreetSubRegions === "function") {
            renderStreetSubRegions();
            scheduleTransform({ forceLabels: true });
          }
        }
      }
      if (!dp) continue;
      if (dp.code) ensureCityShard(dp.code);

      if (dIdx === 0 && priorityPlateIdx >= 0 && dp.plates?.[priorityPlateIdx]?.u) {
        const pl = dp.plates[priorityPlateIdx];
        seenSlugs.add(pl.u);
        targetPlates.push({ dist, dp, pl, pIdx: priorityPlateIdx, d2: -1 });
      }
      const subInfo = typeof getDistrictSubItems === "function" ? getDistrictSubItems(dist) : null;
      const cells = subInfo && typeof computeStreetSeedsForDistrict === "function" ? computeStreetSeedsForDistrict(dist, subInfo) : null;
      const distCands = [];
      for (let i = 0; i < (dp.plates?.length || 0); i += 1) {
        const pl = dp.plates[i];
        if (!pl?.u || seenSlugs.has(pl.u)) continue;
        const cell = cells?.[i];
        const inView = cell ? (cell.lx >= vb.minX && cell.lx <= vb.maxX && cell.ly >= vb.minY && cell.ly <= vb.maxY) : false;
        const d2 = cell ? ((cell.lx - cPt.x) ** 2 + (cell.ly - cPt.y) ** 2) : ((dist.cx - cPt.x) ** 2 + (dist.cy - cPt.y) ** 2);
        distCands.push({ dist, dp, pl, pIdx: i, inView, d2 });
      }
      distCands.sort((a, b) => (b.inView ? 1 : 0) - (a.inView ? 1 : 0) || a.d2 - b.d2);
      const perDistCap = dIdx === 0 ? 3 : 2;
      let addedHere = 0;
      for (let i = 0; i < distCands.length && addedHere < perDistCap && targetPlates.length < maxPlatesTotal; i += 1) {
        const item = distCands[i];
        seenSlugs.add(item.pl.u);
        targetPlates.push(item);
        addedHere += 1;
      }
      if (!addedHere && dp.du && !seenSlugs.has(dp.du) && targetPlates.length < maxPlatesTotal) {
        seenSlugs.add(dp.du);
        targetPlates.push({ dist, dp, pl: { n: dist.name, u: dp.du, p: dist.price }, pIdx: -1, d2: 0 });
      }
    }

    for (let tIdx = 0; tIdx < targetPlates.length; tIdx += 1) {
      const { dist, dp, pl, pIdx } = targetPlates[tIdx];
      const res = await loadPlateCommunitiesHybrid(pl.u, dp.code, dp.scaleFactor || 1, { distId: dist.id, plateIdx: pIdx, plateName: pl.n });
      if (res?.items?.length) {
        if (typeof refreshOpenTooltipIfAny === "function") refreshOpenTooltipIfAny();
        if (state.scale >= 15 && tIdx === 0) {
          res.items.slice(0, 6).forEach(it => enqueueCommunityDetailHydration(it, dp.scaleFactor || 1, dist.id, pIdx, pl.n));
        } else if (state.scale >= 22 && tIdx <= 2) {
          res.items.slice(0, 4).forEach(it => enqueueCommunityDetailHydration(it, dp.scaleFactor || 1, dist.id, pIdx, pl.n));
        }
      }
    }
    scheduleMicroLayerRefresh(120);
  }, 300);
}

function findMatchingFangCommunityForName(rawName, nearDist) {
  if (!fangNormIndex.size && xqBrowserCache?.plates) {
    for (const [slug, entry] of Object.entries(xqBrowserCache.plates)) {
      if (Array.isArray(entry?.items) && entry.items.length) rememberPlateCommunities(slug, entry.items, 1);
    }
  }
  const normTarget = normalizeCommName(rawName);
  if (!normTarget || normTarget.length < 2) return null;
  // Fast O(1) exact normalized lookup first
  const direct = fangNormIndex.get(normTarget);
  if (direct) {
    const it = direct.item;
    const det = xqBrowserCache.details[`${it.c}:${it.id}`]?.detail || cityShardCache.get(it.c)?.details?.[it.id] || null;
    return { item: it, detail: det, plateName: direct.plateName, pIdx: direct.pIdx, sf: direct.sf };
  }
  if (normTarget.length >= 3) {
    const cInfo = nearDist && typeof resolveFangCityInfo === "function" ? resolveFangCityInfo(nearDist) : null;
    const searchPool = (cInfo?.code && fangNormByCity.get(cInfo.code)) || (fangNormIndex.size <= 350 ? fangNormIndex : null);
    if (searchPool) {
      for (const [ni, entry] of searchPool.entries()) {
        if (ni.length >= 3 && (normTarget.includes(ni) || ni.includes(normTarget))) {
          const it = entry.item;
          const det = xqBrowserCache.details[`${it.c}:${it.id}`]?.detail || cityShardCache.get(it.c)?.details?.[it.id] || null;
          return { item: it, detail: det, plateName: entry.plateName, pIdx: entry.pIdx, sf: entry.sf };
        }
      }
    }
  }
  return null;
}

function getViewportLabelFactor() {
  const rect = typeof viewMetrics === "function" ? viewMetrics().rect : null;
  if (!rect || !rect.width || !rect.height) return 1;
  return Math.max(1, Math.min(1.65, (rect.width * rect.height) / (1280 * 800)));
}

function getEffectiveLabelBudgetFactor() {
  return typeof getLabelDensityBudgetFactor === "function" ? getLabelDensityBudgetFactor() : getViewportLabelFactor();
}

// Render Community Pins onto #communityPinLayer across ALL visible hydrated plates/districts
function renderCommunityPins(sharedBoxes = null) {
  if (!communityPinLayer) return;
  renderedCommPinsByKey.clear();
  if (!fineModeEnabled || state.scale < 11 || (typeof isLabelCatVisible === "function" && !isLabelCatVisible("comm"))) {
    if (communityPinLayer.innerHTML) communityPinLayer.innerHTML = "";
    return;
  }
  const vb = visibleContentBounds();
  const candMap = new Map();
  const showPassivePins = state.scale >= 16.5;

  const addCand = (det, item, extra = {}) => {
    if (!det?.lng || !det?.lat) return;
    const key = `${det.c || item?.c || ""}:${det.id || item?.id || ""}`;
    if (!key || key === ":") return;
    const pt = det._pt || (det._pt = projectLonLat(det.lng, det.lat));
    if (pt.x < vb.minX || pt.x > vb.maxX || pt.y < vb.minY || pt.y > vb.maxY) return;
    const existing = candMap.get(key);
    if (existing && existing.priority >= (extra.priority || 1)) return;
    candMap.set(key, {
      ...det,
      id: String(det.id || item?.id || ""),
      c: String(det.c || item?.c || ""),
      name: det.name || item?.n || "",
      price: item?.p || det.price || det.rawPrice || null,
      mom: item?.m || det.mom || "",
      pt,
      key,
      isSelected: Boolean(extra.isSelected),
      distId: extra.distId || "",
      plateIdx: extra.plateIdx ?? -1,
      plateName: extra.plateName || det.plateName || "",
      priority: extra.priority || 1,
    });
  };

  if (selectedCommunityDetail?.lng && selectedCommunityDetail?.lat) {
    addCand(selectedCommunityDetail, null, { isSelected: true, priority: 100, distId: activeId || "", plateName: selectedCommunityDetail.plateName || selectedPlateInfo?.n || "" });
  }
  if (showPassivePins) {
    for (let i = 0; i < activePlateCommunities.length; i += 1) {
      const it = activePlateCommunities[i];
      const cached = xqBrowserCache.details[`${it.c}:${it.id}`]?.detail || cityShardCache.get(it.c)?.details?.[it.id];
      if (cached?.lng && cached?.lat) {
        addCand(cached, it, { priority: 60 - i, distId: activeId || "", plateName: selectedPlateInfo?.n || "" });
      }
    }
    for (const [, rec] of plateCommunitiesMemory.entries()) {
      for (let i = 0; i < (rec.items?.length || 0); i += 1) {
        const it = rec.items[i];
        const cached = xqBrowserCache.details[`${it.c}:${it.id}`]?.detail || cityShardCache.get(it.c)?.details?.[it.id];
        if (cached?.lng && cached?.lat) {
          addCand(cached, it, { priority: 30 - i, distId: rec.distId || "", plateIdx: rec.plateIdx ?? -1, plateName: rec.plateName || "" });
        }
      }
    }
    for (const [, entry] of Object.entries(xqBrowserCache.details || {})) {
      const det = entry?.detail;
      if (det?.lng && det?.lat) addCand(det, null, { priority: 10 });
    }
    for (const shard of cityShardCache.values()) {
      if (!shard?.details) continue;
      for (const det of Object.values(shard.details)) {
        if (det?.lng && det?.lat) addCand(det, null, { priority: 8 });
      }
    }
  }

  const candidates = [...candMap.values()].sort((a, b) => b.priority - a.priority);
  if (!candidates.length) {
    if (communityPinLayer.innerHTML) communityPinLayer.innerHTML = "";
    return;
  }

  const curPlace = activeId ? placeById.get(activeId) : null;
  const isRent = typeof userIntent !== "undefined" && userIntent === "rent";
  const placedBoxes = Array.isArray(sharedBoxes) ? sharedBoxes : [];
  const htmlParts = [];
  const budgetFactor = getEffectiveLabelBudgetFactor();
  const maxPins = Math.round((state.scale >= 45 ? 34 : state.scale >= 24 ? 22 : 12) * budgetFactor);
  const pad = typeof getLabelCollisionPad === "function" ? getLabelCollisionPad(2) : 2;

  for (let i = 0; i < candidates.length && htmlParts.length < maxPins; i += 1) {
    const xq = candidates[i];
    const nearDist = (xq.distId && placeById.get(xq.distId)) || curPlace || (typeof nearestRegionAtContentPt === "function" ? nearestRegionAtContentPt(xq.pt.x, xq.pt.y) : null);
    const valStr = isRent && xq.price && typeof estMonthlyRentFromUnit === "function"
      ? fmtRentShort(estMonthlyRentFromUnit(xq.price, xq.estRentYield || effectiveRentYield(nearDist)))
      : (xq.price ? fmtWan(xq.price) : "");
    const cleanCommName = formatSmartBadgeName(xq.name, 26, nearDist?.city || "");
    const fullTxt = valStr ? `${cleanCommName} ${valStr}` : cleanCommName;
    const w = Math.ceil(measureSvgTextPx(fullTxt, 10.8, 800) + 19);
    const sMul = typeof getLabelSMul === "function" ? getLabelSMul("commPin", { isSelected: xq.isSelected }) : 1;
    const nodeScale = sMul / state.scale;
    const sx = state.x + xq.pt.x * state.scale, sy = state.y + xq.pt.y * state.scale;
    const box = { minX: sx - (w / 2) * sMul - pad, maxX: sx + (w / 2) * sMul + pad, minY: sy - 21 * sMul - pad, maxY: sy + 4.5 * sMul + pad };
    let collided = false;
    if (!xq.isSelected) {
      for (let j = 0; j < placedBoxes.length; j += 1) {
        const b = placedBoxes[j];
        if (box.minX < b.maxX && box.maxX > b.minX && box.minY < b.maxY && box.maxY > b.minY) { collided = true; break; }
      }
    }
    if (collided) continue;
    placedBoxes.push(box);
    renderedCommPinsByKey.set(xq.key, { ...xq, dist: nearDist });
    const tierCol = xq.price
      ? (typeof metricColorForUnitPrice === "function" ? metricColorForUnitPrice(xq.price, nearDist) : colorForResaleVal(xq.price))
      : "#38bdf8";
    const labelMarkup = valStr
      ? `${escapeHtml(cleanCommName)} <tspan class="xqPinVal">${escapeHtml(valStr)}</tspan>`
      : escapeHtml(cleanCommName);
    htmlParts.push(
      '<g class="xqPinNode' + (xq.isSelected ? " active" : "") + '" data-xqid="' + escapeHtml(xq.id) + '" data-xqc="' + escapeHtml(xq.c) + '" data-xqkey="' + escapeHtml(xq.key) + '" transform="translate(' + xq.pt.x.toFixed(4) + " " + xq.pt.y.toFixed(4) + ") scale(" + nodeScale.toFixed(6) + ')">' +
      '<polygon class="xqPinTip" points="-4,-2 4,-2 0,4" fill="' + (xq.isSelected ? "var(--brand)" : tierCol) + '"></polygon>' +
      '<rect class="xqPinBg" x="' + (-w / 2).toFixed(1) + '" y="-20.5" width="' + w + '" height="18.5" rx="4.5"></rect>' +
      '<rect class="xqPinBar" x="' + (-w / 2 + 2.2).toFixed(1) + '" y="-18" width="3.2" height="13.5" rx="1.6" fill="' + (xq.isSelected ? "#fef08a" : tierCol) + '" pointer-events="none"></rect>' +
      '<text class="xqPinTxt" x="2.2" y="-7.4" text-anchor="middle">' + labelMarkup + "</text></g>"
    );
  }
  communityPinLayer.innerHTML = htmlParts.join("");
}

// Render OSM Residential Compound Polygons (#microFootprintLayer), On-Parcel Labels (#compoundLabelLayer) & Living Amenities (#microPoiLayer)
function renderCompoundParcelLabels(vb, inv, placedBoxes, budgetFactor) {
  if (!compoundLabelLayer) return;
  const minLblScale = (typeof regionBgMode !== "undefined" && regionBgMode === "micro") ? 20 : 34;
  if (!labelsVisible || !fineModeEnabled || state.scale < minLblScale || !renderedCompoundsByKey.size || (typeof isLabelCatVisible === "function" && !isLabelCatVisible("comm"))) {
    if (compoundLabelLayer.innerHTML) compoundLabelLayer.innerHTML = "";
    return;
  }

  const pinNormSet = new Set();
  for (const pin of renderedCommPinsByKey.values()) {
    const nm = normalizeCommName(pin.name);
    if (nm) pinNormSet.add(nm);
  }
  const pxScale = (typeof viewMetrics === "function" ? (viewMetrics().scale || 1) : 1) * state.scale;
  const isRent = typeof userIntent !== "undefined" && userIntent === "rent";
  const cands = [];
  for (const c of renderedCompoundsByKey.values()) {
    if (!c.cPt || c.cPt.x < vb.minX || c.cPt.x > vb.maxX || c.cPt.y < vb.minY || c.cPt.y > vb.maxY) continue;
    const norm = c._norm || (c._norm = normalizeCommName(c.name));
    if (norm && pinNormSet.has(norm)) continue;
    const sp = c.projSpan || { w: 0, h: 0 };
    const spanPx = Math.max(sp.w, sp.h) * pxScale;
    const minSpanPx = state.scale >= 320 ? 12 : state.scale >= 160 ? 6 : 3.0;
    if (spanPx < (c.isMatched ? minSpanPx * 0.6 : minSpanPx)) continue;
    cands.push({ c, spanPx, score: (c.isMatched ? 1e6 : 0) + sp.w * sp.h * 1e4 });
  }
  if (!cands.length) {
    if (compoundLabelLayer.innerHTML) compoundLabelLayer.innerHTML = "";
    return;
  }
  cands.sort((a, b) => b.score - a.score);
  const maxLabels = Math.round((state.scale >= 65 ? 42 : 26) * (budgetFactor || 1));
  const pad = typeof getLabelCollisionPad === "function" ? getLabelCollisionPad(2.2) : 2.2;
  const parts = [];
  const usedNorms = new Set(pinNormSet);

  for (let i = 0; i < cands.length && parts.length < maxLabels; i += 1) {
    const c = cands[i].c;
    const norm = c._norm;
    if (norm && usedNorms.has(norm)) continue;
    const cleanN = formatSmartBadgeName(c.name, 26, c.dist?.city || "");
    if (!cleanN) continue;
    const valStr = isRent && c.unitPrice && typeof estMonthlyRentFromUnit === "function"
      ? fmtRentShort(estMonthlyRentFromUnit(c.unitPrice, effectiveRentYield(c.dist)))
      : (c.unitPrice ? fmtWan(c.unitPrice) : "");
    const fullTxt = valStr ? `${cleanN} ${valStr}` : cleanN;
    const w = Math.ceil(measureSvgTextPx(fullTxt, 10, 780) + 10);
    const sMul = typeof getLabelSMul === "function" ? getLabelSMul("commParcel", { spanPx: cands[i].spanPx, isMatched: c.isMatched }) : 1;
    const nodeScale = sMul / state.scale;
    const sx = state.x + c.cPt.x * state.scale, sy = state.y + c.cPt.y * state.scale;
    const box = { minX: sx - (w / 2) * sMul - pad, maxX: sx + (w / 2) * sMul + pad, minY: sy - 7.8 * sMul - pad, maxY: sy + 7.8 * sMul + pad };
    let hit = false;
    for (let j = 0; j < placedBoxes.length; j += 1) {
      const b = placedBoxes[j];
      if (box.minX < b.maxX && box.maxX > b.minX && box.minY < b.maxY && box.maxY > b.minY) { hit = true; break; }
    }
    if (hit) continue;
    placedBoxes.push(box);
    if (norm) usedNorms.add(norm);
    const labelMarkup = valStr
      ? `${escapeHtml(cleanN)} <tspan class="compLabelVal">${escapeHtml(valStr)}</tspan>`
      : escapeHtml(cleanN);
    parts.push(
      '<g class="compLabelNode' + (c.isMatched ? " matched" : "") + '" transform="translate(' + c.cPt.x.toFixed(4) + " " + c.cPt.y.toFixed(4) + ") scale(" + nodeScale.toFixed(6) + ')">' +
      '<rect class="compLabelBg" x="' + (-w / 2).toFixed(1) + '" y="-7.8" width="' + w + '" height="15.6" rx="4"></rect>' +
      '<text class="compLabelTxt" x="0" y="3.4" text-anchor="middle">' + labelMarkup + "</text></g>"
    );
  }
  compoundLabelLayer.innerHTML = parts.join("");
}

function buildMicroLocalContext(padVb) {
  const pins = [];
  const seenPin = new Set();
  const addPin = (pt, p, key) => {
    if (!pt || !p || p < 1500 || seenPin.has(key)) return;
    if (pt.x < padVb.minX - 0.35 || pt.x > padVb.maxX + 0.35 || pt.y < padVb.minY - 0.35 || pt.y > padVb.maxY + 0.35) return;
    seenPin.add(key);
    pins.push({ x: pt.x, y: pt.y, p });
  };
  for (const pin of renderedCommPinsByKey.values()) {
    addPin(pin.pt, pin.price, pin.key);
  }
  for (const [k, entry] of Object.entries(xqBrowserCache.details || {})) {
    const det = entry?.detail;
    if (!det?.lng || !det?.lat) continue;
    const pt = det._pt || (det._pt = projectLonLat(det.lng, det.lat));
    addPin(pt, det.price || det.rawPrice, k);
  }
  for (const shard of cityShardCache.values()) {
    if (!shard?.details) continue;
    for (const [id, det] of Object.entries(shard.details)) {
      if (!det?.lng || !det?.lat) continue;
      const pt = det._pt || (det._pt = projectLonLat(det.lng, det.lat));
      addPin(pt, det.price || det.rawPrice, `${det.c || ""}:${id}`);
    }
  }

  const metros = [];
  if (metroNetworkCache?.cities?.length) {
    for (let ci = 0; ci < metroNetworkCache.cities.length; ci += 1) {
      const city = metroNetworkCache.cities[ci];
      if (!city._prepared && typeof prepareMetroCityGeometry === "function") prepareMetroCityGeometry(city);
      if (!city._projBbox || !intersects(padVb, city._projBbox)) continue;
      for (let si = 0; si < city.stations.length; si += 1) {
        const pt = city.stations[si]._pt;
        if (!pt || pt.x < padVb.minX - 0.35 || pt.x > padVb.maxX + 0.35 || pt.y < padVb.minY - 0.35 || pt.y > padVb.maxY + 0.35) continue;
        metros.push({ x: pt.x, y: pt.y });
      }
    }
  }

  const amenities = [];
  for (const cell of microCellCache.values()) {
    for (let i = 0; i < (cell.pois?.length || 0); i += 1) {
      const p = cell.pois[i];
      if (p.kind !== "school" && p.kind !== "park") continue;
      const pt = p._pt || (p._pt = projectLonLat(p.lon, p.lat));
      if (pt.x < padVb.minX - 0.15 || pt.x > padVb.maxX + 0.15 || pt.y < padVb.minY - 0.15 || pt.y > padVb.maxY + 0.15) continue;
      amenities.push({ x: pt.x, y: pt.y, kind: p.kind });
    }
  }
  return { pins, metros, amenities };
}

function estimateMicroCompoundPrice(comp, cPt, nearDist, zoneHit, localCtx) {
  let plateBase = zoneHit?.plate?.p || nearDist?.price || null;
  if (nearDist && typeof getDistrictSubItems === "function" && typeof computeStreetSeedsForDistrict === "function") {
    const subInfo = getDistrictSubItems(nearDist);
    if (subInfo && !subInfo.isOfficialOnly && subInfo.items?.length >= 2) {
      const cells = computeStreetSeedsForDistrict(nearDist, subInfo);
      if (cells?.length === subInfo.items.length) {
        let wSum = 0, vSum = 0;
        for (let k = 0; k < cells.length; k += 1) {
          const pVal = subInfo.items[k]?.p;
          if (!pVal || pVal <= 0) continue;
          const dx = cPt.x - cells[k].x, dy = cPt.y - cells[k].y;
          const w = 1 / Math.pow(dx * dx + dy * dy + 0.018, 1.15);
          wSum += w;
          vSum += w * pVal;
        }
        if (wSum > 0) plateBase = vSum / wSum;
      }
    }
  }
  if (!plateBase || !Number.isFinite(plateBase)) return null;

  let spatialBase = plateBase;
  if (localCtx?.pins?.length) {
    let pwSum = 0, pvSum = 0, envSum = 0;
    const minP = plateBase * 0.68, maxP = plateBase * 1.48;
    for (let i = 0; i < localCtx.pins.length; i += 1) {
      const pin = localCtx.pins[i];
      const dx = cPt.x - pin.x, dy = cPt.y - pin.y;
      const dSq = dx * dx + dy * dy;
      if (dSq >= 0.055) continue;
      const env = 1 - Math.sqrt(dSq / 0.055);
      const w = env / (dSq + 0.0035);
      const clampedP = Math.max(minP, Math.min(maxP, pin.p));
      pwSum += w;
      pvSum += w * clampedP;
      envSum += env;
    }
    if (pwSum > 0) {
      const pullAlpha = Math.min(0.56, envSum * 0.36);
      spatialBase = plateBase * (1 - pullAlpha) + (pvSum / pwSum) * pullAlpha;
    }
  }

  const nm = String(comp.name || "");
  let typoAdj = 0;
  if (/(别墅|庄园|山庄|天麓)/.test(nm)) typoAdj = 0.18;
  else if (/(半山|半岛|湾畔|壹号|一号|1号|公馆|天邸|尊府|悦府|华府|御景|豪庭|天鹅堡|珑|玺)/.test(nm)) typoAdj = 0.125;
  else if (/(新村|旧村|老村|自然村|围村|宿舍|家属|大院|生活区|安置|统建|工业区)/.test(nm) || (!/(华侨|奥运|地球|度假)/.test(nm) && /村$/.test(nm))) typoAdj = -0.175;
  else if (/(公寓|商务|大厦|广场|soho|中心|写字楼)/i.test(nm)) typoAdj = -0.125;
  else if (/(花园|华庭|雅苑|名苑|豪园|翠园|尚城|四季|海岸|海景|明珠|国际|名居|雅居|御园|锦园)/.test(nm)) typoAdj = 0.045;

  let amenAdj = 0;
  if (localCtx?.metros?.length) {
    let minD2 = Infinity;
    for (let i = 0; i < localCtx.metros.length; i += 1) {
      const m = localCtx.metros[i];
      const d2 = (cPt.x - m.x) ** 2 + (cPt.y - m.y) ** 2;
      if (d2 < minD2) minD2 = d2;
    }
    const dM = Math.sqrt(minD2);
    if (dM <= 0.058) amenAdj += 0.055;
    else if (dM <= 0.12) amenAdj += 0.028;
    else if (dM > 0.28) amenAdj -= 0.032;
  }
  if (localCtx?.amenities?.length) {
    const thr2 = 0.075 * 0.075;
    for (let i = 0; i < localCtx.amenities.length; i += 1) {
      const a = localCtx.amenities[i];
      if ((cPt.x - a.x) ** 2 + (cPt.y - a.y) ** 2 <= thr2) {
        amenAdj += 0.024;
        break;
      }
    }
  }

  const sp = comp._projSpan || { w: 0, h: 0 };
  const span = Math.hypot(sp.w, sp.h);
  const scaleAdj = span > 0.045 ? 0.02 : (span > 0 && span < 0.010 ? -0.02 : 0);
  const hashAdj = typeof strHash === "function" ? (((strHash(nm) % 1000) / 1000) - 0.5) * 0.056 : 0;
  const microMul = Math.max(0.72, Math.min(1.36, 1 + typoAdj + amenAdj + scaleAdj + hashAdj));
  return Math.max(1500, Math.round((spatialBase * microMul) / 100) * 100);
}

function renderMicroFootprintsAndPois(sharedBoxes = null) {
  if (!microFootprintLayer || !microPoiLayer) return;
  const minCompScale = (typeof regionBgMode !== "undefined" && regionBgMode === "micro") ? 16 : 24;

  if (!fineModeEnabled || state.scale < minCompScale || !microCellCache.size) {
    renderedCompoundsByKey.clear();
    renderedPoisByKey.clear();
    lastMicroPolySig = "";
    lastMicroPolyBounds = null;
    if (microFootprintLayer.innerHTML) microFootprintLayer.innerHTML = "";
    if (compoundLabelLayer && compoundLabelLayer.innerHTML) compoundLabelLayer.innerHTML = "";
    if (microPoiLayer.innerHTML) microPoiLayer.innerHTML = "";
    return;
  }

  const vb = visibleContentBounds();
  const inv = 1 / state.scale;
  const budgetFactor = getEffectiveLabelBudgetFactor();
  const distVer = (typeof loadedDetailSources !== "undefined" ? loadedDetailSources.size : 0) + ":" + (typeof coveredProvinces !== "undefined" ? coveredProvinces.size : 0);
  const colorSig = `${typeof metricMode !== "undefined" ? metricMode : ""}:${typeof rentLayout !== "undefined" ? rentLayout : ""}:${typeof timelineActive !== "undefined" && timelineActive ? tlIndex + tlMode : ""}:${typeof colorScaleMode !== "undefined" ? colorScaleMode : "a"}:${typeof dynamicColorCfg !== "undefined" && dynamicColorCfg ? `${dynamicColorCfg.rangeLow}:${dynamicColorCfg.rangeHigh}:${dynamicColorCfg.breaks?.[3] || 0}` : ""}`;
  const pinHintSig = `${renderedCommPinsByKey.size}:${metroNetworkCache ? 1 : 0}`;
  const polySig = `${microDataVersion}:${fangNormVersion}:${pinHintSig}:${colorSig}:${selectedMicroCompound?.key || ""}:${distVer}`;
  const polyCacheHit = Boolean(
    lastMicroPolySig === polySig &&
    lastMicroPolyBounds &&
    vb.minX >= lastMicroPolyBounds.minX &&
    vb.maxX <= lastMicroPolyBounds.maxX &&
    vb.minY >= lastMicroPolyBounds.minY &&
    vb.maxY <= lastMicroPolyBounds.maxY &&
    renderedCompoundsByKey.size > 0
  );

  if (!polyCacheHit) {
    renderedCompoundsByKey.clear();
    const padX = (vb.maxX - vb.minX) * 0.30;
    const padY = (vb.maxY - vb.minY) * 0.30;
    const padVb = { minX: vb.minX - padX, maxX: vb.maxX + padX, minY: vb.minY - padY, maxY: vb.maxY + padY };
    const localCtx = buildMicroLocalContext(padVb);
    const polyParts = [];
    const seenComp = new Set();

    for (const cell of microCellCache.values()) {
      for (let i = 0; i < (cell.res?.length || 0); i += 1) {
        const comp = cell.res[i];
        if (!comp?.pts || comp.pts.length < 3 || !comp.center) continue;
        // Compute & cache projected center + SVG polygon path + projected span ONCE per compound
        const cPt = comp._cPt || (comp._cPt = projectLonLat(comp.center[0], comp.center[1]));
        if (cPt.x < padVb.minX - 0.5 || cPt.x > padVb.maxX + 0.5 || cPt.y < padVb.minY - 0.5 || cPt.y > padVb.maxY + 0.5) continue;
        const cKey = comp._key || (comp._key = `${comp.name}:${comp.center[0].toFixed(4)}:${comp.center[1].toFixed(4)}`);
        if (seenComp.has(cKey)) continue;
        seenComp.add(cKey);

        let d = comp._d;
        if (!d || !comp._projSpan) {
          d = "";
          let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
          for (let j = 0; j < comp.pts.length; j += 1) {
            const pt = projectLonLat(comp.pts[j][0], comp.pts[j][1]);
            if (pt.x < minX) minX = pt.x;
            if (pt.x > maxX) maxX = pt.x;
            if (pt.y < minY) minY = pt.y;
            if (pt.y > maxY) maxY = pt.y;
            d += (j === 0 ? "M" : "L") + pt.x.toFixed(4) + " " + pt.y.toFixed(4);
          }
          d += "Z";
          comp._d = d;
          comp._projSpan = { w: Math.max(0, maxX - minX), h: Math.max(0, maxY - minY) };
        }

        if (comp._distVer !== distVer) {
          const nd = typeof nearestRegionAtContentPt === "function" ? nearestRegionAtContentPt(cPt.x, cPt.y) : null;
          comp._distId = nd?.id || "";
          comp._distVer = distVer;
        }
        const nearDist = comp._distId ? placeById.get(comp._distId) : null;

        if (comp._matchVer !== fangNormVersion) {
          comp._match = findMatchingFangCommunityForName(comp.name, nearDist);
          comp._matchVer = fangNormVersion;
        }
        const matched = comp._match;
        const zoneHit = typeof resolveStreetZoneAtContentPt === "function" ? resolveStreetZoneAtContentPt(nearDist, cPt.x, cPt.y) : null;
        const matchedPrice = matched?.item?.p || matched?.detail?.price || null;
        const unitPrice = matchedPrice || estimateMicroCompoundPrice(comp, cPt, nearDist, zoneHit, localCtx) || zoneHit?.plate?.p || nearDist?.price || null;
        const fillCol = unitPrice
          ? (typeof metricColorForUnitPrice === "function" ? metricColorForUnitPrice(unitPrice, nearDist) : colorForResaleVal(unitPrice))
          : "#38bdf8";

        const isAct = Boolean(selectedMicroCompound && selectedMicroCompound.key === cKey);
        renderedCompoundsByKey.set(cKey, {
          key: cKey,
          name: comp.name,
          center: comp.center,
          cPt,
          d,
          projSpan: comp._projSpan,
          dist: nearDist,
          plateIdx: matched?.pIdx >= 0 ? matched.pIdx : (zoneHit?.plateIdx ?? -1),
          plateName: matched?.plateName || zoneHit?.plate?.n || "",
          unitPrice,
          priceSource: matchedPrice ? "matched" : "micro-est",
          matchedItem: matched?.item || null,
          matchedDetail: matched?.detail || null,
          isMatched: Boolean(matchedPrice),
        });
        polyParts.push('<path class="resCompound' + (matchedPrice ? " matched" : "") + (isAct ? " active" : "") + '" data-compkey="' + escapeHtml(cKey) + '" d="' + d + '" fill="' + fillCol + '"></path>');
      }
    }
    microFootprintLayer.innerHTML = polyParts.join("");
    lastMicroPolySig = polySig;
    lastMicroPolyBounds = padVb;
    if (typeof applyMicroLayerFilterDimming === "function") applyMicroLayerFilterDimming();
  }

  // Render crisp, full-name, zero-overflow living amenity badges sharing the unified screen collision registry
  renderedPoisByKey.clear();
  const placedPoiBoxes = Array.isArray(sharedBoxes) ? sharedBoxes : [];
  if (!Array.isArray(sharedBoxes)) {
    for (const pin of renderedCommPinsByKey.values()) {
      const sx = state.x + pin.pt.x * state.scale, sy = state.y + pin.pt.y * state.scale;
      placedPoiBoxes.push({ minX: sx - 58, maxX: sx + 58, minY: sy - 25, maxY: sy + 6 });
    }
  }
  const showPois = typeof isLabelCatVisible !== "function" || isLabelCatVisible("poi");
  if (!showPois) {
    if (microPoiLayer.innerHTML) microPoiLayer.innerHTML = "";
  } else {
    const poiParts = [];
    const poiCands = [];
    const seenPoi = new Set();
    const skipRawSubway = Boolean(metroVisible && metroNetworkCache);
    for (const cell of microCellCache.values()) {
      for (let i = 0; i < (cell.pois?.length || 0); i += 1) {
        const p = cell.pois[i];
        if (skipRawSubway && p.kind === "subway") continue;
        const st = MICRO_POI_STYLE[p.kind];
        if (!st || state.scale < st.minScale) continue;
        const pt = p._pt || (p._pt = projectLonLat(p.lon, p.lat));
        if (pt.x < vb.minX || pt.x > vb.maxX || pt.y < vb.minY || pt.y > vb.maxY) continue;
        const pk = p._pk || (p._pk = `${p.kind}:${p.name}:${p.lon.toFixed(4)}:${p.lat.toFixed(4)}`);
        if (seenPoi.has(pk)) continue;
        seenPoi.add(pk);
        const prio = p.kind === "rail" ? 6 : p.kind === "subway" ? 5 : p.kind === "hospital" ? 4 : p.kind === "school" ? 3 : p.kind === "shop" ? 2 : p.kind === "exit" ? 1.5 : 1;
        poiCands.push({ ...p, key: pk, pt, st, prio });
      }
    }
    poiCands.sort((a, b) => b.prio - a.prio);
    const maxPois = Math.round((state.scale >= 60 ? 38 : 24) * budgetFactor);
    const poiPad = typeof getLabelCollisionPad === "function" ? getLabelCollisionPad(2.2) : 2.2;
    const isDarkTheme = document.documentElement.dataset.theme === "dark";
    for (let i = 0; i < poiCands.length && poiParts.length < maxPois; i += 1) {
      const p = poiCands[i];
      const shortN = p._badgeFull || (p._badgeFull = formatSmartBadgeName(p.name, 26));
      const txtPx = measureSvgTextPx(shortN, 10, 780);
      const w = Math.ceil(16.8 + txtPx + 5);
      const sMul = typeof getLabelSMul === "function" ? getLabelSMul("poi", { kind: p.kind }) : 1;
      const nodeScale = sMul / state.scale;
      const sx = state.x + p.pt.x * state.scale, sy = state.y + p.pt.y * state.scale;
      const box = { minX: sx - (w / 2) * sMul - poiPad, maxX: sx + (w / 2) * sMul + poiPad, minY: sy - 8.5 * sMul - poiPad, maxY: sy + 8.5 * sMul + poiPad };
      let hit = false;
      for (let j = 0; j < placedPoiBoxes.length; j += 1) {
        const b = placedPoiBoxes[j];
        if (box.minX < b.maxX && box.maxX > b.minX && box.minY < b.maxY && box.maxY > b.minY) { hit = true; break; }
      }
      if (hit) continue;
      placedPoiBoxes.push(box);
      renderedPoisByKey.set(p.key, p);
      const iconX = (-w / 2 + 7.8).toFixed(1);
      const txtFill = isDarkTheme ? (p.st.inkDark || "#eef6fb") : (p.st.inkLight || "#0f222d");
      poiParts.push(
        '<g class="microPoiNode" data-poikey="' + escapeHtml(p.key) + '" transform="translate(' + p.pt.x.toFixed(4) + " " + p.pt.y.toFixed(4) + ") scale(" + nodeScale.toFixed(6) + ')">' +
        '<rect class="microPoiBg" x="' + (-w / 2).toFixed(1) + '" y="-8.5" width="' + w + '" height="17" rx="8.5"></rect>' +
        '<circle class="microPoiMedallion" cx="' + iconX + '" cy="0" r="6.3" fill="' + p.st.color + '"></circle>' +
        '<g transform="translate(' + iconX + ' 0)" pointer-events="none">' + p.st.svg + '</g>' +
        '<text class="microPoiTxt" x="' + (-w / 2 + 16.5).toFixed(1) + '" y="3.5" fill="' + txtFill + '">' + escapeHtml(shortN) + '</text></g>'
      );
    }
    microPoiLayer.innerHTML = poiParts.join("");
  }

  // Render full-name on-parcel community labels after higher-priority pins, metro & POIs
  renderCompoundParcelLabels(vb, inv, placedPoiBoxes, budgetFactor);
}

// ============================================================================
// Nationwide 58-City Metro Network Lines & Official-Colored Station Nodes
// ============================================================================

async function ensureMetroLoaded() {
  if (metroNetworkCache) return metroNetworkCache;
  if (metroNetworkLoading) return metroNetworkLoading;
  const url = typeof metroUrl !== "undefined" ? metroUrl : "data/china_metro.json";
  metroNetworkLoading = fetch(url)
    .then(r => (r.ok ? r.json() : null))
    .then(json => {
      metroNetworkCache = json && Array.isArray(json.cities) ? json : { cities: [] };
      microDataVersion += 1;
      if (typeof refreshOpenTooltipIfAny === "function") refreshOpenTooltipIfAny();
      return metroNetworkCache;
    })
    .catch(() => {
      metroNetworkCache = { cities: [] };
      return metroNetworkCache;
    });
  return metroNetworkLoading;
}

function buildSmoothMetroPath(rawPts, isLoop) {
  if (!Array.isArray(rawPts) || rawPts.length < 2) return "";
  const pts = rawPts.map(ll => projectLonLat(ll[0], ll[1]));
  if (pts.length === 2) {
    return `M${pts[0].x.toFixed(4)} ${pts[0].y.toFixed(4)}L${pts[1].x.toFixed(4)} ${pts[1].y.toFixed(4)}`;
  }
  const n = pts.length;
  const seg = isLoop ? [...pts, pts[0]] : pts;
  let d = `M${seg[0].x.toFixed(4)} ${seg[0].y.toFixed(4)}`;
  for (let i = 1; i < seg.length - 1; i += 1) {
    const p0 = seg[i - 1], p1 = seg[i], p2 = seg[i + 1];
    const d1 = Math.hypot(p1.x - p0.x, p1.y - p0.y);
    const d2 = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const r = Math.min(d1, d2) * 0.22;
    if (r < 1e-4) {
      d += `L${p1.x.toFixed(4)} ${p1.y.toFixed(4)}`;
      continue;
    }
    const ax = p1.x - ((p1.x - p0.x) / d1) * r;
    const ay = p1.y - ((p1.y - p0.y) / d1) * r;
    const bx = p1.x + ((p2.x - p1.x) / d2) * r;
    const by = p1.y + ((p2.y - p1.y) / d2) * r;
    d += `L${ax.toFixed(4)} ${ay.toFixed(4)}Q${p1.x.toFixed(4)} ${p1.y.toFixed(4)} ${bx.toFixed(4)} ${by.toFixed(4)}`;
  }
  const last = seg[seg.length - 1];
  d += `L${last.x.toFixed(4)} ${last.y.toFixed(4)}`;
  if (isLoop) d += "Z";
  return d;
}

function prepareMetroCityGeometry(city) {
  if (city._prepared) return;
  const nw = projectLonLat(city.bbox[0], city.bbox[3]);
  const se = projectLonLat(city.bbox[2], city.bbox[1]);
  city._projBbox = {
    minX: Math.min(nw.x, se.x),
    maxX: Math.max(nw.x, se.x),
    minY: Math.min(nw.y, se.y),
    maxY: Math.max(nw.y, se.y),
  };
  for (let i = 0; i < city.lines.length; i += 1) {
    const ln = city.lines[i];
    ln._d = buildSmoothMetroPath(ln.pts, !!ln.lo);
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let p = 0; p < (ln.pts?.length || 0); p += 1) {
      const pt = projectLonLat(ln.pts[p][0], ln.pts[p][1]);
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }
    if (Number.isFinite(minX)) ln._bbox = { minX, maxX, minY, maxY };
    const mid = ln.pts[Math.floor(ln.pts.length / 2)];
    ln._midPt = mid ? projectLonLat(mid[0], mid[1]) : null;
  }
  for (let i = 0; i < city.stations.length; i += 1) {
    const st = city.stations[i];
    st._pt = projectLonLat(st.p[0], st.p[1]);
  }
  city._prepared = true;
}

function renderMetroNetwork(sharedBoxes = null) {
  if (!metroLineLayer || !metroStationLayer) return;
  renderedMetroStationsByKey.clear();

  if (!metroVisible || state.scale < 9.0) {
    if (metroLineLayer.innerHTML) metroLineLayer.innerHTML = "";
    if (metroStationLayer.innerHTML) metroStationLayer.innerHTML = "";
    lastMetroLineKey = "";
    return;
  }
  if (!metroNetworkCache) {
    ensureMetroLoaded().then(() => {
      if (metroVisible && state.scale >= 9.0 && typeof scheduleTransform === "function") {
        scheduleTransform({ forceLabels: true });
      }
    });
    return;
  }

  const vb = visibleContentBounds();
  const visibleCities = [];
  for (let i = 0; i < metroNetworkCache.cities.length; i += 1) {
    const city = metroNetworkCache.cities[i];
    if (!city._prepared) prepareMetroCityGeometry(city);
    if (intersects(vb, city._projBbox)) visibleCities.push({ city, cityIdx: i });
  }

  if (!visibleCities.length) {
    if (metroLineLayer.innerHTML) metroLineLayer.innerHTML = "";
    if (metroStationLayer.innerHTML) metroStationLayer.innerHTML = "";
    lastMetroLineKey = "";
    return;
  }

  // 1. Render smooth official-color metro polylines (cached until visible cities change)
  const lineKey = visibleCities.map(v => v.city.ad).join(",") + "@" + (state.scale >= 22 ? 2 : 1);
  if (lineKey !== lastMetroLineKey) {
    lastMetroLineKey = lineKey;
    const casings = [];
    const strokes = [];
    for (let vi = 0; vi < visibleCities.length; vi += 1) {
      const { city, cityIdx } = visibleCities[vi];
      for (let li = 0; li < city.lines.length; li += 1) {
        const ln = city.lines[li];
        if (!ln._d) continue;
        casings.push('<path class="metroLineCasing" d="' + ln._d + '"></path>');
        strokes.push('<path class="metroLinePath" data-mcity="' + cityIdx + '" data-mline="' + li + '" d="' + ln._d + '" stroke="' + ln.cl + '"></path>');
      }
    }
    metroLineLayer.innerHTML = casings.join("") + strokes.join("");
  }

  // 2. Render progressive track station dots + official line-colored station pills (unified collision)
  const placedBoxes = Array.isArray(sharedBoxes) ? sharedBoxes : [];
  const showMetroLabels = typeof isLabelCatVisible !== "function" || isLabelCatVisible("metro");
  const dotSMul = (typeof getCssNormFactor === "function" ? getCssNormFactor() : 1) * Math.pow(typeof getMetroDotUserMul === "function" ? getMetroDotUserMul() : 1, 0.6);
  const dotScale = dotSMul / state.scale;
  const dotParts = [];
  const labelParts = [];
  const stCands = [];

  for (let vi = 0; vi < visibleCities.length; vi += 1) {
    const { city, cityIdx } = visibleCities[vi];
    for (let si = 0; si < city.stations.length; si += 1) {
      const st = city.stations[si];
      const pt = st._pt;
      if (!pt || pt.x < vb.minX || pt.x > vb.maxX || pt.y < vb.minY || pt.y > vb.maxY) continue;
      const primaryLn = city.lines[st.ls[0]];
      if (!primaryLn) continue;
      const isTransfer = st.t === 1 || st.ls.length >= 2;

      // Always render crisp colored track dots on the line once zoomed to >= 16x (or transfer/hubs >= 10x)
      if (state.scale >= 16 || st.hub || st.ls.length >= 3 || (state.scale >= 13 && isTransfer)) {
        const rOut = st.hub ? 5.2 : isTransfer ? 4.4 : 3.1;
        dotParts.push(
          '<g class="metroStDot" transform="translate(' + pt.x.toFixed(4) + " " + pt.y.toFixed(4) + ") scale(" + dotScale.toFixed(6) + ')">' +
          '<circle cx="0" cy="0" r="' + rOut + '" fill="#ffffff" stroke="' + primaryLn.cl + '" stroke-width="' + (isTransfer ? "2.1" : "1.7") + '"></circle>' +
          (isTransfer ? '<circle cx="0" cy="0" r="1.7" fill="' + (city.lines[st.ls[1]]?.cl || primaryLn.cl) + '"></circle>' : "") +
          "</g>"
        );
      }

      if (!showMetroLabels) continue;

      // Filter label candidates progressively by zoom tier
      const allowLabel = state.scale >= 22
        ? true
        : state.scale >= 14.5
          ? (st.hub || isTransfer)
          : (st.hub || st.ls.length >= 3);
      if (!allowLabel) continue;

      const prio = (st.hub ? 40 : 0) + st.ls.length * 10 + (isTransfer ? 6 : 0);
      stCands.push({ city, cityIdx, st, si, pt, primaryLn, isTransfer, prio });
    }
  }

  stCands.sort((a, b) => b.prio - a.prio);
  const budgetFactor = getEffectiveLabelBudgetFactor();
  const maxStLabels = Math.round((state.scale >= 55 ? 44 : state.scale >= 24 ? 30 : 18) * budgetFactor);
  const metroPad = typeof getLabelCollisionPad === "function" ? getLabelCollisionPad(2) : 2;

  for (let i = 0; i < stCands.length && labelParts.length < maxStLabels; i += 1) {
    const item = stCands[i];
    const { city, cityIdx, st, si, pt, primaryLn } = item;
    const key = `${cityIdx}:${si}`;
    const lineObjs = st.ls.slice(0, 3).map(li => city.lines[li]).filter(Boolean);
    const shortName = formatSmartBadgeName(st.n, 22, city.c);

    // Measure exact pill width: [badge1][badge2] + stationName + padding (guaranteed 0 overflow!)
    let badgeTotalW = 0;
    const badgeSpecs = lineObjs.map(ln => {
      const bTxt = ln.b.slice(0, 3);
      const bw = Math.max(13, Math.ceil(measureSvgTextPx(bTxt, 8.6, 850) + 6));
      const spec = { bTxt, bw, cl: ln.cl, xOff: badgeTotalW };
      badgeTotalW += bw + 2.5;
      return spec;
    });
    const namePx = measureSvgTextPx(shortName, 10.4, 800);
    const pillW = Math.ceil(3.5 + badgeTotalW + 2.5 + namePx + 5);
    const pillH = 17;
    const sMul = typeof getLabelSMul === "function" ? getLabelSMul("metro", { hub: !!st.hub, transfer: item.isTransfer }) : 1;
    const nodeScale = sMul / state.scale;
    const sx = state.x + pt.x * state.scale;
    const baseSy = state.y + pt.y * state.scale;
    const box = { minX: sx - (pillW / 2) * sMul - metroPad, maxX: sx + (pillW / 2) * sMul + metroPad, minY: baseSy - 22.5 * sMul - metroPad, maxY: baseSy - 1.5 * sMul + metroPad };

    let hit = false;
    for (let j = 0; j < placedBoxes.length; j += 1) {
      const b = placedBoxes[j];
      if (box.minX < b.maxX && box.maxX > b.minX && box.minY < b.maxY && box.maxY > b.minY) { hit = true; break; }
    }
    if (hit) continue;
    placedBoxes.push(box);

    renderedMetroStationsByKey.set(key, {
      key,
      city: city.c,
      name: st.n,
      lon: st.p[0],
      lat: st.p[1],
      pt,
      hub: !!st.hub,
      transfer: item.isTransfer,
      lines: st.ls.map(li => city.lines[li]).filter(Boolean),
    });

    const leftX = -pillW / 2;
    const badgesMarkup = badgeSpecs.map(bs => {
      const bx = leftX + 3.5 + bs.xOff;
      return '<rect class="metroStShield" x="' + bx.toFixed(1) + '" y="-20.5" width="' + bs.bw + '" height="13" rx="3.5" fill="' + bs.cl + '"></rect>' +
        '<text class="metroBadgeTxt" x="' + (bx + bs.bw / 2).toFixed(1) + '" y="-11.1" text-anchor="middle">' + escapeHtml(bs.bTxt) + "</text>";
    }).join("");
    const textX = leftX + 3.5 + badgeTotalW + 2.5;

    labelParts.push(
      '<g class="metroStNode" data-mkey="' + key + '" transform="translate(' + pt.x.toFixed(4) + " " + pt.y.toFixed(4) + ") scale(" + nodeScale.toFixed(6) + ')">' +
      '<rect class="metroStBg" x="' + leftX.toFixed(1) + '" y="-22.5" width="' + pillW + '" height="' + pillH + '" rx="5.5"></rect>' +
      badgesMarkup +
      '<text class="metroStTxt" x="' + textX.toFixed(1) + '" y="-10.3">' + escapeHtml(shortName) + "</text></g>"
    );
  }

  // At 12x–22x, also add compact official-color line-name shields on track midpoints if space allows
  if (showMetroLabels && state.scale >= 12 && state.scale < 23 && labelParts.length < Math.round(24 * budgetFactor)) {
    const shieldSMul = typeof getLabelSMul === "function" ? getLabelSMul("metro", { transfer: false }) : 1;
    const shieldScale = shieldSMul / state.scale;
    const seenLineShield = new Set();
    for (let vi = 0; vi < visibleCities.length; vi += 1) {
      const { city } = visibleCities[vi];
      for (let li = 0; li < city.lines.length; li += 1) {
        const ln = city.lines[li];
        const mp = ln._midPt;
        if (!mp || mp.x < vb.minX || mp.x > vb.maxX || mp.y < vb.minY || mp.y > vb.maxY) continue;
        const sk = `${city.ad}:${ln.n}`;
        if (seenLineShield.has(sk)) continue;
        seenLineShield.add(sk);
        const sw = Math.ceil(measureSvgTextPx(ln.n, 9.2, 800) + 12);
        const sx = state.x + mp.x * state.scale, sy = state.y + mp.y * state.scale;
        const box = { minX: sx - (sw / 2) * shieldSMul - metroPad, maxX: sx + (sw / 2) * shieldSMul + metroPad, minY: sy - 7.5 * shieldSMul - metroPad, maxY: sy + 7.5 * shieldSMul + metroPad };
        let hit = false;
        for (let j = 0; j < placedBoxes.length; j += 1) {
          const b = placedBoxes[j];
          if (box.minX < b.maxX && box.maxX > b.minX && box.minY < b.maxY && box.maxY > b.minY) { hit = true; break; }
        }
        if (hit) continue;
        placedBoxes.push(box);
        labelParts.push(
          '<g class="metroLineShield" transform="translate(' + mp.x.toFixed(4) + " " + mp.y.toFixed(4) + ") scale(" + shieldScale.toFixed(6) + ')">' +
          '<rect x="' + (-sw / 2).toFixed(1) + '" y="-7.5" width="' + sw + '" height="15" rx="7.5" fill="' + ln.cl + '" stroke="#ffffff" stroke-width="1"></rect>' +
          '<text x="0" y="3.1" text-anchor="middle" font-size="9.2" font-weight="800" fill="#ffffff">' + escapeHtml(ln.n) + "</text></g>"
        );
      }
    }
  }

  metroStationLayer.innerHTML = dotParts.join("") + labelParts.join("");
}

function searchMetroStations(queryLower) {
  if (!queryLower || queryLower.length < 2) return [];
  if (!metroNetworkCache) {
    ensureMetroLoaded().then(() => { if (typeof search !== "undefined" && search.value.trim().length >= 2 && typeof renderRows === "function") renderRows(search.value); });
    return [];
  }
  const hits = [];
  for (let ci = 0; ci < metroNetworkCache.cities.length; ci += 1) {
    const city = metroNetworkCache.cities[ci];
    const cityL = city.c.toLowerCase();
    for (let si = 0; si < city.stations.length; si += 1) {
      const st = city.stations[si];
      const hay = `${cityL}${st.n.toLowerCase()}`;
      if (!hay.includes(queryLower)) continue;
      hits.push({
        city: city.c,
        name: st.n,
        lon: st.p[0],
        lat: st.p[1],
        lines: st.ls.map(li => city.lines[li]).filter(Boolean),
        transfer: st.t === 1 || st.ls.length >= 2,
        hub: st.hub === 1,
      });
      if (hits.length >= 16) break;
    }
    if (hits.length >= 16) break;
  }
  hits.sort((a, b) => (b.hub ? 1 : 0) - (a.hub ? 1 : 0) || b.lines.length - a.lines.length);
  return hits.slice(0, 5);
}

function onTapMetroStation(mKey) {
  const st = renderedMetroStationsByKey.get(mKey);
  if (!st) return;
  const nr = typeof nearestRegionAtContentPt === "function" ? nearestRegionAtContentPt(st.pt.x, st.pt.y) : null;
  if (nr && typeof selectRegion === "function") {
    const zoneHit = typeof resolveStreetZoneAtContentPt === "function" ? resolveStreetZoneAtContentPt(nr, st.pt.x, st.pt.y) : null;
    if (zoneHit && !zoneHit.plate?.isOfficialOnly && typeof selectStreetPlate === "function") {
      selectStreetPlate(nr.id, zoneHit.plateIdx, false);
    } else {
      selectRegion(nr.id, false);
    }
  }
  const lnTxt = st.lines.map(l => l.n).join(" / ");
  showToast(`🚇 ${fmtMetroStationTitle(st.name)}（${lnTxt}）· 已定位周边片区与小区`);
}

if (metroStationLayer) {
  metroStationLayer.addEventListener("mousemove", event => {
    if (dragging || mapShell.classList.contains("isMoving")) return;
    const node = event.target.closest ? event.target.closest(".metroStNode") : null;
    if (!node) return;
    const st = renderedMetroStationsByKey.get(node.dataset.mkey);
    if (st && typeof scheduleHoverRender === "function" && typeof showRichMetroTooltip === "function") {
      scheduleHoverRender(event, () => {
        if (typeof setHoverHighlight === "function") setHoverHighlight(null);
        if (typeof setSubHoverHighlight === "function") setSubHoverHighlight("", "");
        showRichMetroTooltip(event, st);
      });
    }
  });
  metroStationLayer.addEventListener("mouseleave", () => hideTip());
}

if (metroLineLayer) {
  metroLineLayer.addEventListener("mousemove", event => {
    if (dragging || mapShell.classList.contains("isMoving") || !metroNetworkCache) return;
    const pathEl = event.target.closest ? event.target.closest(".metroLinePath") : null;
    if (!pathEl) return;
    const city = metroNetworkCache.cities[Number(pathEl.dataset.mcity)];
    const line = city?.lines?.[Number(pathEl.dataset.mline)];
    if (city && line && typeof scheduleHoverRender === "function" && typeof showRichMetroLineTooltip === "function") {
      scheduleHoverRender(event, () => {
        if (typeof setHoverHighlight === "function") setHoverHighlight(null);
        if (typeof setSubHoverHighlight === "function") setSubHoverHighlight("", "");
        showRichMetroLineTooltip(event, city, line);
      });
    }
  });
  metroLineLayer.addEventListener("mouseleave", () => hideTip());
}

async function inspectCommunityItem(r, dp, item, fly = true) {
  if (!item) return;
  selectedMicroCompound = null;
  loadingCommunityId = item.id;
  renderXqSubPanel(r, dp);
  const sf = dp?.scaleFactor || 1;
  const det = await loadCommunityDetailHybrid(item.c, item.id, sf, item);
  loadingCommunityId = "";
  if (!det) return;
  selectedCommunityDetail = { ...det, platePrice: selectedPlateInfo?.p || r.price, plateName: selectedPlateInfo?.n || "" };
  if (det.lng && det.lat) ensureViewportMicroArea(det.lng, det.lat);
  renderXqSubPanel(r, dp);
  renderBuyingAdviceUI(r);
  renderCommunityPins();
  if (typeof updateEffectiveLayerOpacities === "function") updateEffectiveLayerOpacities();
  if (typeof updateNavBreadcrumb === "function") updateNavBreadcrumb();
  if (fly && det.lng && det.lat) {
    focusLonLat(det.lng, det.lat, Math.max(state.scale, 28), true);
  }
}

function onTapCommunityPin(xqId, xqC = "") {
  const pinMeta = renderedCommPinsByKey.get(`${xqC}:${xqId}`);
  const targetDist = pinMeta?.dist || (activeId ? placeById.get(activeId) : null);
  if (!targetDist) return;
  if (activeId !== targetDist.id) {
    if (pinMeta?.plateIdx >= 0 && typeof selectStreetPlate === "function") {
      selectStreetPlate(targetDist.id, pinMeta.plateIdx, false);
    } else {
      selectRegion(targetDist.id, false, true);
    }
  }
  const dp = targetDist.sk ? streetPlatesCache?.platesByDistrict?.[targetDist.sk] : null;
  const found = activePlateCommunities.find(x => x.id === xqId)
    || (pinMeta ? { id: pinMeta.id, c: pinMeta.c, n: pinMeta.name, p: pinMeta.price, m: pinMeta.mom } : null);
  if (found) inspectCommunityItem(targetDist, dp, found, false);
}

function onTapResidentialCompound(compKey) {
  const comp = renderedCompoundsByKey.get(compKey);
  if (!comp) return;
  const r = comp.dist || (activeId ? placeById.get(activeId) : null);
  if (!r) return;
  if (comp.plateIdx >= 0 && typeof selectStreetPlate === "function") {
    selectStreetPlate(r.id, comp.plateIdx, false);
  } else if (activeId !== r.id) {
    selectRegion(r.id, false, true);
  }
  const dp = r.sk ? streetPlatesCache?.platesByDistrict?.[r.sk] : null;
  if (comp.matchedItem) {
    inspectCommunityItem(r, dp, comp.matchedItem, false);
  } else {
    selectedCommunityDetail = null;
    selectedMicroCompound = comp;
    ensureViewportMicroArea(comp.center[0], comp.center[1]);
    renderXqSubPanel(r, dp);
    renderMicroFootprintsAndPois();
    if (typeof updateEffectiveLayerOpacities === "function") updateEffectiveLayerOpacities();
    if (typeof updateNavBreadcrumb === "function") updateNavBreadcrumb();
  }
}

if (communityPinLayer) {
  communityPinLayer.addEventListener("mousemove", event => {
    if (dragging || mapShell.classList.contains("isMoving")) return;
    const node = event.target.closest ? event.target.closest(".xqPinNode") : null;
    if (!node) return;
    const xqKey = node.dataset.xqkey || `${node.dataset.xqc}:${node.dataset.xqid}`;
    const pin = renderedCommPinsByKey.get(xqKey);
    if (pin && typeof scheduleHoverRender === "function") {
      scheduleHoverRender(event, () => {
        if (typeof setHoverHighlight === "function") setHoverHighlight(null);
        if (typeof setSubHoverHighlight === "function") setSubHoverHighlight("", "");
        showRichCommunityTooltip(event, {
          key: `xq:${xqKey}`,
          name: pin.name,
          price: pin.price,
          mom: pin.mom,
          detail: pin,
          dist: pin.dist || (activeId ? placeById.get(activeId) : null),
          plateName: pin.plateName,
          lng: pin.lng,
          lat: pin.lat,
          isMatched: true,
        });
      });
    }
  });
  communityPinLayer.addEventListener("mouseleave", () => hideTip());
}

if (microFootprintLayer) {
  microFootprintLayer.addEventListener("mousemove", event => {
    if (dragging || mapShell.classList.contains("isMoving")) return;
    const node = event.target.closest ? event.target.closest(".resCompound") : null;
    if (!node) return;
    const comp = renderedCompoundsByKey.get(node.dataset.compkey);
    if (!comp) return;
    if (typeof scheduleHoverRender === "function") {
      scheduleHoverRender(event, () => {
        if (typeof setHoverHighlight === "function") setHoverHighlight(null);
        if (typeof setSubHoverHighlight === "function") setSubHoverHighlight(comp.d, "", "parcel");
        const freshDet = comp.matchedItem
          ? (xqBrowserCache.details[`${comp.matchedItem.c}:${comp.matchedItem.id}`]?.detail || cityShardCache.get(comp.matchedItem.c)?.details?.[comp.matchedItem.id] || comp.matchedDetail)
          : comp.matchedDetail;
        showRichCommunityTooltip(event, {
          key: `comp:${comp.key}`,
          name: comp.name,
          price: comp.unitPrice,
          mom: comp.matchedItem?.m || freshDet?.mom || "",
          detail: freshDet,
          dist: comp.dist,
          plateName: comp.plateName,
          lng: comp.center[0],
          lat: comp.center[1],
          isMatched: comp.isMatched,
        });
      });
    }
  });
  microFootprintLayer.addEventListener("mouseleave", () => {
    if (typeof setSubHoverHighlight === "function") setSubHoverHighlight("", "");
    hideTip();
  });
}

if (microPoiLayer) {
  microPoiLayer.addEventListener("mousemove", event => {
    if (dragging || mapShell.classList.contains("isMoving")) return;
    const node = event.target.closest ? event.target.closest(".microPoiNode") : null;
    if (!node) return;
    const poi = renderedPoisByKey.get(node.dataset.poikey);
    if (poi && typeof scheduleHoverRender === "function") {
      scheduleHoverRender(event, () => {
        if (typeof setHoverHighlight === "function") setHoverHighlight(null);
        if (typeof setSubHoverHighlight === "function") setSubHoverHighlight("", "");
        showRichPoiTooltip(event, poi);
      });
    }
  });
  microPoiLayer.addEventListener("mouseleave", () => hideTip());
}

function renderLivingCircleCardHtml(gLon, gLat) {
  if (!Number.isFinite(gLon) || !Number.isFinite(gLat)) return "";
  let radiusUsed = 1.2;
  let lc = queryNearbyLivingCircle(gLon, gLat, 1.2);
  const cellLoaded = microCellCache.has(microCellKeyForGcj(gLon, gLat));
  if (!lc.hasData && cellLoaded) {
    lc = queryNearbyLivingCircle(gLon, gLat, 2.0);
    radiusUsed = 2.0;
  }
  if (!lc.hasData) {
    if (cellLoaded) {
      return '<div class="livingBox"><div class="livingCatRow"><b>15分钟生活圈配套：</b><span>周边 2km 暂无公开标注地铁/学校/商超（偏静谧/低密片区，建议结合底图与实地看房核查）</span></div></div>';
    }
    return '<div class="livingBox"><div class="livingCatRow"><b>15分钟生活圈配套：</b><span>正在检索周边 1.2km 地铁、学校、医院、商超与公园...</span></div></div>';
  }
  const fmtD = m => (m >= 1000 ? `${(m / 1000).toFixed(1)}km` : `${m}m`);
  const row = (icon, title, list) => list.length
    ? `<div class="livingCatRow"><b>${icon} ${title} (${list.length})</b><span>${escapeHtml(list.slice(0, 3).map(x => `${x.shortName}(${fmtD(x.distM)})`).join("、"))}</span></div>`
    : "";
  const rowsHtml = [
    row("🚇", "地铁/车站", lc.subway),
    row("🏫", "学校教育", lc.school),
    row("🏥", "医疗医院", lc.hospital),
    row("🛒", "商超菜场", lc.shop),
    row("🌳", "公园绿地", lc.park),
  ].filter(Boolean).join("");
  if (!rowsHtml) return "";
  return '<div class="livingBox"><div style="font-size:11.5px;font-weight:800;color:var(--ink)">15分钟生活圈实测配套（周边 ' + radiusUsed + 'km）</div>' + rowsHtml + '</div>';
}

function renderCommunitySpecCardHtml(xq, platePrice) {
  if (!xq) return "";
  const ageTxt = xq.year ? `${xq.year}年 (${Math.max(0, 2026 - xq.year)}年楼龄)` : "待查";
  const prTxt = xq.plotRatio ? `${xq.plotRatio} ${xq.plotRatio <= 2.5 ? "(低密)" : xq.plotRatio >= 4.5 ? "(高密)" : "(适中)"}` : "待查";
  const scaleTxt = [xq.buildings ? `${xq.buildings}栋` : "", xq.households ? `${xq.households}户` : ""].filter(Boolean).join(" · ") || "待查";
  const alphaPct = xq.price && platePrice ? (((xq.price - platePrice) / platePrice) * 100) : null;
  const alphaStr = alphaPct !== null ? (alphaPct >= 0 ? `较板块 +${alphaPct.toFixed(1)}%` : `较板块 ${alphaPct.toFixed(1)}%`) : "";

  const utilStr = [xq.water, xq.power, xq.heating, xq.gas].filter(Boolean).join(" / ");
  let parkRatioStr = xq.parking || "";
  if (xq.parkingCount && xq.households) {
    const ratio = (xq.parkingCount / xq.households).toFixed(2);
    parkRatioStr = `${xq.parkingCount}位 (1:${ratio}${Number(ratio) >= 1.0 ? " 充足" : " 偏紧"})`;
  }

  const tagParts = [];
  if (utilStr) {
    const isCommercial = /商/.test(utilStr);
    tagParts.push('<span class="xqTag ' + (isCommercial ? "warn" : "good") + '">' + escapeHtml(utilStr) + '</span>');
  }
  if (parkRatioStr) tagParts.push('<span class="xqTag">车位：' + escapeHtml(parkRatioStr) + '</span>');
  if (xq.tenure) tagParts.push('<span class="xqTag">' + escapeHtml(xq.tenure) + '</span>');
  if (xq.rankNote) tagParts.push('<span class="xqTag good">' + escapeHtml(xq.rankNote) + '</span>');
  if (xq.developer) tagParts.push('<span class="xqTag">开发：' + escapeHtml(xq.developer.slice(0, 14)) + '</span>');
  if (xq.propertyCompany) tagParts.push('<span class="xqTag">物业：' + escapeHtml(xq.propertyCompany.slice(0, 14)) + '</span>');

  let scoreBarHtml = "";
  if (xq.subScores) {
    const labels = [["quality", "品质"], ["layout", "户型"], ["traffic", "交通"], ["edu", "教育"], ["life", "生活"]];
    const chips = labels.filter(([k]) => xq.subScores[k]).map(([k, lbl]) =>
      `<span class="xqScoreChip">${lbl} <b>${xq.subScores[k]}</b></span>`
    ).join("");
    if (chips) scoreBarHtml = '<div class="xqScoreBar">' + chips + '</div>';
  }

  const sampleParts = [];
  if (xq.saleSamples?.length) {
    const s = xq.saleSamples[0];
    sampleParts.push(`在售样本：${s.layout} ${s.area}㎡ 约 ${s.totalWan}万`);
  }
  if (xq.rentSamples?.length) {
    const rt = xq.rentSamples[0];
    sampleParts.push(`整租参考：${rt.layout} ¥${fmt(rt.monthly)}/月` + (xq.estRentYield ? `（实算租售比 ${xq.estRentYield}%）` : ""));
  }

  let dealsHtml = "";
  if (xq.dealSamples?.length) {
    dealsHtml = '<div class="xqMiniList"><div style="font-weight:800;color:var(--ink)">近期签约成交参考</div>' +
      xq.dealSamples.slice(0, 2).map(d =>
        `<div class="xqMiniRow"><span>${escapeHtml(d.date)} · ${escapeHtml(d.layout)} ${d.area}㎡</span><b>${d.totalWan}万 (${fmt(d.unitPrice)}元/㎡)</b></div>`
      ).join("") + '</div>';
  }

  let nearHtml = "";
  if (xq.nearbyComms?.length) {
    nearHtml = '<div class="xqMiniList"><div style="font-weight:800;color:var(--ink)">附近同片区小区横向比价</div>' +
      xq.nearbyComms.slice(0, 3).map(nc =>
        `<div class="xqMiniRow"><span>${escapeHtml(nc.name)} (${nc.year}年建)</span><b>${fmt(nc.price)} 元/㎡</b></div>`
      ).join("") + '</div>';
  }

  return '<div class="xqSpecCard">' +
    '<div class="plateHead">' +
      '<span>' + escapeHtml(xq.name) + (xq.rating ? ' <small style="color:var(--brand-ink);font-weight:800">' + xq.rating + "分</small>" : "") + '</span>' +
      '<small>' + (xq.lng ? "已精准落图 GCJ-02" : "小区体检卡") + '</small>' +
    '</div>' +
    '<div style="font-size:12px;color:var(--ink)"><b>' + (xq.price ? fmt(xq.price) + " 元/㎡" : "暂无均价") + '</b>' +
      (alphaStr ? ' · <span style="color:var(--ink-secondary)">' + alphaStr + '</span>' : '') +
      (xq.address ? '<div style="font-size:11px;color:var(--ink-muted);margin-top:2px">地址：' + escapeHtml(xq.address) + '</div>' : '') +
    '</div>' +
    scoreBarHtml +
    '<div class="xqSpecGrid">' +
      '<div class="xqSpecCell"><span>竣工/楼龄</span><b>' + escapeHtml(ageTxt) + '</b></div>' +
      '<div class="xqSpecCell"><span>容积率</span><b>' + escapeHtml(prTxt) + '</b></div>' +
      '<div class="xqSpecCell"><span>绿化率</span><b>' + escapeHtml(xq.greenRate || "待查") + '</b></div>' +
      '<div class="xqSpecCell"><span>建筑结构</span><b>' + escapeHtml(xq.archType || xq.propType || "住宅") + '</b></div>' +
      '<div class="xqSpecCell"><span>社区规模</span><b>' + escapeHtml(scaleTxt) + '</b></div>' +
      '<div class="xqSpecCell"><span>物业费</span><b>' + escapeHtml(xq.propertyFee || "待查") + '</b></div>' +
    '</div>' +
    (tagParts.length ? '<div class="xqTagRow">' + tagParts.join("") + '</div>' : '') +
    (xq.mainLayouts ? '<div style="font-size:11.3px;color:var(--ink-secondary)"><b>主力户型：</b>' + escapeHtml(xq.mainLayouts) + '</div>' : '') +
    (sampleParts.length ? '<div style="font-size:11.5px;color:var(--ink-secondary);line-height:1.45">' + escapeHtml(sampleParts.join(" ｜ ")) + '</div>' : '') +
    dealsHtml +
    renderLivingCircleCardHtml(xq.lng, xq.lat) +
    nearHtml +
  '</div>';
}

function renderMicroCompoundCardHtml(comp, r) {
  if (!comp) return "";
  const uPrice = comp.unitPrice || r?.price || 0;
  const totWan = uPrice ? ((uPrice * calcArea) / 10000).toFixed(1) : "--";
  const mp = uPrice ? Math.round(calcMonthlyPayment(uPrice * calcArea * (1 - calcDown), calcRate, 30)) : 0;
  const yld = typeof effectiveRentYield === "function" ? effectiveRentYield(r) : 2.1;
  const mRent = uPrice && typeof estMonthlyRentFromUnit === "function" ? estMonthlyRentFromUnit(uPrice, yld) : null;
  return '<div class="xqSpecCard">' +
    '<div class="plateHead"><span>小区地块 · ' + escapeHtml(comp.name) + '</span><small>' + (comp.isMatched ? "实测围合地块" : "微区位测算") + '</small></div>' +
    '<div style="font-size:12px;color:var(--ink)"><b>' + (uPrice ? fmt(uPrice) + ' 元/㎡' : '待查') + '</b>' +
      ' <span style="color:var(--ink-muted)">(' + escapeHtml(comp.plateName ? `基于「${comp.plateName}」板块、地铁配套与社区形态微区位参考` : "基于所属区县与周边配套微区位参考") + ')</span></div>' +
    (uPrice ? '<div style="font-size:11.5px;color:var(--ink-secondary)">' + calcArea + '㎡总价约 <b>' + totWan + '万</b> · 月供 <b>¥' + fmt(mp) + '</b>' + (mRent ? ' · 预估月租 <b>¥' + fmt(mRent) + '</b>' : '') + '</div>' : '') +
    renderLivingCircleCardHtml(comp.center?.[0], comp.center?.[1]) +
  '</div>';
}

const PROVINCE_UMBRELLA_CODES = {
  "海南": "hn", "新疆": "xj", "内蒙古": "nm", "西藏": "lasa", "青海": "xn", "宁夏": "yinchuan",
};

function stripEthnicAdminSuffix(name) {
  return String(name || "")
    .replace(/(特别行政区|维吾尔自治区|壮族自治区|回族自治区|自治区|自治州|自治县|自治旗|地区|盟|市|县|区|旗)$/g, "")
    .replace(/(土家族苗族|哈尼族彝族|壮族苗族|苗族侗族|布依族苗族|藏族羌族|蒙古族藏族|傣族景颇族|黎族苗族|傈僳族|柯尔克孜|哈萨克|朝鲜族|蒙古族|土家族|彝族|白族|傣族|藏族|回族|黎族|苗族|瑶族|壮族|满族|侗族)$/g, "");
}

function resolveFangCityInfo(r) {
  if (!r || !streetPlatesCache) return { code: "", altCountyCode: "", isUmbrella: false };
  const dict = streetPlatesCache.cityCodes || {};
  const rawCity = (r.city || r.name || "").replace(/(特别行政区|自治州|地区|盟|市)$/, "");
  const cleanCity = stripEthnicAdminSuffix(r.city || r.name || "");
  const cleanArea = stripEthnicAdminSuffix(r.name || "");
  const altCountyCode = (r.dataLevel !== "city" && cleanArea.length >= 2 && dict[cleanArea]) ? dict[cleanArea] : "";

  const direct = dict[r.city] || dict[rawCity] || dict[cleanCity];
  if (direct) return { code: direct, altCountyCode, isUmbrella: false };

  for (const d of Object.values(streetPlatesCache.platesByDistrict || {})) {
    if (d.code && (d.city === rawCity || (r.city || "").includes(d.city))) {
      return { code: d.code, altCountyCode, isUmbrella: false };
    }
  }
  const provKey = String(r.province || "").replace(/(省|市|壮族自治区|维吾尔自治区|回族自治区|自治区|特别行政区)$/g, "");
  if (PROVINCE_UMBRELLA_CODES[provKey]) {
    return { code: PROVINCE_UMBRELLA_CODES[provKey], altCountyCode, isUmbrella: true };
  }
  return { code: altCountyCode || "", altCountyCode: "", isUmbrella: false };
}

async function discoverDistrictOnDemandHybrid(cityCode, r, altCountyCode = "") {
  const dynKey = r.sk || `${r.city}|${r.name}`;
  const existingDp = streetPlatesCache.platesByDistrict?.[dynKey];
  const dShort = stripEthnicAdminSuffix(r.name) || r.name;

  // 1. Local / Worker Proxy (/api/district)
  if (HAS_LOCAL_API) {
    try {
      const altParam = altCountyCode ? `&altc=${encodeURIComponent(altCountyCode)}` : "";
      const res = await fetch(`/api/district?c=${encodeURIComponent(cityCode)}&d=${encodeURIComponent(r.name)}&anchor=${r.price || 0}${altParam}`);
      if (res.ok && (res.headers.get("content-type") || "").includes("json")) {
        const json = await res.json();
        if (json.ok && json.du) {
          r.sk = dynKey;
          if (!streetPlatesCache.platesByDistrict) streetPlatesCache.platesByDistrict = {};
          const mergedPlates = existingDp?.plates?.length
            ? existingDp.plates.map(pl => ({ ...pl, u: pl.u || (json.plates || []).find(jp => jp.n === pl.n)?.u }))
            : (json.plates || []);
          if (selectedPlateInfo && selectedPlateInfo.distId === r.id && !selectedPlateInfo.u) {
            const foundPl = mergedPlates[selectedPlateInfo.pIdx] || mergedPlates.find(x => x.n === selectedPlateInfo.n);
            if (foundPl?.u) selectedPlateInfo.u = foundPl.u;
          }
          streetPlatesCache.platesByDistrict[dynKey] = {
            city: (r.city || "").replace(/市$/, ""),
            code: json.code || cityCode,
            du: json.du,
            district: r.name,
            scaleFactor: existingDp?.scaleFactor || json.scaleFactor || 1,
            plates: mergedPlates,
          };
          if (json.items?.length) {
            xqBrowserCache.plates[json.du] = { ts: Date.now(), items: json.items.map(x => ({ ...x, p: x.rp || x.p, rp: x.rp || x.p })) };
            persistXqBrowserCache();
          }
          return streetPlatesCache.platesByDistrict[dynKey];
        }
      }
    } catch (_) {}
  }

  // 2. Direct Browser CORS Fallback (for static GitHub Pages)
  try {
    const workerUrl = new URLSearchParams(location.search).get("worker");
    const cityTarget = workerUrl ? `${workerUrl.replace(/\/$/, "")}/raw/city?c=${encodeURIComponent(cityCode)}` : `https://m.fang.com/fangjia/${cityCode}/`;
    const cityHtml = await fetchCorsHtml(cityTarget);
    const re = new RegExp(`href=["']https?:\\/\\/m\\.fang\\.com\\/fangjia\\/(${cityCode}_list_\\d+)\\/["'][^>]*>([\\s\\S]*?)<\\/a>`, "gi");
    let m, matched = null;
    while ((m = re.exec(cityHtml))) {
      const txt = stripTagsClient(m[2]);
      const nm = txt.match(/^(?:\d+)?([^\d\s]+?)(?:\s+([\d,]+)\s*元|\s*$)/);
      if (!nm) continue;
      const dn = nm[1].replace(/房价$/, "").trim();
      if (dn === r.name || dn === dShort || r.name.includes(dn) || dn.includes(dShort)) {
        matched = { du: m[1], fp: nm[2] ? Number(nm[2].replace(/,/g, "")) : null };
        break;
      }
    }
    const finalCode = (!matched && altCountyCode) ? altCountyCode : cityCode;
    const du = matched ? matched.du : `${finalCode}_list_pinggu`;
    let sf = existingDp?.scaleFactor || 1;
    if (!existingDp && matched?.fp > 500 && r.price > 500 && Math.abs(r.price / matched.fp - 1) > 0.05) {
      sf = Number(Math.max(0.72, Math.min(1.38, r.price / matched.fp)).toFixed(3));
    }
    let plates = existingDp?.plates || [];
    if (matched) {
      const dTarget = workerUrl ? `${workerUrl.replace(/\/$/, "")}/raw/plate?u=${encodeURIComponent(du)}` : `https://m.fang.com/fangjia/${du}/`;
      const dHtml = await fetchCorsHtml(dTarget);
      const pRe = /<li[^>]*>\s*<a href=['"]https?:\/\/m\.fang\.com\/fangjia\/([^'"]+_list_\d+_\d+)\/['"][^>]*>[\s\S]*?<h3>([^<]+)<\/h3>[\s\S]*?<div class="price"><span>([\d,]+)<\/span>/gi;
      const discovered = [];
      const seenP = new Set();
      let pm;
      while ((pm = pRe.exec(dHtml)) && discovered.length < 18) {
        const n = stripTagsClient(pm[2]), rp = Number(pm[3].replace(/,/g, ""));
        if (n && rp && !seenP.has(n) && !n.includes("周边")) {
          seenP.add(n);
          discovered.push({ n, u: pm[1].trim(), p: Math.round(rp * sf), rp: sf !== 1 ? rp : undefined });
        }
      }
      plates = plates.length
        ? plates.map(pl => ({ ...pl, u: pl.u || discovered.find(dp2 => dp2.n === pl.n)?.u }))
        : discovered;
      if (selectedPlateInfo && selectedPlateInfo.distId === r.id && !selectedPlateInfo.u) {
        const foundPl = plates[selectedPlateInfo.pIdx] || plates.find(x => x.n === selectedPlateInfo.n);
        if (foundPl?.u) selectedPlateInfo.u = foundPl.u;
      }
      const rawItems = parsePlateCommunitiesHtml(dHtml, 1).map(x => ({ ...x, rp: x.p }));
      if (rawItems.length) {
        xqBrowserCache.plates[du] = { ts: Date.now(), items: rawItems };
        persistXqBrowserCache();
      }
    }
    r.sk = dynKey;
    if (!streetPlatesCache.platesByDistrict) streetPlatesCache.platesByDistrict = {};
    streetPlatesCache.platesByDistrict[dynKey] = { city: (r.city || "").replace(/市$/, ""), code: finalCode, du, district: r.name, scaleFactor: sf, plates };
    return streetPlatesCache.platesByDistrict[dynKey];
  } catch (_) {}
  return null;
}

function resolveTargetXqScope(r, dp) {
  const cInfo = resolveFangCityInfo(r);
  const cityCode = dp?.code || cInfo.code;
  const sp = selectedPlateInfo && selectedPlateInfo.distId === r.id ? selectedPlateInfo : null;

  // Trigger on-demand discovery if:
  // 1) A street plate is clicked whose `.u` slug wasn't indexed yet (e.g. Xiangyang), OR
  // 2) A district/county (or provincial-direct county under an umbrella province like Hainan Lingshui) has no `dp` yet
  const needsDiscovery = !!cityCode && (
    (sp && !sp.u) ||
    (!dp && (r.dataLevel !== "city" || cInfo.isUmbrella))
  );
  if (needsDiscovery && !discoveredDistrictAttempted.has(`${r.id}:${cityCode}`)) {
    return { slug: "", label: r.name, code: cityCode, altCountyCode: cInfo.altCountyCode, refPrice: r.price, sf: 1, needsDiscovery: true };
  }

  if (sp) {
    const slug = sp.u || dp?.du || (cityCode ? `${cityCode}_list_pinggu` : "");
    return { slug, label: sp.u ? sp.n : r.name, code: cityCode, refPrice: sp.p || r.price, sf: dp?.scaleFactor || 1 };
  }
  if (r.dataLevel === "city" && !dp?.du) {
    return { slug: cityCode ? `${cityCode}_list_pinggu` : "", label: `${r.name}热门`, code: cityCode, refPrice: r.price, sf: 1 };
  }
  if (dp?.du) {
    return { slug: dp.du, label: `${r.name}`, code: cityCode, refPrice: r.price, sf: dp.scaleFactor || 1 };
  }
  if (dp?.plates?.[0]?.u) {
    return { slug: dp.plates[0].u, label: dp.plates[0].n, code: cityCode, refPrice: dp.plates[0].p || r.price, sf: dp.scaleFactor || 1 };
  }
  return { slug: cityCode ? `${cityCode}_list_pinggu` : "", label: r.name, code: cityCode, refPrice: r.price, sf: 1 };
}

function renderXqSubPanel(r, dp) {
  const mount = document.getElementById("xqMount");
  if (!mount) return;
  const scope = resolveTargetXqScope(r, dp);

  if (scope.needsDiscovery) {
    const attemptKey = `${r.id}:${scope.code}`;
    discoveredDistrictAttempted.add(attemptKey);
    mount.innerHTML = '<div class="xqBox"><div class="plateHead"><span>正在自动检索「' + escapeHtml(r.name) + '」街道与代表小区...</span><small>按需自动获取</small></div></div>';
    discoverDistrictOnDemandHybrid(scope.code, r, scope.altCountyCode).then(foundDp => {
      if (activeId !== r.id) return;
      if (foundDp) mountDistrictPlatesUI(r);
      else renderXqSubPanel(r, dp);
    });
    return;
  }

  if (!scope.slug) {
    mount.innerHTML = selectedMicroCompound ? '<div class="xqBox">' + renderMicroCompoundCardHtml(selectedMicroCompound, r) + '</div>' : "";
    return;
  }

  if (activePlateSlug !== scope.slug) {
    mount.innerHTML = (selectedMicroCompound ? '<div class="xqBox">' + renderMicroCompoundCardHtml(selectedMicroCompound, r) + '</div>' : "") +
      '<div class="xqBox"><div class="plateHead"><span>正在按需获取「' + escapeHtml(scope.label) + '」代表小区...</span><small>轻量请求 &lt;35KB</small></div></div>';
    const reqSlug = scope.slug;
    loadPlateCommunitiesHybrid(reqSlug, scope.code, scope.sf, { distId: r.id, plateIdx: selectedPlateInfo?.pIdx ?? -1, plateName: scope.label }).then(res => {
      const curDp = r.sk ? streetPlatesCache?.platesByDistrict?.[r.sk] : dp;
      const latestScope = resolveTargetXqScope(r, curDp);
      if (activeId !== r.id || latestScope.slug !== reqSlug) return;
      activePlateSlug = reqSlug;
      activePlateCommunities = res.items;
      activePlateSourceTag = res.sourceTag;
      renderXqSubPanel(r, curDp);
      renderCommunityPins();
    });
    return;
  }

  if (!activePlateCommunities.length) {
    mount.innerHTML = (selectedMicroCompound ? '<div class="xqBox">' + renderMicroCompoundCardHtml(selectedMicroCompound, r) + '</div>' : "") +
      '<div class="xqBox"><div class="plateHead"><span>「' + escapeHtml(scope.label) + '」小区行情</span><small>' + escapeHtml(activePlateSourceTag) + '</small></div><div style="font-size:11.5px;color:var(--ink-muted)">暂未获取到该区域公开小区明细。</div></div>';
    return;
  }

  const isRent = typeof userIntent !== "undefined" && userIntent === "rent";
  const useYld = typeof effectiveRentYield === "function" ? effectiveRentYield(r) : 2.1;
  const specHtml = selectedCommunityDetail
    ? renderCommunitySpecCardHtml(selectedCommunityDetail, scope.refPrice)
    : (selectedMicroCompound ? renderMicroCompoundCardHtml(selectedMicroCompound, r) : "");
  mount.innerHTML =
    '<div class="xqBox">' +
      '<div class="plateHead"><span>「' + escapeHtml(scope.label) + '」代表小区 (' + activePlateCommunities.length + ')</span><small>' + escapeHtml(activePlateSourceTag) + ' · 点击看楼龄与落图</small></div>' +
      specHtml +
      '<div class="xqRows">' +
      activePlateCommunities.map((it, idx) => {
        const diff = scope.refPrice ? Math.round(((it.p - scope.refPrice) / scope.refPrice) * 100) : 0;
        const alphaBadge = diff <= -10
          ? `<span class="levelBadge district">低${Math.abs(diff)}%</span>`
          : diff >= 12
            ? `<span class="levelBadge supplement">高${diff}%</span>`
            : `<span class="levelBadge">适中</span>`;
        const isAct = selectedCommunityDetail && selectedCommunityDetail.id === it.id;
        const dispPrice = isRent && typeof estMonthlyRentFromUnit === "function"
          ? fmtRentShort(estMonthlyRentFromUnit(it.p, useYld))
          : fmtWan(it.p);
        return '<div class="xqRow' + (isAct ? " active" : "") + '" data-xq-idx="' + idx + '">' +
          '<span class="rankNum">' + (idx + 1) + '</span>' +
          '<span class="xqName">' + escapeHtml(it.n) + '</span>' +
          alphaBadge +
          '<span class="price">' + dispPrice + '</span>' +
          '<span class="iconAct">' + (loadingCommunityId === it.id ? "加载..." : "体检") + '</span></div>';
      }).join("") +
      '</div></div>';

  mount.querySelectorAll(".xqRow").forEach(row => {
    row.onclick = () => inspectCommunityItem(r, dp, activePlateCommunities[Number(row.dataset.xqIdx)], true);
  });
}

function mountPlateCommunitiesUI(r, dp) {
  const scope = resolveTargetXqScope(r, dp);
  if (scope.slug !== activePlateSlug) {
    activePlateSlug = "";
    activePlateCommunities = [];
    selectedCommunityDetail = null;
  }
  if (selectedMicroCompound && selectedMicroCompound.dist?.id !== r.id) {
    selectedMicroCompound = null;
  }
  renderXqSubPanel(r, dp);
  renderBuyingAdviceUI(r);
  renderCommunityPins();
}

// ============================================================================
// 5-Dimension Quantitative Home-Buying Diagnostic Engine + Optional BYOK AI
// ============================================================================

function findCommuteAlternatives(r, maxKm = 28) {
  if (!r?.price) return [];
  const [lon, lat] = svgToLonLat(r.cx, r.cy);
  const alts = [];
  for (let i = 0; i < places.length; i += 1) {
    const cand = places[i];
    if (!cand.price || cand.id === r.id || isInherited(cand)) continue;
    if (cand.dataLevel === "city" && coveredProvinces.has(cand.province)) continue;
    const [cLon, cLat] = svgToLonLat(cand.cx, cand.cy);
    const dKm = haversineKm(lon, lat, cLon, cLat);
    if (dKm >= 4 && dKm <= maxKm && cand.price <= r.price * 0.76) {
      alts.push({ cand, dKm, savePct: Math.round((1 - cand.price / r.price) * 100) });
    }
  }
  alts.sort((a, b) => a.dKm - b.dKm || b.savePct - a.savePct);
  return alts.slice(0, 3);
}

const DIAG_ICONS = {
  val: '<svg viewBox="0 0 24 24"><path d="M3 17l6-6 4 4 8-8"/><path d="M14 7h7v7"/></svg>',
  spread: '<svg viewBox="0 0 24 24"><path d="M7 17L17 7"/><circle cx="7.5" cy="7.5" r="2.5"/><circle cx="16.5" cy="16.5" r="2.5"/></svg>',
  cash: '<svg viewBox="0 0 24 24"><rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>',
  life: '<svg viewBox="0 0 24 24"><path d="M12 22s7-5.5 7-12a7 7 0 1 0-14 0c0 6.5 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/></svg>',
  commute: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="1"/></svg>',
};

function computeFiveDimAxes(r, sp, xq, isRent) {
  if (xq?.subScores && Object.keys(xq.subScores).length >= 4) {
    const ss = xq.subScores;
    return [
      { label: "品质", score: Math.round((ss.quality || 7) * 10) },
      { label: "户型", score: Math.round((ss.layout || 7) * 10) },
      { label: "交通", score: Math.round((ss.traffic || 7) * 10) },
      { label: "教育", score: Math.round((ss.edu || 7) * 10) },
      { label: "生活", score: Math.round((ss.life || 7) * 10) },
    ];
  }
  const pti = Number.isFinite(r?.priceToIncome) ? r.priceToIncome : 12;
  const yld = xq?.estRentYield || (typeof effectiveRentYield === "function" ? effectiveRentYield(r) : r?.rentYield) || 2.1;
  const dd = Number.isFinite(r?.drawdownPct) ? r.drawdownPct : -18;
  const refLon = xq?.lng ?? selectedMicroCompound?.center?.[0];
  const refLat = xq?.lat ?? selectedMicroCompound?.center?.[1];
  const lc = Number.isFinite(refLon) && Number.isFinite(refLat) ? queryNearbyLivingCircle(refLon, refLat, 1.2) : null;
  const lifeScore = lc?.hasData
    ? Math.min(96, 48 + (lc.subway.length ? 22 : 0) + Math.min(12, lc.school.length * 4) + Math.min(8, lc.shop.length * 3) + Math.min(8, (lc.hospital.length + lc.park.length) * 4))
    : (xq?.rating ? Math.round(xq.rating * 10) : 68);
  const qualScore = xq?.year
    ? Math.max(35, Math.min(95, 86 - Math.max(0, 2026 - xq.year - 6) * 2 - (xq.plotRatio > 4.2 ? 12 : xq.plotRatio && xq.plotRatio <= 2.5 ? -8 : 0)))
    : (r?.dataLevel === "district" ? 72 : 66);

  if (isRent) {
    const unitP = xq?.price || sp?.p || r?.price || 20000;
    const mRent = typeof estMonthlyRentFromUnit === "function" ? estMonthlyRentFromUnit(unitP, yld, rentLayout) : 3000;
    const eqSqm = (typeof RENT_LAYOUTS !== "undefined" && RENT_LAYOUTS[rentLayout]?.eqSqm) || 65;
    const mort = calcMonthlyPayment(unitP * eqSqm * (1 - calcDown), calcRate, 30);
    const ratio = mort / Math.max(1, mRent);
    return [
      { label: "租金亲民", score: Math.round(Math.max(20, Math.min(96, 102 - mRent / 95))) },
      { label: "租买划算", score: Math.round(Math.max(25, Math.min(96, 35 + ratio * 22))) },
      { label: "租售现金", score: Math.round(Math.max(22, Math.min(95, yld * 26))) },
      { label: "生活配套", score: Math.round(lifeScore) },
      { label: "居住品质", score: Math.round(qualScore) },
    ];
  }
  const sAfford = Math.round(Math.max(18, Math.min(96, ((24 - pti) / 19) * 100)));
  const sYield = Math.round(Math.max(20, Math.min(96, ((yld - 0.8) / 3.2) * 100)));
  const sSafety = Math.round(Math.max(24, Math.min(96, ((-dd - 2) / 40) * 100)));
  const relDiff = sp?.p && r?.price ? ((sp.p - r.price) / r.price) : 0;
  const sPrice = Math.round(Math.max(28, Math.min(94, 70 - relDiff * 65)));
  return [
    { label: "负担友好", score: sAfford },
    { label: "租金安全", score: sYield },
    { label: "回撤空间", score: sSafety },
    { label: "板块比价", score: sPrice },
    { label: "配套品质", score: Math.round((lifeScore + qualScore) / 2) },
  ];
}

function renderFiveDimRadarSvg(axes) {
  if (!Array.isArray(axes) || axes.length !== 5) return "";
  const cx = 63, cy = 60, R = 42;
  const ptAt = (i, frac) => {
    const ang = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
    return [cx + Math.cos(ang) * R * frac, cy + Math.sin(ang) * R * frac];
  };
  const ringPoly = f => axes.map((_, i) => ptAt(i, f).map(n => n.toFixed(1)).join(",")).join(" ");
  const dataPoly = axes.map((a, i) => ptAt(i, Math.max(0.15, Math.min(1, a.score / 100))).map(n => n.toFixed(1)).join(",")).join(" ");
  const spokes = axes.map((_, i) => {
    const [x, y] = ptAt(i, 1);
    return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="var(--line-strong)" stroke-width="0.8" opacity="0.7"/>`;
  }).join("");
  const dots = axes.map((a, i) => {
    const [x, y] = ptAt(i, Math.max(0.15, Math.min(1, a.score / 100)));
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.6" fill="var(--brand)"/>`;
  }).join("");
  const labels = axes.map((a, i) => {
    const [x, y] = ptAt(i, 1.26);
    const anc = Math.abs(x - cx) < 6 ? "middle" : x > cx ? "start" : "end";
    return `<text x="${x.toFixed(1)}" y="${(y + 3).toFixed(1)}" text-anchor="${anc}" font-size="9.5" font-weight="750" fill="var(--ink-secondary)">${escapeHtml(a.label)}</text>`;
  }).join("");

  const bars = axes.map(a => {
    const col = a.score >= 72 ? "#0c7b5e" : a.score >= 52 ? "#0c6e8c" : "#d97706";
    return `<div class="radarBarRow"><span>${escapeHtml(a.label)}</span><div class="radarBarTrack"><div class="radarBarFill" style="width:${a.score}%;background:${col}"></div></div><b>${a.score}</b></div>`;
  }).join("");

  return '<div class="radarWrap">' +
    `<svg class="radarSvg" viewBox="0 0 126 118" aria-label="五维评估雷达图">` +
      `<polygon points="${ringPoly(1)}" fill="none" stroke="var(--line-strong)" stroke-width="0.9"/>` +
      `<polygon points="${ringPoly(0.66)}" fill="none" stroke="var(--line)" stroke-width="0.8" stroke-dasharray="2 2"/>` +
      `<polygon points="${ringPoly(0.33)}" fill="none" stroke="var(--line)" stroke-width="0.8"/>` +
      spokes +
      `<polygon points="${dataPoly}" fill="var(--brand)" fill-opacity="0.24" stroke="var(--brand)" stroke-width="1.8" stroke-linejoin="round"/>` +
      dots + labels +
    '</svg>' +
    '<div class="radarBars">' + bars + '</div>' +
  '</div>';
}

function generateQuantitativeAdvice(r) {
  if (!r || !r.price) return null;
  const sp = selectedPlateInfo && selectedPlateInfo.distId === r.id ? selectedPlateInfo : null;
  const xq = selectedCommunityDetail;
  const targetPrice = xq?.price || sp?.p || r.price;
  const targetName = xq?.name ? `${sp?.n || r.name}·${xq.name}` : (sp?.n ? `${r.name}·${sp.n}板块` : (r.city === r.name ? r.name : `${r.city}${r.name}`));

  const dd = Number.isFinite(r.drawdownPct) ? r.drawdownPct : (r.peakPrice ? Number((((r.price - r.peakPrice) / r.peakPrice) * 100).toFixed(1)) : null);
  const yld = xq?.estRentYield || r.rentYield || null;
  const pti = r.priceToIncome || null;
  const spread = r.newPrice && r.price ? Number((((r.newPrice - r.price) / r.price) * 100).toFixed(1)) : null;

  let verdict = "均衡自住片区";
  let verdictCls = "levelBadge district";
  if (xq?.year && xq.year < 2003 && (xq.plotRatio || 3) > 3.8) {
    verdict = "老龄高密折价 · 慎加高杠杆";
    verdictCls = "levelBadge inherited";
  } else if (xq?.year && xq.year >= 2014 && (xq.plotRatio || 3) <= 3.2 && sp?.p && xq.price <= sp.p * 0.95) {
    verdict = "板块内次新低密高性价比";
    verdictCls = "levelBadge district";
  } else if (dd !== null && dd <= -28 && yld && yld >= 2.4) {
    verdict = "深度回调 + 租金安全垫较厚";
    verdictCls = "levelBadge district";
  } else if (pti && pti >= 20 && (!yld || yld < 1.8)) {
    verdict = "高溢价核心资产 · 宜长持忌短炒";
    verdictCls = "levelBadge supplement";
  } else if (pti && pti <= 8.5 && (yld || 0) >= 2.5) {
    verdict = "低负担高租售比 · 刚需友好";
    verdictCls = "levelBadge district";
  }

  const cards = [];

  // 1. Valuation & Cycle Position
  const valParts = [];
  let valHeadline = "区间估值中性";
  let valTone = "";
  if (xq && sp?.p) {
    const diff = Number((((xq.price - sp.p) / sp.p) * 100).toFixed(1));
    valHeadline = diff <= -6 ? `低于板块均价 ${Math.abs(diff)}%` : diff >= 10 ? `高于板块均价 +${diff}%` : "贴合板块主流价";
    valTone = diff <= -6 ? "good" : diff >= 15 ? "warn" : "";
    valParts.push(`小区相对「${sp.n}」${diff >= 0 ? "溢价 +" + diff : "折价 " + diff}%`);
  } else if (sp && r.price) {
    const diff = Number((((sp.p - r.price) / r.price) * 100).toFixed(1));
    valHeadline = diff <= -10 ? `区县洼地板块 (${diff}%)` : diff >= 10 ? `核心溢价板块 (+${diff}%)` : "区县主流价格带";
    valTone = diff <= -10 ? "good" : "";
    valParts.push(`「${sp.n}」较全区${diff >= 0 ? "高 +" + diff : "低 " + diff}%`);
  }
  if (dd !== null) {
    if (!valParts.length) valHeadline = dd <= -30 ? `距高点深跌 ${dd}%` : dd <= -18 ? `中段回调 ${dd}%` : `价格抗跌 (${dd}%)`;
    if (dd <= -30) valTone = "good";
    valParts.push(`近十年回撤 ${dd}%（${dd <= -30 ? "泡沫消化较充分" : dd <= -18 ? "中段回调水位" : "抗跌韧性较强"}）`);
  }
  if (valParts.length) cards.push({ icon: "val", tag: "估值水位", tone: valTone, title: valHeadline, detail: valParts.join("；") });

  // 2. New vs Resale Strategy
  if (spread !== null) {
    const isInv = spread <= -6, isPrem = spread >= 15;
    cards.push({
      icon: "spread",
      tag: "一二手策略",
      tone: isInv ? "good" : isPrem ? "warn" : "",
      title: isInv ? `新房倒挂 ${spread}% · 可同步打新比价` : isPrem ? `新盘溢价 +${spread}% · 优先淘次新二手` : `价差温和 (${spread >= 0 ? "+" : ""}${spread}%) · 按需选现房`,
      detail: isInv
        ? "核查新盘通勤距离与交付配套兑现期，兼顾次新二手比价。"
        : isPrem
          ? "同地段 5～10 年次新二手单价优势大、即买即住无期房风险。"
          : "首套刚需优选成熟存量现房，改善置换关注高得房率新盘。",
    });
  }

  // 3. Cashflow & Rental Safety Cushion
  if (yld) {
    const gap = (yld - calcRate).toFixed(2);
    const strong = yld >= calcRate, mid = yld >= 2.1;
    cards.push({
      icon: "cash",
      tag: "租售现金流",
      tone: strong ? "good" : mid ? "" : "warn",
      title: strong ? `租售比 ${yld}% ≥ 房贷利率 · 持有安全` : mid ? `租售比 ${yld}% · 稳健平衡带` : `租售比 ${yld}% 偏低 · 重自住轻收租`,
      detail: strong
        ? `租金回报已覆盖 ${calcRate}% 贷款利率，下行安全垫扎实。`
        : mid
          ? `与商贷利差 ${gap}%，建议首付 ≥20% 控制月供压力。`
          : "定价主要由核心产业/配套预期支撑，自住宜留足现金流冗余。",
    });
  }

  // 4. Physical Building Checkup
  if (xq && (xq.year || xq.plotRatio || xq.archType || xq.water || xq.power || xq.parkingCount)) {
    const checks = [];
    const age = xq.year ? 2026 - xq.year : null;
    let tone = "";
    if (age !== null) {
      if (age >= 22) { checks.push(`${age}年老龄盘（核查可贷年限与管线）`); tone = "warn"; }
      else if (age <= 10) { checks.push(`${xq.year}年次新盘`); tone = "good"; }
      else checks.push(`${xq.year}年成熟社区`);
    }
    if (xq.plotRatio) {
      if (xq.plotRatio > 4.2) { checks.push(`容积率${xq.plotRatio}偏高（测早高峰等梯）`); tone = "warn"; }
      else if (xq.plotRatio <= 2.5) checks.push(`容积率${xq.plotRatio}低密舒适`);
    }
    if (xq.water || xq.power) {
      const utilTxt = [xq.water, xq.power].filter(Boolean).join("/");
      if (/商/.test(utilTxt)) { checks.push(`「${utilTxt}」需核查产权与落户税费`); tone = "warn"; }
      else checks.push(`已核实「${utilTxt}」住宅标准`);
    }
    if (xq.parkingCount && xq.households) {
      const pr = xq.parkingCount / xq.households;
      checks.push(pr >= 1.0 ? `车位配比约 1:${pr.toFixed(2)} 较充足` : `车位配比仅 1:${pr.toFixed(2)} 偏紧`);
    }
    if (xq.archType) checks.push(xq.archType);
    cards.push({ icon: "check", tag: "小区实勘", tone, title: checks[0] || "小区物理体检", detail: checks.join(" · ") });
  } else {
    cards.push({
      icon: "check",
      tag: "挑房避坑",
      tone: "",
      title: "优先「2012年后 · 容积率≤3.5 · 民水民电」次新盘",
      detail: "近地铁 800m 内品牌物业三房流动性显著优于老龄高密塔楼。",
    });
  }

  // 4.5 15-Minute Living Circle
  const refLon = xq?.lng ?? selectedMicroCompound?.center?.[0];
  const refLat = xq?.lat ?? selectedMicroCompound?.center?.[1];
  if (Number.isFinite(refLon) && Number.isFinite(refLat)) {
    const lc = queryNearbyLivingCircle(refLon, refLat, 1.2);
    if (lc.hasData) {
      const walkMin = lc.subway.length ? Math.max(2, Math.round(lc.subway[0].distM / 75)) : null;
      const head = lc.subway.length ? `近地铁「${lc.subway[0].shortName}」${lc.subway[0].distM}m（步行${walkMin}分）` : "1.5km 内暂无地铁 · 宜自驾/公交";
      const sub = [
        lc.school.length ? `学校 ${lc.school.length} 所（最近 ${lc.school[0].shortName} ${lc.school[0].distM}m）` : "",
        lc.hospital.length ? `医疗 ${lc.hospital[0].shortName}(${lc.hospital[0].distM}m)` : "",
        lc.shop.length + lc.park.length ? `商超/公园 ${lc.shop.length + lc.park.length} 处` : "",
      ].filter(Boolean).join(" · ");
      cards.push({ icon: "life", tag: "15分生活圈", tone: lc.subway.length ? "good" : "", title: head, detail: sub || "周边生活配套已实测标注在地图上。" });
    }
  }

  const alts = findCommuteAlternatives(r, 28);
  const axes = computeFiveDimAxes(r, sp, xq, false);
  return { targetName, targetPrice, verdict, verdictCls, axes, cards, alts };
}

function renderBuyingAdviceUI(r) {
  const mount = document.getElementById("adviceMount");
  if (!mount) return;
  const isRent = typeof userIntent !== "undefined" && userIntent === "rent" && typeof generateRentalAdvice === "function";
  const diag = isRent ? generateRentalAdvice(r) : generateQuantitativeAdvice(r);
  if (!diag) { mount.innerHTML = ""; return; }

  let savedAi = { url: "https://api.deepseek.com/chat/completions", model: "deepseek-chat", key: "", brief: "" };
  try {
    const raw = JSON.parse(localStorage.getItem("atlas-ai-cfg") || "null");
    if (raw) savedAi = { ...savedAi, ...raw };
  } catch (_) {}

  const cardsHtml = (diag.cards || []).map(c =>
    '<div class="diagCard">' +
      '<span class="diagIcon ' + (c.tone || "") + '">' + (DIAG_ICONS[c.icon] || DIAG_ICONS.check) + '</span>' +
      '<div class="diagBody">' +
        '<div class="diagHead"><span class="diagTag">' + escapeHtml(c.tag) + '</span><span>' + escapeHtml(c.title) + '</span></div>' +
        '<div class="diagDetail">' + escapeHtml(c.detail) + '</div>' +
      '</div>' +
    '</div>'
  ).join("");

  const altHtml = diag.alts?.length
    ? '<div class="diagCard">' +
        '<span class="diagIcon good">' + DIAG_ICONS.commute + '</span>' +
        '<div class="diagBody">' +
          '<div class="diagHead"><span class="diagTag">25km通勤省钱平替</span><span>周边低价替换参考</span></div>' +
          '<div class="diagDetail">' +
            diag.alts.map(a => {
              const costTag = isRent && a.altRent ? `约¥${fmt(a.altRent)}/月` : fmtWan(a.cand.price);
              return `<button type="button" class="linkBtn advAltBtn" data-id="${a.cand.id}">${escapeHtml(a.cand.city.replace(/市$/, "") + "·" + a.cand.name)}（${a.dKm.toFixed(0)}km · ${costTag} · 省${a.savePct}%）</button>`;
            }).join(" · ") +
          '</div>' +
        '</div>' +
      '</div>'
    : "";

  const radarHtml = diag.axes?.length ? renderFiveDimRadarSvg(diag.axes) : "";
  const boxTitle = isRent ? `局部租住诊断 · ${diag.targetName}` : `局部置业诊断 · ${diag.targetName}`;
  const aiPlaceholder = isRent
    ? "输入您的租房需求：如 月租预算2500元、南山科技园上班、独居注重安静安全"
    : "输入您的买房需求：如 总预算300万、海淀通勤、首套三房兼顾学区";

  mount.innerHTML =
    '<div class="adviceBox">' +
      '<div class="adviceHead">' +
        '<span class="adviceTitle">' + escapeHtml(boxTitle) + '</span>' +
        '<span class="' + diag.verdictCls + '">' + escapeHtml(diag.verdict) + '</span>' +
      '</div>' +
      radarHtml +
      '<div class="diagCardList">' + cardsHtml + altHtml + '</div>' +
      '<details class="calcBox" style="padding:8px 10px">' +
        '<summary><span>AI 定制' + (isRent ? "租房" : "看房") + '顾问（结合个人需求与实测数据深度推演）</span><span>展开 ▾</span></summary>' +
        '<div class="aiForm">' +
          '<input id="aiUserBrief" class="aiInput" type="text" placeholder="' + aiPlaceholder + '" value="' + escapeHtml(savedAi.brief) + '">' +
          '<div class="aiGrid2">' +
            '<input id="aiApiUrl" class="aiInput" type="url" placeholder="兼容OpenAI接口地址" value="' + escapeHtml(savedAi.url) + '">' +
            '<input id="aiApiModel" class="aiInput" type="text" placeholder="模型名 (如 deepseek-chat)" value="' + escapeHtml(savedAi.model) + '">' +
          '</div>' +
          '<div style="display:flex;gap:6px;align-items:center">' +
            '<input id="aiApiKey" class="aiInput" type="password" placeholder="填写您的 API Key（仅保存在本地浏览器）" value="' + escapeHtml(savedAi.key) + '">' +
            '<button type="button" class="miniBtn active" id="runAiAdvisorBtn">生成建议</button>' +
          '</div>' +
          '<div id="aiAdvisorOut" style="display:none" class="aiOutput"></div>' +
        '</div>' +
      '</details>' +
    '</div>';

  mount.querySelectorAll(".advAltBtn").forEach(btn => {
    btn.onclick = () => locateRegion(btn.dataset.id);
  });

  const runBtn = document.getElementById("runAiAdvisorBtn");
  if (runBtn) {
    runBtn.onclick = async () => {
      const url = document.getElementById("aiApiUrl").value.trim();
      const model = document.getElementById("aiApiModel").value.trim();
      const key = document.getElementById("aiApiKey").value.trim();
      const brief = document.getElementById("aiUserBrief").value.trim() || (isRent ? "通勤方便、性价比高、民水民电，请给出租房选点与签约避坑建议" : "自住兼顾保值，请给出客观选筹、谈判与避坑建议");
      const outEl = document.getElementById("aiAdvisorOut");
      if (!key || !url) {
        showToast("请先填写兼容 OpenAI 格式的 API Key 与接口地址");
        return;
      }
      try { localStorage.setItem("atlas-ai-cfg", JSON.stringify({ url, model, key, brief })); } catch (_) {}
      outEl.style.display = "block";
      outEl.textContent = "正在结合当前区域、板块与小区的实测多维数据为您推演方案...";
      runBtn.disabled = true;

      const contextPacket = {
        intent: isRent ? "租房居住" : "买房置业",
        region: { province: r.province, city: r.city, name: r.name, resalePrice: r.price, newPrice: r.newPrice, yoy: r.yoy, rentYield: r.rentYield, estMonthlyRent2BR: typeof estPlaceMonthlyRent === "function" ? estPlaceMonthlyRent(r, "two") : null, priceToIncome: r.priceToIncome, drawdownFromPeakPct: r.drawdownPct },
        selectedStreetPlate: selectedPlateInfo?.distId === r.id ? { name: selectedPlateInfo.n, price: selectedPlateInfo.p, mom: selectedPlateInfo.m } : null,
        topCommunitiesInPlate: activePlateCommunities.slice(0, 8).map(c => ({ name: c.n, price: c.p, mom: c.m })),
        selectedCommunity: selectedCommunityDetail ? { name: selectedCommunityDetail.name, price: selectedCommunityDetail.price, year: selectedCommunityDetail.year, plotRatio: selectedCommunityDetail.plotRatio, greenRate: selectedCommunityDetail.greenRate, archType: selectedCommunityDetail.archType, water: selectedCommunityDetail.water, power: selectedCommunityDetail.power, parking: selectedCommunityDetail.parking, parkingCount: selectedCommunityDetail.parkingCount, households: selectedCommunityDetail.households, subScores: selectedCommunityDetail.subScores, propertyFee: selectedCommunityDetail.propertyFee, estRentYield: selectedCommunityDetail.estRentYield, livingCircle1200m: selectedCommunityDetail.lng && selectedCommunityDetail.lat ? queryNearbyLivingCircle(selectedCommunityDetail.lng, selectedCommunityDetail.lat, 1.2) : null } : null,
        commuteAlternatives25km: diag.alts.map(a => ({ name: `${a.cand.city}${a.cand.name}`, distKm: Number(a.dKm.toFixed(1)), price: a.cand.price, savePct: a.savePct })),
      };

      try {
        const sysPrompt = isRent
          ? "你是一位贴心、客观的中国城市租房与居住规划顾问。必须严格依据提供的实测JSON数据作答，严禁编造虚假租金。请分4点通俗易懂地输出：1.房租预算与通勤匹配度；2.候选街道/小区租住优缺点；3.租房vs买房现阶段建议；4.看房签约防坑要点与周边省钱平替。"
          : "你是一位严谨、客观的中国房产空间数据分析师。必须严格依据提供的实测JSON数据作答，严禁编造虚假房价。请分4点通俗易懂地输出：1.预算与板块匹配度；2.候选小区优劣势与挑房要点；3.议价与时机策略；4.通勤平替方案。";
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
          body: JSON.stringify({
            model,
            temperature: 0.35,
            messages: [
              { role: "system", content: sysPrompt },
              { role: "user", content: `用户需求：${brief}\n当前局部实测数据JSON：${JSON.stringify(contextPacket)}` },
            ],
          }),
        });
        const j = await res.json();
        const reply = j.choices?.[0]?.message?.content;
        outEl.textContent = reply || ("接口返回异常：" + JSON.stringify(j).slice(0, 220));
      } catch (err) {
        outEl.textContent = "请求失败：" + err.message;
      } finally {
        runBtn.disabled = false;
      }
    };
  }
}
