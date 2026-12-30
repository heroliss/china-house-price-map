/* globals document, state, visibleParcels, communityKey, streetPlaces, metroNetworkCache,
  microCellCache, ensureMetroLoaded, queryNearbyLivingCircle, getDistrictSubItems, getDistrictGeoCache,
  computeStreetSeedsForDistrict, resolveStreetZoneAtContentPt, pointInRings2D, places, focusLonLat,
  renderedCompoundsByKey, selectedMicroCompound, osmLoading, streetPlatesCache */
const { test, expect } = require("./fixture");

test("公开站点的真实地块、颜色、样本去重与地块分享", async ({ app: p }) => {
  const files = [];
  p.on("request", request => files.push(new URL(request.url()).pathname));
  await p.goto("/");
  expect(files.some(url => url.startsWith("/data/osm/"))).toBe(false);
  await p.locator("#parcelDemo").click();
  await expect(p.locator("#localDirectory")).toBeVisible({ timeout: 25000 });
  await expect.poll(() => p.evaluate(() => visibleParcels().compounds.filter(c => c.isMatched).length),
    { timeout: 25000 }).toBeGreaterThan(0);
  const stats = await p.evaluate(() => {
    const { compounds, pins } = visibleParcels();
    const sampleIds = [...compounds.filter(c => c.matchedItem).map(c => communityKey(c.matchedItem)),
      ...pins.map(pin => pin.key)];
    return {
      total: compounds.length,
      fills: new Set(compounds.map(c => c._node.getAttribute("fill"))).size,
      distinct: sampleIds.length === new Set(sampleIds).size,
      label: document.querySelector("#scaleBadge").textContent,
      nodes: renderedCompoundsByKey.size,
    };
  });
  expect(stats.total).toBeGreaterThan(70);
  expect(stats.distinct).toBe(true);
  expect(stats.fills).toBeGreaterThanOrEqual(6);
  expect(stats.label).toContain("≈ 估算");
  expect(stats.nodes).toBeLessThan(stats.total * 3);
  await p.locator(".localEntry").first().click();
  await expect(p.locator("#focusedCommunity")).toContainText("挂牌样本");
  const home = await p.evaluate(() => [selectedMicroCompound.osmId, selectedMicroCompound.name]);
  await p.locator("#dossierShareBtn").click();
  await expect(p).toHaveURL(new RegExp("osm=" + home[0]));
  await p.reload();
  await expect(p.locator("#focusedCommunity")).toContainText(home[1], { timeout: 25000 });
  await expect(p.locator("#focusedCommunity")).toContainText("挂牌样本", { timeout: 25000 });
  expect(await p.evaluate(() => selectedMicroCompound.osmId)).toBe(home[0]);
  expect(files.filter(url => url.includes("/tile-")).length).toBeGreaterThan(0);
});

test("按缩放分层显示，板块须有区内坐标，空白处不继承最近板块", async ({ app: p }) => {
  await p.goto("/?lng=113.95&lat=22.56&z=31");
  await p.waitForFunction(() => state.scale === 31 && places.some(r => r.sk === "深圳|南山"));
  await expect(p.locator(".metroStNode, .plateNode, .resCompound, .streetZone, .metroStDot")).toHaveCount(0);
  await p.evaluate(() => focusLonLat(113.95, 22.56, 80, false));
  await p.waitForFunction(() => streetPlatesCache && streetPlaces && metroNetworkCache && document.querySelector(".plateNode"));
  await expect(p.locator(".resCompound")).toHaveCount(0);
  expect(await p.locator(".metroStNode").count()).toBeLessThan(14);
  const result = await p.evaluate(() => {
    const r = places.find(r => r.sk === "深圳|南山");
    const info = getDistrictSubItems(r);
    const cells = computeStreetSeedsForDistrict(r, info);
    const actual = cells.filter(Boolean);
    const { rings } = getDistrictGeoCache(r);
    const positioned = actual.every(c => c.source && pointInRings2D(c.x, c.y, rings));
    const farAway = resolveStreetZoneAtContentPt(r, 0, 0);
    const empty = computeStreetSeedsForDistrict({ ...r, _streetSeeds: null },
      { ...info, items: [{ n: "完全没有坐标的板块" }] });
    return { count: actual.length, positioned, farAway, empty };
  });
  expect(result.count).toBeGreaterThanOrEqual(4);
  expect(result.positioned).toBe(true);
  expect(result.farAway).toBeNull();
  expect(result.empty).toEqual([null]);
});

test("周边只取半径内最近的同名设施，不共用街道两端的距离", async ({ app: p }) => {
  await p.goto("/");
  await p.route("**/data/china_metro.json", r => r.fulfill({ json: {
    cities: [{ bbox: [114, 22.009, 115, 23], lines: [{ b: "3" }], stations: [
      { n: "近站", p: [114, 22.009], ls: [0] }, { n: "远站", p: [114, 22.012], ls: [0] },
    ] }],
  } }));
  const [nearby, other, large] = await p.evaluate(async () => {
    await ensureMetroLoaded();
    microCellCache.clear();
    microCellCache.set("sample", { pois: [
      { name: "甲学校", kind: "school", lon: 114, lat: 22.006 },
      { name: "甲学校", kind: "school", lon: 114, lat: 22.002 },
      { name: "乙站", kind: "rail", lon: 114, lat: 22.012 },
      { name: "非法分组", kind: "constructor", lon: 114, lat: 22 },
    ] });
    return [queryNearbyLivingCircle(114, 22), queryNearbyLivingCircle(114, 22.0008), queryNearbyLivingCircle(114, 22, 2)];
  });
  expect(nearby.school).toHaveLength(1);
  expect(nearby.school[0].distM).toBe(222);
  expect(other.school[0].distM).toBe(133);
  expect(nearby.subway.map(p => p.name)).toEqual(["近站"]);
  expect(large.subway).toHaveLength(3);
});

test.describe("触屏", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test("小区示例回到地图，触摸点选名称打开详情", async ({ app: p }) => {
    await p.goto("/");
    await p.locator("#parcelDemo").tap();
    await p.waitForFunction(() => state.scale >= 1000 && !osmLoading && document.querySelector(".compLabelNode"));
    await expect(p.locator("#map")).toBeInViewport({ ratio: .85 });
    await p.locator(".compLabelNode").first().tap();
    await expect(p.locator("#focusedCommunity")).toBeInViewport();
    await p.locator("#jumpToDetails").tap();
    await expect(p.locator("#jumpToMap")).toBeInViewport();
    await p.locator("#jumpToMap").tap();
    await expect(p.locator("#map")).toBeInViewport({ ratio: .85 });
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
