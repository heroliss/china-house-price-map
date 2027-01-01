const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { combineDirectories, mergeLeases } = require("../scripts/merge-home-leases");

const record = {
  code: "sz", district: "南山", zone: "蛇口", name: "示范花园", rooms: 2, area: 69, amount: 6000,
  id: "4883720492510211", date: "2026-12-10", at: "2026-12-28T11:12:00Z", detail: true, whole: true,
};
const other = { ...record, id: "4883720492510212", name: "海景花园" };
const updated = { ...record, date: "2026-12-15", amount: 6200 };

test("同城增量保留未出现的房源和原次序，明确的新日期优先", () => {
  const next = mergeLeases("anjuke", "sz", [record, other], [updated, record, updated]);
  assert.deepEqual(next, [updated, other]);
  assert.deepEqual(mergeLeases("anjuke", "sz", next, [record]), next);
  const proof = { ...record, housingUse: "普通住宅" };
  assert.deepEqual(mergeLeases("anjuke", "sz", [record], [proof]), [proof]);
});

test("同编号冲突、跨城、错平台或未知字段均不自动覆盖", () => {
  for (const changes of [{ area: 70 }, { rooms: 3 }, { zone: "南头" }, { district: "宝安" }, { name: "海景花园" },
    { amount: 6100 }, { ...updated, amount: 8200 }, { code: "sh" }, { whole: false }, { contact: "不应存入" }]) {
    assert.throws(() => mergeLeases("anjuke", "sz", [record], [{ ...record, ...changes }]));
  }
  assert.throws(() => mergeLeases("anjuke", "sz", [record, record], []));
  assert.throws(() => mergeLeases("wuba", "sz", [{ ...record, gPage: true }], []));
  assert.throws(() => mergeLeases("other", "sz", [], []));
});

test("所有城市都通过后才写独立目录，原始批次和旧输出不改动", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-lease-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const [a, b, c, d] = ["old", "more", "new", "conflict"].map(p => path.join(dir, p));
  const file = (root, platform = "anjuke", city = "sz") => path.join(root, platform, city + ".json");
  function save(root, rows, platform, city) {
    const target = file(root, platform, city);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, JSON.stringify(rows));
  }
  save(a, [record, other]);
  save(a, [{ ...record, id: "89644441562076" }], "wuba");
  save(b, [updated]);
  const written = combineDirectories(a, b, c);
  assert.deepEqual(written.map(q => [q.source, q.total, q.updated]), [["anjuke", 2, 1], ["wuba", 1, 0]]);
  assert.deepEqual(JSON.parse(fs.readFileSync(file(c), "utf8")), [updated, other]);
  assert.deepEqual(JSON.parse(fs.readFileSync(file(a), "utf8")), [record, other]);
  assert.throws(() => combineDirectories(a, b, c));
  assert.throws(() => combineDirectories(a, b, a));
  save(b, [{ ...record, code: "gz" }], "anjuke", "gz");
  assert.throws(() => combineDirectories(a, b, d), /同时出现/);
  assert.equal(fs.existsSync(d), false);
});
