// Verify all three views of each OSM way agree, before staging a public build.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const kinds = new Set(["place", "hospital", "school", "shop", "park", "rail"]);
const isPoint = (x, y) => Number.isSafeInteger(x) && Number.isSafeInteger(y) &&
  Math.abs(x) <= 18000000 && Math.abs(y) <= 8500000;
const validName = n => typeof n === "string" && n.trim() && [...n].length <= 100;

function checkOsm(folder) {
  const read = name => JSON.parse(fs.readFileSync(path.join(folder, name + ".json"), "utf8"));
  const index = read("index");
  assert.equal(index.schema, 1);
  assert.ok(Number.isFinite(Date.parse(index.timestamp)), "地块时间无效");
  assert.match(index.source, /OpenStreetMap/);
  assert.equal(index.license, "https://www.openstreetmap.org/copyright");
  assert.ok(Array.isArray(index.tiles) && index.tiles.length > 0, "空的地块索引");
  assert.ok(Number.isSafeInteger(index.nameGroups) && index.nameGroups >= 1 && index.nameGroups <= 256);
  const homes = new Map();
  // The raw PBF converter produces the tiles first. A complete site build also
  // includes a place-name subset, with coordinates identical to the source.
  const placeFile = fs.existsSync(path.join(folder, "places.json")) ? read("places") : null;
  const missing = new Set();
  if (placeFile) {
    assert.equal(placeFile.timestamp, index.timestamp, "板块地名索引已过期");
    assert.ok(Array.isArray(placeFile.places) && placeFile.places.length, "空的板块地名索引");
    for (const row of placeFile.places) {
      assert.ok(Array.isArray(row) && row.length === 3 && isPoint(row[0], row[1]) && validName(row[2]), "无效地名");
      missing.add(JSON.stringify(row));
    }
    assert.equal(missing.size, placeFile.places.length, "板块地名重复");
  }
  let points = 0;
  for (const [i, meta] of index.tiles.entries()) {
    const [w, s, e, n, rCount, pCount] = meta;
    const tileName = "tile-" + i;
    assert.ok(meta.length === 6 && isPoint(w, s) && isPoint(e, n) && w <= e && s <= n, tileName);
    const inside = (x, y) => isPoint(x, y) && x >= w && x <= e && y >= s && y <= n;
    const { res, pois } = read(tileName);
    assert.ok(Array.isArray(res) && Array.isArray(pois) && res.length === rCount && pois.length === pCount &&
      rCount + pCount > 0, tileName + " 数量不符");
    for (const row of res) {
      const [id, name] = row;
      const key = tileName + " / " + id;
      assert.ok(Number.isSafeInteger(id) && id > 0 && !homes.has(id) && validName(name), key);
      assert.ok(row.length >= 8 && row.length <= 3202 && row.length % 2 === 0, key);
      let x = 0, y = 0, minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      let area = 0;
      for (let j = 2; j < row.length; j += 2) {
        const dx = row[j], dy = row[j + 1];
        assert.ok(Number.isSafeInteger(dx) && Number.isSafeInteger(dy), key);
        area += x * dy - y * dx;
        x += dx; y += dy;
        assert.ok(isPoint(x, y), key);
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      }
      area += x * row[3] - y * row[2];
      const cx = Math.floor((minX + maxX) / 2), cy = Math.floor((minY + maxY) / 2);
      assert.ok(Math.abs(area) >= 150 && Math.max(maxX - minX, maxY - minY) <= 4000 && inside(cx, cy), key);
      homes.set(id, { name, cx, cy });
    }
    for (const row of pois) {
      const [x, y, kind, name] = row;
      if (kind === "place" && missing.size) missing.delete(JSON.stringify([x, y, name]));
      assert.ok(row.length === 4 && inside(x, y) && kinds.has(kind) && validName(name), tileName + " 无效配套");
    }
    points += pois.length;
  }
  assert.equal(missing.size, 0, "板块地名不在 OSM 分片中");
  assert.equal(index.res, homes.size, "地块总数不匹配");
  assert.equal(index.pois, points, "配套总数不匹配");
  for (let i = 0; i < index.nameGroups; ++i) {
    const list = read("names-" + i);
    assert.ok(Array.isArray(list));
    for (const [x, y, name, id] of list) {
      const rec = homes.get(id);
      assert.ok(rec && rec.cx === x && rec.cy === y && rec.name === name && name.codePointAt(0) % index.nameGroups === i,
        "名称索引与地块不匹配 " + id);
      homes.delete(id);
    }
  }
  assert.equal(homes.size, 0, "有未编入名称索引的地块");
  return { timestamp: index.timestamp, tiles: index.tiles.length, compounds: index.res, amenities: points,
    ...(placeFile ? { placeNames: placeFile.places.length } : {}) };
}

module.exports = { checkOsm };
