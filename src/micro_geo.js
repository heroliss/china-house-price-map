// Shared browser and loopback-server adapter. Input bounds are WGS84, outputs are GCJ-02.
const AtlasGeo = (() => {
  const validPoint = (x, y) => Number.isFinite(x) && Number.isFinite(y) && Math.abs(x) <= 180 && Math.abs(y) <= 85;
  function validBox(s, w, n, e) {
    return validPoint(w, s) && validPoint(e, n) && n > s && e > w && n - s <= 0.08 && e - w <= 0.08;
  }

  function query(s, w, n, e) {
    if (!validBox(s, w, n, e)) throw new RangeError("Invalid micro bounds");
    const bbox = [s, w, n, e].map(x => x.toFixed(4)).join(",");
    const filters = [
      'node["place"~"suburb|town|village|quarter|neighbourhood"]',
      'node["station"="subway"]',
      'node["railway"~"station|subway_entrance"]',
      'nwr["amenity"~"school|kindergarten|hospital|clinic|marketplace"]',
      'nwr["shop"~"mall|supermarket|department_store"]',
      'nwr["leisure"="park"]',
    ];
    return '[out:json][timeout:8];way["landuse"="residential"]["name"](' + bbox +
      ')->.res;.res out body geom qt 160;(' +
      filters.map(f => f + '["name"](' + bbox + ');').join("") + ')->.pois;.pois out center qt 150;';
  }

  // Use the centroid of the polygon, not the centroid of its surveyed vertices.
  function ringCenter(points) {
    const [ox, oy] = points[0];
    let x = 0, y = 0, area = 0;
    let prev = points.at(-1);
    for (const cur of points) {
      const x0 = prev[0] - ox, y0 = prev[1] - oy, x1 = cur[0] - ox, y1 = cur[1] - oy;
      const cross = x0 * y1 - y0 * x1;
      area += cross;
      x += (x0 + x1) * cross;
      y += (y0 + y1) * cross;
      prev = cur;
    }
    if (Math.abs(area) < 1e-14) return null;
    return [ox + x / (3 * area), oy + y / (3 * area)].map(v => Number(v.toFixed(6)));
  }

  function parse(raw, convert, classify) {
    if (!Array.isArray(raw?.elements) || raw.remark) throw new Error("Incomplete Overpass response");
    const res = [], pois = [], seen = new Set();
    for (const el of raw.elements) {
      const name = String(el?.tags?.name || "").trim().slice(0, 120);
      if (!name) continue;
      if (el.tags.landuse === "residential" && Array.isArray(el.geometry)) {
        const pts = [];
        const step = Math.max(1, Math.ceil(el.geometry.length / 100));
        for (let i = 0; i < el.geometry.length; i += step) {
          const g = el.geometry[i];
          if (g && validPoint(g.lon, g.lat)) pts.push(convert(g.lon, g.lat));
        }
        const center = pts.length >= 3 && ringCenter(pts);
        if (!center) continue;
        const key = "r:" + name + ":" + center.join(",");
        if (!seen.has(key)) { seen.add(key); res.push({ name, pts, center }); }
        continue;
      }
      const kind = classify(el.tags);
      const x = el.lon ?? el.center?.lon, y = el.lat ?? el.center?.lat;
      if (!kind || !validPoint(x, y)) continue;
      const [lon, lat] = convert(x, y);
      const key = [kind, name, lon.toFixed(4), lat.toFixed(4)].join(":");
      if (!seen.has(key)) { seen.add(key); pois.push({ kind, name, lon, lat }); }
    }
    return { res, pois };
  }
  return { query, parse, validPoint, validBox, ringCenter };
})();
if (typeof module !== "undefined" && module.exports) module.exports = AtlasGeo;
