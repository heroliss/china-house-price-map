/* globals wgs84ToGcj02Coord, offerDays, listedRent, currentDirectory, directoryRecord, parcelShown, visibleContentBounds, HomeMarket, marketBusy, cityShardCache, homeCenters, lastMicroPolySig, parcelDataVersion, osmLoading,
   osmSearchHits, marketCache, marketPending, cityShardLoading, directoryItems, visibleParcels,
   renderedCompoundsByKey, housingSummary, selectedMicroCompound, activeSampleScope, activeRentalBand, leaseDays, marketOffline, rentLayout, homeComparisons,
   exportMapPng, pngCoverageKey, setCommuteMode, setCommuteAnchorLonLat, XMLSerializer, CanvasRenderingContext2D, comparedHomeRows, rentalOffer, monthlyQuote, publicMapUrl, previewViewportLink, osmCatalog, scoutBadge, scoutKind, document, getComputedStyle */
const fs = require("node:fs");
const { test, expect } = require("./fixture");
const szReport = require("../../data/area_rents.json").cities.深圳;
const url = "/?lng=113.9238&lat=22.4937&z=1050";
const shard = "**/data/home-markets/sz.json*";

async function ready(p, path = url) {
  await p.goto(path);
  await waitForCatalog(p);
}

async function waitForCatalog(p) {
  const focus = new URL(p.url()).searchParams.get("osm");
  // A shared parcel replaces the local directory with its detail panel.
  await p.waitForFunction(id => marketCache.has("sz") && !marketBusy() && !osmLoading &&
    cityShardCache.has("sz") && homeCenters && lastMicroPolySig === parcelDataVersion() &&
    (id ? selectedMicroCompound?.osmId === Number(id) && selectedMicroCompound.market :
      directoryItems.some(s => s.market && !s.estimated)), focus);
}

async function choose(p, key) {
  const btn = p.locator('[data-home-scope="' + key + '"]');
  await btn.click();
  await expect(btn).toHaveAttribute("aria-pressed", "true");
  expect(await p.evaluate(() => activeSampleScope())).toBe(key);
}

async function viewLink(p) {
  await p.evaluate(() => previewViewportLink());
  const link = await p.locator("#viewShareUrl").inputValue();
  await p.locator("#closeViewShare").click();
  return link;
}

async function exportList(p, id = "#exportParcels") {
  const pending = p.waitForEvent("download");
  await p.locator(id).click();
  const csv = fs.readFileSync(await (await pending).path(), "utf8").trim().split(/\r?\n/);
  const rows = csv.map(line => [...line.matchAll(/"((?:[^"]|"")*)"/g)].map(m => m[1].replaceAll('""', '"')));
  const header = rows.shift();
  if (id === "#exportParcels") expect(header.length).toBeGreaterThan(25);
  expect(rows.every(row => row.length === header.length)).toBe(true);
  return rows.map(row => Object.fromEntries(header.map((k, i) => [k, row[i]])));
}

test("地块摘要分开逐套记录与平台参考，快捷入口按相应口径筛选", async ({ app: p }) => {
  for (const renting of [false, true]) {
    await ready(p, url + (renting ? "&metric=estRent&layout=two" : "&metric=resale"));
    const check = p.locator("#parcelCheck");
    await expect(check).toBeEnabled();
    const before = await p.evaluate(lease => {
      const b = visibleContentBounds();
      const parcels = Array.from(renderedCompoundsByKey.values()).filter(({ cPt: p }) => p &&
        p.x >= b.minX && p.x <= b.maxX && p.y >= b.minY && p.y <= b.maxY);
      const samples = parcels.filter(t => lease ? rentalOffer(t.market) : t.isMatched);
      const checked = samples.filter(t => lease ? HomeMarket.hasDates(rentalOffer(t.market)) :
        t.market?.ask || HomeMarket.dealKey(t.market));
      return [checked.length, samples.length - checked.length];
    }, renting);
    expect(before[0]).toBeGreaterThan(160);
    await expect(check).toHaveText((renting ? "有日期的挂牌 " : "成交或逐套挂牌 ") + before[0]);
    await expect(p.locator("#parcelRest")).toHaveText((renting ? "* 未标日期 " : "仅平台参考 ") + before[1]);
    if (renting) {
      const repeated = await p.evaluate(() => visibleParcels().repeatedSamples);
      expect(repeated).toContain("深铁·熙府");
      await expect(p.locator("#sampleSummary")).toContainText("去重 " + repeated.length + " 处");
      await p.locator("#sampleStats").click();
      await expect(p.locator("#sampleBreakdown .outlineStats")).toContainText("深铁·熙府");
      await p.locator("#sampleStats").click();
    }
    await check.press("Enter");
    await expect(p.locator("#parcelEvidence")).toBeHidden();
    await expect(p.locator(renting ? "#datedOnly" : '#sampleChoices [data-home-scope="direct"]')).toBeFocused();
    if (renting) await expect(p.locator("#datedOnly")).toBeChecked();
    else await expect(p.locator("#saleEvidenceChoice")).toHaveValue("observed");
    await expect.poll(() => p.evaluate(lease => directoryItems.length > 160 && directoryItems.every(t =>
      !t.estimated && (lease ? HomeMarket.hasDates(rentalOffer(t.market)) :
        HomeMarket.isDeal(t.priceSource) || t.priceSource === "ask")), renting)).toBe(true);
    await p.locator('#sampleChoices [data-home-scope="auto"]').click();
    await expect(check).toBeEnabled();
  }
});

test("视野样本按地块去重，成交阈值、挂牌切换及来源导出与实际样本一致", async ({ app: p }) => {
  await ready(p);
  await p.waitForFunction(() => directoryItems.length > 300 && directoryItems.some(s => s.market?.deal) && directoryItems.some(s => s.market?.ask));
  const before = await p.evaluate(() => ({
    total: directoryItems.length,
    direct: directoryItems.filter(s => !s.estimated).length,
    paintedDeals: directoryItems.filter(s => !s.estimated && HomeMarket.isDeal(s.priceSource)).length,
    paintedOffers: directoryItems.filter(s => !s.estimated && s.priceSource === "ask").length,
    deals: directoryItems.filter(s => s.market?.deal || s.market?.contract || s.market?.centanet).length,
    robust: directoryItems.filter(s => s.market?.deal?.count >= 3 || s.market?.contract?.count >= 3 || s.market?.centanet?.count >= 3).length,
    verified: directoryItems.filter(s => s.market?.ask).length,
    observed: directoryItems.filter(s => s.market?.deal || s.market?.contract || s.market?.centanet || s.market?.ask).length,
    observed3: directoryItems.filter(s => ["deal", "contract", "centanet", "ask"].some(k => s.market?.[k]?.count >= 3)).length,
    checked: visibleParcels().checkedOutlines,
    outlines: visibleParcels().outlines, covered: visibleParcels().sampledOutlines, missing: visibleParcels().unpriced,
  }));
  expect(before.direct).toBeGreaterThan(120);
  expect(before.direct).toBeLessThan(before.total);
  expect(before.deals).toBeGreaterThan(before.robust);
  const breakdown = p.locator("#sampleBreakdown");
  const tally = p.locator("#parcelTally");
  await expect(tally).toContainText("地块样本 " + before.covered + "/" + before.outlines);
  await expect(tally).toContainText("待核对 " + before.missing);
  await expect(p.locator("#sampleSummary")).toContainText("列表样本 " + before.direct + "/" + before.total);
  const refs = before.direct - before.paintedDeals - before.paintedOffers;
  await expect(p.locator("#sampleSummary")).toContainText(
    `成交 ${before.paintedDeals} · 挂牌 ${before.paintedOffers} · 参考 ${refs}`);
  await expect(p.locator(".brandMeta")).toContainText("区域行情");
  await p.locator("#sampleStats").click();
  await expect(breakdown).toContainText("逐套出售挂牌核对日");
  await expect(breakdown).toContainText("经纪统计收录的最晚成交日");
  await expect(breakdown).toContainText("略去暂无价格的地块");
  await expect(breakdown).toBeVisible();
  const mix = () => breakdown.locator(".sampleLegend b").evaluateAll(nodes =>
    nodes.reduce((n, el) => n + Number(el.textContent), 0));
  expect(await mix()).toBe(before.total);
  await expect(breakdown.locator(".sampleLegend .sw-estimate")).toContainText("估算");
  const all = breakdown.locator(".outlineStats");
  await expect(all).toContainText(before.outlines + " 处");
  await expect(all).toContainText(before.covered + " 处有样本");
  await expect(all).toContainText("成交或逐套挂牌 " + before.checked + " 处");
  await expect(all).toContainText("仅平台参考 " + (before.covered - before.checked) + " 处");
  await expect(all).toContainText(before.missing + " 处暂无价格");
  expect(before.outlines).toBeGreaterThan(before.total);
  expect(before.covered).toBeGreaterThan(120);
  const values = await breakdown.locator("dl dt").evaluateAll(nodes => Object.fromEntries(
    nodes.map(dt => [dt.textContent, Number(dt.nextElementSibling.querySelector("b").textContent)])));
  expect(values["成交或逐套挂牌"]).toBe(before.observed);
  expect(values["任一来源 ≥3 条"]).toBe(before.observed3);
  expect(values["有公开成交"]).toBe(before.deals);
  expect(values["成交 ≥3 笔"]).toBe(before.robust);
  expect(values["有公开成交"] + values["有挂牌或平台价"] - values["成交与报价重叠"]).toBe(before.direct);
  await choose(p, "deals");
  await expect(tally).toBeHidden();
  await expect(breakdown).toContainText("当前列表 · " + before.deals + " 个小区");
  await expect(all).toHaveCount(0);
  await expect(breakdown.locator(".sampleLegend span")).toHaveCount(1);
  expect(await mix()).toBe(before.deals);
  await p.locator("#sampleStats").click();
  await expect(breakdown).toBeHidden();
  const counts = await p.evaluate(() => ({
    n: directoryItems.length, unique: new Set(directoryItems.map(t => t.market?.ids[0])).size,
    all: directoryItems.every(t => !t.estimated && ["deal", "contract", "centanet"].includes(t.priceSource) && t.value === t.market[t.priceSource].value),
    visible: visibleParcels().compounds.every(c => ["deal", "contract", "centanet"].includes(c.priceSource) && c._node.classList.contains("matched")),
  }));
  expect(counts).toEqual({ n: before.deals, unique: before.deals, all: true, visible: true });
  const records = await exportList(p);
  const centanet = records.filter(t => t["中原成交笔数"]);
  expect(centanet.length).toBeGreaterThan(0);
  expect(centanet.every(t => Number(t["中原成交折合中位数(元/㎡)"]) > 0 && t["中原成交日期"] &&
    t["中原成交示例页"].startsWith("https://sz.centanet.com/chengjiao/"))).toBe(true);
  await choose(p, "deals3");
  expect(await p.evaluate(() => directoryItems.length)).toBe(before.robust);
  expect(await p.evaluate(() => [...renderedCompoundsByKey.values()].every(c =>
    c._node.classList.contains("scopeHidden") || c.market?.[c.priceSource]?.count >= 3))).toBe(true);
  const csv = await exportList(p);
  expect(csv).toHaveLength(before.robust);
  expect(csv.every(t => Number(t["二手样本数"]) >= 3 && t["当前数值是否估算"] === "否" && (
    t["二手价格依据"] === "中原成交样本" ? t["二手来源"] === "深圳中原成交" &&
      t["二手参考(元/㎡)"] === t["中原成交折合中位数(元/㎡)"] && t["二手样本数"] === t["中原成交笔数"] &&
      t["二手样本期间"] === t["中原成交日期"] :
    t["二手价格依据"] === "平台签约样本" ? t["二手来源"] === "房天下小区签约" &&
      t["二手参考(元/㎡)"] === t["平台签约中位数(元/㎡)"] && t["二手样本数"] === t["平台签约笔数"] &&
      t["二手样本期间"] === t["签约日期范围"] && t["签约页面"].startsWith("https://sz.esf.fang.com/chushou/") :
      t["二手价格依据"] === "成交样本" && t["二手来源"] === "open深楼市（星房谈）" &&
      t["二手参考(元/㎡)"] === t["公开成交中位数(元/㎡)"] && t["二手样本数"] === t["公开成交笔数"] &&
      t["公开成交来源"].includes("openshenzhen.cn")))).toBe(true);
  await choose(p, "asking");
  expect(await p.evaluate(() => directoryItems.length > 5 && directoryItems.every(t =>
    !t.estimated && (t.priceSource === "matched" || (t.priceSource === "board" && t.value === t.market.board.value) ||
      (t.priceSource === "trend" && t.value === t.market.trend.value) || (t.priceSource === "ask" && t.value === t.market.ask.value))))).toBe(true);
  await p.locator("#verifiedOnly").check();
  await expect.poll(() => p.evaluate(() => directoryItems.length)).toBe(before.verified);
  expect(await p.evaluate(() => directoryItems.every(t => t.priceSource === "ask" && !t.estimated &&
    t.value === t.market.ask.value && t.market.ask.first && t.market.ask.last && t.market.ask.medianArea > 0))).toBe(true);
  expect(await p.evaluate(() => publicMapUrl(false).search)).toContain("evidence=verified");
  const checked = await exportList(p);
  expect(checked.length).toBeGreaterThan(0);
  expect(checked.every(t => t["二手参考(元/㎡)"] === t["在售挂牌中位数(元/㎡)"] &&
    (t["示例挂牌链接"].includes("/ershoufang/sz-") || t["示例挂牌链接"].includes("m.fang.com/esf/sz/") ||
      (/^https:\/\/m\.kfang\.com\/sz\/ershoufang\/\d+\.html$/.test(t["示例挂牌链接"]) &&
        t["示例挂牌日期核对页"] === t["示例挂牌链接"].replace(/(\d+)\.html$/, "info/$1")) ||
      /^https:\/\/sz\.esf\.fang\.com\/chushou\/[38]_\d+\.htm$/.test(t["示例挂牌链接"])) && t["挂牌日期范围"] && t["挂牌面积中位数(㎡)"])).toBe(true);
  const units = await p.evaluate(() => directoryItems.map(({ name, market }) => {
    const { id, source, example } = market.ask;
    return { name, id, source, ...example };
  }));
  for (const t of checked) {
    const record = units.find(q => t["示例挂牌链接"].includes(q.id));
    expect(record).toBeTruthy();
    expect(t["示例挂牌日期"]).toBe(record.date);
    expect(Number(t["示例挂牌室数"])).toBe(record.rooms);
    expect(Number(t["示例挂牌面积(㎡)"])).toBe(record.area);
    expect(Number(t["示例挂牌单价(元/㎡)"])).toBe(record.amount);
    expect(t["示例挂牌总价(万)"]).toBe(record.total ? String(record.total) : "");
    expect(t["在售挂牌来源"]).toContain(t["示例挂牌平台"]);
  }
  await p.locator("#verifiedOnly").uncheck();
  await expect(p.locator("#verifiedSummary")).toContainText("平台");
  await choose(p, "direct");
  await expect(p.locator("#saleReview")).toBeHidden();
  expect(await p.evaluate(() => directoryItems.length)).toBe(before.direct);
  await choose(p, "auto");
  expect(await p.evaluate(() => directoryItems.length)).toBe(before.total);
});

test("买租同看按整租单价排序，双边各三条与详情、导出、分享保持一致", async ({ app: p }) => {
  await ready(p);
  const expected = await p.evaluate(() => {
    const count = n => directoryItems.filter(s => {
      const m = s.market, rent = m?.rent;
      return !m?.usage && rent?.last && rent.count >= n &&
        ["deal", "contract", "centanet", "ijSale", "ask"].some(k => m[k]?.count >= n);
    }).length;
    return [count(1), count(3)];
  });
  expect(expected[1]).toBeGreaterThan(5);
  await choose(p, "direct");
  const menu = p.locator("#saleEvidenceChoice");
  const sort = p.locator("#directorySort");
  await menu.selectOption("paired");
  await expect.poll(() => p.evaluate(() => directoryItems.length)).toBe(expected[0]);
  await sort.selectOption("lease");
  await expect.poll(() => p.evaluate(() => directoryItems.every((t, i, a) =>
    !t.estimated && !t.pin && t.market.rent?.last && t.market[t.priceSource]?.count &&
    (!i || t.market.rent.value >= a[i - 1].market.rent.value)))).toBe(true);
  await expect(p.locator(".pairedLease").first()).toContainText("整租挂牌");
  await menu.selectOption("paired3");
  await expect.poll(() => p.evaluate(() => directoryItems.length)).toBe(expected[1]);
  const link = await viewLink(p);
  expect(link).toContain("evidence=paired3");
  const rows = await exportList(p);
  expect(rows).toHaveLength(expected[1]);
  expect(rows.every(r => Number(r["单价样本最小面积(㎡)"]) >= 15 &&
    Number(r["单价样本最小面积(㎡)"]) <= Number(r["单价样本面积中位数(㎡)"]) &&
    Number(r["单价样本面积中位数(㎡)"]) <= Number(r["单价样本最大面积(㎡)"]))).toBe(true);
  expect(rows.every(r => Number(r["二手样本数"]) >= 3 && Number(r["整租挂牌条数"]) >= 3 &&
    Number(r["整租中位单价(元/㎡·月)"]) > 0 && r["当前数值是否估算"] === "否" && r["示例房源日期"])).toBe(true);
  await ready(p, link);
  await expect(menu).toHaveValue("paired3");
  await expect(p.locator('[data-home-scope="direct"]')).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => p.evaluate(() => directoryItems.length)).toBe(expected[1]);
  const item = await p.evaluate(() => ({ name: directoryItems[0].name, lease: directoryItems[0].market.rent.value }));
  await expect(p.locator(".pairedLease").first()).toContainText("¥" + item.lease);
  await p.locator(".localEntry").first().click();
  await expect(p.locator("#focusedCommunity")).toContainText(item.name);
  await expect(p.locator("#focusedCommunity .rentOffer")).toContainText("整租");
  await ready(p, url + "&metric=resale&evidence=paired");
  await sort.selectOption("lease");
  await choose(p, "auto");
  await expect(sort).toHaveValue("samples");
  await p.locator("#sampleStats").click();
  await p.locator("[data-paired-samples]").click();
  await expect(menu).toHaveValue("paired");
  await expect.poll(() => p.evaluate(() => directoryItems.length)).toBe(expected[0]);
});

test("按核对日回溯出售挂牌，切换 30 天、90 天与完整期限会同步列表、价格、导出和分享", async ({ app: p }) => {
  await ready(p, url + "&metric=resale&evidence=verified");
  const days = p.locator("#saleDays");
  const read = () => p.evaluate(() => directoryItems.map(t => {
    const q = t.market.ask;
    return [t.name, t.value, q.count, q.first, q.last, t.market.windowEnd || q.at];
  }));
  const base = await read();
  const allowed = n => base.filter(([, , , , last, at]) => Date.parse(at) - Date.parse(last) <= n * 86400000);
  for (const n of [90, 30]) {
    await days.selectOption(String(n));
    await expect.poll(async () => (await read()).length).toBe(allowed(n).length);
    const current = await read();
    expect(current.length).toBeGreaterThan(0);
    expect(current.length).toBeLessThan(base.length);
    expect(current.every(([, , , first, , at]) => Date.parse(at) - Date.parse(first) <= n * 86400000)).toBe(true);
    const csv = await exportList(p);
    expect(csv.map(t => [t["小区"], Number(t["二手参考(元/㎡)"]), Number(t["在售挂牌条数"]), t["挂牌回溯截止日"]]))
      .toEqual(current.map(t => [t[0], t[1], t[2], t[5]]));
    expect(csv.every(t => t["挂牌日期筛选"].includes(n + " 天"))).toBe(true);
  }
  const link = await viewLink(p);
  expect(link).toContain("days=30");
  const narrow = await read();
  await ready(p, link);
  await expect(days).toHaveValue("30");
  await expect.poll(read).toEqual(narrow);
  await days.selectOption("0");
  await expect.poll(read).toEqual(base);
  await choose(p, "auto");
  expect(await p.evaluate(() => publicMapUrl(false).searchParams.has("days"))).toBe(false);
});

test("整租日期先于户型面积汇总，近期挂牌证据随链接恢复，未标日和过期报价不进入", async ({ app: p }) => {
  const path = url + "&metric=estRent&layout=two&evidence=layout&dated=1";
  await ready(p, path + "&days=invalid");
  const days = p.locator("#leaseDays");
  await expect(days).toHaveValue("0");
  const read = () => p.evaluate(() => directoryItems.map(t => {
    const q = rentalOffer(t.market);
    return [t.name, t.value, q.count, q.first, q.last, q.example.date, t.market.windowEnd];
  }));
  const all = await read();
  await days.selectOption("30");
  await expect.poll(async () => (await read()).length).toBeLessThan(all.length);
  const recent = await read();
  expect(recent.length).toBeGreaterThan(0);
  expect(recent.every(([, , , first, , example, at]) => example >= first &&
    Date.parse(at) - Date.parse(first) <= 30 * 86400000)).toBe(true);
  expect(recent.some(([name, , count]) => all.find(t => t[0] === name)?.[2] > count)).toBe(true);
  await p.locator("#sampleSize").selectOption("1");
  await expect.poll(async () => (await read()).length).toBeLessThan(recent.length);
  const csv = await exportList(p);
  expect(csv.length).toBeGreaterThan(0);
  expect(csv.every(t => Number(t["两居最小面积(㎡)"]) >= 60 && Number(t["两居最大面积(㎡)"]) < 90 &&
    Date.parse(t["挂牌回溯截止日"]) - Date.parse(t["两居示例房源日期"]) <= 30 * 86400000)).toBe(true);
  const link = await viewLink(p);
  expect(new URL(link).searchParams.get("days")).toBe("30");
  const narrow = await read();
  await ready(p, link);
  await expect(days).toHaveValue("30");
  await expect.poll(read).toEqual(narrow);
  await p.locator(".localEntry").first().click();
  const card = p.locator("#focusedCommunity");
  await expect(card.locator(".offerWindow")).toContainText("整租 · 核对前 30 天");
  await card.locator("#toggleHomeCompare").click();
  const range = await p.evaluate(() => comparedHomeRows().find(t => t[0] === "挂牌日期筛选")?.[1]([...homeComparisons.values()][0]));
  expect(range[0]).toContain("30 天");
});

test("整租区分单价折算、同户型实际挂牌和合租，详情、对比、预算、分享、CSV 一致", async ({ app: p }) => {
  await ready(p, url + "&metric=estRent&layout=two&evidence=direct");
  await expect(p.locator("#sampleLayout")).toHaveValue("two");
  await choose(p, "multi");
  expect(await p.evaluate(() => directoryItems.length > 8 && directoryItems.every(s => !s.estimated &&
    s.market.rent.count >= 3 && s.value === Math.round(s.market.rent.value * 65 / 10) * 10))).toBe(true);
  await choose(p, "layout3");
  await expect.poll(() => p.evaluate(() => directoryItems.length > 2 && directoryItems.every(s =>
    s.market?.layouts?.two?.count >= 3 && s.value === s.market.layouts.two.value))).toBe(true);
  await choose(p, "layout");
  for (const key of ["one", "four", "three", "two"]) {
    await p.locator("#sampleLayout").selectOption(key);
    await expect.poll(() => p.evaluate(k => directoryItems.length > 3 && rentLayout === k && directoryItems.every(s => {
      const group = s.market?.layouts?.[k];
      return group?.value === s.value && !s.estimated && group.example.rooms === ["one", "two", "three", "four"].indexOf(k) + 1;
    }), key)).toBe(true);
  }
  await expect(p.locator(".localEntry").first()).not.toContainText("≈");
  const many = await p.evaluate(() => directoryItems.length);
  const dates = p.locator("#datedOnly");
  await dates.check();
  await expect.poll(() => p.evaluate(() => directoryItems.length > 0 && directoryItems.every(s =>
    s.market?.layouts?.two?.example?.date && !s.estimated))).toBe(true);
  expect(await p.evaluate(() => directoryItems.length)).toBeLessThan(many);
  await p.locator("#scoutToggle").click();
  await p.locator("#shareViewport").click();
  const datedUrl = await p.locator("#viewShareUrl").inputValue();
  expect(datedUrl).toContain("lng=");
  expect(datedUrl).toContain("dated=1");
  await ready(p, datedUrl);
  await expect(dates).toBeChecked();
  await expect.poll(() => p.evaluate(() => directoryItems.length > 0 && directoryItems.every(s =>
    s.market?.layouts?.two?.example?.date))).toBe(true);
  await dates.uncheck();
  await expect.poll(() => p.evaluate(() => directoryItems.length)).toBe(many);
  const limit = await p.evaluate(() => {
    const rents = directoryItems.map(t => t.value).sort((a, b) => a - b);
    return Math.max(500, Math.min(20000, Math.floor(rents[Math.floor(rents.length / 2)] / 100) * 100));
  });
  await p.locator("#toggleBudget").click();
  await p.locator('#budgetPopover [data-basis="estRent"]').click();
  await p.locator("#budgetRent").evaluate((el, num) => {
    el.value = String(num);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, limit);
  await expect.poll(() => p.evaluate(max => directoryItems.length > 0 && directoryItems.every(t => t.value <= max), limit)).toBe(true);
  expect(await p.evaluate(() => directoryItems.length)).toBeLessThan(many);
  await p.locator("#toggleBudget").click();
  const csv = await exportList(p);
  expect(csv.every(t => Number(t["两居整租月租中位数(元)"]) <= limit && t["示例卧室数"] === "2" &&
    t["当前数值是否估算"] === "否" && t["示例房源链接"].startsWith("https://") &&
    t["示例房源链接"] === t["两居示例链接"] && t["两居核对日期"] && t["两居挂牌来源"])).toBe(true);
  expect(csv.some(t => t["区域租金对照范围"] === "南山区" &&
    Number(t["住宅平均月租(元/㎡)"]) === szReport.areas.南山区 && t["租金对照统计月"] === szReport.period &&
    t["对照月报链接"] === `https://www.creprice.cn/report/sz/${szReport.period}.html`)).toBe(true);
  expect(csv.every(t => Number(t["两居标注面积条数"]) <= Number(t["两居整租条数"]) &&
    t["两居最低月租房源"].startsWith("https://") &&
    (!Number(t["两居标注面积条数"]) || (Number(t["两居最小面积(㎡)"]) <= Number(t["两居面积中位数(㎡)"]) &&
      Number(t["两居面积中位数(㎡)"]) <= Number(t["两居最大面积(㎡)"]))))).toBe(true);
  const sample = await p.evaluate(() => {
    const s = directoryItems[0];
    return { value: s.value, name: s.name, id: s.market.layouts.two.example.id };
  });
  await p.locator(".localEntry").first().click();
  await expect(p.locator("#focusedCommunity")).toContainText(sample.name);
  const area = p.locator("#focusedCommunity .rentBenchmark");
  await expect(area).toContainText("区域均值 · 非小区样本");
  await expect(area.locator("a")).toHaveAttribute("href", `https://www.creprice.cn/report/sz/${szReport.period}.html`);
  await expect(p.locator("#focusedCommunity .rentOffer")).toContainText("两居整租");
  await expect(p.locator("#focusedCommunity .rentOffer a").first()).toHaveAttribute("href", new RegExp(sample.id));
  await p.locator("#toggleHomeCompare").click();
  await expect.poll(() => p.evaluate(() => {
    const item = [...homeComparisons.values()][0];
    return comparedHomeRows().find(t => t[0] === "两居整租挂牌")?.[1](item)[0].replace(/\D/g, "");
  })).toBe(String(sample.value));
  const target = await p.evaluate(() => publicMapUrl(false).search);
  expect(target).toContain("evidence=layout");
  expect(target).toContain("layout=two");
  await ready(p, url + "&metric=estRent&evidence=layout&layout=two");
  await expect(p.locator('[data-home-scope="layout"]')).toHaveAttribute("aria-pressed", "true");
  await p.locator("#sampleLayout").selectOption("room");
  await expect(p.locator("#sampleChoices")).toBeVisible();
  await expect.poll(() => p.evaluate(() => directoryItems.length > 3 && directoryItems.some(s => s.estimated) &&
    directoryItems.every(s => s.estimated || s.market?.shared?.value === s.value) &&
    activeSampleScope() === "auto" && !publicMapUrl(false).searchParams.has("evidence"))).toBe(true);
});

test("合租单间按间计价，原房源、预算、对比和视野导出不混入整租", async ({ app: p }) => {
  await ready(p, url + "&metric=estRent&layout=room&evidence=layout&rentBand=3&dated=1");
  await expect(p.locator("#sampleLayout")).toHaveValue("room");
  await expect(p.locator("#sampleSize")).toBeHidden();
  await expect(p.locator("#datedOnly")).toBeHidden();
  await expect(p.locator("#leaseDays")).toBeVisible();
  await expect(p.locator("#sampleSummary")).toContainText("合租单间");
  const samples = () => p.evaluate(() => directoryItems.map(s => {
    const offer = s.market?.shared;
    return { value: s.value, name: s.name, id: offer?.example.id, amount: offer?.value, count: offer?.count, rooms: offer?.example.rooms,
      date: offer?.example.date, whole: s.market?.rent?.value, ok: !!offer && monthlyQuote(s.market) && !s.estimated && rentalOffer(s.market) === offer };
  }));
  const group = await samples();
  expect(group.length).toBeGreaterThan(1);
  expect(group.every(x => x.ok && x.amount === x.value)).toBe(true);
  const rows = await exportList(p);
  expect(rows.length).toBe(group.length);
  for (const [i, row] of rows.entries()) {
    const g = group[i];
    expect(row["当前数值是否估算"]).toBe("否");
    expect(row["月租计算依据"]).toContain("每间月租");
    expect(row["合租单间月租中位数(元)"]).toBe(String(g.amount));
    expect(row["合租单间条数"]).toBe(String(g.count));
    expect(row["单间示例套内室数"]).toBe(String(g.rooms));
    expect(row["单间示例日期"]).toBe(g.date);
    expect(row["单间示例链接"]).toContain(g.id);
    expect(row["示例房源链接"]).not.toContain(g.id);
  }
  const sample = group[0];
  await p.locator(".localEntry").first().click();
  const card = p.locator("#focusedCommunity");
  await expect(card.locator(".homePrice")).toContainText("合租挂牌");
  await expect(card.locator(".roomOffer")).toContainText("按一间房计租");
  await expect(card.locator(".roomOffer a").first()).toHaveAttribute("href", new RegExp(sample.id));
  const price = await card.locator(".homePrice .parcelPrice").innerText();
  expect(Number(price.replace(/\D/g, ""))).toBe(sample.amount);
  expect(price).not.toContain("≈");
  await expect(card.locator(".rentCash")).toContainText((sample.amount * 4).toLocaleString("zh-CN"));
  await p.locator("#toggleHomeCompare").click();
  await expect.poll(() => p.evaluate(() => {
    const h = [...homeComparisons.values()][0];
    const rows = comparedHomeRows();
    return !rows.some(r => r[0] === "整租原报价举例") &&
      rows.find(t => t[0] === "合租单间挂牌")?.[1](h)[0].replace(/\D/g, "");
  })).toBe(String(sample.value));
});

test("单间日期和室数条件独立，切换后可恢复，链接不会带入整租面积", async ({ app: p }) => {
  await ready(p, url + "&metric=estRent&layout=two&evidence=layout&rentBand=1&dated=1&days=90");
  await p.locator("#sampleLayout").selectOption("room");
  const days = p.locator("#leaseDays");
  await expect(days).toHaveValue("0");
  await expect(p.locator('[data-home-scope="auto"]')).toHaveAttribute("aria-pressed", "true");
  await days.selectOption("30");
  await expect(p.locator('[data-home-scope="layout"]')).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => p.evaluate(() => directoryItems.length > 0 && directoryItems.every(s =>
    !s.estimated && s.market?.shared && HomeMarket.inWindow(s.market.shared.first, s.market.windowEnd, 30)))).toBe(true);
  const target = await viewLink(p);
  expect(target).toContain("days=30");
  expect(target).toContain("layout=room");
  expect(target).toContain("evidence=layout");
  expect(target).not.toContain("rentBand=");
  await p.locator("#sampleLayout").selectOption("two");
  await expect(days).toHaveValue("90");
  await expect(p.locator("#sampleSize")).toHaveValue("1");
  await ready(p, target);
  await expect(days).toHaveValue("30");
  await expect(p.locator("#sampleSize")).toBeHidden();
  await choose(p, "layout3");
  await expect.poll(() => p.evaluate(() => directoryItems.every(s => s.market?.shared?.count >= 3))).toBe(true);
  await choose(p, "auto");
  await expect(days).toHaveValue("0");
});

test("综合月租优先用有日期的报价，同室数原价与面积折算分别标记，日期开关不改变户型", async ({ app: p }) => {
  await ready(p, url + "&metric=estRent&layout=two");
  const tally = () => p.evaluate(() => {
    const rows = directoryItems.filter(s => !s.estimated);
    const dated = q => !!q?.example?.date;
    const layout = s => !!s.market?.layouts?.two && (dated(s.market.layouts.two) || !dated(s.market.rent));
    const view = visibleParcels();
    const remote = s => s.market?.rent && !layout(s) && !!HomeMarket.remoteLeaseArea(s.market.rent, 65);
    return {
      total: directoryItems.length, count: rows.length, outlines: view.outlines,
      held: view.unpricedList.filter(remote).length, leaked: directoryItems.filter(remote).length,
      raw: rows.filter(layout).length, recent: rows.filter(s => dated(s.market?.layouts?.two) || dated(s.market?.rent)).length,
      bad: rows.filter(s => {
        const raw = layout(s);
        const expected = raw ? s.market.layouts.two.value : Math.round(s.market.rent.value * 65 / 10) * 10;
        return s.value !== expected || raw !== monthlyQuote(s.market);
      }).length,
    };
  });
  const a = await tally();
  // Count withheld area mismatches as visible outlines, never as estimates.
  expect(a.outlines).toBeGreaterThan(300);
  expect(a.held).toBeGreaterThan(0);
  expect(a.leaked).toBe(0);
  expect(a.total + a.held).toBeGreaterThan(300);
  expect(a.bad).toBe(0);
  expect(a.raw).toBeGreaterThan(60);
  expect(a.count).toBeGreaterThan(a.raw);
  await expect(p.locator("#sampleSummary")).toContainText("两居 " + a.raw + " · 折算 " + (a.count - a.raw));
  const csv = await exportList(p);
  expect(csv.filter(t => t["当前数值是否估算"] === "否").length).toBe(a.raw);
  await p.locator("#datedOnly").check();
  await expect.poll(async () => (await tally()).total).toBe(a.recent);
  expect(await p.evaluate(() => activeSampleScope())).toBe("auto");
  const b = await tally();
  expect(b.count).toBe(b.total);
  expect(b.bad).toBe(0);
  await p.locator("#scoutToggle").click();
  await p.locator("#shareViewport").click();
  const link = await p.locator("#viewShareUrl").inputValue();
  expect(link).toContain("dated=1");
  expect(link).not.toContain("evidence=");
  await ready(p, link);
  await expect(p.locator("#datedOnly")).toBeChecked();
  await expect.poll(async () => (await tally()).total).toBe(a.recent);
  await p.locator("#datedOnly").uncheck();
  await expect.poll(async () => (await tally()).total).toBe(a.total);
});

test("区级月报只调节缺报价的估算，零个邻居不会产生虚构距离和挂牌样本", async ({ app: p }) => {
  const view = "/?lng=120.152&lat=30.270&z=1050&metric=estRent&layout=two";
  await p.goto(view);
  await p.waitForFunction(() => marketCache.has("hz") && !marketPending.size && !cityShardLoading.size &&
    directoryItems.some(s => s.market?.rentEstimate?.districtRent && !s.market.rentEstimate.samples));
  const picked = await p.evaluate(() => {
    const items = directoryItems.filter(s => s.market?.rentEstimate?.districtRent);
    const t = items.find(s => !s.market.rentEstimate.samples);
    return { name: t.name, model: t.market.rentEstimate, value: t.value,
      incorrect: items.some(s => !s.estimated || rentalOffer(s.market)) };
  });
  expect(picked.incorrect).toBe(false);
  expect(picked.value).toBe(Math.round(picked.model.value * 65 / 10) * 10);
  const rows = await exportList(p);
  const matched = rows.filter(t => t["估租采用的区级月报单价(元/㎡·月)"]);
  expect(matched.length).toBeGreaterThan(0);
  expect(matched.every(t => t["当前数值是否估算"] === "是" &&
    t["估租采用的区级月报单价(元/㎡·月)"] === t["住宅平均月租(元/㎡)"] &&
    !t["整租挂牌条数"] && t["月租计算依据"].includes("区级月报"))).toBe(true);
  const row = matched.find(t => t["小区"] === picked.name);
  expect(row["附近整租样本小区数"]).toBe("0");
  expect(row["最近整租小区约距(米)"]).toBe("");
  await choose(p, "direct");
  expect(await p.evaluate(() => directoryItems.every(s => !s.estimated && !s.market?.rentEstimate?.districtRent))).toBe(true);
});

test("目录晚于成交返回时不发布临时计数，重绘完成才可导出", async ({ app: p }) => {
  let resume;
  const hold = new Promise(resolve => { resume = resolve; });
  const path = "**/data/communities/sz.json*";
  await p.route(path, async route => { await hold; await route.continue(); });
  try {
    await p.goto(url);
    await p.waitForFunction(() => cityShardLoading.has("sz") && marketCache.has("sz") &&
      directoryItems.some(t => t.market?.deal));
    await expect(p.locator("#sampleSummary")).toContainText("正在核对");
    await expect(p.locator("#sampleStats")).toBeHidden();
    await expect(p.locator("#parcelTally")).toBeHidden();
    await expect(p.locator("#exportParcels")).toBeDisabled();
    await p.locator("#scoutToggle").click();
    await p.locator("#shareViewport").click();
    await expect(p.locator("#viewShareLockHint")).toContainText("尚未齐全");
    await expect(p.locator("#viewShareLock input")).not.toBeChecked();
    expect(new URL(await p.locator("#viewShareUrl").inputValue()).searchParams.has("cuts")).toBe(false);
    await p.locator("#closeViewShare").click();
    await expect(p.locator("#shareViewport")).toBeFocused();
  } finally {
    resume();
  }
  await waitForCatalog(p);
  await expect(p.locator("#exportParcels")).toBeEnabled();
  const tally = await p.evaluate(() => visibleParcels().sampledOutlines + "/" + visibleParcels().outlines);
  await expect(p.locator("#parcelTally")).toContainText("地块样本 " + tally);
  await expect(p.locator("#sampleStats")).toBeVisible();
  await p.locator("#shareViewport").click();
  await expect(p.locator("#viewShareLockHint")).toBeHidden();
  await expect(p.locator("#viewShareLock input")).toBeChecked();
  expect(new URL(await p.locator("#viewShareUrl").inputValue()).searchParams.has("cuts")).toBe(true);
});

test("目录离线时保留独立的成交数据，重试不重复请求已有行情", async ({ app: p }) => {
  const path = "**/data/communities/sz.json*";
  let reads = 0;
  await p.route(shard, route => { reads++; return route.continue(); });
  await p.route(path, route => route.abort());
  await p.goto(url);
  await p.waitForFunction(() => !marketBusy() && marketOffline() && directoryItems.some(t => t.market?.deal));
  await expect(p.locator("#sampleSummary")).toContainText("部分小区样本加载失败");
  await p.unroute(path);
  await p.locator("#retryHomes").click();
  await waitForCatalog(p);
  await expect(p.locator("#retryHomes")).toBeHidden();
  expect(reads).toBe(1);
});

test("样本分片损坏时保留原有房价，重试仅请求缺失的城市并更新列表", async ({ app: p }) => {
  let reads = 0;
  await p.route(shard, route => {
    reads++;
    return route.fulfill({ json: { schema: 1, city: "其他城市", homes: [] } });
  });
  await p.goto(url);
  await p.waitForFunction(() => marketOffline() && !cityShardLoading.size && directoryItems.some(t => t.priceSource === "matched"));
  await expect(p.locator("#retryHomes")).toBeVisible();
  const before = await p.evaluate(() => directoryItems.filter(s => !s.estimated).length);
  expect(before).toBeGreaterThan(1);
  expect(reads).toBe(1);
  await p.unroute(shard);
  await p.locator("#retryHomes").click();
  await p.waitForFunction(n => !marketOffline() && marketCache.has("sz") &&
    directoryItems.filter(s => !s.estimated).length > n, before);
  await expect(p.locator("#retryHomes")).toBeHidden();
});

test("逐块复核估算、平台参考和未标日期的挂牌，切换名单不影响筛选或小区去重", async ({ app: p }) => {
  await p.setViewportSize({ width: 320, height: 680 });
  for (const rent of [false, true]) {
    await ready(p, url + (rent ? "&metric=estRent&layout=two" : "&metric=resale"));
    const stats = () => p.evaluate(() => {
      const v = visibleParcels();
      return [v.outlines - v.sampledOutlines - v.unpriced, v.sampledOutlines - v.checkedOutlines,
        v.unpriced, directoryItems.length];
    });
    const before = await stats();
    expect(Math.min(...before)).toBeGreaterThan(0);
    const list = p.locator("#unpricedList");
    const keys = ["parcelEstimated", "parcelRest", "unpricedToggle"];
    for (const [i, key] of keys.entries()) {
      const button = p.locator("#" + key);
      await button.press("Enter");
      await expect(button).toHaveAttribute("aria-expanded", "true");
      await expect(list).toHaveAttribute("aria-labelledby", key);
      await expect(list.locator("button")).toHaveCount(before[i]);
      expect(await stats()).toEqual(before);
      if (i === 1) await expect(p.locator("#unpricedNote")).toContainText(rent ? "未标日期" : "平台参考价");
    }
    await list.locator("button").first().press("Escape");
    await expect(p.locator("#unpricedToggle")).toBeFocused();
    await p.locator("#parcelEstimated").click();
    const first = list.locator("button").first();
    const name = await first.locator("span").textContent();
    await first.click();
    await expect(p.locator("#focusedCommunity")).toContainText(name);
  }
});

test("未定价轮廓可用键盘查看，分期明细独立显示和比较，不冒充小区均价", async ({ app: p }) => {
  await ready(p);
  const toggle = p.locator("#unpricedToggle");
  await expect(toggle).toBeEnabled();
  const n = await p.evaluate(() => visibleParcels().unpriced);
  await toggle.click();
  const list = p.locator("#unpricedList");
  await expect(list.locator("button")).toHaveCount(n);
  const group = list.getByRole("button", { name: /佳兆业·前海广场/ });
  await expect(group).toContainText("分期成交");
  await group.press("Escape");
  await expect(toggle).toBeFocused();
  await expect(list).toBeHidden();
  await toggle.press("Enter");
  await group.press("Enter");
  const card = p.locator("#focusedCommunity");
  const parts = card.locator(".partSales");
  await expect(parts).toContainText("佳兆业前海广场一期");
  await expect(parts).toContainText("佳兆业前海广场二期");
  await expect(parts.locator(".offerRow")).toHaveCount(2);
  const listings = card.locator(".unphased");
  await listings.locator("summary").click();
  await expect(listings).toContainText("不计入地块售价");
  await expect(listings.getByRole("link", { name: "查原挂牌" }).first()).toHaveAttribute("href", /^https:\/\/m\.fang\.com\/esf\/sz\//);
  const tainted = await p.evaluate(() => directoryItems.some(s => s.market?.unphased));
  expect(tainted).toBe(false);
  await expect(card.locator(".localBudget")).toHaveCount(0);
  await expect(card.locator(".parcelPrice")).toContainText("2 组");
  await card.locator("#toggleHomeCompare").click();
  const result = await p.evaluate(() => {
    const home = [...homeComparisons.values()][0];
    return [home.price || null, comparedHomeRows().find(t => t[0] === "分期成交中位数")?.[1](home)?.[0]];
  });
  expect(result[0]).toBeNull();
  expect(result[1]).toContain("一期");
  expect(result[1]).toContain("二期");
  await p.locator("#toggleCompareSheet").click();
  const table = await exportList(p, '[data-home-action="csv"]');
  const row = table.find(t => t["比较项目"] === "待核分期挂牌明细（不计价）");
  expect(row["佳兆业·前海广场"]).toMatch(/㎡.*核对 https:\/\/m\.fang\.com\/esf\/sz\//);
});

test("小区出售列表的标注日、示例价格和链接在地图与 CSV 一致", async ({ app: p }) => {
  const view = "/?lng=116.405338&lat=39.867962&z=1180&metric=resale";
  await p.goto(view);
  await p.waitForFunction(() => marketCache.has("bj") && !marketBusy() && !osmLoading &&
    directoryItems.some(t => t.name === "望坛新苑" && t.market?.ask?.source === "agency"));
  const row = (await exportList(p)).find(t => t["小区"] === "望坛新苑");
  expect(row["在售挂牌来源"]).toContain("我爱我家");
  expect(row["示例挂牌日期类型"]).toBe("页面标注");
  expect(row["示例挂牌平台"]).toBe("我爱我家");
  expect(row["示例挂牌链接"]).toMatch(/^https:\/\/bj\.5i5j\.com\/ershoufang\/200036033\//);
  expect(row["示例挂牌日期核对页"]).toBe("");
  expect(Math.abs(+row["示例挂牌总价(万)"] * 10000 / +row["示例挂牌面积(㎡)"] - +row["示例挂牌单价(元/㎡)"])).toBeLessThan(1.06);
  await p.goto(view + "&region=" + encodeURIComponent("北京|东城区") + "&osm=724202680");
  const unit = p.locator("#focusedCommunity .askUnit").first();
  await expect(unit.locator("a")).toHaveAttribute("href", row["示例挂牌链接"]);
  await expect(unit).toContainText(row["示例挂牌日期"] + " 页面标注");
  await expect(unit).toContainText(row["示例挂牌总价(万)"] + " 万");
  await expect(p.locator("#focusedCommunity")).toContainText("未确认首次上架时间");
});

for (const sale of [true, false]) {
  test("北京地铁周边" + (sale ? "出售" : "整租") + "按唯一小区和商圈核对，列表、详情与 CSV 同步", async ({ app: p }) => {
    const { wgs84ToGcj02Coord } = require("../../src/xiaoqu_parser");
    const { agencyRentalLink, agencySaleLink } = require("../../src/market_math");
    const data = require("../../data/home-markets/bj.json").homes;
    const selection = h => sale ? h.ask : h.layouts?.one?.example;
    const pick = data.find(h => h.center && h.ids.length === 1 && !h.usage && selection(h)?.source === "agency" &&
      selection(h).id.startsWith(sale ? "station/" : "subway/"));
    expect(pick).toBeDefined();
    const [lon, lat] = wgs84ToGcj02Coord(...pick.center.map(n => n / 1e5));
    const view = "/?lng=" + lon + "&lat=" + lat + "&z=1150&metric=" +
      (sale ? "resale&evidence=verified" : "estRent&layout=one&evidence=layout&dated=1");
    await p.goto(view);
    await p.waitForFunction(id => !marketBusy() && !osmLoading && directoryItems.some(t =>
      t.market?.ids?.includes(id)), pick.ids[0]);
    const row = (await exportList(p)).find(t => t["小区"] === pick.name);
    const link = sale ? agencySaleLink("bj", pick.ask) : agencyRentalLink("bj", selection(pick));
    expect(row[sale ? "示例挂牌链接" : "一居示例链接"]).toBe(link);
    if (sale) {
      expect(row["其中我爱我家地铁周边挂牌"]).toBe(String(pick.ask.byStation));
      expect(row["示例挂牌日期"]).toBe(pick.ask.example.date);
      expect(row["示例挂牌日期类型"]).toBe("页面标注");
    } else {
      expect(row["一居其中我爱我家地铁周边整租"]).toBe(String(pick.layouts.one.byStation));
      expect(row["一居示例房源日期"]).toBe(selection(pick).date);
      expect(row["一居示例日期类型"]).toBe("发布");
    }
    const visible = p.locator("#directoryEntries button small");
    const chips = await visible.evaluateAll(nodes => nodes.map(el => [el.dataset.coverKind, el.textContent,
      getComputedStyle(el).outlineStyle, getComputedStyle(el).backgroundColor]));
    expect(chips.length).toBeGreaterThan(0);
    for (const [kind, label, border, bg] of chips) {
      expect(kind).toBe(sale ? "offer" : "trade");
      expect(border === "dashed").toBe(/ [12]$/.test(label));
      expect(bg).not.toBe("rgba(0, 0, 0, 0)");
    }
    const region = await p.evaluate(id => {
      const r = directoryItems.find(t => t.market?.ids?.includes(id)).dist;
      return r.city + "|" + r.name;
    }, pick.ids[0]);
    await p.goto(view + "&osm=" + pick.ids[0] + "&region=" + encodeURIComponent(region));
    const card = p.locator("#focusedCommunity");
    await expect(card).toContainText(pick.name);
    await expect(card.locator('a[href="' + link + '"]').first()).toContainText(sale ? "地铁周边在售列表" : "地铁周边出租页");
    await expect(card).toContainText(sale ? "行政区和距检索站的直线距离" : "北京未标到站距离");
  });
}

test("杭州跨区同名的已售核对页只供定位，价格来自成交列表", async ({ app: p }) => {
  const view = "/?lng=120.281753&lat=30.163604&z=1200&metric=resale";
  await p.goto(view);
  await p.waitForFunction(() => marketCache.has("hz") && !marketBusy() && !osmLoading &&
    directoryItems.some(t => t.name === "阳光华庭" && t.market?.ijSale?.place?.sold));
  const row = (await exportList(p)).find(t => t["小区"] === "阳光华庭");
  expect(row["成交区位核对小区页"]).toMatch(/^https:\/\/hz\.5i5j\.com\/(?:ershoufang|zufang)\/100000000000223\//);
  expect(row["成交区位核对已售页"]).toMatch(/^https:\/\/hz\.5i5j\.com\/sold\/\d+\.html$/);
  expect(row["我爱我家成交列表"]).toMatch(/^https:\/\/hz\.5i5j\.com\/solds\//);
  await p.goto(view + "&region=" + encodeURIComponent("杭州市|萧山区") + "&osm=1111012280");
  const card = p.locator("#focusedCommunity");
  await expect(card).toContainText("区位复核");
  await expect(card).toContainText("仅用于确认位置");
  for (const field of ["成交区位核对小区页", "成交区位核对已售页", "我爱我家成交列表"]) {
    await expect(card.locator(`a[href="${row[field]}"]`).first()).toBeAttached();
  }
  expect(await p.evaluate(() => !!marketCache.get("hz").get(1523909794)?.ijSale)).toBe(false);
});

test("松山湖重叠区只保留一个中集智荟园，挂牌与带日期整租同址，用途待核", async ({ app: p }) => {
  await p.goto("/?lng=113.866928&lat=22.866761&z=1350&metric=resale&osm=701218779&region=" + encodeURIComponent("东莞市|松山湖园区"));
  await p.waitForFunction(() => marketCache.has("dg") && !marketBusy() &&
    selectedMicroCompound?.osmId === 701218779 && selectedMicroCompound.market);
  const summary = await p.evaluate(() => {
    const c = selectedMicroCompound, h = c.market;
    return [c.name, c.dist.sk, h.sk, !!h.ask?.count, HomeMarket.hasDates(h.rent),
      HomeMarket.choose(h, null, "paired"), HomeMarket.comparable(h)];
  });
  expect(summary).toEqual(["中集智荟园", "东莞|松山湖", "东莞|松山湖", true, true, null, null]);
  const note = p.locator("#focusedCommunity .usageNote");
  await expect(note).toContainText("大朗南");
  await expect(note).toContainText("青田路 8 号");
  await expect(note.locator('a[href*="ssl.dg.gov.cn"]')).toHaveCount(1);
  await expect(note.locator('a[href*="nr.dg.gov.cn"]')).toHaveCount(1);
});

test("江门住宅参考按原表区分步梯和电梯，导出保留江门专列与 PDF 原页", async ({ app: p }) => {
  await p.goto("/?lng=113.092466&lat=22.596205&z=1050&metric=estRent&layout=two");
  await p.waitForFunction(() => marketCache.has("jm") && !marketPending.size && !cityShardLoading.size &&
    directoryItems.some(t => t.name === "雅景花园" && t.market?.guide));
  await p.locator("#guideHeading").click();
  await p.locator("#guideSearch").fill("白沙街道");
  const target = p.locator("#guideList button").filter({ hasText: "雅景花园" });
  await expect(target).toContainText("步梯楼 13 · 电梯楼 16");
  const row = (await exportList(p)).find(t => t["小区"] === "雅景花园");
  expect(row["小区历史参考来源"]).toContain("www.jiangmen.gov.cn/attachment/");
  expect(row["2025年广州参考租金(元/㎡·月)"]).toBe("");
  expect(row["2025年江门参考租金(元/㎡·月)"]).toBe("步梯楼 13 · 电梯楼 16");
  await target.click();
  const guide = p.locator('#focusedCommunity [data-market-panel="rent"]');
  await expect(guide).toHaveJSProperty("open", true);
  await expect(guide).toContainText("2025 年 7 月 1 日");
  await expect(guide).toContainText("不参与估租");
  await expect(guide.locator("a")).toHaveAttribute("href", /3439399\.pdf#page=26$/);
});

test("深圳二手住房历史对照只查阅原表，不增加成交、挂牌或估价样本", async ({ app: p }) => {
  await ready(p);
  const heading = p.locator("#guideHeading");
  await expect(heading).toContainText("2021 年二手住房参考价");
  const before = await p.evaluate(() => directoryItems.filter(t => !t.estimated).length);
  await heading.click();
  const input = p.locator("#guideSearch");
  const target = p.locator("#guideList button").filter({ hasText: "南玻花园" });
  await input.fill("蛇口");
  await expect(target).toContainText("68,000 元/㎡");
  await input.fill("南玻花园");
  await expect(p.locator("#guideList button")).toHaveCount(1);
  const rows = await exportList(p);
  const row = rows.find(t => t["小区"] === "南玻花园");
  expect(row["2021年深圳二手住房参考价(元/㎡)"]).toBe("68000");
  expect(row["二手住房参考序号"]).toBe("1801");
  expect(row["二手住房参考原表"]).toMatch(/10193067\.pdf#page=43$/);
  expect(await p.evaluate(() => directoryItems.filter(t => !t.estimated).length)).toBe(before);
  await target.click();
  const card = p.locator("#focusedCommunity");
  const guide = card.locator(".resaleHistory");
  await expect(guide).toHaveJSProperty("open", true);
  await expect(guide).toContainText("未计入成交、挂牌或估算");
  await expect(guide.locator("a").last()).toHaveAttribute("href", row["二手住房参考原表"]);
  await card.locator("#toggleHomeCompare").click();
  const compared = await p.evaluate(() => {
    const home = [...homeComparisons.values()][0];
    return comparedHomeRows().find(t => t[0] === "2021 年二手住房参考价")?.[1](home);
  });
  expect(compared).toEqual(["68,000 元/㎡", "历史对照 · 蛇口 · 第 43 页 · 序号 1801"]);
  await ready(p, url + "&metric=estRent");
  await expect(heading).toContainText("2022 年官方参考租金");
  await heading.click();
  await expect(input).toHaveValue("");
  await expect(p.locator("#guideHelp")).toContainText("每平方米月租");
});

test("广州官方参考租金可按街道查阅、导出和比较，独立于在租样本及行情", async ({ app: p }) => {
  await p.goto("/?lng=113.323029&lat=23.130136&z=1050&metric=estRent&layout=two");
  await p.waitForFunction(() => marketCache.has("gz") && !marketPending.size && !cityShardLoading.size &&
    directoryItems.some(t => t.name === "六运小区" && t.market?.guide));
  const before = await p.evaluate(() => directoryItems.filter(t => !t.estimated).length);
  const heading = p.locator("#guideHeading");
  await expect(heading).toContainText("2025 年官方参考租金");
  await heading.click();
  const query = p.locator("#guideSearch");
  const target = p.locator("#guideList button").filter({ hasText: "六运小区" });
  await query.fill("天河南");
  await expect(target).toContainText("电梯楼 58");
  await query.fill("六运小区");
  await expect(target).toContainText("楼梯楼 51");
  await query.press("Escape");
  await expect(query).toHaveValue("");
  await expect(target).toBeVisible();
  expect(await p.evaluate(() => directoryItems.filter(t => !t.estimated).length)).toBe(before);
  const rows = await exportList(p);
  const row = rows.find(t => t["小区"] === "六运小区");
  expect(row["小区历史参考来源"]).toContain("zfcj.gz.gov.cn/attachment/");
  expect(row["2022年小区租金参考(元/㎡·月)"]).toBe("");
  expect(row["2025年广州参考租金(元/㎡·月)"]).toContain("电梯楼 58");
  await target.click();
  const card = p.locator("#focusedCommunity");
  const guide = card.locator('[data-market-panel="rent"]');
  await expect(guide).toContainText("2025 年官方参考租金");
  await expect(guide).not.toContainText("合租单间");
  if (row["合租单间条数"]) {
    const single = card.locator('[data-market-panel="room"]');
    await expect(single).toContainText("合租单间");
    await expect(single).toHaveJSProperty("open", false);
  }
  await expect(guide).toHaveJSProperty("open", true);
  await expect(guide.locator("a")).toHaveAttribute("href", /10744919\.pdf#page=33$/);
  await card.locator("#toggleHomeCompare").click();
  const val = await p.evaluate(() => {
    const home = [...homeComparisons.values()][0];
    return comparedHomeRows().find(t => t[0] === "官方租金 · 历史对照")?.[1](home);
  });
  expect(val.join(" ")).toContain("2025 年");
  expect(val[0]).toContain("电梯楼 58");
});

test("58 月均价格序列和单价可查、可导出，未披露的样本数保持空白", async ({ app: p }) => {
  await ready(p);
  const picked = await p.evaluate(() => {
    const t = directoryItems.find(item => item.market?.trend && item.priceSource === "trend") ||
      directoryItems.find(item => item.market?.trend);
    return t && { name: t.name, trend: t.market.trend, source: t.priceSource, id: t.market.ids[0] };
  });
  expect(picked).toBeTruthy();
  const rows = await exportList(p);
  const row = rows.find(r => r["小区"] === picked.name);
  const t = picked.trend;
  expect(row["58 二手月均(元/㎡)"]).toBe(String(t.value));
  expect(row["参考月份"]).toBe(t.month);
  expect(row["逐月单价(元/㎡)"].split(" / ")).toHaveLength(t.points.length);
  const ref = `https://mfang.58.com/sz/xinfang/xq${t.id}/fangjia/`;
  expect(row["月均参考来源"]).toBe(ref);
  if (picked.source === "trend") {
    expect(row["二手样本数"]).toBe("");
    expect(row["二手来源"]).toContain("月均");
    await choose(p, "direct");
    await p.locator("#saleEvidenceChoice").selectOption("observed");
    await expect.poll(() => p.evaluate(name => directoryItems.some(row => row.name === name), picked.name)).toBe(false);
  }
  await ready(p, url + "&region=" + encodeURIComponent("深圳市|南山区") + "&osm=" + picked.id);
  const card = p.locator("#focusedCommunity");
  const trend = card.locator(".priceTrend");
  await expect(card.locator('a[href="' + ref + '"]').first()).toHaveCount(1);
  await trend.locator("summary").first().click();
  await expect(trend.locator("svg")).toBeVisible();
  await expect(trend.locator("circle")).toHaveCount(t.points.length);
  await expect(trend.locator("svg")).toContainText(t.month);
  await trend.locator("details summary").click();
  await expect(trend.locator("dt").first()).toHaveText(t.month);
  await card.locator("#toggleHomeCompare").click();
  const label = await p.evaluate(() => comparedHomeRows().find(t => t[0] === "58 二手月均参考")?.[1]([...homeComparisons.values()][0]));
  expect(label.join(" ")).toContain(t.month);
});

test("只有历史月均的地块保留估算口径，走势图、对比及 CSV 单独标示日期", async ({ app: p }) => {
  await ready(p);
  const picked = await p.evaluate(() => {
    const c = visibleParcels().estimatedList.find(t => t.market?.pastTrend);
    return c && { id: c.osmId, name: c.name, prior: c.market.pastTrend };
  });
  expect(picked).toBeTruthy();
  const t = picked.prior;
  const rows = await exportList(p);
  const row = rows.find(r => r["小区"] === picked.name);
  expect(row["历史月均(元/㎡)"]).toBe(String(t.value));
  expect(row["历史月均截止月"]).toBe(t.month);
  expect(row["历史月均地址"]).toBe(t.address);
  expect(row["历史月度单价(元/㎡)"].split(" / ")).toHaveLength(13);
  expect(row["历史月均来源"]).toBe(`https://mfang.58.com/sz/xinfang/xq${t.id}/fangjia/`);
  expect([row["二手样本数"], row["58 二手月均(元/㎡)"], row["参考月份"]]).toEqual(["", "", ""]);
  await choose(p, "direct");
  expect(await p.evaluate(name => directoryItems.some(d => d.name === name), picked.name)).toBe(false);
  await ready(p, url + "&region=" + encodeURIComponent("深圳市|南山区") + "&osm=" + picked.id);
  const card = p.locator("#focusedCommunity");
  const archive = card.locator(".priorTrend");
  await expect(archive).toContainText("仅作历史对照");
  await expect(archive).toContainText(t.address);
  await archive.locator("summary").first().click();
  await expect(archive.locator("circle")).toHaveCount(13);
  await expect(archive.locator("svg")).toContainText(t.month);
  await card.locator("#toggleHomeCompare").click();
  const info = await p.evaluate(() => comparedHomeRows().find(t => t[0] === "历史月均 · 58 同城")?.[1]([...homeComparisons.values()][0]));
  expect(info.join(" ")).toContain(t.month);
});

test("混合用途和企业租约地块保留实价，不用住宅月供或周边估算补缺", async ({ app: p }) => {
  const region = encodeURIComponent("深圳市|南山区");
  const toHome = (id, x, y) => `/?region=${region}&osm=${id}&lng=${x}&lat=${y}&z=1330`;
  const card = p.locator("#focusedCommunity");
  const note = card.locator(".usageNote");
  await ready(p, toHome(903452928, 113.932359, 22.48732));
  await expect(note).toContainText("公寓");
  await expect(card.locator(".parcelPrice")).toContainText("元/㎡");
  await expect(card.locator(".localBudget")).toHaveCount(0);
  await card.locator("#toggleHomeCompare").click();
  await expect.poll(() => p.evaluate(() => {
    const rows = comparedHomeRows();
    const h = [...homeComparisons.values()][0];
    return h && rows.find(t => t[0] === "估算月供")?.[1](h)?.[0];
  })).toBe("需核实用途");
  await ready(p, toHome(638899231, 113.886497, 22.508684));
  await expect(note).toContainText("88.2 元/㎡·月");
  await expect(note.locator("a")).toHaveAttribute("href", /^https:\/\/www\.hkexnews\.hk\/listedco\//);
  await expect(card.locator(".localBudget")).toHaveCount(0);
  await expect.poll(() => p.evaluate(() => !selectedMicroCompound.evidence && !selectedMicroCompound.market?.rentEstimate)).toBeTruthy();
});

test("专项公告和城中村深链在样本慢到时仍可打开，未给出普通住房月供", async ({ app: p }) => {
  const region = encodeURIComponent("深圳市|南山区");
  const toHome = (id, x, y) => `/?region=${region}&osm=${id}&lng=${x}&lat=${y}&z=1330`;
  const focused = p.locator("#focusedCommunity");
  await p.route(shard, async route => {
    await new Promise(resolve => setTimeout(resolve, 550));
    await route.continue();
  });
  await p.goto(toHome(1050513124, 113.903494, 22.479765));
  const notice = focused.locator(".restrictedOffer");
  await expect(notice).toContainText("公共租赁");
  await expect(notice).toContainText("龙瑞佳园");
  await expect(notice.locator("a")).toHaveAttribute("href", /^https:\/\/www\.szns\.gov\.cn\//);
  await expect(focused.locator(".parcelPrice")).toContainText("暂无报价");
  await expect(focused.locator(".localBudget")).toHaveCount(0);
  expect(await p.evaluate(() => housingSummary(selectedMicroCompound.dist, false))).toBeNull();
  await p.locator("#toggleHomeCompare").click();
  await expect.poll(() => p.evaluate(() => comparedHomeRows().some(row => row[0].includes("专项住房")))).toBe(true);
  await p.goto(toHome(1389723652, 113.90892, 22.475315));
  await expect(notice).toContainText("保障性租赁");
  await expect(notice).toContainText("期内签约均价 107.87 元/㎡·月");
  await expect(notice.locator("a")).toHaveAttribute("href", /^https:\/\/disc\.static\.szse\.cn\/.*\.PDF#page=9$/);
  await expect(focused.locator(".localBudget")).toHaveCount(0);
  await p.locator("#toggleHomeCompare").click();
  await expect.poll(() => p.evaluate(() => {
    const row = comparedHomeRows().find(r => r[2] === "program");
    return row && [...homeComparisons.values()].some(h => row[1](h).join(" ").includes("107.87"));
  })).toBe(true);
  await p.goto(toHome(219962153, 113.93284, 22.49139));
  await expect(notice).toContainText("2022 年城中村参考月租");
  await expect(notice).toContainText("两房");
  await expect(notice.locator("a")).toHaveAttribute("href", /main\/village/);
  await expect(focused.locator(".localBudget")).toHaveCount(0);
  expect(await p.evaluate(() => selectedMicroCompound.isMatched)).toBe(false);
  // This unpriced village does have whole-home quotes. Those remain available.
  await p.goto(toHome(1498951965, 113.931739, 22.490329) + "&metric=estRent&evidence=direct&layout=two");
  await expect(focused).toContainText("湾厦新村");
  await expect(focused.locator(".parcelPrice")).toContainText("/月");
  await expect(focused.locator(".rentCash")).toContainText("押一付三");
  expect(await p.evaluate(() => housingSummary(selectedMicroCompound.dist, true).cards
    .some(c => c.title.includes("购房月供")))).toBe(false);
});

test("周边图标使用独立图形和高对比底色，公交、地铁、出入口可在图例单独开关", async ({ app: p }) => {
  await p.setViewportSize({ width: 390, height: 844 });
  await ready(p);
  const icons = await p.evaluate(() => Object.entries(osmCatalog).filter(([, v]) => v.group).map(([key, v]) => {
    const el = document.createElement("i");
    el.innerHTML = scoutBadge(key);
    const [back, symbol] = el.querySelectorAll("path");
    const brightness = v.color.slice(1).match(/../g).reduce((sum, hex, i) => {
      const c = parseInt(hex, 16) / 255;
      return sum + (c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4) * [.2126, .7152, .0722][i];
    }, 0);
    return { key, length: symbol.getTotalLength(), path: symbol.getAttribute("d"), back: back.getAttribute("d"),
      color: back.getAttribute("fill"), ratio: 1.05 / (.05 + brightness) };
  }));
  expect(icons.length).toBeGreaterThanOrEqual(35);
  expect(new Set(icons.map(s => s.path)).size).toBe(icons.length);
  expect(icons.every(s => s.ratio >= 4.5 && s.length > 10 && s.back)).toBe(true);
  const transit = icons.filter(s => ["bus", "subway", "exit"].includes(s.key));
  expect(new Set(transit.map(s => s.back)).size).toBe(3);
  expect(new Set(transit.map(s => s.color)).size).toBe(3);
  await p.locator("#scoutToggle").click();
  await p.locator('[data-group="transit"]').click();
  for (const { key, path: shape, color, back } of transit) {
    const btn = p.locator('#scoutKey [data-symbol="' + key + '"]');
    await btn.click();
    await expect(btn).toHaveAttribute("aria-pressed", "true");
    await expect(p.locator("#scoutKind")).toHaveValue(key);
    await expect.poll(() => p.evaluate(() => [...new Set([...document.querySelectorAll(".microPoiNode")]
      .map(t => t.dataset.kind))])).toEqual([key]);
    const node = p.locator(".microPoiNode").first();
    await expect(node.locator(".microPoiMedallion")).toHaveAttribute("fill", color);
    await expect(node.locator(".microPoiMedallion")).toHaveAttribute("d", back);
    await expect(node.locator("path").last()).toHaveAttribute("d", shape);
    await btn.click();
    await expect(btn).toHaveAttribute("aria-pressed", "false");
    expect(await p.evaluate(() => scoutKind)).toBe("");
  }
  expect(await p.locator("#scoutPanel").evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
});

test("收起面板仍可按图例切换公交和地铁，恢复综合不清除距离条件", async ({ app: p }) => {
  await p.setViewportSize({ width: 360, height: 810 });
  await ready(p, url + "&near=bus.800");
  await p.locator("#scoutToggle").click();
  await p.locator('[data-group="transit"]').click();
  await p.locator("#scoutClose").click();
  const strip = p.locator("#scoutQuick");
  await expect(strip).toBeVisible();
  const box = await strip.boundingBox();
  expect(box.x + box.width).toBeLessThanOrEqual(360);
  for (const kind of ["bus", "subway", "exit"]) {
    const b = strip.locator('[data-symbol="' + kind + '"]');
    await b.click();
    await expect(b).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => p.locator('.microPoiNode[data-kind="' + kind + '"]').count()).toBeGreaterThan(0);
    await expect(p.locator(".microPoiNode:not([data-kind='" + kind + "'])")).toHaveCount(0);
  }
  await p.locator("#scoutToggle").click();
  await expect(strip).toBeHidden();
  await expect(p.locator('#scoutPanel [data-symbol="exit"]')).toHaveAttribute("aria-pressed", "true");
  await p.locator("#scoutClose").click();
  await p.locator("#scoutAll").click();
  await expect(strip).toBeHidden();
  await expect(p.locator("#scoutLabel")).toHaveText("选房周边");
  await expect(p.locator("#scoutToggle")).toBeFocused();
  expect(await p.evaluate(() => publicMapUrl(false).searchParams.get("near"))).toContain("bus");
});

test("南山高密度站点处，价格标签可分行，保留完整价格并避开站点", async ({ app: p }) => {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    await p.setViewportSize({ width, height });
    await ready(p, "/?lng=113.918559&lat=22.522509&z=2400&nearby=mix.exit.subway.bus.park");
    const tags = p.locator(".compLabelNode .compLabelVal");
    await expect.poll(() => tags.count()).toBeGreaterThan(0);
    await expect(p.locator('.microPoiNode[data-kind="subway"] .microPoiTxt').first()).toBeVisible();
    if (width > 700) await expect(p.locator(".compLabelNode.twoRow").first()).toBeVisible();
    await expect.poll(() => p.evaluate(() => {
      const boxes = css => [...document.querySelectorAll(css)].map(el => el.getBoundingClientRect())
        .filter(b => b.width && b.height);
      const poi = boxes(".microPoiBg,.metroStBg,.xqPinBg");
      const labels = boxes(".compLabelBg");
      const hits = labels.some((b, i) => [...poi, ...labels.slice(i + 1)].some(a =>
        Math.min(a.right, b.right) > Math.max(a.left, b.left) + .5 &&
        Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top) + .5));
      return hits || [...document.querySelectorAll(".compLabelNode.twoRow")].some(el => {
        const box = el.querySelector(".compLabelBg").getBoundingClientRect();
        const text = el.querySelector(".compLabelTxt").getBoundingClientRect();
        const price = el.querySelector(".compLabelVal");
        return !price.textContent.trim() || price.getBoundingClientRect().top <= text.top + 3 ||
          text.left < box.left - 1 || text.right > box.right + 1 || text.bottom > box.bottom + 1 || text.top < box.top - 1;
      });
    })).toBe(false);
  }
});

test("地铁圆点避开小区名和站名，选中地铁时同一位置只显示一个标记", async ({ app: p }) => {
  await p.setViewportSize({ width: 1440, height: 900 });
  await ready(p);
  const dots = p.locator(".metroStDot");
  await expect.poll(() => dots.count()).toBeGreaterThan(2);
  await expect.poll(() => p.locator(".metroBadge[aria-label*='地铁'] path[fill-rule='evenodd']").count()).toBeGreaterThan(2);
  await expect.poll(() => p.locator(".compLabelNode").count()).toBeGreaterThan(4);
  const overlaps = () => p.evaluate(() => {
    const boxes = sel => [...document.querySelectorAll(sel)].map(n => n.getBoundingClientRect())
      .filter(rect => rect.width && rect.height);
    const labels = boxes(".compLabelBg,.metroStBg,.microPoiBg,.xqPinBg");
    return boxes(".metroStDot").filter(d => labels.some(b => b.left < d.right && b.right > d.left &&
      b.top < d.bottom && b.bottom > d.top)).length;
  });
  await expect.poll(overlaps).toBe(0);
  const count = await dots.count();
  await p.locator("#scoutToggle").click();
  await p.locator('[data-group="transit"]').click();
  await p.locator('#scoutKey [data-symbol="subway"]').click();
  await expect.poll(() => p.locator('.microPoiNode[data-kind="subway"]').count()).toBeGreaterThan(0);
  await expect.poll(() => dots.count()).toBeLessThan(count);
  await expect(p.locator(".metroBadge")).toHaveCount(0);
  await expect.poll(overlaps).toBe(0);
  await p.locator('#scoutKey [data-symbol="exit"]').click();
  await expect.poll(() => p.locator('.microPoiNode[data-kind="exit"]').count()).toBeGreaterThan(0);
  await expect.poll(overlaps).toBe(0);
});

test("仅样本可排除平台参考价，单项按样本量过滤、排序、分享并重开", async ({ app: p }) => {
  await ready(p);
  const expected = await p.evaluate(() => {
    const counts = directoryItems.map(t => Math.max(...["deal", "contract", "centanet", "ask"].map(k => t.market?.[k]?.count || 0)));
    return [counts.filter(n => n > 0).length, counts.filter(n => n >= 3).length];
  });
  await choose(p, "direct");
  const selector = p.locator("#saleEvidenceChoice");
  await expect(selector).toHaveValue("direct");
  await selector.selectOption("observed");
  await expect.poll(() => p.evaluate(() => directoryItems.length)).toBe(expected[0]);
  expect(await p.evaluate(() => directoryItems.every(t => !t.estimated && !t.pin && t.market[t.priceSource].count))).toBe(true);
  await selector.selectOption("observed3");
  await expect.poll(() => p.evaluate(() => directoryItems.length)).toBe(expected[1]);
  expect(expected[1]).toBeGreaterThan(40);
  expect(expected[1]).toBeLessThan(expected[0]);
  await p.locator("#directorySort").selectOption("count");
  await expect.poll(() => p.evaluate(() => {
    const counts = directoryItems.map(t => t.market[t.priceSource].count);
    return counts.every((n, i) => n >= 3 && (!i || n <= counts[i - 1]));
  })).toBe(true);
  const rows = await exportList(p);
  expect(rows.every(t => Number(t["二手样本数"]) >= 3 && !t["二手价格依据"].includes("平台价"))).toBe(true);
  await p.locator("#scoutToggle").click();
  await p.locator("#shareViewport").click();
  await expect(p.locator("#viewShareRules")).toContainText("成交或逐套挂牌");
  const link = await p.locator("#viewShareUrl").inputValue();
  expect(link).toContain("evidence=observed3");
  await ready(p, link);
  await expect(selector).toHaveValue("observed3");
  await expect(p.locator('[data-home-scope="direct"]')).toHaveAttribute("aria-pressed", "true");
  expect(await p.evaluate(() => directoryItems.every(t => !t.estimated && t.market[t.priceSource].count >= 3))).toBe(true);
});

test("调整色块不透明度保留样本限制，图层复位清除整租日期与面积筛选", async ({ app: p }) => {
  await ready(p, url + "&metric=estRent&layout=two&evidence=layout&dated=1&rentBand=1");
  await expect(p.locator("#sampleSize")).toHaveValue("1");
  await expect(p.locator("#datedOnly")).toBeChecked();
  await p.locator("#toggleDisplay").click();
  await expect(p.locator("#showEstimates")).not.toBeChecked();
  await p.locator("#compoundOpacity").press("ArrowLeft");
  await expect(p.locator("#showEstimates")).not.toBeChecked();
  await expect(p.locator("#showRegional")).toBeDisabled();
  await p.locator("#resetLayers").click();
  await expect(p.locator("#showEstimates")).toBeChecked();
  await expect(p.locator("#showRegional")).toBeEnabled();
  await expect(p.locator("#datedOnly")).not.toBeChecked();
  await expect(p.locator("#sampleSize")).toBeHidden();
  const link = await p.evaluate(() => publicMapUrl(false).search);
  expect(link).not.toMatch(/dated=|rentBand=|evidence=/);
  await p.keyboard.press("Escape");
  await choose(p, "layout");
  await expect(p.locator("#sampleSize")).toHaveValue("-1");
});

test("附近同类报价按小区比较，可翻页、按单价排序并直接核对所选来源", async ({ app: p }) => {
  await p.setViewportSize({ width: 390, height: 844 });
  const link = "/?lng=113.931789&lat=22.478829&z=1320&region=深圳市%7C南山区&osm=360733681&custom=private";
  await ready(p, link);
  const panel = p.locator("#focusedCommunity .nearHomes");
  await expect(panel).toBeVisible();
  if (!await panel.evaluate(t => t.open)) await panel.locator("summary").click();
  await panel.locator('[data-near-tab="offers"]').click();
  await expect(panel.locator(".nearRange")).toContainText("出售挂牌");
  await expect(panel.locator(".nearPriceCompare")).toContainText("本小区挂牌");
  const records = () => panel.locator(".nearHomeLink").evaluateAll(links =>
    links.map(a => [new URL(a.href).searchParams.get("osm"), Number(a.querySelector("b").textContent.replace(/\D/g, ""))]));
  await panel.locator(".nearSort").selectOption("low");
  const page1 = await records();
  expect(page1).toHaveLength(3);
  const next = panel.getByRole("button", { name: "附近小区下一页" });
  await next.click();
  await expect(panel.locator(".nearPages span")).toHaveText(/^4–6/);
  const joined = page1.concat(await records());
  expect(new Set(joined.map(r => r[0])).size).toBe(6);
  const values = joined.map(r => r[1]);
  expect(values).toEqual([...values].sort((a, b) => a - b));
  const href = () => panel.locator(".nearHomeLink").first().getAttribute("href");
  expect(await href()).toContain("evidence=verified");
  expect(await href()).not.toContain("custom");
  await panel.locator('[data-near-tab="deals"]').click();
  await expect(panel.locator(".nearPages span")).toHaveText(/^1–3/);
  await expect(panel.locator(".nearRange")).toContainText("成交单价");
  expect(await href()).toContain("evidence=deals");
  await panel.locator(".nearSort").selectOption("distance");
  await expect(panel.locator(".nearTabs [aria-pressed=true]")).toContainText("成交");
  expect(await p.evaluate(() => [activeSampleScope(), selectedMicroCompound.osmId])).toEqual(["auto", 360733681]);
  expect(await panel.evaluate(t => t.scrollWidth - t.clientWidth)).toBe(0);
  await ready(p, link + "&metric=resale&evidence=observed3");
  if (!await panel.evaluate(t => t.open)) await panel.locator("summary").click();
  await panel.locator('[data-near-tab="offers"]').click();
  expect(new URL(await href()).searchParams.get("evidence")).toBe("verified3");
  await panel.locator('[data-near-tab="deals"]').click();
  expect(new URL(await href()).searchParams.get("evidence")).toBe("deals3");
  await ready(p, link + "&metric=estRent&layout=two&evidence=layout&dated=1");
  await expect(panel.locator(".nearRange")).toContainText("同室数整租");
  await expect(panel.locator(".nearPriceCompare")).toContainText("本小区整租");
  await expect(panel.locator(".nearTabs")).toBeHidden();
  expect(await href()).toMatch(/layout=two/);
});

test("附近实例按独立样本打开，不携带原网址或自选条件，月租保持户型及面积", async ({ app: p }) => {
  const path = url + "&custom=local&metric=estRent&layout=two&evidence=layout&rentBand=1";
  await ready(p, path);
  const region = encodeURIComponent("深圳市|南山区");
  const [id, lon, lat] = await p.evaluate(() => {
    const c = [...renderedCompoundsByKey.values()].find(t => rentalOffer(t.market)?.count && t.dist?.sk === "深圳|南山" && !t.market.program);
    return [c.osmId, ...c.center];
  });
  const link = new URL(path, p.url());
  link.searchParams.set("lng", lon);
  link.searchParams.set("lat", lat);
  await ready(p, link.href + "&osm=" + id + "&region=" + region);
  const panel = p.locator("#focusedCommunity .nearHomes");
  await expect(panel).toContainText("附近两居 60–90㎡ 整租");
  if (!await panel.evaluate(el => el.open)) await panel.locator("summary").click();
  const links = panel.locator(".nearHomeLink");
  await expect(links.first()).toBeVisible();
  const href = new URL(await links.first().getAttribute("href"));
  const target = href.searchParams.get("osm");
  expect(target).not.toBe(String(id));
  expect(href.searchParams.has("custom")).toBe(false);
  expect(href.searchParams.get("layout")).toBe("two");
  expect(href.searchParams.get("dated")).toBe("1");
  expect(href.searchParams.get("rentBand")).toBe("1");
  const amount = Number((await links.first().locator("b").textContent()).replace(/\D/g, ""));
  await expect(panel.locator(".nearHomeProof a").first()).toHaveAttribute("href", /^https:\/\//);
  const open = p.waitForEvent("popup");
  await links.first().click();
  const destination = await open;
  await expect.poll(() => destination.evaluate(() => typeof selectedMicroCompound === "object" &&
    selectedMicroCompound && [selectedMicroCompound.osmId, rentalOffer(selectedMicroCompound.market)?.value])).toEqual([Number(target), amount]);
  await destination.close();
  expect(await p.evaluate(() => selectedMicroCompound.osmId)).toBe(id);
  await ready(p, "/?lng=" + lon + "&lat=" + lat + "&z=1250&metric=resale&region=" + region + "&osm=" + id + "&custom=private");
  await expect(panel).toContainText("成交");
  const sale = new URL(await links.first().getAttribute("href"));
  expect(sale.searchParams.get("evidence")).toBe("deals");
  expect(sale.searchParams.has("custom")).toBe(false);
  await ready(p, sale.href);
  await expect.poll(() => p.evaluate(() => selectedMicroCompound?.osmId)).toBe(Number(sale.searchParams.get("osm")));
});

test("底图同名的宝能太古城按海月站南北地块分开，搜索与成交来源各自对应", async ({ app: p }) => {
  await ready(p, "/?lng=113.9392&lat=22.5002&z=1350");
  await p.locator("#search").fill("宝能太古城");
  await expect(p.locator('[data-osm-way="328412135"]')).toContainText("宝能太古城北区");
  await expect(p.locator('[data-osm-way="328412142"]')).toContainText("宝能太古城南区");
  const observed = await p.evaluate(() => {
    return [328412135, 328412142].map(id => {
      const c = renderedCompoundsByKey.get("osm:" + id);
      return [c?.name, osmSearchHits.find(t => t.id === id)?.name, c?.market?.deal?.name, c?.market?.ids];
    });
  });
  expect(observed).toEqual([
    ["宝能太古城北区", "宝能太古城北区", "太古城北", [328412135]],
    ["宝能太古城南区", "宝能太古城南区", "太古城南", [328412142]],
  ]);
});

test("小区依据跟随实际取价，隐藏和重置在刷新后仍生效", async ({ app: p }) => {
  await ready(p);
  const tags = p.locator(".compLabelNode .priceBadge");
  await expect(tags.first()).toBeVisible();
  const checkTags = rent => p.evaluate(rent => {
    const bad = [];
    for (const el of document.querySelectorAll(".compLabelNode .priceBadge")) {
      const g = el.closest(".compLabelNode");
      const c = renderedCompoundsByKey.get(g.dataset.compkey), h = c.market;
      const value = g.querySelector(".compLabelVal");
      const expected = rent ? !HomeMarket.hasDates(rentalOffer(h)) ? "无日期" : monthlyQuote(h) ? "两居" : "折算" :
        HomeMarket.isDeal(c.priceSource) ? "成交" : c.priceSource === "ask" ? "挂牌" : "参考";
      const rect = g.querySelector(".compLabelBg").getBoundingClientRect();
      const tag = el.getBoundingClientRect(), desc = g.querySelector(".compLabelTxt").getBoundingClientRect();
      if (!value || !g.classList.contains("matched") || el.textContent.trim() !== expected ||
        rect.left > tag.left || tag.right > desc.left + 1 || desc.right > rect.right + 1) bad.push(c.name);
    }
    return bad;
  }, rent);
  expect(await checkTags(false)).toEqual([]);
  await p.locator("#toggleLabelPanel").click();
  await p.locator("[data-label-origin=off]").click();
  await expect(tags).toHaveCount(0);
  await ready(p, url + "&metric=estRent&layout=two");
  await expect(tags).toHaveCount(0);
  await p.locator("#toggleLabelPanel").click();
  await expect(p.locator("[data-label-origin=off]")).toHaveAttribute("aria-pressed", "true");
  await p.locator("[data-label-origin=on]").click();
  await expect(tags.first()).toBeVisible();
  expect(await checkTags(true)).toEqual([]);
  await p.locator("[data-label-content=names]").click();
  await expect(tags).toHaveCount(0);
  await expect(p.locator("[data-label-origin=on]")).toBeDisabled();
  await p.locator("#resetLabelCfg").click();
  await expect(p.locator("[data-label-origin=auto]")).toHaveAttribute("aria-pressed", "true");
  await p.setViewportSize({ width: 320, height: 575 });
  await ready(p, url + "&metric=estRent&layout=two");
  await expect(p.locator(".compLabelNode .compLabelVal").first()).toBeVisible();
  expect(await checkTags(true)).toEqual([]);
});

test("两居面积档只用实标整租，分享和 CSV 沿用有效档位，切回折算清空限制", async ({ app: p }) => {
  const path = url + "&metric=estRent&layout=two&evidence=layout";
  await ready(p, path);
  const choice = p.locator("#sampleSize");
  await expect(choice).toHaveValue("-1");
  const all = await p.evaluate(() => directoryItems.length);
  await choice.selectOption("1");
  const correct = () => p.evaluate(() => directoryItems.length > 2 && directoryItems.every(s => {
    const r = rentalOffer(s.market);
    const a = r?.areas || { min: r?.example.area, max: r?.example.area, count: 1 };
    return !s.estimated && monthlyQuote(s.market) && r.example.rooms === 2 && a.count === r.count &&
      a.min >= 60 && a.max < 90 && s.value === r.value;
  }));
  await expect.poll(correct).toBe(true);
  await expect(p.locator("#rentalSizeChoice")).toHaveValue("1");
  expect(await p.evaluate(() => directoryItems.length)).toBeLessThan(all);
  await expect(p.locator("#sampleSummary")).toContainText("两居 60–90㎡ 月租");
  await p.locator("#sampleStats").click();
  const breakdown = p.locator("#sampleBreakdown");
  await expect(breakdown.locator(".sampleBasis")).toContainText("两居 60–90㎡ 整租覆盖");
  await expect(breakdown.locator("dt")).toHaveCount(3);
  const counts = await p.evaluate(() => {
    const groups = directoryItems.map(s => rentalOffer(s.market));
    return [groups.length, groups.filter(q => q.count >= 3).length, groups.filter(q => !!q.example.date).length];
  });
  expect((await breakdown.locator("dd b").allTextContents()).map(Number)).toEqual(counts);
  const [total, , dated] = counts;
  // Only same-layout listings qualify. Dated and undated samples partition
  // the list and the count for converted unit prices must always be zero.
  const legends = [dated && "同室月租 " + dated, total > dated && "未标日期 " + (total - dated)];
  await expect(breakdown.locator(".sampleLegend span")).toHaveText(legends.filter(Boolean));
  await p.locator("#sampleStats").click();
  const rows = await exportList(p);
  expect(rows.length).toBeGreaterThan(2);
  expect(rows.every(t => t["整套挂牌月租面积档"] === "60–90㎡" && t["当前数值是否估算"] === "否" &&
    t["两居整租条数"] === t["两居标注面积条数"] && Number(t["两居最小面积(㎡)"]) >= 60 &&
    Number(t["两居最大面积(㎡)"]) < 90 && t["示例房源链接"] === t["两居示例链接"])).toBe(true);
  await choose(p, "layout3");
  await expect(choice).toHaveValue("1");
  await expect.poll(() => p.evaluate(() => directoryItems.length > 0 &&
    directoryItems.every(s => rentalOffer(s.market).count >= 3))).toBe(true);
  await choose(p, "layout");
  await p.locator("#datedOnly").check();
  await expect.poll(correct).toBe(true);
  const params = await p.evaluate(() => publicMapUrl(false).search);
  expect(params).toContain("rentBand=1");
  expect(params).toContain("dated=1");
  await ready(p, url + "&" + params.slice(1));
  await expect(choice).toHaveValue("1");
  await expect.poll(correct).toBe(true);
  expect(await p.evaluate(() => directoryItems.every(s => rentalOffer(s.market).example.date))).toBe(true);
  await choose(p, "direct");
  await expect(choice).toBeHidden();
  expect(await p.evaluate(() => publicMapUrl(false).searchParams.has("rentBand"))).toBe(false);
  await choose(p, "layout");
  await expect(choice).toHaveValue("-1");
  await ready(p, path + "&rentBand=8");
  await expect(choice).toHaveValue("-1");
});

test("读图指南按城市统计去重小区，窄屏可从表内直接查看买卖和有日期的整租", async ({ app: p }) => {
  const doc = require("../../data/home-markets/sz.json");
  const rows = doc.homes;
  const count = fn => rows.filter(fn).length;
  const sold = h => h.deal || h.contract || h.centanet || h.ijSale;
  const totals = [count(sold), count(h => h.ask), count(h => sold(h) || h.ask),
    count(h => h.rent || h.layouts), count(h => h.rent?.first || Object.values(h.layouts || {}).some(g => g.first)),
    count(h => !h.usage && (sold(h) || h.ask) && h.rent?.last)];
  await p.setViewportSize({ width: 360, height: 772 });
  await p.goto("/");
  await p.locator("#toggleDisplay").click();
  await p.locator("#marketIndexBtn").click();
  const box = p.locator("#marketIndex");
  await expect(box.locator("table")).toBeVisible();
  const tr = box.locator('tr[data-market="sz"]');
  const get = () => tr.locator("td").evaluateAll(cells => cells.map(t => Number(t.textContent.replaceAll(",", ""))));
  await expect.poll(get).toEqual(totals);
  const codes = fs.readdirSync(require("node:path").resolve(__dirname, "../../data/home-markets"))
    .filter(file => file.endsWith(".json")).map(file => file.slice(0, -5)).sort();
  expect(await box.locator("tbody tr").evaluateAll(rows => rows.map(row => row.dataset.market).sort())).toEqual(codes);
  expect(await p.locator("#mapGuide .guideBody").evaluate(t => t.scrollWidth - t.clientWidth)).toBeLessThan(2);
  const links = await tr.locator("a").evaluateAll(nodes => nodes.map(a => a.href));
  expect(links).toHaveLength(3);
  await ready(p, links[0]);
  expect(await p.evaluate(() => activeSampleScope() === "observed" &&
    directoryItems.every(t => !t.estimated && ["deal", "contract", "centanet", "ask"].includes(t.priceSource)))).toBe(true);
  await ready(p, links[1]);
  expect(await p.evaluate(() => directoryItems.every(t => !t.estimated && rentalOffer(t.market)?.first))).toBe(true);
  await ready(p, links[2]);
  expect(await p.evaluate(() => activeSampleScope() === "paired" &&
    directoryItems.every(t => !t.estimated && t.market?.rent?.first))).toBe(true);
});

test("近期挂牌的城市表能在手机上排序，跳转保留时间、室数和条数", async ({ app: p }) => {
  await p.setViewportSize({ width: 320, height: 630 });
  const { recentCoverage } = require("../../scripts/lib/home-coverage");
  const { homes } = require("../../data/home-markets/sz.json");
  await p.goto("/");
  await p.locator("#toggleDisplay").click();
  await p.locator("#marketIndexBtn").click();
  const box = p.locator("#marketIndex"), field = box.locator('tr[data-market="sz"]');
  const period = n => box.locator(`[data-index-days="${n}"]`);
  const links = {};
  for (const days of [90, 30]) {
    await period(days).click();
    await expect(period(days)).toHaveAttribute("aria-pressed", "true");
    const expected = recentCoverage(homes, days);
    const keys = ["ask", "ask3", "rent", "rent3", "two", "room"];
    expect(await field.locator("td").evaluateAll(cells => cells.map(t => Number(t.textContent.replaceAll(",", "")))))
      .toEqual(keys.map(k => expected[k]));
    links[days] = await field.locator("td").evaluateAll(cells => cells.map(t => t.querySelector("a")?.href || ""));
    const order = () => box.locator("tbody tr").evaluateAll(rows => rows.map(r => r.dataset.market));
    const read = () => box.locator("tbody td:first-of-type").evaluateAll(cells => cells.map(t => Number(t.textContent.replaceAll(",", ""))));
    const start = await order();
    const sort = box.locator("thead button").nth(1);
    await sort.click();
    const down = await read();
    expect(down).toEqual([...down].sort((a, b) => b - a));
    await box.locator("tbody tr").last().scrollIntoViewIfNeeded();
    const topGap = await box.locator("thead th").first().evaluate(el =>
      el.getBoundingClientRect().top - el.closest(".guideBody").getBoundingClientRect().top);
    expect(Math.abs(topGap)).toBeLessThan(2);
    await sort.click();
    expect(await read()).toEqual([...down].reverse());
    await box.locator("thead button").first().click();
    expect(await order()).toEqual(start);
    expect(await p.locator("#mapGuide .guideBody").evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThan(2);
  }
  await period(0).click();
  await expect(box.locator("thead")).toContainText("成交");
  await ready(p, links[90][1]);
  expect(await p.evaluate(() => activeSampleScope() === "verified3" && offerDays() === 90 && !!directoryItems.length &&
    directoryItems.every(t => t.market.ask?.count >= 3))).toBe(true);
  await ready(p, links[30][4]);
  expect(await p.evaluate(() => offerDays() === 30 && listedRent() && rentLayout === "two" && !!directoryItems.length &&
    directoryItems.every(t => monthlyQuote(t.market) && HomeMarket.hasDates(rentalOffer(t.market))))).toBe(true);
});

test("我爱我家成交与签约租金来自不同页面，出售地图、导出和详情可分别追溯", async ({ app: p }) => {
  const { wgs84ToGcj02Coord } = require("../../src/xiaoqu_parser");
  const rows = require("../../data/home-markets/sh.json").homes;
  const possible = rows.filter(h => h.ijSale && !h.contract && h.ids.length === 1 && h.center);
  const pick = possible.find(h => h.ijRents) || possible[0];
  expect(pick).toBeDefined();
  const [lon, lat] = wgs84ToGcj02Coord(...pick.center.map(n => n / 1e5));
  const uri = "/?lng=" + lon + "&lat=" + lat + "&z=1200&metric=resale&evidence=deals";
  await p.goto(uri);
  await p.waitForFunction(n => marketCache.has("sh") && !marketPending.size &&
    directoryItems.some(t => t.name === n && t.priceSource === "ijSale"), pick.name);
  const csv = await exportList(p);
  const record = csv.find(t => t["小区"] === pick.name);
  expect(record["我爱我家成交中位数(元/㎡)"]).toBe(String(pick.ijSale.value));
  expect(record["二手参考(元/㎡)"]).toBe(String(pick.ijSale.value));
  expect(record["我爱我家成交笔数"]).toBe(String(pick.ijSale.count));
  expect(record["二手来源"]).toBe("我爱我家成交");
  expect(record["我爱我家成交列表"]).toMatch(/^https:\/\/sh\.5i5j\.com\/solds\//);
  const region = await p.evaluate(n => {
    const r = directoryItems.find(t => t.name === n).dist;
    return r.city + "|" + r.name;
  }, pick.name);
  await p.goto(uri + "&osm=" + pick.ids[0] + "&region=" + encodeURIComponent(region));
  const card = p.locator("#focusedCommunity");
  await expect(card).toContainText(pick.name);
  await expect(card.locator('a[href="' + record["我爱我家成交列表"] + '"]').first()).toHaveCount(1);
  if (pick.ijRents) {
    expect(record["租赁签约列表"]).toContain("https://sh.5i5j.com/leaseds/");
    await card.locator(".signedRent summary").click();
    await expect(card.locator(".signedRent")).toContainText("未区分整租与合租");
    await expect(card.locator(".signedRent a")).toHaveCount(pick.ijRents.length);
    await card.locator("#toggleHomeCompare").click();
    expect(await p.evaluate(() => comparedHomeRows().some(t => t[0] === "我爱我家租赁签约"))).toBe(true);
  }
});

test("季度成交目录与地图使用同一份分组，面积和条数可叠加，链接与导出一致", async ({ app: p }) => {
  const { homes, qPeriod } = require("../../data/home-markets/sz.json");
  const { quarterCoverage } = require("../../scripts/lib/home-coverage");
  const { saleQuarter } = require("../../src/market_math");
  const q = quarterCoverage(homes, qPeriod);
  await p.setViewportSize({ width: 320, height: 640 });
  await p.goto("/");
  await p.locator("#toggleDisplay").click();
  await p.locator("#marketIndexBtn").click();
  const box = p.locator("#marketIndex");
  await box.locator('[data-index-days="quarter"]').click();
  const cells = box.locator('tr[data-market="sz"] td');
  const keys = ["deals", "deals3", "band0", "band1", "band2", "band3", "band4"];
  expect(await cells.evaluateAll(ds => ds.map(d => Number(d.textContent.replaceAll(",", ""))))).toEqual(keys.map(k => q[k]));
  expect(await p.locator("#mapGuide .guideBody").evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThan(2);
  const href = await cells.nth(3).locator("a").getAttribute("href");
  await p.setViewportSize({ width: 1400, height: 840 });
  await ready(p, "/" + href);
  const period = p.locator("#dealPeriod"), size = p.locator("#saleSize");
  await expect(period).toHaveValue(saleQuarter.key);
  await expect(size).toHaveValue("1");
  const actual = () => p.evaluate(() => directoryItems.map(t =>
    [t.market.ids[0], t.priceSource, t.value, t.market[t.priceSource].count]).sort((a, b) => a[0] - b[0]));
  const selected = await actual();
  expect(selected.length).toBeGreaterThan(0);
  for (const [id, source, value, count] of selected) {
    const h = homes.find(x => x.ids[0] === id);
    const g = source === "deal" ? h.qDeal : h[source].quarter || h[source];
    if (source !== "deal") {
      expect(g.first >= saleQuarter.start && g.last <= saleQuarter.end).toBe(true);
    }
    const row = g.singleBand === 1 ? g : g.bands.find(t => t.band === 1);
    expect([value, count]).toEqual([row.value, row.count]);
  }
  const csv = await exportList(p);
  expect(csv).toHaveLength(selected.length);
  expect(csv.every(t => t["成交时段筛选"] === saleQuarter.label && t["买卖面积筛选"] === "60–90㎡" &&
    (!t["公开成交笔数"] || t["公开成交期间"] === qPeriod.start + " 至 " + qPeriod.last))).toBe(true);
  await choose(p, "deals3");
  await expect.poll(actual).toEqual(selected.filter(t => t[3] >= 3));
  await choose(p, "deals");
  await expect.poll(actual).toEqual(selected);
  const link = await viewLink(p);
  expect(new URL(link).searchParams.get("quarter")).toBe(saleQuarter.key);
  await ready(p, link);
  await expect.poll(actual).toEqual(selected);
  await p.locator("#directoryEntries .localEntry").first().click();
  const card = p.locator("#focusedCommunity");
  await expect(card.locator(".offerWindow").first()).toContainText(saleQuarter.label);
  await expect(card.locator(".quarterInfo")).toHaveCount(0);
  const neighbor = card.locator(".nearHomes a[href*='osm=']").first();
  await expect(neighbor).toHaveAttribute("href", /quarter=2026Q4/);
  await expect(neighbor).toHaveAttribute("href", /saleBand=1/);
  await card.locator("#toggleHomeCompare").click();
  expect(await p.evaluate(() => comparedHomeRows().some(t => t[0] === "成交时段"))).toBe(true);
  await ready(p, link.replace("quarter=" + saleQuarter.key, "quarter=2026Q9"));
  await expect(period).toHaveValue("");
  await period.selectOption(saleQuarter.key);
  await expect.poll(actual).toEqual(selected);
  await choose(p, "auto");
  await expect(period).toBeHidden();
  expect(await p.evaluate(() => publicMapUrl(false).searchParams.has("quarter"))).toBe(false);
});

test("成交按实际面积分档，跨来源选价、笔数门槛、附近示例和分享保持同一档", async ({ app: p }) => {
  await ready(p);
  await choose(p, "deals");
  const size = p.locator("#saleSize");
  const actual = () => p.evaluate(() => directoryItems.map(t =>
    [t.market.ids[0], t.priceSource, t.value, t.market[t.priceSource].count]).sort((a, b) => a[0] - b[0]));
  const all = await actual();
  // Recompute from the public shard rather than the in-memory filtered view.
  const band = 1;
  const base = new Set(all.map(t => t[0]));
  const expected = [];
  for (const h of require("../../data/home-markets/sz.json").homes) {
    if (!base.has(h.ids[0])) continue;
    const candidates = ["deal", "contract", "centanet"].flatMap(k => {
      const g = h[k];
      const row = g?.singleBand === band ? g : g?.bands?.find(t => t.band === band);
      return row ? [[h.ids[0], k, row.value, row.count]] : [];
    });
    if (!candidates.length) continue;
    expected.push(candidates[0][1] === "deal" && candidates[0][3] >= 3 ? candidates[0] :
      candidates.sort((a, b) => b[3] - a[3])[0]);
  }
  expected.sort((a, b) => a[0] - b[0]);
  expect(expected.length).toBeGreaterThan(12);
  expect(expected.length).toBeLessThan(all.length);
  await size.selectOption("1");
  await expect.poll(actual).toEqual(expected);
  await expect(p.locator("#sampleSummary")).toContainText("60–90㎡");
  await expect(p.locator("#rentalSizeChoice")).toHaveValue("1");
  const csv = await exportList(p);
  expect(csv.length).toBe(expected.length);
  expect(csv.every(t => t["买卖面积筛选"] === "60–90㎡" && t["二手价格依据"].includes("60–90㎡") &&
    t["当前数值是否估算"] === "否" && Number(t["二手样本数"]) >= 1)).toBe(true);
  expect(csv.some(t => t["公开成交笔数"] &&
    t["公开成交笔数"] === t["60–90㎡成交笔数"] &&
    t["公开成交中位数(元/㎡)"] === t["60–90㎡成交中位数(元/㎡)"])).toBe(true);
  await choose(p, "deals3");
  const rich = expected.filter(t => t[3] >= 3);
  await expect.poll(actual).toEqual(rich);
  const link = await viewLink(p);
  expect(new URL(link).searchParams.get("saleBand")).toBe("1");
  await ready(p, link);
  await expect(size).toHaveValue("1");
  await expect.poll(actual).toEqual(rich);
  await p.locator("#directoryEntries .localEntry").first().click();
  const other = p.locator(".nearHomes a[href*='osm=']").first();
  await expect(other).toHaveAttribute("href", /saleBand=1/);
  await expect(other).toHaveAttribute("href", /evidence=deals3/);
  await ready(p, link.replace("saleBand=1", "saleBand=9"));
  await expect(size).toHaveValue("-1");
  await size.selectOption("1");
  await choose(p, "auto");
  await expect(size).toBeHidden();
  expect(await p.evaluate(() => publicMapUrl(false).searchParams.has("saleBand"))).toBe(false);
  await choose(p, "deals");
  await expect.poll(actual).toEqual(all);
});

test("逐套挂牌可同时选日期和面积，清除筛选后不会沿用旧单价", async ({ app: p }) => {
  await ready(p, url + "&metric=resale&evidence=verified&days=90&saleBand=1");
  const size = p.locator("#saleSize");
  await expect(p.locator("#saleSizeFilter")).toContainText("挂牌面积");
  await expect(size).toHaveValue("1");
  await expect(p.locator("#saleDays")).toHaveValue("90");
  const current = () => p.evaluate(() => directoryItems.map(t => ({
    id: t.market.ids[0], value: t.value, ask: t.market.ask, source: t.priceSource, end: t.market.windowEnd,
  })));
  const small = await current();
  expect(small.length).toBeGreaterThan(3);
  expect(small.every(t => t.source === "ask" && t.ask.value === t.value &&
    (t.ask.band ?? t.ask.singleBand) === 1 && Date.parse(t.end) - Date.parse(t.ask.first) <= 90 * 86400000)).toBe(true);
  const result = await exportList(p);
  expect(result.length).toBe(small.length);
  expect(result.every(t => t["买卖面积筛选"] === "60–90㎡" && t["在售挂牌中位数(元/㎡)"] === t["二手参考(元/㎡)"] &&
    Number(t["在售最低单价(元/㎡)"]) <= Number(t["二手参考(元/㎡)"]) &&
    Number(t["在售最高单价(元/㎡)"]) >= Number(t["二手参考(元/㎡)"]))).toBe(true);
  const receipt = new URL(await viewLink(p)).searchParams;
  expect([receipt.get("days"), receipt.get("saleBand")]).toEqual(["90", "1"]);
  const minimum = p.locator("#saleMinimum"), repeated = small.filter(t => t.ask.count >= 3);
  await minimum.selectOption("3");
  await expect.poll(current).toEqual(repeated);
  const checked = new URL(await viewLink(p));
  expect(checked.searchParams.get("evidence")).toBe("verified3");
  expect(checked.searchParams.get("days")).toBe("90");
  expect(checked.searchParams.get("saleBand")).toBe("1");
  await ready(p, checked.pathname + checked.search);
  await expect(minimum).toHaveValue("3");
  await expect(p.locator("#verifiedOnly")).toBeChecked();
  await expect.poll(current).toEqual(repeated);
  await minimum.selectOption("1");
  await expect.poll(current).toEqual(small);
  await size.selectOption("-1");
  await expect.poll(async () => (await current()).length).toBeGreaterThan(small.length);
  const all = await current();
  expect(small.every(t => all.some(g => g.id === t.id && g.ask.count >= t.ask.count))).toBe(true);
  await p.locator("#saleDays").selectOption("0");
  await expect.poll(async () => (await current()).every(g => !g.end)).toBe(true);
  await size.selectOption("2");
  await expect.poll(async () => (await current()).every(g => (g.ask.band ?? g.ask.singleBand) === 2)).toBe(true);
  await p.locator("#verifiedOnly").uncheck();
  await expect(size).toBeHidden();
  expect(await p.evaluate(() => publicMapUrl(false).searchParams.has("saleBand"))).toBe(false);
});

test("租赁签约独立目录可搜小区、选室数和导出，未标租法的记录不改变整租结果", async ({ app: p }) => {
  const doc = require("../../data/home-markets/sh.json");
  const { exampleView } = require("../../scripts/lib/home-coverage");
  const uri = exampleView(doc.homes, "signed");
  expect(uri).toContain("signed=1");
  await p.setViewportSize({ width: 360, height: 800 });
  await p.goto("/" + uri);
  await p.waitForFunction(() => marketCache.has("sh") && !marketBusy() && !osmLoading &&
    lastMicroPolySig === parcelDataVersion() && visibleParcels().signed.length > 0);
  const panel = p.locator("#signedDirectory");
  await expect(panel).toHaveJSProperty("open", true);
  await expect(panel.locator("summary")).toBeInViewport();
  await expect(panel).toContainText("未区分整租与合租");
  const view = () => p.evaluate(() => [visibleParcels().sampledOutlines,
    directoryItems.map(t => [t.name, t.value, t.estimated])]);
  const before = await view();
  const rows = p.locator("#signedList button");
  await expect(rows.first()).toBeVisible();
  const first = await p.evaluate(() => {
    const { c, g } = document.getElementById("signedList")._rows[0];
    return { c: { name: c.name }, g: { rooms: g.rooms } };
  });
  await p.locator("#signedRooms").selectOption(String(first.g.rooms));
  await p.locator("#signedSearch").fill(first.c.name);
  await expect(rows.first()).toContainText(first.c.name);
  const data = await exportList(p, "#exportSigned");
  expect(data.length).toBe(await rows.count());
  for (const row of data) {
    expect(row["租法"]).toBe("未区分整租与合租");
    expect(row["来源列表"]).toMatch(/^https:\/\/sh\.5i5j\.com\/leaseds\//);
    expect(row["住房室数"]).toBe(String(first.g.rooms));
  }
  expect(await view()).toEqual(before);
  expect(await panel.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThan(2);
  const q = await p.evaluate(() => publicMapUrl(false).search);
  expect(q).toContain("signed=1");
  expect(q).toContain("signedRooms=" + first.g.rooms);
  expect(decodeURIComponent(q)).not.toContain(first.c.name);
  await rows.first().click();
  await expect(p.locator("#focusedCommunity")).toContainText(first.c.name);
  await expect(p.locator("#focusedCommunity .signedRent")).toHaveJSProperty("open", true);
  await p.goto("/" + uri + "&signedRooms=" + first.g.rooms);
  await expect(panel.locator("summary")).toBeInViewport();
  await expect(p.locator("#signedRooms")).toHaveValue(String(first.g.rooms));
  await expect(p.locator("#signedSearch")).toHaveValue("");
  await expect(rows.first()).toContainText(first.g.rooms + " 室");
});

test("租赁签约分享尚在加载时开始新操作，不再弹开目录或移动阅读位置", async ({ app: p }) => {
  const doc = require("../../data/home-markets/sh.json");
  const { exampleView } = require("../../scripts/lib/home-coverage");
  let proceed, requested;
  const release = new Promise(resolve => { proceed = resolve; });
  const waiting = new Promise(resolve => { requested = resolve; });
  await p.route("**/home-markets/sh.json*", async route => {
    requested();
    await release;
    await route.continue();
  });
  await p.setViewportSize({ width: 360, height: 800 });
  await p.goto("/" + exampleView(doc.homes, "signed"));
  await waiting;
  await p.keyboard.press("Tab");
  proceed();
  await p.waitForFunction(() => marketCache.has("sh") && !marketBusy() && !osmLoading &&
    lastMicroPolySig === parcelDataVersion() && visibleParcels().signed.length > 0);
  await expect(p.locator("#signedDirectory")).toHaveJSProperty("open", false);
  expect(await p.evaluate(() => globalThis.scrollY)).toBe(0);
});

for (const viaStation of [false, true]) {
  const caption = viaStation ? "地铁周边出租页" : "小区出租页";
  test("我爱我家整租按原发布日筛选，" + caption + "、室数、导出与详情对应", async ({ app: p }) => {
    const { wgs84ToGcj02Coord } = require("../../src/xiaoqu_parser");
    const { agencyRentalLink } = require("../../src/market_math");
    const rows = require("../../data/home-markets/sh.json").homes;
    const pick = rows.find(h => h.layouts?.two?.example.source === "agency" &&
      h.layouts.two.example.id.startsWith("subway/") === viaStation && h.ids.length === 1 && h.center);
    expect(pick).toBeDefined();
    const [lon, lat] = wgs84ToGcj02Coord(...pick.center.map(n => n / 1e5));
    const uri = "/?lng=" + lon + "&lat=" + lat + "&z=1200&metric=estRent&layout=two&evidence=layout&dated=1";
    await p.goto(uri);
    await p.waitForFunction(id => marketCache.has("sh") && !marketPending.size &&
      directoryItems.some(t => t.market?.ids?.includes(id)), pick.ids[0]);
    const record = (await exportList(p)).find(t => t["小区"] === pick.name);
    const group = pick.layouts.two, example = group.example, link = agencyRentalLink("sh", example);
    expect(record["两居示例链接"]).toBe(link);
    expect(record["两居示例日期类型"]).toBe("发布");
    expect(record["两居示例房源日期"]).toBe(example.date);
    expect(record["两居挂牌来源"]).toContain("我爱我家");
    expect(record["两居其中我爱我家地铁周边整租"]).toBe(group.byStation != null ? String(group.byStation) : "");
    expect(record["两居整租月租中位数(元)"]).toBe(String(group.value));
    const region = await p.evaluate(id => {
      const r = directoryItems.find(t => t.market?.ids?.includes(id)).dist;
      return r.city + "|" + r.name;
    }, pick.ids[0]);
    await p.goto(uri + "&osm=" + pick.ids[0] + "&region=" + encodeURIComponent(region));
    const card = p.locator("#focusedCommunity");
    await expect(card).toContainText(pick.name);
    await expect(card.locator('a[href="' + link + '"]').first()).toContainText(caption);
    await expect(card).toContainText("我爱我家 · " + example.date + " 发布");
    await expect(card).toContainText("链接内容随平台更新");
    if (viaStation) await expect(card).toContainText("小区原名、站名和距离");
  });
}

test("覆盖图按地块主价来源分色，突出类型与折叠操作不改列表和筛选", async ({ app: p }) => {
  await ready(p);
  const toggle = p.locator("#coverageToggle");
  await toggle.click();
  const grid = p.locator("#coverageOrigins");
  const list = () => p.evaluate(() => directoryItems.map(t => [t.key, t.value]));
  const before = await list();
  const check = async expected => {
    await expect(grid).toBeVisible();
    await expect(p.locator("#coverageSample")).toHaveText(/^\d[\d,]*\/\d[\d,]*$/);
    const result = await grid.evaluate(el => {
      const rows = [...el.querySelectorAll("button:not([hidden])")].map(b => {
        const node = document.querySelector('.resCompound[data-cover-kind="' + b.dataset.coverKind + '"]');
        return [b.querySelector("span").textContent, Number(b.querySelector("b").textContent.replaceAll(",", "")),
          getComputedStyle(node).fill, getComputedStyle(b, "::before").backgroundColor];
      });
      const [n, total] = document.getElementById("coverageSample").textContent.replaceAll(",", "").split("/").map(Number);
      return { rows, n, total };
    });
    expect(result.rows.slice(0, 3).map(t => t[0])).toEqual(expected);
    expect(new Set(result.rows.map(t => t[2])).size).toBe(result.rows.length);
    expect(result.rows.slice(0, 3).every(t => t[2] === t[3])).toBeTruthy();
    expect(result.rows.reduce((sum, t) => sum + t[1], 0)).toBe(result.total);
    expect(result.rows.slice(0, 3).reduce((sum, t) => sum + t[1], 0)).toBe(result.n);
    expect(result.n).toBeGreaterThan(0);
    expect(result.total).toBeGreaterThan(result.n);
  };
  await check(["成交", "逐套挂牌", "平台参考"]);
  const trade = grid.locator('[data-cover-kind="trade"]');
  const example = p.locator('.resCompound[data-cover-kind="offer"]').first();
  await trade.click();
  await expect(trade).toHaveAttribute("aria-pressed", "true");
  await expect(example).toHaveCSS("opacity", "0.16");
  await p.locator("#coverageFold").click();
  await expect(grid).toBeHidden();
  await expect(p.locator("#coverageRatio")).toHaveText("成交");
  expect(await list()).toEqual(before);
  await p.keyboard.press("Escape");
  await expect(p.locator("#coverageRatio")).toHaveText(/\d%/);
  await expect(example).not.toHaveCSS("opacity", "0.16");
  await p.keyboard.press("Escape");
  await expect(toggle).toBeFocused();
  await expect(p.locator("#coverageLegend")).toBeHidden();
  await p.setViewportSize({ width: 360, height: 750 });
  await ready(p, url + "&metric=estRent&layout=two");
  await toggle.click();
  await check(["同室月租", "单价折算", "未标日期"]);
  const legend = await p.locator("#coverageLegend").boundingBox();
  const buttons = await p.locator(".zoomTools").boundingBox();
  expect(legend.x + legend.width).toBeLessThan(buttons.x);
  await trade.click();
  await trade.click();
  await expect(trade).toHaveAttribute("aria-pressed", "false");
  await p.locator("#coverageClose").click();
  await expect(toggle).toBeFocused();
});

test("买租覆盖按地块核对两边明细，切换依据和退出不残留高亮", async ({ app: p }) => {
  await ready(p);
  const toggle = p.locator("#coverageToggle");
  await toggle.click();
  const view = name => p.locator('#coverageViews [data-coverage-view="' + name + '"]');
  const chip = kind => p.locator('#coverageOrigins [data-cover-kind="' + kind + '"]');
  const sample = p.locator("#coverageSample");
  const list = () => p.evaluate(() => directoryItems.map(t => [t.key, t.value]));
  await expect(sample).toHaveText(/^\d[\d,]*\/\d[\d,]*$/);
  const before = await list();
  const price = await sample.innerText();
  const note = await p.locator("#coverageCriteria").innerText();
  await chip("offer").click();
  await view("pairs").click();
  await expect(p.locator("#coverageCriteria")).toContainText("带日期和面积的整租");
  await expect(p.locator("#coverageTitle")).toHaveText("买租都有");
  await expect(chip("offer")).toBeHidden();
  await expect(chip("offer")).toHaveAttribute("aria-pressed", "false");
  const actual = await p.evaluate(() => {
    const { minX, maxX, minY, maxY } = visibleContentBounds();
    const bins = { paired: 0, saleOnly: 0, rentOnly: 0, neither: 0 };
    let pairedFilter = 0, reviewed = 0, miss = 0, total = 0;
    for (const c of renderedCompoundsByKey.values()) {
      const { x, y } = c.cPt;
      if (x < minX || x > maxX || y < minY || y > maxY || !parcelShown(c) || (c.publicRef && !c.unitPrice)) continue;
      const m = c.market;
      const sale = m?.deal || m?.contract || m?.ijSale || m?.centanet || m?.ask;
      const rent = m?.rent?.last;
      if (HomeMarket.choose(m, null, "paired")) pairedFilter++;
      const kind = sale ? (rent ? "paired" : "saleOnly") : (rent ? "rentOnly" : "neither");
      if (c._node?.hasAttribute("data-cover-review") !== (kind === "paired" && !!m?.usage)) miss++;
      if (kind === "paired" && m.usage) reviewed++;
      bins[kind]++;
      total++;
      if (c._node?.dataset.coverKind !== kind) miss++;
    }
    return { bins, pairedFilter, reviewed, miss, total };
  });
  expect(actual.miss).toBe(0);
  const saleN = actual.bins.paired + actual.bins.saleOnly;
  const rentN = actual.bins.paired + actual.bins.rentOnly;
  await expect(p.locator("#coverageCriteria")).toHaveText(`成交或挂牌 ${saleN} · 带日期和面积的整租 ${rentN}`);
  expect(note).toMatch(new RegExp(`共 ${saleN} 处有成交或挂牌，其中 \\d+ 处主价用平台参考`));
  expect(actual.bins.paired).toBe(actual.pairedFilter + actual.reviewed);
  expect(actual.reviewed).toBeGreaterThan(0);
  await expect(p.locator("#coverageStatus")).toContainText(actual.pairedFilter + " 处可买租同看");
  expect(price.split("/")[1]).toBe(String(actual.total));
  await expect(sample).toHaveText(actual.bins.paired + "/" + actual.total);
  const colors = [];
  for (const [kind, count] of Object.entries(actual.bins)) {
    expect(count).toBeGreaterThan(0);
    await expect(chip(kind).locator("b")).toHaveText(String(count));
    const node = p.locator('.resCompound[data-cover-kind="' + kind + '"]').first();
    const fill = await node.evaluate(n => getComputedStyle(n).fill);
    if (kind !== "neither") expect(fill).toEqual(await chip(kind).evaluate(n => getComputedStyle(n, "::before").backgroundColor));
    colors.push(fill);
  }
  expect(new Set(colors).size).toBe(4);
  const swatches = p.locator("#directoryEntries .localEntry i[data-cover-kind]");
  await expect(swatches).toHaveCount(6);
  expect(await swatches.evaluateAll(nodes => nodes.every((n, i) => {
    const shown = directoryRecord(currentDirectory[i]);
    return n.dataset.coverKind === shown._node.dataset.coverKind &&
      getComputedStyle(n).backgroundColor === getComputedStyle(shown._node).fill;
  }))).toBeTruthy();
  const other = p.locator('.resCompound[data-cover-kind="saleOnly"]').first();
  await chip("rentOnly").click();
  await expect(other).toHaveCSS("opacity", "0.16");
  await expect(sample).toHaveText(actual.bins.rentOnly + "/" + actual.total);
  await p.keyboard.press("Escape");
  await expect(other).not.toHaveCSS("opacity", "0.16");
  await chip("paired").click();
  await view("price").click();
  await expect(sample).toHaveText(price);
  await expect(chip("paired")).toBeHidden();
  await expect(p.locator(".resCompound[data-cover-review]")).toHaveCount(0);
  await expect(p.locator("#coverageRatio")).toHaveText(/%$/);
  await view("pairs").click();
  await chip("rentOnly").click();
  await p.locator("#coverageClose").click();
  await expect(swatches).toHaveCount(0);
  await toggle.click();
  await expect(sample).toHaveText(price);
  await expect(view("price")).toHaveAttribute("aria-pressed", "true");
  await expect(p.locator("#coverageOrigins [aria-pressed=true]")).toHaveCount(0);
  expect(await list()).toEqual(before);
});

test("覆盖图 PNG 使用当前可见类别、颜色、计数和突出状态，去掉自选点和通勤起点", async ({ app: p }, info) => {
  await p.setViewportSize({ width: 390, height: 844 });
  await ready(p, url + "&coverage=pairs&highlight=rentOnly");
  await expect(p.locator("#coverageRatio")).toHaveText("仅整租");
  const download = p.waitForEvent("download");
  const result = await p.evaluate(async () => {
    const rendered = [], draw = CanvasRenderingContext2D.prototype.fillText;
    const encode = XMLSerializer.prototype.serializeToString;
    let focus, privateNode;
    const key = pngCoverageKey(390);
    setCommuteMode(true);
    setCommuteAnchorLonLat(113.9238, 22.4937, "本机测试起点");
    const active = document.getElementById("commuteOriginLayer").textContent;
    try {
      CanvasRenderingContext2D.prototype.fillText = function (label, ...args) {
        rendered.push(label);
        return draw.call(this, label, ...args);
      };
      XMLSerializer.prototype.serializeToString = function (node) {
        focus = node.dataset.coverageFocus;
        privateNode = !!node.querySelector("#siteMarkerLayer, #commuteRingLayer, #commuteOriginLayer");
        return encode.call(this, node);
      };
      await exportMapPng();
    } finally {
      CanvasRenderingContext2D.prototype.fillText = draw;
      XMLSerializer.prototype.serializeToString = encode;
      setCommuteMode(false);
    }
    return { rendered, focus, privateNode, key, active };
  });
  const file = await download;
  await file.saveAs(info.outputPath("coverage.png"));
  const { key, rendered } = result;
  expect(result.focus).toBe("rentOnly");
  expect(result.active).toContain("本机测试起点");
  expect(result.privateNode).toBe(false);
  expect(file.suggestedFilename()).toContain("买租覆盖");
  expect(key.rows).toBeGreaterThan(1);
  expect(key.items.filter(t => t.active).map(t => t.label)).toEqual(["仅整租"]);
  expect(key.items.slice(0, 4).map(t => t.label)).toEqual(["两者都有", "仅买卖", "仅整租", "均未覆盖"]);
  expect(new Set(key.items.slice(0, 4).map(t => t.fill)).size).toBe(4);
  for (const item of key.items) {
    expect(rendered).toContain(item.label);
    expect(rendered).toContain(item.count);
  }
  expect(rendered).not.toContain("逐套挂牌");
  expect(rendered.join(" ")).toContain("未包含自选通勤圈");
  expect(rendered.join(" ")).toContain("OpenStreetMap");
});

test("分享视野恢复对应的覆盖视图和突出类别，忽略跨图例和未知参数", async ({ app: p }) => {
  const view = name => p.locator('#coverageViews [data-coverage-view="' + name + '"]');
  const chip = kind => p.locator('#coverageOrigins [data-cover-kind="' + kind + '"]');
  await ready(p);
  await p.locator("#coverageToggle").click();
  await chip("offer").click();
  const priceUrl = new URL(await viewLink(p));
  expect(priceUrl.searchParams.get("coverage")).toBe("price");
  expect(priceUrl.searchParams.get("highlight")).toBe("offer");
  await view("pairs").click();
  await chip("saleOnly").click();
  await p.locator("#shareCoverage").click();
  const link = new URL(await p.locator("#viewShareUrl").inputValue());
  expect(link.searchParams.get("coverage")).toBe("pairs");
  expect(link.searchParams.get("highlight")).toBe("saleOnly");
  await expect(p.locator("#viewShareRules")).toContainText("买租覆盖");
  await expect(p.locator("#viewShareRules")).toContainText("仅买卖");
  await p.locator("#closeViewShare").click();
  expect(await p.evaluate(() => publicMapUrl(false).searchParams.has("highlight"))).toBe(false);
  await p.route(shard, async route => {
    await new Promise(resolve => setTimeout(resolve, 800));
    await route.continue();
  }, { times: 1 });
  await ready(p, link.href);
  await expect(view("pairs")).toHaveAttribute("aria-pressed", "true");
  await expect(chip("saleOnly")).toHaveAttribute("aria-pressed", "true");
  await expect(p.locator('.resCompound[data-cover-kind="rentOnly"]').first()).toHaveCSS("opacity", "0.16");
  await p.keyboard.press("Escape");
  expect(new URL(await viewLink(p)).searchParams.has("highlight")).toBe(false);
  await p.keyboard.press("Escape");
  expect(new URL(await viewLink(p)).searchParams.has("coverage")).toBe(false);

  await ready(p, priceUrl.href);
  await expect(chip("offer")).toHaveAttribute("aria-pressed", "true");
  await ready(p, url + "&coverage=pairs&highlight=estimate");
  await expect(view("pairs")).toHaveAttribute("aria-pressed", "true");
  await expect(p.locator("#coverageOrigins [aria-pressed=true]")).toHaveCount(0);
  await ready(p, url + "&coverage=unknown&highlight=paired");
  await expect(p.locator("#coverageLegend")).toBeHidden();
});

test("异常挂牌提示随详情和 CSV 展示，不改变原有计价和买租覆盖", async ({ app: p }) => {
  await ready(p);
  const base = await p.evaluate(() => {
    const s = directoryItems.find(row => {
      const h = row.market;
      return !row.pin && h?.sk === "深圳|南山" && !h.ask && h.rent && h.ids.length === 1 && !HomeMarket.dealKey(h);
    });
    return { name: s.market.name, sk: s.market.sk, id: s.market.ids[0] };
  });
  const { name, sk, id } = base;
  await p.route(shard, async route => {
    const response = await route.fetch();
    const doc = await response.json();
    doc.notices = [{ id, name, sk, issues: { ask: "2026-12-31" } }];
    await route.fulfill({ response, json: doc });
  });
  await ready(p);
  const rows = await exportList(p);
  const notes = rows.filter(row => row["暂未采纳的价格记录"]);
  expect(notes).toHaveLength(1);
  expect(notes[0]["小区"]).toBe(name);
  expect(notes[0]["暂未采纳的价格记录"]).toContain("出售挂牌单价相差过大");
  await ready(p, url + "&region=" + encodeURIComponent("深圳市|南山区") + "&osm=" + id);
  const flag = p.locator(".xqSpecCard .priceNotice").first();
  await expect(flag).toContainText("2026-12-31 核对");
  await expect(flag).toContainText("未用于定价或估算");
  expect(await p.evaluate(() => !!HomeMarket.choose(selectedMicroCompound.market, null, "observed"))).toBe(false);
});

test("逐套挂牌示例区分房源单价和面积档中位数，双页挂牌可以回查日期和住宅用途", async ({ app: p }) => {
  await ready(p, url + "&evidence=verified");
  const picked = await p.evaluate(() => {
    const units = directoryItems.filter(s => s.market?.ask?.example && s.market.sk === "深圳|南山");
    const item = s => ({ id: s.market.ids[0], q: s.market.ask });
    const kfang = units.find(s => s.market.ask.source === "kfang");
    const split = units.find(s => s.market.ask.bands?.length > 1 && s.market.ask.example.amount !== s.market.ask.value);
    return [kfang, split].map(s => s && item(s));
  });
  expect(picked.every(Boolean)).toBeTruthy();
  for (const [i, { id, q }] of picked.entries()) {
    await p.setViewportSize(i === 0 ? { width: 360, height: 740 } : { width: 1440, height: 900 });
    await ready(p, url + "&evidence=verified&region=" + encodeURIComponent("深圳市|南山区") + "&osm=" + id);
    const box = p.locator(".homeEvidence .askUnit").first();
    const t = q.example;
    await expect(box).toContainText(t.date);
    await expect(box).toContainText(t.rooms + " 室 · " + t.area + "㎡");
    await expect(box).toContainText(t.amount.toLocaleString("zh-CN") + " 元/㎡");
    if (t.total) await expect(box).toContainText(t.total + " 万");
    expect(await box.evaluate(b => b.scrollWidth <= b.clientWidth + 1)).toBeTruthy();
    if (i === 0) {
      const base = "https://m.kfang.com/sz/ershoufang/";
      await expect(box.getByText("看房网挂牌示例", { exact: false })).toHaveAttribute("href", base + q.id + ".html");
      await expect(box.getByText("核对挂牌日与用途", { exact: false })).toHaveAttribute("href", base + "info/" + q.id);
    } else {
      const split = p.locator(".homeEvidence .askBands");
      // 每个面积档内还有独立的原价详情，只通过外层标题展开面积档。
      const heading = split.locator(":scope > summary");
      await expect(heading).toContainText("按面积看出售挂牌");
      await heading.click();
      await expect(split.locator(".askBand")).toHaveCount(q.bands.length);
      for (const [index, sample] of q.bands.entries()) {
        const band = split.locator(".askBand").nth(index);
        await expect(band.locator(".offerRow")).toContainText(sample.value.toLocaleString("zh-CN") + " 元/㎡");
        await expect(band.locator(".askUnit a").first()).toHaveAttribute("href", new RegExp(sample.id));
      }
    }
  }
});

function sampleLink(h, metric) {
  const { wgs84ToGcj02Coord } = require("../../src/xiaoqu_parser");
  const [lng, lat] = wgs84ToGcj02Coord(...h.center.map(x => x / 1e5));
  const district = h.sk.split("|")[1];
  const region = encodeURIComponent("深圳市|" + district + (district.endsWith("区") ? "" : "区"));
  return `/?lng=${lng}&lat=${lat}&z=1280&region=${region}&metric=${metric}&osm=${h.ids[0]}`;
}

test("看房网整租能回查原房源，未标日期的整租不进入近期筛选", async ({ app: p }) => {
  const { homes } = require("../../data/home-markets/sz.json");
  const pick = homes.find(h => h.center && h.ids.length === 1 && h.rent?.kfang &&
    Object.keys(h.layouts || {}).length === 1);
  expect(pick).toBeDefined();
  await p.setViewportSize({ width: 320, height: 680 });
  await ready(p, sampleLink(pick, "estRent"));
  const box = p.locator("#focusedCommunity .rentOffer .leaseExample").first();
  await expect(box).toContainText("看房网");
  await expect(box).toContainText("未标上架日");
  await expect(box.locator("a")).toHaveAttribute("href", "https://m.kfang.com/sz/zufang/" + pick.rent.example.id + ".html");
  expect(await box.evaluate(t => t.scrollWidth - t.clientWidth)).toBeLessThan(2);
  expect(await p.evaluate(() => HomeMarket.hasDates(selectedMicroCompound.market.rent))).toBe(false);
  // A region URL without a parcel opens the district card, which replaces
  // the viewport list. Keep only the zoom and position for these two checks.
  const area = new URL(sampleLink(pick, "estRent"), p.url());
  area.searchParams.delete("region");
  area.searchParams.delete("osm");
  await ready(p, area + "&evidence=direct");
  expect(await p.evaluate(id => directoryItems.some(t => t.market?.ids?.includes(id)), pick.ids[0])).toBe(true);
  await ready(p, area + "&evidence=direct&dated=1&days=90");
  expect(await p.evaluate(() => offerDays())).toBe(90);
  expect(await p.evaluate(id => directoryItems.some(t => t.market?.ids?.includes(id)), pick.ids[0])).toBe(false);
});

test("季度成交在小区详情单独展示，不能用全时段笔数或冒充最后成交日", async ({ app: p }) => {
  const { homes, qPeriod } = require("../../data/home-markets/sz.json");
  const { saleQuarter } = require("../../src/market_math");
  const home = homes.find(h => h.center && h.ids.length === 1 && h.sk === "深圳|南山" &&
    h.qDeal?.count >= 3 && h.deal?.count > h.qDeal.count && !h.usage);
  expect(home).toBeDefined();
  await p.setViewportSize({ width: 390, height: 844 });
  await ready(p, sampleLink(home, "resale"));
  const detail = p.locator("#focusedCommunity .quarterInfo");
  await expect(detail.locator("summary")).toContainText(saleQuarter.label);
  await detail.locator("summary").click();
  await expect(detail).toContainText("全市记录截至 " + qPeriod.last);
  await expect(detail).toContainText(home.qDeal.value.toLocaleString("zh-CN") + " 元/㎡");
  await expect(detail).toContainText(home.qDeal.count + " 笔");
  await expect(detail).toContainText("笔数不相加");
  expect(await detail.evaluate(t => t.scrollWidth - t.clientWidth)).toBeLessThan(2);
  await ready(p, sampleLink(home, "resale") + "&evidence=deals&quarter=" + saleQuarter.key);
  const card = p.locator("#focusedCommunity");
  await expect(card.locator(".offerWindow").first()).toContainText(saleQuarter.label);
  await expect(card.locator(".quarterInfo")).toHaveCount(0);
  expect(await p.evaluate(() => selectedMicroCompound.market.deal.count)).toBe(home.qDeal.count);
});

test("整租折算显示原房源，切换真实同室数月租或多条样本后不混入个案", async ({ page: p }) => {
  const { homes } = require("../../data/home-markets/sz.json");
  const find = testHome => homes.find(h => h.sk === "深圳|南山" && h.ids.length === 1 && h.center && testHome(h));
  const single = find(h => h.rent?.count === 1 && h.rent.last && h.rent.example.rooms === 1 && h.layouts?.one?.count === 1 && !h.layouts.two && h.rent.example.area < 32.5);
  const several = find(h => h.rent?.count >= 3 && h.rent.last);
  await ready(p);
  const centers = await p.evaluate(homes => homes.map(h => wgs84ToGcj02Coord(h[0] / 1e5, h[1] / 1e5)), [single.center, several.center]);
  const view = (h, layout, scope) => {
    const [lon, lat] = centers[h === single ? 0 : 1];
    return `/?lng=${lon}&lat=${lat}&z=1450&region=深圳市%7C南山区&osm=${h.ids[0]}&metric=estRent&layout=${layout}&evidence=${scope}`;
  };
  const basis = p.locator(".homePrice .singleLeaseBasis").first();
  const x = single.rent.example;
  await ready(p, view(single, "two", "auto"));
  await expect(p.locator(".homePrice .parcelPrice").first()).toHaveText("暂不折算");
  await expect(p.locator(".homePrice").first()).toContainText("面积 65㎡");
  await expect(p.locator(".rentCash")).toHaveCount(0);
  await expect(basis).toContainText(`¥${x.amount.toLocaleString("zh-CN")}/月`);
  const one = p.locator("#focusedCommunity [data-quote-layout=one]");
  await expect(one).toContainText(`¥${x.amount.toLocaleString("zh-CN")}/月`);
  expect(await one.getAttribute("aria-label")).toContain(`${x.area}㎡`);
  await one.press("Enter");
  await expect(one).toHaveAttribute("aria-pressed", "true");
  await expect(p.locator(".homePrice").first()).toContainText(`${x.area}㎡ 整套报价`);
  await expect(one).toBeFocused();
  await expect(basis).toHaveCount(0);
  expect(await p.evaluate(() => [rentLayout, selectedMicroCompound.osmId, activeSampleScope()]))
    .toEqual(["one", single.ids[0], "auto"]);
  await p.locator("[data-return-layout=two]").click();
  await expect(p.locator(".homePrice .parcelPrice").first()).toHaveText("暂不折算");
  await expect(one).toBeFocused();
  await ready(p, view(single, "two", "direct"));
  await expect(p.locator(".leaseOptions")).toHaveCount(0);
  await expect(p.locator(".homePrice").first()).toContainText("面积差大");
  await expect(basis).toContainText(`原挂牌 · 1 室 ${x.area}㎡ · ¥${x.amount.toLocaleString("zh-CN")}/月`);
  await expect(p.locator(".homePrice").first()).toContainText("按 65㎡ 折算");
  await ready(p, view(single, "one", "layout"));
  await expect(basis).toHaveCount(0);
  await expect(p.locator(".homePrice").first()).toContainText(`${x.area}㎡ 整套报价`);
  await ready(p, view(several, "two", "direct"));
  await expect(basis).toHaveCount(0);
  await expect(p.locator(".homePrice").first()).toContainText("按 65㎡ 折算");
});

test("按挂牌户型切换月租时保留天数、面积与条数，分享和地图仍用同一地块", async ({ page: p }) => {
  const { homes } = require("../../data/home-markets/sz.json");
  await ready(p);
  const view = await p.evaluate(homes => {
    for (const h of homes) {
      const m = HomeMarket.forWindow(h, 90, "rent");
      for (const band of [1, 2, 3, 0, 4]) {
        const rows = HomeMarket.layoutKeys.map(key => [key, HomeMarket.leaseFor(m, key, "layout", band)])
          .filter(([, t]) => HomeMarket.hasDates(t));
        // Keep the shared parcel visible when the minimum rises to three.
        if (rows.length < 2 || rows[0][1].count < 3 || !rows.some(([, q]) => q.count < 3)) continue;
        const [lng, lat] = wgs84ToGcj02Coord(h.center[0] / 1e5, h.center[1] / 1e5);
        return { lng, lat, band, id: h.ids[0], rows, district: h.sk.split("|")[1] };
      }
    }
  }, homes.filter(h => h.center && h.ids.length === 1 && Object.keys(h.layouts || {}).length > 1));
  expect(view).toBeTruthy();
  await p.setViewportSize({ width: 320, height: 640 });
  const { lng, lat, district, id, band, rows } = view;
  const [from, [to, quote]] = rows;
  const path = `/?lng=${lng}&lat=${lat}&z=1830&region=深圳市%7C${district}区&osm=${id}` +
    `&metric=estRent&layout=${from[0]}&evidence=layout&rentBand=${band}&dated=1&days=90`;
  await ready(p, path);
  const button = p.locator(`#focusedCommunity [data-quote-layout="${to}"]`);
  await expect(button).toHaveAttribute("aria-pressed", "false");
  expect(await p.locator(".leaseChoices button").evaluateAll(items => items.map(t => t.dataset.quoteLayout)))
    .toEqual(rows.map(([key]) => key));
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await expect(p.locator(".homePrice .parcelPrice").first()).toHaveText(`¥${quote.value.toLocaleString("zh-CN")}/月`);
  await expect(button).toBeFocused();
  await p.locator("#dossierShareBtn").click();
  await expect(p).toHaveURL(new RegExp("layout=" + to));
  expect(Object.fromEntries(new URL(p.url()).searchParams)).toMatchObject({
    osm: String(id), layout: to, dated: "1", days: "90", evidence: "layout", rentBand: String(band),
  });
  await ready(p, path.replace("evidence=layout", "evidence=layout3"));
  expect(await p.evaluate(() => [activeSampleScope(), activeRentalBand(), leaseDays, rentLayout]))
    .toEqual(["layout3", band, 90, from[0]]);
  const choices = rows.filter(([, q]) => q.count >= 3).map(([key]) => key);
  expect(await p.locator(".leaseChoices button").evaluateAll(items => items.map(t => t.dataset.quoteLayout)))
    .toEqual(choices.some(key => key !== from[0]) ? choices : []);
});
