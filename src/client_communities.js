// Community sources, normalized name matches and the bounded local cache.
const communityPinLayer = document.getElementById("communityPinLayer");
const microFootprintLayer = document.getElementById("microFootprintLayer");
const compoundLabelLayer = document.getElementById("compoundLabelLayer");
const microPoiLayer = document.getElementById("microPoiLayer");
const metroLineLayer = document.getElementById("metroLineLayer");
const metroStationLayer = document.getElementById("metroStationLayer");
const XQ_CACHE_KEY = "atlas-xq-cache-v3";
const MICRO_CACHE_KEY = "atlas-micro-v1";
const XQ_TTL_MS = 7 * 24 * 3600 * 1000;
const cityShardCache = new Map();
const cityShardLoading = new Map();
const plateCommunitiesMemory = new Map();
const microCellCache = new Map();
const microCellLoading = new Set();
const revGeoCache = new Map();
const revGeoInFlight = new Set();
const visibleCommunityPins = new Map();
const renderedCommPinsByKey = new Map();
const renderedCompoundsByKey = new Map();
const renderedPoisByKey = new Map();
const renderedMetroStationsByKey = new Map();
let metroVisible = true;
let metroNetworkCache = null;
let metroNetworkLoading = null;
let lastMetroLineKey = "";

// Geometry, matches and paint are derived state. Never restore them as trusted inputs.
function skipComputedFields(key, value) { return key.startsWith("_") ? undefined : value; }

const xqBrowserCache = { plates: {}, details: {} };
function isFresh(entry) {
  if (!Number.isFinite(entry?.ts)) return false;
  const age = Date.now() - entry.ts;
  return age >= 0 && age < XQ_TTL_MS;
}
function communityKey(item) {
  return (item.isXf ? "xf:" : "") + item.c + ":" + item.id;
}
function validCommunityItem(it, code) {
  const validPrice = p => Number.isFinite(p) && p > 0 && p <= 1e6;
  return typeof it?.n === "string" && it.n.length > 0 && it.n.length <= 150 && it.c === code &&
    /^\d{1,22}$/.test(it.id) && validPrice(it.p) && (it.rp == null || validPrice(it.rp)) &&
    (it.isXf == null || typeof it.isXf === "boolean") && (it.m == null || typeof it.m === "string");
}
function publicSampleDate(item) {
  if (!item?.c || !item.id) return "";
  const shard = cityShardCache.get(item.c);
  const raw = item.rp ?? item.rawSample ?? item.p ?? item.price;
  const exact = Object.values(shard?.plates || {}).some(list => Array.isArray(list) && list.some(it =>
    it.id === item.id && !!it.isXf === !!item.isXf && (it.rp || it.p) === raw));
  return exact ? shard.updatedAt?.slice(0, 10) || "" : "";
}

function knownDetail(item) {
  const local = xqBrowserCache.details[communityKey(item)];
  if (isFresh(local)) return local.detail;
  const record = cityShardCache.get(item.c)?.details?.[item.id];
  return record && !!record.isXf === !!item.isXf ? record : null;
}
try {
  const raw = JSON.parse(localStorage.getItem(XQ_CACHE_KEY) || "null", skipComputedFields);
  for (const [slug, entry] of Object.entries(raw?.plates || {}).slice(-70)) {
    if (!isFresh(entry) || !Array.isArray(entry.items) || !/^[a-z0-9]{1,30}_list_\w{1,30}$/i.test(slug)) continue;
    const items = entry.items.filter(it => validCommunityItem(it, slug.split("_")[0])).slice(0, 120);
    if (items.length) xqBrowserCache.plates[slug] = { ts: entry.ts, items };
  }
  for (const [key, entry] of Object.entries(raw?.details || {}).slice(-160)) {
    if (!isFresh(entry) || !/^(xf:)?[a-z0-9]{1,30}:\d{1,22}$/i.test(key)) continue;
    const d = entry.detail;
    if (typeof d?.name !== "string" || typeof d.c !== "string" || d.name.length > 150 ||
        ((d.lng != null || d.lat != null) && !AtlasGeo.validPoint(d.lng, d.lat))) continue;
    if (communityKey({ ...d, isXf: key.startsWith("xf:") }) !== key) continue;
    d.isXf = key.startsWith("xf:");
    xqBrowserCache.details[key] = { ts: entry.ts, detail: d };
  }
} catch (_) {}

try {
  const rawMicro = JSON.parse(localStorage.getItem(MICRO_CACHE_KEY) || "null", skipComputedFields);
  if (rawMicro && typeof rawMicro === "object") {
    for (const [k, v] of Object.entries(rawMicro)) {
      if (isFresh(v) && Array.isArray(v.res) && Array.isArray(v.pois)) {
        if (microCellCache.size >= 24) break;
        const res = v.res.filter(c => typeof c?.name === "string" && Array.isArray(c.center) &&
          AtlasGeo.validPoint(...c.center) && Array.isArray(c.pts) && c.pts.length >= 3 &&
          c.pts.every(t => Array.isArray(t) && AtlasGeo.validPoint(...t)));
        const pois = v.pois.filter(p => p && typeof p.name === "string" && AtlasGeo.validPoint(p.lon, p.lat));
        microCellCache.set(k, { ts: v.ts, res, pois });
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
let restoredPlateNames = false;
const fangNormByCity = new Map();
const streetMetaBySlug = new Map();

function indexDistrictSlugs(sk, dp) {
  const sf = dp.scaleFactor || 1;
  const add = (slug, plateName, plateIdx) => {
    if (slug && !slug.endsWith("_list_pinggu") && slug.startsWith(dp.code + "_list_")) {
      streetMetaBySlug.set(slug, { sk, sf, code: dp.code, plateName, plateIdx });
    }
  };
  add(dp.du, dp.district, -1);
  (dp.plates || []).forEach((pl, i) => add(pl.u, pl.n, i));
}

function scaleCommunityItems(items, sf = 1) {
  return items.map(item => {
    const raw = item.rp || item.p;
    const factor = item.isXf ? 1 : sf;
    return { ...item, p: Math.round(raw * factor), rp: factor === 1 ? undefined : raw };
  });
}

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
  s = s.replace(/^([\u4e00-\u9fff0-9·・()（）-]{2,}?)\s+[A-Za-z][A-Za-z0-9\s.,'&\-()/]{3,}$/, "$1").trim();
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
    const entries = [...microCellCache.entries()].filter(([, cell]) => !cell.bundled).sort((a, b) => (b[1].ts || 0) - (a[1].ts || 0)).slice(0, 24);
    const obj = {};
    for (const [k, v] of entries) obj[k] = v;
    localStorage.setItem(MICRO_CACHE_KEY, JSON.stringify(obj, skipComputedFields));
  } catch (_) {}
}

function persistXqBrowserCache() {
  try {
    // Keep cache compact (max 70 plates & 160 community details)
    const pKeys = Object.keys(xqBrowserCache.plates);
    if (pKeys.length > 70) delete xqBrowserCache.plates[pKeys[0]];
    const dKeys = Object.keys(xqBrowserCache.details);
    if (dKeys.length > 160) delete xqBrowserCache.details[dKeys[0]];
    localStorage.setItem(XQ_CACHE_KEY, JSON.stringify(xqBrowserCache, skipComputedFields));
  } catch (_) {}
}

function gcj02ToWgs84Client(gLon, gLat) {
  return typeof gcj02ToWgs84Coord === "function" ? gcj02ToWgs84Coord(gLon, gLat) : [gLon, gLat];
}

function normalizeCommName(name) {
  let s = String(name || "")
    .replace(/[·・.\-_\s()（）【】[\]]+/g, "")
    .replace(/Ⅲ|III/g, "3")
    .replace(/Ⅳ|IV/g, "4")
    .replace(/Ⅱ|II/g, "2")
    .replace(/Ⅰ/g, "1")
    .replace(/[壹一](?=[期区号栋])/g, "1")
    .replace(/[贰二两](?=[期区号栋])/g, "2")
    .replace(/[叁三](?=[期区号栋])/g, "3")
    .replace(/[肆四](?=[期区号栋])/g, "4")
    .replace(/[伍五](?=[期区号栋])/g, "5")
    .toLowerCase()
    .trim();
  // Preserve phases, directions and distinctive suffixes. A different development
  // in the same city must never inherit a price just because its prefix matches.
  return s.length > 4 ? s.replace(/小区$/, "") : s;
}

const PREWARMED_SHARD_CODES = new Set(communityCities.filter(([, , ready]) => ready).map(([, code]) => code));
const communityCityNames = new Map(communityCities.map(([name, code]) => [code, name]));
const HAS_LOCAL_API = Boolean(document.querySelector('meta[name="atlas-api"][content="local"]'));

function indexShardCommunities(cityCode, shard) {
  if (!shard?.plates) return;
  const hasSp = Boolean(typeof streetPlatesCache !== "undefined" && streetPlatesCache?.platesByDistrict);
  if (shard._indexedWithSp && hasSp) return;
  for (const [slug, rawItems] of Object.entries(shard.plates)) {
    if (!Array.isArray(rawItems) || !rawItems.length) continue;
    const sf = streetMetaBySlug.get(slug)?.sf || 1;
    rememberPlateCommunities(slug, scaleCommunityItems(rawItems, sf), sf);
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
  const p = loadAsset(`data/communities/${cityCode}.json`, j =>
    j?.code === cityCode && j.plates && typeof j.plates === "object" &&
    Object.entries(j.plates).every(([slug, items]) => slug.startsWith(cityCode + "_list_") &&
      Array.isArray(items) && items.every(it => validCommunityItem(it, cityCode))))
    .then(j => {
      if (j) {
        cityShardCache.set(cityCode, j);
        fangNormVersion++;
        indexShardCommunities(cityCode, j);
      }
      return j;
    })
    .finally(() => cityShardLoading.delete(cityCode));
  cityShardLoading.set(cityCode, p);
  return p;
}

async function fetchCorsHtml(url) {
  if (!liveExtras) throw new Error("外部查询未启用");
  const res = await timedFetch(url, { redirect: "error" });
  if (!res.ok) throw new Error(`HTTP_${res.status}`);
  if (optionalWorker && new URL(url).origin === optionalWorker) return res.text();
  const buf = await res.arrayBuffer();
  const head = new TextDecoder("latin1").decode(buf.slice(0, 500));
  return /charset=['"]?gb/i.test(head) ? new TextDecoder("gb18030").decode(buf) : new TextDecoder("utf-8").decode(buf);
}

// 4-Channel Hybrid Loader for Street-Plate Communities
function rememberPlateCommunities(slug, items, sf = 1, meta = {}) {
  if (!slug || !Array.isArray(items) || !items.length) return;
  const prev = plateCommunitiesMemory.get(slug) || {};
  const merged = { ...prev, ...meta, ...streetMetaBySlug.get(slug), items, sf, ts: Date.now() };
  plateCommunitiesMemory.set(slug, merged);
  const slugCode = slug.split("_")[0] || "";
  let changed = false;
  for (let i = 0; i < items.length; i += 1) {
    const it = items[i];
    if (it.isXf) continue; // Primary-market prices cannot anchor a resale parcel.
    const norm = it._norm || (it._norm = normalizeCommName(it.n));
    if (norm.length >= 2) {
      const entry = { item: it, sk: merged.sk || "", plateName: merged.sk ? merged.plateName : "",
        pIdx: merged.sk ? merged.plateIdx : -1, sf };
      const cCode = it.c || slugCode;
      if (cCode) {
        let cityMap = fangNormByCity.get(cCode);
        if (!cityMap) { cityMap = new Map(); fangNormByCity.set(cCode, cityMap); }
        const previous = cityMap.get(norm);
        if (previous === null) continue; // Conflicting names without a unique sample.
        if (previous?.item?.id !== it.id && previous) {
          cityMap.set(norm, null);
          changed = true;
          continue;
        }
        if (!previous || previous.item.p !== it.p || previous.plateName !== entry.plateName ||
            previous.sk !== entry.sk || previous.pIdx !== entry.pIdx) changed = true;
        cityMap.set(norm, entry);
      }
    }
  }
  if (changed) fangNormVersion += 1;
}

function getKnownPlateCommunities(slug, sf = 1) {
  if (!slug) return null;
  const inMem = plateCommunitiesMemory.get(slug);
  if (inMem?.items?.length) return inMem.items;
  const cached = xqBrowserCache.plates[slug];
  if (isFresh(cached) && cached.items?.length) {
    const scaled = scaleCommunityItems(cached.items, sf);
    rememberPlateCommunities(slug, scaled, sf);
    return scaled;
  }
  const code = slug.split("_")[0];
  const shard = cityShardCache.get(code);
  if (shard?.plates?.[slug]?.length) {
    const scaled = scaleCommunityItems(shard.plates[slug], sf);
    rememberPlateCommunities(slug, scaled, sf);
    return scaled;
  }
  return null;
}

async function loadPlateCommunitiesHybrid(slug, cityCode, scaleFactor = 1, meta = {}) {
  const sf = scaleFactor || 1;
  const applyScale = items => scaleCommunityItems(items, sf);

  // 1. Browser 7d cache
  const mem = xqBrowserCache.plates[slug];
  if (isFresh(mem) && mem.items?.length) {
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
    return { items: out, sourceTag: "公开样本" };
  }

  if (!liveExtras) return { items: [], sourceTag: "暂无本地样本" };
  // 3. Local / Worker Proxy (/api/plate)
  if (HAS_LOCAL_API) {
    try {
      const apiRes = await timedFetch(`/api/plate?u=${encodeURIComponent(slug)}&sf=1`);
      if (apiRes.ok && (apiRes.headers.get("content-type") || "").includes("json")) {
        const json = await apiRes.json();
        if (json.ok && json.items?.length) {
          const rawItems = json.items.filter(it => validCommunityItem(it, code)).map(x => ({ ...x, rp: x.rp || x.p }));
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
    const workerUrl = optionalWorker;
    const target = workerUrl ? `${workerUrl.replace(/\/$/, "")}/raw/plate?u=${encodeURIComponent(slug)}` : `https://m.fang.com/fangjia/${slug}/`;
    const html = await fetchCorsHtml(target);
    let rawItems = parsePlateCommunitiesHtml(html, 1).map(x => ({ ...x, rp: x.p }));
    if (!rawItems.length && !workerUrl && slug.endsWith("_list_pinggu")) {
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
    rawItems = rawItems.filter(it => validCommunityItem(it, code));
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
  const cacheKey = communityKey({ c: cityCode, id: xqId, isXf: fallbackItem?.isXf });
  const rememberDetail = detail => {
    const record = { ...detail, c: cityCode, id: xqId, isXf: !!fallbackItem?.isXf };
    xqBrowserCache.details[cacheKey] = { ts: Date.now(), detail: record };
    fangNormVersion++;
    persistXqBrowserCache();
    return record;
  };
  const scaleDet = d => ({
    ...d,
    isXf: !!fallbackItem?.isXf,
    name: d.name || fallbackItem?.n || "",
    price: d.rawPrice ? Math.round(d.rawPrice * sf) : (fallbackItem?.p || null),
  });

  // 1. Browser 7d cache
  const mem = xqBrowserCache.details[cacheKey];
  if (isFresh(mem) && mem.detail) {
    return scaleDet(mem.detail);
  }

  // 2. Pre-warmed static shard
  const shard = await ensureCityShard(cityCode);
  if (shard?.details?.[xqId] && !!shard.details[xqId].isXf === !!fallbackItem?.isXf) {
    return scaleDet(shard.details[xqId]);
  }

  if (!liveExtras) return fallbackItem ? { id: xqId, c: cityCode, isXf: !!fallbackItem.isXf, name: fallbackItem.n, price: fallbackItem.p, mom: fallbackItem.m } : null;
  // 3. Local / Worker Proxy (/api/community)
  if (HAS_LOCAL_API) {
    try {
      const xfFlag = fallbackItem?.isXf ? "&xf=1" : "";
      const apiRes = await timedFetch(`/api/community?c=${encodeURIComponent(cityCode)}&id=${encodeURIComponent(xqId)}&sf=1${xfFlag}`);
      if (apiRes.ok && (apiRes.headers.get("content-type") || "").includes("json")) {
        const json = await apiRes.json();
        if (json.ok && json.detail) {
          return scaleDet(rememberDetail(json.detail));
        }
      }
    } catch (_) {}
  }

  // 4. Direct Browser CORS Fallback
  try {
    const workerUrl = optionalWorker;
    const target = workerUrl
      ? `${workerUrl.replace(/\/$/, "")}/raw/community?c=${encodeURIComponent(cityCode)}&id=${encodeURIComponent(xqId)}${fallbackItem?.isXf ? "&xf=1" : ""}`
      : (fallbackItem?.isXf ? `https://m.fang.com/xf/${cityCode}/${xqId}.html` : `https://m.fang.com/xiaoqu/${cityCode}/${xqId}.html`);
    const html = await fetchCorsHtml(target);
    const det = parseCommunityDetailHtml(html, cityCode, xqId, 1);
    if (!det?.name && !det?.rawPrice) throw new Error("小区资料不可用");
    return scaleDet(rememberDetail(det));
  } catch (_) {}

  return fallbackItem ? { id: xqId, c: cityCode, isXf: !!fallbackItem.isXf, name: fallbackItem.n, price: fallbackItem.p, mom: fallbackItem.m } : null;
}
