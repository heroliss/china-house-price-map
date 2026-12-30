const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { checkRings, writeGeoBatch, checkMetro } = require("../scripts/lib/geodata");
const { parsePolygonString } = require("../scripts/build-watertight-geo");
const { parseCityGraph } = require("../scripts/update-metro-data");

test("几何输入补闭合，拒绝断裂坐标、空环和非法位置", () => {
  const ring = "105 32,105 33,106 32";
  const geom = parsePolygonString(ring);
  assert.equal(geom.coordinates[0].length, 4);
  assert.ok(checkRings(geom));
  const multi = parsePolygonString(ring + ";105 32,105 31,106 32");
  assert.equal(multi.type, "MultiPolygon");
  assert.ok(checkRings(multi));
  assert.throws(() => parsePolygonString(ring + ",107 99"), /coordinate/);
  assert.throws(() => parsePolygonString("105 32,106 32"), /Truncated/);
  assert.equal(checkRings({ type: "Polygon", coordinates: [[]] }), false);
  geom.coordinates[0].pop();
  assert.equal(checkRings(geom), false);
});

test("一批边界中任何一份数据严重缩减都不会覆盖原文件", t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gba-geo-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const a = path.join(root, "a.json"), b = path.join(root, "b.json");
  const geo = (name, n) => ({ type: "FeatureCollection", features: Array.from({ length: n }, (_, i) => ({
    type: "Feature", properties: { name: name + i }, geometry: parsePolygonString("105 32,105 33,106 32"),
  })) });
  writeGeoBatch([[a, geo("旧", 1)], [b, geo("区县", 20)]]);
  assert.throws(() => writeGeoBatch([[a, geo("新", 1)], [b, geo("区县", 3)]]), /dropped/);
  assert.match(fs.readFileSync(a, "utf8"), /旧0/);
  assert.equal(JSON.parse(fs.readFileSync(b, "utf8")).features.length, 20);
  assert.deepEqual(fs.readdirSync(root).sort(), ["a.json", "b.json"]);
});

test("轨道网络去除规划站、合并换乘点并在城市或站点丢失时阻止覆盖", () => {
  const st = (n, sl, su) => ({ n, sl, su });
  const graph = parseCityGraph({ adcode: "4403", cityname: "深圳市" }, { l: [
    { ln: "1号线", cl: "abc123", st: [st("甲", "114,22"), st("乙", "114.1,22.1"), st("丙", "114.2,22.2", "3")] },
    { ln: "2号线", cl: "bad", st: [st("乙", "114.1001,22.1"), st("丁", "114.3,22.3")] },
  ] });
  assert.equal(graph.c, "深圳");
  assert.equal(graph.stations.length, 3);
  assert.deepEqual(graph.stations.find(s => s.n === "乙").ls, [0, 1]);
  assert.equal(graph.lines[0].cl, "#ABC123");
  checkMetro([graph]);
  assert.throws(() => checkMetro([graph, graph]), /Invalid/);
  assert.throws(() => checkMetro([graph], [{ ...graph, ad: "4401" }]), /dropped/);
  assert.throws(() => checkMetro([{ ...graph, stations: graph.stations.slice(1) }], [graph]), /dropped/);
  graph.stations[0].ls = [111];
  assert.throws(() => checkMetro([graph]), /Invalid/);
});
