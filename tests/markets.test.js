const { test } = require("node:test");
const assert = require("node:assert/strict");
const { monthKey, checkMarketPage, makeMonthly, validateQuote, pairedPrices } = require("../scripts/lib/monthly");
const { parseGotohuiCityDetail } = require("../scripts/lib/gotohui");
const { quoteRecord } = require("../scripts/lib/price-view");
const { publicRecord, validatePublicMarkets, synchronizeMarkets } = require("../scripts/lib/public-markets");
const { parseRelease, releaseLinks, CITIES, verifySeries } = require("../scripts/lib/nbs");

const url = "https://fangjia.gotohui.com/fjdata-100";
const entry = { city: "惠州", province: "广东", district: "惠东县", url, parentUrl: url + "1" };
const at = "2026-02-20T06:00:00.000Z";
const history = [["2025-12", 9800, 11000], ["2026-01", 10000, 11200]];
const detail = { history, resalePrice: 10100, resalePeriod: "2026年2月", mom: "+1.0%",
  newPrice: 11200, newPeriod: "2026年1月", rentYield: 2.2 };
const key = monthKey(entry);

test("省市区、页面标题和上级导航须同时匹配，市县同名保持不同键", () => {
  const page = '<title>惠东县房价走势</title><h1>惠东县房价</h1>' +
    '<li class="breadcrumb-item"><a href="' + entry.parentUrl + '">惠州房价</a></li>';
  assert.ok(checkMarketPage(page, entry));
  for (const bad of [page.replace("惠州房价", "惠阳房价"), page.replace(entry.parentUrl, url),
    page.replace("<title>", "<title>东莞"), page.replace("<h1>惠东", "<h1>惠阳")]) {
    assert.equal(checkMarketPage(bad, entry), false);
  }
  assert.equal(checkMarketPage(page, { ...entry, url: url + "?q=invalid" }), false);
  assert.ok(checkMarketPage("<title>惠州房价查询</title><h1>惠州房价</h1>", { ...entry, district: "" }));
  for (const name of ["伊宁", "和田", "临夏"]) {
    assert.notEqual(monthKey({ ...entry, district: name + "市" }), monthKey({ ...entry, district: name + "县" }));
  }
});

test("同一页按月份选值，拒绝同月冲突、未来报价、倒退与城市错位", () => {
  const card = (period, p) => '<div class="pro-quote-item"><div class="pro-quote-label">' +
    period + '二手房均价</div><span class="pro-quote-value">' + p + "</span></div>";
  const html = "pro-quote-grid" + card("2026年2月", 10100) + card("2026年01月", 10000);
  assert.equal(parseGotohuiCityDetail(html).resalePrice, 10100);
  assert.throws(() => parseGotohuiCityDetail(html + card("2026年02月", 11100)), /多个价格/);
  const row = makeMonthly(entry, detail, at);
  assert.equal(validateQuote(row, key).newPeriod, "2026-01");
  assert.throws(() => validateQuote(row, "dist:惠州|惠阳"), /范围/);
  assert.equal(makeMonthly(entry, detail, "2026-01-01"), null);
  assert.equal(makeMonthly(entry, detail, "2026-02-10", row), null);
  assert.throws(() => validateQuote({ ...row, series: history.toReversed() }, key), /序列/);
  assert.throws(() => quoteRecord({ province: "福建" }, row, key), /省份/);
});

test("挂牌基准、二手和新房时钟分离，价差只使用近期可比的同月组合", () => {
  const row = makeMonthly(entry, detail, at);
  const base = { price: 13000, source: "禧泰数据", province: "广东", fetchedAt: "2026-01-31" };
  const recent = quoteRecord(base, row, key, "2026-02");
  assert.deepEqual(recent.paired, ["2026-01", 10000, 11200]);
  assert.equal(recent.price, 10100);
  assert.equal(recent.fallbackPrice, 13000);
  assert.equal(recent.newPrice, 11200);
  assert.equal(quoteRecord(base, row, key, "2026-03"), base);
  assert.ok(quoteRecord({ ...base, source: "聚汇数据" }, row, key, "2026-03").oldPeriod);
  assert.equal(pairedPrices({ ...row, quote: { ...row.quote, at: "2026-04-01" } }), undefined);
  const latest = makeMonthly(entry, { ...detail, newPeriod: "2025年12月", newPrice: 11000 }, at);
  assert.equal(latest.quote.newPeriod, "2026-01");
  assert.equal(latest.quote.newReview.reason, "history");
  const thin = makeMonthly(entry, { ...detail, newPeriod: "", newPrice: null,
    history: history.map(([k, p]) => [k, p, null]) }, at);
  const cleaned = quoteRecord({ ...base, newPriceEstimated: true, newPrice: 20000 }, thin, key);
  assert.equal(cleaned.newPrice, undefined);
  assert.equal(cleaned.paired, undefined);
});

test("月内跳变、环比矛盾、同月历史冲突与缺月须可识别，疑点不进入收益率", () => {
  for (const [changes, reason, value] of [
    [{ mom: "-4.0%" }, "rate", 10000],
    [{ resalePrice: 13000, mom: "+30.0%" }, "jump", 10000],
    [{ history: [...history, ["2026-02", 10150, 12000]] }, "conflict", 10150],
    [{ history: [["2025-11", 6000, 7000], ["2025-12", 6200, null]] }, "gap", 10100],
  ]) {
    const row = makeMonthly(entry, { ...detail, ...changes }, at);
    assert.equal(row.quote.review.reason, reason);
    assert.equal(row.quote.price, value);
    assert.equal(row.quote.rentYield, undefined);
    assert.equal(row.quote.mom, "--%");
    assert.throws(() => validateQuote({ ...row, quote: { ...row.quote, review: { ...row.quote.review, reason: "?" } } }, key));
  }
});


test("港澳分区和台湾实价样本保留币种与地域，不能把上级换算变为独立区价", () => {
  const snapshot = require("../data/china_public_markets.json");
  const { hk, mo, tw } = snapshot;
  const a = publicRecord("香港", "香港", "东区");
  assert.equal(a.price, Math.round(hk.zones.港岛[0] / hk.fx.hkdPerCny));
  assert.equal(a.price, publicRecord("香港", "香港", "中西区").price);
  assert.equal(a.stat.area, "港岛");
  assert.equal(a.inheritedCityAverage, true);
  assert.throws(() => publicRecord("香港", "香港", "其他"), /分区/);
  assert.equal(publicRecord("澳门", "澳门", "路凼填海区").stat.raw, mo.price);
  assert.equal(publicRecord("澳门", "澳门", "嘉模堂区").price,
    Math.round((mo.zones.氹仔 || mo.price) / (1.03 * mo.fx.hkdPerCny)));
  const k = Object.keys(tw.towns)[0];
  const local = publicRecord("台湾", ...k.split("|"));
  assert.equal(local.stat.count, tw.towns[k][1]);
  assert.equal(local.inheritedCityAverage, false);
  const county = Object.keys(tw.cities)[0];
  const fallback = publicRecord("台湾", county, "无资料乡");
  assert.equal(fallback.stat.count, tw.cities[county][1]);
  assert.equal(fallback.inheritedCityAverage, true);
  assert.equal(publicRecord("广东", "广州"), null);
  assert.throws(() => validatePublicMarkets({ ...snapshot, tw: { ...tw, unmatched: ["旧名"] } }));
  const base = synchronizeMarkets({ cityData: [], cityRecords: {} });
  assert.equal(synchronizeMarkets(base).cityStats.length, 3);
});

test("统计局六张表分别校验新建、二手、分面积列及全部 70 城，拒绝错误期次和错列", () => {
  const title = "2026年1月份70个大中城市商品住宅销售价格变动情况";
  const address = "https://www.stats.gov.cn/sj/zxfb/202602/t20260213_123.html";
  const row = cells => "<tr>" + cells.map(x => "<td>" + x + "</td>").join("") + "</tr>";
  const tables = ["新建商品", "二手", "新建商品", "新建商品", "二手", "二手"].map((type, i) => {
    const byArea = i > 1;
    const head = [row(["城市", "环比", "同比"]), row(["上月=100", "上年同月=100"])];
    if (byArea) head.push(row(["90m²及以下", "90—144m²", "144m²以上"]));
    const names = CITIES.slice(i % 2 ? 35 : 0, i % 2 ? 70 : 35);
    const values = names.map((name, j) => byArea ?
      row([name, 95 + i, 101, 98, 102, 99, 103]) : row([CITIES[j], 100 + i, 96, CITIES[j + 35], 99, 95]));
    return "2026年1月70个大中城市" + type + "住宅销售价格" + (byArea ? "分类" : "") +
      "指数<table>" + head.join("") + values.join("") + "</table>";
  });
  const html = "<title>" + title + "</title>" + tables.join("");
  const links = releaseLinks('<a href="./202602/t20260213_123.html">' + title + '</a><a href="https://example.org/">' + title + "</a>");
  assert.equal(links.get("2026-01"), address);
  const month = parseRelease(html, "2026-01", address);
  assert.deepEqual(month.cities.北京.resale, [101, 96, 99, 101, 98, 102, 99, 103]);
  assert.deepEqual(month.cities.大理.newPrice, [99, 95, 98, 101, 98, 102, 99, 103]);
  assert.throws(() => parseRelease(html.replace("北京", "广州"), "2026-01", address), /城市/);
  assert.throws(() => parseRelease(html.replace("144m²以上", "其他"), "2026-01", address), /列头/);
  assert.throws(() => parseRelease(html, "2026-02", address), /月份/);
  assert.throws(() => verifySeries({ schema: 1, months: [month, month] }), /统计期/);
});

test("同月独立对照，缺失或久未更新才改用区县参考价，不能混出价差、回报率和涨幅", () => {
  const { withDistrictReference } = require("../scripts/lib/price-view");
  const d = { du: "huizhou_list_42", code: "huizhou", ranking: true, reference: { period: "2026-02", at, p: 9800 } };
  const base = { price: 10500, period: "2026-02", source: "聚汇数据", url, trendKey: "dist:惠州|惠东",
    fetchedAt: at, newPrice: 11000, newPeriod: "2026-01", newAt: at, newSource: "聚汇数据",
    rentYield: 2.5, mom: "+3%", peakPrice: 12000, paired: ["2026-01", 10000, 11000] };
  const active = withDistrictReference(base, d, "2026-01");
  assert.equal(active.price, 10500);
  assert.equal(active.alternate.p, 9800);
  assert.equal(active.alternate.period, base.period);
  assert.equal(active.alternate.url, "https://m.fang.com/fangjia/huizhou_list_42/");
  assert.equal(withDistrictReference(base, { ...d, cityScope: true }), base);
  const old = { ...base, period: "2025-11", oldPeriod: true };
  const replaced = withDistrictReference(old, d, "2026-01");
  assert.equal(replaced.price, 9800);
  assert.equal(replaced.source, "房天下查房价");
  assert.equal(replaced.alternate.p, 10500);
  assert.equal(replaced.alternate.period, "2025-11");
  assert.equal(replaced.newPrice, 11000);
  assert.equal(replaced.mom, "--%");
  assert.ok(!replaced.paired && !replaced.peakPrice && !replaced.rentYield);
  assert.equal(withDistrictReference(null, d).price, 9800);
  assert.equal(withDistrictReference(base, { ...d, ranking: false }).alternate, undefined);
  assert.throws(() => withDistrictReference(null, { ...d, du: "sz_list_1" }), /无效/);
});


test("同一行政区的跨来源异常按月份间隔复核，边界月份和跨年不误判", () => {
  const { conflictingReference } = require("../scripts/lib/price-view");
  const base = { period: "2026-08", price: 10025, source: "聚汇数据" };
  const check = (p, period) => conflictingReference(base, { p, period });
  assert.equal(check(61709, "2026-12"), true);
  assert.equal(check(20050, "2026-11"), true);
  assert.equal(check(20050, "2026-12"), false);
  assert.equal(check(30075, "2027-08"), true);
  assert.equal(check(30075, "2027-09"), false);
  assert.equal(check(3341, "2027-01"), true);
  assert.equal(check(5013, "2026-08"), false);
  assert.equal(conflictingReference({ ...base, source: "房天下查房价" }, { p: 20050, period: base.period }), false);
});


test("全市对照只读已核实的二手栏目，跨年按北京时间归月，不把新房、异城或过期值混入", () => {
  const { cityPageQuote, newOnlyPage } = require("../scripts/lib/fang");
  const { validCityReference, mergeCityReferences } = require("../scripts/lib/price-view");
  const title = "<title>惠州房价_惠州房价走势2026年_惠州二手房价格-房天下查房价</title>";
  const area = (id, type, p) => '<div class="cfj-nav-conbox" id="' + id +
    '"><section><div class="data-num price"><i>' + p + '</i>元/平</div><p>12月参考均价</p><h3>惠州' +
    type + "房价走势</h3></section></div>";
  const resale = area("esf", "二手房", "10,020");
  const fresh = area("xf", "新房", "11,700");
  const stamp = "2025-12-31T16:01:00Z";
  const q = cityPageQuote(title + fresh + resale, "惠州", "huizhou", stamp);
  assert.equal(q.p, 10020);
  assert.equal(q.period, "2025-12");
  assert.equal(newOnlyPage(title + resale + fresh, "惠州", "huizhou", stamp).newPrice, 11700);
  assert.ok(validCityReference("广东|惠州", q));
  assert.ok(!validCityReference("广东|深圳", q));
  for (const bad of [fresh, resale + resale, area("esf", "新房", 12000), resale.replace("12月", "9月")]) {
    assert.equal(cityPageQuote(title + bad, "惠州", "huizhou", stamp), null);
  }
  assert.equal(cityPageQuote(title + resale, "广州", "gz", stamp), null);
  const before = { "广东|惠州": q };
  for (const r of [{ ...q, period: "2025-11", at: "2025-12-01" }, { ...q, p: 80000 }]) {
    assert.deepEqual(mergeCityReferences(before, { "广东|惠州": r }), before);
  }
  assert.throws(() => mergeCityReferences(before, { "广东|惠州": { ...q, period: "2026-02" } }), /无效/);
});

test("对照价与历史表按月关联，遇到缺月保留原价且不推算", () => {
  const { applyMonthly, withDistrictReference } = require("../scripts/lib/price-view");
  const t = { ...entry, district: "" };
  const k = monthKey(t);
  const trend = makeMonthly(t, detail, at);
  const ref = { p: 9200, at, period: "2026-01", url: "https://m.fang.com/fangjia/huizhou/" };
  const data = { cityData: [t], cityRecords: {}, districtRecords: {}, cityReferences: { [k]: ref } };
  applyMonthly(data, { [k]: trend });
  const city = data.cityRecords[k];
  assert.equal(city.price, 10100);
  assert.equal(city.alternate.matched, 10000);
  assert.equal(city.alternate.p, 9200);
  assert.deepEqual(city.paired, ["2026-01", 10000, 11200]);
  const district = { du: "huizhou_list_16", code: "huizhou", ranking: true, reference: ref };
  const base = { source: "聚汇数据", price: 10100, period: "2026-02" };
  assert.equal(withDistrictReference(base, district, "", trend).alternate.matched, 10000);
  assert.equal(withDistrictReference(base, district).alternate.matched, undefined);
});


test("省级目录缺页时沿用已验证的链接，按省份回链校验，冲突和异站链接留空", () => {
  const { verifiedCityEntries } = require("../scripts/lib/monthly");
  const old = { city: entry.city, province: entry.province, quote: { url } };
  const stale = { ...old, city: "深圳", quote: { url: "https://example.com/fjdata-200" } };
  const prior = { [monthKey(old)]: old, [monthKey(stale)]: stale };
  const jobs = verifiedCityEntries([], prior);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].url, url);
  assert.equal(jobs[0].quote, undefined);
  const page = '<title>惠州房价走势</title><h1>惠州市房价</h1>' +
    '<li class="breadcrumb-item"><a href="https://fangjia.gotohui.com/fjdata-7">广东房价</a></li>';
  assert.ok(checkMarketPage(page, jobs[0]));
  assert.equal(checkMarketPage(page.replace("广东", "广西"), jobs[0]), false);
  assert.equal(checkMarketPage(page.replace("fjdata-7", "fjdata-1"), jobs[0]), false);
  assert.deepEqual(verifiedCityEntries([{ city: "深圳", province: "广东", url }], prior), []);
  const dup = { city: "惠州", province: "广东", url };
  assert.deepEqual(verifiedCityEntries([dup, { ...dup, url: url + "1" }], prior), []);
});

test("月度来源晚于挂牌目录时，按最近采集月标旧，不倒退到更早目录", () => {
  const { monthlyFloor } = require("../scripts/lib/price-view");
  const data = { metadata: { mainlandPeriod: "2025年6月~2025年11月（挂牌）" } };
  assert.equal(monthlyFloor(data), "2025-11");
  const sample = at => ({ x: { quote: { at } } });
  assert.equal(monthlyFloor(data, sample("2025-12-31T15:59:00Z")), "2025-11");
  assert.equal(monthlyFloor(data, sample("2025-12-31T16:00:00Z")), "2025-12");
  assert.equal(monthlyFloor({ ...data, fetchedAt: "2026-03-31T16:00:00Z" }), "2026-03");
});

test("深圳历史租金保留街道缺值，防止重叠标记、错区或改版串入", () => {
  const { validShenzhenRents } = require("../src/municipal_math");
  const { readLabels } = require("../scripts/import-shenzhen-rents");
  const quote = "蛇口街道\n商品住房：135元/㎡·月\n商务公寓：138元/㎡·月\n统建楼：-元/㎡·月";
  const reports = require("../data/shenzhen_rents_2022.json");
  assert.equal(validShenzhenRents(reports), true);
  const name = ["蛇口街道"];
  const row = readLabels(quote + "\n" + quote, name);
  assert.deepEqual(row.蛇口街道, [135, 138, null]);
  assert.deepEqual(row.蛇口街道, reports.areas.南山区.streets.蛇口街道);
  assert.throws(() => readLabels(quote + "\n" + quote.replace("135", "115"), name), /多组租金/);
  assert.throws(() => readLabels(quote, ["南山街道"]), /分区不匹配/);
  assert.throws(() => readLabels(quote.replace("㎡", "坪"), name), /未识别/);
  const altered = structuredClone(reports);
  altered.areas.南山区.streets.蛇口街道[2] = 0;
  assert.equal(validShenzhenRents(altered), false);
  assert.equal(validShenzhenRents({ ...reports, year: 2026 }), false);
});
