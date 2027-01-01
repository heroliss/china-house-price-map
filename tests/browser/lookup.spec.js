/* global book, bookDialog, bookEvidence, bookLinks, bookMapUrl, bookReaders, document, marketCache, selectedMicroCompound, HomeMarket, lookup, innerWidth, activeSampleScope, saleDays, leaseDays */
const fs = require("node:fs");
const { test, expect } = require("./fixture");

const dialog = "#homeLookup";
const sz = "**/data/home-lookup/sz.json*";

async function waitForCity(p, code = "sz") {
  await p.waitForFunction(cc => bookDialog.open && !book.busy && !book.failed && book.items.length &&
    book.items[0].h.code === cc, code);
}

async function results(p, query = "lookup=sz") {
  await p.goto("/?" + query);
  await waitForCity(p, new URLSearchParams(query).get("lookup"));
}

async function csvRows(p) {
  const [download] = await Promise.all([p.waitForEvent("download"), p.locator("#lookupExport").click()]);
  return fs.readFileSync(await download.path(), "utf8").replace(/^\uFEFF/, "").split("\r\n");
}

test("小区查价按需加载，目录没有地块也能回查原价和证据，关闭后不影响地图", async ({ app: p }) => {
  const urls = [];
  p.on("request", r => { if (r.url().includes("data/home-lookup/")) urls.push(r.url()); });
  await p.goto("/?lng=113.9238&lat=22.4937&z=1050");
  await p.waitForFunction(() => marketCache.has("sz") && !!document.querySelector("#openHomeLookup"));
  expect(urls).toHaveLength(0);
  const size = await p.evaluate(() => marketCache.get("sz").size);
  await p.locator("#openHomeLookup").click();
  await waitForCity(p);
  await expect(p.locator(dialog)).toBeVisible();
  await expect(p.locator("#lookupQuery")).toBeFocused();
  await p.locator("#lookupDistrict").selectOption("南山");
  await p.locator("#lookupLocation").selectOption("extra");
  const row = await p.evaluate(() => {
    const t = book.hits[0];
    return { name: t.home.name, n: book.hits.length, map: bookMapUrl(t), ids: book.hits.some(r => !!r.home.ids),
      shared: bookLinks(t), urls: bookEvidence(t).map(g => g.url) };
  });
  expect(row.n).toBeGreaterThan(100);
  expect(row.map).toBe("");
  expect(row.ids).toBe(false);
  expect(row.urls.every(href => href.startsWith("https://"))).toBeTruthy();
  await expect(p.locator("#lookupDetail")).toContainText("尚未核定地图位置");
  await expect(p.locator(".bookLocate")).toHaveCount(0);
  await expect(p.locator(".bookSources a").first()).toHaveAttribute("href", row.urls[0]);
  await p.locator("#lookupQuery").fill("深圳市南山区" + row.name);
  await expect(p.locator(".bookHeading h3")).toHaveText(row.name);
  await p.locator("#lookupClose").click();
  await expect(p.locator(dialog)).not.toBeVisible();
  await expect(p.locator("#openHomeLookup")).toBeFocused();
  expect(await p.evaluate(() => marketCache.get("sz").size)).toBe(size);
  await p.locator("#openHomeLookup").click();
  await waitForCity(p);
  expect(urls).toHaveLength(1);
  await expect(p.locator("#lookupQuery")).toHaveValue("");
});

test("近期整租按室数重算和排序，价差、明细、分页、CSV 和独立分享链接一致", async ({ app: p }) => {
  await results(p, "lookup=sz&kind=rent&district=南山&days=90&rooms=2&min=3&private=不得分享&lng=113.8");
  await expect(p.locator("#lookupRooms")).toHaveValue("2");
  await expect(p.locator("#lookupDays")).toHaveValue("90");
  await expect(p.locator("#lookupMinimum")).toHaveAttribute("aria-pressed", "true");
  await p.locator("#lookupOrder").selectOption("low");
  await p.locator('[data-book="rent"]').click();
  await expect(p.locator("#lookupRooms")).toHaveValue("2");
  const metrics = await p.evaluate(() => {
    const hits = book.hits;
    return { n: hits.length, first: hits[0].home.name, value: hits[0].group.value, ordered: hits.every((t, i) =>
      t.record.district === "南山" && t.group.example.rooms === 2 && t.group.count >= 3 &&
      t.unit === "元/月" && (!i || t.group.value >= hits[i - 1].group.value) &&
      t.group.first && t.group.last && t.group === t.home.layouts.two) };
  });
  expect(metrics.ordered).toBeTruthy();
  expect(metrics.n).toBeGreaterThan(12);
  const csv = await csvRows(p);
  expect(csv).toHaveLength(metrics.n + 1);
  expect(csv[0]).toContain("挂牌回溯天数");
  expect(csv[0]).toContain("查价链接");
  expect(csv.slice(1).every(s => s.includes("2 室整租") && s.includes("元/月") && !s.includes("元/㎡") &&
    !s.includes("private") && s.includes("days=90") && s.includes("min=3"))).toBeTruthy();
  expect(csv[1]).toContain(metrics.first);
  expect(csv[1]).toContain(String(metrics.value));
  await p.locator("#lookupNext").click();
  await expect(p.locator("#lookupPage")).toContainText("13–");
  await p.locator(".bookRow").nth(1).click();
  const share = await p.evaluate(() => {
    const r = book.hits[book.focus];
    return { url: bookLinks(r), value: r.group.value, name: r.home.name };
  });
  expect([...new URL(share.url).searchParams.keys()].sort()).toEqual(["days", "district", "kind", "lookup", "min", "project", "rooms"]);
  await p.goto(share.url);
  await waitForCity(p);
  await expect(p.locator(".bookHeading h3")).toHaveText(share.name);
  await expect(p.locator(".bookCard.chosen")).toContainText("2 室整租");
  expect(await p.evaluate(() => book.hits[book.focus].group.value)).toBe(share.value);
});

test("查价不把整套月租混入每平方米月租，挂牌时段有独立口径", async ({ app: p }) => {
  await results(p, "lookup=sz&kind=rent");
  await p.locator("#lookupOrder").selectOption("low");
  expect(await p.evaluate(() => book.hits.every((t, i) => t.unit === "元/㎡·月" && HomeMarket.hasDates(t.group) &&
    t.home.rent === t.group && (!i || t.group.value >= book.hits[i - 1].group.value)))).toBe(true);
  await p.locator("#lookupDays").selectOption("30");
  for (const kind of ["rent", "ask"]) {
    await p.locator('[data-book="' + kind + '"]').click();
    expect(await p.evaluate(k => {
      const byName = new Map(book.items.map(t => [t.key, t]));
      let reduced = 0;
      for (const item of book.hits) {
        const full = byName.get(item.record.key).h;
        const g = HomeMarket.forWindow(full, 30, k)[k];
        if (!g || item.group !== g || g.count > full[k].count) return -1;
        if (g.count < full[k].count) reduced++;
      }
      return reduced;
    }, kind)).toBeGreaterThan(0);
  }
  await p.locator('[data-book="both"]').click();
  await expect(p.locator("#lookupDays")).toBeHidden();
  await expect(p.locator("#lookupMinimum")).toBeHidden();
  expect(await p.evaluate(() => book.hits.length > 0 && book.hits.every(t => !t.filter.days && t.both &&
    (t.home.ask || t.source) && (t.record.rent || t.record.layouts.length)))).toBe(true);
  await p.locator("#lookupQuery").fill("<script>无记录</script>");
  await expect(p.locator("#lookupExport")).toBeDisabled();
  await expect(p.locator("#lookupDetail")).toBeEmpty();
  await p.locator("[data-book-reset]").click();
  await expect(p.locator("#lookupExport")).toBeEnabled();
  await expect(p.locator('[data-book="all"]')).toHaveAttribute("aria-pressed", "true");
});

test("从查价回到季度成交或带日期的挂牌，同一地块和统计口径均能复原", async ({ app: p }) => {
  for (const params of ["kind=deal&quarter=2026Q4", "kind=ask&days=90", "kind=rent&rooms=2&days=30"]) {
    await results(p, "lookup=sz&district=南山&" + params);
    await p.selectOption("#lookupLocation", "map");
    const row = await p.evaluate(() => {
      const t = book.hits.find(r => bookMapUrl(r));
      return { id: t.home.ids[0], url: bookMapUrl(t), name: t.home.name, value: t.group.value, kind: t.primary };
    });
    const href = new URL(row.url);
    expect(href.searchParams.get("region")).toBe("深圳|南山");
    expect(href.searchParams.get("osm")).toBe(String(row.id));
    expect(href.searchParams.has("project")).toBeFalsy();
    if (row.kind === "deal") {
      await expect(p.locator(".bookCard.chosen")).toContainText("四季度成交");
      expect(href.searchParams.get("quarter")).toBe("2026Q4");
    }
    await p.goto(row.url);
    await p.waitForFunction(id => selectedMicroCompound?.osmId === id && !!selectedMicroCompound.market, row.id);
    const origin = await p.evaluate(k => {
      const h = selectedMicroCompound.market;
      return [h.name, activeSampleScope(), k === "rent" ? leaseDays : saleDays,
        k === "rent" ? h.layouts.two.value : k === "ask" ? h.ask.value : h[HomeMarket.dealKey(h)].value];
    }, row.kind);
    expect(origin).toEqual([row.name, { deal: "deals", ask: "verified", rent: "layout" }[row.kind],
      { deal: 0, ask: 90, rent: 30 }[row.kind], row.value]);
  }
});

test("租赁签约须单独选室数才能按价排序，跳回地图展开相同室数，不冒充整租", async ({ app: p }) => {
  await results(p, "lookup=bj&kind=signed&min=3");
  await expect(p.locator('#lookupOrder option[value="low"]')).toHaveCount(0);
  await p.selectOption("#lookupRooms", "2");
  await p.selectOption("#lookupOrder", "high");
  const row = await p.evaluate(() => {
    const t = book.hits.find(r => bookMapUrl(r) && r.home.rent) || book.hits.find(r => bookMapUrl(r));
    return { url: bookMapUrl(t), id: t.home.ids[0], all: book.hits.every(x =>
      x.group.rooms === 2 && x.group.count >= 3 && x.primary === "signed" && x.unit === "元/月" &&
      bookEvidence(x, false).length === 1) };
  });
  expect(row.all).toBe(true);
  await expect(p.locator(".bookCard.chosen")).toContainText("未说明整租或合租");
  await p.goto(row.url);
  await p.waitForFunction(id => selectedMicroCompound?.osmId === id, row.id);
  await expect(p.locator("details.signedRent[open] .signedFocus").first()).toContainText("2 室");
});

test("查价补充目录批次不符可回退和重试，切换城市会丢弃迟到的旧请求", async ({ app: p }) => {
  let badge = 0;
  await p.route(sz, async r => {
    if (badge++) return r.continue();
    return r.fulfill({ json: { schema: 1, token: "000000000000000000000000", code: "sz", city: "深圳", homes: [] } });
  });
  await p.goto("/?lookup=sz");
  await expect(p.locator(".lookupWarn")).toContainText("补充目录未加载或版本不符");
  expect(await p.evaluate(() => book.items.length > 0 && book.items.every(r => !!r.h.ids))).toBeTruthy();
  await p.locator("#lookupRetry").click();
  await waitForCity(p);
  await expect(p.locator(".lookupWarn")).not.toBeVisible();
  expect(badge).toBe(2);
  let release;
  const deferred = new Promise(resolve => { release = resolve; });
  const request = p.waitForRequest("**/data/home-lookup/bj.json*");
  await p.route("**/data/home-lookup/bj.json*", async route => {
    await deferred;
    return route.continue();
  });
  await p.selectOption("#lookupCity", "bj");
  await request;
  const response = p.waitForResponse("**/data/home-lookup/bj.json*");
  await p.selectOption("#lookupCity", "sh");
  await waitForCity(p, "sh");
  release();
  await response;
  await p.waitForFunction(() => !book.busy && bookReaders.has("sh"));
  await expect(p.locator("#lookupCaption")).toContainText("上海");
  await expect(p.locator("#lookupDistrict")).toHaveValue("");
  expect(await p.evaluate(() => book.hits.every(t => t.home.code === "sh"))).toBeTruthy();
});

test("窄屏可查明细、原路返回和关闭，过期分享不自动代选相似小区", async ({ app: p }) => {
  await p.emulateMedia({ colorScheme: "dark" });
  await p.setViewportSize({ width: 320, height: 568 });
  await results(p, "lookup=sz&district=不存在&project=花园");
  await expect(p.locator(".lookupWarn")).toContainText("记录已变动");
  await expect(p.locator("#lookupDistrict")).toHaveValue("");
  await expect(p.locator("#lookupDetail")).toBeEmpty();
  await p.locator("#lookupClear").click();
  await p.locator('[data-book="rent"]').click();
  await p.selectOption("#lookupRooms", "2");
  await p.selectOption("#lookupDays", "90");
  await p.locator("#lookupMinimum").click();
  for (const [width, height] of [[320, 568], [667, 375], [844, 390], [390, 844]]) {
    await p.setViewportSize({ width, height });
    expect(await p.evaluate(() => bookDialog.scrollWidth <= bookDialog.clientWidth + 1 &&
      bookDialog.scrollHeight <= bookDialog.clientHeight + 1 && lookup("List").offsetHeight > 104 &&
      document.body.scrollWidth <= innerWidth + 1)).toBeTruthy();
  }
  await p.locator("#lookupNext").click();
  const target = p.locator(".bookRow").nth(2);
  const title = await target.locator("b").first().innerText();
  await target.click();
  await expect(p.locator("#lookupList")).toBeHidden();
  await expect(p.locator(".bookHeading h3")).toHaveText(title);
  await expect(p.locator("#lookupBack")).toBeFocused();
  await p.keyboard.press("Escape");
  await expect(target).toBeFocused();
  await expect(p.locator("#lookupPage")).toContainText("13–");
  await p.keyboard.press("Enter");
  await p.locator("#lookupBack").click();
  await expect(target).toBeFocused();
  await p.keyboard.press("Escape");
  await expect(p.locator(dialog)).toBeHidden();
});

test("分享只带已发布的名称，拒绝过期时段和个人参数，复制受限也能手动选取", async ({ app: p }) => {
  await p.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => { throw Error("无剪贴板权限"); } } });
  });
  await results(p, "lookup=sz&district=南山&kind=deal&quarter=2026Q4&private=私人记录");
  await p.selectOption("#lookupLocation", "extra");
  await p.locator("[data-book-copy]").click();
  const field = p.getByRole("textbox", { name: "查价分享链接" });
  await expect(field).toBeVisible();
  const share = new URL(await field.inputValue());
  expect(share.searchParams.get("private")).toBeNull();
  expect(share.searchParams.get("project")).toBe(await p.locator(".bookHeading h3").innerText());
  expect(share.searchParams.get("quarter")).toBe("2026Q4");
  share.searchParams.set("quarter", "2022Q1");
  await p.goto(share.href);
  await waitForCity(p);
  await expect(p.locator(".lookupWarn")).toContainText("已变动");
  await expect(p.locator("#lookupDetail")).toBeEmpty();
});

test("查价主分片失败不展示上一城市记录，关闭窗口后慢请求不得重新打开", async ({ app: p }) => {
  await results(p);
  await p.route("**/data/home-markets/sh.json*", r => r.abort(), { times: 1 });
  await p.selectOption("#lookupCity", "sh");
  await expect(p.locator(".lookupWarn")).toContainText("行情暂未加载");
  await expect(p.locator(".bookRow")).toHaveCount(0);
  await expect(p.locator("#lookupExport")).toBeDisabled();
  await p.locator("#lookupRetry").click();
  await waitForCity(p, "sh");
  let release;
  const wait = new Promise(r => { release = r; });
  const route = "**/data/home-lookup/bj.json*";
  await p.route(route, async r => { await wait; return r.continue(); });
  const started = p.waitForRequest(route);
  await p.selectOption("#lookupCity", "bj");
  await started;
  await p.locator("#lookupClose").click();
  const done = p.waitForResponse(route);
  release();
  await done;
  await expect(p.locator(dialog)).toBeHidden();
  await expect(p.locator(".bookRow")).toHaveCount(0);
  expect(await p.evaluate(() => book.items.length)).toBe(0);
});

test("买租都有逐行显示整租价格与单位，键盘可跨页对比并回到首行", async ({ app: p }) => {
  await p.goto("/?lookup=sz&district=南山&kind=both");
  await waitForCity(p);
  await expect(p.locator(".bookRent")).toHaveCount(12);
  expect(await p.evaluate(() => [...document.querySelectorAll(".bookRent")].every((cell, i) => {
    const t = book.hits[i].record, g = t.rent || t.layouts[0];
    return cell.textContent.includes(g.value.toLocaleString("zh-CN") + (t.rent ? " 元/㎡·月" : " 元/月") + " · " + g.count + " 套");
  }))).toBe(true);
  await p.locator("#lookupQuery").press("ArrowDown");
  await expect(p.locator('[data-book-open="0"]')).toBeFocused();
  await p.keyboard.press("PageDown");
  await expect(p.locator('[data-book-open="12"]')).toBeFocused();
  await p.keyboard.press("ArrowUp");
  await expect(p.locator('[data-book-open="11"]')).toBeFocused();
  await p.keyboard.press("End");
  const last = await p.evaluate(() => book.hits.at(-1).home.name);
  await expect(p.locator("#lookupDetail h3")).toHaveText(last);
  await p.keyboard.press("Home");
  await expect(p.locator('[data-book-open="0"]')).toBeFocused();
  await p.locator('[data-book="deal"]').click();
  await expect(p.locator(".bookRent")).toHaveCount(0);
});
