const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const server = require("../scripts/serve-local");
const { siteFiles } = require("../scripts/lib/site-files");

let url;
before(async () => {
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  url = "http://127.0.0.1:" + server.address().port;
});
after(() => new Promise(resolve => server.close(resolve)));

test("预览服务仅公开发布清单并显式声明本机 API", async () => {
  const files = siteFiles();
  assert.ok(files.has("index.html") && files.has("data/communities/sz.json"));
  assert.ok(!files.has("data/communities/_local_cache.json"));
  const home = await fetch(url);
  assert.match((await home.text()).slice(0, 200), /name="atlas-api"/);
  for (const file of ["/scripts/serve-local.js", "/data/communities/_local_cache.json", "/README.md"]) {
    assert.equal((await fetch(url + file)).status, 404);
  }
});

test("无效坐标、价格倍数和跨站请求在访问上游之前结束", async () => {
  for (const path of ["/api/poi", "/api/revgeo", "/api/revgeo?lon=1&lat=99", "/api/microarea", "/api/microarea?s=0&w=0&n=1&e=1",
    "/api/plate?u=wrong", "/api/community?c=sz&id=12&sf=Infinity", "/api/district?c=sz&d=test&anchor=-1"]) {
    const res = await fetch(url + path);
    assert.equal(res.status, 400, path);
    assert.match(res.headers.get("cache-control"), /no-store/);
  }
  assert.equal((await fetch(url + "/api/poi", { method: "POST" })).status, 405);
  assert.equal((await fetch(url + "/api/poi", { headers: { Origin: "https://example.invalid" } })).status, 403);
});
