// Optional neighbourhood requests and straight-line amenity distances.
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

const livingSections = {
  subway: "轨道与枢纽", exit: "地铁口", bus: "公交", shop: "商超菜场", school: "教育", hospital: "医疗",
  park: "自然景观", culture: "文体", environment: "环境核实",
};
function livingSection(kind) {
  if (kind === "exit") return "exit";
  if (kind === "bus") return "bus";
  return ({ transit: "subway", care: "hospital", study: "school", daily: "shop", nature: "park",
    culture: "culture", environment: "environment" })[osmCatalog[kind]?.group];
}

// Keep small per-cell buckets for repeated hovers. The exact geodesic test below
// still decides which side of a radius the feature lies on.
function* nearbyPoints(cell, lon, lat, dx, dy) {
  const step = .012;
  const left = Math.floor((lon - dx) / step), right = Math.floor((lon + dx) / step);
  const top = Math.floor((lat + dy) / step), bottom = Math.floor((lat - dy) / step);
  if (cell.pois.length < 500 || (right - left + 1) * (top - bottom + 1) > 360) {
    yield* cell.pois;
    return;
  }
  if (!cell._grid) {
    cell._grid = new Map();
    for (const p of cell.pois) {
      if (!osmCatalog[p?.kind]?.group || !AtlasGeo.validPoint(p.lon, p.lat)) continue;
      const key = Math.floor(p.lon / step) * 20000 + Math.floor(p.lat / step);
      if (!cell._grid.has(key)) cell._grid.set(key, []);
      cell._grid.get(key).push(p);
    }
  }
  for (let x = left; x <= right; ++x) for (let y = bottom; y <= top; ++y) {
    const points = cell._grid.get(x * 20000 + y);
    if (points) yield* points;
  }
}

function queryNearbyLivingCircle(gLon, gLat, radiusKm = 1.2, snapshot = null) {
  const empty = { hasData: false, ...Object.fromEntries(Object.keys(livingSections).map(k => [k, []])) };
  if (!AtlasGeo.validPoint(gLon, gLat) || !Number.isFinite(radiusKm) || radiusKm <= 0 ||
      (!snapshot && !microCellCache.size && !metroNetworkCache)) return empty;
  // Two addresses on opposite sides of a street can have different nearest stops.
  const memoKey = `${gLon}:${gLat}:${radiusKm}:${microDataVersion}`;
  const memoHit = !snapshot && livingCircleMemo.get(memoKey);
  if (memoHit) return memoHit;

  const dLat = radiusKm / 110, dLon = dLat / Math.max(.01, Math.cos(gLat * Math.PI / 180));
  const nearest = Object.fromEntries(Object.keys(livingSections).map(k => [k, new Map()]));
  const distance = (lon, lat) => {
    if (Math.abs(lat - gLat) > dLat || Math.abs(lon - gLon) > dLon) return null;
    const km = haversineKm(gLon, gLat, lon, lat);
    return km <= radiusKm ? Math.round(km * 1000) : null;
  };
  const remember = (group, place) => {
    const key = place.kind + ":" + (place.anonymous || place.kind === "exit" ? (place.ref || [place.lon, place.lat].join(",")) :
      place.name.trim().replace(/地铁站$/, ""));
    if (!group.has(key) || place.distM < group.get(key).distM) group.set(key, place);
  };
  for (const cell of snapshot?.cells || facilityCells()) {
    if (!Array.isArray(cell?.pois)) continue;
    for (const p of nearbyPoints(cell, gLon, gLat, dLon, dLat)) {
      if (!p || duplicateStation(p)) continue;
      const bucket = livingSection(p.kind);
      if (!Object.hasOwn(nearest, bucket) || typeof p.name !== "string" || !AtlasGeo.validPoint(p.lon, p.lat)) continue;
      const distM = distance(p.lon, p.lat);
      if (distM === null) continue;
      const clean = p.kind === "exit" ? formatSmartBadgeName(facilityName(p), 24) :
        p._short || (p._short = formatSmartBadgeName(p.name, 24));
      remember(nearest[bucket], { name: p.name, shortName: p.network ? p.shortName : clean, distM, kind: p.kind,
        network: p.network, color: p.color,
        anonymous: !!p.anonymous, lon: p.lon, lat: p.lat, ref: p.ref });
    }
  }
  for (const place of nearbySites(gLon, gLat, radiusKm * 1000, "", snapshot?.areas)) {
    const group = nearest[livingSection(place.kind)];
    if (group) remember(group, place);
  }
  const out = { hasData: false };
  for (const [kind, group] of Object.entries(nearest)) {
    out[kind] = [...group.values()].sort((a, b) => a.distM - b.distM);
    if (group.size) out.hasData = true;
  }
  if (snapshot) return out;
  if (livingCircleMemo.size > 80) livingCircleMemo.clear();
  livingCircleMemo.set(memoKey, out);
  return out;
}

// Avoid exporting precise coordinates, technical IDs or a long list of all POIs.
function livingSummaryForAdvisor(lon, lat) {
  const result = queryNearbyLivingCircle(lon, lat, 1.2);
  return Object.fromEntries(Object.entries(livingSections).map(([k, title]) => [
    title, result[k].slice(0, 3).map(({ name, kind, distM }) => ({ name, type: osmCatalog[kind].label, distM })),
  ]));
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
