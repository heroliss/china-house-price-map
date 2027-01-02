/* globals visibleCommunityPins, visibleParcels, refreshAllMapLabelsOnly, cityShardCache, renderedCompoundsByKey, state, document, getComputedStyle, placeById, activeId, inspectCommunityItem, selectedCommunityDetail, selectedMicroCompound */
const { test, expect } = require("./fixture");
const fs = require("node:fs");

const locationUrl = "/?lng=113.9238&lat=22.4937&z=1050";

async function mockDistrict(p) {
  const res = [], names = [];
  // Synthetic WGS84 rectangles avoid coupling these tests to changes in OSM coverage.
  for (let i = 0; i < 20; i++) {
    const x = 11391880 + (i % 5 - 2) * 520;
    const y = 2249630 + (Math.floor(i / 5) - 1.5) * 460;
    // 香蜜湖豪庭 has a listing in Futian. A shape in Nanshan must not inherit it.
    const name = ["天骄华庭", "曦湾天馥", "香蜜湖豪庭"][i] || "测试花园" + i;
    const id = 50100 + i;
    res.push([id, name, x - 158, y - 110, 316, 0, 0, 220, -316, 0]);
    names.push([x, y, name, id]);
  }
  const dated = "2026-12-27T20:00:00.000Z";
  const plates = {
    sz_list_87_345: [
      { c: "sz", id: "301", n: "天骄华庭", p: 99301 }, { c: "sz", id: "302", n: "曦湾天馥", p: 83902 },
    ],
    sz_list_85_2086: [{ c: "sz", id: "303", n: "香蜜湖豪庭", p: 92903 }],
  };
  await p.route("**/data/communities/sz.json", r => r.fulfill({ json: {
    code: "sz", city: "深圳", updatedAt: dated, plates, details: {},
    dates: Object.fromEntries(Object.keys(plates).map(slug => [slug, dated])),
  } }));
  let queries = 0;
  await p.route("**/data/osm/index.json", async r => {
    // Delay the reload beyond the viewport debounce to exercise both requests.
    if (++queries > 1) await new Promise(resolve => setTimeout(resolve, 650));
    await r.fulfill({ json: {
    schema: 1, tiles: [[11380000, 2240000, 11400000, 2260000, res.length, 1]], nameGroups: 1,
    } });
  });
  await p.route("**/data/osm/names-0.json", r => r.fulfill({ json: names }));
  await p.route("**/data/osm/tile-0.json", r => r.fulfill({ json: { res, pois: [[11391880, 2249630, "school", "测试学校"]] } }));
}

test("地块填色和标注可独立操作，切换色阶不重建轮廓，筛选只留有样本的小区", async ({ app: p }) => {
  await mockDistrict(p);
  await p.goto(locationUrl);
  const comp = p.locator("path.resCompound");
  await expect(comp).toHaveCount(20, { timeout: 15000 });
  await expect(p.locator("path.resCompound.matched")).toHaveCount(2, { timeout: 15000 });
  await expect(p.locator('path.resCompound[data-compkey="osm:50102"]')).not.toHaveClass(/matched/);
  await expect(p.locator("#localDirectory")).toBeVisible();
  await p.emulateMedia({ reducedMotion: "no-preference" });
  const first = await comp.first().elementHandle();
  await p.locator("#toggleDisplay").click();
  for (const [key, opacity] of [["End", 1], ["Home", 0]]) {
    await p.locator("#compoundOpacity").press(key);
    expect(await first.evaluate(el => Number(getComputedStyle(el).fillOpacity))).toBe(opacity);
  }
  await p.locator("[data-fill-mode=smooth]").click();
  await expect.poll(() => first.getAttribute("fill")).toMatch(/^rgb/);
  await p.locator("[data-fill-mode=steps]").click();
  await expect.poll(() => first.getAttribute("fill")).toMatch(/^#/);
  expect(await first.evaluate(el => el.isConnected)).toBe(true);
  await p.locator("#showEstimates").uncheck();
  await expect(p.locator(".resCompound:visible")).toHaveCount(2);
  await expect(p.locator(".localEntry")).toHaveCount(2);
  await p.locator("#resetLayers").click();
  await p.keyboard.press("Escape");
  await p.locator("#toggleLabelPanel").click();
  await p.locator("[data-label-content=names]").click();
  await expect(p.locator(".compLabelVal")).toHaveCount(0);
  await p.locator("[data-label-content=values]").click();
  await expect(p.locator(".compLabelVal").first()).toBeVisible();
  expect(await p.locator(".compLabelTxt").allTextContents()).toEqual(expect.arrayContaining([expect.stringMatching(/≈/)]));
  await p.locator("#resetLabelCfg").click();
  await p.keyboard.press("Escape");
  const label = p.locator(".compLabelNode:not(.matched)").first();
  const expectedName = await label.evaluate(el => renderedCompoundsByKey.get(el.dataset.compkey).name);
  await label.click();
  await expect(p.locator("#focusedCommunity")).toContainText(expectedName);
  await expect(p.locator("#focusedCommunity")).toContainText("周边估算");
  await p.locator("#backToResults").click();
  await p.locator("#directoryNext").click();
  await expect(p.locator("#directoryRange")).toContainText("7–12");
  await p.locator("#directorySort").selectOption("asc");
  const prices = await p.locator(".localEntry b").allTextContents();
  const nums = prices.map(x => Number(x.split(" ")[0].replace(/[≈,]/g, "")));
  expect(nums).toEqual([...nums].sort((a, b) => a - b));
  await p.locator("#directorySort").selectOption("samples");
  await p.locator(".localEntry").first().click();
  await expect(p.locator("#focusedCommunity")).toContainText("平台样本");
  await expect(p.locator("#focusedCommunity .localBudget")).toBeVisible();
});

test("站内名称检索支持地块直达，分享可恢复同一小区和位置", async ({ app: p }) => {
  await mockDistrict(p);
  await p.goto("/");
  await p.locator("#search").fill("深圳市测试花园11");
  await p.locator("[data-osm-way='50111'] button").click();
  await expect(p.locator("#focusedCommunity")).toContainText("测试花园11", { timeout: 15000 });
  await p.locator("#dossierShareBtn").click();
  await expect(p).toHaveURL(/osm=50111/);
  await p.reload();
  await expect(p.locator("#focusedCommunity")).toContainText("测试花园11", { timeout: 15000 });
  expect(await p.evaluate(() => [selectedMicroCompound.osmId, state.scale])).toEqual([50111, 1550]);
});

test("窄屏点中地块后用引线显示名称和价格，切换内容和返回时同步清理", async ({ app: p }) => {
  await p.setViewportSize({ width: 320, height: 568 });
  await p.goto("/?lng=113.946744&lat=22.519991&z=1050&region=深圳市%7C南山区&osm=663078275");
  const tag = p.locator('.compLabelNode.selected[data-compkey="osm:663078275"]');
  await expect(tag.locator(".priceBadge")).toHaveText("挂牌", { timeout: 15000 });
  await expect(tag.locator(".compLabelTxt")).toContainText("悦府一期");
  const value = await tag.locator(".compLabelVal").textContent();
  expect(value).toMatch(/万/);
  await expect(tag.locator(".selectedAnchor")).toBeVisible();
  expect(await tag.evaluate(el => {
    const rect = el.querySelector(".compLabelBg").getBoundingClientRect();
    const map = document.querySelector(".mapShell").getBoundingClientRect();
    if (rect.left < map.left || rect.right > map.right || rect.top < map.top || rect.bottom > map.bottom) return true;
    return [...document.querySelectorAll(".legend,.zoomTools,#scoutDock,.metroStDot,.microPoiBg,.compLabelBg")].some(other => {
      const b = other.getBoundingClientRect();
      return !el.contains(other) && Math.min(rect.right, b.right) - Math.max(rect.left, b.left) > 1 &&
        Math.min(rect.bottom, b.bottom) - Math.max(rect.top, b.top) > 1;
    });
  })).toBe(false);
  await tag.locator(".selectedCard").click();
  await expect(p.locator("#focusedCommunity")).toContainText("悦府一期");
  await p.locator("#toggleLabelPanel").click();
  await p.locator("[data-label-content=names]").click();
  await expect(tag.locator(".compLabelVal,.priceBadge")).toHaveCount(0);
  await expect(tag.locator(".compLabelTxt")).toContainText("悦府一期");
  await p.locator("[data-label-content=values]").click();
  await expect(tag.locator(".compLabelVal")).toHaveText(value);
  await expect(tag.locator(".compLabelTxt,.priceBadge")).toHaveCount(0);
  await p.locator("#resetLabelCfg").click();
  await p.keyboard.press("Escape");
  await p.locator("#backToResults").click();
  await expect(p.locator(".compLabelNode.selected,.resCompound.active")).toHaveCount(0);
});

test("平台坐标迟到时不能用同一小区的定位点覆盖住宅地块标签", async ({ app: p }) => {
  await mockDistrict(p);
  await p.goto(locationUrl + "&metric=estRent");
  // 「matched」在月租模式下表示有整租样本，这组模拟数据只有平台售价。
  await p.waitForFunction(() => renderedCompoundsByKey.get("osm:50100")?.matchedItem?.id === "301");
  const result = await p.evaluate(() => {
    const home = renderedCompoundsByKey.get("osm:50100");
    const unit = { id: "301", c: "sz", name: home.name, lng: home.center[0], lat: home.center[1], price: 99200 };
    const other = { ...unit, id: "991", name: "无轮廓花园", lng: home.center[0] + .009 };
    cityShardCache.get("sz").details = { "301": unit, "991": other };
    refreshAllMapLabelsOnly();
    return { linked: visibleCommunityPins.has("sz:301"), extra: visibleCommunityPins.has("sz:991"),
      compound: visibleParcels().compounds.some(c => c.osmId === 50100) };
  });
  expect(result).toMatchObject({ linked: false, extra: true, compound: true });
});

test("离开小区后，迟到的小区查询不得覆盖当前选择", async ({ app: p }) => {
  await mockDistrict(p);
  await p.goto(locationUrl);
  await expect(p.locator(".localEntry").last()).toBeVisible({ timeout: 15000 });
  await p.locator(".localEntry").last().click();
  await p.evaluate(() => {
    const r = placeById.get(activeId);
    inspectCommunityItem(r, null, { id: "184955", c: "sz", n: "已离开的小区", p: 56000 }, false);
    document.querySelector("#backToResults").click();
  });
  await expect(p.locator("#localDirectory")).toBeVisible();
  expect(await p.evaluate(() => [activeId, selectedCommunityDetail])).toEqual([null, null]);
});

test("区县图层失败时保留全国图，退避期不会发起循环请求", async ({ app: p }) => {
  let calls = 0;
  await p.route("**/data/layers/province-440000.json", r => {
    calls++;
    return r.fulfill({ status: 503, body: "暂时不可用" });
  });
  await p.goto("/");
  await p.locator("#presetSelect").selectOption("gba");
  await expect.poll(() => calls).toBe(1);
  for (let i = 0; i < 4; i++) await p.locator("#map").press("ArrowLeft");
  await p.locator("#toggleLabelPanel").click();
  await p.locator("[data-label-content=names]").click();
  await p.keyboard.press("Escape");
  await expect(p.locator("#map .region").first()).toBeAttached();
  expect(calls).toBe(1);
});

test("视野小区 CSV 含所有页，保留排序、原始单价、筛选与价格依据", async ({ app: p }, info) => {
  await mockDistrict(p);
  await p.goto(locationUrl);
  await expect(p.locator("path.resCompound.matched")).toHaveCount(2, { timeout: 20000 });
  const download = async n => {
    const next = p.waitForEvent("download");
    await p.locator("#exportParcels").click();
    const file = await next;
    expect(file.suggestedFilename()).toContain("视野小区");
    const target = info.outputPath("parcels-" + n + ".csv");
    await file.saveAs(target);
    return fs.readFileSync(target, "utf8").trim().split(/\r?\n/);
  };
  await p.locator("#directorySort").selectOption("desc");
  const all = await download("all");
  expect(all).toHaveLength(21);
  expect(all[0]).toContain("平台原始单价");
  expect(all.filter(line => line.includes("周边估算"))).toHaveLength(18);
  expect(all.filter(line => line.includes("同区同名样本"))).toHaveLength(2);
  const prices = all.slice(1).map(line => Number(line.split('","')[5]));
  expect(prices).toEqual([...prices].sort((a, b) => b - a));
  await p.locator("#toggleDisplay").click();
  await p.locator("#showEstimates").uncheck();
  await p.keyboard.press("Escape");
  const samples = await download("samples");
  expect(samples).toHaveLength(3);
  expect(samples[1]).toContain("openstreetmap.org/way/");
  expect(samples[1]).toContain("m.fang.com/fangjia/sz_list_87_345/");
  expect(samples[1]).toMatch(/"同区同名样本","\d+","\d{4}-\d\d-\d\d"/);
});


test("从估算小区直达两种误差说明，关闭指南恢复小区和触发焦点", async ({ app: p }) => {
  await mockDistrict(p);
  await p.goto(locationUrl);
  await expect(p.locator("path.resCompound.matched")).toHaveCount(2);
  await p.locator(".localEntry").filter({ hasText: "估算" }).first().click();
  const trigger = p.locator("[data-estimate-report]");
  await trigger.click();
  const report = p.locator("#estimateReport");
  await expect(report.locator("summary")).toBeInViewport();
  const rankings = report.locator("table").filter({ hasText: "整个板块" });
  await expect(rankings.locator("tbody tr")).toHaveCount(2);
  const markets = report.locator("table").filter({ hasText: "核对目标" });
  await expect(markets).toContainText("成交或签约");
  await expect(markets).toContainText("优先挂牌估算");
  await expect(markets).toContainText("整租单价");
  await expect(report).toContainText("房源标有日期的整租");
  await expect(report).toContainText("整个板块");
  await expect(report).toContainText("真实成交");
  await p.keyboard.press("Escape");
  await expect(p.locator("#mapGuide")).not.toBeVisible();
  await expect(trigger).toBeFocused();
});
