/* globals focusLonLat, homeComparisons, compareIds, directoryItems, activeId, placeById,
  setCommuteMode, setCommuteAnchorLonLat, document, lastTileSet, osmLoading, streetPlatesCache */
const { test, expect } = require("./fixture");
const fs = require("node:fs");

async function openHome(p, city) {
  const entry = p.locator(".localEntry").first();
  await expect.poll(() => p.evaluate(name => directoryItems[0]?.dist?.city, city), { timeout: 18000 }).toBe(city);
  await expect(entry).toBeVisible();
  const name = await entry.locator("span").first().textContent();
  await entry.click();
  await expect(p.locator("#focusedCommunity")).toContainText(name);
  await p.locator("#toggleHomeCompare").click();
  await expect(p.locator("#toggleHomeCompare")).toHaveAttribute("aria-pressed", "true");
  return name;
}

test("跨城比较只使用各自周边，切换对比类型和导出不携带个人通勤信息", async ({ app: p }) => {
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto("/?lng=113.9238&lat=22.4937&z=1050");
  await p.waitForFunction(() => streetPlatesCache && lastTileSet && !osmLoading);
  await p.waitForLoadState("networkidle");
  const first = await openHome(p, "深圳市");
  await p.click("#dossierCmpBtn");
  await p.click("#backToResults");
  await p.evaluate(() => focusLonLat(113.359, 23.133, 1050, false));
  await p.waitForFunction(() => directoryItems[0]?.dist?.city === "广州市" && !osmLoading);
  await p.waitForLoadState("networkidle");
  const second = await openHome(p, "广州市");
  await expect.poll(() => p.evaluate(() => [...homeComparisons.values()].map(h => h.status)),
    { timeout: 18000 }).toEqual(["已加载", "已加载"]);
  await p.evaluate(() => {
    setCommuteMode(true);
    setCommuteAnchorLonLat(113.353214, 23.134567, "我的私人地点");
    setCommuteMode(false);
  });
  await p.locator("#toggleCompareSheet").click();
  const table = p.locator(".homeCompareTable");
  await expect(table).toContainText(first);
  await expect(table).toContainText(second);
  await expect(table).toContainText("90㎡ 月租");
  const stations = await p.evaluate(() => [...homeComparisons.values()].map(h => h.places.exit));
  expect(stations.every(st => st?.dist < 2000)).toBe(true);
  expect(stations[0].name).not.toBe(stations[1].name);
  await p.evaluate(() => setCommuteMode(true));
  await expect(table).toContainText("距通勤起点");
  const download = p.waitForEvent("download");
  await p.locator('[data-home-action="csv"]').click();
  const text = fs.readFileSync(await (await download).path(), "utf8");
  for (const name of [first, second, "地铁口", "环境核实", "OpenStreetMap"]) expect(text).toContain(name);
  expect(text).not.toMatch(/我的私人地点|通勤起点|113\.353214|23\.134567/);
  await p.evaluate(() => setCommuteMode(false));
  await expect(table).not.toContainText("距通勤起点");
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await p.click("#compareSwitch");
  await expect(p.locator("#compareSheet .cmpTable")).toBeVisible();
  await p.click("#compareSwitch");
  await p.locator('[data-home-action="locate-0"]').click();
  await expect(p.locator("#focusedCommunity")).toContainText(first, { timeout: 20000 });
  await expect(p.locator("#toggleHomeCompare")).toHaveAttribute("aria-pressed", "true");
  expect(await p.evaluate(() => placeById.get(activeId).city)).toBe("深圳市");
  await p.click("#clearCompare");
  expect(await p.evaluate(() => [homeComparisons.size, compareIds.length])).toEqual([0, 1]);
  await p.click("#clearCompare");
  await expect(p.locator("#compareDock")).toBeHidden();
});


test.describe("无公开报价的地点", () => {
  test.use({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true });

  test("触屏自选位置，重选和编辑只改本页对比，导出不含坐标", async ({ app: p }) => {
    await p.goto("/?lng=113.9238&lat=22.4937&z=1050");
    await p.waitForFunction(() => streetPlatesCache && lastTileSet && !osmLoading);
    await p.locator("#pickSite").tap();
    const map = await p.locator("#map").boundingBox();
    const target = await p.locator("#pickTarget").boundingBox();
    expect(Math.abs(target.x + target.width / 2 - map.x - map.width / 2)).toBeLessThan(2);
    expect(Math.abs(target.y + target.height / 2 - map.y - map.height / 2)).toBeLessThan(2);
    await p.touchscreen.tap(map.x + map.width * .68, map.y + map.height * .46);
    await expect(p.locator("#siteEditor")).toBeVisible();
    await p.fill("#siteName", "=看房点<样本>");
    await p.fill("#sitePrice", "30500");
    await p.fill("#siteRent", "3980");
    await p.click("#siteRepick");
    await p.click("#pickCenter");
    await expect(p.locator("#siteName")).toHaveValue("=看房点<样本>");
    await p.click("#siteSave");
    const table = p.locator(".homeCompareTable");
    await expect(table).toContainText("=看房点<样本>");
    await expect(table).toContainText("自填单价");
    await expect(table).toContainText("30,500");
    await expect(table).toContainText("¥3,980");
    await expect.poll(() => p.evaluate(() => homeComparisons.get("manual:1")?.status), { timeout: 20000 }).toBe("已加载");
    const [lng, lat, dist] = await p.evaluate(() => {
      const h = homeComparisons.get("manual:1");
      return [h.lon, h.lat, h.places.exit?.dist];
    });
    expect(lng).toBeCloseTo(113.9238, 4);
    expect(lat).toBeCloseTo(22.4937, 4);
    expect(dist).toBeLessThan(2000);
    const download = p.waitForEvent("download");
    await p.locator('[data-home-action="csv"]').click();
    const csv = fs.readFileSync(await (await download).path(), "utf8");
    expect(csv).toContain("'=看房点<样本>");
    expect(csv).not.toMatch(/113\.923|22\.493/);
    await p.click('[data-home-action="edit-0"]');
    await p.fill("#siteName", "不保存");
    await p.keyboard.press("Escape");
    await expect(table).toContainText("=看房点<样本>");
    await p.click('[data-home-action="edit-0"]');
    await p.fill("#siteName", "无报价位置");
    await p.fill("#sitePrice", "");
    await p.fill("#siteRent", "");
    await p.click("#siteSave");
    await expect(table).toContainText("未填单价");
    await expect(table).not.toContainText("30,500");
    await expect(p.locator("#siteMarkerLayer > g")).toHaveCount(1);
    await p.click('[data-home-action="locate-0"]');
    await expect(table).not.toBeVisible();
    await p.click("#clearCompare");
    await expect(p.locator("#siteMarkerLayer > g")).toHaveCount(0);
    await p.click("#pickSite");
    await p.keyboard.press("Escape");
    await expect(p.locator("#pickToolbar")).toBeHidden();
  });
});
