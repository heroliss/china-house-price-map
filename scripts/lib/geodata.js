// Reject partial responses before replacing any checked-in basemap cache.
const fs = require("node:fs");
const { writeJson } = require("./sources");

function checkRings(geometry) {
  if (!geometry || !["Polygon", "MultiPolygon"].includes(geometry.type)) return false;
  const polys = geometry.type === "MultiPolygon" ? geometry.coordinates : [geometry.coordinates];
  return Array.isArray(polys) && polys.length > 0 && polys.every(poly => Array.isArray(poly) && poly.length > 0 &&
    poly.every(r => Array.isArray(r) && r.length >= 4 && r.every(p => Array.isArray(p) &&
      Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90) &&
      r[0][0] === r.at(-1)[0] && r[0][1] === r.at(-1)[1]));
}

function checkGeo(file, geo) {
  const rows = geo?.features;
  if (geo?.type !== "FeatureCollection" || !Array.isArray(rows) || !rows.length ||
      rows.some(f => f?.type !== "Feature" || !f.properties?.name || !checkRings(f.geometry))) {
    throw new Error("Invalid or empty polygon data for " + file);
  }
  if (!fs.existsSync(file)) return;
  const previous = JSON.parse(fs.readFileSync(file, "utf8")).features;
  if (previous?.length && rows.length < 0.9 * previous.length) {
    throw new Error(`Boundary count dropped (${previous.length} → ${rows.length}), keeping ${file}`);
  }
}

function writeGeoBatch(changes) {
  for (const [file, geo] of changes) checkGeo(file, geo);
  for (const [file, geo] of changes) writeJson(file, geo);
}

const AtlasRail = require("../../src/metro_math");
function checkMetro(cities, priorCities = []) {
  const seen = new Set();
  const valid = p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) &&
    p[0] >= 70 && p[0] <= 140 && p[1] >= 15 && p[1] <= 56;
  if (!Array.isArray(cities) || !cities.length) throw new Error("Empty metro dataset");
  for (const c of cities) {
    if (!/^\d{4,6}$/.test(c.ad) || !c.c || seen.has(c.ad) || !c.lines?.length || !c.stations?.length ||
        c.lines.some(l => !l.n || !l.b || !/^#[a-f\d]{6}$/i.test(l.cl) ||
          !Array.isArray(l.pts) || l.pts.length < 2 || !l.pts.every(valid)) ||
        c.stations.some(s => !s.n || !valid(s.p) || !s.ls?.length ||
          s.ls.some(i => !Number.isInteger(i) || i < 0 || i >= c.lines.length))) {
      throw new Error("Invalid metro data for " + c.c);
    }
    seen.add(c.ad);
  }
  for (const old of priorCities) {
    const next = cities.find(c => c.ad === old.ad);
    if (!next || next.stations.length < 0.9 * old.stations.length || next.lines.length < 0.8 * old.lines.length) {
      throw new Error("Metro coverage dropped in " + old.c + ", keeping existing data");
    }
  }
  for (const city of cities) {
    if (!AtlasRail.validRouteOrder(city)) throw new Error("Invalid metro stop order for " + city.c);
  }
}

module.exports = { checkRings, checkGeo, writeGeoBatch, checkMetro };
