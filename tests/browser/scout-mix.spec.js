/* globals document, scoutGroup, scoutKind, scoutOptions, sharedScout, rulesForLink, osmLoading, lastTileSet, contextView,
  lineView, loadingDetailSources, pngScoutKey, openSharedScout, setScoutFilter */
const { test, expect } = require("./fixture");
const home = "/?lng=113.9238&lat=22.4937&z=1050&near=market.1200";

async function ready(p) {
  await p.waitForFunction(() => lastTileSet && !osmLoading && !contextView.pending && !lineView.pending &&
    !loadingDetailSources.size, null, { timeout: 30000 });
  await p.waitForLoadState("networkidle");
}

test("组合周边图标跨组显示，图例、截图及分享恢复焦点，不改距离筛选", async ({ page: p }) => {
  await p.goto(home + "&nearby=transit&private=true");
  await ready(p);
  await p.locator("#scoutToggle").click();
  await p.locator("#scoutMixOpen").click();
  await expect(p.locator("#scoutMixList [data-mix-kind]")).toHaveCount(35);
  const transit = p.locator('#scoutMixList section[aria-label="交通"] [data-mix-group]');
  const study = p.locator('#scoutMixList section[aria-label="教育"] [data-mix-group]');
  await expect(transit).toHaveAccessibleName("移除交通，已选 8 类，共 8 类");
  await study.click();
  await expect(p.locator("#scoutMixCount")).toHaveText("已选 12 类");
  await transit.click();
  await expect(p.locator("#scoutMixCount")).toHaveText("已选 4 类");
  await expect(transit).toHaveAccessibleName("全选交通，已选 0 类，共 8 类");
  await transit.press("Space");
  await expect(p.locator("#scoutMixCount")).toHaveText("已选 12 类");
  await p.locator("#scoutMixClear").click();
  await expect(p.locator("#scoutMixApply")).toBeDisabled();
  await p.keyboard.press("Escape");
  await expect(p.locator("#scoutPanel")).toBeVisible();
  await expect(p.locator("#scoutMixOpen")).toBeFocused();
  expect(await p.evaluate(() => sharedScout().key)).toBe("transit");
  await p.locator("#scoutMixOpen").click();
  await p.locator('[data-mix-kinds="subway exit"]').click();
  await p.locator('[data-mix-kind="park"]').click();
  await expect(p.locator("#scoutMixCount")).toHaveText("已选 3 类");
  await p.locator("#scoutMixApply").click();
  await expect(p.locator("#scoutKey button")).toHaveCount(3);
  const kinds = () => p.locator("#microPoiLayer .microPoiNode").evaluateAll(a => [...new Set(a.map(b => b.dataset.kind))].sort());
  await p.locator("#scoutClose").click();
  await expect.poll(kinds).toEqual(["exit", "park", "subway"]);
  expect(await p.evaluate(() => pngScoutKey(1200, document.querySelector("#map")).items.map(t => t.icon).sort()))
    .toEqual(["exit", "metro", "tree"]);
  const rail = p.locator('#scoutQuick button[data-symbol="subway"]');
  await rail.click();
  await expect.poll(kinds).toEqual(["subway"]);
  await p.locator("#scoutToggle").click();
  await p.locator("#shareViewport").click();
  const url = new URL(await p.locator("#viewShareUrl").inputValue());
  expect(url.searchParams.get("nearby")).toBe("mix.exit.subway.park~subway");
  expect(url.searchParams.get("near")).toBe("market.1200");
  expect(url.searchParams.has("private")).toBe(false);
  await p.goto(url.href);
  await ready(p);
  await expect(rail).toHaveAttribute("aria-pressed", "true");
  await rail.click();
  await expect.poll(kinds).toEqual(["exit", "park", "subway"]);
  await p.locator("#scoutToggle").click();
  await p.selectOption("#scoutKind", "park");
  await expect(p.locator("#distanceControls")).toBeVisible();
  expect(await p.evaluate(() => [scoutGroup, scoutKind, rulesForLink()])).toEqual(["mix", "park", "market.1200"]);
  await p.selectOption("#scoutKind", "");
  await expect(p.locator("#distanceControls")).toBeHidden();
  await p.locator('[data-group="nature"]').click();
  expect(await p.evaluate(() => [sharedScout().key, rulesForLink()])).toEqual(["nature", "market.1200"]);
});

test("组合解析只接受不重复的设施名，同一页改选时重画图例，窄屏比例尺不溢出", async ({ page: p }) => {
  await p.goto(home + "&nearby=mix.park.subway");
  await ready(p);
  const keys = await p.evaluate(() => {
    const urls = ["mix.", "mix.subway.bus~school", "mix.__proto__", "mix.place", "mix.park.park",
      "mix.park.constructor", "mix.park.railway", "mix.unknown", "mix.exit~exit~exit"];
    return urls.map(v => {
      openSharedScout(v);
      return [sharedScout().key, scoutOptions().length];
    });
  });
  expect(keys.every(([key, n]) => key === "mix.subway.park" && n === 2)).toBe(true);
  await p.evaluate(() => openSharedScout("mix.bus.exit"));
  await expect(p.locator("#scoutQuick [data-symbol=bus]")).toBeVisible();
  await expect(p.locator("#scoutQuick [data-symbol=park]")).toHaveCount(0);
  await p.locator("#scoutToggle").click();
  await p.locator("#scoutMixOpen").click();
  for (const [width, height] of [[320, 568], [390, 844], [667, 321], [970, 640], [1064, 720], [1440, 900]]) {
    await p.setViewportSize({ width, height });
    await expect(p.locator("#scoutMixApply")).toBeInViewport();
    await expect.poll(() => p.evaluate(() => {
      const nodes = document.querySelectorAll("#scoutMix, #scoutMixList, #scoutMixList button, #scaleBadge, #scaleStatus");
      return [...nodes].filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.id || el.innerText);
    })).toEqual([]);
  }
  await p.locator("#scoutMixCancel").click();
  expect(await p.evaluate(() => sharedScout().key)).toBe("mix.exit.bus");
  await p.evaluate(() => setScoutFilter("all"));
  expect(await p.evaluate(() => sharedScout())).toBeNull();
});
