const assert = require("node:assert/strict");
const { estateName, matchEstates } = require("../../src/estate_math");
const { pointInRings2D } = require("../../src/map_geometry");
const { buildProjection } = require("../../src/simple_map_core");
const { loadChinaFeatures } = require("../../src/china_map_shared");
const { locateEstates } = require("./estate-places");

function verifyEstates(root, read) {
  const doc = read("data/china_estate_references.json");
  const mo = read("data/macau_estate_places.json");
  const zones = read("data/geo/mo-statistical-zones.json").zones;
  const centers = read("data/osm/estate-centers.json");
  const projection = buildProjection(loadChinaFeatures(root), require("../../generate_china_map").MAP_BOX);
  assert.deepEqual(centers, locateEstates(root, projection), "楼名、定位分区或地理分片已变化，请重新生成");
  assert.equal(doc.version, 1);
  assert.equal(Object.keys(zones).length, 23);
  const seen = new Set();
  for (const [zone, name, x, y, blocks] of mo.points) {
    const key = zone + "|" + name;
    assert.ok(!seen.has(key) && name && Number.isSafeInteger(blocks) && blocks > 0);
    assert.ok(pointInRings2D(x, y, zones[zone].rings), "澳门楼宇与统计区不一致 " + name);
    seen.add(key);
  }
  const summary = {};
  const months = s => {
    assert.match(s, /^20\d\d-(0[1-9]|1[012])$/);
    return Number(s.slice(0, 4)) * 12 + Number(s.slice(-2));
  };
  assert.equal(months(doc.hk.end) - months(doc.hk.start), 5);
  const counts = Object.entries(doc.hk.counts);
  assert.equal(counts.length, 6);
  counts.forEach(([date, n], i) => {
    assert.equal(months(date), months(doc.hk.start) + i);
    assert.ok(n >= 30 && n < 5000);
  });
  assert.ok(doc.hk.records.reduce((n, r) => n + r.count, 0) <= counts.reduce((n, p) => n + p[1], 0));
  const list = matchEstates(doc, centers, mo);
  for (const key of ["hk", "mo"]) {
    const records = list.filter(r => r.key === key);
    const ids = new Set(), places = new Set();
    let mapped = 0;
    assert.ok(Number.isFinite(Date.parse(doc[key].at)));
    for (const item of records) {
      assert.ok(item.n && item.alias && item.district && Number.isSafeInteger(item.count) && item.count >= 3);
      assert.ok(Number.isSafeInteger(item.price) && item.price > 0 && item.price < 500000);
      const id = key === "hk" ? item.id : item.zone + "|" + item.n;
      assert.ok(!ids.has(id), item.n + " 楼盘记录重复");
      ids.add(id);
      if (key === "hk") {
        assert.match(item.id, /^\d{5,18}$/);
        assert.match(item.zone, /^\d{1,2}$/);
        assert.ok(item.last >= doc.hk.start && item.last <= doc.hk.end && item.scheme);
      } else {
        assert.equal(estateName(zones[item.zone]?.name), estateName(item.district));
        const src = item.doc;
        assert.ok([1, 3, 6].includes(src.span));
        assert.ok(months(doc.mo.end) >= months(src.end) && months(doc.mo.end) - months(src.end) < 6);
        assert.match(src.url, /^https:\/\/(?:www|nhp)\.dsf\.gov\.mo\/uploads\/dsf\/\d{8}\/[0-9a-f]{32}\/20\d\d\/PFW\w+C_Result\.XLS$/);
        if (item.osm && item.official) assert.ok(Math.hypot(item.official.x - item.osm.x, item.official.y - item.osm.y) < 250, item.n + " 两个定位源有冲突");
      }
      for (const id of item.osmIds || []) {
        assert.ok(!places.has(id), "同一地块出现多个楼盘 " + item.n);
        places.add(id);
      }
      if (item.official || item.osm) mapped++;
    }
    assert.equal(places.size, centers[key].length, key + " 有未匹配的屋苑地块");
    assert.ok(records.length >= 80 && mapped >= records.length * (key === "hk" ? .8 : .35),
      key + " 公开记录或可定位楼盘不足");
    summary[key] = { through: doc[key].end, buildings: records.length, mapped };
  }
  return summary;
}

module.exports = { verifyEstates };
