const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("可选 Worker 只读取通过验证的固定来源，分开新房与二手房，按请求设置响应来源", async t => {
  const code = fs.readFileSync(path.join(__dirname, "../scripts/cloudflare-xiaoqu-worker.js"));
  const worker = (await import("data:text/javascript;base64," + code.toString("base64"))).default;
  const cache = new Map(), calls = [];
  global.caches = { default: {
    match: key => cache.get(key.url)?.clone(),
    put: async (key, value) => cache.set(key.url, value),
  } };
  t.after(() => { delete global.caches; });
  t.mock.method(global, "fetch", async (url, opts) => {
    calls.push([url, opts.redirect]);
    if (url.includes("/bad/")) return new Response("<body>安全验证</body>");
    return new Response('<html><body>住宅名</body></html>');
  });
  const request = (p, origin = "https://heroliss.github.io", method = "GET") =>
    worker.fetch(new Request("https://worker.invalid" + p, { method, headers: { Origin: origin } }), {}, { waitUntil() {} });
  const community = "/raw/community?c=sz&id=123";
  assert.equal((await request(community, "https://example.invalid")).status, 403);
  assert.equal((await request(community, undefined, "POST")).status, 405);
  assert.equal((await request(community, undefined, "OPTIONS")).status, 204);
  for (const p of ["/raw/plate?u=a_list_", "/raw/city?c=1/a", "/raw/community?c=sz&id=0s", "/"]) {
    assert.equal((await request(p)).status, 400);
  }
  assert.equal(calls.length, 0);
  assert.equal((await request("/raw/city?c=bad")).status, 502);
  assert.equal(cache.size, 0);
  const resp = await request(community);
  assert.match(resp.headers.get("Content-Type"), /^text\/plain/);
  assert.match(await resp.text(), /住宅名/);
  const local = await request(community, "http://127.0.0.1:8080");
  assert.equal(local.headers.get("Access-Control-Allow-Origin"), "http://127.0.0.1:8080");
  assert.equal(calls.length, 2);
  await request(community + "&xf=1");
  assert.deepEqual(calls.slice(1), [
    ["https://m.fang.com/xiaoqu/sz/123.html", "error"],
    ["https://m.fang.com/xf/sz/123.html", "error"],
  ]);
});
