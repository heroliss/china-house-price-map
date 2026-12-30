#!/usr/bin/env node
// Rebuild the optional AMap rail snapshot. A failed refresh must not remove cities.
const { checkMetro } = require("./lib/geodata");
const { writeJson } = require("./lib/sources");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const OUT_FILE = path.join(ROOT, "data", "china_metro.json");
const BASE_URL = "https://map.amap.com/service/subway";
const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "Referer": "https://map.amap.com/subway/index.html",
};

const HUB_RE = /(火车|高铁|机场|航站楼|深圳北|广州南|广州东|广州白云|上海虹桥|虹桥火车站|上海南|上海西|北京南|北京西|北京北|北京朝阳|北京丰台|西九龙|罗湖|福田|杭州东|杭州西|南京南|武汉站|汉口火车站|成都东|重庆北|重庆西|西安北|天津站|天津西|沈阳北|长春站|哈尔滨西|济南西|青岛北|郑州东|长沙南|合肥南|厦门北|福州南|昆明南|南宁东|贵阳北|石家庄站|太原南|兰州西)/;

function cleanCityName(name) {
  return String(name || "")
    .replace(/(特别行政区|土家族苗族自治州|自治州|地区|盟|市)$/, "")
    .trim();
}

function formatLineBadge(rawLn, rawKn) {
  const ln = String(rawLn || rawKn || "").trim();
  // Match multi-number combined lines like "2号线/8号线" or "2号线(8号线)"
  const multiNum = ln.match(/^([A-Z]?\d+)号线\s*[/／(（]\s*([A-Z]?\d+)号线/i);
  if (multiNum) {
    return { n: `${multiNum[1]}/${multiNum[2]}号线`, b: `${multiNum[1]}/${multiNum[2]}` };
  }
  const singleNum = ln.match(/^([A-Z]?\d+)号线(支线|东延|西延|南延|北延)?/i);
  if (singleNum) {
    const suf = singleNum[2] ? "支" : "";
    return { n: `${singleNum[1]}号线${singleNum[2] || ""}`, b: `${singleNum[1]}${suf}` };
  }
  const sLine = ln.match(/^(S\d+|R\d+|T\d+|APM|BRT)/i);
  if (sLine) {
    return { n: ln.replace(/\/.*$/, "").slice(0, 10), b: sLine[1].toUpperCase() };
  }
  const clean = ln
    .replace(/^地铁/, "")
    .replace(/^台北捷运/, "")
    .replace(/^新北捷运/, "")
    .replace(/\/.*$/, "")
    .replace(/[（(][^）)]*[）)]/g, "")
    .trim();
  const shortB = clean.replace(/(线|轨道|快线|轻轨|有轨电车|云巴|磁浮)$/, "").slice(0, 2) || clean.slice(0, 2);
  return { n: clean.slice(0, 10) || ln.slice(0, 10), b: shortB || "轨" };
}

function normalizeColor(cl) {
  const hex = String(cl || "").replace(/^#/, "").trim();
  if (/^[0-9a-fA-F]{6}$/.test(hex)) return `#${hex.toUpperCase()}`;
  return "#0284C7";
}

async function fetchJson(srhdata) {
  const url = `${BASE_URL}?_${Date.now()}&srhdata=${encodeURIComponent(srhdata)}`;
  const ctrl = new AbortController();
  const tm = setTimeout(() => ctrl.abort(), 12000);
  try {
    const res = await fetch(url, { headers: HEADERS, signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP_${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(tm);
  }
}

function parseCityGraph(cityMeta, raw) {
  const rawLines = Array.isArray(raw?.l) ? raw.l : [];
  if (!rawLines.length) return null;

  const lines = [];
  const seenTrace = new Set();
  const stationBuckets = new Map(); // name -> [{ sumLon, sumLat, cnt, t, hub, ls: Set }]

  let minLon = Infinity, minLat = Infinity, maxLon = -Infinity, maxLat = -Infinity;

  for (const rl of rawLines) {
    const rawSts = Array.isArray(rl.st) ? rl.st : [];
    const pts = [];
    const validSts = [];
    for (const s of rawSts) {
      // Skip unbuilt/planned stations when explicitly marked su==="3" or missing coords
      if (String(s.su || "") === "3") continue;
      const parts = String(s.sl || "").split(",");
      if (parts.length !== 2) continue;
      const lon = Number(parts[0]), lat = Number(parts[1]);
      if (!Number.isFinite(lon) || !Number.isFinite(lat) || lon < 70 || lon > 140 || lat < 15 || lat > 56) continue;
      const rLon = Number(lon.toFixed(5)), rLat = Number(lat.toFixed(5));
      pts.push([rLon, rLat]);
      validSts.push({ n: String(s.n || "").trim(), lon: rLon, lat: rLat, t: String(s.t || "") === "1" });
      if (rLon < minLon) minLon = rLon;
      if (rLon > maxLon) maxLon = rLon;
      if (rLat < minLat) minLat = rLat;
      if (rLat > maxLat) maxLat = rLat;
    }
    if (pts.length < 2) continue;

    // Deduplicate identical express/local duplicate polylines
    const traceKey = `${rl.ln}|${pts[0][0]},${pts[0][1]}|${pts[pts.length - 1][0]},${pts[pts.length - 1][1]}|${pts.length}`;
    if (seenTrace.has(traceKey)) continue;
    seenTrace.add(traceKey);

    const { n, b } = formatLineBadge(rl.ln, rl.kn);
    const cl = normalizeColor(rl.cl);
    const lineIdx = lines.length;
    lines.push({
      n,
      b,
      fn: String(rl.kn || rl.ln || n).trim().slice(0, 22),
      cl,
      lo: String(rl.lo || "") === "1" ? 1 : 0,
      pts,
    });

    for (const st of validSts) {
      if (!st.n) continue;
      let list = stationBuckets.get(st.n);
      if (!list) { list = []; stationBuckets.set(st.n, list); }
      let cluster = list.find(c => Math.abs(c.sumLon / c.cnt - st.lon) < 0.0045 && Math.abs(c.sumLat / c.cnt - st.lat) < 0.0045);
      if (!cluster) {
        cluster = {
          n: st.n,
          sumLon: 0,
          sumLat: 0,
          cnt: 0,
          t: false,
          hub: HUB_RE.test(st.n),
          ls: new Set(),
        };
        list.push(cluster);
      }
      cluster.sumLon += st.lon;
      cluster.sumLat += st.lat;
      cluster.cnt += 1;
      if (st.t) cluster.t = true;
      cluster.ls.add(lineIdx);
    }
  }

  if (!lines.length || !Number.isFinite(minLon)) return null;

  const stations = [];
  for (const list of stationBuckets.values()) {
    for (const c of list) {
      const ls = [...c.ls];
      // Deduplicate branch lines that share the exact same badge & color on the same station
      const uniqLs = [];
      const seenBadges = new Set();
      for (const idx of ls) {
        const bk = `${lines[idx].b}:${lines[idx].cl}`;
        if (seenBadges.has(bk)) continue;
        seenBadges.add(bk);
        uniqLs.push(idx);
      }
      stations.push({
        n: c.n,
        p: [Number((c.sumLon / c.cnt).toFixed(5)), Number((c.sumLat / c.cnt).toFixed(5))],
        t: (c.t || uniqLs.length > 1) ? 1 : 0,
        hub: c.hub ? 1 : 0,
        ls: uniqLs,
      });
    }
  }

  return {
    c: cleanCityName(cityMeta.cityname),
    ad: String(cityMeta.adcode),
    bbox: [
      Number((minLon - 0.04).toFixed(4)),
      Number((minLat - 0.04).toFixed(4)),
      Number((maxLon + 0.04).toFixed(4)),
      Number((maxLat + 0.04).toFixed(4)),
    ],
    lines,
    stations,
  };
}

async function main() {
  const listJson = await fetchJson("citylist.json");
  const citylist = Array.isArray(listJson?.citylist) ? listJson.citylist : [];
  if (!citylist.length) throw new Error("Empty citylist from AMap subway API");

  const cities = [];
  let failed = 0;
  const concurrency = 4;
  let cursor = 0;

  async function worker() {
    while (cursor < citylist.length) {
      const item = citylist[cursor++];
      const file = `${item.adcode}_drw_${item.spell}.json`;
      try {
        const raw = await fetchJson(file);
        const parsed = parseCityGraph(item, raw);
        if (!parsed) throw new Error("Empty station graph");
        cities.push(parsed);
      } catch (err) {
        failed += 1;
        console.warn(`Skipped ${item.cityname} (${file}): ${err.message}`);
      }
      await new Promise(r => setTimeout(r, 70));
    }
  }

  await Promise.all(Array.from({ length: concurrency }, worker));
  if (failed) throw new Error(`${failed} city downloads failed, keeping existing metro snapshot`);
  cities.sort((a, b) => b.stations.length - a.stations.length || a.ad.localeCompare(b.ad));
  const prior = fs.existsSync(OUT_FILE) ? JSON.parse(fs.readFileSync(OUT_FILE, "utf8")).cities : [];
  checkMetro(cities, prior);

  const lineCount = cities.reduce((s, c) => s + c.lines.length, 0);
  const stationCount = cities.reduce((s, c) => s + c.stations.length, 0);
  const payload = {
    updatedAt: new Date().toISOString().slice(0, 10),
    cityCount: cities.length,
    lineCount,
    stationCount,
    cities,
  };

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  writeJson(OUT_FILE, payload);
  console.log(`Wrote ${path.relative(ROOT, OUT_FILE)}: ${cities.length} cities (${failed} skipped), ${lineCount} lines, ${stationCount} stations, ${(fs.statSync(OUT_FILE).size / 1024).toFixed(1)} KB`);
}

module.exports = { parseCityGraph, formatLineBadge };
if (require.main === module) main().catch(err => {
  console.error(err);
  process.exit(1);
});
