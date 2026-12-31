// The poster and national map use the same administrative relations and name aliases.
const fs = require("node:fs");
const path = require("node:path");
const { wgs84ToGcj02 } = require("./china_map_shared");
const ROOT = path.resolve(__dirname, "..");

// Preserve historic links and the keys used by price directories. Administrative
// labels keep the street names verified on the two municipal websites.
const townAliases = {
  "东莞|南城街道": "南城区",
  "东莞|东城街道": "东城区",
  "东莞|万江街道": "万江区",
  "东莞|莞城街道": "莞城区",
  "中山|东区街道": "东区",
  "中山|西区街道": "西区",
  "中山|南区街道": "南区",
  "中山|石岐街道": "石岐区",
  "中山|南朗街道": "南朗镇",
  "中山|民众街道": "民众镇",
  "中山|中山港街道": "火炬开发区",
};

const directoryOnly = {
  "东莞|松山湖园区": "松山湖",
  "中山|五桂山街道": "五桂山镇",
};

function pointKey(pt) {
  return `${pt[0].toFixed(6)},${pt[1].toFixed(6)}`;
}

function stitchRings(segments) {
  const unused = segments
    .filter(seg => seg.length > 1)
    .map(seg => seg.map(pt => [pt[0], pt[1]]));
  const rings = [];
  while (unused.length) {
    const ring = unused.shift();
    let guard = 0;
    while (unused.length && guard++ < 600) {
      const end = pointKey(ring[ring.length - 1]);
      if (end === pointKey(ring[0])) break;
      const index = unused.findIndex(seg => pointKey(seg[0]) === end || pointKey(seg[seg.length - 1]) === end);
      if (index === -1) break;
      const next = unused.splice(index, 1)[0];
      if (pointKey(next[next.length - 1]) === end) next.reverse();
      ring.push(...next.slice(1));
    }
    if (ring.length > 2) {
      if (pointKey(ring[0]) !== pointKey(ring[ring.length - 1])) ring.push(ring[0]);
      rings.push(ring);
    }
  }
  return rings;
}

function readOsmTownBoundaries(city, file, useBoundsCenter = false) {
  const sourcePath = path.join(ROOT, file);
  if (!fs.existsSync(sourcePath)) return [];
  const osm = JSON.parse(fs.readFileSync(sourcePath, "utf8"));
  return osm.elements
    .filter(el => el.type === "relation" && el.tags?.boundary === "administrative" && (
      el.tags?.admin_level === "8" || (city === "东莞" && el.tags?.admin_level === "9")
    ))
    .map(el => {
      // Transform OSM WGS-84 coordinates into GCJ-02 so towns align seamlessly with ok_geo & AMap tiles
      const segments = el.members
        .filter(member => member.type === "way" && member.role === "outer" && Array.isArray(member.geometry))
        .map(member => member.geometry.map(point => wgs84ToGcj02([point.lon, point.lat])));
      const rings = stitchRings(segments);
      if (!rings.length) return null;
      const name = el.tags.name;
      const key = city + "|" + name;
      const formerName = townAliases[key];
      const marketName = formerName || directoryOnly[key];
      const labelNode = el.members.find(member => member.role === "label" && Number.isFinite(member.lon) && Number.isFinite(member.lat));
      return {
        type: "Feature",
        properties: {
          adcode: el.id,
          city,
          name,
          sourceName: marketName || name,
          formerName,
          marketName,
          level: "town",
          centroid: labelNode ? wgs84ToGcj02([labelNode.lon, labelNode.lat])
            : useBoundsCenter && el.bounds ? wgs84ToGcj02([(el.bounds.minlon + el.bounds.maxlon) / 2, (el.bounds.minlat + el.bounds.maxlat) / 2]) : undefined,
        },
        geometry: { type: "MultiPolygon", coordinates: rings.map(ring => [ring]) },
      };
    })
    .filter(Boolean);
}

module.exports = { readOsmTownBoundaries };
