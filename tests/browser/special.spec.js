/* global book, bookDialog, bookLinks, bookEvidence, bookMapUrl, lookup */
const fs = require("node:fs");
const { test, expect } = require("./fixture");

async function waitForBook(p, code = "sz") {
  await p.waitForFunction(k => bookDialog.open && !book.busy && book.items[0]?.h.code === k, code);
}

test("单列项目保留各自公告或用途说明，不进入常规查价、价格排名或买租配对", async ({ app: p }) => {
  await p.goto("/?lookup=sz");
  await waitForBook(p);
  expect(await p.evaluate(() => [...book.items, ...book.undated].every(r => !r.review && !r.h.usage && !r.h.program && !r.h.village))).toBeTruthy();
  for (const key of ["program", "usage", "village"]) {
    await p.selectOption("#lookupLocation", key);
    await expect(p.locator('[data-book="both"]')).toBeDisabled();
    await expect(p.locator(".bookReview")).toContainText("单列");
    await expect(p.locator(".bookReview a").first()).toHaveAttribute("href", /^https:\/\//);
    expect(await p.evaluate(k => book.hits.length > 0 && book.hits.every(t =>
      t.record.review.scope === k && t.home[k] && !t.both && !bookMapUrl(t) &&
      bookEvidence(t).length && new URL(bookLinks(t)).searchParams.get("review") === k), key)).toBeTruthy();
    await p.locator('[data-book="rent"]').click();
    await expect(p.locator('#lookupOrder option[value="low"]')).toHaveCount(0);
    await p.locator('[data-book="all"]').click();
  }
  await p.selectOption("#lookupLocation", "");
  await expect(p.locator('[data-book="both"]')).toBeEnabled();
  await p.locator('[data-book="both"]').click();
  await expect(p.locator("#lookupLocation optgroup")).toBeDisabled();
  await p.selectOption("#lookupCity", "gz");
  await waitForBook(p, "gz");
  await expect(p.locator("#lookupLocation optgroup")).toHaveCount(0);
});

test("常规目录搜不到完整名称时可选择单列结果，导出和分享保留项目提示", async ({ app: p }) => {
  await p.goto("/?lookup=sz&district=南山");
  await waitForBook(p);
  await p.fill("#lookupQuery", "光前村");
  await expect(p.locator("#lookupCount")).toContainText("0 条");
  await p.locator("[data-book-scope]").click();
  await expect(p.locator("#lookupLocation")).toHaveValue("village");
  await expect(p.locator(".bookReview")).toContainText("桃源街道");
  const link = await p.evaluate(() => bookLinks(book.hits[0]));
  const [download] = await Promise.all([p.waitForEvent("download"), p.locator("#lookupExport").click()]);
  const file = fs.readFileSync(await download.path(), "utf8");
  expect(file).toContain("单列项目");
  expect(file).toContain(link);
  expect(file).toContain("深圳市住建局 · 2022 年");
  await p.goto(link);
  await waitForBook(p);
  await expect(p.locator(".bookHeading h3")).toHaveText("光前村");
  await expect(p.locator("#lookupLocation")).toHaveValue("village");
  await p.goto(link.replace("review=village", "review=other"));
  await waitForBook(p);
  await expect(p.locator(".lookupWarn")).toContainText("已变动");
  await expect(p.locator(".bookHeading")).toHaveCount(0);
});

test("单列项目未标日期的房源仍需明确选择，切换城市会退出单列模式", async ({ app: p }) => {
  await p.goto("/?lookup=sz&review=village&kind=rent&undated=1");
  await waitForBook(p);
  await expect(p.locator("#lookupLocation")).toBeDisabled();
  await expect(p.locator("#lookupLocation")).toHaveValue("village");
  expect(await p.evaluate(() => book.hits.length > 0 && book.hits.every(t => t.record.undated &&
    t.record.review.scope === "village" && !t.both && !t.group.example.date && !bookMapUrl(t)))).toBeTruthy();
  await p.selectOption("#lookupDays", "");
  await expect(p.locator("#lookupLocation")).toBeEnabled();
  await expect(p.locator("#lookupLocation")).toHaveValue("village");
  await p.selectOption("#lookupCity", "dg");
  await waitForBook(p, "dg");
  await expect(p.locator("#lookupLocation")).toHaveValue("");
  await p.selectOption("#lookupLocation", "usage");
  await expect(p.locator(".bookReview a")).toHaveCount(2);
  await expect(p.locator(".bookReview")).toContainText("不能据此判断");
});

test("窄屏连续多次按 Escape 均回到原结果，再按才关闭", async ({ app: p }) => {
  await p.setViewportSize({ width: 320, height: 568 });
  await p.goto("/?lookup=sz&review=program");
  await waitForBook(p);
  for (let i = 0; i < 3; i++) {
    const row = p.locator(".bookRow").nth(i);
    await row.click();
    await expect(p.locator(".bookReview")).toBeVisible();
    await p.keyboard.press("Escape");
    await expect(row).toBeFocused();
    expect(await p.evaluate(() => lookup("List").scrollWidth - lookup("List").clientWidth)).toBeLessThanOrEqual(1);
  }
  await p.keyboard.press("Escape");
  await expect(p.locator("#homeLookup")).toBeHidden();
});

test("项目资料独立于房源补充目录，可按季报核对项目和原文，回到成交时才加载", async ({ app: p }) => {
  let calls = 0;
  await p.route("**/data/home-lookup/sz.json*", route => { calls++; return route.abort(); });
  await p.goto("/?lookup=sz&kind=notice&review=program");
  await waitForBook(p);
  await expect(p.locator("#lookupTitle")).toHaveText("项目资料");
  await expect(p.locator(".lookupWarn")).toBeHidden();
  await expect(p.locator("#lookupMinimum")).toBeHidden();
  await expect(p.locator("#lookupOrder option[value=low]")).toHaveCount(0);
  await p.selectOption("#lookupSubject", "operation");
  await expect(p.locator(".bookRow")).toHaveCount(6);
  await p.fill("#lookupQuery", "招商桃花园五期");
  await expect(p.locator(".bookRow")).toHaveCount(1);
  await expect(p.locator(".noticeCard")).toContainText("100.63 元/㎡·月");
  await expect(p.locator(".noticeCard")).toContainText("1、2、5 栋");
  const info = await p.evaluate(() => ({ link: bookLinks(book.hits[0]), map: bookMapUrl(book.hits[0]),
    isNotice: book.hits[0].record.info, hasPrice: !!book.hits[0].group }));
  expect(info.isNotice).toBe(true);
  expect(info.hasPrice).toBe(false);
  expect(info.map).toContain("osm=245050368");
  expect(info.map).not.toContain("evidence");
  expect(info.link).toContain("kind=notice");
  const [download] = await Promise.all([p.waitForEvent("download"), p.locator("#lookupExport").click()]);
  const csv = fs.readFileSync(await download.path(), "utf8");
  expect(csv).toContain("2026Q3");
  expect(csv).toContain("期内签约");
  expect(csv).toContain("100.63");
  expect(csv).toContain(info.link);
  expect(csv).not.toContain("价格类别");
  await p.goto(info.link);
  await waitForBook(p);
  await expect(p.locator(".bookHeading h3")).toHaveText("招商·桃花园五期");
  expect(calls).toBe(0);
  await p.click("#lookupInfo");
  await expect(p.locator(".lookupWarn")).toContainText("补充目录");
  expect(calls).toBe(1);
  await p.goto(info.map);
  await expect(p.locator(".restrictedOffer").first()).toContainText("100.63 元/㎡·月");
});

test("原名可找无价公告，特殊项目只在明确切换后列出样本，不向城区价格注入参考值", async ({ app: p }) => {
  await p.setViewportSize({ width: 320, height: 568 });
  await p.goto("/?lookup=sz&district=南山");
  await waitForBook(p);
  await p.fill("#lookupQuery", "壹栈人才公寓山前");
  await expect(p.locator(".bookRow")).toHaveCount(0);
  await p.click("[data-book-info]");
  await expect(p.locator("#lookupTitle")).toHaveText("项目资料");
  await p.locator(".bookRow").first().click();
  await expect(p.locator(".noticeCard")).toContainText("山前");
  await expect(p.locator("[data-notice-quote]")).toHaveCount(0);
  await p.click("#lookupBack");
  await p.selectOption("#lookupLocation", "village");
  await p.fill("#lookupQuery", "光前村");
  await p.locator(".bookRow").first().click();
  await expect(p.locator(".noticeCaution")).toContainText("历史对照");
  await p.click("[data-notice-quote]");
  await expect(p.locator("#lookupTitle")).toHaveText("小区查价");
  await expect(p.locator(".bookHeading h3")).toHaveText("光前村");
  await expect(p.locator(".bookCard").first()).toBeVisible();
  await p.click("#lookupBack");
  await p.click("#lookupInfo");
  await p.selectOption("#lookupCity", "gz");
  await waitForBook(p, "gz");
  await expect(p.locator("#lookupInfo")).toBeHidden();
  await expect(p.locator(".lookupKinds")).toBeVisible();
  await expect(p.locator("#lookupTitle")).toHaveText("小区查价");
});

test("保障配租原名按公告和对象核对，不能虚构地图轮廓、市场价或出现在常规目录", async ({ app: p }) => {
  await p.goto("/?lookup=sz&kind=notice&review=program&district=南山&project=龙海家园1-8栋");
  await waitForBook(p);
  await expect(p.locator(".bookHeading h3")).toHaveText("龙海家园1-8栋");
  await expect(p.locator(".noticeCard")).toContainText("配租标准 47.4 元/㎡·月");
  await expect(p.locator(".noticeCard")).toContainText("物业管理费 3.2 元/㎡·月");
  await expect(p.locator(".noticeCard")).toContainText("前海重点人才");
  await expect(p.locator(".noticeCard a")).toHaveAttribute("href", /qh\.sz\.gov\.cn\/.+12943268/);
  await expect(p.locator(".bookLocate")).toHaveCount(0);
  const [download] = await Promise.all([p.waitForEvent("download"), p.locator("#lookupExport").click()]);
  const csv = fs.readFileSync(await download.path(), "utf8");
  expect(csv).toContain("物业管理费(元/㎡·月)");
  expect(csv).toContain("47.4");
  expect(csv).not.toContain("23.1 元");
  await p.fill("#lookupQuery", "龙海家园");
  await expect(p.locator(".bookHeading h3")).toHaveText("龙海家园");
  await expect(p.locator(".noticeCard")).toContainText("23.1 元/㎡·月");
  await expect(p.locator(".noticeCard")).not.toContainText("47.4 元/㎡·月");
  await expect(p.locator(".bookLocate")).toHaveAttribute("href", /osm=497373354/);
  await p.fill("#lookupQuery", "创智云城4栋AB座");
  await expect(p.locator(".noticeCard")).toContainText("非居住用途改建");
  await expect(p.locator(".noticeCard")).toContainText("48.6 元/㎡·月");
  await expect(p.locator(".bookLocate")).toHaveCount(0);
  await p.click("#lookupInfo");
  await waitForBook(p);
  await expect(p.locator("#lookupTitle")).toHaveText("小区查价");
  await expect(p.locator(".bookRow")).toHaveCount(0);
});

test("同名项目的整租不可套用特定楼栋的配租标准，详情和导出保留核查依据", async ({ app: p }) => {
  const original = require("../../data/home-lookup/sz.json");
  const sample = { amount: 6240, area: null, rooms: 1, source: "istay",
    id: "5a6e7785-ce7f-4fd9-8b78-5130d4109550", date: "2026-07-17" };
  const home = { sk: "深圳|南山", name: "创智云城", layouts: { one: {
    value: 6240, min: 6240, max: 6240, count: 1, istay: 1, first: sample.date, last: sample.date,
    at: "2027-01-02", example: sample } } };
  await p.route("**/data/home-lookup/sz.json*", route => route.fulfill({ json: { ...original, homes: [home] } }));
  await p.goto("/?lookup=sz&district=南山&kind=rent&rooms=1&project=创智云城");
  await waitForBook(p);
  await expect(p.locator(".bookHeading h3")).toHaveText("创智云城");
  await expect(p.locator(".bookReview")).toContainText("创智云城4栋AB座");
  await expect(p.locator(".bookReview")).toContainText("不能套用公告租金");
  await expect(p.locator(".bookReview a")).toHaveAttribute("href", /szns\.gov\.cn\/.+13070856/);
  await expect(p.locator(".bookLocate, .noticeCard")).toHaveCount(0);
  await expect(p.locator(".bookCard").first()).toContainText("整租");
  await expect(p.locator("#lookupDetail")).not.toContainText("48.6 元");
  const [download] = await Promise.all([p.waitForEvent("download"), p.locator("#lookupExport").click()]);
  const csv = fs.readFileSync(await download.path(), "utf8");
  expect(csv).toContain("不能套用公告租金");
  expect(csv).toContain("13070856.html");
  expect(csv).toContain("仅有名称");
  expect(csv).not.toContain("48.6 元");
});
