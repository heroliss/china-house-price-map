/* global historyState, histDialog, histEl, book, bookDialog, assetQueue */
const fs = require("node:fs");
const { test, expect } = require("./fixture");

const rent = "sz-rent-2022", village = "sz-village-2022", sale = "sz-sale-2021";
const rentFile = "**/data/home-history/" + rent + ".json*";

async function loaded(p, key = rent) {
  await p.waitForFunction(k => histDialog.open && historyState.key === k && !historyState.busy && !historyState.failed, key);
}

test("官方表按需打开，保留同城地区和原查价条件，翻页、分类与价格排序只作用于本表", async ({ app: p }) => {
  const opened = [];
  p.on("request", r => { if (r.url().includes("/home-history/")) opened.push(r.url()); });
  await p.goto("/?lookup=sz&district=南山");
  await p.waitForFunction(() => bookDialog.open && !book.busy && book.hits.length);
  const original = await p.evaluate(() => book.hits.length);
  expect(opened).toHaveLength(0);
  await p.locator("#openHistoryBook").click();
  await loaded(p);
  expect(opened).toHaveLength(1);
  await expect(p.locator("#historyCount")).toHaveText("748 条");
  await expect(p.locator("#historyPublisher")).toContainText("2022 年 · 元/㎡·月");
  await expect(p.locator("#historyOrder")).toBeDisabled();
  await p.locator("#historyNext").click();
  await expect(p.locator("#historyRange")).toHaveText("16–30 / 748");
  await p.selectOption("#historyType", "1");
  await p.selectOption("#historyOrder", "low");
  expect(await p.evaluate(() => historyState.hits.every((r, i, rows) => r.values[1] > 0 &&
    (!i || rows[i - 1].values[1] <= r.values[1])) && historyState.first === 0)).toBeTruthy();
  await p.selectOption("#historyEdition", village);
  await loaded(p, village);
  await expect(p.locator("#historyCount")).toHaveText("49 条");
  await expect(p.locator("#historyPublisher")).toContainText("2022 年 · 元/月");
  await expect(p.locator("#historyOrder")).toBeDisabled();
  await expect(p.locator("#historyRows li").first().locator("dd")).toHaveCount(4);
  await p.selectOption("#historyEdition", sale);
  await loaded(p, sale);
  await expect(p.locator("#historyCount")).toHaveText("699 条");
  await expect(p.locator("#historyType")).toBeHidden();
  await expect(p.locator("#historyOrder")).toBeEnabled();
  await p.keyboard.press("Escape");
  await expect(p.locator("#historyBook")).toBeHidden();
  await expect(p.locator("#openHistoryBook")).toBeFocused();
  expect(await p.evaluate(() => book.hits.length)).toBe(original);
});

test("同名村多行、整套月租、分享和失效链接可区分，手动复制仅包含公开序号", async ({ app: p }) => {
  await p.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: null, configurable: true }));
  await p.goto("/?history=" + village);
  await loaded(p, village);
  await p.fill("#historyQuery", "深圳市宝安区新桥街道黄埔村");
  await expect(p.locator("#historyRows li")).toHaveCount(2);
  await expect(p.locator("#historyRows li").first()).toContainText("同名有多行");
  await expect(p.locator("#historyRows li").last()).toContainText("第 63 页");
  await expect(p.locator("#historyRows li").last().locator("a")).toHaveAttribute("href", /\/main\/village\?page=2$/);
  await p.locator("[data-history-copy]").first().click();
  const url = new URL(await p.getByLabel("历史表分享链接").inputValue());
  expect([...url.searchParams.keys()]).toEqual(["history", "entry"]);
  await p.goto(url.href);
  await loaded(p, village);
  await expect(p.locator("#historyRows li")).toHaveCount(1);
  await expect(p.locator("#historyRows dd").first()).toHaveText("503");
  await p.goto("/?history=" + sale + "&entry=-1");
  await loaded(p, sale);
  await expect(p.locator("#historyMessage")).toContainText("本表没有");
  await expect(p.locator("#historyExport")).toBeDisabled();
  await p.locator("#historyReset").click();
  await p.fill("#historyQuery", "中南大院");
  await expect(p.locator("#historyRows li")).toHaveCount(2);
  await expect(p.locator("#historyRows a").last()).toHaveAttribute("href", /#page=12$/);
  await expect(p.locator("#historyRows li").last()).toContainText("第 502 项");
});

test("四市历史资料用原表行政区，CSV 区分未列值并注明年份、单位、页码和来源", async ({ app: p }) => {
  await p.goto("/?history=" + rent + "&entry=1");
  await loaded(p);
  await expect(p.locator("#historyRows dd")).toHaveText(["—", "57", "—"]);
  const [download] = await Promise.all([p.waitForEvent("download"), p.locator("#historyExport").click()]);
  const csv = fs.readFileSync(await download.path(), "utf8").split("\r\n");
  expect(csv).toHaveLength(2);
  expect(csv[0]).toContain("原序号");
  expect(csv[1]).toContain('"元/㎡·月","","57","","深圳市住建局","1"');
  expect(csv[1]).toContain("https://zjj.sz.gov.cn/");
  expect(csv[1]).toContain("?history=" + rent + "&entry=1");
  await p.fill("#historyQuery", "大鹏新区");
  expect(await p.evaluate(() => historyState.hits.length > 0 && historyState.hits.every(r => r.district === "大鹏新区"))).toBeTruthy();
  for (const [key, place] of [["jm-rent-2025", "蓬江"], ["gz-rent-2025", "荔湾"], ["zs-rent-2024", "翠亨新区"]]) {
    await p.selectOption("#historyEdition", key);
    await loaded(p, key);
    await expect(p.locator("#historyQuery")).toHaveValue("");
    await p.selectOption("#historyDistrict", place);
    await expect(p.locator("#historyRows li").first()).toContainText(place);
    await expect(p.locator("#historyRows a").first()).toHaveAttribute("href", /#page=\d+$/);
  }
});

test("错版文件可重试，迟到的资料不能覆盖已切换的版本和区县", async ({ app: p }) => {
  let release, requested;
  const wait = new Promise(resolve => { release = resolve; });
  const active = new Promise(resolve => { requested = resolve; });
  await p.route(rentFile, r => r.fulfill({ json: { key: village, rows: [] } }), { times: 1 });
  await p.goto("/?history=" + rent + "&district=南山");
  await expect(p.locator("#historyReset")).toHaveText("重试");
  await expect(p.locator("#historyExport")).toBeDisabled();
  await p.locator("#historyReset").click();
  await loaded(p);
  await expect(p.locator("#historyDistrict")).toHaveValue("南山");
  await p.route("**/data/home-history/" + village + ".json*", async r => {
    requested();
    await wait;
    await r.continue();
  });
  await p.selectOption("#historyEdition", village);
  await active;
  await p.selectOption("#historyEdition", sale);
  await loaded(p, sale);
  release();
  await p.waitForFunction(() => !assetQueue.has("data/home-history/sz-village-2022.json"));
  await expect(p.locator("#historyCount")).toHaveText("699 条");
  expect(await p.evaluate(() => [histEl("Edition").value, historyState.spec.sale])).toEqual([sale, true]);
});

test("短屏历史表可展开说明、查看记录和操作末页", async ({ app: p }) => {
  await p.goto("/?history=" + village + "&district=南山");
  await loaded(p, village);
  for (const [width, height] of [[320, 568], [390, 610], [600, 350], [844, 390]]) {
    await p.setViewportSize({ width, height });
    await p.locator("#historyBook details:not([open]) summary").click();
    const layout = await p.evaluate(() => [
      histDialog.scrollWidth - histDialog.clientWidth,
      histEl("Rows").scrollWidth - histEl("Rows").clientWidth,
      histEl("Rows").clientHeight,
    ]);
    expect(layout[0]).toBeLessThanOrEqual(1);
    expect(layout[1]).toBeLessThanOrEqual(1);
    expect(layout[2]).toBeGreaterThanOrEqual(120);
    await p.locator("#historyNext").click();
    await expect(p.locator("#historyRange")).toHaveText("16–30 / 49");
    await p.locator("#historyPrev").click();
    await p.locator("#historyBook summary").click();
  }
});

test("地区详情直达原区历史表，版本切换保留大鹏，新旧区划不匹配时不显示其他区的价格", async ({ app: p }) => {
  await p.goto("/?region=深圳市%7C南山区&province=广东&metric=estRent&layout=two");
  const launch = p.locator('[data-history-local="sz-rent-2022"]');
  await launch.click();
  await loaded(p);
  await expect(p.locator("#historyDistrict")).toHaveValue("南山");
  await p.selectOption("#historyDistrict", "大鹏新区");
  await p.selectOption("#historyEdition", sale);
  await loaded(p, sale);
  await expect(p.locator("#historyDistrict")).toHaveValue("大鹏");
  await p.selectOption("#historyEdition", village);
  await loaded(p, village);
  await expect(p.locator("#historyDistrict")).toHaveValue("大鹏新区");
  await p.locator("#historyClose").click();
  await expect(launch).toBeFocused();
  await p.goto("/?history=jm-rent-2025&district=台山");
  await loaded(p, "jm-rent-2025");
  await expect(p.locator("#historyMessage")).toContainText("原表未单列");
  await expect(p.locator("#historyRows li")).toHaveCount(0);
  await p.locator("#historyReset").click();
  await expect(p.locator("#historyCount")).toHaveText("731 条");
  await p.goto("/?region=东莞市%7C东城街道&province=广东&metric=estRent");
  await expect(p.getByText(/莞租一键查/)).toHaveAttribute("href", "https://zjj.dg.gov.cn/gkmlpt/content/4/4523/post_4523404.html");
});
