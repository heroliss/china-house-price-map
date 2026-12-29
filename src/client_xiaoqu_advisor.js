// ============================================================================
// 4th-Tier On-Demand Community (Xiaoqu) Engine + 5D Buying Advisor + BYOK AI
// ============================================================================

const communityPinLayer = document.getElementById("communityPinLayer");
const microFootprintLayer = document.getElementById("microFootprintLayer");
const microPoiLayer = document.getElementById("microPoiLayer");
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
let microDetailQueueRunning = false;
const microDetailQueue = [];
const microDetailQueuedSet = new Set();
let microDetailBlockCount = 0;
let lastRevGeoNetTs = 0;
let revGeoDwellTimer = 0;
const discoveredDistrictAttempted = new Set();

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
  if (!Number.isFinite(gLon) || !Number.isFinite(gLat)) return [gLon, gLat];
  if (typeof wgs84ToGcj02Client !== "function") return [gLon, gLat];
  const [eLon, eLat] = wgs84ToGcj02Client(gLon, gLat);
  return [Number((2 * gLon - eLon).toFixed(6)), Number((2 * gLat - eLat).toFixed(6))];
}

function normalizeCommName(name) {
  return String(name || "")
    .replace(/[·・.\-_\s()（）【】\[\]]+/g, "")
    .replace(/(住宅小区|生活小区|住宅区|小区|花园|花苑|豪园|名苑|雅苑|公馆|大厦|广场|一期|二期|三期|四期|五期|南区|北区|东区|西区|中区|A区|B区|C区|D区)$/gi, "")
    .replace(/(一期|二期|三期|四期|南区|北区|东区|西区)$/gi, "")
    .toLowerCase()
    .trim();
}

function bd09ToGcj02Client(bdLon, bdLat) {
  const x = Number(bdLon) - 0.0065, y = Number(bdLat) - 0.006;
  const z = Math.sqrt(x * x + y * y) - 0.00002 * Math.sin((y * Math.PI * 3000.0) / 180.0);
  const theta = Math.atan2(y, x) - 0.000003 * Math.cos((x * Math.PI * 3000.0) / 180.0);
  return [Number((z * Math.cos(theta)).toFixed(6)), Number((z * Math.sin(theta)).toFixed(6))];
}

function stripTagsClient(s) {
  return String(s || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<i[^>]*icon-intro[^>]*>[\s\S]*?<\/i>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parsePlateHtmlInBrowser(html, sf = 1) {
  const out = [], seen = new Set();
  const re = /href=["']https?:\/\/m\.fang\.com\/(?:fangjia\/)?xiaoqu\/([a-z0-9]+)\/(\d+)\.html["'][^>]*>([\s\S]{1,600}?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const c = m[1], id = m[2];
    if (seen.has(id)) continue;
    const nm = m[3].match(/<h3[^>]*>([\s\S]*?)<\/h3>/i);
    const pm = m[3].match(/class=["']price["'][^>]*>[\s\S]*?([\d,]{3,7})/i) || m[3].match(/([\d,]{4,7})\s*元/);
    if (!nm || !pm) continue;
    const n = stripTagsClient(nm[1]);
    const rp = Math.round(Number(String(pm[1]).replace(/,/g, "")));
    if (!n || !rp || rp < 800) continue;
    let mom = "--%";
    const cm = m[3].match(/class=["']([^"']*(?:jt-up|jt-dn|up|down)[^"']*)["'][^>]*>([\s\S]*?)<\/span>/i);
    if (cm) {
      const v = Number(stripTagsClient(cm[2]).replace(/[^\d.+-]/g, ""));
      if (Number.isFinite(v)) mom = (/dn|down/i.test(cm[1]) ? "-" : "+") + Math.abs(v).toFixed(2) + "%";
    }
    seen.add(id);
    out.push({ id, c, n, p: Math.round(rp * sf), rp: sf !== 1 ? rp : undefined, m: mom });
    if (out.length >= 20) break;
  }
  return out;
}

function parseDetailHtmlInBrowser(html, c, id, sf = 1) {
  const info = {
    schemaV: 2, id: String(id), c: String(c), name: "", rawPrice: null, price: null, mom: "", rating: null,
    address: "", areaRegion: "", developer: "", propertyCompany: "", propertyFee: "", year: null, propType: "",
    archType: "", households: null, buildings: null, buildingArea: "", greenRate: "", plotRatio: null, tenure: "",
    water: "", power: "", heating: "", gas: "", parking: "", parkingCount: null, subScores: null, rankNote: "",
    mainLayouts: "", lng: null, lat: null, saleSamples: [], rentSamples: [], dealSamples: [], nearbyComms: [], estRentYield: null,
  };
  const tm = html.match(/<title>([^<-_—]+)/i);
  if (tm) info.name = stripTagsClient(tm[1]).replace(/(详情|二手房|房价|小区).*$/, "").trim();
  const dm = html.match(/<meta\s+name=["']Description["']\s+content=["']([^"']+)["']/i);
  if (dm) {
    const dev = dm[1].match(/由([^，,。]+?)负责开发/); if (dev) info.developer = stripTagsClient(dev[1]);
    const adr = dm[1].match(/小区地址是([^，,。]+?)(?:套|，|,|$)/); if (adr) info.address = stripTagsClient(adr[1]).replace(/^区/, "");
    const yr = dm[1].match(/竣工时间(\d{4})年/); if (yr) info.year = Number(yr[1]);
  }
  const rm = html.match(/>(\d\.\d)\s*分</); if (rm) info.rating = Number(rm[1]);
  const pm = html.match(/class=["']top-price["'][\s\S]{0,260}?<strong>([\d,]+)<\/strong>/i);
  if (pm) { const rp = Number(pm[1].replace(/,/g, "")); if (rp >= 800) { info.rawPrice = rp; info.price = Math.round(rp * sf); } }
  const mm = html.match(/markers=([\d.]+)\s*,\s*([\d.]+)/i) || html.match(/center=([\d.]+)\s*,\s*([\d.]+)/i);
  if (mm) { const [gLon, gLat] = bd09ToGcj02Client(mm[1], mm[2]); info.lng = gLon; info.lat = gLat; }
  const sr = /<li>\s*<span>\s*([^<]+?)\s*<\/span>\s*<p>([\s\S]*?)<\/p>\s*<\/li>/gi;
  let sm;
  while ((sm = sr.exec(html))) {
    const k = stripTagsClient(sm[1]), v = stripTagsClient(sm[2]);
    if (!k || !v || v === "暂无") continue;
    if (k.includes("建筑年代") || k.includes("竣工")) { const y = Number((v.match(/(19\d{2}|20\d{2})/) || [])[1]); if (y) info.year = y; }
    else if (k.includes("物业类型")) info.propType = v;
    else if (k.includes("建筑类型")) info.archType = v;
    else if (k.includes("房屋总数") || k.includes("总户数")) { const h = Number((v.match(/(\d+)/) || [])[1]); if (h) info.households = h; }
    else if (k.includes("楼栋总数")) { const b = Number((v.match(/(\d+)/) || [])[1]); if (b) info.buildings = b; }
    else if (k.includes("绿化率")) info.greenRate = v;
    else if (k.includes("容积率")) { const pr = Number((v.match(/([\d.]+)/) || [])[1]); if (pr > 0 && pr < 25) info.plotRatio = Number(pr.toFixed(2)); }
    else if (k.includes("物业费")) info.propertyFee = v;
    else if (k.includes("物业公司")) info.propertyCompany = v;
    else if (k.includes("开发商") && !info.developer) info.developer = v;
    else if (k.includes("产权")) info.tenure = v.includes("70") ? "70年住宅" : v.slice(0, 14);
    else if (k.includes("供水")) info.water = v.slice(0, 14);
    else if (k.includes("供电")) info.power = v.slice(0, 14);
    else if (k.includes("供暖")) info.heating = v.slice(0, 14);
    else if (k.includes("供气")) info.gas = v.slice(0, 14);
    else if (k.includes("停车位") || k.includes("车位")) {
      info.parking = v.slice(0, 28);
      const pc = Number((v.match(/(\d{1,6})/) || [])[1]);
      if (pc > 0 && pc < 500000) info.parkingCount = pc;
    } else if (k.includes("建筑面积")) info.buildingArea = v.slice(0, 20);
    else if (k === "区域" || k.includes("所属区域")) info.areaRegion = v.slice(0, 24);
  }
  const plain = stripTagsClient(html);
  const scoreMap = {};
  const scoreDefs = [
    ["quality", /小区品质\s*(\d+(?:\.\d+)?)/],
    ["layout", /户型评分\s*(\d+(?:\.\d+)?)/],
    ["traffic", /(?:区位交通|交通综合评分)\s*(\d+(?:\.\d+)?)/],
    ["edu", /教育资源\s*(\d+(?:\.\d+)?)/],
    ["life", /生活服务\s*(\d+(?:\.\d+)?)/],
  ];
  for (const [sk, reScore] of scoreDefs) {
    const sm2 = plain.match(reScore);
    if (sm2) {
      const sv = Number(sm2[1]);
      if (Number.isFinite(sv) && sv > 0 && sv <= 10) scoreMap[sk] = Number(sv.toFixed(1));
    }
  }
  if (Object.keys(scoreMap).length >= 2) info.subScores = scoreMap;
  const rankM = plain.match(/([^\s，,。]{2,12}人气小区榜第\d+名)/) || plain.match(/(\d+\s*\/\s*\d+\s*商圈排名)/);
  if (rankM) info.rankNote = rankM[1].replace(/\s+/g, "");
  const layM = plain.match(/户型主要有([^。]{6,90})。/);
  if (layM) info.mainLayouts = layM[1].replace(/\s+/g, " ").trim().slice(0, 72);

  const slRe = /建面[:：]?\s*([\d.]+)\s*㎡\s*(\d室\d厅)[\s\S]{0,60}?([\d.]+)\s*万\s*([\d,]+)\s*元\/㎡/g;
  let slm;
  while ((slm = slRe.exec(plain)) && info.saleSamples.length < 3) {
    info.saleSamples.push({ area: Number(slm[1]), layout: slm[2], totalWan: Number(slm[3]), unitPrice: Number(slm[4].replace(/,/g, "")) });
  }
  const dealRe = /([\d.]+)\s*㎡\s*(\d室\d厅)[^签]{0,36}?签约时间[:：]\s*(\d{4}-\d{2}-\d{2})\s*([\d.]+)\s*万\s*([\d,]+)\s*元\/㎡/g;
  let dlm;
  while ((dlm = dealRe.exec(plain)) && info.dealSamples.length < 3) {
    info.dealSamples.push({ area: Number(dlm[1]), layout: dlm[2], date: dlm[3], totalWan: Number(dlm[4]), unitPrice: Number(dlm[5].replace(/,/g, "")) });
  }
  const nearSeen = new Set();
  const nearRe = /(?:看过\s+)?([^\s\d，,。]{2,14})\s+((?:19|20)\d{2})年建\s+([\d,]{3,7})\s*元\/[㎡平]/g;
  let nrm;
  while ((nrm = nearRe.exec(plain)) && info.nearbyComms.length < 5) {
    const nm = nrm[1].trim(), yr = Number(nrm[2]), pr = Number(nrm[3].replace(/,/g, ""));
    if (!nm || nm === info.name || nearSeen.has(nm) || !pr || pr < 800) continue;
    nearSeen.add(nm);
    info.nearbyComms.push({ name: nm, year: yr, price: Math.round(pr * sf) });
  }
  const rtRe = /(?:([\d.]+)\s*㎡\s*)?(\d室\d厅)\s*(?:整租|合租)[\s\S]{0,45}?([\d,]+)\s*元\/月/g;
  let rtm;
  while ((rtm = rtRe.exec(plain)) && info.rentSamples.length < 3) {
    info.rentSamples.push({ area: rtm[1] ? Number(rtm[1]) : null, layout: rtm[2], monthly: Number(rtm[3].replace(/,/g, "")) });
  }
  const rArea = info.rentSamples.find(x => x.area >= 20);
  const refU = info.rawPrice || info.saleSamples[0]?.unitPrice;
  if (refU && rArea) {
    const yld = ((rArea.monthly * 12) / (refU * rArea.area)) * 100;
    if (yld >= 0.4 && yld <= 9.5) info.estRentYield = Number(yld.toFixed(2));
  }
  return info;
}

const PREWARMED_SHARD_CODES = new Set([
  "sz", "gz", "sh", "bj", "hz", "cd", "nanjing", "suzhou", "wuhan", "cq",
  "dg", "fs", "sjz", "tj", "xian", "zz", "jn", "cs", "sy",
]);
const HAS_LOCAL_API = location.hostname === "localhost" || location.hostname === "127.0.0.1" || (!location.hostname.endsWith(".github.io") && location.protocol.startsWith("http"));

function parseXfHtmlInBrowser(html) {
  const out = [], seen = new Set();
  const re = /href=["']https?:\/\/m\.fang\.com\/xf\/([a-z0-9]+)\/(\d+)\.html?["'][^>]*>([\s\S]{1,700}?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const c = m[1], id = m[2];
    if (seen.has(id)) continue;
    const plain = stripTagsClient(m[3]);
    const pm = plain.match(/([\d,]{3,6})\s*元\/[平㎡m]/i);
    if (!pm) continue;
    const rp = Math.round(Number(pm[1].replace(/,/g, "")));
    const n = plain.split(/\s+/)[0]?.trim();
    if (!n || n.length < 2 || !rp || rp < 800) continue;
    seen.add(id);
    out.push({ id, c, n, p: rp, rp, m: "在售楼盘", isXf: true });
    if (out.length >= 20) break;
  }
  return out;
}

async function ensureCityShard(cityCode) {
  if (!cityCode || !PREWARMED_SHARD_CODES.has(cityCode)) return null;
  if (cityShardCache.has(cityCode)) return cityShardCache.get(cityCode);
  if (cityShardLoading.has(cityCode)) return cityShardLoading.get(cityCode);
  const p = fetch(`data/communities/${cityCode}.json`)
    .then(r => (r.ok ? r.json() : null))
    .then(j => { cityShardCache.set(cityCode, j); return j; })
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
  plateCommunitiesMemory.set(slug, { ...prev, ...meta, items, sf, ts: Date.now() });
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
    let rawItems = parsePlateHtmlInBrowser(html, 1).map(x => ({ ...x, rp: x.p }));
    if (!rawItems.length && !workerUrl) {
      const cityPrefix = slug.split("_list_")[0];
      if (cityPrefix) {
        try {
          const rHtml = await fetchCorsHtml(`https://m.fang.com/fangjia/${cityPrefix}/`);
          rawItems = parsePlateHtmlInBrowser(rHtml, 1).map(x => ({ ...x, rp: x.p }));
        } catch (_) {}
        if (!rawItems.length) {
          try {
            const xHtml = await fetchCorsHtml(`https://m.fang.com/xf/${cityPrefix}/`);
            rawItems = parseXfHtmlInBrowser(xHtml);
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
    const det = parseDetailHtmlInBrowser(html, cityCode, xqId, 1);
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
  subway: { icon: "轨", label: "地铁/车站", color: "#0284c7", minScale: 22 },
  hospital: { icon: "医", label: "医院医疗", color: "#dc2626", minScale: 28 },
  school: { icon: "校", label: "学校教育", color: "#7c3aed", minScale: 32 },
  shop: { icon: "商", label: "商超菜场", color: "#d97706", minScale: 32 },
  park: { icon: "园", label: "公园绿地", color: "#059669", minScale: 34 },
};

function classifyMicroPoiClient(tags) {
  if (!tags || !tags.name) return "";
  if (tags.station === "subway" || tags.railway === "station" || tags.railway === "subway_entrance") return "subway";
  if (tags.amenity === "school" || tags.amenity === "kindergarten") return "school";
  if (tags.amenity === "hospital" || tags.amenity === "clinic") return "hospital";
  if (tags.shop === "mall" || tags.shop === "supermarket" || tags.shop === "department_store" || tags.amenity === "marketplace") return "shop";
  if (tags.leisure === "park") return "park";
  if (tags.place && /^(suburb|town|village|quarter|neighbourhood)$/.test(tags.place)) return "place";
  return "";
}

async function fetchMicroCellData(s, w, n, e) {
  const key = `${s.toFixed(3)}:${w.toFixed(3)}:${n.toFixed(3)}:${e.toFixed(3)}`;
  const cached = microCellCache.get(key);
  if (cached && Date.now() - cached.ts < XQ_TTL_MS) return cached;
  if (microCellLoading.has(key)) return null;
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
            persistMicroCache();
            return payload;
          }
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
              const [gLon, gLat] = wgs84ToGcj02Client(g.lon, g.lat);
              pts.push([gLon, gLat]); sLon += gLon; sLat += gLat;
            }
            if (pts.length >= 3) {
              const cLon = Number((sLon / pts.length).toFixed(6)), cLat = Number((sLat / pts.length).toFixed(6));
              const rk = `${name}:${cLon.toFixed(3)}:${cLat.toFixed(3)}`;
              if (!seenRes.has(rk)) { seenRes.add(rk); resList.push({ name, pts, center: [cLon, cLat] }); }
            }
            continue;
          }
          const kind = classifyMicroPoiClient(el.tags);
          if (!kind) continue;
          const pLat = Number(el.lat ?? el.center?.lat), pLon = Number(el.lon ?? el.center?.lon);
          if (!Number.isFinite(pLon) || !Number.isFinite(pLat)) continue;
          const [gLon, gLat] = wgs84ToGcj02Client(pLon, pLat);
          const pk = `${kind}:${name}:${gLon.toFixed(3)}:${gLat.toFixed(3)}`;
          if (seenPoi.has(pk)) continue;
          seenPoi.add(pk);
          poiList.push({ kind, name, lon: gLon, lat: gLat });
        }
        const payload = { ts: Date.now(), res: resList, pois: poiList };
        microCellCache.set(key, payload);
        persistMicroCache();
        return payload;
      } catch (_) {
        clearTimeout(tm);
      }
    }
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
  if (forceGcjLon === null && state.scale < 24) return;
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

  const toFetch = targets.slice(0, 2);
  let anyFetched = false;
  Promise.all(toFetch.map(t => {
    const key = `${t.s.toFixed(3)}:${t.w.toFixed(3)}:${t.n.toFixed(3)}:${t.e.toFixed(3)}`;
    if (microCellCache.has(key) || microCellLoading.has(key)) return null;
    return fetchMicroCellData(t.s, t.w, t.n, t.e).then(res => { if (res) anyFetched = true; });
  })).then(() => {
    if (!anyFetched) return;
    if (typeof invalidateStreetSeedsForVisible === "function") invalidateStreetSeedsForVisible();
    renderMicroFootprintsAndPois();
    if (typeof renderStreetSubRegions === "function") renderStreetSubRegions();
    if (typeof refreshOpenTooltipIfAny === "function") refreshOpenTooltipIfAny();
    if (activeId && (selectedCommunityDetail || selectedMicroCompound)) {
      const r = placeById.get(activeId);
      const dp = r?.sk ? streetPlatesCache?.platesByDistrict?.[r.sk] : null;
      if (r) renderXqSubPanel(r, dp);
    }
  });
}

function scheduleViewportMicroArea() {
  if (microAreaFetchTimer) clearTimeout(microAreaFetchTimer);
  if (!fineModeEnabled || state.scale < 24) return;
  microAreaFetchTimer = setTimeout(() => {
    microAreaFetchTimer = 0;
    ensureViewportMicroArea();
  }, 380);
}

function queryNearbyLivingCircle(gLon, gLat, radiusKm = 1.2) {
  const out = { hasData: false, subway: [], school: [], hospital: [], shop: [], park: [] };
  if (!Number.isFinite(gLon) || !Number.isFinite(gLat) || !microCellCache.size) return out;
  const seen = { subway: new Set(), school: new Set(), hospital: new Set(), shop: new Set(), park: new Set() };

  for (const cell of microCellCache.values()) {
    if (!cell?.pois?.length) continue;
    for (let i = 0; i < cell.pois.length; i += 1) {
      const p = cell.pois[i];
      if (!out[p.kind]) continue;
      const dKm = haversineKm(gLon, gLat, p.lon, p.lat);
      const maxR = p.kind === "subway" ? Math.max(1.5, radiusKm) : radiusKm;
      if (dKm <= maxR) {
        out.hasData = true;
        const cleanN = p.name.replace(/\(.*?\)|（.*?）/g, "").trim() || p.name;
        if (seen[p.kind].has(cleanN)) continue;
        seen[p.kind].add(cleanN);
        out[p.kind].push({ name: p.name, shortName: cleanN, distM: Math.round(dKm * 1000) });
      }
    }
  }
  for (const k of ["subway", "school", "hospital", "shop", "park"]) {
    out[k].sort((a, b) => a.distM - b.distM);
  }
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
  if (state.scale < 13) return null;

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
          renderCommunityPins();
          if (state.scale >= 24) renderMicroFootprintsAndPois();
          if (typeof refreshOpenTooltipIfAny === "function") refreshOpenTooltipIfAny();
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

    let focusDist = priorityDist;
    if (!focusDist) {
      const cPt = svgToContent(svgCenterPoint());
      focusDist = typeof nearestRegionAtContentPt === "function" ? nearestRegionAtContentPt(cPt.x, cPt.y) : null;
    }
    if (!focusDist || focusDist.dataLevel === "city") return;

    let dp = focusDist.sk ? streetPlatesCache.platesByDistrict?.[focusDist.sk] : null;
    if (!dp) {
      const cInfo = resolveFangCityInfo(focusDist);
      const attemptKey = `${focusDist.id}:${cInfo.code}`;
      if (cInfo.code && !discoveredDistrictAttempted.has(attemptKey)) {
        discoveredDistrictAttempted.add(attemptKey);
        dp = await discoverDistrictOnDemandHybrid(cInfo.code, focusDist, cInfo.altCountyCode);
        if (dp && typeof renderStreetSubRegions === "function") {
          renderStreetSubRegions();
          scheduleTransform({ forceLabels: true });
        }
      }
    }
    if (!dp) return;

    // Pick hovered plate (if any) + up to 2 top plates in the focus district
    const targetPlates = [];
    if (priorityPlateIdx >= 0 && dp.plates?.[priorityPlateIdx]?.u) {
      targetPlates.push({ pl: dp.plates[priorityPlateIdx], pIdx: priorityPlateIdx });
    }
    for (let i = 0; i < (dp.plates?.length || 0) && targetPlates.length < 3; i += 1) {
      if (i === priorityPlateIdx || !dp.plates[i]?.u) continue;
      targetPlates.push({ pl: dp.plates[i], pIdx: i });
    }
    if (!targetPlates.length && dp.du) {
      targetPlates.push({ pl: { n: focusDist.name, u: dp.du, p: focusDist.price }, pIdx: -1 });
    }

    for (let tIdx = 0; tIdx < targetPlates.length; tIdx += 1) {
      const { pl, pIdx } = targetPlates[tIdx];
      const res = await loadPlateCommunitiesHybrid(pl.u, dp.code, dp.scaleFactor || 1, { distId: focusDist.id, plateIdx: pIdx, plateName: pl.n });
      if (res?.items?.length) {
        if (typeof refreshOpenTooltipIfAny === "function") refreshOpenTooltipIfAny();
        if (state.scale >= 15 && tIdx === 0) {
          res.items.slice(0, 6).forEach(it => enqueueCommunityDetailHydration(it, dp.scaleFactor || 1, focusDist.id, pIdx, pl.n));
        } else if (state.scale >= 22 && tIdx === 1) {
          res.items.slice(0, 3).forEach(it => enqueueCommunityDetailHydration(it, dp.scaleFactor || 1, focusDist.id, pIdx, pl.n));
        }
      }
    }
    renderCommunityPins();
    if (state.scale >= 24) renderMicroFootprintsAndPois();
  }, 280);
}

function findMatchingFangCommunityForName(rawName, nearDist) {
  const normTarget = normalizeCommName(rawName);
  if (!normTarget || normTarget.length < 2) return null;
  const searchSlugs = [];
  if (nearDist?.sk && streetPlatesCache?.platesByDistrict?.[nearDist.sk]) {
    const dp = streetPlatesCache.platesByDistrict[nearDist.sk];
    if (dp.du) searchSlugs.push({ slug: dp.du, sf: dp.scaleFactor || 1, plateName: nearDist.name, pIdx: -1 });
    (dp.plates || []).forEach((pl, pIdx) => {
      if (pl.u) searchSlugs.push({ slug: pl.u, sf: dp.scaleFactor || 1, plateName: pl.n, pIdx });
    });
  }
  const seenSlugs = new Set(searchSlugs.map(s => s.slug));
  for (const [slug, rec] of plateCommunitiesMemory.entries()) {
    if (!seenSlugs.has(slug)) searchSlugs.push({ slug, sf: rec.sf || 1, plateName: rec.plateName || "", pIdx: rec.plateIdx ?? -1 });
  }
  for (const s of searchSlugs) {
    const items = getKnownPlateCommunities(s.slug, s.sf);
    if (!items?.length) continue;
    for (const it of items) {
      const ni = normalizeCommName(it.n);
      if (!ni || ni.length < 2) continue;
      if (ni === normTarget || (ni.length >= 3 && (normTarget.includes(ni) || ni.includes(normTarget)))) {
        const det = xqBrowserCache.details[`${it.c}:${it.id}`]?.detail || cityShardCache.get(it.c)?.details?.[it.id] || null;
        return { item: it, detail: det, plateName: s.plateName, pIdx: s.pIdx, sf: s.sf };
      }
    }
  }
  return null;
}

// Render Community Pins onto #communityPinLayer across ALL visible hydrated plates/districts
function renderCommunityPins(sharedBoxes = null) {
  if (!communityPinLayer) return;
  renderedCommPinsByKey.clear();
  if (!fineModeEnabled || state.scale < 11) {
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
    const pt = projectLonLat(det.lng, det.lat);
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

  const inv = 1 / state.scale;
  const curPlace = activeId ? placeById.get(activeId) : null;
  const isRent = typeof userIntent !== "undefined" && userIntent === "rent";
  const placedBoxes = Array.isArray(sharedBoxes) ? sharedBoxes : [];
  const htmlParts = [];
  const maxPins = state.scale >= 45 ? 28 : state.scale >= 24 ? 18 : 10;

  for (let i = 0; i < candidates.length && htmlParts.length < maxPins; i += 1) {
    const xq = candidates[i];
    const nearDist = (xq.distId && placeById.get(xq.distId)) || curPlace || (typeof nearestRegionAtContentPt === "function" ? nearestRegionAtContentPt(xq.pt.x, xq.pt.y) : null);
    const valStr = isRent && xq.price && typeof estMonthlyRentFromUnit === "function"
      ? fmtRentShort(estMonthlyRentFromUnit(xq.price, xq.estRentYield || effectiveRentYield(nearDist)))
      : (xq.price ? fmtWan(xq.price) : "");
    const txt = `${xq.name.slice(0, 7)} ${valStr}`.trim();
    const w = Math.round(txt.length * 8.6 + 18);
    const sx = state.x + xq.pt.x * state.scale, sy = state.y + xq.pt.y * state.scale;
    const box = { minX: sx - w / 2 - 2, maxX: sx + w / 2 + 2, minY: sy - 24, maxY: sy + 5 };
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
    htmlParts.push(
      '<g class="xqPinNode' + (xq.isSelected ? " active" : "") + '" data-xqid="' + escapeHtml(xq.id) + '" data-xqc="' + escapeHtml(xq.c) + '" data-xqkey="' + escapeHtml(xq.key) + '" transform="translate(' + xq.pt.x.toFixed(4) + " " + xq.pt.y.toFixed(4) + ") scale(" + inv.toFixed(6) + ')">' +
      '<polygon points="-5,-2 5,-2 0,5" fill="' + (xq.isSelected ? "var(--brand)" : "#0f222d") + '"></polygon>' +
      '<rect class="xqPinBg" x="' + (-w / 2).toFixed(1) + '" y="-21" width="' + w + '" height="19" rx="5"></rect>' +
      '<text class="xqPinTxt" x="0" y="-7.8" text-anchor="middle">' + escapeHtml(txt) + "</text></g>"
    );
  }
  communityPinLayer.innerHTML = htmlParts.join("");
}

// Render OSM Residential Compound Polygons (#microFootprintLayer) & Living Amenities (#microPoiLayer)
function renderMicroFootprintsAndPois(sharedBoxes = null) {
  if (!microFootprintLayer || !microPoiLayer) return;
  renderedCompoundsByKey.clear();
  renderedPoisByKey.clear();

  if (!fineModeEnabled || state.scale < 24 || !microCellCache.size) {
    if (microFootprintLayer.innerHTML) microFootprintLayer.innerHTML = "";
    if (microPoiLayer.innerHTML) microPoiLayer.innerHTML = "";
    return;
  }

  const vb = visibleContentBounds();
  const inv = 1 / state.scale;
  const polyParts = [];
  const seenComp = new Set();

  for (const cell of microCellCache.values()) {
    for (let i = 0; i < (cell.res?.length || 0); i += 1) {
      const comp = cell.res[i];
      if (!comp?.pts || comp.pts.length < 3 || !comp.center) continue;
      const cPt = projectLonLat(comp.center[0], comp.center[1]);
      if (cPt.x < vb.minX - 0.5 || cPt.x > vb.maxX + 0.5 || cPt.y < vb.minY - 0.5 || cPt.y > vb.maxY + 0.5) continue;
      const cKey = `${comp.name}:${comp.center[0].toFixed(4)}:${comp.center[1].toFixed(4)}`;
      if (seenComp.has(cKey)) continue;
      seenComp.add(cKey);

      const nearDist = typeof nearestRegionAtContentPt === "function" ? nearestRegionAtContentPt(cPt.x, cPt.y) : null;
      const matched = findMatchingFangCommunityForName(comp.name, nearDist);
      const zoneHit = typeof resolveStreetZoneAtContentPt === "function" ? resolveStreetZoneAtContentPt(nearDist, cPt.x, cPt.y) : null;
      const unitPrice = matched?.item?.p || matched?.detail?.price || zoneHit?.plate?.p || nearDist?.price || null;
      const fillCol = unitPrice ? colorForResaleVal(unitPrice) : "#38bdf8";

      let d = "";
      for (let j = 0; j < comp.pts.length; j += 1) {
        const pt = projectLonLat(comp.pts[j][0], comp.pts[j][1]);
        d += (j === 0 ? "M" : "L") + pt.x.toFixed(4) + " " + pt.y.toFixed(4);
      }
      d += "Z";

      const isAct = Boolean(selectedMicroCompound && selectedMicroCompound.key === cKey);
      renderedCompoundsByKey.set(cKey, {
        key: cKey,
        name: comp.name,
        center: comp.center,
        cPt,
        d,
        dist: nearDist,
        plateIdx: matched?.pIdx >= 0 ? matched.pIdx : (zoneHit?.plateIdx ?? -1),
        plateName: matched?.plateName || zoneHit?.plate?.n || "",
        unitPrice,
        matchedItem: matched?.item || null,
        matchedDetail: matched?.detail || null,
        isMatched: Boolean(matched),
      });
      polyParts.push('<path class="resCompound' + (isAct ? " active" : "") + '" data-compkey="' + escapeHtml(cKey) + '" d="' + d + '" fill="' + fillCol + '"></path>');
    }
  }
  microFootprintLayer.innerHTML = polyParts.join("");
  if (typeof applyMicroLayerFilterDimming === "function") applyMicroLayerFilterDimming();

  // Render crisp, decluttered living amenity badges sharing the unified screen collision registry
  const poiParts = [];
  const placedPoiBoxes = Array.isArray(sharedBoxes) ? sharedBoxes : [];
  if (!Array.isArray(sharedBoxes)) {
    for (const pin of renderedCommPinsByKey.values()) {
      const sx = state.x + pin.pt.x * state.scale, sy = state.y + pin.pt.y * state.scale;
      placedPoiBoxes.push({ minX: sx - 52, maxX: sx + 52, minY: sy - 24, maxY: sy + 6 });
    }
  }
  const poiCands = [];
  const seenPoi = new Set();
  for (const cell of microCellCache.values()) {
    for (let i = 0; i < (cell.pois?.length || 0); i += 1) {
      const p = cell.pois[i];
      const st = MICRO_POI_STYLE[p.kind];
      if (!st || state.scale < st.minScale) continue;
      const pt = projectLonLat(p.lon, p.lat);
      if (pt.x < vb.minX || pt.x > vb.maxX || pt.y < vb.minY || pt.y > vb.maxY) continue;
      const pk = `${p.kind}:${p.name}:${p.lon.toFixed(4)}:${p.lat.toFixed(4)}`;
      if (seenPoi.has(pk)) continue;
      seenPoi.add(pk);
      const prio = p.kind === "subway" ? 5 : p.kind === "hospital" ? 4 : p.kind === "school" ? 3 : p.kind === "shop" ? 2 : 1;
      poiCands.push({ ...p, key: pk, pt, st, prio });
    }
  }
  poiCands.sort((a, b) => b.prio - a.prio);
  const maxPois = state.scale >= 60 ? 34 : 20;
  for (let i = 0; i < poiCands.length && poiParts.length < maxPois; i += 1) {
    const p = poiCands[i];
    const shortN = p.name.replace(/\(.*?\)|（.*?）/g, "").trim().slice(0, 6) || p.name.slice(0, 6);
    const w = Math.round(shortN.length * 8.2 + 22);
    const sx = state.x + p.pt.x * state.scale, sy = state.y + p.pt.y * state.scale;
    const box = { minX: sx - w / 2 - 3, maxX: sx + w / 2 + 3, minY: sy - 11, maxY: sy + 11 };
    let hit = false;
    for (let j = 0; j < placedPoiBoxes.length; j += 1) {
      const b = placedPoiBoxes[j];
      if (box.minX < b.maxX && box.maxX > b.minX && box.minY < b.maxY && box.maxY > b.minY) { hit = true; break; }
    }
    if (hit) continue;
    placedPoiBoxes.push(box);
    renderedPoisByKey.set(p.key, p);
    poiParts.push(
      '<g class="microPoiNode" data-poikey="' + escapeHtml(p.key) + '" transform="translate(' + p.pt.x.toFixed(4) + " " + p.pt.y.toFixed(4) + ") scale(" + inv.toFixed(6) + ')">' +
      '<rect class="microPoiBg" x="' + (-w / 2).toFixed(1) + '" y="-8.5" width="' + w + '" height="17" rx="8.5" stroke="' + p.st.color + '"></rect>' +
      '<circle cx="' + (-w / 2 + 8.5).toFixed(1) + '" cy="0" r="5.5" fill="' + p.st.color + '"></circle>' +
      '<text x="' + (-w / 2 + 8.5).toFixed(1) + '" y="3.1" text-anchor="middle" font-size="8.5" font-weight="800" fill="#ffffff" pointer-events="none">' + p.st.icon + '</text>' +
      '<text class="microPoiTxt" x="' + (-w / 2 + 16.5).toFixed(1) + '" y="3.2">' + escapeHtml(shortN) + '</text></g>'
    );
  }
  microPoiLayer.innerHTML = poiParts.join("");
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
    if (typeof updateNavBreadcrumb === "function") updateNavBreadcrumb();
  }
}

if (communityPinLayer) {
  communityPinLayer.addEventListener("mousemove", event => {
    const node = event.target.closest ? event.target.closest(".xqPinNode") : null;
    if (!node) return;
    const xqKey = node.dataset.xqkey || `${node.dataset.xqc}:${node.dataset.xqid}`;
    const pin = renderedCommPinsByKey.get(xqKey);
    if (pin && typeof showRichCommunityTooltip === "function") {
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
    }
  });
  communityPinLayer.addEventListener("mouseleave", () => hideTip());
}

if (microFootprintLayer) {
  microFootprintLayer.addEventListener("mousemove", event => {
    const node = event.target.closest ? event.target.closest(".resCompound") : null;
    if (!node) return;
    const comp = renderedCompoundsByKey.get(node.dataset.compkey);
    if (!comp) return;
    if (typeof setSubHoverHighlight === "function") setSubHoverHighlight(comp.d, "");
    if (typeof showRichCommunityTooltip === "function") {
      showRichCommunityTooltip(event, {
        key: `comp:${comp.key}`,
        name: comp.name,
        price: comp.unitPrice,
        mom: comp.matchedItem?.m || comp.matchedDetail?.mom || "",
        detail: comp.matchedDetail,
        dist: comp.dist,
        plateName: comp.plateName,
        lng: comp.center[0],
        lat: comp.center[1],
        isMatched: comp.isMatched,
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
    const node = event.target.closest ? event.target.closest(".microPoiNode") : null;
    if (!node) return;
    const poi = renderedPoisByKey.get(node.dataset.poikey);
    if (poi && typeof showRichPoiTooltip === "function") {
      showRichPoiTooltip(event, poi);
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
    '<div class="plateHead"><span>小区地块 · ' + escapeHtml(comp.name) + '</span><small>实测围合地块</small></div>' +
    '<div style="font-size:12px;color:var(--ink)"><b>' + (uPrice ? fmt(uPrice) + ' 元/㎡' : '待查') + '</b>' +
      ' <span style="color:var(--ink-muted)">(' + escapeHtml(comp.plateName ? `按所属「${comp.plateName}」板块均价参考` : "按所属区县均价参考") + ')</span></div>' +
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
      const rawItems = parsePlateHtmlInBrowser(dHtml, 1).map(x => ({ ...x, rp: x.p }));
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

  // Determine overall quantitative verdict pill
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

  const bullets = [];

  // 1. Valuation & Cycle Position
  const valParts = [];
  if (xq && sp?.p) {
    const diff = (((xq.price - sp.p) / sp.p) * 100).toFixed(1);
    valParts.push(`小区均价较「${sp.n}」板块均价${diff >= 0 ? "溢价 +" + diff : "折价 " + diff}%`);
  } else if (sp && r.price) {
    const diff = (((sp.p - r.price) / r.price) * 100).toFixed(1);
    valParts.push(`「${sp.n}」属${r.name}${diff >= 10 ? "核心溢价板块（+" + diff + "%）" : diff <= -10 ? "价格洼地板块（" + diff + "%）" : "中位主流价格带"}`);
  }
  if (dd !== null) {
    valParts.push(`所属区域距近十年高点已调整 ${dd}%（${dd <= -30 ? "泡沫消化较充分，底部博弈区间" : dd <= -18 ? "处于中段回调水位" : "价格韧性较强、抗跌度高"}）`);
  }
  if (valParts.length) bullets.push(`<b>估值与水位：</b>${valParts.join("；")}。`);

  // 2. New vs Resale Strategy
  if (spread !== null) {
    if (spread <= -6) {
      bullets.push(`<b>一二手策略：</b>本区存在约 ${spread}% 的一二手倒挂（或新盘集中于新兴片区），打新与次新二手可同步比价，重点核查新盘通勤距离与交付配套兑现期。`);
    } else if (spread >= 15) {
      bullets.push(`<b>一二手策略：</b>在售新盘改善溢价较高（+${spread}%），同地段 5～10 年楼龄次新二手房单价优势显著、即买即住无期房风险，建议优先淘选次新现房。`);
    } else {
      bullets.push(`<b>一二手策略：</b>一二手价差温和（${spread >= 0 ? "+" : ""}${spread}%），首套刚需优先看配套成熟的存量现房，改善置换可关注第四代住宅/高得房率新盘。`);
    }
  }

  // 3. Cashflow & Rental Safety Cushion
  if (yld) {
    const gap = (yld - calcRate).toFixed(2);
    const tone = yld >= calcRate
      ? `年租金回报率（${yld}%）已高于或持平当前商贷利率（${calcRate}%），租金可覆盖贷款利息，持有安全垫扎实`
      : yld >= 2.1
        ? `年租售比 ${yld}% 处于二线主流稳健区间（利差 ${gap}%），建议首付 ≥20% 控制月供负担`
        : `年租售比偏低（${yld}%），资产定价主要由核心产业、稀缺配套或学区预期支撑，纯投资收租性价比一般，自住建议留足现金流冗余`;
    bullets.push(`<b>现金流安全垫：</b>${tone}。`);
  }

  // 4. Physical Building Checkup (Xiaoqu-specific if selected, else plate/district guidance)
  if (xq && (xq.year || xq.plotRatio || xq.archType || xq.water || xq.power || xq.parkingCount)) {
    const checks = [];
    const age = xq.year ? 2026 - xq.year : null;
    if (age !== null) {
      if (age >= 22) checks.push(`楼龄约 ${age} 年，实地必查银行最高可贷年限、地下车位配比、外墙渗水与老旧管线改造计划`);
      else if (age <= 10) checks.push(`${xq.year} 年次新盘，人车分流与公区维护通常较好，重点核对得房率与物业服务口碑`);
      else checks.push(`${xq.year} 年成熟社区，园林与生活配套成熟，关注电梯维保与车位紧张度`);
    }
    if (xq.plotRatio) {
      if (xq.plotRatio > 4.2) checks.push(`容积率 ${xq.plotRatio} 偏高，务必在早高峰（8:00-8:45）实测候梯时长及中低楼层采光遮挡`);
      else if (xq.plotRatio <= 2.5) checks.push(`容积率仅 ${xq.plotRatio}，低密居住舒适度优于同城多数高层社区`);
    }
    if (xq.water || xq.power) {
      const utilTxt = [xq.water, xq.power].filter(Boolean).join("/");
      if (/商/.test(utilTxt)) checks.push(`检测到「${utilTxt}」，务必核实土地性质（公寓/商办）与落户、学位、税费及水电单价限制`);
      else checks.push(`已核实「${utilTxt}」住宅标准，日常持有与居住成本更友好`);
    }
    if (xq.parkingCount && xq.households) {
      const pr = xq.parkingCount / xq.households;
      if (pr >= 1.0) checks.push(`车位配比约 1:${pr.toFixed(2)} 较充足，自驾停车便利`);
      else if (pr < 0.7) checks.push(`车位配比仅 1:${pr.toFixed(2)} 偏紧张，晚归停车难度大，建议优先选购带固定/产权车位房源`);
    }
    if (xq.archType) checks.push(`建筑类型为「${xq.archType}」${xq.archType.includes("塔") ? "（留意户型通透性与厨卫明暗）" : "（南北通透性较佳）"}`);
    bullets.push(`<b>看房实地核查：</b>${checks.join("；")}。`);
  } else {
    bullets.push(`<b>选盘实操建议：</b>同板块内建议优先筛选「2012年后竣工、容积率 ≤3.5、品牌物业、民水民电、近地铁800m内」的次新三房，流动性与未来置换保值率显著优于老龄塔楼与超高密大盘。`);
  }

  // 4.5 15-Minute Living Circle Real-World Amenities (when coordinates available)
  const refLon = xq?.lng ?? selectedMicroCompound?.center?.[0];
  const refLat = xq?.lat ?? selectedMicroCompound?.center?.[1];
  if (Number.isFinite(refLon) && Number.isFinite(refLat)) {
    const lc = queryNearbyLivingCircle(refLon, refLat, 1.2);
    if (lc.hasData) {
      const parts = [];
      if (lc.subway.length) parts.push(`最近地铁/车站「${lc.subway[0].shortName}」约 ${lc.subway[0].distM}m（步行约 ${Math.max(2, Math.round(lc.subway[0].distM / 75))} 分钟）`);
      else parts.push("周边 1.5km 暂无轨道交通站点，更适合自驾或公交接驳人群");
      if (lc.school.length) parts.push(`1.2km 内有 ${lc.school.length} 所学校（最近 ${lc.school[0].shortName} ${lc.school[0].distM}m）`);
      if (lc.hospital.length) parts.push(`医疗最近「${lc.hospital[0].shortName}」${lc.hospital[0].distM}m`);
      if (lc.shop.length || lc.park.length) parts.push(`商超/公园配套 ${lc.shop.length + lc.park.length} 处`);
      bullets.push(`<b>15分钟生活圈实测：</b>${parts.join("；")}。`);
    }
  }

  // 5. 25km Commute Arbitrage Alternatives
  const alts = findCommuteAlternatives(r, 28);
  return { targetName, targetPrice, verdict, verdictCls, bullets, alts };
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

  const altHtml = diag.alts.length
    ? '<li><b>25km通勤省钱平替：</b>若想进一步降低成本，周边可重点对比 ' +
      diag.alts.map(a => {
        const costTag = isRent && a.altRent ? `约¥${fmt(a.altRent)}/月` : fmtWan(a.cand.price);
        return `<button type="button" class="linkBtn advAltBtn" data-id="${a.cand.id}">${escapeHtml(a.cand.city.replace(/市$/, "") + "·" + a.cand.name)}（${a.dKm.toFixed(0)}km · ${costTag} · 省${a.savePct}%）</button>`;
      }).join("、") +
      "。</li>"
    : "";

  const boxTitle = isRent ? `局部租住与租买建议 · ${diag.targetName}` : `局部置业诊断 · ${diag.targetName}`;
  const aiPlaceholder = isRent
    ? "输入您的租房需求：如 月租预算2500元、南山科技园上班、独居注重安静安全"
    : "输入您的买房需求：如 总预算300万、海淀通勤、首套三房兼顾学区";

  mount.innerHTML =
    '<div class="adviceBox">' +
      '<div class="adviceHead">' +
        '<span class="adviceTitle">' + escapeHtml(boxTitle) + '</span>' +
        '<span class="' + diag.verdictCls + '">' + escapeHtml(diag.verdict) + '</span>' +
      '</div>' +
      '<ul class="adviceList">' +
        diag.bullets.map(b => `<li>${b}</li>`).join("") +
        altHtml +
      '</ul>' +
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
