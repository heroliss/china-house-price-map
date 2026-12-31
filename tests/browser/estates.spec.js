/* globals estateRecords, estatesInView, estateByOsm, renderedCompoundsByKey, showRichCommunityTooltip, assetBackoff */
const { test, expect } = require("./fixture");

test("香港屋苑按简繁体查找，多块住宅共享一条公开记录，不套私人市场均价", async ({ app: p }) => {
  await p.goto("/?lng=114.1958&lat=22.3337&z=720");
  const pins = p.locator("#estateMarkers [data-estate]");
  await expect(pins.first()).toBeAttached();
  const overlay = p.locator("#priceOverlay");
  await expect(overlay).toHaveCSS("opacity", "0");
  await p.locator("#toggleDisplay").click();
  await p.locator("#bgModeMacro").click();
  await expect(overlay).toHaveCSS("opacity", "0.88");
  await p.locator("#bgModeAuto").click();
  await expect(overlay).toHaveCSS("opacity", "0");
  await p.locator("#toggleDisplay").click();
  const record = await p.evaluate(() => {
    const candidates = estatesInView.filter(r => r.osm && r.alias !== r.n);
    const r = candidates.find(v => v.osmIds.length > 1) || candidates[0];
    return { ...r, mapped: r.osmIds.every(id => estateByOsm.get(id) === r) };
  });
  expect(record.mapped).toBe(true);
  await p.locator("#estateLauncher").click();
  await expect(p.locator("#estateRange")).toHaveValue("view");
  await p.locator("#estateQuery").fill(record.alias);
  const entry = p.locator(".estateEntry").filter({ hasText: record.n }).first();
  await expect(entry).toContainText(record.price.toLocaleString("zh-CN"));
  await expect(entry).toContainText("港元/㎡");
  await expect(entry).toContainText(record.count + " 宗 · 中位数");
  await expect(entry.locator("a")).toHaveAttribute("href", new RegExp("housingauthority\\.gov\\.hk/.+para1=" + record.id + "$"));
  await p.locator("#estateLabels").uncheck();
  await expect(pins).toHaveCount(0);
  await p.locator("#estateLabels").check();
  await entry.locator("[data-estate-goto]").click();
  await expect(p.locator("#estateCatalog")).not.toBeVisible();
  const pinned = p.locator('#estateMarkers [data-estate="' + record.index + '"]');
  await expect(pinned).toBeAttached();
  await expect(pinned).toHaveClass(/chosen/);
  await expect(p.locator("#scaleStatus")).not.toContainText("暂无小区轮廓");
  await p.locator("#coverageToggle").click();
  await expect(p.locator("#coveragePublic")).toBeVisible();
  await expect(p.locator("#coveragePublic")).not.toHaveText("0");
  await p.locator("#coverageClose").click();
  await expect(pinned.locator("title")).toContainText("HK$");
  await p.waitForFunction(i => [...renderedCompoundsByKey.values()].some(c => c.publicRef?.index === i), record.index);
  const state = await p.evaluate(i => {
    const c = [...renderedCompoundsByKey.values()].find(row => row.publicRef?.index === i);
    showRichCommunityTooltip({ clientX: 400, clientY: 300 }, { ...c, price: c.unitPrice });
    return [c.unitPrice, c.evidence];
  }, record.index);
  expect(state).toEqual([null, null]);
  await expect(p.locator("#tooltip")).toContainText("港元/实用㎡");
  await expect(p.locator("#tooltip")).not.toContainText("月供");
  await p.locator("#search").fill("香港" + record.n);
  await p.locator('[data-estate-row="' + record.index + '"] button').click();
  await expect(p.locator("#estateQuery")).toHaveValue(record.n);
  await p.keyboard.press("Escape");
  await expect(p.locator("#estateCatalog")).not.toBeVisible();
});

test("澳门楼名和分区可定位，分享仅带公开记录并能在窄屏还原", async ({ app: p, baseURL }) => {
  await p.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: baseURL });
  await p.setViewportSize({ width: 360, height: 720 });
  await p.goto("/?lng=113.55855&lat=22.21133&z=900&near=exit.800&home=ignored#private");
  await p.locator("#estateLauncher").click();
  await p.selectOption("#estateRange", "map");
  const r = await p.evaluate(() => estateRecords.find(row => row.key === "mo" && row.official && row.districtAlias !== row.district));
  await p.locator("#estateQuery").fill("澳门" + r.districtAlias + r.alias);
  const card = p.locator(".estateEntry").first();
  await expect(card).toContainText(r.n);
  await expect(card).toContainText(r.doc.label);
  await expect(card).toContainText("澳门元/㎡");
  await expect(card.locator("a")).toHaveAttribute("href", r.doc.url);
  await card.locator("[data-estate-share]").click();
  await expect(card).toContainText("已复制");
  const url = new URL(await p.evaluate(() => navigator.clipboard.readText()));
  expect([...url.searchParams]).toEqual([["estate", "mo." + r.zone + "." + r.n]]);
  expect(url.hash).toBe("");
  await p.goto(url.href);
  await expect(p.locator("#estateCatalog")).toBeVisible();
  await expect(p.locator("#estateQuery")).toHaveValue(r.n);
  await expect(card).toContainText(r.price.toLocaleString("zh-CN"));
  expect(await p.locator("#estateCatalog").evaluate(d => d.scrollWidth <= d.clientWidth + 1)).toBe(true);
  await p.locator("#estateClose").click();
  await expect(p.locator('#estateMarkers [data-estate="' + r.index + '"]')).toBeAttached();
});

test("楼盘坐标加载失败不推测位置或补价，恢复时仅重试缺项", async ({ app: p }) => {
  const counts = { centers: 0, stats: 0 };
  await p.route("**/data/osm/estate-centers.json", r => ++counts.centers === 1 ? r.abort() : r.continue());
  await p.route("**/data/china_estate_references.json", r => { counts.stats++; return r.continue(); });
  await p.goto("/?lng=114.1958&lat=22.3337&z=860");
  await p.locator("#estateLauncher").click();
  await expect(p.locator("#estateFoot")).toContainText("部分定位数据未加载");
  await expect(p.locator("[data-estate-goto]")).toHaveCount(0);
  await expect(p.locator(".estateEntry").first()).toBeVisible();
  await p.locator("#estateClose").click();
  await p.waitForFunction(() => [...renderedCompoundsByKey.values()].some(c => c.dist?.stat?.key === "hk"));
  expect(await p.evaluate(() => {
    const homes = [...renderedCompoundsByKey.values()].filter(c => c.dist?.stat?.key === "hk");
    showRichCommunityTooltip({ clientX: 400, clientY: 300 }, { ...homes[0], price: homes[0].unitPrice });
    return homes.every(c => !c.unitPrice);
  })).toBe(true);
  await expect(p.locator("#tooltip")).toContainText("暂无可用价格");
  await expect(p.locator("#scaleStatus")).toContainText("轮廓");
  expect(counts).toEqual({ centers: 1, stats: 1 });
  await p.evaluate(() => assetBackoff.clear());
  await p.locator("#estateLauncher").click();
  await expect(p.locator("[data-estate-goto]").first()).toBeVisible();
  expect(counts).toEqual({ centers: 2, stats: 1 });
});

test("名录失败可查原始统计，无限重试和跳转均不发生", async ({ app: p }) => {
  let count = 0;
  await p.route("**/data/china_estate_references.json", r => { count++; return r.fulfill({ json: { broken: true } }); });
  await p.goto("/?" + new URLSearchParams({ region: "香港|东区", province: "香港", metric: "resale" }));
  await p.locator(".estateDossier").click();
  await expect(p.locator("#estateBasis")).toContainText("暂时不可用");
  await expect(p.locator("#estateResults a")).toHaveAttribute("href", /^https:\/\/www\.housingauthority\.gov\.hk\//);
  await p.locator("#estateClose").click();
  await p.locator(".estateDossier").click();
  await expect(p.locator("#estateBasis")).toContainText("暂时不可用");
  expect(count).toBe(1);
});
