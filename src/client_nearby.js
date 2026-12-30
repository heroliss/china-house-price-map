// Optional neighbourhood requests and straight-line amenity distances.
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
  if (!liveExtras) return null;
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
        const apiRes = await timedFetch(`/api/microarea?s=${s.toFixed(4)}&w=${w.toFixed(4)}&n=${n.toFixed(4)}&e=${e.toFixed(4)}`);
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

    if (HAS_LOCAL_API || !liveExtras) return null;
    // Browser CORS Overpass fallback (for GitHub Pages pure static mode)
    const q = AtlasGeo.query(s, w, n, e);
    const endpoints = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];
    for (const ep of endpoints) {
      if (!liveExtras) break;
      try {
        const res = await timedFetch(ep, {
          method: "POST",
          body: "data=" + encodeURIComponent(q),
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
        }, 7000);
        if (res.status === 429) {
          microGlobalPauseUntil = Date.now() + 18000;
          break;
        }
        if (!res.ok) continue;
        const raw = await res.json();
        const { res: resList, pois: poiList } = AtlasGeo.parse(raw, wgs84ToGcj02Coord, classifyMicroPoiTags);
        const payload = { ts: Date.now(), res: resList, pois: poiList };
        microCellCache.set(key, payload);
        microDataVersion += 1;
        persistMicroCache();
        return payload;
      } catch (_) {
        // The next endpoint can recover transient network failures.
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

function queryNearbyLivingCircle(gLon, gLat, radiusKm = 1.2) {
  const empty = { hasData: false, subway: [], school: [], hospital: [], shop: [], park: [] };
  if (!AtlasGeo.validPoint(gLon, gLat) || !Number.isFinite(radiusKm) || radiusKm <= 0 ||
      (!microCellCache.size && !metroNetworkCache)) return empty;
  // Two addresses on opposite sides of a street can have different nearest stops.
  const memoKey = `${gLon}:${gLat}:${radiusKm}:${microDataVersion}`;
  const memoHit = livingCircleMemo.get(memoKey);
  if (memoHit) return memoHit;

  const dLat = radiusKm / 110, dLon = dLat / Math.max(.01, Math.cos(gLat * Math.PI / 180));
  const nearest = { subway: new Map(), school: new Map(), hospital: new Map(), shop: new Map(), park: new Map() };
  const distance = (lon, lat) => {
    if (Math.abs(lat - gLat) > dLat || Math.abs(lon - gLon) > dLon) return null;
    const km = haversineKm(gLon, gLat, lon, lat);
    return km <= radiusKm ? Math.round(km * 1000) : null;
  };
  const remember = (group, place) => {
    const key = place.name.trim().replace(/地铁站$/, "");
    if (!group.has(key) || place.distM < group.get(key).distM) group.set(key, place);
  };
  for (const city of metroNetworkCache?.cities || []) {
    const bb = city.bbox;
    if (bb && (gLon < bb[0] - dLon || gLon > bb[2] + dLon || gLat < bb[1] - dLat || gLat > bb[3] + dLat)) continue;
    for (const st of city.stations) {
      const distM = distance(...st.p);
      if (distM === null) continue;
      const lineTag = st.ls.slice(0, 2).map(li => city.lines[li]?.b).filter(Boolean).join("/");
      const shortName = lineTag ? `${st.n}(${lineTag}号线)` : st.n;
      remember(nearest.subway, { name: st.n, shortName, distM, color: city.lines[st.ls[0]]?.cl || "#0284c7" });
    }
  }
  for (const cell of microCellCache.values()) {
    for (const p of cell?.pois || []) {
      const bucket = p.kind === "rail" ? "subway" : p.kind;
      if (!Object.hasOwn(nearest, bucket)) continue;
      const distM = distance(p.lon, p.lat);
      if (distM === null) continue;
      const clean = p._short || (p._short = formatSmartBadgeName(p.name, 24));
      remember(nearest[bucket], { name: p.name, shortName: p.kind === "rail" ? `${clean}[铁路]` : clean, distM });
    }
  }
  const out = { hasData: false };
  for (const [kind, group] of Object.entries(nearest)) {
    out[kind] = [...group.values()].sort((a, b) => a.distM - b.distM);
    if (group.size) out.hasData = true;
  }
  if (livingCircleMemo.size > 400) livingCircleMemo.clear();
  livingCircleMemo.set(memoKey, out);
  return out;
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
  if (!liveExtras || state.scale < 13 || key === lastRevGeoReqKey) return null;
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
        const res = await timedFetch(`/api/revgeo?lon=${gLon.toFixed(5)}&lat=${gLat.toFixed(5)}`);
        if (res.ok && (res.headers.get("content-type") || "").includes("json")) {
          const j = await res.json();
          if (j.ok && j.info) info = j.info;
        }
      }
      if (!info) {
        // Use Photon reverse geocoding in browser CORS mode (returns Access-Control-Allow-Origin: *)
        const [wLon, wLat] = gcj02ToWgs84Client(gLon, gLat);
        const pr = await timedFetch(`https://photon.komoot.io/reverse?lat=${wLat}&lon=${wLon}`, {}, 5500);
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
