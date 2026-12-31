/* globals directoryItems, lastTileSet, osmLoading, osmUnavailable, contextView, lineView, loadingDetailSources,
  distanceRules, rulesForLink, commuteAnchor, inspectedFeature, activeColorConfig, colorScaleMode, getComputedStyle, activeId, svgToLonLat, svgToContent, svgCenterPoint */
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
  await expect(p.locator(".coverageGrid span:visible")).toHaveCount(5);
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
  await group.locator("summary").click();
  await expect(group).toContainText("用地范围");
  await group.locator("button").first().click();
  await expect(p.locator("#featureSummary")).toContainText("最近点");
  await expect(p.locator("#featureSource")).toHaveAttribute("href", "https://www.openstreetmap.org/way/610");
});
