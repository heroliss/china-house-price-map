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
      'node["place"~"^(suburb|town|village|quarter|neighbourhood)$"]["name"]',
      'node["station"="subway"]', 'node["railway"~"^(station|subway_entrance|tram_stop|halt)$"]',
      'node["highway"="bus_stop"]', 'nwr["amenity"~"^(school|kindergarten|hospital|clinic|marketplace|bus_station|library|ferry_terminal|theatre|cinema|university|pharmacy)$"]',
      'nwr["shop"~"^(mall|supermarket|department_store|greengrocer)$"]', 'nwr["leisure"~"^(park|sports_centre|stadium)$"]',
      'nwr["tourism"~"^(museum|viewpoint|attraction)$"]', 'nwr["man_made"~"^(works|wastewater_plant)$"]',
    ];
    return '[out:json][timeout:8];way["landuse"="residential"]["name"](' + bbox +
      ')->.res;.res out body geom qt 160;(' +
      filters.map(f => f + '(' + bbox + ');').join("") + ')->.pois;.pois out center qt 250;';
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
      const tags = el?.tags;
      if (!tags || ["disused", "abandoned", "demolished", "construction"].some(k => tags[k] === "yes")) continue;
      let name = String(tags["name:zh"] || tags.name || "").trim().slice(0, 100);
      const ref = ["node", "way", "relation"].includes(el.type) && Number.isSafeInteger(el.id) && el.id > 0
        ? el.type[0] + el.id : undefined;
      if (tags.landuse === "residential") {
        const ring = el.geometry;
        if (!name || !Array.isArray(ring) || ring.length < 4 || ring.length > 12000 ||
            !ring.every(g => g && validPoint(g.lon, g.lat)) ||
            ring[0].lon !== ring.at(-1).lon || ring[0].lat !== ring.at(-1).lat) continue;
        const pts = [];
        for (const g of ring.slice(0, -1)) pts.push(convert(g.lon, g.lat));
        const center = pts.length >= 3 && ringCenter(pts);
        if (!center) continue;
        const key = "r:" + name + ":" + center.join(",");
        if (!seen.has(key)) { seen.add(key); res.push({ name, pts, center, osmId: ref?.startsWith("w") ? el.id : undefined }); }
        continue;
      }
      const kind = classify(el.tags);
      const x = el.lon ?? el.center?.lon, y = el.lat ?? el.center?.lat;
      if (!kind || !validPoint(x, y)) continue;
      if (kind === "exit") {
        const number = String(tags.ref || tags.local_ref || "").trim().slice(0, 16);
        if (number && !name.includes(number)) name = (name || "地铁") + " " + number + "口";
      }
      if (!name && kind === "place") continue;
      const catalog = typeof osmCatalog !== "undefined" ? osmCatalog : module.require("./osm-catalog.json");
      const anonymous = !name;
      name ||= catalog[kind]?.label || "";
      if (!name) continue;
      const [lon, lat] = convert(x, y);
      const key = [kind, name, lon.toFixed(4), lat.toFixed(4)].join(":");
      if (!seen.has(key)) { seen.add(key); pois.push({ kind, name, lon, lat, ref, anonymous }); }
    }
    return { res, pois };
  }
  // Maintain a short ordered list instead of sorting an entire urban view.
  // When grouping is enabled a closer duplicate must replace the earlier one.
  function closestFacilities(points, includes, distanceTo, label, limit = 5, category = null) {
    const nearest = [];
    let count = 0;
    for (const p of points) {
      if (!includes(p.kind)) continue;
      count++;
      const distance = distanceTo(p);
      if (!Number.isFinite(distance) || (nearest.length === limit && distance >= nearest.at(-1).distance)) continue;
      if (category || label) {
        const key = category ? category(p) : label(p);
        const idx = nearest.findIndex(t => category ? category(t.p) === key : t.p.kind === p.kind && label(t.p) === key);
        if (idx >= 0) {
          if (distance >= nearest[idx].distance) continue;
          nearest.splice(idx, 1);
        }
      }
      let pos = nearest.length;
      while (pos && nearest[pos - 1].distance > distance) --pos;
      nearest.splice(pos, 0, { p, distance });
      if (nearest.length > limit) nearest.pop();
    }
    return { count, nearest };
  }
  return { query, parse, validPoint, validBox, ringCenter, closestFacilities };
})();
if (typeof module !== "undefined" && module.exports) module.exports = AtlasGeo;
