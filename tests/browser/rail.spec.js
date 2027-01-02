/* globals document, state, inspectedFeature, queryNearbyLivingCircle, directoryItems, directoryRecord, selectedRail, rulesForLink, stopTarget, osmLoading,
  lastTileSet, loadingDetailSources, stationFacilities, renderedMetroStationsByKey, activeId, placeById */
const { test, expect } = require("./fixture");
const fs = require("node:fs");

async function choose(p, name) {
  await p.goto("/");
  await p.fill("#search", name);
  await p.locator(".metroHitRow button").first().click();
  await expect(p.locator("#search")).toHaveValue("");
  await expect(p.locator("#stationTrip")).toBeVisible();
  await settled(p);
}

async function settled(p) {
  await p.waitForFunction(() => !!lastTileSet && !osmLoading && !loadingDetailSources.size);
  await p.waitForLoadState("networkidle");
}

test("横跨城界的支线能定位到花桥，线路图和车站圆点都可用", async ({ app: p }) => {
  await choose(p, "上海徐家汇站");
  await expect(p.locator("#featureTitle")).toHaveText("徐家汇站");
  await expect.poll(() => p.evaluate(() => placeById.get(activeId)?.name)).toBe("徐汇区");
  const line = p.locator("#stationLine");
  await expect(line.locator("option").filter({ hasText: "11号线" })).toHaveCount(2);
  const branch = await line.locator("option").filter({ hasText: "花桥" }).getAttribute("value");
  await line.selectOption(branch);
  const jump = p.locator("#stationJump");
  const end = await jump.locator("option").filter({ hasText: / · 花桥$/ }).getAttribute("value");
  await jump.selectOption(end);
  await settled(p);
  await expect(p.locator("#featureTitle")).toHaveText("花桥站");
  await expect(p.locator('#stationLine option:checked')).toContainText("迪士尼");
  await expect(p.locator('[data-route-step="1"]')).toBeDisabled();
  await expect(p.locator(".metroLinePath.onRoute").first()).toBeAttached();
  await p.locator("#featureClose").click();
  await expect(p.locator(".onRoute")).toHaveCount(0);
  const dot = p.locator('.metroStDot[data-mkey="' + end + '"]');
  await dot.locator("circle").first().click();
  await expect(p.locator("#featureTitle")).toHaveText("花桥站");
  await expect(p.locator("#featureInfo")).toBeVisible();
  const missing = await p.evaluate(() => [...renderedMetroStationsByKey.keys()].filter(k => !stationFacilities().byKey.has(k)));
  expect(missing).toEqual([]);
});

test("窄屏可点环线首尾，不需要先滚过底部按钮", async ({ app: p }) => {
  await p.setViewportSize({ width: 320, height: 640 });
  await choose(p, "北京积水潭");
  await expect(p.locator("#stationLine option:checked")).toContainText("环线");
  expect(await p.locator('[data-route-step="-1"]').evaluate(btn => {
    const rect = btn.getBoundingClientRect(), panel = btn.closest("#featureInfo").getBoundingClientRect();
    return rect.bottom <= panel.bottom + 1 && btn.contains(btn.ownerDocument.elementFromPoint(rect.x + 12, rect.y + 12));
  })).toBe(true);
  await p.locator('[data-route-step="-1"]').click();
  await expect(p.locator("#featureTitle")).toHaveText("西直门站");
  await p.locator('[data-route-step="1"]').click();
  await expect(p.locator("#featureTitle")).toHaveText("积水潭站");
  expect(await p.evaluate(() => selectedRail.entry.index)).toBe(0);
  await p.keyboard.press("Escape");
  await expect(p.locator("#featureInfo")).toBeHidden();
});


test("矮屏与手机横屏切站不遮挡车站、上下站和地图署名", async ({ app: p }) => {
  await p.setViewportSize({ width: 320, height: 568 });
  await choose(p, "北京积水潭");
  for (const [width, height] of [[320, 568], [480, 320], [667, 375], [901, 420]]) {
    await p.setViewportSize({ width, height });
    await p.locator('[data-route-step="1"]').click();
    await expect.poll(() => p.evaluate(() => {
      const rect = selector => document.querySelector(selector).getBoundingClientRect();
      const panel = rect("#featureInfo"), next = rect('[data-route-step="1"]');
      const apart = b => b.bottom <= panel.top || b.top >= panel.bottom || b.right <= panel.left || b.left >= panel.right;
      return next.bottom <= panel.bottom + 1 && next.top >= panel.top && apart(rect("#osmCredit")) && apart(rect("#poiFocusLayer"));
    }), { message: width + " × " + height }).toBe(true);
  }
});

test("只能按所选车站筛小区，沿线切换刷新距离、导出与分享", async ({ app: p }) => {
  await choose(p, "深圳世界之窗站");
  await p.selectOption("#stationRadius", "800");
  await expect(p.locator("#distanceTitle")).toContainText("世界之窗站 ≤800m");
  await p.locator('[data-route-step="-1"]').click();
  await settled(p);
  await expect(p.locator("#distanceTitle")).toContainText("华侨城站 ≤800m");
  await expect(p.locator("#stationRadius")).toHaveValue("800");
  await expect(p.locator("#directoryEntries button").first()).toBeVisible();
  const check = await p.evaluate(() => {
    const { lon, lat } = stopTarget;
    const rad = Math.PI / 180;
    const meters = directoryItems.map(s => {
      const r = directoryRecord(s), [a, b] = r.center || [r.lng, r.lat];
      const m = Math.acos(Math.min(1, Math.sin(lat * rad) * Math.sin(b * rad) +
        Math.cos(lat * rad) * Math.cos(b * rad) * Math.cos((a - lon) * rad))) * 6371000;
      return [m, s.nearby[0]];
    });
    return { values: meters.map(([, n]) => n), max: Math.max(...meters.map(([m]) => m)),
      error: Math.max(...meters.map(([m, n]) => Math.abs(m - n))), link: rulesForLink() };
  });
  expect(check.values.length).toBeGreaterThan(2);
  expect(check.max).toBeLessThanOrEqual(800.001);
  expect(check.error).toBeLessThanOrEqual(.501);
  expect(check.values).toEqual([...check.values].sort((a, b) => a - b));
  const card = p.locator("#featureNearby [data-near-home]").first();
  await expect(card).toContainText(check.values[0] + " m");
  const download = p.waitForEvent("download");
  await p.locator("#exportParcels").click();
  const csv = fs.readFileSync(await (await download).path(), "utf8").trim().split(/\r?\n/);
  expect(csv[0]).toContain("华侨城站最近直线距离");
  expect(csv.slice(1).map(row => Number(row.split(",").pop().replaceAll('"', "")))).toEqual(check.values);
  await p.locator("#directoryEntries button").first().click();
  await expect(p.locator("#focusedCommunity")).toBeVisible();
  await p.locator("#dossierShareBtn").click();
  expect(new URL(p.url()).searchParams.get("near")).toBe(check.link);
  await p.reload();
  await settled(p);
  await expect(p.locator("#focusedCommunity")).toBeVisible({ timeout: 15000 });
  expect(await p.evaluate(() => [stopTarget?.name, rulesForLink()])).toEqual(["华侨城", check.link]);
  await p.goto("/?lng=113.98&lat=22.53&z=860&near=stop.800.11300000.2200000");
  await settled(p);
  expect(await p.evaluate(() => rulesForLink())).toBe("");
});

test("窄屏从车站查看附近地铁口，往返保留线路、站旁筛选和焦点", async ({ app: p }) => {
  await p.setViewportSize({ width: 320, height: 600 });
  await choose(p, "深圳海上世界");
  const toggle = p.locator("#exitToggle");
  await expect(toggle).toBeVisible();
  await p.selectOption("#stationLine", { index: 1 });
  await p.selectOption("#stationRadius", "800");
  const from = () => p.evaluate(() => [selectedRail.node.key, selectedRail.entry.route.line.n, state.scale, rulesForLink()]);
  const before = await from();
  const expected = await p.evaluate(() => {
    const { lon, lat } = selectedRail.node;
    return queryNearbyLivingCircle(lon, lat, .3).exit.map(({ lon, lat, distM }) => [lon, lat, distM]);
  });
  expect(expected.length).toBeGreaterThan(1);
  const exposed = el => {
    const b = el.getBoundingClientRect();
    return el.contains(el.ownerDocument.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2));
  };
  expect(await toggle.evaluate(exposed)).toBe(true);
  await toggle.click();
  const items = p.locator("#exitList button");
  await expect(items).toHaveCount(expected.length);
  await expect(p.locator(".exitHint")).toContainText("可能含邻站");
  expect(await items.locator("span").allTextContents().then(list => list.map(t => Number(t.match(/\d+/)[0]))))
    .toEqual(expected.map(([, , m]) => m));
  const picked = items.nth(1);
  await picked.click();
  await expect(p.locator("#featureType")).toContainText("地铁出入口");
  await expect(p.locator("#featureSource")).toHaveAttribute("href", /^https:\/\/www\.openstreetmap\.org\//);
  expect(await p.evaluate(() => [inspectedFeature.lon, inspectedFeature.lat, stopTarget.key, rulesForLink()]))
    .toEqual([expected[1][0], expected[1][1], before[0], before[3]]);
  expect(await p.evaluate(() => state.scale)).toBeGreaterThan(2400);
  const back = p.locator("#stationReturn");
  expect(await back.evaluate(exposed)).toBe(true);
  await back.click();
  await expect(picked).toBeFocused();
  expect(await from()).toEqual(before);
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await toggle.click();
  await p.locator('[data-route-step="1"]').click();
  await expect(p.locator("#featureTitle")).not.toHaveText("海上世界站");
  await expect(back).toBeHidden();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
});

test("缺少周边分片时仍可切换轨道站点，地铁口只提示未收录", async ({ app: p }) => {
  await p.route("**/data/osm/tile-*.json", route => route.abort());
  await choose(p, "深圳海上世界");
  await p.locator("#exitToggle").click();
  await expect(p.locator("#exitList")).toContainText("未收录");
  await expect(p.locator("#exitList button")).toHaveCount(0);
  await p.locator("#exitToggle").click();
  await p.locator('[data-route-step="1"]').click();
  await expect(p.locator("#featureTitle")).not.toHaveText("海上世界站");
});
