#!/usr/bin/env node
/* globals svgToLonLat, visibleContentBounds, projectLonLat, focusLonLat, osmIndex, osmLoading,
   contextView, lineView, loadingDetailSources, lastTileSet, cityShardLoading, microLayerRefreshTimer,
   microHydrationTimer, osmPartial, osmUnavailable, visibleParcels, activeColorConfig, colorScaleMode,
   setColorScaleMode, stabilityInput, lockScale, layerPrefs, settledOsmFrame, resolvedOsmFrame */
// Compare actual SVG fills for the same OSM IDs at unchanged prices. Do not
// reward a missing tile, a new quote, or a change in which homes are in view.
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { setTimeout: delay } = require("node:timers/promises");
const { chromium } = require("playwright");
const server = require("./serve-local");
const { runCli } = require("./lib/sources");

const sites = [
  ["深圳南山", 113.9238, 22.4937],
  ["广州天河", 113.359, 23.133],
  ["北京朝阳", 116.471, 39.933],
];

async function settled(page) {
  const ready = () => !!(osmIndex && lastTileSet && !osmLoading && !contextView.pending && !lineView.pending &&
    !loadingDetailSources.size && !cityShardLoading.size && !microLayerRefreshTimer && !microHydrationTimer &&
    settledOsmFrame && resolvedOsmFrame === settledOsmFrame);
  await page.waitForFunction(ready);
  await page.waitForLoadState("networkidle");
  await page.waitForFunction(ready);
}

async function snapshot(page) {
  const result = await page.evaluate(() => ({
    incomplete: osmPartial || osmUnavailable,
    mode: colorScaleMode, stability: layerPrefs.stability,
    cuts: activeColorConfig().breaks.slice(1, 8),
    homes: Object.fromEntries(visibleParcels().compounds.filter(c => c.osmId && c.unitPrice > 0)
      .map(c => [c.osmId, [c.unitPrice, c._node.getAttribute("fill")]])),
  }));
  assert.ok(!result.incomplete, "住宅分片不完整");
  assert.equal(result.cuts.length, 7);
  assert.ok(Object.values(result.homes).every(row => row[1] && row[1] !== "none"));
  return result;
}

async function measure(page, url, site, slow, report) {
  const [name, lon, lat] = site;
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.route("**/*", async route => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin !== url) return route.abort();
    if (slow && /\/(?:communities|layers)\/|\/china_street_plates/.test(pathname)) await delay(600);
    return route.continue();
  });
  await page.goto(url + "/?lng=" + lon + "&lat=" + lat + "&z=1050", { waitUntil: "domcontentloaded" });
  const move = async dx => {
    await page.evaluate(({ lon, lat, dx }) => {
      const pt = projectLonLat(lon, lat), v = visibleContentBounds();
      const target = svgToLonLat(pt.x + dx * (v.maxX - v.minX), pt.y);
      focusLonLat(...target, 1050, false);
    }, { lon, lat, dx });
    await settled(page);
  };
  await settled(page);
  let baseline;
  for (const mode of [0, 60, 100, "锁定"]) {
    await move(0);
    await page.evaluate(n => {
      setColorScaleMode("auto", true);
      stabilityInput.value = String(n === "锁定" ? 60 : n);
      stabilityInput.dispatchEvent(new Event("input"));
      stabilityInput.dispatchEvent(new Event("change"));
      if (n === "锁定") lockScale.click();
    }, mode);
    const before = await snapshot(page);
    assert.equal(before.mode, mode === "锁定" ? "locked" : "auto");
    if (mode !== "锁定") assert.equal(before.stability, mode);
    baseline ??= before.cuts;
    assert.deepEqual(before.cuts, baseline, name + " 返回中心后分档不同");
    for (const dx of [.18, .38, .69, 1.1, 2.1]) {
      await move(dx);
      const after = await snapshot(page);
      const common = Object.keys(before.homes).filter(k => before.homes[k][0] === after.homes[k]?.[0]);
      const changed = common.filter(k => before.homes[k][1] !== after.homes[k][1]).length;
      const cuts = before.cuts.filter((v, i) => v !== after.cuts[i]).length;
      if (dx <= .69) assert.ok(common.length, name + " 没有可比地块");
      if (mode === "锁定" || (mode === 60 && dx <= .38) || (mode === 100 && dx <= .69)) {
        assert.equal(changed + cuts, 0, name + " " + mode + " " + dx);
      }
      report.push({ name, mode, dx, common: common.length, changed, cuts });
    }
  }
  assert.deepEqual(errors, []);
}

async function main() {
  if (!process.argv.includes("--static")) throw Error("请使用 npm run evaluate:colors");
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  const channel = process.env.MAP_TEST_BROWSER || "chrome";
  const report = [];
  let browser;
  try {
    browser = await chromium.launch({ channel: channel === "bundled" ? undefined : channel });
    for (const site of sites) {
      const p = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", locale: "zh-CN" });
      await measure(p, origin, site, process.argv.includes("--slow"), report);
      await p.close();
    }
    const summary = {};
    for (const r of report) {
      const key = r.mode + "/" + Math.round(100 * r.dx);
      const total = summary[key] ??= { common: 0, changed: 0, cuts: 0 };
      for (const field of Object.keys(total)) total[field] += r[field];
    }
    console.log(JSON.stringify({ summary, report }, null, 2));
  } finally {
    await browser?.close();
    server.close();
  }
}
if (require.main === module) runCli(main);
