#!/usr/bin/env node

const http = require("http");
const fs = require("fs");
const path = require("path");
const { siteFiles } = require("./lib/site-files");
const { writeJson } = require("./lib/sources");
const AtlasGeo = require("../src/micro_geo");
const PUBLIC_FILES = siteFiles();
const API_ENABLED = !process.argv.includes("--static");
const {
  wgs84ToGcj02Coord,
  gcj02ToWgs84Coord,
  classifyMicroPoiTags,
  readDistrictLinks, findDistrictLink, readMarketPlates,
  parsePlateCommunitiesHtml,
  parseXfEstatesFallbackHtml,
  parseCommunityDetailHtml,
} = require("../src/xiaoqu_parser");

const ROOT = path.resolve(__dirname, "..");
const CACHE_FILE = path.join(ROOT, "data", "communities", "_local_cache.json");
const TTL_MS = 7 * 24 * 3600 * 1000;
const MOBILE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

let diskCache = { plates: {}, details: {}, cityIndex: {}, districts: {}, pois: {}, microAreas: {}, revGeos: {} };
try {
  if (API_ENABLED && fs.existsSync(CACHE_FILE)) {
    const loaded = JSON.parse(fs.readFileSync(CACHE_FILE, "utf8"));
    for (const key of Object.keys(diskCache)) {
      if (loaded[key] && typeof loaded[key] === "object" && !Array.isArray(loaded[key])) diskCache[key] = loaded[key];
    }
  }
} catch (_) {}

for (const key of Object.keys(diskCache)) {
  diskCache[key] = Object.assign(Object.create(null), diskCache[key]);
}
const cacheLimits = { plates: 350, details: 800, cityIndex: 180, districts: 250, pois: 100, microAreas: 160, revGeos: 300 };
function trimCache(now = Date.now()) {
  for (const [name, count] of Object.entries(cacheLimits)) {
    const entries = Object.entries(diskCache[name]).sort((a, b) => (b[1]?.ts || 0) - (a[1]?.ts || 0));
    for (const [index, [key, row]] of entries.entries()) {
      if (!row?.ts || index >= count || now - row.ts >= TTL_MS) delete diskCache[name][key];
    }
  }
  for (const [key, until] of microFailCooldown) if (until <= now) microFailCooldown.delete(key);
}
const inFlightMicro = new Map();
const microFailCooldown = new Map();
let overpassTail = Promise.resolve();
let overpassGlobalPauseUntil = 0;

function enqueueOverpass(fn) {
  const next = overpassTail.then(async () => {
    const wait = overpassGlobalPauseUntil - Date.now();
    if (wait > 0) await new Promise(r => setTimeout(r, Math.min(wait, 1200)));
    return fn();
  });
  overpassTail = next.catch(() => {}).then(() => new Promise(r => setTimeout(r, 220)));
  return next;
}

async function fetchOverpassJson(query) {
  if (Date.now() < overpassGlobalPauseUntil) throw new Error("OVERPASS_COOLDOWN");
  const endpoints = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
  ];
  let lastErr = null;
  for (const ep of endpoints) {
    const ctrl = new AbortController();
    const tm = setTimeout(() => ctrl.abort(), 7000);
    try {
      const r = await fetch(ep, {
        method: "POST",
        body: "data=" + encodeURIComponent(query),
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "User-Agent": "ChinaHousePriceAtlas/2.2 (local-research)",
        },
        signal: ctrl.signal,
      });
      if (r.status === 429) {
        overpassGlobalPauseUntil = Date.now() + 18000;
        throw new Error("OVERPASS_429");
      }
      if (!r.ok) throw new Error(`OVERPASS_${r.status}`);
      return await r.json();
    } catch (e) {
      lastErr = e;
      if (Date.now() < overpassGlobalPauseUntil) break;
    } finally {
      clearTimeout(tm);
    }
  }
  overpassGlobalPauseUntil = Date.now() + 15000;
  throw lastErr || new Error("overpass_failed");
}

let saveTimer = 0;
function scheduleSaveCache() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = 0;
    try {
      fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true });
      trimCache();
      writeJson(CACHE_FILE, diskCache);
    } catch (error) { console.warn("无法保存本地缓存", error.code); }
  }, 1500);
}

let fangPauseUntil = 0;
async function fetchFangHtml(url) {
  if (Date.now() < fangPauseUntil) throw new Error("upstream_cooldown");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 11000);
  try {
    const res = await fetch(url, {
      headers: { "user-agent": MOBILE_UA, accept: "text/html,application/xhtml+xml,*/*;q=0.8" },
      redirect: "follow",
      signal: controller.signal,
    });
    if ([403, 429, 456, 503].includes(res.status) || /captcha|authcode/i.test(res.url)) {
      fangPauseUntil = Date.now() + 120000;
      throw new Error("upstream_cooldown");
    }
    if (!res.ok) throw new Error(`HTTP_${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    const asciiHead = buf.subarray(0, 600).toString("latin1");
    const html = /charset=['"]?gb/i.test(asciiHead) ? new TextDecoder("gb18030").decode(buf) : buf.toString("utf8");
    if (html.length < 10000 && /验证码|访问过于频繁|安全验证|captcha/i.test(html)) {
      fangPauseUntil = Date.now() + 120000;
      throw new Error("upstream_cooldown");
    }
    return html;
  } finally {
    clearTimeout(timer);
  }
}

function sendJson(res, status, obj, cacheControl = "private, no-store") {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": cacheControl,
  });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  try {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    const host = req.headers.host;
    const port = server.address().port;
    if (host !== "127.0.0.1:" + port && host !== "localhost:" + port) {
      return sendJson(res, 403, { error: "invalid_host" });
    }
    if (!["GET", "HEAD"].includes(req.method)) {
      res.setHeader("Allow", "GET, HEAD");
      return sendJson(res, 405, { error: "method_not_allowed" });
    }
    const origin = "http://" + host;
    const u = new URL(req.url, origin);
    if (u.origin !== origin) return sendJson(res, 400, { error: "invalid_url" });
    const qParam = name => u.searchParams.get(name)?.trim() || "";
    const number = name => qParam(name) ? Number(qParam(name)) : NaN;
    if (u.pathname.startsWith("/api/")) {
      if (!API_ENABLED) return sendJson(res, 404, { error: "static" });
      if ((req.headers.origin && req.headers.origin !== origin) || req.headers["sec-fetch-site"] === "cross-site") {
        return sendJson(res, 403, { error: "same_origin_required" });
      }
      if (req.method !== "GET") return sendJson(res, 405, { error: "get_required" });
      if (u.searchParams.has("sf") && !(number("sf") >= 0.5 && number("sf") <= 2)) {
        return sendJson(res, 400, { error: "invalid_scale" });
      }
    }

    // On-demand API -2: Micro-Area Residential Polygons + 15-Min Living Circle POIs (WGS84 bbox -> GCJ02 compact JSON)
    if (u.pathname === "/api/microarea") {
      const s = number("s"), w = number("w");
      const n = number("n"), e = number("e");
      if (!AtlasGeo.validBox(s, w, n, e)) {
        return sendJson(res, 400, { ok: false, error: "invalid_bbox" }, "no-store");
      }
      const key = `${s.toFixed(3)}:${w.toFixed(3)}:${n.toFixed(3)}:${e.toFixed(3)}`;
      const cached = diskCache.microAreas?.[key];
      if (cached && Date.now() - cached.ts < TTL_MS) {
        return sendJson(res, 200, { ok: true, cached: true, res: cached.res, pois: cached.pois });
      }
      const failUntil = microFailCooldown.get(key) || 0;
      if (Date.now() < failUntil || Date.now() < overpassGlobalPauseUntil) {
        return sendJson(res, 200, { ok: false, transient: true, res: [], pois: [] }, "no-store");
      }

      let task = inFlightMicro.get(key);
      if (!task) {
        if (inFlightMicro.size >= 4) return sendJson(res, 429, { error: "queue_full" });
        const q = AtlasGeo.query(s, w, n, e);
        task = enqueueOverpass(async () => {
          const raw = await fetchOverpassJson(q);
          const { res: resList, pois: poiList } = AtlasGeo.parse(raw, wgs84ToGcj02Coord, classifyMicroPoiTags);
          diskCache.microAreas[key] = { ts: Date.now(), res: resList, pois: poiList };
          scheduleSaveCache();
          return { res: resList, pois: poiList };
        }).finally(() => inFlightMicro.delete(key));
        inFlightMicro.set(key, task);
      }

      try {
        const result = await task;
        return sendJson(res, 200, { ok: true, cached: false, res: result.res, pois: result.pois });
      } catch (_) {
        microFailCooldown.set(key, Date.now() + 60000);
        return sendJson(res, 200, { ok: false, transient: true, res: [], pois: [] }, "no-store");
      }
    }

    // On-demand API -1.5: Reverse Geocoding for Cursor Dwell (GCJ02 -> WGS84 -> Street/Community/Road)
    if (u.pathname === "/api/revgeo") {
      const gLon = number("lon"), gLat = number("lat");
      if (!AtlasGeo.validPoint(gLon, gLat)) return sendJson(res, 400, { ok: false, error: "invalid_coords" });
      const qLon = Math.round(gLon / 0.0018) * 0.0018;
      const qLat = Math.round(gLat / 0.0018) * 0.0018;
      const rKey = `${qLon.toFixed(4)}:${qLat.toFixed(4)}`;
      const cached = diskCache.revGeos?.[rKey];
      if (cached && Date.now() - cached.ts < TTL_MS) {
        return sendJson(res, 200, { ok: true, cached: true, info: cached.info });
      }
      const [wLon, wLat] = gcj02ToWgs84Coord(gLon, gLat);
      const ctrl = new AbortController();
      const tm = setTimeout(() => ctrl.abort(), 6500);
      try {
        let info = null;
        try {
          const nomRes = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${wLat}&lon=${wLon}&zoom=18&addressdetails=1&accept-language=zh-CN`, {
            headers: { "User-Agent": "ChinaHousePriceAtlas/2.1 (local-research)" },
            signal: ctrl.signal,
          });
          if (nomRes.ok) {
            const j = await nomRes.json();
            const addr = j.address || {};
            info = {
              name: String(j.name || "").trim(),
              category: String(j.category || "").trim(),
              road: String(addr.road || addr.pedestrian || "").trim(),
              community: String(addr.residential || addr.neighbourhood || addr.quarter || addr.hamlet || addr.village || "").trim(),
              street: String(addr.suburb || addr.town || addr.city_district || "").trim(),
              postcode: String(addr.postcode || "").trim(),
            };
          }
        } catch (_) {}
        if (!info || (!info.road && !info.community && !info.street)) {
          const phRes = await fetch(`https://photon.komoot.io/reverse?lat=${wLat}&lon=${wLon}`, {
            headers: { "User-Agent": "ChinaHousePriceAtlas/2.1 (local-research)" },
            signal: ctrl.signal,
          });
          if (phRes.ok) {
            const pj = await phRes.json();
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
        }
        if (!info) info = { name: "", category: "", road: "", community: "", street: "", postcode: "" };
        if (!diskCache.revGeos) diskCache.revGeos = {};
        const rKeys = Object.keys(diskCache.revGeos);
        if (rKeys.length > 300) delete diskCache.revGeos[rKeys[0]];
        diskCache.revGeos[rKey] = { ts: Date.now(), info };
        scheduleSaveCache();
        return sendJson(res, 200, { ok: true, cached: false, info });
      } finally {
        clearTimeout(tm);
      }
    }

    // On-demand API -1: Arbitrary POI / Landmark / Subway / Building Geocoding (WGS84 -> GCJ02)
    if (u.pathname === "/api/poi") {
      const q = String(u.searchParams.get("q") || "").trim().slice(0, 80);
      if (!q) return sendJson(res, 400, { error: "empty_query" });
      const cachedPoi = diskCache.pois?.[q];
      if (cachedPoi && Date.now() - cachedPoi.ts < TTL_MS) {
        return sendJson(res, 200, { ok: true, cached: true, results: cachedPoi.results });
      }
      const ctrl = new AbortController();
      const tm = setTimeout(() => ctrl.abort(), 8000);
      try {
        const nomRes = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=cn,hk,mo,tw&accept-language=zh-CN&q=${encodeURIComponent(q)}`, {
          headers: { "User-Agent": "ChinaHousePriceAtlas/2.0 (local-research)" },
          signal: ctrl.signal,
        });
        const arr = nomRes.ok ? await nomRes.json() : [];
        const results = (Array.isArray(arr) ? arr : []).map(it => {
          const wLon = Number(it.lon), wLat = Number(it.lat);
          const [gLon, gLat] = wgs84ToGcj02Coord(wLon, wLat);
          const parts = String(it.display_name || "").split(",").map(s => s.trim()).filter(Boolean);
          return {
            name: parts[0] || q,
            sub: parts.slice(1, 4).join(" · "),
            lon: gLon,
            lat: gLat,
          };
        });
        if (!diskCache.pois) diskCache.pois = {};
        diskCache.pois[q] = { ts: Date.now(), results };
        scheduleSaveCache();
        return sendJson(res, 200, { ok: true, cached: false, results });
      } finally {
        clearTimeout(tm);
      }
    }

    // On-demand API 0: City + District -> Discover District Slug, Street Plates & District Communities
    if (u.pathname === "/api/district") {
      const c = qParam("c");
      const dRaw = String(u.searchParams.get("d") || "").trim();
      const anchor = u.searchParams.has("anchor") ? number("anchor") : 0;
      if (!/^[a-z0-9]{1,30}$/i.test(c) || !dRaw || dRaw.length > 60 || !(anchor >= 0 && anchor <= 1e6)) return sendJson(res, 400, { error: "invalid_district_query" });

      const dKey = ["v2", c, dRaw, anchor].join(":");
      const cachedDist = diskCache.districts[dKey];
      if (cachedDist && Date.now() - cachedDist.ts < TTL_MS) {
        return sendJson(res, 200, { ok: true, cached: true, ...cachedDist.payload });
      }

      let distLinks = diskCache.cityIndex[c];
      if (!distLinks || Date.now() - distLinks.ts >= TTL_MS || !distLinks.list?.some(x => x.fp)) {
        const cityHtml = await fetchFangHtml(`https://m.fang.com/fangjia/${c}/`);
        distLinks = { ts: Date.now(), list: readDistrictLinks(cityHtml, c) };
        diskCache.cityIndex[c] = distLinks;
      }

      const matched = findDistrictLink(distLinks.list, dRaw);
      if (!matched) {
        const altc = String(u.searchParams.get("altc") || "").replace(/[^a-z0-9]/gi, "");
        if (altc && altc !== c) {
          return sendJson(res, 200, { ok: true, code: altc, du: `${altc}_list_pinggu`, scaleFactor: 1, plates: [], items: [] });
        }
        return sendJson(res, 200, { ok: true, code: c, du: `${c}_list_pinggu`, scaleFactor: 1, plates: [], items: [] });
      }

      let sf = 1;
      if (anchor > 500 && matched.fp > 500) {
        const ratio = anchor / matched.fp;
        if (Math.abs(ratio - 1) > 0.05) sf = Number(Math.max(0.78, Math.min(1.32, ratio)).toFixed(3));
      }

      const dHtml = await fetchFangHtml(`https://m.fang.com/fangjia/${matched.du}/`);
      const plates = readMarketPlates(dHtml, matched.du, sf).slice(0, 18);
      const rawComms = parsePlateCommunitiesHtml(dHtml, 1).filter(item => item.c === c);
      diskCache.plates[matched.du] = { ts: Date.now(), scoped: true, items: rawComms.map(x => ({ ...x, rp: x.p })) };
      const items = rawComms.map(it => ({ ...it, p: Math.round(it.p * sf), rp: sf !== 1 ? it.p : undefined }));
      const payload = { code: c, du: matched.du, scaleFactor: sf, plates, items };
      diskCache.districts[dKey] = { ts: Date.now(), payload };
      scheduleSaveCache();
      return sendJson(res, 200, { ok: true, cached: false, ...payload });
    }

    // On-demand API 1: Street/Plate -> Top Communities
    if (u.pathname === "/api/plate") {
      const slug = qParam("u");
      const sf = Number(u.searchParams.get("sf") || 1) || 1;
      if (!/^[a-z0-9]{1,30}_list_(?:pinggu|\d{1,12}(?:_\d{1,12})?)$/i.test(slug)) return sendJson(res, 400, { error: "invalid_plate_slug" });

      const cached = diskCache.plates[slug];
      if (cached?.scoped && Date.now() - cached.ts < TTL_MS && Array.isArray(cached.items)) {
        const scaled = cached.items.map(it => ({ ...it, p: Math.round((it.rp || it.p) * sf), rp: sf !== 1 ? (it.rp || it.p) : undefined }));
        return sendJson(res, 200, { ok: true, cached: true, items: scaled });
      }

      const html = await fetchFangHtml(`https://m.fang.com/fangjia/${slug}/`);
      let rawItems = parsePlateCommunitiesHtml(html, 1);
      if (!rawItems.length && slug.endsWith("_list_pinggu")) {
        const cityPrefix = slug.split("_list_")[0];
        if (cityPrefix) {
          try {
            const rootHtml = await fetchFangHtml(`https://m.fang.com/fangjia/${cityPrefix}/`);
            rawItems = parsePlateCommunitiesHtml(rootHtml, 1);
          } catch (_) {}
          if (!rawItems.length) {
            try {
              const xfHtml = await fetchFangHtml(`https://m.fang.com/xf/${cityPrefix}/`);
              rawItems = parseXfEstatesFallbackHtml(xfHtml, 1);
            } catch (_) {}
          }
        }
      }
      rawItems = rawItems.filter(item => item.c === slug.split("_")[0]);
      if (rawItems.length) diskCache.plates[slug] = { ts: Date.now(), scoped: true, items: rawItems.map(x => ({ ...x, rp: x.p })) };
      scheduleSaveCache();
      const scaled = rawItems.map(it => ({ ...it, p: Math.round(it.p * sf), rp: sf !== 1 ? it.p : undefined }));
      return sendJson(res, 200, { ok: true, cached: false, items: scaled });
    }

    // On-demand API 2: Single Community -> Coordinates, Specs, Listings & Yield
    if (u.pathname === "/api/community") {
      const c = qParam("c");
      const id = qParam("id");
      const sf = Number(u.searchParams.get("sf") || 1) || 1;
      if (!/^[a-z0-9]{1,30}$/i.test(c) || !/^\d{1,22}$/.test(id)) return sendJson(res, 400, { error: "invalid_community_id" });

      const isXf = u.searchParams.get("xf") === "1";
      const cacheKey = (isXf ? "xf:" : "") + c + ":" + id;
      const cached = diskCache.details[cacheKey];
      if (cached && Date.now() - cached.ts < TTL_MS && cached.detail && (cached.detail.schemaV || 0) >= 2) {
        const d = { ...cached.detail };
        if (d.rawPrice) d.price = Math.round(d.rawPrice * sf);
        return sendJson(res, 200, { ok: true, cached: true, detail: d });
      }

      const targetUrl = isXf ? `https://m.fang.com/xf/${c}/${id}.html` : `https://m.fang.com/xiaoqu/${c}/${id}.html`;
      const html = await fetchFangHtml(targetUrl);
      const detail = parseCommunityDetailHtml(html, c, id, 1);
      if (!detail?.name && !detail?.rawPrice) return sendJson(res, 502, { error: "detail_unavailable" });
      diskCache.details[cacheKey] = { ts: Date.now(), detail };
      scheduleSaveCache();
      const scaledDetail = { ...detail, price: detail.rawPrice ? Math.round(detail.rawPrice * sf) : null };
      return sendJson(res, 200, { ok: true, cached: false, detail: scaledDetail });
    }

    const reqPath = u.pathname === "/" ? "index.html" : u.pathname.slice(1);
    if (!PUBLIC_FILES.has(reqPath)) {
      res.writeHead(404); res.end("Not found"); return;
    }
    const filePath = path.join(ROOT, reqPath);
    fs.readFile(filePath, (err, buf) => {
      if (err) { res.writeHead(404); res.end("Not found"); return; }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        "Content-Type": MIME[ext] || "application/octet-stream",
        "Cache-Control": "no-store, no-cache, must-revalidate",
      });
      if (API_ENABLED && (reqPath === "index.html" || reqPath === "china.html")) {
        res.end(buf.toString("utf8").replace("<head>", '<head><meta name="atlas-api" content="local">'));
      } else {
        res.end(buf);
      }
    });
  } catch (err) {
    sendJson(res, 502, { ok: false, error: "upstream_unavailable" });
  }
});

if (require.main === module) {
  const args = process.argv.slice(2).filter(v => v !== "--static");
  const value = process.env.PORT || args[0] || "8788";
  if (args.length > 1 || !/^\d{1,5}$/.test(value) || Number(value) > 65535) {
    console.error("用法：node scripts/serve-local.js [端口号 0–65535] [--static]");
    process.exit(1);
  }
  server.listen(Number(value), "127.0.0.1", () => {
    console.log("Atlas " + (API_ENABLED ? "hybrid" : "static") + " http://127.0.0.1:" + server.address().port);
  });
}
module.exports = server;
