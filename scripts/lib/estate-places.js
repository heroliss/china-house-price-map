// Cross-check each public estate against district geometry. Store no money
// or unit-level details in the independent OSM data family.
const fs = require("node:fs");
const path = require("node:path");
const { wgs84ToGcj02Coord } = require("../../src/xiaoqu_parser");
const { parseSvgPathRings, pointInRings2D } = require("../../src/map_geometry");
const { homeAnchor } = require("../../src/community_math");
const { estateName } = require("../../src/estate_math");

function locateEstates(root, projection) {
  const read = file => JSON.parse(fs.readFileSync(path.join(root, "data", file + ".json"), "utf8"));
  const stats = read("china_estate_references");
  const zones = read("geo/mo-statistical-zones").zones;
  const districts = new Map(read("layers/province-810000").regions.filter(r => !r.underlaySeal)
    .map(r => [r.name, parseSvgPathRings(r.d)]));
  const osm = read("osm/index");
  const result = { timestamp: osm.timestamp, hk: [], mo: [] };
  for (const key of ["hk", "mo"]) {
    const records = stats[key].records;
    const candidates = new Map(), all = new Set();
    for (const r of records) for (const name of [r.n, r.alias]) all.add(estateName(name));
    const collect = row => {
      const name = estateName(row[2]);
      if (!all.has(name)) return;
      const [lon, lat] = wgs84ToGcj02Coord(row[0] / 1e5, row[1] / 1e5);
      const [x, y] = projection.project([lon, lat]);
      if (!candidates.has(name)) candidates.set(name, []);
      candidates.get(name).push({ row, lat, x, y });
    };
    for (const [layer, prefix] of [["tiles", "tile"], ["context", "land"]]) {
      const box = key === "hk" ? [11380000, 2213000, 11448000, 2258000] : [11350000, 2208000, 11364000, 2226000];
      osm[layer].forEach(([w, s, e, n], i) => {
        if (e < box[0] || n < box[1] || w > box[2] || s > box[3]) return;
        const tile = read("osm/" + prefix + "-" + i);
        for (const shapes of [tile.res, tile.land, tile.building]) {
          for (const [id, name, x, y] of shapes || []) if (name) collect([x, y, name, id]);
        }
      });
    }
    const used = new Set();
    for (const r of records) {
      const geo = key === "hk" ? districts.get(r.district) : zones[r.zone];
      if (!geo || (key === "mo" && estateName(geo.name) !== estateName(r.district))) {
        throw Error("公开统计分区未核实 " + r.district);
      }
      const names = new Set([r.n, r.alias].map(estateName));
      const points = [...names].flatMap(n => candidates.get(n) || []).filter(p => key === "hk"
        ? pointInRings2D(p.x, p.y, geo.rings) : pointInRings2D(p.row[0], p.row[1], geo.rings));
      const anchor = homeAnchor(points, projection.scale);
      if (!anchor || points.some(p => used.has(p.row[3]))) continue;
      // One label per development, but any of its verified parcels may be clicked.
      for (const point of [anchor, ...points.filter(p => p !== anchor)]) {
        used.add(point.row[3]);
        result[key].push([...point.row, r.zone]);
      }
    }
  }
  return result;
}

function buildEstatePlaces(root, projection) {
  const doc = locateEstates(root, projection);
  fs.writeFileSync(path.join(root, "data/osm/estate-centers.json"), JSON.stringify(doc) + "\n");
  console.log("Verified public estate OSM shapes", doc.hk.length, doc.mo.length);
}

module.exports = { locateEstates, buildEstatePlaces };
