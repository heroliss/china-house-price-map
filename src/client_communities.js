// Community sources, normalized name matches and the bounded local cache.
const communityPinLayer = document.getElementById("communityPinLayer");
const microFootprintLayer = document.getElementById("microFootprintLayer");
const compoundLabelLayer = document.getElementById("compoundLabelLayer");
const microPoiLayer = document.getElementById("microPoiLayer");
const metroLineLayer = document.getElementById("metroLineLayer");
const metroStationLayer = document.getElementById("metroStationLayer");
const XQ_CACHE_KEY = "atlas-xq-cache-v4";
const MICRO_CACHE_KEY = "atlas-micro-v2";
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
function publicSampleRecord(item) {
  if (!item?.c || !item.id) return null;
  const shard = cityShardCache.get(item.c);
  const ref = shard?._records?.get(communityKey(item));
  if (!ref || ref.price !== (item.rp ?? item.p ?? item.price ?? item.rawSample)) return null;
  return ref;
}
function publicSampleDate(item) {
  return sampleDay(publicSampleRecord(item)?.at);
}
function boardUrl(slug) {
  return /^[a-z0-9]+_list_(?:pinggu|\d+(?:_\d+)?)$/.test(slug || "") ?
    "https://m.fang.com/fangjia/" + slug + "/" : "";
}
function normalItems(items) {
  return items.map(item => ({ ...item, p: item.rp ?? item.p, rp: undefined }));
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
        const res = v.res.filter(c => typeof c?.name === "string" && !c.rings &&
          (!c.osmId || (Number.isSafeInteger(c.osmId) && c.osmId > 0)) && Array.isArray(c.center) &&
          AtlasGeo.validPoint(...c.center) && Array.isArray(c.pts) && c.pts.length >= 3 &&
          c.pts.every(t => Array.isArray(t) && AtlasGeo.validPoint(...t)));
        const pois = v.pois.filter(p => p && Object.hasOwn(osmCatalog, p.kind) && typeof p.name === "string" && AtlasGeo.validPoint(p.lon, p.lat));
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
  const add = (slug, plateName, plateIdx) => {
    if (slug && !slug.endsWith("_list_pinggu") && slug.startsWith(dp.code + "_list_")) {
      streetMetaBySlug.set(slug, { sk: dp.cityScope ? "" : sk, code: dp.code, plateName, plateIdx });
    }
  };
  add(dp.du, dp.district, -1);
  (dp.plates || []).forEach((pl, i) => add(pl.u, pl.n, i));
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

const PREWARMED_SHARD_CODES = new Set(communityCities.filter(([, , ready]) => ready).map(([, code]) => code));
const communityCityNames = new Map(communityCities.map(([name, code]) => [code, name]));
const HAS_LOCAL_API = Boolean(document.querySelector('meta[name="atlas-api"][content="local"]'));

function indexShardCommunities(cityCode, shard) {
  if (!shard?.plates) return;
  const hasSp = Boolean(typeof streetPlatesCache !== "undefined" && streetPlatesCache?.platesByDistrict);
  if (shard._indexedWithSp && hasSp) return;
  shard._records = new Map();
  for (const [slug, rawItems] of Object.entries(shard.plates)) {
    if (!rawItems.length) continue;
    const at = shard.dates?.[slug] || shard.updatedAt;
    for (const item of rawItems) {
      shard._records.set(communityKey(item), { at, price: item.p, slug,
        ranking: !!shard.references?.[slug] && at === shard.references[slug].at });
    }
    rememberPlateCommunities(slug, rawItems);
  }
  for (const d of Object.values(shard.details || {})) {
    const key = communityKey(d);
    const record = shard._records.get(key);
    if (record) d.price = record.price;
    else if (d.rawPrice || d.price) shard._records.set(key, { at: shard.detailsAt || shard.updatedAt, price: d.rawPrice || d.price });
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
    j?.code === cityCode && j.city === communityCityNames.get(cityCode) && j.plates && typeof j.plates === "object" &&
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

// Keep a bucket per spelling and city. Replacing a slug removes old candidates,
// including an old ambiguity, before indexing the new snapshot.
function rememberPlateCommunities(slug, items, meta = {}) {
  if (!slug || !Array.isArray(items) || !items.length) return;
  const prev = plateCommunitiesMemory.get(slug);
  const merged = { ...prev, ...meta, ...streetMetaBySlug.get(slug), items, ts: Date.now() };
  plateCommunitiesMemory.set(slug, merged);
  if (prev && prev.items === items && prev.sk === merged.sk && prev.plateIdx === merged.plateIdx) return;
  for (const item of prev?.items || []) {
    const city = fangNormByCity.get(item.c);
    const key = item._norm || normalizeCommName(item.n);
    const entries = city?.get(key);
    if (!entries) continue;
    entries.delete(slug + ":" + item.id);
    if (!entries.size) city.delete(key);
  }
  for (const item of items) {
    if (item.isXf) continue;
    const norm = item._norm || (item._norm = normalizeCommName(item.n));
    if (norm.length < 2) continue;
    let city = fangNormByCity.get(item.c);
    if (!city) { city = new Map(); fangNormByCity.set(item.c, city); }
    if (!city.has(norm)) city.set(norm, new Map());
    city.get(norm).set(slug + ":" + item.id, { item, slug, sk: merged.sk || "",
      plateName: merged.sk ? merged.plateName : "", pIdx: merged.sk ? merged.plateIdx : -1 });
  }
  fangNormVersion++;
}

function getKnownPlateCommunities(slug) {
  if (!slug) return null;
  const record = plateCommunitiesMemory.get(slug);
  if (record?.items?.length) return record.items;
  const code = slug.split("_")[0];
  const shard = cityShardCache.get(code);
  const cached = xqBrowserCache.plates[slug];
  const items = shard?.plates?.[slug] || (isFresh(cached) && cached.items?.length && normalItems(cached.items));
  if (!items?.length) return null;
  rememberPlateCommunities(slug, items);
  return items;
}

async function loadPlateCommunitiesHybrid(slug, cityCode, meta = {}) {
  const code = cityCode || slug.split("_")[0];
  const shard = await ensureCityShard(code);
  if (shard?.plates?.[slug]?.length) {
    const items = shard.plates[slug];
    rememberPlateCommunities(slug, items, meta);
    const date = sampleDay(shard.dates?.[slug] || shard.updatedAt);
    return { items, sourceTag: "平台样本" + (date ? " · " + date : "") };
  }
  const mem = xqBrowserCache.plates[slug];
  if (isFresh(mem) && mem.items?.length) {
    const items = normalItems(mem.items);
    rememberPlateCommunities(slug, items, meta);
    return { items, sourceTag: "本地缓存" };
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
          const out = normalItems(rawItems);
          rememberPlateCommunities(slug, out, meta);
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
      const out = normalItems(rawItems);
      rememberPlateCommunities(slug, out, meta);
      return { items: out, sourceTag: "跨域直连" };
    }
  } catch (_) {}

  return { items: [], sourceTag: "暂无样本" };
}

// 4-Channel Hybrid Loader for Single Community Specs & Coordinates
async function loadCommunityDetailHybrid(cityCode, xqId, fallbackItem = null) {
  const cacheKey = communityKey({ c: cityCode, id: xqId, isXf: fallbackItem?.isXf });
  const rememberDetail = detail => {
    const record = { ...detail, c: cityCode, id: xqId, isXf: !!fallbackItem?.isXf };
    xqBrowserCache.details[cacheKey] = { ts: Date.now(), detail: record };
    fangNormVersion++;
    persistXqBrowserCache();
    return record;
  };
  const withPrice = d => ({
    ...d,
    isXf: !!fallbackItem?.isXf,
    name: d.name || fallbackItem?.n || "",
    price: fallbackItem?.p || d.rawPrice || d.price || null,
  });

  // 1. Browser 7d cache
  const mem = xqBrowserCache.details[cacheKey];
  if (isFresh(mem) && mem.detail) {
    return withPrice(mem.detail);
  }

  // 2. Pre-warmed static shard
  const shard = await ensureCityShard(cityCode);
  if (shard?.details?.[xqId] && !!shard.details[xqId].isXf === !!fallbackItem?.isXf) {
    return withPrice(shard.details[xqId]);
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
          return withPrice(rememberDetail(json.detail));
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
    return withPrice(rememberDetail(det));
  } catch (_) {}

  return fallbackItem ? { id: xqId, c: cityCode, isXf: !!fallbackItem.isXf, name: fallbackItem.n, price: fallbackItem.p, mom: fallbackItem.m } : null;
}
