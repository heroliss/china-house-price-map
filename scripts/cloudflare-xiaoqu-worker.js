// Optional module Worker. Only serves text to the map's parser. No API keys.
// ALLOWED_ORIGINS can contain additional, comma-separated web origins.
const CITY = /^[a-z0-9]{1,30}$/i;
const PLATE = /^[a-z0-9]{1,30}_list_(?:pinggu|\d{1,12}(?:_\d{1,12})?)$/i;

function upstreamPath(url) {
  const params = url.searchParams;
  const city = params.get("c") || "", id = params.get("id") || "", slug = params.get("u") || "";
  const xf = params.get("xf") || "0";
  if (url.pathname === "/raw/plate" && PLATE.test(slug)) return "/fangjia/" + slug + "/";
  if (!CITY.test(city)) return null;
  if (url.pathname === "/raw/city") return "/fangjia/" + city + "/";
  if (url.pathname === "/raw/community" && /^\d{1,22}$/.test(id) && /^[01]$/.test(xf)) {
    return (xf === "1" ? "/xf/" : "/xiaoqu/") + city + "/" + id + ".html";
  }
  return null;
}

export default {
  async fetch(request, env = {}, ctx) {
    const origin = request.headers.get("Origin") || "";
    const allowed = new Set(["https://heroliss.github.io", ...(env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean)]);
    if (!allowed.has(origin) && !/^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d{1,5})?$/.test(origin)) {
      return new Response("Origin denied", { status: 403 });
    }
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Content-Type": "text/plain; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
      "Cache-Control": "no-store",
      Vary: "Origin",
    };
    const reply = (body, status = 200) => new Response(body, { status, headers });
    if (request.method === "OPTIONS") return reply(null, 204);
    if (request.method !== "GET") return reply("GET only", 405);
    const url = new URL(request.url);
    const path = upstreamPath(url);
    if (!path) return reply("Unknown query", 400);

    const cache = caches.default;
    const key = new Request(url.origin + "/stored/v2" + path);
    try {
      const hit = await cache.match(key);
      if (hit) return reply(hit.body);
      const res = await fetch("https://m.fang.com" + path, {
        redirect: "error", signal: AbortSignal.timeout(10000),
        headers: { "User-Agent": "ChinaHousePriceAtlas/3" },
      });
      if (!res.ok || Number(res.headers.get("Content-Length")) > 4000000) return reply("Unavailable", 502);
      const bytes = await res.arrayBuffer();
      if (bytes.byteLength > 4000000) return reply("Response too large", 502);
      const head = (res.headers.get("content-type") || "") + new TextDecoder("latin1").decode(bytes.slice(0, 600));
      const text = new TextDecoder(/charset=['"]?gb/i.test(head) ? "gb18030" : "utf-8").decode(bytes);
      if (!/<(?:body|html)\b/i.test(text) || (text.length < 10000 && /验证码|访问过于频繁|安全验证|请完成(?:下列|以下)?验证|滑块验证|captcha/i.test(text))) {
        return reply("Unavailable", 502);
      }
      // Cache only validated text. CORS headers are always rebuilt for the caller.
      const entry = new Response(text, { headers: { "Cache-Control": "public, max-age=86400" } });
      ctx.waitUntil(cache.put(key, entry).catch(() => {}));
      return reply(text);
    } catch (_) {
      return reply("Unavailable", 502);
    }
  },
};
