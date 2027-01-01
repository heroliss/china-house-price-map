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
