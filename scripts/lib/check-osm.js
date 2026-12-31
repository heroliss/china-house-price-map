// Verify all three views of each OSM way agree, before staging a public build.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { bounds: lineBounds } = require("../../src/osm_lines");
const kinds = new Set(Object.keys(require("../../src/osm-catalog.json")));
const isPoint = (x, y) => Number.isSafeInteger(x) && Number.isSafeInteger(y) &&
  Math.abs(x) <= 18000000 && Math.abs(y) <= 8500000;
const validName = n => typeof n === "string" && n.trim() && [...n].length <= 100;

function checkFootprint(row, inside, tile) {
  const [id, name, x, y] = row;
  const label = tile + " / " + id;
  assert.ok(Number.isSafeInteger(id) && id !== 0 && inside(x, y) && (name === "" || validName(name)), label);
  assert.ok(row.length >= 5 && row.length <= 1504, label);
  for (let r = 4; r < row.length; r++) {
    const ring = row[r];
    assert.ok(Array.isArray(ring) && ring.length >= 6 && ring.length <= 12000 && ring.length % 2 === 0, label);
    let x = 0, y = 0, area = 0;
    for (let i = 0; i < ring.length; i += 2) {
      const dx = ring[i], dy = ring[i + 1];
      assert.ok(Number.isSafeInteger(dx) && Number.isSafeInteger(dy), label);
      area += x * dy - y * dx;
      x += dx; y += dy;
      assert.ok(inside(x, y), label);
    }
    assert.ok(area + x * ring[1] - y * ring[0] !== 0, label);
  }
}

function checkOsm(folder) {
  const read = name => JSON.parse(fs.readFileSync(path.join(folder, name + ".json"), "utf8"));
  const index = read("index");
  assert.ok([1, 2].includes(index.schema));
  const modern = index.schema === 2;
  let relations = 0;
  const kindsFound = {};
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
      if (modern) {
        assert.ok(validName(name) && !homes.has(id), tileName + " 重复或无名小区 " + id);
        checkFootprint(row, inside, tileName);
        if (id < 0) relations++;
        homes.set(id, { name, cx: row[2], cy: row[3] });
        continue;
      }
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
      assert.ok(inside(x, y) && kinds.has(kind) && (validName(name) || (modern && kind !== "place" && name === "")),
        tileName + " 无效配套");
      if (modern) {
        assert.ok(row.length === 5 && /^[nwr][1-9]\d{0,15}$/.test(row[4]), tileName + " 无效来源");
        kindsFound[kind] = (kindsFound[kind] || 0) + 1;
      } else assert.equal(row.length, 4);
    }
    points += pois.length;
  }
  assert.equal(missing.size, 0, "板块地名不在 OSM 分片中");
  assert.equal(index.res, homes.size, "地块总数不匹配");
  assert.equal(index.pois, points, "配套总数不匹配");
  if (modern) {
    assert.deepEqual(kindsFound, index.kinds, "周边分类总数不符");
    assert.ok(Array.isArray(index.context), "缺少住宅补充索引");
    const seen = new Set(homes.keys());
    const counts = { land: 0, building: 0, shade: 0 };
    for (const [i, meta] of index.context.entries()) {
      const [w, s, e, n] = meta;
      const label = "land-" + i;
      assert.ok(meta.length === 7 && isPoint(w, s) && isPoint(e, n) && w <= e && s <= n, label);
      const inside = (x, y) => isPoint(x, y) && x >= w && x <= e && y >= s && y <= n;
      const file = read(label);
      for (const [k, layer] of Object.keys(counts).entries()) {
        assert.ok(Array.isArray(file[layer]) && file[layer].length === meta[4 + k], label + " 轮廓数不匹配");
        for (const row of file[layer]) {
          checkFootprint(row, inside, label);
          const [id, name] = row;
          assert.ok(!seen.has(id), label + " 重复 " + id);
          seen.add(id);
          if (layer === "shade") assert.ok(kinds.has(name), label + " 地物分类 " + name);
          if (layer === "land" && id < 0) relations++;
        }
        counts[layer] += file[layer].length;
      }
    }
    for (const [layer, total] of Object.entries(counts)) assert.equal(index[layer], total, layer);
    assert.equal(index.relations, relations, "多边形关系总数不符");
  }
  let lineParts = 0;
  if (modern && (index.lines || index.lineKinds)) {
    assert.ok(Array.isArray(index.lines) && index.lines.length, "线段索引无效");
    const counts = {};
    for (const [i, meta] of index.lines.entries()) {
      const [w, s, e, n, count] = meta;
      const label = "line-" + i;
      assert.ok(meta.length === 5 && isPoint(w, s) && isPoint(e, n) && w <= e && s <= n, label);
      const { lines } = read(label);
      assert.ok(Array.isArray(lines) && lines.length === count && count > 0, label + " 线段数不符");
      lineParts += count;
      for (const row of lines) {
        const box = lineBounds(row);
        assert.ok(box && box.west >= w && box.east <= e && box.south >= s && box.north <= n, label + " 线段错误");
        counts[row[1]] = (counts[row[1]] || 0) + 1;
      }
    }
    assert.deepEqual(counts, index.lineKinds, "线段分类总数不符");
  }
  let anchors = 0;
  if (fs.existsSync(path.join(folder, "home-centers.json"))) {
    const file = read("home-centers");
    assert.ok(file.timestamp === index.timestamp && Array.isArray(file.homes) && file.homes.length, "地块定位索引已过期");
    let prev = -Infinity;
    for (const [x, y, name, id] of file.homes) {
      const home = homes.get(id);
      assert.ok(id > prev && home?.cx === x && home.cy === y && home.name === name, "地块定位记录不符 " + id);
      prev = id;
      anchors++;
    }
  }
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
    ...(modern ? { unpriced: index.land, extraBuildings: index.building, backdrop: index.shade, relations, contextTiles: index.context.length } : {}),
    ...(anchors ? { anchors } : {}),
    ...(lineParts ? { lineTiles: index.lines.length, lineParts } : {}),
    ...(placeFile ? { placeNames: placeFile.places.length } : {}) };
}

module.exports = { checkOsm };
