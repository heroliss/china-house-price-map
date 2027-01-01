// Create a small, price-free subset of the OSM search index. It lets the
// browser check homonyms across an entire district, not just the visible map.
const fs = require("node:fs");
const path = require("node:path");
const { BUILTIN_CITY_CODES, PREWARM_CITIES } = require("./cities");
const { normalizeCommName, reviewedHomeName } = require("../../src/community_math");
const homeSections = new Map(require("./shenzhen-aliases.json")
  .filter(a => a.base).map(({ id, base, name }) => [id, { base, name }]));
const { wgs84ToGcj02Coord } = require("../../src/xiaoqu_parser");
const { parseSvgPathRings, pointInRings2D } = require("../../src/map_geometry");

function namesByDistrict(market, snapshots) {
  const scopes = new Map();
  for (const [sk, dist] of Object.entries(market.platesByDistrict)) {
    if (dist.cityScope) continue;
    for (const slug of [dist.du, ...dist.plates.map(p => p.u)]) scopes.set(slug, sk);
  }
  const byDistrict = new Map();
  for (const shard of snapshots) {
    for (const [slug, items] of Object.entries(shard.plates)) {
      const sk = scopes.get(slug);
      if (!sk || !slug.startsWith(shard.code + "_list_")) continue;
      if (!byDistrict.has(sk)) byDistrict.set(sk, new Map());
      const names = byDistrict.get(sk);
      for (const it of items) {
        const norm = normalizeCommName(it.n);
        if (norm.length < 2 || it.isXf) continue;
        if (!names.has(norm)) names.set(norm, new Map());
        names.get(norm).set(it.id, { slug, it, at: shard.dates?.[slug] || shard.updatedAt });
      }
    }
  }
  return byDistrict;
}

function locateHomeCenters(root, projection, market, layers, snapshots) {
  const load = (...parts) => JSON.parse(fs.readFileSync(path.join(root, "data", ...parts), "utf8"));
  const index = load("osm", "index.json");
  const shards = snapshots || [...PREWARM_CITIES].map(city => load("communities", BUILTIN_CITY_CODES.get(city) + ".json"));
  const districts = namesByDistrict(market, shards);
  const named = new Set([...districts.values()].flatMap(m => [...m.keys()]));
  const candidates = findCandidateHomes(root, projection, named);
  const matches = new Set(), groups = [];
  for (const layer of layers) for (const r of load("layers", layer.file).regions) {
    const names = districts.get(r.sk);
    if (!names || r.underlaySeal) continue;
    const geo = parseSvgPathRings(r.d);
    if (!geo) continue;
    for (const [norm, entries] of names) {
      const points = insideHomes(candidates.get(norm), geo);
      if (!points.length) continue;
      for (const p of points) matches.add(p.original);
      groups.push({ sk: r.sk, price: r.price, name: norm, entries: [...entries.values()], points });
    }
  }
  return { centers: { timestamp: index.timestamp, homes: [...matches].sort((a, b) => a[3] - b[3]) }, groups };
}

function insideHomes(homes, geo) {
  const { minX, maxX, minY, maxY } = geo.bbox;
  return (homes || []).filter(({ x, y }) => x >= minX && x <= maxX && y >= minY && y <= maxY &&
    pointInRings2D(x, y, geo.rings));
}

function findCandidateHomes(root, projection, named, normalize = normalizeCommName, related) {
  const load = file => JSON.parse(fs.readFileSync(path.join(root, "data/osm", file + ".json"), "utf8"));
  const index = load("index");
  const candidates = new Map();
  for (let i = 0; i < index.nameGroups; i++) {
    for (const original of load("names-" + i)) {
      const name = reviewedHomeName(homeSections, original[2], original[3]);
      const norm = normalize(name);
      // The optional callback builds its own index, even for exact names
      // found in another district.
      const relatedName = related?.(norm);
      if (!named.has(norm) && !relatedName) continue;
      // OSM-only exports must keep the source row byte-for-byte. Use a
      // separate name only in the reviewed district matching database.
      const row = name === original[2] ? original : [original[0], original[1], name, original[3]];
      const [lon, lat] = wgs84ToGcj02Coord(row[0] / 1e5, row[1] / 1e5);
      const [x, y] = projection.project([lon, lat]);
      if (!candidates.has(norm)) candidates.set(norm, []);
      candidates.get(norm).push({ x, y, lon, lat, row, original });
    }
  }
  return candidates;
}

function buildHomeCenters(root, projection, market, layers) {
  const located = locateHomeCenters(root, projection, market, layers);
  const { centers } = located;
  if (!centers.homes.length) throw Error("区内同名地块索引为空");
  fs.writeFileSync(path.join(root, "data/osm/home-centers.json"), JSON.stringify(centers) + "\n");
  console.log("Indexed", centers.homes.length, "residential anchors for district name checks");
  return located;
}
module.exports = { homeSections, namesByDistrict, locateHomeCenters, buildHomeCenters, insideHomes, findCandidateHomes };
