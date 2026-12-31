// Stateless helpers for the local OpenStreetMap shards. The legacy delta ring
// is still readable when a browser has the old index in its HTTP cache.
const AtlasOsm = (() => {
  const e5 = (x, y) => Number.isSafeInteger(x) && Number.isSafeInteger(y) &&
    Math.abs(x) <= 18e6 && Math.abs(y) <= 85e5;
  const validId = id => Number.isSafeInteger(id) && id !== 0;
  function sourceUrl(id) {
    if (validId(id)) return "https://www.openstreetmap.org/" + (id < 0 ? "relation/" : "way/") + Math.abs(id);
    const parts = typeof id === "string" && /^([nwr])([1-9]\d{0,15})$/.exec(id);
    if (!parts) return "";
    return "https://www.openstreetmap.org/" + ({ n: "node", w: "way", r: "relation" })[parts[1]] + "/" + parts[2];
  }

  function validTable(rows, length) {
    return Array.isArray(rows) && rows.length < 15000 && rows.every(t =>
      Array.isArray(t) && t.length === length && e5(t[0], t[1]) && e5(t[2], t[3]) &&
      t[0] <= t[2] && t[1] <= t[3] && t.slice(4).every(n => Number.isSafeInteger(n) && n >= 0));
  }
  function validIndex(j) {
    return (j?.schema === 1 || (j?.schema === 2 && validTable(j.context, 7) && (!j.lines || validTable(j.lines, 5)))) &&
      Number.isInteger(j.nameGroups) && j.nameGroups > 0 && j.nameGroups <= 256 && validTable(j.tiles, 6);
  }

  function decodeRing(values, convert) {
    if (!Array.isArray(values) || values.length < 6 || values.length > 12000 || values.length % 2) return null;
    let x = 0, y = 0, area = 0;
    const pts = [];
    for (let i = 0; i < values.length; i += 2) {
      const dx = values[i], dy = values[i + 1];
      if (!Number.isSafeInteger(dx) || !Number.isSafeInteger(dy)) return null;
      area += x * dy - y * dx;
      x += dx; y += dy;
      if (!e5(x, y)) return null;
      pts.push(convert(x / 1e5, y / 1e5));
    }
    return area + x * values[1] - y * values[0] === 0 ? null : pts;
  }
  function decodeArea(row, modern, convert, centroid) {
    if (!Array.isArray(row) || !validId(row[0]) || typeof row[1] !== "string" || row[1].length > 200) return null;
    if (modern && (row.length < 5 || row.length > 1504 || !e5(row[2], row[3]))) return null;
    const rings = [];
    for (const data of modern ? row.slice(4) : [row.slice(2)]) {
      const ring = decodeRing(data, convert);
      if (!ring) return null;
      rings.push(ring);
    }
    const center = modern ? convert(row[2] / 1e5, row[3] / 1e5) : centroid(rings[0]);
    if (!center) return null;
    return { osmId: row[0], name: row[1], center, pts: rings[0], rings };
  }
  function projectArea(comp, project) {
    if (comp._d && comp._bbox) return comp;
    let d = "", minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const ring of comp.rings || [comp.pts]) {
      for (let j = 0; j < ring.length; ++j) {
        const pt = project(...ring[j]);
        minX = Math.min(minX, pt.x); maxX = Math.max(maxX, pt.x);
        minY = Math.min(minY, pt.y); maxY = Math.max(maxY, pt.y);
        d += (j ? "L" : "M") + pt.x.toFixed(4) + " " + pt.y.toFixed(4);
      }
      d += "Z";
    }
    comp._d = d;
    comp._bbox = { minX, minY, maxX, maxY };
    comp._projSpan = { w: maxX - minX, h: maxY - minY };
    return comp;
  }
  function areaBounds(row) {
    if (row?._bounds) return row._bounds;
    if (!Array.isArray(row) || !validId(row[0]) || row.length < 5 || !e5(row[2], row[3]) || row.length > 1504) return null;
    let west = row[2], east = west, south = row[3], north = south;
    for (let i = 4; i < row.length; ++i) {
      const ring = row[i];
      if (!Array.isArray(ring) || ring.length < 6 || ring.length > 12000 || ring.length % 2) return null;
      let x = 0, y = 0;
      for (let j = 0; j < ring.length; j += 2) {
        if (!Number.isSafeInteger(ring[j]) || !Number.isSafeInteger(ring[j+1])) return null;
        x += ring[j]; y += ring[j+1];
        if (!e5(x, y)) return null;
        west = Math.min(west, x); east = Math.max(east, x);
        south = Math.min(south, y); north = Math.max(north, y);
      }
    }
    return row._bounds = { west, east, south, north };
  }

  // Distance to the mapped extent of a site, in a local tangent plane.
  // An inside point has zero separation. Even-odd parity across all rings
  // keeps courtyards, islands and disconnected polygons on the correct side.
  function closestArea(row, lon, lat, limit) {
    if (!(limit >= 0 && limit <= 3000) || !Number.isFinite(lon) || Math.abs(lon) > 180 ||
        !Number.isFinite(lat) || Math.abs(lat) > 85 || !areaBounds(row)) return null;
    const xK = 1.11195 * Math.cos(lat * Math.PI / 180), yK = 1.11195;
    let inside = false, best = limit * limit, point = null;
    for (let i = 4; i < row.length; i++) {
      const a = row[i];
      const x0 = (a[0] - lon * 1e5) * xK, y0 = (a[1] - lat * 1e5) * yK;
      let x = x0, y = y0;
      for (let j = 2; j <= a.length; j += 2) {
        const u = j === a.length ? x0 : x + a[j] * xK;
        const v = j === a.length ? y0 : y + a[j+1] * yK;
        const dx = u - x, dy = v - y;
        if ((y > 0) !== (v > 0) && x - dx * y / dy > 0) inside = !inside;
        const len = dx * dx + dy * dy;
        if (len) {
          const t = Math.max(0, Math.min(1, -(x * dx + y * dy) / len));
          const px = x + t * dx, py = y + t * dy;
          if (px * px + py * py <= best) {
            best = px * px + py * py;
            point = { lon: lon + px / (1e5 * xK), lat: lat + py / (1e5 * yK), distance: Math.sqrt(best) };
          }
        }
        x = u;
        y = v;
      }
    }
    return inside ? { lon, lat, distance: 0 } : point;
  }

  function tiles(table, lon, lat, halfWidth, halfHeight, viewWidth = halfWidth, viewHeight = halfHeight) {
    const x = lon * 1e5, y = lat * 1e5;
    const hits = [];
    table.forEach(([w, s, e, n], id) => {
      const dx = Math.max(w - x, 0, x - e), dy = Math.max(s - y, 0, y - n);
      if (dx <= halfWidth * 1e5 && dy <= halfHeight * 1e5) {
        const outer = dx > viewWidth * 1e5 || dy > viewHeight * 1e5;
        hits.push({ id, outer, d: dx * dx + dy * dy });
      }
    });
    return hits.sort((a, b) => Number(a.outer) - Number(b.outer) || a.d - b.d).map(t => t.id);
  }
  return { e5, sourceUrl, validIndex, decodeArea, projectArea, areaBounds, closestArea, tiles };
})();
if (typeof module !== "undefined" && module.exports) module.exports = AtlasOsm;
