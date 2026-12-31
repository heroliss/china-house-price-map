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
  const files = ["china_house_prices", "china_city_trends", "china_nbs", "china_public_markets", "china_street_plates", "china_community_names", "gba_house_prices", "jjj_house_prices"].map(n => "data/" + n + ".json");
  const { BUILTIN_CITY_CODES } = require("../scripts/lib/cities");
  fs.mkdirSync(path.join(tmp, "data", "communities"));
  for (const code of BUILTIN_CITY_CODES.values()) files.push("data/communities/" + code + ".json");
  for (const f of files) fs.copyFileSync(path.join(root, f), path.join(tmp, f));
  const script = `global.fetch = async () => new Response("验证", { status: 429 });
    require("./scripts/update-weekly-data").main().catch(error => { console.error(error); process.exitCode = 1; });`;
  const result = spawnSync(process.execPath, ["-e", script, "--", "test"], {
    cwd: tmp, timeout: 20000, encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /本次未更新国家统计局指数/);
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


test("周更按观测日轮换，分散缺页重试，慢连接优先保留有旧值的刷新机会", () => {
  const { refreshPlan } = require("../scripts/lib/refresh-plan");
  const now = Date.parse("2026-12-01T01:00:00Z");
  const ages = Array.from({ length: 36 }, (_, i) => ({ id: "d" + i, at: now - (i + 1) * 86400000 }));
  const missing = Array.from({ length: 20 }, (_, i) => ({ id: "z" + i }));
  const opts = { limit: 16, now, previous: j => j.at, key: j => j.id };
  const jobs = [...missing, ...ages];
  const first = refreshPlan(jobs, opts);
  assert.equal(first.length, 16);
  assert.equal(first[0], ages.at(-1));
  assert.equal(first.filter(j => !j.at).length, 2);
  assert.deepEqual(first, refreshPlan([...jobs].reverse(), opts));
  const tried = new Set();
  for (let i = 0; i < 10; i++) {
    for (const j of refreshPlan(jobs, { ...opts, now: now + i * 7 * 86400000 })) {
      if (!j.at) tried.add(j.id);
    }
  }
  assert.equal(tried.size, missing.length);
  for (let n = 0; n <= 50; ++n) {
    const all = [...ages.slice(0, n), ...missing.slice(0, 50 - n)];
    const keys = refreshPlan(all, opts).map(j => j.id);
    assert.equal(keys.length, Math.min(opts.limit, all.length));
    assert.equal(keys.length, new Set(keys).size);
  }
  assert.deepEqual(refreshPlan([], opts), []);
});

test("快速构建校验输入内容和文件名，等长修改与文件错置也会失效", () => {
  const { digest } = require("../scripts/lib/layer-cache");
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "price-layer-"));
  try {
    fs.writeFileSync(path.join(folder, "a"), "old");
    fs.writeFileSync(path.join(folder, "b"), "new");
    const key = digest(folder, ["a", "b"]);
    assert.equal(key, digest(folder, ["b", "a"]));
    fs.writeFileSync(path.join(folder, "a"), "new");
    assert.notEqual(key, digest(folder, ["a", "b"]));
    assert.notEqual(digest(folder, ["a"]), digest(folder, ["b"]));
  } finally {
    fs.rmSync(folder, { recursive: true });
  }
});
