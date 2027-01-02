/* global book, bookDialog, bookEvidence, bookLinks, bookMapUrl, bookReaders, document, marketCache, selectedMicroCompound, HomeMarket, lookup, innerWidth, activeSampleScope, activeHomeBand, saleDays, leaseDays */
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

test("地块的相近名称按需查原名，分片缺失不改用同名前缀，重试不改变分期", async ({ page: p }) => {
  let downloads = 0;
  await p.route(sz, route => ++downloads === 1 ? route.abort() : route.continue());
  await p.goto("/?lng=113.931331&lat=22.517429&z=1420&region=深圳市%7C南山区&osm=489130774");
  const link = p.locator(".otherHomeNames a[data-other-home]").first();
  await expect(link).toContainText("海印长城");
  expect(downloads).toBe(0);
  const target = new URL(await link.getAttribute("href"), p.url());
  expect(Object.fromEntries(target.searchParams)).toEqual({ lookup: "sz", district: "南山", project: "海印长城" });
  const before = await p.evaluate(() => [selectedMicroCompound.osmId, selectedMicroCompound.unitPrice]);
  await link.click();
  await expect(p.locator("#lookupRetry")).toBeVisible();
  expect(await p.evaluate(() => book.focus)).toBe(-1);
  await p.locator("#lookupRetry").click();
  await waitForCity(p);
  expect(await p.evaluate(() => {
    const hit = book.hits[book.focus];
    return [hit.record.key, !!hit.record.h.ids, bookMapUrl(hit)];
  })).toEqual(["深圳|南山|海印长城", false, ""]);
  await p.locator("#lookupClose").click();
  await expect(p.locator(dialog)).not.toBeVisible();
  expect(await p.evaluate(() => [selectedMicroCompound.osmId, selectedMicroCompound.unitPrice])).toEqual(before);
});

test("没有直接行情的分区可查总盘，查价前后不借用总盘的价格和样本", async ({ page: p }) => {
  await p.setViewportSize({ width: 390, height: 844 });
  let downloads = 0;
  await p.route(sz, route => { downloads++; return route.continue(); });
  await p.goto("/?lng=113.93102&lat=22.51307&z=1420&region=深圳市%7C南山区&osm=1432741932&metric=resale");
  const link = p.locator(".otherHomeNames a[data-other-home]").first();
  await expect(link).toContainText("后海花园");
  expect(downloads).toBe(0);
  const selection = () => p.evaluate(() => {
    const c = selectedMicroCompound;
    return [c.osmId, c.name, !!c.market?.ask, marketCache.get("sz").has(c.osmId), c.unitPrice];
  });
  const initial = await selection();
  expect(initial.slice(0, 4)).toEqual([1432741932, "后海花园北区", false, false]);
  await link.click();
  await waitForCity(p);
  expect(await p.evaluate(() => {
    const { record } = book.hits[book.focus];
    return [record.key, !!record.h.ids, bookDialog.scrollWidth <= bookDialog.clientWidth];
  })).toEqual(["深圳|南山|后海花园", false, true]);
  await p.keyboard.press("Escape");
  await expect(p.locator(dialog)).toBeVisible();
  await expect(p.locator(dialog)).not.toHaveClass(/reading/);
  await p.locator("#lookupClose").click();
  await expect(p.locator(dialog)).not.toBeVisible();
  expect(await selection()).toEqual(initial);
});

test("南京权属核验房源的出售和整租都按挂牌日筛选，示例与 CSV 回到相应原页", async ({ page: p }) => {
  const { collectOffers } = require("../../scripts/lib/home-samples");
  const base = { name: "示例花园", district: "鼓楼", use: "住宅", verified: true,
    rooms: 2, area: 80, at: "2027-01-02", listAt: "2027-01-02" };
  const offers = collectOffers({ code: "nanjing", listings: [], apartments: [], njBoard: [
    { ...base, kind: "stock", id: "1111111", tenure: "私有房产", quote: 208, date: "2026-12-29" },
    { ...base, kind: "rent", id: "2222222", tenure: "整租", finish: "精装", quote: 4200, date: "2026-12-30" },
  ] });
  const home = { name: base.name, sk: "南京|鼓楼", ...[...offers.values()][0] };
  const original = require("../../data/home-lookup/nanjing.json");
  await p.route("**/data/home-lookup/nanjing.json*", route => route.fulfill({ json: { ...original, homes: [home] } }));
  await p.setViewportSize({ width: 320, height: 640 });
  for (const [kind, source, example] of [
    ["ask", "stock/show/1111111", "208 万元 · 2026-12-29 挂牌"],
    ["rent", "rent/show/2222222", "4,200 元/月 · 2026-12-30 挂牌"],
  ]) {
    await results(p, `lookup=nanjing&district=鼓楼&project=示例花园&kind=${kind}&days=30`);
    await expect(p.locator(dialog)).toHaveClass(/reading/);
    const link = "https://njzl.njfcj.gov.cn/" + source;
    const card = p.locator(`#homeLookup a[href="${link}"]`).first();
    await expect(card).toContainText("南京市租赁监管平台");
    await expect(p.locator(dialog)).toContainText("核验标记只涉及房屋权属");
    expect(await p.evaluate(() => {
      const row = book.hits[book.focus];
      return [row.filter.days, bookMapUrl(row), bookDialog.scrollWidth <= bookDialog.clientWidth];
    })).toEqual([30, "", true]);
    await p.keyboard.press("Escape");
    const csv = await csvRows(p);
    expect(csv[1]).toContain(link);
    expect(csv[1]).toContain("南京市租赁监管平台");
    expect(csv[1]).toContain(example);
    expect(csv[1]).toContain("价格由挂牌方提供");
  }
});

test("上海公示以委托期独立查询，未标挂牌日，切换城市、日期和过期分享不套用其他样本", async ({ page: p }) => {
  const { shanghaiOffers } = require("../../scripts/lib/home-samples");
  const sample = { district: "杨浦", name: "委托示例花园", id: "10000000001111", rooms: 2,
    agency: "经纪机构", street: "示例街道", amount: 6000, area: 72.5,
    at: "2027-01-02", listed: "2027-01-02", start: "2026-12-30", end: "2027-03-01" };
  const { group } = [...shanghaiOffers("sh", [sample], new Set()).values()][0];
  const original = require("../../data/home-lookup/sh.json");
  const homes = [{ name: sample.name, sk: "上海|杨浦", ...group }];
  await p.route("**/data/home-lookup/sh.json*", route => route.fulfill({ json: { ...original, homes } }));
  await p.setViewportSize({ width: 320, height: 640 });
  const prefix = "lookup=sh&district=杨浦&project=委托示例花园&kind=rent&rooms=2&band=1";
  await results(p, prefix + "&mandate=1");
  await expect(p.locator("#lookupDays")).toHaveValue("mandate");
  const card = p.locator("#homeLookup .bookCard").first();
  await expect(card).toContainText("6,000 元/月");
  await expect(card).toContainText("未标挂牌日");
  await expect(card).toContainText("委托期 2026-12-30 至 2027-03-01");
  await expect(card.locator("a").first()).toHaveAttribute("href", /zfzl\.fgj\.sh\.gov\.cn\/information\/housePropertyInfo\.html\?flag=0&houseid=10000000001111$/);
  expect(await p.evaluate(() => {
    const row = book.hits[book.focus];
    return [row.both, bookMapUrl(row), bookLinks(row).includes("mandate=1"), bookDialog.scrollWidth <= bookDialog.clientWidth];
  })).toEqual([false, "", true, true]);
  await p.keyboard.press("Escape");
  const rows = await csvRows(p);
  expect(rows).toHaveLength(2);
  expect(rows[1]).toContain("未标挂牌日");
  expect(rows[1]).toContain("经纪机构 · 委托期");
  expect(rows[1]).toContain("mandate=1");
  for (const days of ["30", "90", "undated", ""]) {
    await p.selectOption("#lookupDays", days);
    await expect(p.locator(".bookRow")).toHaveCount(0);
  }
  await p.locator("#lookupHelp [data-book-mandate]").click();
  await expect(p.locator(".bookRow")).toHaveCount(1);
  await p.selectOption("#lookupCity", "sz");
  await waitForCity(p);
  await expect(p.locator("#lookupDays")).toHaveValue("");
  await expect(p.locator('#lookupDays option[value="mandate"]')).toHaveCount(0);
  await results(p, prefix + "&mandate=1&days=90");
  await expect(p.locator(".lookupWarn")).toContainText("已变动");
  await expect(p.locator(".bookRow")).toHaveCount(0);
});

test("同一小区的平台整租和公示可分别查证，公示原价不替换地图上的平台报价", async ({ page: p }) => {
  const { shanghaiOffers, collectOffers } = require("../../scripts/lib/home-samples");
  const { includeShanghai } = require("../../scripts/lib/shanghai-board");
  const name = "委托双源花园", district = "闵行";
  const { group } = [...shanghaiOffers("sh", [{ name, district, id: "10000000001112", rooms: 2,
    agency: "代理经租", street: "示例街道", amount: 5600, area: 76,
    at: "2027-01-02", listed: "2027-01-01", start: "2026-12-01", end: "2027-03-01" }], new Set()).values()][0];
  const offers = collectOffers({ code: "sh", listings: [], apartments: [], anjuke: [
    { code: "sh", district, name, zone: "莘庄", id: "4861100011111123", detail: true, at: "2027-01-01T06:00:00Z",
      rooms: 2, area: 76, amount: 5200, whole: true, date: "2026-12-22" },
  ] });
  const original = require("../../data/home-lookup/sh.json");
  const home = { sk: "上海|闵行", name, ...includeShanghai([...offers.values()][0], { name, group }, name) };
  await p.route("**/data/home-lookup/sh.json*", route => route.fulfill({ json: { ...original, homes: [home] } }));
  await results(p, "lookup=sh&district=闵行&project=委托双源花园&kind=rent&rooms=2");
  const card = p.locator("#lookupDetail .bookCard").first();
  await expect(card).toContainText("5,200 元/月");
  await expect(card).not.toContainText("5,600");
  await p.locator("#lookupDetail a[data-other-home]").click();
  await expect(p.locator("#lookupDays")).toHaveValue("mandate");
  await p.selectOption("#lookupRooms", "2");
  await expect(card).toContainText("5,600 元/月");
  await expect(card).not.toContainText("5,200");
  await expect(card).toContainText("代理经租");
  await p.selectOption("#lookupDays", "30");
  await expect(card).toContainText("5,200 元/月");
  await expect(p.locator("#lookupDetail a[data-other-home]")).toHaveCount(0);
});

test("总名旧链接只召回已逐套核实的整租，不给相邻别墅或买卖查询加别名", async ({ page: p }) => {
  const { collectOffers } = require("../../scripts/lib/home-samples");
  const { rentals } = require("../../src/unit_sites");
  const raw = rentals.filter(r => r.name === "碧涛苑公寓").map(r => ({
    code: "sz", district: r.district, zone: r.zone, name: r.parent, id: r.id, area: r.area, rooms: r.rooms,
    amount: r.amount, date: r.date, at: "2026-12-31T12:00:00Z", whole: true, detail: true,
  }));
  const offers = collectOffers({ code: "sz", listings: [], apartments: [], anjuke: raw });
  const original = require("../../data/home-markets/sz.json");
  const homes = original.homes.map(h => h.name !== "碧涛苑公寓" ? h : { ...h, ...[...offers.values()][0] });
  await p.route("**/data/home-markets/sz.json*", route => route.fulfill({ json: { ...original, homes } }));
  await results(p, "lookup=sz&district=南山&project=蛇口碧涛苑");
  await expect(p.locator(".bookRow")).toHaveCount(1);
  await expect(p.locator(".bookHeading h3")).toHaveText("碧涛苑公寓");
  await expect(p.locator(".lookupWarn")).toBeHidden();
  await expect(p.locator(".bookLocate")).toHaveAttribute("href", /osm=1169319902/);
  expect(await p.evaluate(() => book.hits[0].primary)).toBe("rent");
  const rows = await csvRows(p);
  expect(rows).toHaveLength(2);
  expect(rows[1]).toContain("蛇口碧涛苑");
  expect(rows[1]).not.toContain("出售挂牌");
  await results(p, "lookup=sz&kind=deal&district=南山&project=蛇口碧涛苑");
  await expect(p.locator(".bookRow")).toHaveCount(0);
});

test("同室数两笔整租分别回查，原价、日期和链接跟随面积选择及 CSV", async ({ page: p }) => {
  const { collectOffers } = require("../../scripts/lib/home-samples");
  const base = { code: "sz", name: "示例小区", district: "南山", zone: "后海", detail: true,
    at: "2027-01-01T06:00:00Z", rooms: 2, whole: true };
  const a = "4861100011111123", b = "4861100011111124";
  const offers = collectOffers({ code: "sz", listings: [], apartments: [], anjuke: [
    { ...base, id: a, area: 58, amount: 6500, date: "2026-12-09" },
    { ...base, id: b, area: 69, amount: 7300, date: "2026-12-17" },
  ] });
  const home = { sk: "深圳|南山", name: base.name, ...[...offers.values()][0] };
  const original = require("../../data/home-lookup/sz.json");
  await p.route(sz, route => route.fulfill({ json: { ...original, homes: [home] } }));
  await p.setViewportSize({ width: 320, height: 640 });
  const prefix = "lookup=sz&district=南山&project=示例小区&days=30&kind=rent&rooms=2";
  for (const extra of ["", "&band=0", "&band=1"]) {
    await results(p, prefix + extra);
    const card = p.locator("#homeLookup .bookCard").first();
    const values = extra ? extra.endsWith("0") ? [a] : [b] : [a, b];
    const quote = values.length === 2 ? "6,900" : values[0] === a ? "6,500" : "7,300";
    await expect(card.locator("strong")).toContainText(quote);
    await expect(card.locator(".bookQuoteEdge")).toHaveCount(values.length - 1);
    expect(await p.evaluate(() => bookDialog.scrollWidth <= bookDialog.clientWidth)).toBe(true);
    for (const id of values) await expect(card.locator('a[href$="/' + id + '"]')).toHaveCount(1);
    await p.keyboard.press("Escape");
    const csv = await csvRows(p);
    expect(csv).toHaveLength(2);
    for (const [id, date] of [[a, "2026-12-09"], [b, "2026-12-17"]]) {
      expect(csv[1].includes("/" + id)).toBe(values.includes(id));
      if (values.includes(id)) expect(csv[1]).toContain(date);
    }
  }
});

test("宁波挂牌、同类成交示例与面积待核的整套月租可分别回查", async ({ page: p }) => {
  const { collectOffers } = require("../../scripts/lib/home-samples");
  const guid = "10000000-0000-4000-8000-000000000001";
  const base = { name: "示例花园", district: "海曙", verified: true, rooms: 3,
    area: 95, listArea: 95, at: "2027-01-02", date: "2027-01-01" };
  const offers = collectOffers({ code: "nb", listings: [], apartments: [], nbBoard: [
    { ...base, kind: "personal", id: "p-" + guid, quote: 220, unit: 23037, listUnit: 23036,
      comparable: { area: 80, total: 160, unit: 20019 } },
    { ...base, kind: "rent", id: "b-" + guid, whole: true, quote: 3600, listArea: 94 },
  ] });
  const home = { name: base.name, sk: "宁波|海曙", ...[...offers.values()][0] };
  const original = require("../../data/home-lookup/nb.json");
  await p.route("**/data/home-lookup/nb.json*", route => route.fulfill({ json: { ...original, homes: [home] } }));
  await p.setViewportSize({ width: 320, height: 640 });
  const prefix = "lookup=nb&district=海曙&project=示例花园&days=30&kind=";
  await results(p, prefix + "rent");
  expect(await p.evaluate(() => book.hits.length)).toBe(0);
  for (const [kind, source, text] of [
    ["ask", "esf.cnnbfdc.com/personlisting/details?housingSaleListingGUID=", "约95㎡ · 23,037 元/㎡ · 220 万元"],
    ["rent", "zl.cnnbfdc.com/rentallisting/details?rentalListingGUID=", "面积待核 · 3,600 元/月"],
  ]) {
    await results(p, prefix + kind + (kind === "rent" ? "&rooms=3" : ""));
    const link = "https://" + source + guid;
    const card = p.locator("#homeLookup .bookCard").first();
    await expect(card.locator("a").first()).toHaveAttribute("href", link);
    await expect(card).toContainText("宁波市房产交易信息服务网");
    await expect(card).toContainText(text);
    await expect(card).toContainText(kind === "ask" ? "20,019 元/㎡。未列成交日，不计入统计" : "2027-01-01 发布");
    expect(await p.evaluate(() => {
      const row = book.hits[book.focus];
      return [bookEvidence(row, false).map(t => t.group.count), bookMapUrl(row), bookDialog.scrollWidth <= bookDialog.clientWidth];
    })).toEqual([[1], "", true]);
    await p.keyboard.press("Escape");
    const csv = await csvRows(p);
    expect(csv).toHaveLength(2);
    expect(csv[1]).toContain(text);
    expect(csv[1]).toContain(link);
    if (kind === "ask") expect(csv[1]).toContain("同类成交示例");
    else expect(csv[1]).not.toContain("同类成交示例");
  }
});

test("悦府小区跨分期查签约时，价格与定位始终归属原来的地块", async ({ page: p }) => {
  await p.goto("/?lng=113.946744&lat=22.519991&z=1420&region=深圳市%7C南山区&osm=663078275");
  const link = p.locator(".otherHomeNames a[data-other-home]").first();
  await expect(link).toContainText("华润深圳湾·悦府");
  const prices = () => p.evaluate(() => [663078275, 663078274].map(id => {
    const h = marketCache.get("sz").get(id);
    return [h.name, !!h.contract, h.ask?.value, h.rent?.first, h.ids];
  }));
  const original = await prices();
  expect(original).toEqual([
    ["华润深圳湾·悦府一期", false, expect.any(Number), expect.any(String), [663078275]],
    ["华润深圳湾·悦府2期", false, expect.any(Number), expect.any(String), [663078274]],
  ]);
  await link.click();
  await waitForCity(p);
  expect(await p.evaluate(() => {
    const { record } = book.hits[book.focus];
    return [record.key, !!record.h.contract, !!record.h.ids, selectedMicroCompound.osmId];
  })).toEqual(["深圳|南山|华润深圳湾·悦府", true, false, 663078275]);
  await p.locator("#lookupClose").click();
  expect(await prices()).toEqual(original);
});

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
  await expect(p.locator("#lookupMinimum")).toHaveText("各 ≥3");
  expect(await p.evaluate(() => book.hits.length > 0 && book.hits.every(t => !t.filter.days && t.both &&
    (t.home.ask || t.source) && (t.record.rent || t.record.layouts.length)))).toBe(true);
  await p.locator("#lookupMinimum").click();
  expect(await p.evaluate(() => book.hits.length > 0 && book.hits.every(t => {
    const chosen = HomeMarket.choose(t.home, null, "paired3"), rows = bookEvidence(t, false);
    return t.record.rent?.count >= 3 && t.group === t.home[chosen] && t.group.count >= 3 &&
      rows.some(q => q.group === t.group) && rows.some(q => q.group === t.record.rent) &&
      rows.every(q => q.group.count >= 3) && bookLinks(t).includes("min=3");
  }))).toBe(true);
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

test("未标日期的整租需单独选择，保留来源链接、核对日和月租单位，不能混入近期或买租两栏", async ({ app: p }) => {
  await results(p, "lookup=sz&district=南山&kind=rent");
  await p.locator("#lookupLocation").selectOption("extra");
  await p.locator("#lookupDays").selectOption("undated");
  await expect(p.locator("#lookupLocation")).toBeDisabled();
  await expect(p.locator("#lookupLocation")).toHaveValue("map");
  await expect(p.locator("#lookupCaption")).toContainText("未标日期");
  await expect(p.locator(".bookCard.chosen")).toContainText("未标发布日期");
  await expect(p.locator(".bookCard.chosen")).not.toContainText("undefined");
  await expect(p.locator(".bookCard.chosen a").first()).toHaveAttribute("href", /^https:\/\/m\.(?:xflapp|kfang)\.com\//);
  const n = await p.evaluate(() => book.hits.every(t => !t.both && t.home.ids && !t.group.first && t.group.at &&
    t.unit === "元/㎡·月" && !t.filter.days && t.group === t.home.rent) ? book.hits.length : 0);
  expect(n).toBeGreaterThan(15);
  const csv = await csvRows(p);
  expect(csv).toHaveLength(n + 1);
  expect(csv.slice(1).every(t => t.includes("未标发布日期") && t.includes("undated=1") &&
    !t.includes("days=") && !t.includes("undefined"))).toBe(true);
  await p.locator("#lookupRooms").selectOption("2");
  const shared = await p.evaluate(() => {
    const t = book.hits.find(r => bookMapUrl(r));
    return { href: bookLinks(t), map: bookMapUrl(t), value: t.group.value, name: t.home.name };
  });
  expect(new URL(shared.map).searchParams.has("dated")).toBe(false);
  await p.locator("#lookupDays").selectOption("30");
  await expect(p.locator("#lookupLocation")).toHaveValue("extra");
  await expect(p.locator("#lookupLocation")).toBeEnabled();
  expect(await p.evaluate(() => book.hits.every(t => t.group.last && !t.record.undated))).toBe(true);
  await p.goto(shared.href);
  await waitForCity(p);
  await expect(p.locator("#lookupDays")).toHaveValue("undated");
  await expect(p.locator("#lookupRooms")).toHaveValue("2");
  await expect(p.locator("#lookupDetail h3")).toHaveText(shared.name);
  expect(await p.evaluate(() => book.hits[book.focus].group.value)).toBe(shared.value);
  await p.locator('[data-book="ask"]').click();
  await expect(p.locator("#lookupDays")).toHaveValue("");
  await expect(p.locator('#lookupDays option[value="undated"]')).toHaveCount(0);
  await p.locator('[data-book="both"]').click();
  expect(await p.evaluate(() => book.hits.every(t => t.both && !t.record.undated))).toBe(true);
  await p.goto(shared.href + "&days=30");
  await waitForCity(p);
  await expect(p.locator("#lookupDetail h3")).toHaveCount(0);
  await expect(p.locator(".lookupWarn")).toBeVisible();
});

test("查价保留以城市名开头的小区全称，并把买租各三条条件带回地图", async ({ app: p }) => {
  await results(p, "lookup=sz&district=南山&kind=both&min=3");
  const paired = await p.evaluate(() => {
    const row = book.hits.find(t => !t.quarterly && bookMapUrl(t));
    return { name: row.home.name, url: bookMapUrl(row), price: row.group.value, id: row.home.ids[0] };
  });
  expect(new URL(paired.url).searchParams.get("evidence")).toBe("paired3");
  await p.goto(paired.url);
  await p.waitForFunction(id => selectedMicroCompound?.osmId === id && !!selectedMicroCompound.market, paired.id);
  expect(await p.evaluate(() => [activeSampleScope(), selectedMicroCompound.market[selectedMicroCompound.priceSource].value]))
    .toEqual(["paired3", paired.price]);
  await p.locator("#openHomeLookup").click();
  await waitForCity(p);
  await p.locator("#lookupQuery").fill("深圳湾花园");
  await expect(p.locator(".bookRow").first().locator("b").first()).toHaveText("深圳湾花园");
  expect(await p.evaluate(() => book.hits.every(t => t.record.names.some(n => n.includes("深圳湾花园"))))).toBe(true);
  const link = await p.evaluate(() => bookLinks(book.hits[0]));
  await p.goto(link);
  await waitForCity(p);
  await expect(p.locator("#lookupDetail h3")).toHaveText("深圳湾花园");
});

test("查价先选时段再按面积分组，成交、出售和两居月租跳转地图后仍取同一档", async ({ app: p }) => {
  test.setTimeout(120000);
  for (const query of ["kind=deal&quarter=2026Q4", "kind=ask&days=90", "kind=rent&rooms=2&days=90", "kind=rent&rooms=2&undated=1"]) {
    await results(p, "lookup=sz&district=南山&band=1&" + query);
    await expect(p.locator("#lookupBand")).toHaveValue("1");
    await expect(p.locator(".bookHeading")).toContainText("60–90㎡");
    const picked = await p.evaluate(() => {
      const rows = book.hits, r = rows.find(t => bookMapUrl(t));
      return { id: r.home.ids[0], url: bookMapUrl(r), link: bookLinks(r), price: r.group.value, count: r.group.count,
        key: r.record.key, kind: r.primary, n: rows.length,
        sizes: rows.every(t => bookEvidence(t).every(x => {
          const g = x.group, area = x.key === "deal" ? g.meanArea : g.example.area;
          return x.key === t.primary && area >= 60 && area < 90;
        })) };
    });
    expect(picked.n).toBeGreaterThan(15);
    expect(picked.sizes).toBe(true);
    expect(new URL(picked.url).searchParams.get(picked.kind === "rent" ? "rentBand" : "saleBand")).toBe("1");
    expect(new URL(picked.link).searchParams.get("band")).toBe("1");
    const csv = await csvRows(p);
    expect(csv[0]).toContain("面积段");
    expect(csv.slice(1).every(x => x.includes("60–90㎡") && x.includes("band=1"))).toBe(true);
    await p.goto(picked.link);
    await waitForCity(p);
    expect(await p.evaluate(() => {
      const t = book.hits[book.focus];
      return [t.record.key, t.group.value, t.group.count, t.filter.band];
    })).toEqual([picked.key, picked.price, picked.count, 1]);
    await p.goto(picked.url);
    await p.waitForFunction(id => selectedMicroCompound?.osmId === id && !!selectedMicroCompound.market, picked.id);
    expect(await p.evaluate(k => {
      const h = selectedMicroCompound.market;
      const g = k === "rent" ? HomeMarket.layoutBand(h.layouts.two, activeHomeBand()) :
        k === "ask" ? h.ask : h[HomeMarket.dealKey(h)];
      return [activeHomeBand(), g.value, g.count];
    }, picked.kind)).toEqual([1, picked.price, picked.count]);
  }
});

test("查价允许第一档面积，切回每平方米租金会清除面积限制，失效分档不能替换分享结果", async ({ app: p }) => {
  await results(p, "lookup=sz&kind=ask&band=0&days=90");
  await expect(p.locator("#lookupBand")).toHaveValue("0");
  expect(await p.evaluate(() => book.hits.length > 10 && book.hits.every(r =>
    r.group.example.area < 60 && bookLinks(r).includes("band=0")))).toBe(true);
  await p.locator('[data-book="rent"]').click();
  await expect(p.locator("#lookupBand")).toBeHidden();
  await p.selectOption("#lookupRooms", "2");
  await expect(p.locator("#lookupBand")).toHaveValue("");
  await p.selectOption("#lookupBand", "1");
  await p.locator("#lookupMinimum").click();
  expect(await p.evaluate(() => book.hits.length > 1 && book.hits.every(t =>
    t.group.count >= 3 && t.group.example.area >= 60 && t.group.example.area < 90))).toBe(true);
  const link = await p.evaluate(() => bookLinks(book.hits[0]));
  await p.selectOption("#lookupRooms", "");
  await expect(p.locator("#lookupBand")).toBeHidden();
  expect(await p.evaluate(() => book.hits.every(r => r.unit === "元/㎡·月" && !bookLinks(r).includes("band=")))).toBe(true);
  await p.goto(link.replace("band=1", "band=7"));
  await waitForCity(p);
  await expect(p.locator(".lookupWarn")).toContainText("已变动");
  await expect(p.locator(".bookCard.chosen")).toHaveCount(0);
});

test("编号旧链接只恢复已经核对的原名，报价可追溯且保留区名和分期", async ({ page: p }) => {
  const old = "lookup=sz&kind=deal&district=宝安&project=桃源居十一区";
  await results(p, old);
  const detail = p.locator("#lookupDetail");
  await expect(p.locator(".lookupWarn")).toBeHidden();
  await expect(detail.locator("h3")).toHaveText("桃源居11区");
  await expect(detail).toContainText("桃源居十一区");
  await expect(detail.locator(".bookLocate")).toBeVisible();
  const shared = await p.evaluate(() => bookLinks(book.hits[book.focus]));
  expect(new URL(shared).searchParams.get("project")).toBe("桃源居11区");
  const lines = await csvRows(p);
  expect(lines.length).toBeGreaterThan(1);
  expect(lines.slice(1).every(l => l.includes("桃源居11区") && l.includes("桃源居十一区"))).toBeTruthy();
  for (const query of [old + "小区", old.replace("宝安", "南山"), old.replace("十一区", "十一期")]) {
    await results(p, query);
    await expect(p.locator(".lookupWarn")).toContainText("已变动");
    await expect(detail).toBeEmpty();
  }
});

test("苏州拟售价按真实面积折算，未标室数不补零，原页与每个面积段单独核对", async ({ page: p }) => {
  const { collectOffers } = require("../../scripts/lib/home-samples");
  const id = "6a0020000123456789012000", code = "suzhou";
  const base = { kind: "sale", name: "示范园一期", district: "高新区", area: 85, quote: 170, id,
    at: "2027-01-02", date: "2026-12-31", use: "住宅" };
  const large = { ...base, area: 100, quote: 240, date: "2026-10-21", id: id.slice(0, -1) + "8" };
  const offers = collectOffers({ code, listings: [], apartments: [], suBoard: [base, large] });
  const h = { name: base.name, sk: "苏州|虎丘", ...[...offers.values()][0] };
  const directory = require("../../data/home-lookup/suzhou.json");
  await p.route("**/data/home-lookup/suzhou.json*", route => route.fulfill({ json: { ...directory, homes: [h] } }));
  await p.setViewportSize({ width: 320, height: 640 });
  const q = "lookup=suzhou&district=虎丘&kind=ask&project=示范园一期";
  const link = "https://szfang.szfcweb.cn/resourcesDetail?uniqueName=";
  await results(p, q + "&days=30");
  const box = p.locator("#lookupDetail");
  await expect(box).toContainText("苏找房");
  await expect(box).toContainText("拟售总价");
  await expect(box).toContainText("室数未标 · 85㎡ · 20,000 元/㎡ · 170 万元");
  await expect(box.locator('a[href*="resourcesDetail"]').first()).toHaveAttribute("href", link + id);
  await p.locator("#lookupBack").click();
  const lines = await csvRows(p);
  expect(lines).toHaveLength(2);
  expect(lines[1]).toContain(link + id);
  expect(lines[1]).not.toContain(link + large.id);
  expect(lines[1]).not.toMatch(/undefined|null|0 室/);
  await results(p, q);
  const card = box.locator(".bookCard.chosen");
  await expect(card).toContainText("22,000 元/㎡");
  await expect(card).toContainText("挂牌单价中位数按两套报价取平均");
  const extra = card.locator(".bookQuoteEdge");
  await expect(extra).toContainText("第二套");
  await expect(extra).toContainText("100㎡ · 24,000 元/㎡ · 240 万元");
  await expect(extra.locator("a")).toHaveAttribute("href", link + large.id);
  await p.locator("#lookupBack").click();
  const whole = await csvRows(p);
  expect(whole[1]).toContain(link + large.id);
  expect(whole[1]).toContain("240 万元");
  await results(p, q + "&band=2");
  await expect(box).toContainText("100㎡ · 24,000 元/㎡ · 240 万元");
  await expect(box.locator('a[href*="resourcesDetail"]').first()).toHaveAttribute("href", link + large.id);
  await expect(box).not.toContainText("幸福里");
  expect(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  await results(p, q + "&band=2&days=30");
  await expect(p.locator(".lookupWarn")).toContainText("已变动");
  await expect(box).toBeEmpty();
});

test("园区可跨区检索并保留分区依据，待核的同名地块不能跳地图或恢复到另一行政区", async ({ page: p }) => {
  const base = require("../../data/home-lookup/suzhou.json");
  const { agencyRecords } = require("../../scripts/lib/agency-records");
  const { keyFor } = require("../../scripts/lib/home-samples");
  const park = require("../../src/suzhou_park");
  const code = base.code;
  const conflict = "淞泽家园（七区）", unknown = "示范园一期";
  const names = [conflict, unknown, "城邦花园", "泾园二村"];
  const rows = names.map(name => [name, "2026-12-24", 2, 80, 160, 20000]);
  const page = { code, at: "2027-01-02", rows, district: "吴中", slug: "yuanqu", rent: false, option: "" };
  const records = agencyRecords([page], code);
  const homes = names.slice(0, 2).map(name => {
    const d = park.district(name);
    return { sk: "苏州|" + d, name, ...records.get(keyFor(d, name, code)) };
  });
  await p.route("**/data/home-lookup/suzhou.json*", route => route.fulfill({ json: { ...base, homes } }));
  const q = "lookup=suzhou&district=工业园区&project=";
  const box = p.locator("#lookupDetail");
  await results(p, q + conflict);
  await expect(box).toContainText("斜塘街道");
  await expect(box).toContainText("分区待核");
  await expect(box.locator(".bookLocate")).toHaveCount(0);
  expect(await p.evaluate(() => bookMapUrl(book.hits[book.focus]))).toBeFalsy();
  const shared = await p.evaluate(() => bookLinks(book.hits[book.focus]));
  expect(new URL(shared).searchParams.get("district")).toBe("工业园区");
  const lines = await csvRows(p);
  const line = lines.find(t => t.includes(conflict));
  expect(line).toContain(park.codes);
  expect(line).toContain(park.ref(conflict).url);
  await results(p, q + unknown);
  await expect(box).toContainText("具体区县待核");
  await expect(box.locator(".bookLocate")).toHaveCount(0);
  await results(p, (q + conflict).replace("工业园区", "吴中"));
  await expect(p.locator(".lookupWarn")).toContainText("已变动");
  await expect(box).toBeEmpty();
});
