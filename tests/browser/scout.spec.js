/* globals document, refreshLivingSites, marketBusy, marketCache, lastMicroPolySig, parcelDataVersion, directoryItems, lastTileSet, osmViewRequest, osmLoading, osmUnavailable, contextView, lineView, loadingDetailSources,
  scoutGroup, scoutKind, labelCfg, labelsVisible, layerPrefs, distanceRules, rulesForLink, commuteAnchor, inspectedFeature, activeColorConfig, colorScaleMode, getComputedStyle, activeId, svgToLonLat, svgToContent, svgCenterPoint */
const { test, expect } = require("./fixture");
const fs = require("node:fs");

const base = "/?lng=113.9238&lat=22.4937&z=1050";
async function ready(p) {
  await p.waitForFunction(() => lastTileSet && !osmLoading && !contextView.pending && !lineView.pending &&
    !loadingDetailSources.size, null, { timeout: 30000 });
  await p.waitForLoadState("networkidle");
}

async function selectRule(p, group, kind, meters) {
  await p.locator("#scoutToggle").click();
  await p.locator('[data-group="' + group + '"]').click();
  await p.selectOption("#scoutKind", kind);
  await p.selectOption("#distanceMode", meters > 0 ? "include" : "exclude");
  if (meters < 0) await expect(p.locator("#distanceNote")).toContainText("仅排除已标");
  await p.selectOption("#distanceRadius", String(Math.abs(meters)));
  await p.locator("#distanceAdd").click();
  await expect(p.locator("#scoutPanel")).toBeHidden();
  await expect.poll(() => p.evaluate(() => directoryItems.length > 0 &&
    directoryItems.every(row => row.nearby.length === distanceRules.size))).toBe(true);
}

test("小屏幕打开周边、展开色阶或检查覆盖时，署名、复位及操作按钮不会互相遮挡", async ({ app: p }) => {
  await p.setViewportSize({ width: 320, height: 568 });
  await p.goto(base + "&nearby=mix.exit.subway.bus.park");
  await ready(p);
  // 用真实版式模拟道路底图已开启，无须访问第三方瓦片。
  await p.locator(".mapShell").evaluate(el => el.classList.add("mapTilesOn"));
  const clear = async () => {
    await expect(p.locator("#osmCredit")).toBeVisible();
    await expect(p.locator("#tileAttribution")).toBeVisible();
    await expect.poll(() => p.evaluate(() => {
      const panels = ["#scoutDock", "#scoutPanel", "#featureInfo", "#coverageLegend", ".legend",
        ".zoomTools", "#navBreadcrumb", "#scaleBadge", "#osmCredit", "#tileAttribution"];
      const visible = panels.map(k => [k, document.querySelector(k)]).filter(([, e]) =>
        e.offsetHeight && getComputedStyle(e).visibility !== "hidden").map(([k, e]) => [k, e.getBoundingClientRect()]);
      const overlaps = [];
      for (const [i, [key, a]] of visible.entries()) for (const [other, b] of visible.slice(i + 1)) {
        if (Math.min(a.right, b.right) > Math.max(a.left, b.left) + 1 &&
            Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top) + 1) overlaps.push([key, other]);
      }
      return overlaps;
    })).toEqual([]);
    await p.locator("#osmCredit").click({ trial: true });
  };
  await clear();
  await p.locator("#legendToggle").click();
  await clear();
  await p.locator("#legendToggle").click();
  await p.locator("#scoutToggle").click();
  await clear();
  await p.locator("#scoutClose").click();
  await p.locator("#coverageToggle").click();
  await clear();
  await p.locator("#coverageClose").click();
  await p.setViewportSize({ width: 667, height: 321 });
  await clear();
  await p.locator("#reset").click({ trial: true });
  await p.setViewportSize({ width: 970, height: 640 });
  await p.locator("#scoutToggle").click();
  await clear();
  await p.locator("#scoutList button").first().click();
  await expect(p.locator("#featureInfo")).toBeVisible();
  await clear();
});

test("手机周边选房叠加条件，按距离排序、导出和分享再现", async ({ app: p }) => {
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto(base);
  await ready(p);
  const all = await p.evaluate(() => directoryItems.length);
  await selectRule(p, "transit", "exit", 800);
  await selectRule(p, "daily", "market", 1200);
  await p.selectOption("#directorySort", "proximity");
  const meters = await p.evaluate(() => directoryItems.map(row => row.nearby));
  expect(meters.length).toBeLessThan(all);
  expect(meters.every(([a, b], i) => a >= 0 && a <= 800 && b >= 0 && b <= 1200 && (!i || meters[i-1][0] <= a))).toBe(true);
  const download = p.waitForEvent("download");
  await p.locator("#exportParcels").click();
  const csv = fs.readFileSync(await (await download).path(), "utf8").trim().split(/\r?\n/);
  expect(csv.length).toBe(meters.length + 1);
  expect(csv[0]).toContain("菜场与集市最近直线距离(米)");
  await p.locator(".localEntry").first().click();
  await expect(p.locator("#focusedCommunity")).toBeVisible();
  await p.locator("#dossierShareBtn").click();
  expect(new URL(p.url()).searchParams.get("near")).toBe("exit.800~market.1200");
  await p.reload();
  await ready(p);
  await expect(p.locator("#focusedCommunity")).toBeVisible({ timeout: 20000 });
  expect(await p.evaluate(() => rulesForLink())).toBe("exit.800~market.1200");
  await p.locator("#distanceReset").click();
  expect(await p.evaluate(() => distanceRules.size)).toBe(0);
});

test("沿海视野按最近岸线筛选并排除已标近邻，分片失败不产生假阳性", async ({ app: p }) => {
  await p.goto(base);
  await ready(p);
  const all = await p.evaluate(() => directoryItems.length);
  await selectRule(p, "nature", "shoreline", 1500);
  const shore = await p.evaluate(() => directoryItems.length);
  expect(shore).toBeLessThan(all);
  await selectRule(p, "environment", "expressway", -200);
  const meters = await p.evaluate(() => directoryItems.map(row => row.nearby));
  expect(meters.every(([a, b]) => a >= 0 && a <= 1500 && b === null)).toBe(true);
  expect(meters.length).toBeLessThanOrEqual(shore);
  await p.route("**/data/osm/line-*.json", r => r.abort());
  await p.goto(base + "&near=shoreline.1500~expressway.-200");
  await ready(p);
  expect(await p.evaluate(() => lineView.failed)).toBe(true);
  await expect(p.locator("#distanceTitle")).toContainText("数据不足");
  await expect(p.locator(".localEntry")).toHaveCount(0);
  await expect(p.locator("#exportParcels")).toBeDisabled();
  await p.unroute("**/data/osm/line-*.json");
  await p.locator("#retryNearby").click();
  await expect(p.locator("#retryNearby")).toBeHidden();
  await expect(p.locator(".localEntry").first()).toBeVisible({ timeout: 12000 });
  expect(await p.evaluate(() => rulesForLink())).toBe("shoreline.1500~expressway.-200");
  await p.locator("#distanceReset").click();
  await expect(p.locator(".localEntry").first()).toBeVisible();
  await p.route("**/data/osm/tile-*.json", r => r.abort());
  await p.goto(base + "&near=market.-500");
  await ready(p);
  expect(await p.evaluate(() => osmUnavailable)).toBe(true);
  await expect(p.locator("#distanceTitle")).toContainText("数据不足");
  await expect(p.locator(".localEntry")).toHaveCount(0);
});


test("覆盖图保留有孔多边形，区分楼栋与无价地块，周边可一键设为通勤起点", async ({ app: p }) => {
  const x = 11391880, y = 2249630;
  const square = (cx, cy, r) => [cx-r, cy-r, 2*r, 0, 0, 2*r, -2*r, 0];
  const box = [x-5000, y-5000, x+5000, y+5000];
  await p.route("**/data/osm/index.json", r => r.fulfill({ json: {
    schema: 2, nameGroups: 1, tiles: [[...box, 1, 1]], context: [[...box, 1, 1, 0]], lines: [],
  } }));
  await p.route("**/data/osm/tile-0.json", r => r.fulfill({ json: {
    res: [[-101, "测试带院小区", x-100, y, square(x, y, 154), square(x, y, 55)]],
    pois: [[x+350, y-50, "school", "示例小学", "n2345"]],
  } }));
  await p.route("**/data/osm/land-0.json", r => r.fulfill({ json: {
    land: [[-202, "", x-560, y, square(x-560, y, 112)]],
    building: [[303, "", x+550, y, square(x+550, y, 90)]], shade: [],
  } }));
  await p.goto(base);
  await ready(p);
  await expect(p.locator("#mapScale")).toBeVisible();
  const path = p.locator('[data-compkey="osm:-101"].resCompound');
  await expect(path).toBeVisible();
  expect(await path.evaluate(e => getComputedStyle(e).fillRule)).toBe("evenodd");
  expect((await path.getAttribute("d")).match(/Z/g)).toHaveLength(2);
  await p.locator("#coverageToggle").click();
  await expect(p.locator("#coverageLegend")).toBeVisible();
  await expect(p.locator(".coverageExtra > span:visible")).toHaveCount(2);
  await expect(p.locator("#coverageOrigins button:visible")).toHaveCount(1);
  await expect(p.locator("#coverageSample")).toHaveText("0/1");
  await expect(p.locator("#coverageLand")).toHaveText("1");
  await expect(p.locator("#coverageBuilding")).toHaveText("1");
  await p.locator('[data-shape="-202"]').click();
  await expect(p.locator("#featureSummary")).toContainText("不计入房价");
  await expect(p.locator("#featureSource")).toHaveAttribute("href", "https://www.openstreetmap.org/relation/202");
  await p.keyboard.press("Escape");
  await p.keyboard.press("Escape");
  await expect(p.locator("#coverageLegend")).toBeHidden();
  await p.locator("#scoutToggle").click();
  await p.selectOption("#scoutKind", "school");
  await p.locator("#scoutList button").filter({ hasText: "示例小学" }).click();
  await expect(p.locator("#featureSource")).toHaveAttribute("href", "https://www.openstreetmap.org/node/2345");
  const pos = await p.evaluate(() => [inspectedFeature.lon, inspectedFeature.lat]);
  await p.locator("#featureCommute").click();
  const anchor = await p.evaluate(() => [commuteAnchor.lon, commuteAnchor.lat]);
  expect(anchor[0]).toBeCloseTo(pos[0], 8);
  expect(anchor[1]).toBeCloseTo(pos[1], 8);
  await expect(p.locator(".commuteOriginPin")).toContainText("示例小学");
});

test("覆盖图扩容时先提示更新，区分分片失败、重试成功和视野过大", async ({ app: p }) => {
  const box = [11386880, 2244630, 11396880, 2254630];
  let count = 13, fail = true, release;
  const gate = new Promise(resolve => { release = resolve; });
  await p.route("**/data/osm/index.json", r => r.fulfill({ json: {
    schema: 2, nameGroups: 1, tiles: [], lines: [], context: Array.from({ length: count }, () => [...box, 0, 0, 0]),
  } }));
  await p.route("**/data/osm/land-*.json", async r => {
    if (r.request().url().endsWith("/land-12.json") && fail) {
      await gate;
      return r.abort();
    }
    return r.fulfill({ json: { land: [], building: [], shade: [] } });
  });
  await p.goto(base);
  await ready(p);
  expect(await p.evaluate(() => [contextView.tiles.length, contextView.partial])).toEqual([12, true]);
  const toggle = p.locator("#coverageToggle"), hint = p.locator("#coverageStatus");
  try {
    await toggle.click();
    await p.waitForFunction(() => !!contextView.pending);
    await expect(hint).toHaveText("正在更新…", { timeout: 2000 });
  } finally {
    release();
  }
  await expect(hint).toContainText("加载失败");
  await expect(p.locator("#retryNearby")).toBeEnabled();
  fail = false;
  await p.locator("#retryNearby").click();
  await expect(hint).toContainText("按视野内代表点计数");
  expect(await p.evaluate(() => contextView.tiles.length)).toBe(13);
  await toggle.click();
  count = 19;
  await p.reload();
  await ready(p);
  await toggle.click();
  await expect(hint).toContainText("放大");
  await expect(p.locator("#retryNearby")).toBeHidden();
  expect(await p.evaluate(() => [contextView.tiles.length, contextView.partial])).toEqual([18, true]);
});

test("无需选择小区即可核对并分享视野，选择性锁定分档且不带原网址私有参数", async ({ app: p }) => {
  await p.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: {
      writeText: async text => { navigator._copied = text; },
    } });
  });
  await p.goto(base + "&near=exit.800~market.1200&secret=private#other");
  await ready(p);
  const nav = p.locator("#navBreadcrumb");
  await expect(nav).toContainText("深圳市");
  await expect(nav).toContainText("南山区");
  expect(await p.evaluate(() => !!activeId)).toBe(false);
  await p.locator("#map").press("ArrowRight");
  await ready(p);
  await p.setViewportSize({ width: 360, height: 700 });
  await ready(p);
  await p.waitForFunction(() => marketCache.has("sz") && !marketBusy() && lastMicroPolySig === parcelDataVersion());
  const [x, y, cuts] = await p.evaluate(() => {
    const c = svgToContent(svgCenterPoint());
    return [...svgToLonLat(c.x, c.y), activeColorConfig().breaks.slice(1, 8)];
  });
  expect(x).not.toBeCloseTo(113.9238, 5);
  await p.locator("#scoutToggle").click();
  await p.locator("#shareViewport").click();
  const panel = p.locator("#viewShareDialog");
  await expect(panel).toBeVisible();
  expect(await panel.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThan(2);
  await expect(panel).toContainText("中心坐标");
  const url = new URL(await p.locator("#viewShareUrl").inputValue());
  const q = url.searchParams;
  expect(url.hash).toBe("");
  expect([...q.keys()].sort()).toEqual(["cuts", "lat", "lng", "metric", "near", "z"]);
  expect(q.get("near")).toBe("exit.800~market.1200");
  expect(+q.get("lng")).toBeCloseTo(x, 5);
  expect(+q.get("lat")).toBeCloseTo(y, 5);
  expect(q.get("cuts").split(",").map(Number)).toEqual(cuts);
  const lock = panel.getByRole("checkbox");
  await lock.uncheck();
  expect(new URL(await p.locator("#viewShareUrl").inputValue()).searchParams.has("cuts")).toBe(false);
  await lock.check();
  await p.locator("#copyViewShare").click();
  await expect(p.locator("#copyViewShare")).toHaveText("已复制");
  const copy = await p.evaluate(() => navigator._copied);
  expect(new URL(copy).searchParams.get("cuts")).toEqual(q.get("cuts"));
  await p.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await p.goto(copy);
  await ready(p);
  expect(await p.evaluate(() => [!!activeId, rulesForLink(), colorScaleMode, activeColorConfig().breaks.slice(1, 8)]))
    .toEqual([false, "exit.800~market.1200", "locked", cuts]);
  await p.fill("#search", "查无此地的测试");
  await p.locator("[data-clear-all]").click();
  expect(await p.evaluate(() => distanceRules.size)).toBe(0);
});

test("公交密集时分别列出最近的地铁站与出入口，手机可直接跳到列表并切回按距离", async ({ app: p }) => {
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto(base + "&nearby=transit");
  await ready(p);
  await p.locator("#scoutToggle").click();
  const jump = p.locator("#scoutJump");
  const rows = p.locator("#scoutList i[data-kind]");
  const kinds = () => rows.evaluateAll(items => items.map(el => el.dataset.kind));
  const summary = await p.locator("#scoutSummary").innerText();
  const nearby = await kinds();
  expect(nearby).toEqual(expect.arrayContaining(["bus", "subway", "exit"]));
  expect(new Set(nearby).size).toBe(nearby.length);
  await jump.click();
  await expect(jump).toContainText("回分类");
  await expect(p.locator('#scoutList i[data-kind="subway"]')).toBeInViewport();
  await p.locator('#scoutOrder [data-order="distance"]').click();
  expect(await kinds()).toHaveLength(5);
  expect((await kinds()).filter(k => k === "bus").length).toBeGreaterThan(1);
  await expect(p.locator("#scoutSummary")).toHaveText(summary);
  await jump.click();
  await expect(jump).toContainText("看最近");
  await p.locator('#scoutKey [data-symbol="subway"]').click();
  await expect(p.locator("#scoutOrder")).toBeHidden();
  expect([...new Set(await kinds())]).toEqual(["subway"]);
  await p.locator('#scoutKey [data-symbol="subway"]').click();
  await expect(p.locator('#scoutOrder [data-order="distance"]')).toHaveAttribute("aria-pressed", "true");
  await p.locator('#scoutOrder [data-order="types"]').click();
  expect(await kinds()).toEqual(nearby);
  const station = p.locator('#scoutList button:has(i[data-kind="subway"])');
  const name = await station.locator("span").textContent();
  await station.click();
  await expect(p.locator("#featureTitle")).toHaveText(name);
  expect(await p.evaluate(() => distanceRules.size)).toBe(0);
});

test("图标大小与只看图标在两处同步，保留周边距离、地铁口和房价标签", async ({ app: p }) => {
  await p.goto(base + "&nearby=mix.subway.bus.exit.park&near=market.1200");
  await ready(p);
  // 网络空闲时可能还在处理小区行情。两次比较都要用完成重绘的同一版地块。
  const settled = () => p.waitForFunction(() => marketCache.has("sz") && !marketBusy() &&
    lastMicroPolySig === parcelDataVersion() && directoryItems.length && distanceRules.size === 1 &&
    directoryItems.every(i => i.nearby.length === 1));
  await settled();
  const sig = () => p.evaluate(() => [rulesForLink(), directoryItems.map(i => i.name)]);
  const initial = await sig();
  const bus = p.locator('.microPoiNode[data-kind="bus"] rect').first();
  const before = Number(await bus.getAttribute("height"));
  const slider = p.locator("#scoutPoiSize");
  const toggle = p.locator("#scoutTools [data-only-symbols]");
  await p.locator("#scoutToggle").click();
  const rows = await p.locator("#scoutList").innerText();
  await slider.press("End");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(slider).toHaveAttribute("aria-valuetext", "160%");
  await expect(p.locator("#scoutList")).toHaveText(rows, { useInnerText: true });
  await p.locator("#scoutClose").click();
  await expect(p.locator(".microPoiTxt,.metroStNode")).toHaveCount(0);
  await expect.poll(async () => Number(await bus.getAttribute("height")) / before).toBeCloseTo(1.6, 3);
  await expect(p.locator('.microPoiNode[data-kind="subway"]').first()).toHaveAttribute("aria-label", /地铁/);
  await expect(p.locator('.microPoiNode[data-kind="exit"]').first()).toBeVisible();
  await expect(p.locator(".compLabelNode").first()).toBeVisible();
  await settled();
  expect(await sig()).toEqual(initial);
  await p.reload();
  await ready(p);
  await expect(p.locator(".microPoiTxt,.metroStNode")).toHaveCount(0);
  await p.locator("#toggleLabelPanel").click();
  const labelToggle = p.locator("#labelPopover [data-only-symbols]");
  await expect(labelToggle).toHaveAttribute("aria-pressed", "true");
  await expect(p.locator("#labelPoiSize")).toHaveValue("160");
  await p.locator("#labelPoiSize").press("Home");
  await expect(slider).toHaveValue("80");
  await p.locator("#resetLabelCfg").click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(slider).toHaveValue("100");
  await expect(p.locator(".microPoiTxt").first()).toBeVisible();
  await p.locator("#toggleLabelPanel").click();
  await p.setViewportSize({ width: 390, height: 844 });
  await ready(p);
  await expect(p.locator(".compLabelNode").first()).toBeVisible();
  await p.locator("#scoutToggle").click();
  await expect(slider).toBeVisible();
  expect(await p.locator("#scoutTools").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test("周边图例能分享具体类别，恢复时不覆盖本机标注设置，分类和筛选独立", async ({ app: p }) => {
  await p.goto(base + "&nearby=transit&near=market.1200&owner=private");
  await ready(p);
  const rail = p.locator('#scoutKey button[data-symbol="subway"]');
  await expect(rail).toBeVisible();
  await rail.click();
  await expect(rail).toHaveAttribute("aria-pressed", "true");
  await expect(p.locator("#scoutLabel")).toContainText("地铁");
  await p.locator("#scoutToggle").click();
  await p.locator("#shareViewport").click();
  await expect(p.locator("#viewShareRules")).toContainText("周边 · 地铁");
  const share = new URL(await p.locator("#viewShareUrl").inputValue());
  expect(share.searchParams.get("nearby")).toBe("transit.subway");
  expect(share.searchParams.get("near")).toBe("market.1200");
  expect(share.searchParams.has("owner")).toBe(false);
  const local = JSON.stringify({ visible: false, visPoi: false });
  await p.evaluate(value => localStorage.setItem("atlas-label-cfg-v1", value), local);
  await p.goto(share.href);
  await ready(p);
  await expect(p.locator('#microPoiLayer [data-kind="subway"]').first()).toBeVisible();
  expect(await p.locator('#microPoiLayer [data-kind="bus"]').count()).toBe(0);
  expect(await p.evaluate(() => [scoutGroup, scoutKind, rulesForLink(), labelsVisible, labelCfg.visPoi]))
    .toEqual(["transit", "subway", "market.1200", true, true]);
  expect(await p.evaluate(() => localStorage.getItem("atlas-label-cfg-v1"))).toBe(local);
  await p.goto(base + "&nearby=transit.market");
  await ready(p);
  expect(await p.evaluate(() => [scoutGroup, scoutKind, labelsVisible])).toEqual(["all", "", false]);
  await p.goto(base + "&nearby=environment.railway");
  await ready(p);
  expect(await p.evaluate(() => [scoutKind, layerPrefs.lines])).toEqual(["railway", true]);
  await p.goto(base + "&nearby=transit.bus&coverage=pairs");
  await ready(p);
  await expect(p.locator("#coverageLegend")).toBeVisible();
  expect(await p.evaluate(() => scoutKind)).toBe("");
});

test("稳定度可持久化，锁定分档随分享链接恢复，异常参数不能进入地图", async ({ app: p }) => {
  const stops = () => p.evaluate(() => activeColorConfig().breaks.slice(1, 8));
  await p.goto(base + "&cuts=0,1,2,3,4,3,7&metric=resale&near=market.500~market.-300&other=foo");
  await ready(p);
  expect(await p.evaluate(() => [colorScaleMode, rulesForLink()])).toEqual(["auto", ""]);
  await p.locator("#legendToggle").click();
  await expect(p.locator("#scaleStability")).toHaveValue("60");
  await p.locator("#scaleStability").press("Home");
  await expect(p.locator("#stabilityHint")).toContainText("无缓冲");
  await p.locator("#scaleStability").press("End");
  await expect(p.locator("#scaleStabilityValue")).toHaveText("100%");
  await p.locator("#lockScale").click();
  const saved = await stops();
  await expect(p.locator("#lockScale")).toHaveAttribute("aria-pressed", "true");
  await p.locator("#legendToggle").click();
  await p.locator("#map").press("ArrowRight");
  await p.locator(".localEntry").first().click();
  await p.locator("#dossierShareBtn").click();
  const params = new URL(p.url()).searchParams;
  expect(params.has("other")).toBe(false);
  expect(params.get("cuts").split(",").map(Number)).toEqual(saved);
  await p.reload();
  await ready(p);
  expect(await stops()).toEqual(saved);
  await expect(p.locator("#scaleStability")).toHaveValue("100");
  await expect(p.locator("#lockScale")).toHaveAttribute("aria-pressed", "true");
  await p.locator('.metricTab[data-metric="newPrice"]').click();
  await expect(p.locator("#lockScale")).toHaveAttribute("aria-pressed", "false");
});


test("用地范围离小区很近但标记在远处，仍可筛选并查看定位依据", async ({ app: p }) => {
  const x = 11391880, y = 2249630;
  const box = [x-10000, y-10000, x+10000, y+10000];
  await p.route("**/data/osm/index.json", r => r.fulfill({ json: {
    schema: 2, nameGroups: 1, tiles: [[...box, 1, 1]], context: [[...box, 0, 0, 1]], lines: [],
  } }));
  await p.route("**/data/osm/tile-0.json", r => r.fulfill({ json: {
    res: [[103, "湖畔示例住宅", x, y, [x-40, y-40, 80, 0, 0, 80, -80, 0]]],
    pois: [[x+2670, y, "park", "大型示例公园", "w610"]],
  } }));
  await p.route("**/data/osm/land-0.json", r => r.fulfill({ json: {
    land: [], building: [], shade: [[610, "park", x+2670, y, [x+145, y-850, 5200, 0, 0, 1700, -5200, 0]]],
  } }));
  await p.goto(base + "&near=park.200");
  await ready(p);
  const home = p.locator(".localEntry").filter({ hasText: "湖畔示例住宅" });
  await expect(home).toBeVisible();
  await expect(home).toContainText(/公园与花园 1[4-5]\d m/);
  await home.click();
  const group = p.locator(".livingDetail").filter({ hasText: "大型示例公园" }).first();
  await expect(group.locator('summary i[data-kind="park"]')).toBeVisible();
  await group.locator("summary").click();
  await expect(group.locator("button").first()).toContainText("用地范围");
  await group.locator("button").first().click();
  await expect(p.locator("#featureSummary")).toContainText("最近点");
  await expect(p.locator("#featureSource")).toHaveAttribute("href", "https://www.openstreetmap.org/way/610");
});

test("小区周边沿用分类图标，保留不同类型的最近设施和键盘焦点", async ({ app: p }) => {
  const x = 11391880, y = 2249630;
  const box = [x-10000, y-10000, x+10000, y+10000];
  const pois = [
    ...Array.from({ length: 7 }, (_, i) => [x + 20 + 20*i, y, "shop", "商店 " + (i+1), "n" + (500+i)]),
    [x+480, y, "market", "生鲜菜场", "n790"],
    [x+90, y, "hospital", "南山示例医院海滨住院部南门", "n711"],
    [x+210, y, "bus", "中心站", "n791"], [x+160, y, "exit", "北口", "n792"],
    [x+12, y, "subway", "市民示例中心", "n793"],
  ];
  await p.route("**/data/osm/index.json", r => r.fulfill({ json: {
    schema: 2, nameGroups: 1, tiles: [[...box, 1, pois.length]], context: [], lines: [],
  } }));
  await p.route("**/data/osm/tile-0.json", r => r.fulfill({ json: {
    res: [[603, "示例交通小区", x, y, [x-40, y-40, 80, 0, 0, 80, -80, 0]]], pois,
  } }));
  await p.goto(base);
  await ready(p);
  await p.locator(".localEntry").filter({ hasText: "示例交通小区" }).click();
  const living = p.locator("#focusedCommunity .livingBox").first();
  for (const [kind, name] of [["bus", "公交"], ["subway", "地铁"], ["exit", "地铁口"]]) {
    const summary = living.locator(`summary:has([data-kind="${kind}"])`);
    await expect(summary.locator("b")).toHaveText(name);
    await expect(summary.locator("svg")).toBeVisible();
  }
  const hospital = living.locator(".livingDetail").filter({ hasText: "南山示例医院海滨住院部南门" });
  await p.setViewportSize({ width: 320, height: 720 });
  await hospital.locator("summary").click();
  for (const cell of ["summary span", "button span"]) {
    const value = hospital.locator(cell).first();
    await expect(value).toBeVisible();
    await expect(value).toContainText("住院部南门");
    expect(await value.evaluate(el => el.clientWidth > 0 && el.scrollWidth <= el.clientWidth &&
      el.scrollHeight <= el.clientHeight && el.clientHeight > parseFloat(getComputedStyle(el).lineHeight))).toBe(true);
  }
  await p.setViewportSize({ width: 1440, height: 900 });
  const group = living.locator('[data-section="shop"]');
  await group.locator("summary").click();
  await expect(group.locator("button")).toHaveCount(6);
  const action = group.getByRole("button", { name: /生鲜菜场/ });
  await action.focus();
  await p.evaluate(() => refreshLivingSites());
  await expect(action).toBeFocused();
  // Simulate two same-name facilities trading places after a new shard.
  await action.evaluate(el => { el.dataset.site = "market|n789"; });
  await action.click();
  await expect(p.locator("#featureInfo")).toBeHidden();
  await expect(group.locator("summary")).toBeFocused();
  await action.click();
  await expect(p.locator("#featureSource")).toHaveAttribute("href", "https://www.openstreetmap.org/node/790");
});

test("公园数据未返回就改变筛选条件时，复用同一次请求并按最新条件测距", async ({ app: p }) => {
  const x = 11391880, y = 2249630;
  const box = [x-10000, y-10000, x+10000, y+10000];
  let requests = 0, release;
  const gate = new Promise(resolve => { release = resolve; });
  await p.route("**/data/osm/index.json", r => r.fulfill({ json: {
    schema: 2, nameGroups: 1, tiles: [[...box, 1, 0]], context: [[...box, 0, 0, 1]], lines: [],
  } }));
  await p.route("**/data/osm/tile-0.json", r => r.fulfill({ json: {
    res: [[602, "邻园测试小区", x, y, [x-40, y-40, 80, 0, 0, 80, -80, 0]]], pois: [],
  } }));
  await p.route("**/data/osm/land-0.json", async r => {
    requests++;
    await gate;
    return r.fulfill({ json: {
      land: [], building: [], shade: [[610, "park", x+900, y, [x+145, y-420, 1500, 0, 0, 840, -1500, 0]]],
    } });
  });
  await p.goto(base);
  const home = p.locator(".localEntry").filter({ hasText: "邻园测试小区" });
  try {
    await expect(home).toBeVisible({ timeout: 15000 });
    await p.waitForFunction(() => !!contextView.pending && !osmLoading && !loadingDetailSources.size);
    await p.locator("#scoutToggle").click();
    await p.locator('[data-group="nature"]').click();
    await p.selectOption("#scoutKind", "park");
    await p.selectOption("#distanceRadius", "200");
    const before = await p.evaluate(() => osmViewRequest);
    await p.locator("#distanceAdd").click();
    await p.waitForFunction(n => osmViewRequest > n && !!contextView.pending && !osmLoading && distanceRules.has("park"), before);
    await expect(home).toHaveCount(0);
  } finally {
    release();
  }
  await expect(home).toBeVisible({ timeout: 5000 });
  await expect(home).toContainText(/公园与花园 1[4-5]\d m/);
  expect(await p.evaluate(() => contextView.ranged)).toBe(true);
  expect(requests).toBe(1);
});
