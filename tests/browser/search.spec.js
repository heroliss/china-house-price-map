/* globals placeById, activeId, effectiveRentYield, medianCityYield, cityForSearch, selectedPlateInfo, selectedCommunityDetail, lookupDistrict, navigationRequest, flyToPlateHit, returnToList, sortPlaces, regionalObservations, isInherited, lastRowFiltered */
const { test, expect } = require("./fixture");

test("同名小区支持城市限定，市级清单不会被误绑到第一个板块", async ({ app: p }) => {
  await p.route("**/data/china_community_names.json", r => r.fulfill({ json: { cs: "晴天苑", sz: "晴天苑" } }));
  for (const [code, city] of [["cs", "长沙"], ["sz", "深圳"]]) {
    await p.route("**/data/communities/" + code + ".json", route => route.fulfill({ json: {
      code, city, updatedAt: "2026-11-18", details: {},
      plates: { [code + "_list_pinggu"]: [{ c: code, id: "999988", n: "晴天苑", p: 33800, m: "+0.20%" }] },
    } }));
  }
  await p.goto("/");
  const input = p.locator("#search");
  const hits = p.locator("#rows .row[data-comm-hit]");
  await input.fill("晴天苑");
  await expect(hits).toHaveCount(2, { timeout: 15000 });
  await p.locator("#provFilter").selectOption("广东");
  await expect(hits).toHaveCount(1);
  await expect(hits).toContainText("深圳");
  await p.locator("#provFilter").selectOption("");
  await input.fill("长沙市晴天苑");
  await expect(hits).toHaveCount(1);
  await expect(hits).toContainText("长沙");
  await hits.locator("button").click();
  await expect(p.locator("#focusedCommunity")).toContainText("晴天苑");
  expect(await p.evaluate(() => [placeById.get(activeId).label, selectedPlateInfo, selectedCommunityDetail.c]))
    .toEqual(["长沙", null, "cs"]);
  await p.locator("#dossierShareBtn").click();
  await expect(p).toHaveURL(/sample=cs%3A999988/);
  await p.reload();
  await expect(p.locator("#focusedCommunity")).toContainText("晴天苑");
  expect(await p.evaluate(() => selectedCommunityDetail.c)).toBe("cs");
});

test("缓存中同编号的新房和二手房不会串价，异常记录不参与搜索", async ({ app: p }) => {
  await p.addInitScript(() => {
    const item = { c: "sz", id: "882222", n: "测试云庭", m: "0%" };
    const items = [
      { ...item, isXf: true, p: 66666 }, { ...item, p: 33333 },
      { ...item, c: "cs", id: "2222", p: 1111 }, { ...item, id: "3", p: -1 }, { ...item, id: "4", n: 2, p: 50 },
    ];
    localStorage.setItem("atlas-xq-cache-v4", JSON.stringify({ plates: {
      sz_list_mock: { ts: Date.now(), items },
      sz_list_stale: { ts: 1, items: [{ ...item, id: "5", p: 5000 }] },
    } }));
    localStorage.setItem("atlas-micro-v1", "{");
  });
  await p.goto("/");
  await p.locator("#search").fill("深圳测试云庭");
  const rows = p.locator("#rows .row[data-comm-hit]");
  await expect(rows).toHaveCount(2);
  await rows.filter({ hasText: "新房" }).locator("button").click();
  await expect(p.locator("#focusedCommunity")).toContainText("新房参考");
  expect(await p.evaluate(() => [selectedCommunityDetail.price, selectedCommunityDetail.isXf])).toEqual([66666, true]);
  await p.locator("#backToResults").click();
  await rows.filter({ hasText: "小区" }).locator("button").click();
  await expect(p.locator("#focusedCommunity")).toContainText("平台样本");
  expect(await p.evaluate(() => [selectedCommunityDetail.price, !!selectedCommunityDetail.isXf])).toEqual([33333, false]);
});

test("返回搜索列表后，迟到的板块导航不得重新打开详情", async ({ app: p }) => {
  await p.goto("/");
  const result = await p.evaluate(async () => {
    const before = navigationRequest;
    const nav = flyToPlateHit({ city: "深圳", sk: "深圳|南山", pIdx: 0 });
    returnToList();
    await nav;
    return [!!(await lookupDistrict("深圳|南山", "深圳")), navigationRequest > before, activeId];
  });
  expect(result).toEqual([true, true, null]);
});

test("缺失租金回报率时按所属城市或全国中位数补充，省份导航不误选城市", async ({ app: p }) => {
  await p.goto("/");
  const yields = await p.evaluate(() => {
    const parent = cityForSearch("深圳市");
    const sample = { province: "广东", city: "深圳市", name: "南山区", isDetail: true, dataLevel: "district" };
    return [effectiveRentYield(sample), parent.rentYield, effectiveRentYield({ ...parent, rentYield: null }), medianCityYield];
  });
  expect(yields[0]).toBe(yields[1]);
  expect(yields[2]).toBe(yields[3]);
  await p.locator("#search").fill("深圳市");
  await p.locator("#rows .row[data-id]").filter({ hasText: "深圳" }).first().locator(".locBtn").click();
  await expect(p.locator("#navBreadcrumb")).toContainText("深圳市");
  await p.locator("#navBreadcrumb").getByRole("button", { name: "广东" }).click();
  await expect(p.locator(".sideScroll")).not.toHaveClass(/inspecting/);
  expect(await p.evaluate(() => activeId)).toBe(null);
});


test("现行街道名与旧称共用行情、定位和收藏，市名相近不能跨市跳转", async ({ app: p }) => {
  await p.addInitScript(() => globalThis.localStorage.setItem("atlas-favs", JSON.stringify(["中山市|南朗镇"])));
  await p.goto("/?" + new URLSearchParams({ region: "中山市|石岐区", province: "广东" }));
  await expect(p.locator(".dossierTitle")).toContainText("石岐街道");
  await expect(p.locator(".marketSource")).toContainText("聚汇原页");
  await p.goto("/");
  await p.locator("#favScopeBtn").click();
  const district = p.locator("#rows .row[data-id]");
  await expect(district).toHaveCount(1);
  await expect(district).toContainText("南朗街道");
  await p.locator('[data-scope="all"]').click();
  for (const q of ["中山南朗镇", "中山市南朗街道", "东莞南城区"]) {
    await p.locator("#search").fill(q);
    await expect(district.first()).toContainText(q.includes("中山") ? "南朗街道" : "南城街道");
  }
});

test("综合榜不重复上级价格，搜索可定位，分布与同比不把重复值和环比当作样本", async ({ app: p }) => {
  await p.goto("/?lng=114.172&lat=22.319&z=25");
  const input = p.locator("#search");
  await input.fill("油尖旺区");
  await expect(p.locator("#rows .row[data-id]").filter({ hasText: "油尖旺区" }).first()).toContainText("上级");
  await input.fill("");
  await expect(p.locator("#listSummary")).toContainText("不含沿用价");
  await p.selectOption("#sortSelect", "chgDesc");
  const result = await p.evaluate(() => {
    const parent = { inherited: true, province: "香港", city: "香港", stat: { area: "九龙" }, price: 80000 };
    const b = { ...parent, name: "油尖旺区" };
    const local = { price: 76000 };
    const change = [{ mom: "+12%" }, { yoy: "-1%" }, { yoy: "+2%" }];
    return {
      includesParent: lastRowFiltered.some(isInherited),
      ranked: sortPlaces(change).map(r => r.yoy || "缺失"),
      unique: regionalObservations([parent, b]).length,
      mixed: regionalObservations([parent, b, local]).map(r => r.price),
    };
  });
  expect(result).toEqual({ includesParent: false, ranked: ["+2%", "-1%", "缺失"], unique: 1, mixed: [76000] });
});
