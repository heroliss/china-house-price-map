const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { checkOsm } = require("../scripts/lib/check-osm");

test("地块、名称索引和配套分片一致，错位形状或错误索引会阻止发布", t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-osm-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const save = (file, data) => fs.writeFileSync(path.join(root, file + ".json"), JSON.stringify(data));
  const x = 11390000, y = 2250000, name = "测试地块";
  const timestamp = "2026-01-02T10:00:00Z";
  save("index", { schema: 1, source: "OpenStreetMap", license: "https://www.openstreetmap.org/copyright",
    timestamp, tiles: [[x, y, x + 20, y + 20, 1, 1]], nameGroups: 1, res: 1, pois: 1 });
  const tile = { res: [[123, name, x, y, 20, 0, 0, 20, -20, 0]], pois: [[x, y, "park", "测试公园"]] };
  save("tile-0", tile);
  const names = [[x + 10, y + 10, name, 123]];
  save("names-0", names);
  assert.deepEqual(checkOsm(root), { timestamp, tiles: 1, compounds: 1, amenities: 1 });
  save("places", { timestamp, places: [[x, y, name]] });
  assert.throws(() => checkOsm(root), /板块地名不在/);
  tile.pois = [[x, y, "place", name]];
  save("tile-0", tile);
  assert.equal(checkOsm(root).placeNames, 1);
  save("names-0", [[x + 10, y, name, 123]]);
  assert.throws(() => checkOsm(root), /名称索引/);
  save("names-0", names);
  save("tile-0", { ...tile, res: [[123, name, x, y, 20, 0, 25, 0]] });
  assert.throws(() => checkOsm(root), /tile-0/);
  save("tile-0", { ...tile, pois: [[x, y, "invalid", "类别"]] });
  assert.throws(() => checkOsm(root), /配套/);
});
