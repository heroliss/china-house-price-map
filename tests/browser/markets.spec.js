/* globals placeById, activeId, rentLayout, userIntent, estPlaceMonthlyRent */
const { test, expect } = require("./fixture");

async function openMarket(page, province, city, name, metric = "estRent") {
  await page.goto("/?" + new URLSearchParams({ region: city + "|" + name, province, metric, layout: "two" }));
  await expect(page.locator(".dossierTitle")).toContainText(name);
  if (metric === "estRent") {
    expect(await page.evaluate(() => [userIntent, rentLayout])).toEqual(["rent", "two"]);
  }
}

test("广州年度租金表保留原页和楼型，国家统计局指数可追溯不同月份", async ({ app: p }) => {
  await openMarket(p, "广东", "广州市", "天河区");
  await p.locator(".rentLookup summary").click();
  const quote = p.locator("#guideQuote");
  await p.selectOption("#guideHome", "0");
  const [page, name, ...prices] = await p.evaluate(() => placeById.get(activeId).rentGuide.matches[0]);
  await expect(quote).toContainText(name);
  await expect(quote.locator("a")).toHaveAttribute("href", new RegExp("zfcj\\.gz\\.gov\\.cn/.+\\.pdf#page=" + page + "$"));
  await expect(quote.locator(".rentQuote > div")).toHaveCount(1 + prices.filter(v => v > 0).length);
  for (const value of prices.filter(v => v > 0)) {
    await expect(quote).toContainText("¥" + (value * 65).toLocaleString("zh-CN") + "/月");
  }
  await p.selectOption("#guideHome", "");
  await expect(quote).toBeEmpty();
  const official = p.locator(".officialIndex");
  await official.locator("summary").click();
  await expect(official.locator("tbody tr")).toHaveCount(4);
  await expect(official.locator("td")).toHaveCount(16);
  const select = p.getByRole("combobox", { name: "国家统计局统计月份" });
  const old = await official.locator("a").getAttribute("href");
  expect(await select.locator("option").count()).toBeGreaterThanOrEqual(12);
  await select.selectOption("0");
  await expect(official.locator("summary")).toContainText(await select.locator("option").first().innerText());
  await expect(official.locator("a")).not.toHaveAttribute("href", old);
  await expect(official.locator("a")).toHaveAttribute("href", /^https:\/\/www\.stats\.gov\.cn\//);
});

test("港澳台分开引用当地租售数据，预算、户型和同面积月供对比一致", async ({ app: p }) => {
  for (const [province, city, area, marker, host] of [
    ["台湾", "台北市", "中山区", "整租单价中位数", "plvr.land.moi.gov.tw"],
    ["香港", "香港", "东区", "B 类平均月租", "www.rvd.gov.hk"],
    ["澳门", "澳门", "嘉模堂区", "全澳", "www.gov.mo"],
  ]) {
    await openMarket(p, province, city, area);
    const source = p.locator(".leaseSource");
    await expect(source).toContainText(marker);
    expect(new URL(await source.locator("a").getAttribute("href")).hostname).toBe(host);
    const { lease, monthly, reported } = await p.evaluate(() => {
      const r = placeById.get(activeId);
      return { lease: r.stat.lease, monthly: estPlaceMonthlyRent(r), reported: r.rentYield };
    });
    if (province === "台湾") expect(lease.count).toBeGreaterThanOrEqual(12);
    if (province !== "香港") expect(reported).toBeFalsy();
    const amount = Math.round(lease.raw * lease.rate * 65 / 10) * 10;
    expect(monthly).toBe(amount);
    const value = "¥" + amount.toLocaleString("zh-CN");
    await expect(p.locator(".priceHeroRow .priceHero")).toContainText(value);
    await expect(p.locator(".cashCompareBox")).toContainText("65㎡");
    await expect(p.locator(".cashCompareBox")).toContainText(value);
    if (province === "香港" || province === "澳门") {
      const history = p.locator(".publishedHistory");
      await history.locator("summary").click();
      const rows = history.locator("tbody tr");
      const points = await p.evaluate(() => placeById.get(activeId).stat.history);
      expect(points.length).toBeGreaterThanOrEqual(province === "香港" ? 12 : 4);
      await expect(rows).toHaveCount(points.length);
      await expect(history.locator(".historyMini svg path")).toHaveCount(2);
      await expect(rows.first()).toContainText(points.at(-1)[1].toLocaleString("zh-CN"));
      if (province === "澳门") {
        await expect(history).toContainText("全澳单季");
        await expect(rows.first().locator("a").first()).toHaveAttribute("href", points.at(-1)[4]);
      }
      await history.locator("summary").click();
    }
    if (province === "香港") {
      await expect(p.locator(".hkSize summary")).toContainText(value);
      await p.locator(".hkSize summary").click();
      await expect(p.locator(".hkSize tbody tr")).toHaveCount(5);
      await expect(p.locator(".hkSize .sizeCurrent th")).toContainText("B");
      await p.locator('[data-dlayout="room"]').click();
      await expect(p.locator(".cashCompareBox")).toContainText("23㎡");
      await expect(p.locator(".hkSize .sizeCurrent th")).toContainText("A");
    }
  }
});

test("缺二手房价时，独立保留可信新房或留空，不显示虚假租金和月供", async ({ app: p }) => {
  await openMarket(p, "西藏", "西藏", "昌都市", "newPrice");
  await expect(p.locator(".marketSource")).toContainText("新房参考");
  await expect(p.locator(".marketSource a")).toHaveAttribute("href", /^https:\/\/m\.fang\.com\/fangjia\//);
  await expect(p.locator("#paymentCalc")).toHaveCount(0);
  await openMarket(p, "海南", "海南", "三沙市", "resale");
  await expect(p.locator(".sourceFoot")).toContainText("暂无可核实");
  await expect(p.locator(".priceHero,.marketSource,.cashCompareBox,#paymentCalc")).toHaveCount(0);
});


test("城市价格对照带统计月和原页，主值不会被第二来源覆盖", async ({ app: p }) => {
  await openMarket(p, "广东", "广东", "深圳市", "resale");
  const other = p.locator(".marketSource .otherPrice");
  const ref = await p.evaluate(() => placeById.get(activeId).alternate);
  expect(ref.city).toBe(true);
  await expect(other).toContainText(ref.period);
  await expect(other.locator("a")).toHaveAttribute("href", "https://m.fang.com/fangjia/sz/");
  if (ref.matched) {
    await expect(other.locator(".matchedPrice")).toContainText("同月聚汇");
    expect((await other.locator(".matchedPrice").innerText()).replaceAll(",", "")).toContain(String(ref.matched));
  }
  await p.locator(".marketSource summary").click();
  await expect(p.locator(".marketSource details")).toContainText("房天下全市二手参考价");
});


test("未注明月份的板块只显示目录参考，跨月不比较或继承区县环比", async ({ app: p }) => {
  await p.route("**/data/china_street_plates.json*", async route => {
    const response = await route.fetch();
    const data = await response.json();
    const [a, b] = data.platesByDistrict["深圳|福田"].plates;
    delete a.period;
    a.m = "+8.00%";
    b.period = "2020-01";
    await route.fulfill({ response, json: data });
  });
  await openMarket(p, "广东", "深圳市", "福田区", "resale");
  const chip = idx => p.locator('.plateChip[data-pidx="' + idx + '"]');
  await expect(chip(0)).toContainText("目录参考");
  await chip(0).click();
  const banner = p.locator(".plateSelectedBanner");
  await expect(banner).toContainText("未注明月份");
  await expect(banner).not.toContainText(/较全区|\+8\.00%/);
  await expect(p.locator(".plateBox .metricBasis a")).toHaveAttribute("href", /\/sz_list_85\/$/);
  await chip(1).click();
  await expect(banner).toContainText("2020-01");
  await expect(banner).not.toContainText(/较全区|目录参考/);
  await expect(p.locator(".plateBox .metricBasis a")).toHaveAttribute("href", /\/sz_list_85_\d+\/$/);
});


test("东莞逐月网签按镇街、新房楼层和二手住宅分列，珠海租金使用所选面积", async ({ app: p }) => {
  const local = await (await p.request.get("/data/china_local_reports.json")).json();
  await openMarket(p, "广东", "东莞市", "东城街道", "resale");
  const report = p.locator("#localReportMount details");
  await report.locator("summary").click();
  const select = report.getByLabel("东莞网签镇街");
  await expect(select).toHaveValue("东城");
  await expect(select.locator("option")).toHaveCount(35);
  const latest = local.dg.months.at(-1);
  await expect(report.locator("tbody tr")).toHaveCount(3);
  for (const [i, [n, size, price]] of latest.rows.东城.entries()) {
    const cells = report.locator("tbody tr").nth(i).locator("td");
    await expect(cells).toHaveText([n === null ? "—" : n.toLocaleString("zh-CN"),
      size === null ? "—" : size.toFixed(2), price ? price.toLocaleString("zh-CN") : "—"]);
  }
  const bars = report.locator(".signingBar");
  await expect(bars).toHaveCount(12);
  await bars.first().click();
  await expect(report.getByLabel("东莞网签月份")).toHaveValue(local.dg.months[0].period);
  await expect(report.getByText("住建局原页")).toHaveAttribute("href", local.dg.months[0].url);
  await select.selectOption("滨海湾");
  await expect(report).toContainText("滨海湾");
  await openMarket(p, "广东", "东莞市", "东莞生态园", "resale");
  await report.locator("summary").click();
  await expect(select).toHaveValue("东莞市");
  await expect(report).toContainText("没有同名网签统计");
  await p.setViewportSize({ width: 340, height: 710 });
  await openMarket(p, "广东", "珠海市", "香洲区");
  await report.locator("summary").click();
  await expect(report.locator(".reportCurrent")).toContainText("香洲区");
  await expect(report.locator(".reportCurrent")).toContainText(Math.round(local.zh.rates.香洲区 * 65).toLocaleString("zh-CN"));
  expect(await report.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
});

test("地区切换后，迟到的网签统计不会覆盖当前详情", async ({ app: p }) => {
  let resume;
  const hold = new Promise(resolve => { resume = resolve; });
  await p.route("**/data/china_local_reports.json", async r => {
    const data = await r.fetch();
    await hold;
    await r.fulfill({ response: data });
  });
  const request = p.waitForRequest("**/data/china_local_reports.json");
  await openMarket(p, "广东", "东莞市", "东城街道", "resale");
  await request;
  await p.locator("#search").fill("广州市天河区");
  await p.locator("#rows [data-id]").filter({ hasText: "天河区" }).first().click();
  await expect(p.locator(".dossierTitle")).toContainText("天河区");
  const received = p.waitForResponse("**/data/china_local_reports.json");
  resume();
  await received;
  await expect(p.locator(".officialIndex").first()).toContainText("广州");
  await expect(p.locator("#localReportMount")).toBeEmpty();
});

test("深圳历史表按需加载，分区、街道与缺值独立展示，不改当前估租", async ({ app: p }) => {
  const asset = "/data/shenzhen_rents_2022.json";
  const hits = [];
  p.on("request", req => { if (req.url().endsWith(asset)) hits.push(req.url()); });
  await p.setViewportSize({ width: 320, height: 700 });
  await openMarket(p, "广东", "深圳市", "南山区");
  const before = await p.evaluate(() => estPlaceMonthlyRent(placeById.get(activeId)));
  const guide = p.locator("#szGuide");
  await expect(guide).toContainText("2022 年历史参考租金");
  expect(hits).toHaveLength(0);
  await guide.locator("summary").click();
  const select = guide.locator("select");
  await expect(select.locator("option")).toHaveCount(85);
  await expect(select.locator(":checked")).toHaveText("南山区 · 分区参考");
  const panel = guide.locator(".szQuote");
  await expect(panel).toContainText("109 元/㎡");
  await expect(panel).toContainText("¥7,085/月");
  await select.selectOption({ label: "南山区 · 蛇口街道" });
  await expect(panel).toContainText("¥8,775/月");
  await expect(panel).toContainText("未列");
  await expect(panel).not.toContainText("¥0/月");
  expect(await guide.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThan(2);
  await select.selectOption({ label: "大鹏新区 · 南澳街道" });
  await expect(panel).toContainText("大鹏新区 · 南澳街道");
  expect(await p.evaluate(() => estPlaceMonthlyRent(placeById.get(activeId)))).toBe(before);
  await expect(p.locator(".dossierTitle")).toContainText("南山区");
  expect(hits).toHaveLength(1);

  await p.route("**" + asset, r => r.fulfill({ json: { year: 2030, areas: {} } }));
  await p.reload();
  await guide.locator("summary").click();
  await expect(guide).toContainText("暂时无法加载");
  await expect(guide.locator("select")).toHaveCount(0);
  await expect(guide.getByRole("link", { name: /原始分区地图/ })).toHaveAttribute("href", /^https:\/\/zjj\.sz\.gov\.cn\//);
});
