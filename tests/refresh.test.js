const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { checkChanges } = require("../scripts/lib/snapshot");

test("多站点同时要求验证时，周更保留全部价格与趋势文件，包括原日期", t => {
  const root = path.resolve(__dirname, "..");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "price-atlas-offline-"));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  for (const dir of ["src", "scripts"]) fs.cpSync(path.join(root, dir), path.join(tmp, dir), { recursive: true });
  fs.mkdirSync(path.join(tmp, "data"));
  const files = ["china_house_prices", "china_city_trends", "gba_house_prices", "jjj_house_prices"].map(n => "data/" + n + ".json");
  for (const f of files) fs.copyFileSync(path.join(root, f), path.join(tmp, f));
  const script = `global.fetch = async () => new Response("验证", { status: 429 });
    require("./scripts/update-weekly-data").main().catch(error => { console.error(error); process.exitCode = 1; });`;
  const result = spawnSync(process.execPath, ["-e", script, "--", "test"], {
    cwd: tmp, timeout: 20000, encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /全国价格和趋势保留原快照/);
  assert.match(result.stderr, /gba_house_prices\.json 保留/);
  assert.match(result.stderr, /jjj_house_prices\.json 保留/);
  for (const f of files) assert.ok(fs.readFileSync(path.join(root, f)).equals(fs.readFileSync(path.join(tmp, f))), f);
});

test("同源短期突变且与环比不符，先保留旧价供复核", () => {
  const old = { price: 20000, fetchedAt: "2026-03-01", source: "甲", mom: "--%" };
  const previous = { districtRecords: { A: old }, districtData: {} };
  const newer = { ...old, price: 9000, mom: "-1.2%", fetchedAt: "2026-03-28" };
  const snapshot = row => ({ districtRecords: { A: row }, districtData: { A: [row.price, row.mom] }, metadata: {} });
  const next = snapshot(newer);
  assert.equal(checkChanges(next, previous).length, 1);
  assert.equal(next.metadata.reviewChanges[0].candidate, 9000);
  assert.equal(next.districtRecords.A, old);
  assert.deepEqual(next.districtData.A, [20000, "--%"]);
  for (const row of [{ price: 19800 }, { source: "乙" }, { mom: "-55%" }, { fetchedAt: "2026-09-11" }]) {
    assert.deepEqual(checkChanges(snapshot({ ...newer, ...row }), previous), []);
  }
});
