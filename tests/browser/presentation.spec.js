/* globals lastRowFiltered, estPlaceMonthlyRent */
const { test, expect } = require("./fixture");
const { trends } = require("../../data/china_city_trends.json");

test("标注内容、隐藏与单独开启、字号和重置均可持续生效", async ({ app: p }) => {
  await p.goto("/");
  const visible = p.locator("#map .detailLabel:visible");
  await expect(visible.first()).toBeVisible();
  await expect(visible.first()).toContainText(/\d/);
  await p.locator("#toggleLabelPanel").click();
  await p.locator('[data-label-content="names"]').click();
  await expect(visible.first()).not.toContainText(/\d/);
  await p.locator('[data-label-content="values"]').click();
  await expect(visible.first()).not.toContainText(/[京广沪圳海]/);
  await expect(visible.first()).toContainText(/\d/);
  await expect(p.locator("#map .cityLabel:visible")).toHaveCount(0);
  await p.locator("[data-lpreset='125']").click();
  await p.locator("#lblAutoFixed").click();
  await p.locator("#toggleLabels").click();
  await expect(visible).toHaveCount(0);
  await p.reload();
  await p.locator("#toggleLabelPanel").click();
  await expect(p.locator("#toggleLabels")).toHaveAttribute("aria-pressed", "false");
  await expect(p.locator("#labelScale")).toHaveValue("125");
  await expect(p.locator("#lblAutoFixed")).toHaveAttribute("aria-pressed", "true");
  await p.locator("#catToggleRegion").click();
  await expect(visible.first()).toBeVisible();
  await expect(p.locator(".lblCatToggle.active")).toHaveCount(1);
  await p.locator("#focusCommLabels").click();
  await expect(visible).toHaveCount(0);
  await expect(p.locator(".lblCatToggle.active")).toHaveAttribute("id", "catToggleComm");
  await p.locator("#resetLabelCfg").click();
  await expect(p.locator(".lblCatToggle.active")).toHaveCount(5);
  await expect(p.locator("#labelScale")).toHaveValue("100");
  await expect(p.locator(".anchorName:visible").first()).toBeVisible();
  await p.keyboard.press("Escape");
  await expect(p.locator("#toggleLabelPanel")).toBeFocused();
});

test("区县月度数据使用原始序列，改面积后详情和对比同步", async ({ app: p }) => {
  await p.goto("/");
  await p.locator(".row[data-id]").filter({ hasText: "广州市" }).first().locator(".cmpBtn").click();
  await p.locator("#search").fill("南山区");
  await p.locator(".row[data-id]").filter({ hasText: "深圳" }).first().locator(".locBtn").click();
  const chart = p.locator("#trendMount");
  await expect(chart.locator(".trendHead")).toContainText("月度样本均价");
  const [month, resale] = trends["dist:深圳|南山"].series.at(-1);
  await chart.locator("summary").click();
  const last = chart.locator("tbody tr").last();
  await expect(last.locator("th")).toHaveText(month);
  await expect(last.locator("td").first()).toHaveText(resale.toLocaleString("en-US"));
  await p.locator("#dossierCmpBtn").click();
  await p.locator("#paymentCalc > summary").click();
  await p.locator("#calcAreaSel").selectOption("110");
  await expect(p.locator("#paymentCalc[open]")).toBeVisible();
  await expect(p.locator("#calcAreaSel")).toHaveValue("110");
  const summary = await p.locator("#paymentCalc summary").innerText();
  const total = summary.match(/总价约\s*([\d.]+万)/)[1];
  if (!(await p.locator("#compareSheet").isVisible())) await p.locator("#toggleCompareSheet").click();
  const sheet = p.locator("#compareSheet");
  await expect(sheet.locator(".trendSvg")).toBeVisible();
  await expect(sheet.locator(".cmpTable")).toContainText("110㎡");
  await expect(sheet.locator(".cmpTable")).toContainText(total);
  await sheet.locator(".trendValues summary").click();
  await expect(sheet.locator(".trendValues tbody tr").first().locator("td")).toHaveText(["100", "100"]);
});

test("小屏与横屏面板可操作，没有水平溢出或被裁掉的开关", async ({ app: p }) => {
  await p.goto("/");
  test.setTimeout(125000);
  for (const [width, height] of [[320, 660], [390, 844], [844, 390], [901, 720]]) {
    await p.setViewportSize({ width, height });
    for (const [id, panel, end] of [
      ["toggleLabelPanel", "labelPopover", "catTogglePoi"],
      ["toggleDisplay", "displayPopover", "resetLayers"],
      ["toggleBudget", "budgetPopover", "useDrawdown"],
    ]) {
      if (!(await p.locator("#" + id).isVisible())) await p.locator("#moreTools").click();
      await p.locator("#" + id).click();
      const pop = p.locator("#" + panel);
      await expect(pop).toBeVisible();
      const last = p.locator("#" + end);
      await last.click();
      await expect(last).toBeInViewport({ ratio: 0.95 });
      const size = await pop.evaluate(el => [el.scrollWidth - el.clientWidth, el.getBoundingClientRect().left,
        el.getBoundingClientRect().right, el.getBoundingClientRect().bottom]);
      expect(size[0]).toBeLessThanOrEqual(1);
      expect(size[1]).toBeGreaterThanOrEqual(0);
      expect(size[2]).toBeLessThanOrEqual(width);
      expect(size[3]).toBeLessThanOrEqual(height);
      await p.keyboard.press("Escape");
    }
  }
});

test("购房和租房预算可与区域指标叠加，重置后恢复原始列表", async ({ app: p }) => {
  await p.goto("/");
  const count = await p.locator("#kpiCount").innerText();
  await p.locator("#toggleBudget").click();
  await p.locator("#budgetTotal").press("ArrowRight");
  await expect(p.locator("#useBudget")).toBeChecked();
  await p.locator("#useIncome").check();
  await p.locator("#useYield").check();
  await p.locator("#useDrawdown").check();
  await expect(p.locator("#filterResult")).toContainText("已开启 4 项");
  const matches = await p.evaluate(() => lastRowFiltered.map(r => [r.price, r.rentYield, r.priceToIncome, r.drawdownPct]));
  expect(matches.length).toBeGreaterThan(0);
  for (const [price, ratio, years, drop] of matches) {
    expect(price * 90).toBeLessThanOrEqual(1900000);
    expect(ratio).toBeGreaterThanOrEqual(3);
    expect(years).toBeLessThanOrEqual(10);
    expect(drop).toBeLessThanOrEqual(-20);
  }
  await p.locator("[data-basis=estRent]").click();
  await expect(p.locator("#budgetArea")).toBeHidden();
  await p.locator("#budgetRent").press("Home");
  expect(await p.evaluate(() => lastRowFiltered.every(r => estPlaceMonthlyRent(r) <= 500))).toBe(true);
  await p.locator("#clearBudget").click();
  await expect(p.locator("#kpiCount")).toHaveText(count);
  await expect(p.locator("#budgetPopover :checked")).toHaveCount(0);
});

test("明暗配色改变地图和图例，刷新保留，重置后可完整还原", async ({ app: p }) => {
  await p.goto("/");
  const sample = p.locator(".swatchBtn").first();
  const base = await sample.evaluate(el => el.style.background);
  const firstRegion = p.locator("#map .region").first();
  const old = await firstRegion.getAttribute("fill");
  await p.locator("#toggleDisplay").click();
  await p.locator("[data-map-palette=blueGold]").click();
  await expect(firstRegion).not.toHaveAttribute("fill", old);
  const color = await sample.evaluate(el => el.style.background);
  expect(color).not.toBe(base);
  await p.reload();
  expect(await sample.evaluate(el => el.style.background)).toBe(color);
  await p.locator("#toggleDisplay").click();
  await p.locator("#resetLayers").click();
  expect(await sample.evaluate(el => el.style.background)).toBe(base);
  await expect(firstRegion).toHaveAttribute("fill", old);
});
