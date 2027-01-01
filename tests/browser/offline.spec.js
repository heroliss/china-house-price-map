/* globals document, state, nearbyHomesHtml, visibleParcels, communityKey, streetPlaces, metroNetworkCache,
  microCellCache, ensureMetroLoaded, queryNearbyLivingCircle, getDistrictSubItems, getDistrictGeoCache,
  computeStreetSeedsForDistrict, resolveStreetZoneAtContentPt, pointInRings2D, places, focusLonLat,
  renderedCompoundsByKey, selectedMicroCompound, osmLoading, streetPlatesCache,
  marketPending, marketCache, cityShardLoading, directoryItems */
const { test, expect } = require("./fixture");

test("公开站点的真实地块、颜色、样本去重与地块分享", async ({ app: p }) => {
  const files = [];
  p.on("request", request => files.push(new URL(request.url()).pathname));
  await p.goto("/");
  expect(files.some(url => /^\/data\/(?:osm|home-markets)\//.test(url))).toBe(false);
  await p.locator("#parcelDemo").click();
  await expect(p.locator("#localDirectory")).toBeVisible({ timeout: 25000 });
  await expect.poll(() => p.evaluate(() => visibleParcels().compounds.filter(c => c.isMatched).length),
    { timeout: 25000 }).toBeGreaterThan(0);
  await p.waitForFunction(() => marketCache.has("sz") && !marketPending.size && !cityShardLoading.size &&
    directoryItems.some(t => !t.estimated && !t.pin));
  const stats = await p.evaluate(() => {
    const { compounds, pins } = visibleParcels();
    const marketIds = compounds.filter(c => c.market?.ids && c.isMatched).map(c => c.market.ids[0]);
    const sampleIds = [...compounds.filter(c => c.matchedItem).map(c => communityKey(c.matchedItem)),
      ...pins.map(pin => pin.key)];
    return {
      total: compounds.length,
      keyed: marketIds.length,
      withoutId: compounds.filter(c => !!c.market && !c.market.ids).every(c =>
        !!c.market.rentEstimate && !c.market.deal && !c.market.contract && !c.market.centanet && !c.market.ask && !c.market.rent && !c.market.layouts),
      fills: new Set(compounds.map(c => c._node.getAttribute("fill"))).size,
      distinct: sampleIds.length === new Set(sampleIds).size && marketIds.length === new Set(marketIds).size,
      sample: directoryItems.findIndex(t => !t.estimated && !t.pin),
      label: document.querySelector("#scaleBadge").textContent,
      nodes: renderedCompoundsByKey.size,
    };
  });
  expect(stats.total).toBeGreaterThan(70);
  expect(stats.distinct).toBe(true);
  expect(stats.keyed).toBeGreaterThan(0);
  expect(stats.withoutId).toBe(true);
  expect(stats.fills).toBeGreaterThanOrEqual(6);
  expect(stats.label).toContain("≈ 估算");
  expect(stats.nodes).toBeLessThan(stats.total * 3);
  const row = p.locator(".localEntry").nth(stats.sample);
  const label = await row.locator("small").innerText();
  const basis = label.startsWith("成交") ? "成交样本" : /^挂牌 \d/.test(label) ? "在售挂牌" : "平台样本";
  await row.click();
  await expect(p.locator("#focusedCommunity")).toContainText(basis);
  const home = await p.evaluate(() => [selectedMicroCompound.osmId, selectedMicroCompound.name,
    selectedMicroCompound.priceSource, selectedMicroCompound.unitPrice]);
  await p.locator("#dossierShareBtn").click();
  await expect(p).toHaveURL(new RegExp("osm=" + home[0]));
  await p.reload();
  await expect(p.locator("#focusedCommunity")).toContainText(home[1], { timeout: 25000 });
  await expect(p.locator("#focusedCommunity")).toContainText(basis, { timeout: 25000 });
  await expect.poll(() => p.evaluate(() => [selectedMicroCompound.priceSource, selectedMicroCompound.unitPrice]))
    .toEqual(home.slice(2));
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

test("地铁浅底黑字、深底白字，车站、提示和搜索使用相同配色", async ({ app: p }) => {
  // Hold one nearby parcel back until the pointer is already over the station.
  const pts = [[113.9238, 22.4937], [113.931, 22.502]];
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await p.route("**/data/osm/index.json", r => r.fulfill({ json: {
    schema: 1, nameGroups: 1, tiles: [[11380000, 2240000, 11400000, 2260000, 1, 0]],
  } }));
  await p.route("**/data/osm/tile-0.json", async r => {
    await gate;
    await r.fulfill({ json: { res: [[5001, "测试花园", 11392300, 2249120, 250, 0, 0, 200, -250, 0]], pois: [] } });
  });
  await p.route("**/data/china_metro.json", r => r.fulfill({ json: {
    cities: [{ c: "深圳", ad: "4403", bbox: [113.90, 22.47, 113.98, 22.52],
      lines: [{ n: "甲线", b: "甲", cl: "#ffe37d", pts }, { n: "乙线", b: "乙", cl: "#163A6A", pts }],
      stations: [{ n: "双线广场", p: pts[0], ls: [0, 1], hub: 1 }] }],
  } }));
  await p.goto("/?lng=113.9238&lat=22.4937&z=940");
  const badge = p.locator(".metroBadgeTxt");
  await expect(badge).toHaveCount(2, { timeout: 15000 });
  const dark = "rgb(0, 0, 0)", light = "rgb(255, 255, 255)";
  await expect(badge.first()).toHaveCSS("fill", dark);
  await expect(badge.last()).toHaveCSS("fill", light);
  await p.locator(".metroStNode").first().hover();
  await expect(p.locator(".metroLineChip").first()).toHaveCSS("color", dark);
  await expect(p.locator(".metroLineChip").last()).toHaveCSS("color", light);
  await expect(p.locator("#tooltip")).not.toContainText("测试花园");
  release();
  await expect(p.locator("#tooltip")).toContainText("测试花园", { timeout: 12000 });
  await expect(p.locator("#tooltip .tipRow").filter({ hasText: "测试花园" })).toContainText("≈");
  await p.locator("#toggleDisplay").click();
  await p.locator("#showEstimates").uncheck();
  await p.keyboard.press("Escape");
  await p.locator(".metroStNode").first().hover();
  await expect(p.locator("#tooltip")).toContainText("双线广场");
  await expect(p.locator("#tooltip")).not.toContainText("测试花园");
  await p.locator("#search").fill("双线广场");
  const found = p.locator(".metroHitRow .metroLineChip");
  await expect(found).toHaveCSS("color", dark);
  await expect(found).toHaveCSS("background-color", "rgb(255, 227, 125)");
});

test("地铁与配套提示按直线距离合并和排序小区，标出估算，不列出超出 1.2 km 的小区", async ({ app: p }) => {
  await p.goto("/");
  const html = await p.evaluate(() => {
    const pins = [
      { name: "越界样本", lng: 114, lat: 22.012, price: 20000 },
      { name: "三号院", lng: 114, lat: 22.006, price: 31000 },
      { name: "二号院", lng: 114, lat: 22.004, price: 30000 },
      { name: "四号院", lng: 114, lat: 22.008, price: 29000 },
    ];
    const compounds = [
      { name: "一号院", center: [114, 22.009], unitPrice: 35000, isMatched: false },
      { name: "一号院", center: [114, 22.001], unitPrice: 37000, isMatched: false },
      { name: "缺价", center: [114, 22], unitPrice: null, isMatched: false },
    ];
    return [nearbyHomesHtml(114, 22, { pins, compounds }), nearbyHomesHtml(114, 22, { pins: pins.slice(0, 1), compounds: [] })];
  });
  expect(html[0]).toMatch(/一号院 · 111 m.*≈3\.70?万.*二号院.*三号院/);
  expect(html[0]).not.toMatch(/四号院|缺价|越界样本/);
  expect(html[0].match(/一号院/g)).toHaveLength(1);
  expect(html[1]).toBe("");
});

test("道路底图断网恢复无底图设置，迟到的瓦片不会覆盖新风格或重新打开底图", async ({ app: p }) => {
  const toggle = p.locator("#toggleTiles");
  const images = p.locator(".tileBuffer.active .tileImage");
  const seen = [];
  let offline = true, release;
  const gate = new Promise(resolve => { release = resolve; });
  await p.route(/^https:\/\/(?:rt\d\.map\.gtimg\.com|webrd0\d\.is\.autonavi\.com)\//, async route => {
    if (offline) return route.abort();
    const url = route.request().url();
    seen.push(url);
    if (url.includes("autonavi")) await gate;
    await route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#acdfca"/></svg>',
    });
  });
  await p.setViewportSize({ width: 1230, height: 800 });
  await p.goto("/?lng=113.9238&lat=22.4937&z=1050");
  await expect(p.locator("#localDirectory")).toBeVisible({ timeout: 20000 });
  await toggle.click();
  await expect(p.locator(".toast")).toContainText("道路底图未能加载", { timeout: 12000 });
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(p.locator("#overlayOpacity")).toHaveValue("88");
  await expect(p.locator(".tileImage")).toHaveCount(0);

  offline = false;
  await toggle.click();
  await expect(images.first()).toBeAttached();
  await expect(p.locator("#overlayOpacity")).toHaveValue("30");
  expect(await images.count()).toBeLessThanOrEqual(50);
  expect(new Set(seen).size).toBe(seen.length);
  await p.locator("#toggleDisplay").click();
  try {
    await p.locator("#tileStyleAmap").click();
    await expect.poll(() => seen.some(url => url.includes("autonavi"))).toBe(true);
    await p.locator("#tileStyleClean").click();
    await expect(images.first()).toHaveAttribute("href", /gtimg/);
  } finally {
    release();
  }
  await p.keyboard.press("Escape");
  await expect(p.locator("#tileAttribution")).toContainText("腾讯");
  await expect(p.locator('.tileImage[href*="autonavi"]')).toHaveCount(0);
  await toggle.click();
  await expect(p.locator(".tileImage")).toHaveCount(0);
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
});
