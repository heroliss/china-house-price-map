/* globals state, placeById, activeId, mmResults, mmBuyArea, mmBuyBudgetWan, mmCommuteKm, estPlaceMonthlyRent, rentLayout, mmRentBudgetYuan, location */
const { test, expect } = require("./fixture");
const fs = require("node:fs");
const { AxeBuilder } = require("@axe-core/playwright");

const expectedCities = String(JSON.parse(fs.readFileSync("index.html", "utf8").match(/const regions = (.+);/)[1]).filter(r => r.price > 0).length);

test("首次访问、区域视野、横向手势和图层面板", async ({ app: p }) => {
  await p.goto("/");
  await expect(p.locator("#kpiCount")).toHaveText(expectedCities);
  await expect(p.locator("#mmWorkInput")).toHaveCount(0);
  await expect(p.locator("#legendLabels span")).toHaveCount(7);
  const map = p.locator("#map");
  await map.focus();
  const x = await p.evaluate(() => state.x);
  await map.press("ArrowRight");
  await expect.poll(() => p.evaluate(() => state.x)).toBeLessThan(x);
  await p.locator("#presetSelect").selectOption("gba");
  await expect(p.locator("#detail-province-440000")).toBeVisible();
  await p.locator("#toggleDisplay").click();
  await expect(p.locator("#displayPopover")).toBeVisible();
  await p.locator("#compoundOpacity").press("Home");
  await expect(p.locator("#compoundOpacityValue")).toHaveText("0%");
  await p.keyboard.press("Escape");
  await expect(p.locator("#toggleDisplay")).toBeFocused();
  await p.locator("#reset").click();
  await expect(p.locator("#kpiCount")).toHaveText(expectedCities);
  await p.reload();
  await expect(p.locator("#compoundOpacity")).toHaveValue("0");
  await p.locator("#toggleDisplay").click();
  await p.locator("#resetLayers").click();
  await expect(p.locator("#compoundOpacity")).toHaveValue("82");
});

test("从全国搜索区县，恢复收藏和无结果筛选", async ({ app: p }) => {
  await p.goto("/");
  await p.locator("#search").fill("南山区");
  const region = p.locator(".row[data-id]").filter({ hasText: "深圳" }).first();
  await expect(region).toBeVisible();
  await region.locator(".locBtn").click();
  await expect(p.locator(".dossierTitle")).toContainText("南山区");
  await p.locator("#dossierFavBtn").click();
  await p.locator("#backToResults").click();
  await p.locator("#search").fill("没有这个城区xyz");
  await expect(p.locator("#kpiCount")).toHaveText("0");
  await p.locator("[data-clear-all]").click();
  await p.reload();
  await p.locator("#favScopeBtn").click();
  await expect(p.locator("#rows")).toContainText("南山");
});

test("对比及切换指标、时光轴和租房模式", async ({ app: p }) => {
  await p.goto("/");
  await p.locator(".cmpBtn").first().click();
  await p.locator(".cmpBtn").nth(1).click();
  await p.locator("#toggleCompareSheet").click();
  await expect(p.locator("#compareSheet .cmpTable")).toBeVisible();
  await p.locator("#clearCompare").click();
  await p.locator("[data-metric=yoy]").click();
  await p.locator("#legendToggle").click();
  await expect(p.locator("#scaleModeViewport")).toBeDisabled();
  await p.locator("#legendToggle").click();
  await p.locator("#toggleTimeline").click();
  await expect(p.locator("#legendTitle")).toContainText(/\d{4}-\d\d/);
  await p.locator("#tlSlider").press("Home");
  await p.locator("#tlModeBtn").click();
  await expect(p.locator("#legendTitle")).toContainText("区间涨跌");
  await p.locator("[data-intent=rent]").click();
  await expect(p.locator("#timelineDock")).toBeHidden();
  await expect(p.locator("#legendTitle")).toContainText("月租");
  await p.locator("[data-intent=buy]").click();
  await expect(p.locator("#legendTitle")).toContainText("二手");
});

test("分享链接只保留公共参数，恢复区县与月份，异常坐标安全降级", async ({ app: p }) => {
  await p.goto("/?lng=NaN&lat=Infinity&z=NaN&metric=constructor");
  expect(await p.evaluate(() => Object.values(state).every(Number.isFinite))).toBeTruthy();
  await p.goto("/?view=gba&worker=https%3A%2F%2Fexample.invalid&region=" + encodeURIComponent("深圳市|南山区"));
  await expect(p.locator(".dossierTitle")).toContainText("南山");
  await p.locator("#toggleTimeline").click();
  await expect(p.locator("#legendTitle")).toContainText(/\d{4}-\d\d/);
  await p.locator("#tlSlider").press("Home");
  const month = await p.locator("#tlMonthLabel").textContent();
  await p.locator("#dossierShareBtn").click();
  await expect.poll(() => new URL(p.url()).searchParams.get("month")).toBe(month);
  expect(p.url()).not.toMatch(/worker=|view=/);
  const second = await p.context().newPage();
  try {
    await second.goto(p.url());
    await expect(second.locator(".dossierTitle")).toContainText("南山区");
    await expect(second.locator("#tlMonthLabel")).toHaveText(month);
    expect(await second.evaluate(() => placeById.get(activeId)?.city)).toBe("深圳市");
  } finally { await second.close(); }
});

test("实际下载筛选后 CSV 和带图例的地图 PNG", async ({ app: p }, info) => {
  await p.goto("/");
  await p.locator("#search").fill("深圳");
  await expect(p.locator(".row[data-id]").first()).toContainText("深圳");
  await p.locator("[data-scope=city]").click();
  await p.locator("#sortSelect").selectOption("metricAsc");
  const next = p.waitForEvent("download");
  await p.locator("#exportCsv").click();
  const csv = await next;
  const csvPath = info.outputPath("export.csv");
  await csv.saveAs(csvPath);
  const data = fs.readFileSync(csvPath, "utf8").trim().split(/\r?\n/);
  expect(data).toHaveLength(2);
  expect(data[0]).toContain("二手参考");
  expect(data[1]).toContain("深圳市");
  await p.locator("#searchClear").click();
  await p.locator("[data-scope=all]").click();
  await p.locator("#toggleDisplay").click();
  const image = p.waitForEvent("download");
  await p.locator("#exportPng").click();
  const png = await image;
  const path = info.outputPath("map.png");
  await png.saveAs(path);
  const bytes = fs.readFileSync(path);
  expect(bytes.toString("ascii", 1, 4)).toBe("PNG");
  expect(bytes.readUInt32BE(16)).toBeGreaterThan(1500);
  expect(bytes.length).toBeGreaterThan(100000);
});

test("找房预算不放宽，无法解析的地点不能自动变成全国", async ({ app: p }) => {
  await p.goto("/");
  await p.locator("#openMatchmakerBtn").click();
  await p.locator("#mmWorkInput").fill("没有这个办公地点XYZ");
  await p.locator("#mmRunBtn").click();
  await expect(p.locator("#toast")).toContainText("定位");
  await expect(p.locator(".mmResCard")).toHaveCount(0);
  await p.locator("#mmWorkInput").fill("深圳 南山区");
  await p.locator("#mmBuySlider").press("End");
  await p.locator("#mmRunBtn").click();
  await expect(p.locator(".mmResCard").first()).toBeVisible();
  expect(await p.evaluate(() => mmResults.items.every(it => it.place.price * mmBuyArea <= mmBuyBudgetWan * 1e4 &&
    it.dKm <= mmCommuteKm && it.place.dataLevel !== "city"))).toBeTruthy();
  await p.locator("[data-intent=rent]").click();
  await p.locator("#mmRentSlider").press("End");
  await p.locator("#mmRunBtn").click();
  await expect(p.locator(".mmResCard").first()).toBeVisible();
  expect(await p.evaluate(() => mmResults.items.every(it => estPlaceMonthlyRent(it.place, rentLayout) <= mmRentBudgetYuan))).toBeTruthy();
});

test("关键控件与主要面板的无障碍检查", async ({ app: p }, info) => {
  test.setTimeout(110000);
  await p.goto("/");
  const failures = [];
  const audit = async state => {
    const { violations } = await new AxeBuilder({ page: p })
      .exclude("#map > g")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    for (const issue of violations) {
      const { id, impact, nodes } = issue;
      if (!["serious", "critical"].includes(impact)) continue;
      failures.push({ state, id, impact, count: nodes.length, examples: nodes.slice(0, 6).map(n => [n.target, n.failureSummary]) });
    }
  };
  await audit("overview");
  await p.locator(".brandGuideLink").click();
  await audit("guide");
  await p.keyboard.press("Escape");
  await p.locator("#toggleDisplay").click();
  await audit("layers");
  await p.keyboard.press("Escape");
  await p.locator("#toggleLabelPanel").click();
  await audit("labels");
  await p.keyboard.press("Escape");
  await p.locator("#toggleBudget").click();
  await p.locator("#useYield").check();
  await audit("filters");
  await p.locator("#clearBudget").click();
  await p.keyboard.press("Escape");
  await p.locator(".quickChip").filter({ hasText: "深圳" }).click();
  await expect(p.locator("#paymentCalc")).toBeVisible();
  await p.locator("#paymentCalc > summary").click();
  await audit("dossier");
  await p.locator("#toggleTheme").click();
  await p.locator("#openMatchmakerBtn").click();
  await audit("dark-match");
  if (failures.length) fs.writeFileSync(info.outputPath("axe.json"), JSON.stringify(failures, null, 2));
  expect(failures).toEqual([]);
});

test("可选 AI 仅显式发送，旧配置不生效，恶意文本按纯文本展示", async ({ app: p }) => {
  const requests = [];
  const endpoint = "https://mock-model.invalid/v1/chat/completions";
  await p.route(endpoint, route => {
    if (route.request().method() === "POST") requests.push(route.request());
    return route.fulfill({
      json: { choices: [{ message: { content: '<img src="/" onerror="alert(1)">测试回复' } }] },
      headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization,content-type" }
    });
  });
  await p.addInitScript(() => localStorage.setItem("atlas-ai-cfg", JSON.stringify({ key: "old-private", url: "https://old.invalid" })));
  await p.goto("/?worker=https%3A%2F%2Funknown.invalid");
  await p.locator("#search").fill("深圳市");
  await p.locator(".row[data-id] .locBtn").first().click();
  const summary = p.locator("#adviceMount details summary").filter({ hasText: "AI" });
  await summary.click();
  const key = p.locator("#aiApiKey"), url = p.locator("#aiApiUrl");
  await expect(key).toHaveValue("");
  await expect(url).not.toHaveValue(/old.invalid/);
  await p.locator("#removeOldAi").click();
  await expect(p.locator("#removeOldAi")).toHaveCount(0);
  await url.fill("http://mock-model.invalid/endpoint");
  await key.fill("temporary-secret");
  await p.locator("#runAiAdvisorBtn").click();
  await expect(p.locator("#toast")).toContainText("核对");
  await url.fill(endpoint);
  await expect(key).toHaveValue("");
  await key.fill("mock-secret");
  await p.locator("#aiUserBrief").fill("测试需求 2378");
  expect(requests).toHaveLength(0);
  await p.locator("#runAiAdvisorBtn").click();
  await expect(p.locator("#aiAdvisorOut")).toContainText("测试回复");
  await expect(p.locator("#aiAdvisorOut img")).toHaveCount(0);
  expect(requests).toHaveLength(1);
  expect(await requests[0].headerValue("authorization")).toBe("Bearer mock-secret");
  expect(await requests[0].headerValue("referer")).toBeNull();
  expect(requests[0].postData()).toContain("测试需求 2378");
  expect(requests[0].postData()).not.toMatch(/mock-secret|old-private/);
  expect(await p.evaluate(() => JSON.stringify([localStorage, sessionStorage, location.href]))).not.toMatch(/mock-secret|old-private|2378/);
  await p.locator("#clearAdvisor").click();
  await expect(key).toHaveValue("");
  await expect(p.locator("#aiUserBrief")).toHaveValue("");
  await expect(p.locator("#aiAdvisorOut")).toBeEmpty();
});
