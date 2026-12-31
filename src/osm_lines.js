// Line strings keep WGS84 integers until projection. Distances use a local
// east/north plane in metres and the foot on each segment, not a line centroid.
const AtlasLines = (() => {
  const types = {
    road: ["次干道", "street"], arterial: ["主干道", "street"],
    trunk: ["快速路或干线", "express"], motorway: ["高速公路", "express"],
    tracks: ["铁路", "rail"], urbanRail: ["城市轨道", "rail"],
    river: ["河流中心线", "river"], canal: ["运河中心线", "river"], coast: ["海岸线", "coast"],
  };
  function bounds(row) {
    if (!Array.isArray(row) || row.length !== 4 || !Number.isSafeInteger(row[0]) || row[0] <= 0 ||
        !Object.hasOwn(types, row[1]) || typeof row[2] !== "string" || row[2].length > 160) return null;
    const a = row[3];
    if (!Array.isArray(a) || a.length < 4 || a.length > 256 || a.length % 2) return null;
    let x = 0, y = 0, west = Infinity, east = -Infinity, north = -Infinity, south = Infinity;
    for (let i = 0; i < a.length; i += 2) {
      if (!Number.isSafeInteger(a[i]) || !Number.isSafeInteger(a[i + 1]) || (i && !a[i] && !a[i + 1])) return null;
      x += a[i]; y += a[i + 1];
      if (Math.abs(x) > 18e6 || Math.abs(y) > 85e5) return null;
      west = Math.min(west, x); east = Math.max(east, x);
      north = Math.max(north, y); south = Math.min(south, y);
    }
    return { west, east, north, south };
  }

  function closest(row, lon, lat, limit) {
    const yK = 111195, xK = yK * Math.cos(lat * Math.PI / 180);
    const a = row[3];
    let x = (a[0] / 1e5 - lon) * xK, y = (a[1] / 1e5 - lat) * yK;
    let best = limit * limit, point = null;
    for (let i = 2; i < a.length; i += 2) {
      const dx = a[i] * xK / 1e5, dy = a[i + 1] * yK / 1e5;
      const len = dx * dx + dy * dy;
      if (!len) continue;
      const t = Math.max(0, Math.min(1, -(x * dx + y * dy) / len));
      const u = x + t * dx, v = y + t * dy;
      if (u * u + v * v < best) {
        best = u * u + v * v;
        point = { lon: lon + u / xK, lat: lat + v / yK, distance: Math.sqrt(best) };
      }
      x += dx; y += dy;
    }
    return point;
  }

  function nearest(tiles, lon, lat, limit = 2000) {
    const found = new Map();
    const dy = limit / 1.11, dx = dy / Math.cos(lat * Math.PI / 180);
    const w = lon * 1e5 - dx, e = lon * 1e5 + dx, s = lat * 1e5 - dy, n = lat * 1e5 + dy;
    for (const tile of tiles) for (const row of tile.lines) {
      const box = row?._bounds || bounds(row);
      if (!box || box.west > e || box.east < w || box.south > n || box.north < s) continue;
      const [type, family] = types[row[1]];
      const point = closest(row, lon, lat, found.get(family)?.distance ?? limit);
      if (!point) continue;
      found.set(family, { ...point, line: row[1], type, family, name: row[2] || type, ref: "w" + row[0] });
    }
    return [...found.values()].sort((a, b) => a.distance - b.distance);
  }
  // 0.01° cells bound the work for repeated home-to-line queries. A
  // cross-cell segment goes into every cell touched by its bounding box.
  // Keep very long features separate so a bad box cannot flood the grid.
  function lineGrid(tiles, family) {
    return spatialGrid(tiles, "lines", row => types[row?.[1]]?.[1] === family && (row._bounds || bounds(row)));
  }
  function spatialGrid(tiles, layer, getBounds) {
    const cells = new Map(), long = [];
    for (const tile of tiles) for (const row of tile[layer]) {
      const b = getBounds(row);
      if (!b) continue;
      const left = Math.floor(b.west / 1000), right = Math.floor(b.east / 1000);
      const bottom = Math.floor(b.south / 1000), top = Math.floor(b.north / 1000);
      const entry = { row, b };
      if ((right - left + 1) * (top - bottom + 1) > 64) { long.push(entry); continue; }
      for (let x = left; x <= right; ++x) for (let y = bottom; y <= top; ++y) {
        const key = x * 20000 + y;
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(entry);
      }
    }
    return { cells, long };
  }

  function visitGrid(grid, lon, lat, limit, visit) {
    if (!(limit > 0 && limit <= 3000) || !Number.isFinite(lon) || Math.abs(lon) > 180 ||
        !Number.isFinite(lat) || Math.abs(lat) > 85) return Infinity;
    const dy = limit / 111000, dx = dy / Math.cos(lat * Math.PI / 180);
    const w = (lon - dx) * 1e5, e = (lon + dx) * 1e5, s = (lat - dy) * 1e5, n = (lat + dy) * 1e5;
    const seen = new Set();
    function consider({ row, b }) {
      if (b.west > e || b.east < w || b.south > n || b.north < s || seen.has(row)) return;
      seen.add(row);
      visit(row);
    }
    for (let x = Math.floor(w / 1000); x <= Math.floor(e / 1000); ++x) {
      for (let y = Math.floor(s / 1000); y <= Math.floor(n / 1000); ++y) {
        const entries = grid.cells.get(x * 20000 + y);
        if (entries) for (const entry of entries) consider(entry);
      }
    }
    for (const entry of grid.long) consider(entry);
  }
  function nearestMeters(grid, lon, lat, limit) {
    let best = limit + 1e-6;
    visitGrid(grid, lon, lat, limit, row => {
      const hit = closest(row, lon, lat, best);
      if (hit) best = hit.distance;
    });
    return best <= limit ? best : Infinity;
  }
  return { types, bounds, closest, nearest, lineGrid, nearestMeters, spatialGrid, visitGrid };
})();
if (typeof module !== "undefined" && module.exports) module.exports = AtlasLines;
