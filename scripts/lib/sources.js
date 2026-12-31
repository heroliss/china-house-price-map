// Shared by the weekly job and individual maintenance commands.
const fs = require("node:fs");
const { setTimeout: delay } = require("node:timers/promises");

function writeJson(file, data, indent) {
  const tmp = file + "." + process.pid + ".tmp";
  try {
    fs.writeFileSync(tmp, JSON.stringify(data, null, indent) + "\n");
    fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

async function mapPool(items, concurrency, worker) {
  const results = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(items.length, concurrency) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await worker(items[i], i);
    }
  }));
  return results;
}

function cleanHtml(value) {
  return String(value ?? "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ").replace(/\s+/g, " ").trim();
}

function normalizeChange(value, classes = "") {
  const text = cleanHtml(value);
  if (!text || text.includes("--")) return "--%";
  const match = text.match(/[+-]?\d+(?:\.\d+)?/);
  if (!match) return "--%";
  const down = /[▼↓]/.test(text) || /\b(green|down|price-down|text-success|jt-dn)\b/i.test(classes);
  const n = Number(match[0]);
  const v = down && !match[0].startsWith("+") ? -Math.abs(n) : n;
  return (v >= 0 ? "+" : "") + v.toFixed(2) + "%";
}

function parsePrice(value) {
  const text = cleanHtml(value).replaceAll(",", "");
  if (!text || text.includes("--")) return null;
  const matched = text.match(/^(\d+(?:\.\d+)?)\s*(?:元(?:\/(?:㎡|平米|平方米))?)?$/);
  const n = Number(matched?.[1]);
  return n > 0 && n <= 1_000_000 ? Math.round(n) : null;
}

function createSourceClient(request = fetch) {
  const paused = new Set();
  const failures = new Map();
  const stop = (host, reason) => {
    if (!paused.has(host)) console.warn("::warning::" + host + " 暂停本轮请求，保留快照 (" + reason + ")");
    paused.add(host);
    throw Object.assign(new Error(host + ": " + reason), { blocked: true });
  };

  async function fetchText(url, options = {}) {
    const { hostname } = new URL(url);
    const { retries = 2, jitterMs = 180, timeoutMs = 13000, userAgent, encoding } = options;
    const attempts = Number.isInteger(retries) && retries > 0 ? retries : 1;
    for (let attempt = 1; attempt <= attempts; ++attempt) {
      if (paused.has(hostname)) stop(hostname, "cooldown");
      if (jitterMs) await delay(jitterMs + Math.floor(Math.random() * jitterMs));
      if (paused.has(hostname)) stop(hostname, "cooldown");
      try {
        const response = await request(url, {
          headers: { "user-agent": userAgent || "ChinaHousePriceAtlas/3", accept: "text/html,application/json,*/*" },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if ([403, 429, 456, 503].includes(response.status) || /captcha|authcode/i.test(response.url)) {
          await response.body?.cancel();
          stop(hostname, "HTTP " + response.status + " 或验证页");
        }
        if (!response.ok) {
          await response.body?.cancel();
          throw Object.assign(new Error("HTTP " + response.status), { status: response.status });
        }
        const buffer = Buffer.from(await response.arrayBuffer());
        const charset = encoding || (/charset=['"]?gb/i.test(buffer.subarray(0, 600).toString("latin1")) ? "gb18030" : "utf-8");
        let text = new TextDecoder(charset).decode(buffer);
        // Some public pages return the HTML document as a single JSON string.
        if (text.trimStart().startsWith('"') && /application\/json/i.test(response.headers.get("content-type") || "")) {
          const unwrapped = JSON.parse(text);
          if (typeof unwrapped === "string") text = unwrapped;
        }
        if (text.length < 10000 && /验证码|访问过于频繁|安全验证|请完成(?:下列|以下)?验证|滑块验证|captcha/i.test(text)) stop(hostname, "验证页");
        failures.delete(hostname);
        return text;
      } catch (error) {
        if (error.blocked || error.status < 500) throw error;
        failures.set(hostname, (failures.get(hostname) || 0) + 1);
        if (failures.get(hostname) >= 5) stop(hostname, "连续请求失败");
        if (attempt >= attempts) throw error;
        await delay(700 * attempt);
      }
    }
  }

  return { fetchText, paused };
}

async function runCli(fn) {
  try {
    await fn();
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}

module.exports = { ...createSourceClient(), createSourceClient, writeJson, mapPool, cleanHtml, normalizeChange, parsePrice, runCli };
