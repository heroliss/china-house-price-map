// Keep an independent, small OSM place-name subset for street-scale views.
// Includes no prices, source slugs or synthetic centroids.
const fs = require("node:fs");
const path = require("node:path");
const { wgs84ToGcj02Coord } = require("../../src/xiaoqu_parser");
const { parseSvgPathRings, pointInRings2D, placeKey } = require("../../src/map_geometry");

function buildPlaceIndex(root, projection, streetData, layers) {
  const folder = path.join(root, "data", "osm");
  const read = file => JSON.parse(fs.readFileSync(file, "utf8"));
  const index = read(path.join(folder, "index.json"));
  const market = streetData.platesByDistrict || {};
  const official = streetData.officialStreets || {};
  const keys = new Set(Object.values(market).flatMap(a => a.plates.map(p => placeKey(p.n))));
  for (const list of Object.values(official)) for (const name of list) keys.add(placeKey(name));
  const places = new Map();
  for (let id = 0; id < index.tiles.length; id++) {
    const { pois } = read(path.join(folder, `tile-${id}.json`));
    for (const [lon, lat, kind, name] of pois) {
      if (kind !== "place") continue;
      const key = placeKey(name);
      if (key.length < 2 || !keys.has(key)) continue;
      if (!places.has(key)) places.set(key, []);
      const [x, y] = projection.project(wgs84ToGcj02Coord(lon / 1e5, lat / 1e5));
      places.get(key).push({ x, y, row: [lon, lat, name] });
    }
  }
  const matches = new Set();
  for (const layer of layers) {
    const { regions } = read(path.join(root, "data", "layers", layer.file));
    for (const r of regions) {
      if (!r.sk || r.underlaySeal) continue;
      const names = [...(market[r.sk]?.plates || []).map(p => p.n), ...official[r.sk] || []];
      let geo;
      for (const name of names) {
        const candidates = places.get(placeKey(name));
        if (!candidates?.length) continue;
        geo ||= parseSvgPathRings(r.d);
        if (!geo) break;
        const { minX, maxX, minY, maxY } = geo.bbox;
        // Keep homonyms together. The viewer rejects ambiguous matches.
        for (const { x, y, row } of candidates) {
          if (x >= minX && x <= maxX && y >= minY && y <= maxY && pointInRings2D(x, y, geo.rings)) {
            matches.add(row);
          }
        }
      }
    }
  }
  if (!matches.size) throw new Error("未找到可在区县内核对的 OSM 地名");
  const output = { timestamp: index.timestamp, places: [...matches] };
  fs.writeFileSync(path.join(folder, "places.json"), JSON.stringify(output) + "\n");
  console.log(`Indexed ${matches.size} OSM place names in their districts`);
}

module.exports = { buildPlaceIndex };
