const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { test } = require("node:test");
const Market = require("../src/market_math");
const { normalizeCommName, reviewedHomeName } = require("../src/community_math");
const { offerPage, apartmentOffer, saleProof, celineOffers } = require("../scripts/lib/home-offers");
const { collectOffers, districtKey, boardPrices, trendPrices, anjukeListing, fangListing, selectLeases, linkMarket, keyFor, summarize, summarizeLeases, historicGuides, publicationGuides } = require("../scripts/lib/home-samples");
const { verifyStats, reviewedQuarter, buildTransactions, restoreGroups, spellingSubset } = require("../scripts/lib/sz-deals");
const { assertPublicFields } = require("../scripts/lib/verify-home-markets");
const { collect, splitPeriod, readReply, httpFailure } = require("../scripts/collect-sz-sales");
const { reviewPages } = require("../scripts/review-home-pages");
const { agencyRecords, agencyAddresses } = require("../scripts/lib/agency-records");
const { evidenceTotals, exampleView } = require("../scripts/lib/home-coverage");
const { centanetSales } = require("../scripts/lib/centanet");
const { contractBlocks } = require("../scripts/lib/portal-contracts");
const { collisions } = require("../scripts/import-home-markets");

const start = "2026-01-01", end = "2026-12-30", period = { start, end };
const district = "南山", plate = "片区甲", community = "示例花园一期";
function stats(group, names, filters = {}) {
  const group_by = group.split(",");
  const f = { date_from: start, date_to: end, ...filters };
  const rows = names.map(([name, count, unit = 62000, part = plate]) => ({
    district, ...(group_by.includes("plate") ? { plate: part } : {}),
    ...(group_by.includes("community") ? { community: name } : {}),
    sample_n: count, deal_count: count, source_count: 1, median_unit_price: unit, total_area: 66 * count,
  }));
  return { dataset: "resale", attribution: { siteUrl: "https://www.openshenzhen.cn" }, rows,
    total_groups: rows.length, group_by, filters: f, latest_date: f.date_to };
}
const detail = "district,plate,community";
const region = [stats("district", [["", 5]]), stats("district,plate", [["", 5]])];
const full = stats(detail, [[community, 4], ["公寓二期", 1, 48000]], { district, plate });

test("只接受可核对的公开成交汇总，统计日期、来源、样本数或分组冲突时拒绝", () => {
  const d = buildTransactions([...region, full], period);
  assert.equal(d.checked, 5);
  assert.deepEqual(d.records.get("南山|示例花园1期"), { name: community, count: 4, value: 62000, channels: 1, meanArea: 66 });
  assert.throws(() => buildTransactions([...region, full, full], period), /重复/);
  assert.throws(() => buildTransactions([stats("district", [["", 7]]), region[1], full], period), /区或片区汇总/);
  assert.throws(() => verifyStats({ ...full, latest_date: "2027-01-01" }), /截止/);
  assert.throws(() => verifyStats({ ...full, attribution: {} }), /公开/);
  assert.throws(() => verifyStats({ ...full, rows: [full.rows[0], full.rows[0]] }), /重复/);
  assert.throws(() => verifyStats({ ...full, rows: [{ ...full.rows[0], sample_n: 3 }] }), /样本量/);
  assert.equal(Market.day("2026-02-29"), false);
  assert.equal(Market.day("2024-02-29"), true);
});

test("截断的片区只接受对平的无重叠子区间，不能拼接中位数", () => {
  const area = region[1].rows[0];
  const head = { ...full, rows: [full.rows[0]] };
  const parts = splitPeriod(start, end);
  assert.deepEqual(parts.map(p => p.date_to), ["2026-04-30", "2026-08-31", end]);
  const fragments = parts.map((f, i) => stats(detail, [[community, i === 2 ? 2 : 1, 67000],
    ...(i === 1 ? [["公寓二期", 1, 48000]] : [])], { ...f, district, plate }));
  assert.deepEqual(restoreGroups([head, ...fragments], area, start, end), full.rows);
  assert.deepEqual(restoreGroups([head, ...fragments.slice(1)], area, start, end), []);
  assert.deepEqual(restoreGroups([head, ...fragments, fragments[0]], area, start, end), []);
  assert.deepEqual(restoreGroups(fragments, area, start, end), []);
  assert.equal(buildTransactions([...region, head], period).checked, 0);
  assert.throws(() => restoreGroups([full], { ...area, deal_count: 2 }, start, end), /超出/);
});

test("跨板块重名须与全区直接统计完全对平，拒绝分期混淆", () => {
  const data = [region[0], stats("district,plate", [["", 4], ["", 1, 62000, "片区乙"]]),
    stats(detail, [[community, 4], [community, 1, 90000, "片区乙"]], { district })];
  const direct = n => stats("district,community", [[community, n, 63000]], { district });
  assert.equal(buildTransactions(data, period).records.size, 0);
  assert.equal(buildTransactions([...data, direct(6)], period).records.size, 0);
  assert.equal(buildTransactions([...data, direct(5)], period).records.get("南山|示例花园1期").value, 63000);
  assert.notEqual(keyFor(district, community), keyFor(district, "示例花园二期"));
  assert.notEqual(keyFor(district, community), keyFor("南山区", community + "南区"));
  assert.notEqual(keyFor(district, community), keyFor("福田", community));
  assert.equal(keyFor("浦东", "景园苑", "sh"), "浦东新|景园苑");
  assert.equal(keyFor("东区", "景园苑", "zs"), "东区|景园苑");
  assert.equal(Market.listingCode("huizhou"), "hui");
});

function areaPage() {
  const page = stats("district,community,area_band", [[community, 1, 56000], [community, 3, 64000]], { district });
  page.rows.forEach((t, i) => {
    t.area_band = i ? "60–90㎡" : "60㎡以下";
    t.total_area = i ? 210 : 54;
  });
  return page;
}

test("按面积分组只展示能与原小区笔数及面积对齐的统计，保留原总体中位数", () => {
  const page = areaPage();
  const result = stats => buildTransactions([...region, full, stats], period).records.get("南山|示例花园1期");
  const deal = result(page);
  assert.equal(deal.value, 62000);
  assert.deepEqual(deal.bands, [
    { band: 0, count: 1, value: 56000, channels: 1, meanArea: 54 },
    { band: 1, count: 3, value: 64000, channels: 1, meanArea: 70 },
  ]);
  assert.deepEqual([0, 59.9, 60, 90, 110, 140, NaN].map(Market.areaBand), [-1, 0, 1, 2, 3, 4, -1]);
  const doc = { schema: 1, city: "深圳", code: "sz", osm: start, period: { start, end, last: end },
    homes: [{ sk: "深圳|南山", name: community, ids: [1], deal }] };
  assertPublicFields(doc);
  assert.ok(Market.valid(doc, "sz", "深圳"));
  deal.bands[0].count++;
  assert.ok(!Market.valid(doc, "sz", "深圳"));
  assert.ok(!result({ ...page, rows: [page.rows[1]] }).bands);
  page.rows[1].total_area += 10;
  assert.ok(!result(page).bands);
  page.rows[1].area_band = "110-140㎡";
  assert.throws(() => result(page), /面积段/);
});

test("同名跨片区的差额必须恰好来自未知片区，已知片区逐组一致", () => {
  const head = stats("district,plate", [["", 4], ["", 1, 60000, "未知片区"]]);
  const a = stats(detail, [[community, 4]], { district, plate });
  const b = stats("district,community", [[community, 5, 63000]], { district });
  const probe = stats(detail, [[community, 4], [community, 1, 72000, "未知片区"]], { district, q: community });
  const result = x => buildTransactions([region[0], head, a, b, x], period).records.get("南山|示例花园1期");
  assert.equal(result(probe).count, 5);
  assert.equal(result(probe).value, 63000);
  assert.equal(result({ ...probe, total_groups: 5 }).count, 4);
  probe.rows[0].total_area--;
  assert.equal(result(probe).count, 4);
  probe.rows[0].total_area++;
  probe.rows[1].plate = "别的片区";
  assert.equal(result(probe).count, 4);
});

test("可选同步只读公开统计，限额停止并可离线核对，不重复请求缓存", async t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-market-"));
  t.after(() => {
    for (const f of fs.readdirSync(folder)) fs.unlinkSync(path.join(folder, f));
    fs.rmdirSync(folder);
  });
  const documents = [...region, stats(detail, [[community, 5]], { district })];
  const asked = [];
  const send = async args => {
    assert.equal(args.dataset, "resale");
    assert.ok(args.metrics.includes("median_unit_price"));
    asked.push(args.group_by);
    return documents[asked.length - 1];
  };
  const base = { start, end, folder, pause: async () => {}, send };
  await assert.rejects(collect({ ...base, budget: 2 }), /本轮上限/);
  const report = await collect({ ...base, budget: 1 });
  assert.deepEqual([report.reconciled, report.calls, asked.length], [5, 1, 3]);
  assert.equal((await collect({ ...base, budget: 0 })).calls, 0);
  assert.equal(asked.length, 3);
  const plan = [{ kind: "bands", district }, { kind: "names", district, q: community }];
  await assert.rejects(collect({ ...base, budget: 1, plan: [{ kind: "bands", district: "未覆盖" }] }), /区域/);
  await assert.rejects(collect({ ...base, budget: 1, plan: [{ kind: "names", district, q: "未收录" }] }), /现有/);
  documents.push(areaPage());
  assert.equal((await collect({ ...base, budget: 1, plan })).calls, 1);
  assert.equal(asked[3].join(","), "district,community,area_band");
  assert.equal((await collect({ ...base, budget: 1, plan: [plan[0]] })).calls, 0);
  const byDistrict = { kind: "districtNames", district };
  await assert.rejects(collect({ ...base, budget: 1, plan: [{ ...byDistrict, plate }] }), /按区/);
  await assert.rejects(collect({ ...base, budget: 1, plan: [{ ...byDistrict, q: community }] }), /按区/);
  documents.push(stats("district,community", [[community, 5]], { district }));
  assert.equal((await collect({ ...base, budget: 1, plan: [byDistrict] })).calls, 1);
  assert.deepEqual(asked[4], ["district", "community"]);
  assert.equal((await collect({ ...base, budget: 1, plan: [byDistrict] })).calls, 0);
  await assert.rejects(collect({ ...base, budget: 201 }), /上限/);
  const wire = JSON.stringify({ id: 3, result: { structuredContent: full } });
  assert.deepEqual(readReply("event: message\ndata:" + wire, 3), full);
  assert.throws(() => readReply(wire, 2), /停止/);
  assert.throws(() => readReply('{"id":3,"result":{"isError":true}}', 3), /停止/);
});

const xfl = { url: "/xiaoqu/sz-1000000000001.html", name: community, d: district, plate };
const card = (type, id, body) => `<a class="ttfe-f-house-card type-${type}-house visible" href="/${type === "old" ? "ershoufang" : "zufang"}/sz-100000000000${id}.html">${body}</a>`;
test("整租详情可以核准取整面积和剔除失效房源，核对日不当作发布日", () => {
  const id = "1000000000004";
  const row = { url: "https://m.xflapp.com" + xfl.url, code: "sz", name: community, district, plate,
    at: "2026-12-20T12:00:00Z", leases: [{ id, at: "2026-12-21T05:00:00Z" }] };
  const listing = "<title>" + community + ",深圳幸福里</title>小区概况" +
    card("rental", 4, "整租 示例花园一期 5,200元/月 2室1厅/70平/东");
  const detail = `<title>${community}租房,整租·${community},租房-幸福里</title>
    5200 元/月 押二付一 反馈 整租·${community} 房源发布机构 2室1厅1卫 户型 70.94㎡ 面积 年代 -- 上架 非首次出租`;
  const get = (text, manifest = row) => {
    const { out } = reviewPages([manifest], file => file === "sz-lease-" + id + ".html" ? text : listing);
    const hit = out.get("xfl/sz/lease/" + id + ".json");
    const listings = [out.get("xfl/sz/audit/1000000000001.json")];
    return collectOffers({ code: "sz", listings, apartments: [], leaseProofs: new Map([[id, hit]]) }).get(keyFor(district, community));
  };
  const sample = get(detail);
  assert.equal(sample.rent.value, 73.3);
  assert.deepEqual(get(detail.replace("押二付一 ", "")), sample);
  assert.deepEqual(get(detail.replace("房源发布机构", "房源发布人 房源发布机构")), sample);
  assert.throws(() => get(detail.replace("房源发布机构", "房源发布人 其他 房源发布机构")));
  assert.deepEqual(get(detail.replace("2室1厅1卫", "2室1卫")), sample);
  assert.deepEqual(get(detail.replace("2室1厅1卫", "2室1厅")), sample);
  assert.equal(sample.layouts.two.example.area, 70.94);
  assert.equal(sample.rent.example.detailAt, "2026-12-21");
  assert.ok(!Market.hasDates(sample.rent));
  assert.equal(sample.rent.example.date, undefined);
  for (const other of [detail.replace("5200", "5000"), detail.replace("70.94", "71.00"),
    detail.replace("2室", "1室"), detail + " 已下架"]) assert.equal(get(other), undefined);
  assert.equal(get(detail + " 合租信息 01卧 · 房间1"), undefined);
  assert.deepEqual(get(detail + " 推荐房源 合租信息 01卧 · 房间2"), sample);
  assert.throws(() => get(detail + " 合租信息待核"), /详情不符/);
  assert.throws(() => get(detail.replace("整租", "合租")), /详情不符/);
  assert.throws(() => get(detail, { ...row, leases: [{ id, at: "2026-12-30T12:00:00Z" }] }), /间隔过长/);
  const pack = { schema: 1, city: "深圳", code: "sz", osm: end, homes: [
    { sk: "深圳|南山", name: community, ids: [11], ...sample }] };
  assertPublicFields(pack);
  assert.ok(Market.valid(pack, "sz", "深圳"));
  sample.rent.example.detailAt = "2026-12-28";
  assert.ok(!Market.valid(pack, "sz", "深圳"));
});

test("只解析同小区在售和整租卡片，校验总价，剔除合租、推荐、隐藏数据和过期房源", () => {
  const html = "<title>" + community + ",深圳幸福里</title>小区概况" + [
    card("old", 1, "2室1厅 示例花园一期 80平/南 400万 50,000元/平"),
    card("old", 2, "2室1厅 示例花园一期 80平/北 800万 50,000元/平"),
    card("old", 3, "2室1厅 示例花园二期 80平/南 400万 50,000元/平"),
    card("rental", 4, "整租 示例花园一期 4,200元/月 2室1厅/55.5平/东"),
    card("rental", 5, "合租 示例花园一期 2,200元/月 2室1厅/55.5平/东"),
    card("rental", 6, "整租 示例花园一期 4,200元/月 2室1厅/55.5平/东 已出租"),
    "<script>" + card("rental", 7, "整租 示例花园一期 3,200元/月 2室1厅/55.5平/东") + "</script>",
    card("rental", 4, "整租 示例花园一期 4,200元/月 2室1厅/55.5平/东"),
  ].join("");
  const q = offerPage(html, xfl, "sz");
  assert.equal(q.sale.length, 1);
  assert.equal(q.rent.length, 1);
  assert.equal(q.rent[0].area, 55.5);
  assert.throws(() => offerPage(html, xfl, "bj"), /名称/);
  assert.throws(() => offerPage("访问频繁", xfl, "sz"), /无法核实/);
  const records = [xfl, { ...xfl, url: "/xiaoqu/sz-1000000000002.html" }];
  const excluded = collisions([{ records }], "sz");
  const listings = [{ ...q, observed: "2026-12-01T18:00:00Z" }];
  assert.equal(collectOffers({ code: "sz", listings, apartments: [], excluded }).size, 0);
  const observed = [...collectOffers({ code: "sz", listings, apartments: [] }).values()][0];
  assert.ok(!observed.ask);
  const proof = { ...q.sale[0], date: "2026-09-15", observed: listings[0].observed, code: "sz", community: q.id };
  const proofs = new Map([[q.sale[0].id, proof]]);
  const get = () => [...collectOffers({ code: "sz", listings, apartments: [], proofs }).values()][0];
  assert.equal(get().ask.at, "2026-12-02");
  assert.equal(get().ask.first, "2026-09-15");
  assert.equal(get().ask.medianArea, q.sale[0].area);
  assert.equal(collectOffers({ code: "sz", listings, apartments: [], proofs, skipSales: new Set([q.id]) }).get(keyFor(district, community)).ask, undefined);
  proof.built = 2012;
  listings[0].years = [1986, 1992];
  assert.ok(!get().ask);
  listings[0].years = [2010, 2014];
  assert.ok(get().ask);
  proof.observed = "2026-12-25T00:00:00Z";
  assert.throws(get, /观察窗口/);
  proof.observed = listings[0].observed;
  proof.date = "2025-08-19";
  assert.ok(!get().ask);
  proof.date = "2026-12-16";
  assert.ok(!get().ask);
  proof.community = "1234567890123";
  assert.throws(get, /挂牌详情/);
  assert.equal(observed.layouts.two.value, 4200);
});

const url = "https://istay.cn/zh/sz/product/11111111-2222-3333-4444-555555555555";
function apartment(size) {
  const data = {
    "@type": "RealEstateListing", datePosted: "2026-12-10T16:00:00Z", url, name: "顺风站，示例花园一期，2居",
    mainEntity: { "@type": "Apartment", numberOfBedrooms: 2, ...(size ? { floorSize: { value: size, unitCode: "MTK" } } : {}) },
    offers: { availability: "https://schema.org/InStock", price: 7300, priceCurrency: "CNY",
      priceSpecification: { price: 7300, priceCurrency: "CNY", unitCode: "MON" } },
  };
  return '<script type="application/ld+json">' + JSON.stringify(data) + "</script>" +
    "住房类型 整租 租金 ¥ 7,300 / 月 面积 65 m² 位置信息 示例花园一期 价格信息";
}
test("整租公开字段与可见信息交叉校验，缺面积只计户型原报价，过时记录不进入快照", () => {
  const q = apartmentOffer(apartment(65), url);
  assert.deepEqual([q.rooms, q.price, q.date, q.size], [2, 7300, "2026-12-11", 65]);
  for (const html of [apartment(56), apartment(65).replace("整租", "合租"),
    apartment(65).replace("7,300", "4,500"), apartment(65).replace("位置信息 示例花园一期", "位置信息 其他楼盘")]) {
    assert.equal(apartmentOffer(html, url), null);
  }
  const partial = apartmentOffer(apartment(null).replace("面积 65 m²", ""), url);
  const facts = [{ ...partial, at: "2026-12-17T10:00:00Z", url, region: district }];
  const get = () => collectOffers({ code: "sz", listings: [], apartments: facts });
  const h = [...get().values()][0];
  assert.ok(!h.rent && h.layouts.two.value === 7300 && h.layouts.two.example.area === null);
  facts[0].date = "2026-03-01";
  assert.equal(get().size, 0);
});

const lease = (id, amount, area, rooms = 2) => ({ amount, area, rooms, at: end, id: "100000000000" + id, source: "xfl" });
test("挂牌去重及异常过滤，分开按面积和按户型统计，不以原月租填充未知面积", () => {
  const input = [lease(1, 4000, 50), lease(2, 4000, 50), lease(3, 6000, 60), lease(4, 4200, 35, 1), lease(5, 30000, 65)];
  const { rent, layouts } = summarizeLeases(input);
  assert.deepEqual([rent.count, rent.value, layouts.two.count, layouts.two.value, layouts.one.value], [3, 100, 2, 5000, 4200]);
  assert.deepEqual(Market.layoutAreas(layouts.two), { count: 2, min: 50, median: 55, max: 60 });
  assert.deepEqual(Market.layoutAreas(layouts.one), { count: 1, min: 35, median: 35, max: 35 });
  assert.deepEqual(Market.layoutAreas(rent), { count: 3, min: 35, median: 50, max: 60 });
  assert.equal(Market.remoteLeaseArea(rent, 65), null);
  assert.equal(Market.remoteLeaseArea(rent, 120), null);
  assert.equal(Market.remoteLeaseArea(rent, 121)?.max, 60);
  assert.equal(Market.remoteLeaseArea(rent, 17)?.min, 35);
  assert.equal(Market.remoteLeaseArea({ ...rent, areas: undefined }, 155), null);
  assert.equal(Market.remoteLeaseArea(layouts.one, 95)?.max, 35);
  assert.equal(Market.monthly(rent, 65), 6500);
  assert.equal(Market.monthly(null, 65), null);
  assert.equal(summarize([lease(1, 3200, 40), lease(2, 24600, 60)], true), null);
  assert.equal(summarize([lease(2, 60000, 75), lease(3, 50000, 55)], false).value, 55000);
  assert.equal(summarize([lease(1, 5600, 0)], true), null);
  assert.throws(() => historicGuides([]), /完整/);
});

test("一室与同小区相近面积整套租金冲突时暂缓，正常报价和缺乏旁证的便宜房源不一刀切", () => {
  const low = lease(1, 800, 117.09, 1), copy = lease(2, 900, 88.89, 1);
  const b = lease(3, 4500, 89.83, 3), c = lease(4, 4300, 88.94, 3);
  const { rent, layouts } = summarizeLeases([b, low, c, copy]);
  assert.equal(rent.count, 2);
  assert.equal(layouts.three.value, 4400);
  assert.ok(!layouts.one);
  assert.equal(summarizeLeases([low, copy]).layouts.one.value, 850);
  assert.equal(summarizeLeases([low, lease(5, 1500, 60)]).rent, null);
  assert.equal(summarizeLeases([b, lease(6, 3400, 88, 1)]).layouts.one.value, 3400);
  assert.equal(summarizeLeases([lease(7, 1000, 80, 1), lease(8, 1100, 82)]).layouts.one.value, 1000);
});

test("同区分期只生成原名查价入口，不合并样本或定位，街道、跨区和短名不提示", () => {
  const { nameLinks } = require("../scripts/lib/name-links");
  const home = (name, sk = "甲|东") => Object.freeze({ name, sk });
  const total = home("青山·家园"), step = home("大海公馆一期"), other = home("大海公馆二期");
  const records = Object.freeze([total, step, other, home("玉园"), home("示例街"), home("青山路"), home("海岸公寓")]);
  const list = [home("青山家园（一期）"), home("青山家园北区"), home("青山家园南区", "甲|西"),
    home("青山家园北区"), home("大海公馆"), home("大海公馆(三期)"), home("示例街西区"), home("青山路东区"),
    home("玉园一期"), { ...home("海岸公寓A区"), ids: [1] }];
  const related = nameLinks(records, list);
  assert.equal(related.size, 3);
  assert.deepEqual(related.get(total), ["青山家园北区", "青山家园（一期）"]);
  assert.deepEqual(related.get(step), ["大海公馆"]);
  assert.deepEqual(related.get(other), ["大海公馆"]);
});

test("缺价地块查总盘只认同区唯一边界，不覆盖已有行情或混入直接匹配索引", () => {
  const { findRelatedNames, outlineLinks } = require("../scripts/lib/name-links");
  const sk = "深圳|南山";
  const names = new Set(["海景花园", "海景花园东区"]);
  const index = { names };
  const hint = findRelatedNames(new Map([[sk, index]]));
  assert.equal(hint("海景花园北区"), true);
  assert.equal(hint("海景花园"), true);
  assert.equal(hint("海景花苑西区"), false);
  assert.deepEqual([...names], ["海景花园", "海景花园东区"]);
  const group = (name, ...ids) => ({ sk, points: ids.map(id => ({ row: [1, 2, name, id] })) });
  const directory = [{ sk, name: "海景花园" }, { sk, name: "海景花园南区" }, { sk: "深圳|福田", name: "蓝天花园" }];
  const links = outlineLinks([{ ids: [17, 18] }], directory, [
    group("海景花园东区", 18), group("蓝天花园北区", 19), group("海景花园西区", 20, 21),
    group("海景花园北区", 22), group("海景花园", -1),
  ]);
  assert.deepEqual(links, [
    { sk, name: "海景花园", id: -1, otherNames: ["海景花园南区"] },
    { sk, name: "海景花园北区", id: 22, otherNames: ["海景花园"] },
  ]);
});

test("缺价地块入口须有同版目录，不能冒充样本、串市、重号或夹带价格", async () => {
  const hint = { sk: "深圳|南山", id: 23, name: "海景花园西区", otherNames: ["海景花园"] };
  const doc = { schema: 1, city: "深圳", code: "sz", osm: start, lookup: "d".repeat(24),
    homes: [{ name: community, sk: hint.sk, ids: [17], contract: { name: community, value: 46000,
      meanArea: 80, count: 1, first: end, last: end, at: end, id: "8_12345678" } }] };
  const check = async (nameHints, expected, extra) => {
    const file = { ...doc, nameHints, ...extra };
    assert.equal(Market.valid(file, "sz", "深圳"), expected);
    assert.equal(await Market.validAsync(file, "sz", "深圳"), expected);
  };
  await check([hint], true);
  await check([hint], false, { lookup: undefined });
  await check([hint, hint], false);
  for (const changes of [{ id: 17 }, { id: 0 }, { sk: "广州|天河" }, { value: 54000 },
    { otherNames: [] }, { otherNames: [hint.name] }, { otherNames: ["海景花园", "海景花园"] }]) {
    await check([{ ...hint, ...changes }], false);
  }
});

test("整租综合视图尊重原户型和整组面积范围，明确选择折算时仍可计算", () => {
  const tiny = summarizeLeases([lease(1, 1800, 15, 1)]);
  assert.equal(Market.leaseFor(tiny, "two"), null);
  assert.equal(Market.leaseFor(tiny, "one").value, 1800);
  assert.equal(Market.leaseFor(tiny, "two", "direct"), tiny.rent);
  assert.equal(Market.monthly(Market.leaseFor(tiny, "two", "direct"), 65), 7800);
  const large = summarizeLeases([lease(1, 13800, 138, 4), lease(2, 14600, 146, 4)]);
  assert.equal(Market.leaseFor(large, "two"), null);
  assert.equal(Market.leaseFor(large, "three"), large.rent);
  assert.equal(Market.leaseFor(large, "four").value, 14200);
  const mixed = summarizeLeases([lease(1, 13800, 138, 4), lease(2, 9500, 95, 3)]);
  assert.equal(Market.leaseFor(mixed, "two"), mixed.rent);
  const previous = { ...large.rent, areas: undefined };
  assert.equal(Market.leaseFor({ rent: previous }, "two"), previous);
});

test("仅五室以上的挂牌保留原价，只作大户型折算，不参与邻近小区的普通整租估算", () => {
  const large = [lease(1, 90000, 398, 7), lease(2, 65000, 320, 6), lease(3, 70000, 350, 5)];
  const { rent, layouts } = summarizeLeases(large);
  assert.equal(rent.largeOnly, true);
  assert.equal(rent.count, 3);
  assert.deepEqual(layouts, {});
  assert.equal(Market.comparable({ name: "海景花园", rent }), null);
  const mixed = summarizeLeases([...large, lease(4, 30000, 150, 4)]);
  assert.ok(!mixed.rent.largeOnly);
  assert.equal(Market.comparable({ name: "海景花园", rent: mixed.rent }).rent, mixed.rent.value);
});

test("整租的取整面积不重复计数，保留可区分面积、户型和不同报价", () => {
  const a = lease(1, 6500, 68.06), b = lease(2, 6500, 68);
  for (const list of [[a, b], [b, a]]) {
    const { rent, layouts } = summarizeLeases(list);
    assert.equal(rent.count, 1);
    assert.equal(layouts.two.count, 1);
    assert.equal(layouts.two.example.area, list[0].area);
  }
  assert.equal(summarizeLeases([a, lease(3, 6500, 68.16), lease(4, 6500, 69),
    lease(5, 6500, 68, 3), lease(6, 6600, 68)]).rent.count, 5);
  assert.equal(summarize([lease(1, 99999, 88), lease(2, 100000, 88)], false).count, 1);
});

test("同室数保留可核实的低价原房源，不把超大一室别墅纳入普通租金样本", () => {
  const input = [lease(1, 6800, 58), lease(2, 5000, 55), lease(3, 7200, 78), lease(4, 43000, 400, 1)];
  const offers = summarizeLeases(input);
  const g = offers.layouts.two;
  assert.equal(offers.rent.count, 3);
  assert.equal(offers.layouts.one, undefined);
  assert.equal(g.example.amount, 6800);
  assert.deepEqual([g.low.id, g.low.amount, g.low.area], [input[1].id, g.min, input[1].area]);
  const doc = { schema: 1, city: "深圳", code: "sz", osm: start, homes: [
    { sk: "深圳|南山", name: community, ids: [1], center: [11392000, 2250000], xfl: "1000000000001", ...offers },
  ] };
  assertPublicFields(doc);
  assert.ok(Market.valid(doc, "sz", "深圳"));
  for (const patch of [{ id: g.example.id }, { rooms: 3 }, { amount: 2000 }, { area: 19 }, { source: "bad" }]) {
    const bad = structuredClone(doc);
    Object.assign(bad.homes[0].layouts.two.low, patch);
    assert.ok(!Market.valid(bad, "sz", "深圳"));
  }
});

test("整套月租两笔可复算中位数，最高价只能来自同组独立真实房源，旧分片仍可读回", () => {
  for (const amount of [6500, 7300, 7301]) {
    const { rent, layouts } = summarizeLeases([lease(1, amount, 69), lease(2, 6500, 72)]);
    const two = layouts.two;
    const h = { sk: "深圳|南山", name: community, ids: [1], xfl: "1000000000001", rent, layouts };
    const doc = { schema: 1, city: "深圳", code: "sz", osm: start, homes: [h] };
    assertPublicFields(doc);
    assert.ok(Market.valid(doc, "sz", "深圳"));
    assert.notEqual(two.example.id, two.high.id);
    assert.deepEqual([two.count, two.example.amount, two.high.amount, two.value],
      [2, 6500, amount, Math.round((6500 + amount) / 2)]);
    const privacy = structuredClone(doc);
    privacy.homes[0].layouts.two.high.extra = "不可发布";
    assert.throws(() => assertPublicFields(privacy), /不应发布/);
    for (const patch of [{ id: two.example.id }, { amount: 8350 }, { area: 60 },
      { rooms: 1 }, { source: "agency" }, { date: "2026-12-25" }]) {
      const bad = structuredClone(doc);
      Object.assign(bad.homes[0].layouts.two.high, patch);
      assert.equal(Market.valid(bad, "sz", "深圳"), false);
    }
    delete two.high;
    assert.ok(Market.valid(doc, "sz", "深圳"));
  }
});

test("单价来源互斥且小样本不抢占多条成交或挂牌", () => {
  const order = (n, a, p = 0, mode = "auto", min = 1) =>
    Market.choose({ deal: { count: n }, ask: { count: a } }, p, mode, min);
  assert.equal(order(0, 0), null);
  assert.equal(order(3, 5, 50000), "deal");
  assert.equal(order(1, 5), "ask");
  assert.equal(order(1, 1), "deal");
  assert.equal(order(3, 5, 50000, "asking"), "ask");
  assert.equal(order(2, 3, 50000), "ask");
  assert.equal(order(2, 2, 50000), "platform");
  assert.equal(order(5, 3, 0, "asking"), "ask");
  assert.equal(order(9, 1, 50000, "verified"), "ask");
  assert.equal(order(9, 0, 50000, "verified"), null);
  assert.ok(Market.priceGap({ ask: { value: 90000 }, deal: { value: 60000 } }));
  assert.ok(!Market.priceGap({ ask: { value: 62000 }, deal: { value: 60000 } }));
  assert.equal(Market.spread({ board: { value: 85000 } }), null);
  assert.deepEqual(Market.spread({ board: { value: 120000 }, deal: { value: 60000 } }, 80000),
    { low: "公开成交", high: "住宅榜单", min: 60000, max: 120000, multiple: 2 });
  assert.equal(Market.spread({ ask: { value: 90000 } }, 50000).multiple, 1.8);
  assert.equal(order(2, 5, 50000, "deals", 3), null);
});

test("有日期的整租单价冲突时另列无日期参考，保留原核对日与停用原因", () => {
  const key = keyFor("南山", community), sk = "深圳|南山";
  const group = { sk, norm: normalizeCommName(community), points: [{ x: 1, y: 1, lat: 22, row: [0, 0, community, 18] }] };
  const checks = new Map([[key, { rent: "2026-12-23" }]]);
  const note = (rent, villages) => {
    const notices = [];
    linkMarket([group], 111.32, {
      checks, notices, records: new Map(), guides: new Map(), offers: new Map([[key, { rent }]]), villages,
    });
    return notices[0]?.issues;
  };
  assert.deepEqual(note({ count: 1, istay: 0, value: 80 }), { datedRent: "2026-12-23" });
  assert.deepEqual(note(undefined), { rent: "2026-12-23" });
  const villages = new Map([[key, { name: community, street: "蛇口街道", page: 1, values: [null, 2000, null, null] }]]);
  assert.deepEqual(note(undefined, villages), { rent: "2026-12-23" });
  assert.deepEqual(note({ count: 1, istay: 0, value: 65 }, villages), { datedRent: "2026-12-23" });
  assert.equal(note({ count: 1, istay: 1, value: 80, first: "2026-11-20", last: "2026-11-20" }), undefined);
});

test("名称匹配要求同区且地块紧邻，分离重名、单楼和过期别名不合并", () => {
  const group = { sk: "深圳|南山", norm: normalizeCommName(community) };
  const hit = (id, x) => ({ x, y: 5, lat: 22, row: [0, 0, community, id] });
  const key = keyFor("南山", community);
  const records = new Map([[key, { name: community }]]);
  const link = (points, g = group, aliases) => linkMarket([{ ...g, points }], 111.32, {
    records, offers: new Map(), guides: new Map(), aliases,
  });
  assert.equal(link([hit(1, 0), hit(2, .1)]).length, 1);
  assert.equal(link([hit(1, 0), hit(2, 4)]).length, 0);
  assert.equal(link([hit(1, 0)], { ...group, sk: "深圳|福田" }).length, 0);
  assert.equal(link([hit(1, 0)], { ...group, norm: "12栋" }).length, 0);
  const alias = { ...group, norm: "示例1期" };
  const map = new Map([["南山|示例1期", { id: 2, key }]]);
  assert.equal(link([hit(1, 0)], alias, map).length, 0);
  assert.equal(link([hit(2, 0)], alias, map).length, 1);
});

test("城中村整套参考月租只匹配单一同名地块，同名或残缺的历史表不能补缺", () => {
  const name = "示例新村", key = keyFor("南山", name);
  const pages = Array.from({ length: 205 }, (_, i) => ({
    page: i + 1, source: "https://zjj.sz.gov.cn/fwzljgcx/vue/main/village?page=2", year: 2022,
    rows: Array.from({ length: i === 204 ? 3 : 10 }, (_, n) =>
      ["南山区", "蛇口街道", "占位村" + i + "-" + n, "-", "2000", "3100", "4200"]),
  }));
  pages[0].rows[0][2] = name;
  assert.throws(() => historicGuides(pages.slice(1), true), /完整/);
  const villages = historicGuides(pages, true);
  const group = { sk: "深圳|南山", norm: name };
  const point = id => ({ x: 1, y: 1, lat: 22, row: [11392000, 2251000, name, id] });
  const link = points => linkMarket([{ ...group, points }], 111, {
    records: new Map(), offers: new Map(), guides: new Map(), villages,
  });
  const [hit] = link([point(1)]);
  assert.deepEqual(hit.village, { page: 1, street: "蛇口街道", values: [null, 2000, 3100, 4200] });
  assert.equal(Market.choose(hit, null), null);
  assert.equal(Market.leaseFor(hit, "two"), null);
  assert.equal(Market.comparable(hit), null);
  assert.equal(link([point(1), point(2)]).length, 0);
  const doc = { schema: 1, city: "深圳", code: "sz", osm: start, homes: [hit] };
  assert.ok(Market.valid(doc, "sz", "深圳"));
  hit.village.page = 206;
  assert.ok(!Market.valid(doc, "sz", "深圳"));
  pages.at(-1).rows[0][2] = name;
  assert.ok(!historicGuides(pages, true).has(key));
});

test("广州 2025 年参考租金只保留住宅表原列与同区原名，歧义、街道和截断表不入库", () => {
  const ends = [12, 21, 29, 36, 43, 49, 56, 61, 65, 72, 75];
  const districts = "荔湾 越秀 海珠 天河 白云 黄埔 番禺 花都 南沙 增城 从化".split(" ");
  let n = 0;
  const pages = Array.from({ length: 69 }, (_, i) => {
    const page = i + 7;
    const district = districts[ends.findIndex(to => to >= page)];
    const sections = Array.from({ length: i < 15 ? 4 : 3 }, () => ({
      street: "街镇甲街", rows: Array.from({ length: n++ < 16 ? 25 : 24 }, () => [null, 32, null, null]),
    }));
    return { page, district, sections };
  });
  const table = { year: 2025, source: Market.gzRentPdf, pages };
  const rows = pages[26].sections[0].rows;
  rows[0] = ["样例小区", 55, 62, null];
  rows[1] = ["示例花园", 50, 65, null];
  rows[2] = ["示例花园", 51, 60, null];
  rows[3] = ["示例社区", 50, null, null];
  rows[4] = ["示例路", 52, null, null];
  const guides = publicationGuides(table, "gz");
  assert.equal(guides.size, 1);
  const link = name => linkMarket([{ sk: "广州|天河", norm: normalizeCommName(name), points: [
    { x: 1, y: 1, lat: 23, row: [0, 0, name, 282] }] }], 111, { records: new Map(), offers: new Map(), guides });
  const [h] = link("样例小区");
  assert.deepEqual(h.guide, { street: "街镇甲街", values: [55, 62, null], page: 33 });
  assert.equal(link("样例·小区").length, 0);
  assert.equal(Market.choose(h), null);
  assert.equal(Market.leaseFor(h, "two"), null);
  assert.equal(Market.comparable(h), null);
  const valid = (guide, sk = h.sk) => Market.valid({ schema: 1, city: "广州", code: "gz", osm: start,
    homes: [{ ...h, guide, sk }] }, "gz", "广州");
  assert.ok(valid(h.guide));
  assert.equal(valid(h.guide, "广州|黄埔"), false);
  for (const patch of [{ page: 83 }, { values: [55] }, { values: [null, 0, null] }, { street: "" }]) {
    assert.equal(valid({ ...h.guide, ...patch }), false);
  }
  assert.throws(() => publicationGuides({ ...table, year: 2026 }, "gz"), /版本/);
  rows.pop();
  assert.throws(() => publicationGuides(table, "gz"), /完整/);
});

test("江门 2025 租金表核对街镇、楼型、日期和页码，缺价不补数，同年不与广州混用", () => {
  const first = [26, 34, 39, 40, 42, 43, 46, 50, 53, 55];
  const towns = "白沙街道 环市街道 潮连街道 棠下镇 杜阮镇 荷塘镇 江南街道 外海街道 礼乐街道 会城街道".split(" ");
  let n = 0;
  const pages = Array.from({ length: 35 }, (_, i) => {
    const page = i + 26, district = page < 46 ? "蓬江" : page < 55 ? "江海" : "新会";
    const street = towns[first.findLastIndex(p => p <= page)];
    const rows = Array.from({ length: 32 + Number(i < 20) }, () => [null, 12, n++ < 174 ? 15 : null, null]);
    return { page, district, sections: [{ street, rows }] };
  });
  const table = { source: Market.jmRentPdf, year: 2025, pages };
  const rows = pages[0].sections[0].rows;
  rows[0] = ["雅景花园", 13, 16, null];
  rows[1][0] = "同名苑";
  rows[2][0] = "同名苑";
  rows[3][0] = "示例路";
  const guides = publicationGuides(table, "jm");
  assert.equal(guides.size, 1);
  const link = (name, ids) => linkMarket([{ sk: "江门|蓬江", norm: normalizeCommName(name),
    points: ids.map(id => ({ x: 1, y: 1, lat: 23, row: [0, 0, name, id] })) }], 111,
  { records: new Map(), offers: new Map(), guides });
  const [h] = link("雅景花园", [685402163]);
  assert.deepEqual(h.guide, { street: "白沙街道", page: 26, values: [13, 16, null] });
  assert.equal(link("雅景·花园", [3]).length, 0);
  assert.equal(link("雅景花园", [3, 7]).length, 0);
  assert.equal(Market.choose(h), null);
  assert.equal(Market.leaseFor(h, "two"), null);
  assert.equal(Market.comparable(h), null);
  assert.equal(Market.guideYear("jm"), 2025);
  assert.equal(Market.validGuide({ ...h.guide, street: "环市街道" }, "jm", "蓬江"), false);
  assert.equal(Market.validGuide({ ...h.guide, street: "会城街道", page: 60 }, "jm", "新会"), true);
  assert.equal(Market.validGuide({ ...h.guide, street: "会城街道", page: 61 }, "jm", "新会"), false);
  assert.equal(Market.validGuide(h.guide, "jm", "江海"), false);
  assert.throws(() => publicationGuides({ ...table, source: Market.gzRentPdf }, "jm"), /版本/);
  rows[0][1] = null;
  assert.throws(() => publicationGuides(table, "jm"), /完整/);
});

test("中山住宅租金表核对镇街和住宅页码，排除地图、错区及其他城市", () => {
  const guide = { page: 24, street: "东区街道", values: [17, null, null] };
  assert.equal(Market.validGuide(guide, "zs", "东区"), true);
  assert.equal(Market.validGuide(guide, "zs", "石岐"), false);
  assert.equal(Market.validGuide({ ...guide, page: 26 }, "zs", "东区"), false);
  assert.equal(Market.validGuide({ ...guide, street: "南区街道" }, "zs", "东区"), false);
  assert.equal(Market.validGuide(guide, "gz", "东区"), false);
  assert.equal(Market.guideYear("zs"), 2024);
});

test("分期成交只作原名对照，不能当成地块价、估价依据或独立小区样本", () => {
  for (const entry of require("../scripts/lib/shenzhen-uses.json").filter(t => t.parts)) {
    const [[name, id]] = Object.entries(entry.sites);
    const group = (n, i) => ({ sk: "深圳|南山", norm: normalizeCommName(n),
      points: [{ x: 1, y: 1, lat: 22, row: [11392000, 2251000, n, i] }] });
    const uses = new Map([[keyFor(district, name), { ...entry, name, id }]]);
    const records = new Map(entry.parts.map((part, i) => [keyFor(district, part),
      { name: part, value: 40000 + i * 20000, count: i + 2, meanArea: 88, channels: 1 }]));
    const link = (...more) => linkMarket([group(name, id), ...more], 111,
      { records, uses, offers: new Map(), guides: new Map() });
    const [h] = link();
    assert.deepEqual(h.partSales, [...records.values()]);
    assert.equal(Market.comparable(h), null);
    assert.equal(Market.choose(h, null), null);
    assert.equal(Market.canLocate(h), false);
    assert.equal(Market.coverage([{ market: h }]).deals, 0);
    const valid = (row, range = { start, end, last: end }) => Market.valid({
      schema: 1, city: "深圳", code: "sz", osm: start, period: range, homes: [row] }, "sz", "深圳");
    assert.ok(valid(h));
    assert.equal(valid(h, null), false);
    assert.equal(valid({ ...h, usage: undefined }), false);
    const fang = [0, 1].map(i => ({ reviewed: true, code: "sz", name, district, observed: end + "T04:01:25Z",
      area: 64, rooms: 2, date: i ? "2026-09-25" : end, id: "8_112233445" + i, kind: "esf",
      use: "二手住宅", amount: i ? 62500 : 78125, total: i ? 400 : 500, dateBasis: "发布" }));
    const offers = collectOffers({ code: "sz", listings: [], apartments: [], uses, fang });
    const [conditional] = linkMarket([group(name, id)], 111, { records, uses, offers, guides: new Map() });
    assert.ok(valid(conditional));
    assert.equal(conditional.ask, undefined);
    assert.equal(conditional.recent?.[30]?.ask, undefined);
    assert.deepEqual(conditional.unphased.map(q => q.value), [78125, 62500]);
    assert.equal(Market.choose(conditional, null), null);
    assert.equal(Market.canLocate(conditional), false);
    const [q, older] = conditional.unphased;
    assert.equal(valid({ ...conditional, ask: q }), false);
    for (const invalid of [[], [q, q], [older, q], [{ ...q, count: 2 }]]) {
      assert.equal(valid({ ...conditional, unphased: invalid }), false);
    }
    const first = h.partSales[0];
    for (const partSales of [undefined, null, [], [first], [first, first], [first, { ...first, name: "其他", channels: 99 }]]) {
      assert.equal(valid({ ...h, partSales }), false);
    }
    assert.throws(() => link(group(first.name, 2)), /核对成交分期/);
    records.delete(keyFor(district, first.name));
    assert.throws(() => link(), /核对成交分期/);
  }
});

test("企业租约和混合用途项目只能展示原项目样本，不能给周边住宅估价", () => {
  const refs = require("../scripts/lib/shenzhen-uses.json");
  const homes = refs.filter(t => !t.parts).flatMap(t => Object.entries(t.sites).map(([name, id]) => ({
    name, sk: "深圳|" + t.district, ids: [id], usage: t.reference,
  })));
  const valid = rows => Market.valid({ schema: 1, city: "深圳", code: "sz", osm: start, homes: rows }, "sz", "深圳");
  assert.ok(homes.length >= 6 && valid(homes));
  for (const h of homes) {
    assert.equal(Market.leaseFor(h, "two"), null);
    assert.equal(Market.choose(h, null), null);
    const quoted = { ...h, ask: { count: 3, value: 80000 }, rent: { count: 4, value: 110 } };
    assert.equal(Market.choose(quoted, null), "ask");
    assert.equal(Market.comparable(quoted), null);
    assert.equal(Market.canLocate(quoted), false);
    assert.equal(Market.needsCenter(quoted), false);
    for (const patch of [{ kind: "普通住宅" }, { note: "" }, { url: "https://www.hkexnews.hk.example.com/data" }]) {
      assert.equal(valid([{ ...h, usage: { ...h.usage, ...patch } }]), false);
    }
  }
});

test("季度运营租金校验来源、披露时间和口径，不作市价或邻近小区的租金样本", () => {
  const reports = require("../scripts/lib/shenzhen-programs.json").filter(t => t.reference.operation);
  assert.ok(reports.length >= 5);
  const homes = reports.map(t => ({ sk: "深圳|" + t.district, name: t.name, ids: t.ids, program: t.reference }));
  const valid = rows => Market.valid({ schema: 1, city: "深圳", code: "sz", osm: start, homes: rows }, "sz", "深圳");
  assert.ok(valid(homes));
  for (const h of homes) {
    const p = h.program;
    assert.match(Market.operationText(p.operation), /季度 · 期(?:内签约|末在租)均价 [\d.]+ 元\/㎡·月/);
    assert.equal(Market.leaseFor(h, "two"), null);
    assert.equal(Market.comparable({ ...h, rent: { value: 80, count: 4 } }), null);
    assert.equal(Market.choose(h, null), null);
    for (const change of [
      { url: p.url.replace(".cn/", ".cn.example.org/") }, { url: p.url.split("#")[0] }, { date: "2026-09-01" },
      { kind: "人才配售" }, { operation: undefined }, { operation: null },
      ...[{ period: "2026Q4" }, { period: "2026Q0" }, { basis: "最高租金" }, { rate: -1 }, { rate: 17.999 }]
        .map(t => ({ operation: { ...p.operation, ...t } })),
    ]) assert.equal(valid([{ ...h, program: { ...p, ...change } }]), false);
  }
});

test("附近实例只取同区两公里内可定位的异名小区，按类型、日期和面积筛选", () => {
  const sk = "深圳|南山";
  const build = (id, km, fields) => ({ km, home: { id, ids: [id], sk, norm: "家园" + id, name: "家园" + id, ...fields } });
  const ask = { value: 40000, count: 3 }, deal = { value: 44000, count: 4 };
  const two = { count: 2, istay: 2, value: 3800, areas: { min: 62, max: 75, count: 2 } };
  const here = { id: 1, sk, norm: "家园1" };
  const seen = [
    build(1, 0, { deal }), build(2, .01, { deal, norm: here.norm }),
    build(3, .3, { deal, sk: "深圳|福田" }), build(4, 2.01, { deal }),
    build(16, .001, { deal, usage: {} }), build(5, .1, { ask, program: {} }), build(6, .2, { ask, ids: [6, 7] }),
    build(8, .1, { deal: { ...deal, count: 1 } }), build(9, .3, { ask }),
    build(10, 2, { deal, ask, layouts: { two } }), build(11, .3, { rent: two }),
    build(12, .2, { layouts: { two: { ...two, istay: 0 } } }),
    build(13, .1, { layouts: { two: { ...two, areas: { min: 90, max: 93, count: 2 } } } }),
    build(14, .04, { board: { value: 50000 } }), build(15, .4, { contract: deal }),
  ];
  const run = (scope, layout, band) => Market.nearHomes(seen, here, t => t.km, layout, scope, band)
    .map(t => [t.home.id, t.source, t.group.value]);
  assert.deepEqual(run("auto"), [[15, "contract", 44000], [10, "deal", 44000], [9, "ask", 40000]]);
  assert.deepEqual(run("deals3").map(t => t[0]), [15, 10]);
  assert.deepEqual(run("deals").map(t => t[0]), [15, 10, 8]);
  assert.deepEqual(run("verified"), [[9, "ask", 40000], [10, "ask", 40000]]);
  assert.deepEqual(run("layout", "two", 1), [[10, "layout", 3800]]);
  assert.deepEqual(run("layout", "two", 2), [[13, "layout", 3800]]);
  assert.deepEqual(run("layout3", "two", 1), []);
  assert.deepEqual(run("auto", "three"), []);
});

test("只在地块编号与原名同时相符时细分南北区，不改其他同名住宅", () => {
  const { homeSections } = require("../scripts/lib/home-anchors");
  const name = "宝能太古城";
  assert.equal(reviewedHomeName(homeSections, name, 328412135), name + "北区");
  assert.equal(reviewedHomeName(homeSections, name, 328412142), name + "南区");
  assert.equal(reviewedHomeName(homeSections, "太古城花园", 328412135), "太古城花园");
  assert.equal(reviewedHomeName(homeSections, name, 328412136), name);
  assert.equal(reviewedHomeName(homeSections, "荔园", 620827393), "荔园小区");
  assert.equal(reviewedHomeName(homeSections, "兰园", 456822255), "兰园小区");
  assert.equal(reviewedHomeName(homeSections, "兰园", 620827393), "兰园");
  assert.equal(reviewedHomeName(homeSections, "荔园", 123), "荔园");
});

test("专项配租和配售仅限已核实的名称、地块与政府公告，不参与市场计算", () => {
  const { name, ids, district, reference } = require("../scripts/lib/shenzhen-programs.json")[0];
  const key = keyFor(district, name), sk = "深圳|" + district;
  const fit = other => linkMarket([{ sk, norm: normalizeCommName(name), points: [
    { x: 1, y: 1, lat: 22, row: [11392000, 2251000, name, other] },
  ] }], 111, { records: new Map(), offers: new Map(), guides: new Map(), programs: new Map([[key, { name, ids, reference }]]) });
  assert.throws(() => fit(0), /项目范围/);
  const [hit] = fit(ids[0]);
  assert.equal(hit.program, reference);
  assert.deepEqual(hit.reviewPoint, [11392000, 2251000]);
  assert.equal(hit.center, undefined);
  assert.equal(Market.needsCenter(hit), false);
  assert.equal(Market.choose(hit, null), null);
  assert.equal(Market.comparable(hit), null);
  assert.equal(Market.leaseFor(hit, "two"), null);
  const doc = { schema: 1, city: "深圳", code: "sz", osm: start, homes: [hit] };
  assert.ok(Market.valid(doc, "sz", "深圳"));
  for (const patch of [{ reviewPoint: [0, 0] }, { center: hit.reviewPoint }, { ids: [ids[0], 99999] },
    { reviewPoint: [11392000.5, 2251000] }, { program: undefined, guide: { page: 2, street: "测试街道", values: [123, null, null] } }]) {
    assert.ok(!Market.valid({ ...doc, homes: [{ ...hit, ...patch }] }, "sz", "深圳"));
  }
  hit.program = { ...reference, url: "https://zjj.sz.gov.cn.example.org/info.html" };
  assert.ok(!Market.valid(doc, "sz", "深圳"));
});

test("市场快照校验名称、编号、日期和样本范围，拒绝额外字段进入发布包", () => {
  const rentals = summarizeLeases([lease(1, 4000, 50), lease(2, 6200, 62)]);
  const base = { schema: 1, city: "深圳", code: "sz", osm: start, homes: [
    { sk: "深圳|南山", name: community, ids: [1, 2], xfl: "1000000000001", ...rentals },
  ] };
  const valid = doc => Market.valid(doc, "sz", "深圳");
  assert.ok(valid(base));
  assertPublicFields(base);
  for (const mutate of [
    h => { h.ids = [1, 1]; }, h => { h.rent.at = "2026-02-30"; }, h => { h.rent.example.amount = 2000; },
    h => { h.layouts.two.areas.median = 55; }, h => { h.layouts.two.areas.count = 1; },
    h => { h.layouts.two.areas.max = 700; }, h => { delete h.layouts.two.areas; },
    h => { h.layouts.two.count = 1; }, h => { h.layouts.two.example.rooms = 1; },
    h => { h.rent.value = 1800; }, h => { h.xfl = "../../wrong"; }, h => { h.sk = "北京|朝阳"; },
  ]) {
    const doc = structuredClone(base);
    mutate(doc.homes[0]);
    assert.ok(!valid(doc));
  }
  base.homes[0].rent.example.phone = "dummy";
  assert.throws(() => assertPublicFields(base), /不应发布/);
});

test("缺价的单栋、宿舍和专项住房保留轮廓，普通地名和分期不误伤", () => {
  for (const name of ["A2栋", "29栋", "23号楼", "某某员工宿舍楼", "壹栈人才公寓·山前", "太子湾人才公寓一期", "某某检验检疫局"]) {
    assert.ok(Market.noEstimate(name), name);
  }
  for (const name of ["29栋花园", "人才花园", "玫瑰园二期", "明华公寓", "职工新村", "东区"]) {
    assert.equal(Market.noEstimate(name), "", name);
  }
});

test("成交和挂牌相交只计一个小区，按户型和按面积统计各自的样本强度", () => {
  const matched = { priceSource: "matched", hasFang: true, estimated: false };
  const sale = { deal: { count: 5 }, ask: { count: 2 } };
  const rent = { count: 3 }, layouts = { two: { count: 1 } };
  const results = [{ ...matched, priceSource: "deal", market: sale }, matched,
    { priceSource: "ask", market: { ask: sale.ask } }, { estimated: true }];
  const c = Market.coverage(results);
  assert.deepEqual([c.total, c.direct, c.small, c.deals, c.robustDeals, c.asks, c.both, c.verified, c.fang], [4, 3, 1, 1, 1, 3, 1, 2, 2]);
  assert.equal(c.direct, c.deals + c.asks - c.both);
  assert.deepEqual([c.observed, c.robust], [2, 1]);
  assert.equal(c.paintedOffers, results.filter(s => !s.estimated && s.priceSource === "ask").length);
  const leases = [{ market: { rent, layouts } }, { market: { layouts }, estimated: true }];
  const m = Market.coverage(leases, "two", "direct");
  assert.equal(m.quoted, rent.count);
  assert.deepEqual([m.undated, m.unmarked], Market.hasDates(rent) ? [0, 0] : [1, rent.count]);
  assert.deepEqual([m.direct, m.sized, m.robustSized, m.rental, m.layout, m.robustLayout, m.small], [1, 1, 1, 2, 2, 0, 0]);
  assert.equal(Market.coverage([leases[0]], "two", "layout").small, 1);
});

test("已核实别名只关联单个指定地块，原名出现在同区时不能借用报价", () => {
  const point = (name, id) => ({ x: 3, y: 9, lat: 22, row: [0, 0, name, id] });
  const key = "南山|示例新村";
  const group = { norm: "示例新邨", sk: "深圳|南山", points: [point("示例新邨", 501)] };
  const market = { aliases: new Map([["南山|示例新邨", { key, id: 501, source: "示例新村" }]]),
    records: new Map(), guides: new Map(), offers: new Map([[key, { ask: { value: 24600 } }]]) };
  const [hit] = linkMarket([group], 111, market);
  assert.equal(hit.offerName, "示例新村");
  assert.equal(hit.ask.value, 24600);
  const split = { ...market, records: new Map([[key, { name: "示例新村", count: 1, value: 30000 }]]),
    aliases: new Map([["南山|示例新邨", { key, id: 501, name: "示例新邨", source: "示例新村", dealOnly: true }]]),
    contracts: new Map([[key, { name: "示例新村", value: 40000 }]]) };
  const [isolated] = linkMarket([group], 111, split);
  assert.equal(isolated.deal.value, 30000);
  assert.ok(!isolated.offerName && !isolated.ask && !isolated.contract);
  assert.deepEqual(linkMarket([{ ...group, points: [point("示例新邨", 508)] }], 111, split), []);
  assert.deepEqual(linkMarket([{ ...group, points: [point("示例·新邨", 501)] }], 111, split), []);
  split.records.get(key).name = "示例·新村";
  assert.deepEqual(linkMarket([group], 111, split), []);
  const salesKey = "南山|示例置业新村";
  const salesName = "示例置业新村";
  const extra = { name: salesName, count: 2, value: 25000 };
  market.records.set(salesKey, extra);
  assert.equal(linkMarket([group], 111, market)[0].deal, undefined);
  Object.assign(market.aliases.get("南山|示例新邨"), { salesKey, salesName });
  assert.equal(linkMarket([group], 111, market)[0].deal, extra);
  const occupied = { ...group, norm: salesName, points: [point(salesName, 503)] };
  assert.equal(linkMarket([group, occupied], 111, market)[0].deal, undefined);
  market.records.set(key, { ...extra, name: "示例新村", count: 3 });
  assert.equal(linkMarket([group], 111, market)[0].deal.count, 3);
  const other = { ...group, norm: "示例新村", points: [point("示例新村", 502)] };
  const rows = linkMarket([group, other], 111, market);
  assert.deepEqual(rows.map(h => h.ids), [[502]]);
  market.offers.set("南山|示例新邨", { ask: { value: 12300 } });
  assert.equal(linkMarket([group], 111, market)[0].ask.value, 12300);
});

test("本地页面复核绑定目录城市、日期、名称、价格，隐藏信息和联系方式不会随报价流入", () => {
  const at = "2026-12-18T09:12:00+08:00";
  const sale = { url: "https://m.xflapp.com" + xfl.url, code: "sz", name: community, at, district, plate };
  const lease = { url, code: "sz", name: community, at, district, price: 7300 };
  const html = "<title>" + community + ",深圳幸福里</title>小区概况" +
    card("old", 8, "2室1厅 示例花园一期 80平/南 400万 50,000元/平") + "联系人 不应输出";
  const pages = filename => filename.includes("1111-") ? apartment(65) : html;
  const { out } = reviewPages([sale, lease], pages);
  assert.equal(out.size, 3);
  assert.equal(out.get("xfl/sz/audit/1000000000001.json").sale[0].unit, 50000);
  assert.equal(out.get("stay/sz-facts/" + url.split("/").at(-1) + ".json").size, 65);
  assert.ok(!JSON.stringify([...out]).includes("不应输出"));
  assert.throws(() => reviewPages([sale, sale], pages), /重复/);
  for (const invalid of [{ ...sale, code: "bj" }, { ...sale, url: sale.url + "#ref" }, { ...sale, at: "2026-02-30T00:00:00Z" },
    { ...sale, at: "2026-03-01" }, { ...lease, price: 4200 }, { ...lease, name: "其他小区" }]) {
    assert.throws(() => reviewPages([invalid], pages));
  }
});

test("拒绝重复报价编号，并保留跨日租金的实际观察时间范围", () => {
  const input = [lease(1, 3200, 50), { ...lease(2, 4000, 50), at: "2026-12-29" }];
  const { rent, layouts } = summarizeLeases(input);
  assert.deepEqual([rent.since, rent.at, layouts.two.since, layouts.two.at], ["2026-12-29", end, "2026-12-29", end]);
  const doc = { observed: "2026-12-01T18:00:00Z", n: community, id: "1000000000001", district, sale: [], rent: input };
  const other = { ...doc, id: "1000000000002", n: "同一小区二期" };
  assert.throws(() => collectOffers({ listings: [doc, other], apartments: [], code: "sz" }), /重复房源/);
});

test("只有多条独立挂牌或成交能影响周边，一处小区不同时使用榜单和额外报价", () => {
  const sale = n => ({ count: n, value: 46000 });
  assert.equal(Market.comparable({ ask: sale(2), deal: sale(2) }), null);
  assert.equal(Market.comparable({ ask: sale(2), deal: sale(3) }).source, "deal");
  assert.equal(Market.comparable({ ask: sale(4), deal: sale(1) }).source, "ask");
  assert.equal(Market.comparable({ rent: sale(1) }), null);
  const merged = Market.salesWithEvidence([{ norm: "a", p: 21000 }, { norm: "b", p: 30000 }],
    [{ norm: "a", p: 16000 }, { norm: "b", p: null, rent: 50 }]);
  assert.deepEqual(merged.map(t => t.p), [16000, 30000]);
});

test("成交和挂牌各自按小区估算，样本不足时只回退至报价及区域参考", () => {
  const row = (i, deals = 3, asks = 4, x = i / 10) => ({ norm: "小区" + i, x, y: 0, ...Market.comparable({
    deal: { value: 40000, count: deals }, ask: { value: 60000, count: asks }
  }) });
  const known = [{ norm: "小区1", p: 85000, x: .1, y: 0 }, { norm: "其他", p: 50000, x: .5, y: 0 }];
  const quote = (peers, pins = known) => Market.estimateSale(52000, { x: 0, y: 0 },
    Market.splitEvidence(pins, peers), 1, [], require("../src/atlas_math").estimatePrice);
  const both = [row(1), row(2), row(3), row(1), row(20)];
  const expected = { price: 40000, basis: "deal", samples: 3, nearest: 100, boards: 0 };
  assert.deepEqual(quote(both), { ...expected, listing: { ...expected, price: 60000, basis: "ask" } });
  assert.deepEqual(quote([row(1, 3, 2), row(2), row(3)]), expected);
  assert.equal(quote([row(1, 1), row(2), row(3)]).basis, "ask");
  assert.equal(quote([row(1), row(1), row(2)]).basis, "platform");
  assert.equal(quote([row(1), row(2), row(20)]).samples, 3);
  assert.equal(quote([row(1, 3, 0), row(2, 3, 0)]).samples, 2);
  assert.deepEqual(quote([row(1, 3, 0), row(2, 3, 0)], []),
    { price: 52000, samples: 0, boards: 0, basis: "district" });
  assert.equal(quote([row(17), row(18), row(19)]).basis, "platform");
  const outlier = { ...row(1), dealPrice: 500000 };
  assert.deepEqual(quote([row(3), row(2), outlier]), quote([row(3), row(2), { ...outlier, dealPrice: 72000 }]));
});

test("只用同区 2 公里内其他小区的带面积租金，不传播估算，不采用少量或很远的样本", () => {
  const point = { x: 0, y: 0, norm: "自身" };
  const peer = (i, p = 60000, rent = 90) => ({ x: i / 10, y: 0, norm: "小区" + i, rent, p });
  const estimate = rows => Market.estimateRent(60000, 1.25, point, rows, 1, point.norm);
  const a = [peer(1), peer(2), peer(3), peer(4)];
  const expected = { value: 90, paired: 4, samples: 4, undated: 4, nearest: 100 };
  assert.deepEqual(estimate(a), expected);
  assert.equal(estimate(a.map((p, i) => ({ ...p, rentDated: i !== 1 }))).undated, 1);
  assert.deepEqual(estimate([...a, peer(20), peer(25), { ...peer(.1), norm: point.norm }]), expected);
  assert.equal(estimate(a.slice(1)), null);
  assert.equal(estimate([peer(19), peer(18), peer(17), peer(16)]), null);
  assert.equal(estimate(a.map(p => ({ ...p, p: null }))).paired, 0);
  assert.equal(Market.comparable({ rentEstimate: expected }), null);
  const { peersOnly } = require("../scripts/evaluate-home-markets");
  const rows = a.concat([peer(8), { ...peer(11), norm: point.norm }]);
  assert.deepEqual(rows.filter(peersOnly(point, 1, .75)).map(t => t.norm), ["小区8"]);
  assert.equal(rows.filter(peersOnly(point, 1, 0)).length, 5);
});

test("检查单套房源的挂牌日期和住宅用途，不把无日期的在售卡片当作新挂牌", () => {
  const html = "<title>示例花园一期二手房,示例花园一期-幸福里</title> 350万 售价 2室1厅 房型 70平 建筑面积 单价 50000元/平 挂牌 2026-11-04 楼层 中层 类型 住宅 权属 商品房";
  const card = { id: "1234567890123", rooms: 2, area: 70, unit: 50000 };
  const proof = saleProof(html, community, card);
  assert.equal(proof.date, "2026-11-04");
  for (const t of [html.replace("一期", "二期"), html.replace("住宅", "写字楼"), html.replace("350万", "280万"),
    html.replace("2026-11-04", "2026-11-31"), html + " 房源已下架", html + " 司法拍卖", html + " 起拍价 350万",
    html.replace("2026-11-04", "")]) {
    assert.equal(saleProof(t, community, card), null);
  }
});

test("深圳整租目录校对日期、面积、室数和可见总租金，优先使用有日期的整租", () => {
  const html = '<title>深圳在租房源 | Celine 深圳租房</title><a class="card" href="/zh/listings/122.html" data-rent="7200" data-beds="2" data-size="65">' +
    '<p class="card-loc">🏘️ 示例花园一期 · 南山</p> 2室1卫 65㎡ 录入于 2026-12-12 更新于 2026-12-20 ¥7,200 /月</a>';
  const data = celineOffers(html);
  assert.equal(data[0].date, "2026-12-12");
  assert.equal(data[0].name, community);
  for (const bad of ["7200", "65㎡", "2026-12-12", "2室"]) assert.throws(() => celineOffers(html.replace(bad, "")));
  const raw = [lease(3, 5500, 50), lease(4, 5800, 50), lease(5, 6000, 55), lease(6, 4300, 40, 1)];
  const dated = { ...lease(1, 7200, 65), id: "122", source: "celine", date: "2026-12-12" };
  const groups = selectLeases(raw.concat(dated));
  assert.equal(groups.rent.count, 1);
  assert.equal(groups.layouts.two.value, 7200);
  assert.ok(Market.hasDates(groups.rent));
  assert.ok(!Market.hasDates(groups.layouts.one));
  assert.ok(Market.valid({ city: "深圳", code: "sz", schema: 1, osm: end, homes: [
    { sk: "深圳|南山", name: community, ids: [1], xfl: "1000000000001", ...groups },
  ] }, "sz", "深圳"));
});

test("房源页必须符合城市和实际日历，单套价格、用途和日期一起校验", () => {
  const invalid = apartment(65).replace('"numberOfBedrooms"', '"address":{"addressLocality":"Beijing"},"numberOfBedrooms"');
  assert.equal(apartmentOffer(invalid, url), null);
  assert.equal(apartmentOffer(apartment(65).replace("2026-12-10", "2026-02-29"), url), null);
  const at = "2026-12-18T09:12:00+08:00";
  const html = "<title>" + community + ",深圳幸福里</title>小区概况 建造年代 2003年-2008年 " +
    card("old", 8, "2室1厅 示例花园一期 80平/南 400万 50,000元/平");
  const record = offerPage(html, xfl, "sz");
  assert.deepEqual(record.years, [2003, 2008]);
  const sale = { url: "https://m.xflapp.com" + xfl.url, code: "sz", name: community, at, district, plate };
  const info = "<title>示例花园一期二手房,示例花园一期-幸福里</title> 400万 售价 2室1厅 房型 80平 建筑面积 单价 50000元/平 挂牌 2026-11-04 类型 住宅 年代 2006年";
  const id = record.sale[0].id;
  const get = time => reviewPages([{ ...sale, sales: [{ id, at: time }] }], f => f.includes("-sale-") ? info : html);
  assert.equal(get(at).out.get("xfl/sz/proof/" + id + ".json").built, 2006);
  assert.throws(() => get("2026-12-30T08:00:00Z"), /复核间隔/);
});

test("整租综合模式先按日期再按室数选择，原月租与折算不混加", () => {
  const group = (src, amount) => ({ count: 1, value: amount, istay: src === "istay" ? 1 : 0 });
  const h = { rent: group("xfl", 90), layouts: { two: group("xfl", 7500), one: group("istay", 4300) } };
  const get = (layout = "two", scope) => Market.leaseFor(h, layout, scope);
  assert.equal(get(), h.layouts.two);
  assert.equal(get("two", "direct"), h.rent);
  assert.equal(get("room"), null);
  assert.equal(get("four"), h.rent);
  assert.equal(get("four", "layout"), null);
  h.rent = group("istay", 112);
  assert.equal(get(), h.rent);
  assert.equal(get("one"), h.layouts.one);
  assert.equal(get("two", "layout"), h.layouts.two);
  const items = [{ market: h }, { market: { layouts: h.layouts } }, { estimated: true }];
  const c = Market.coverage(items, "two", "auto");
  assert.deepEqual([c.direct, c.monthly, c.converted, c.layout, c.datedLayout, c.datedSized, c.datedMonthly], [2, 1, 1, 2, 0, 1, 0]);
});

test("别名和原名都有报价时逐条去重，两个小区页并存时不跨页面合并", () => {
  const aliases = new Map([["南山|南湾家园", { id: 2, source: "南湾花园", key: "南山|南湾花园" }]]);
  const combined = new Map();
  const at = "2026-12-28T00:00:00Z";
  const dated = { id: "101", region: district, name: "南湾花园", price: 6000, rooms: 2, size: 60, date: "2026-12-10", updated: "2026-12-21" };
  const catalogue = { at, rows: [dated, { ...dated, id: "102", name: "南湾家园", date: "2026-12-12" }] };
  const item = { id: "1500000000000", observed: at, district, n: "南湾花园", rent: [lease(2, 4600, 48, 1)], sale: [] };
  const options = { code: "sz", aliases, listings: [item], apartments: [], catalogue, combined };
  collectOffers(options);
  const h = combined.get("南山|南湾家园");
  assert.equal(h.rent.count, 1);
  assert.equal(h.rent.first, "2026-12-12");
  assert.equal(h.layouts.one.value, 4600);
  assert.equal(h.xfl, item.id);
  const distinct = new Map();
  collectOffers({ ...options, combined: distinct, listings: [item, { ...item, id: "1500000000001", rent: [], n: "南湾家园" }] });
  assert.equal(distinct.size, 0);
});

test("泛海拉菲一期只选前海路 189 号目录，保留独立带日期整租，不叠加另一目录", () => {
  const phase = "南山|泛海拉菲花园1期";
  const aliases = new Map([[phase, { id: 247154074, key: "南山|泛海拉菲花园" }]]);
  const at = "2026-12-28T00:00:00Z", plate = "前海";
  const catalogue = { at, rows: [{ id: "101", region: district, name: "泛海拉菲花园(一期)",
    price: 7600, rooms: 2, size: 76, date: "2026-12-10", updated: "2026-12-20" }] };
  const listing = { id: "6587276438922068237", observed: at, district, plate, n: "泛海拉菲花园",
    rent: [lease(2, 7200, 73, 3)], sale: [] };
  const page = { ...listing, id: "6581417113343230215", n: "泛海拉菲花园(一期)", rent: [lease(3, 20000, 220, 5)] };
  const select = patch => {
    const combined = new Map();
    collectOffers({ code: "sz", aliases, listings: [listing, { ...page, ...patch }], apartments: [], catalogue, combined });
    return combined.get(phase);
  };
  const row = select({});
  assert.equal(row.xfl, listing.id);
  assert.equal(row.rent.count, 1);
  assert.equal(row.rent.first, "2026-12-10");
  assert.equal(row.layouts.three.value, 7200);
  assert.equal(row.layouts.five, undefined);
  assert.equal(select({ plate: "后海" }), undefined);
  assert.equal(select({ id: "6581417113343230216" }), undefined);
});

test("已知板块的整租可以按项目核实，不能用跨区板块猜测别的小区或缺失面积", () => {
  const item = '<title>深圳在租房源 | Celine 深圳租房</title><a class="card" href="/zh/listings/122" data-rent="7200" data-beds="2" data-size="0">' +
    '<p class="card-loc">🏘️ 前海天境 · 前海</p> 2室1卫 录入于 2026-12-12 更新于 2026-12-20 ¥7,200 /月</a>';
  const rows = celineOffers(item);
  assert.deepEqual([rows[0].region, rows[0].size], ["南山", null]);
  const observations = collectOffers({ code: "sz", listings: [], apartments: [],
    catalogue: { at: "2026-12-28T00:00:00Z", rows } });
  const h = observations.get("南山|前海天境");
  assert.ok(h && !h.rent && h.layouts.two.example.area === null);
  assert.ok(Market.valid({ city: "深圳", code: "sz", schema: 1, osm: end, homes: [
    { name: "前海天境", sk: "深圳|南山", ids: [1], ...h },
  ] }, "sz", "深圳"));
  for (const text of [item.replace("前海天境", "未知小区"), item.replace("2室", "12室"), item.replace("2026-12-12", "2026-02-30")]) {
    assert.throws(() => celineOffers(text));
  }
});

test("估租以当区近期月报调节单价，对照数据不计入任何小区样本", () => {
  const { districtRentAnchor } = require("../src/municipal_math");
  const reports = { checked: "2027-01-03", cities: {
    深圳: { slug: "sz", unit: 76, areas: { 南山区: 100 }, period: "2026-11" },
  } };
  const n = { sk: "深圳|南山", name: "南山区", period: "2026-12", rentYield: 1.2, price: 72000 };
  assert.equal(districtRentAnchor(reports, n), 100);
  for (const changes of [{ name: "盐田区" }, { sk: null }, { period: "2026-07" }, { rentYield: null },
    { price: 0 }, { stat: { lease: { raw: 66 } } }]) {
    assert.equal(districtRentAnchor(reports, { ...n, ...changes }), null);
  }
  for (const checked of ["2026-10-31", "2027-03-01", undefined]) {
    assert.equal(districtRentAnchor({ ...reports, checked }, n), null);
  }
  const point = { x: 0, y: 0, norm: "自身" };
  const estimate = (rows, unit = 100) => Market.estimateRent(64000, 1.2, point, rows, 1, point.norm, unit);
  const peers = [1, 2, 3, 4].map(x => ({ norm: String(x), x: x / 10, y: 0, rent: 100 }));
  const sparse = { value: 80, districtRent: 100, samples: 0 };
  assert.deepEqual(estimate([]), sparse);
  assert.deepEqual(estimate(peers.slice(1)), sparse);
  assert.equal(estimate(peers).value, 89.4);
  assert.equal(estimate(peers).samples, 4);
  assert.equal(estimate([...peers, { ...point, rent: 999 }]).samples, 4);
  assert.equal(estimate([], NaN), null);
  assert.equal(estimate([], -100), null);
  const pairs = peers.map(p => ({ ...p, p: 60000 }));
  assert.deepEqual(estimate(pairs), estimate(pairs, null));
  assert.equal(Market.comparable({ rentEstimate: sparse }), null);
});

test("区域月报按城市和行政范围对齐，不以全市均价补区级空缺", () => {
  const { rentReportFor } = require("../src/municipal_math");
  const reports = { cities: {
    深圳: { slug: "sz", unit: 76, areas: { 南山区: 110 }, period: "2026-11" },
    东莞: { slug: "dg", unit: 28, areas: { 东城区: 29 }, period: "2026-10" },
  } };
  const find = r => rentReportFor(reports, r);
  const n = find({ sk: "深圳|南山", name: "南山区" });
  assert.equal(n.value, 110);
  assert.equal(n.cityUnit, 76);
  assert.equal(n.url, "https://www.creprice.cn/report/sz/2026-11.html");
  assert.equal(find({ name: "深圳市" }).value, 76);
  assert.equal(find({ name: "东城街道", sk: "东莞|东城" }).value, 29);
  assert.equal(find({ name: "东城区", sk: "北京|东城" }), null);
  assert.equal(find({ sk: "深圳|龙华", name: "龙华区" }), null);
  assert.equal(find({ isDetail: true, city: "深圳市", name: "南山" }), null);
  assert.equal(find(null), null);
});

test("买租同看要求两边独立达标，只收有日期、实标面积的整租", () => {
  const rent = { count: 3, value: 92.4, istay: 0, anjuke: 3 };
  const home = { rent, centanet: { count: 1 }, ask: { count: 3 } };
  const choose = (h, scope = "paired") => Market.choose(h, 9999, scope);
  assert.equal(choose(home), "ask");
  assert.equal(choose(home, "paired3"), "ask");
  assert.equal(choose({ ...home, ask: null }), "centanet");
  assert.equal(choose({ ...home, ask: null }, "paired3"), null);
  assert.equal(choose({ ...home, ask: { count: 2 } }, "paired3"), null);
  assert.equal(choose({ ...home, rent: { count: 1, istay: 1 } }, "paired3"), null);
  for (const h of [{ rent }, { ...home, rent: null, layouts: { two: rent } },
    { ...home, rent: { ...rent, anjuke: 2 } }, { ...home, usage: {} }, { ...home, rent: null, ijRents: [rent] }]) {
    assert.equal(choose(h), null);
  }
  const stats = Market.coverage([{ market: home }, { market: { rent } },
    { market: { ...home, ask: null } }], "", "auto");
  assert.equal(stats.paired, 2);
  assert.equal(stats.paired3, 1);
});

test("逐套和成交合并筛选排除均价榜单，三条门槛不能跨来源凑数", () => {
  const deal = { count: 2, value: 45000 };
  const ask = { count: 2, value: 50000 };
  const board = { value: 60000 };
  assert.equal(Market.choose({ board }, 48000, "observed"), null);
  assert.equal(Market.choose({ board }, null, "observed"), null);
  assert.equal(Market.choose({ deal, board, ask }, 48000, "observed"), "deal");
  assert.equal(Market.choose({ deal, board, ask }, 48000, "observed3"), null);
  ask.count++;
  assert.equal(Market.choose({ deal, board, ask }, 48000, "observed3"), "ask");
  deal.count++;
  assert.equal(Market.choose({ deal, board, ask }, 48000, "observed3"), "deal");
});

test("中原成交逐笔折合，重复分页与片区页只计一次，跨平台分开选用", () => {
  const info = { code: "sz", district, source: "nanshan", at: end + "T04:01:25Z", page: 1 };
  const a = { district, name: community, zone: plate, date: end, area: 80, rooms: 2, total: 480 };
  const b = { ...a, date: "2026-12-01", area: 100, total: 660 };
  const first = { ...info, rows: [a, b] };
  const second = { ...info, source: "shekou", zone: plate, page: 2, rows: [a, b, { ...a, date: "2026-01-15", total: 440 }] };
  const key = keyFor(district, community);
  const centanet = centanetSales([first, second]).get(key);
  assert.deepEqual(centanet, { name: community, zone: plate, slug: "shekou", page: 2,
    value: 60000, count: 3, meanArea: 86.7, first: "2026-01-15", last: end, at: end, bands: [
      { band: 1, count: 2, value: 57500, first: "2026-01-15", last: end, meanArea: 80, page: 2, slug: "shekou" },
      { band: 2, count: 1, value: 66000, first: "2026-12-01", last: "2026-12-01", meanArea: 100, page: 2, slug: "shekou" },
    ], quarter: {
      name: community, zone: plate, at: end, slug: "shekou", page: 2, count: 2, value: 63000,
      meanArea: 90, first: "2026-12-01", last: end, bands: [
        { band: 1, count: 1, value: 60000, first: end, last: end, meanArea: 80, page: 2, slug: "shekou" },
        { band: 2, count: 1, value: 66000, first: "2026-12-01", last: "2026-12-01", meanArea: 100, page: 2, slug: "shekou" },
      ],
    } });
  assert.equal(centanetSales([first]).get(key).value, 63000);
  const filtered = { ...info, source: "shekou", zone: plate, rows: [a], option: "p2h2" };
  const byRooms = { ...filtered, option: "h2" };
  const result = centanetSales([first, filtered, byRooms]).get(key);
  assert.equal(result.count, 2);
  assert.equal(result.option, "p2h2");
  assert.equal(result.slug, "shekou");
  assert.equal(Market.validCentanet(result, "sz"), true);
  assert.equal(Market.validCentanet({ ...result, page: 2 }, "sz"), false);
  for (const option of ["p2h2c4u1", "c4c10u1", "p2u3", "h2c10"]) {
    assert.equal(centanetSales([{ ...filtered, option }]).get(key).count, 1);
  }
  for (const option of ["p1", "p4", "p2h1", "p2h3", "p4c9u1", "h3c4u1", "c1c1", "u1p2", "p2p1", "c11", "u1/extra", "", "g2"]) {
    assert.throws(() => centanetSales([{ ...filtered, option }]), /中原成交/);
  }
  assert.equal(Market.validCentanet({ ...result, option: "c1/.." }, "sz"), false);
  assert.ok(Market.validCentanet(centanet, "sz"));
  assert.equal(Market.dealKey({ centanet, deal: { count: 2 }, contract: { count: 1 } }), "centanet");
  assert.equal(Market.dealKey({ centanet, deal: { count: 3 } }), "deal");
  assert.equal(Market.choose({ centanet }, 62000, "deals", 3), "centanet");
  const c = Market.coverage([{ priceSource: "centanet", market: { centanet, deal: { count: 1 } } }]);
  assert.deepEqual([c.direct, c.deals, c.robustDeals, c.broker, c.centanet], [1, 1, 1, 1, 1]);
  const doc = { schema: 1, code: "sz", city: "深圳", osm: end, homes: [{ sk: "深圳|南山", ids: [13], name: community, centanet }] };
  assertPublicFields(doc);
  assert.ok(Market.valid(doc, "sz", "深圳"));
  const quarter = Market.forSaleQuarter(doc.homes[0]);
  assert.equal(Market.choose(quarter, 63000, "deals"), "centanet");
  assert.equal(Market.choose(quarter, 63000, "deals3"), null);
  assert.equal(Market.forSaleBand(quarter, 1).centanet.value, 60000);
  assert.equal(Market.forSaleBand(doc.homes[0], 1).centanet.value, 57500);
  for (const change of [
    { first: "2026-09-30" }, { count: 3 }, { zone: "另一片区" }, { at: "2026-12-31" }, { name: "另一小区" },
    { bands: [centanet.bands[0], centanet.quarter.bands[1]] }, { quarter: {} }, { page: 0 },
  ]) {
    const bad = structuredClone(doc);
    Object.assign(bad.homes[0].centanet.quarter, change);
    assert.equal(Market.valid(bad, "sz", "深圳"), false);
  }
  const extra = structuredClone(doc);
  extra.homes[0].centanet.quarter.bands[0].notes = "unpublished";
  assert.throws(() => assertPublicFields(extra));
  for (const patch of [{ slug: "../bad" }, { page: "3" }, { count: 1 }, { last: "2026-12-31" }]) {
    assert.equal(Market.validCentanet({ ...centanet, ...patch }, "sz"), false);
  }
  assert.equal(Market.validCentanet(centanet, "gz"), false);
  assert.throws(() => centanetSales([first, first]), /多次快照/);
  assert.throws(() => centanetSales([{ ...first, code: "sh" }]));
  assert.throws(() => centanetSales([{ ...first, source: "baoan" }]));
  assert.throws(() => centanetSales([{ ...second, zone: "片区乙" }]));
  assert.throws(() => centanetSales([{ ...first, rows: [{ ...a, date: "2026-02-30" }] }]));
  assert.equal(centanetSales([first], new Set([key])).size, 0);
  assert.equal(centanetSales([{ ...first, rows: [a, { ...b, zone: "片区乙" }] }]).size, 0);
  assert.equal(centanetSales([{ ...first, rows: [{ ...a, date: "2025-12-01" }] }]).size, 0);
  assert.equal(centanetSales([{ ...first, rows: [a, { ...b, total: 150 }] }]).size, 0);
});

test("异地逐套挂牌须有城市、区位、日期、户型和正文价格，跨片区同名不合并", () => {
  const base = { code: "gz", name: community, district: "天河", at: end + "T04:01:25Z", plate,
    date: end, area: 64, rooms: 2 };
  const ask = { ...base, price: 62500, url: "https://m.fang.com/esf/gz/8_1234567801.html" };
  const sale = `<title>看房,广州天河${plate}${community}二手房2室-房天下</title>
    400万 总价 2室1厅1卫 户型 64㎡ 建筑面积 单价 62500元/平米 发布 ${end}
    小区 ${community}(天河-${plate})`;
  const lease = { ...base, price: 4500, url: "https://m.fang.com/zf/gz/3_123456789.html" };
  const html = `<title>${community}租房__2_4500.00元/月出租_广州手机房天下</title>
    4500 元/月 2室1厅1卫 整租 64㎡ 面积 ${community} ${end}更新
    4500 租金(元/月) ${community} 小区详情 天河${plate} 建成2014年`;
  const addressed = html.replace(community + " " + end, community + " 环城南路19号 " + end);
  const manifest = { ...lease, address: "环城南路19号" };
  const verified = reviewPages([manifest], () => addressed).out.get("fang/gz.json")[0];
  assert.equal(verified.amount, 4500);
  assert.equal(verified.address, undefined);
  for (const input of [lease, { ...lease, address: "环城南路19" }, { ...lease, address: "环城南路1号" }]) {
    assert.throws(() => reviewPages([input], () => addressed));
  }
  for (const addr of ["环城南路19栋306", "同小区其他房源", "姓名电话00000000000号"]) {
    assert.throws(() => reviewPages([{ ...lease, address: addr }], () => addressed.replace("环城南路19号", addr)));
  }
  for (const invalid of [
    addressed.replace(" " + community + " 环城", " 大" + community + " 环城"),
    addressed.replace("4500 租金", "4800 租金"), addressed.replace("整租", "整租 可合租"),
    addressed + " " + community + " 小区详情 天河" + plate,
  ]) assert.throws(() => reviewPages([manifest], () => invalid));
  const large = sale.replace("2室-房天下", "4室-房天下").replace("2室1厅1卫", "4室3厅")
    .replace("64㎡", "320㎡").replace("62500元/平米", "12500元/平米 楼层 低楼层/3层");
  const largeManifest = { ...ask, price: 12500, rooms: 4, area: 320 };
  assert.throws(() => reviewPages([largeManifest], () => large));
  assert.doesNotThrow(() => reviewPages([largeManifest], () => large.replace("/3层", "/32层")));
  const details = f => ({ "gz-esf-8_1234567801.html": sale, "gz-zf-3_123456789.html": html })[f];
  const split = sale.replace("广州天河", "广州天河区").replace("(天河-", "(天河区-") + community + " 小区详情";
  assert.doesNotThrow(() => reviewPages([{ ...ask, district: "天河区" }], () => split));
  assert.throws(() => reviewPages([{ ...ask, plate: "区" + plate }], () => split));
  const rows = reviewPages([ask, lease], details).out.get("fang/gz.json");
  const collectRows = fang => collectOffers({ code: "gz", listings: [], apartments: [], fang });
  assert.equal(rows[0].total, 400);
  assert.equal(rows[1].dateBasis, "更新");
  const merged = collectRows(rows).get(keyFor("天河", community, "gz"));
  assert.equal(merged.ask.value, 62500);
  assert.equal(merged.layouts.two.value, 4500);
  const joined = [{ ...rows[0], district: "天河区" }, { ...rows[1], zone: "区" + plate }];
  assert.deepEqual(collectRows(joined).get(keyFor("天河", community, "gz")), merged);
  for (const change of [{ zone: "区另一个板块" }, { ...rows[0], id: "8_1234567803", zone: "区" + plate },
    { estateId: "2812010410" }]) {
    assert.equal(collectRows([{ ...joined[0], estateId: "2812010405" }, { ...joined[1], ...change }]).size, 0);
  }
  const doc = { schema: 1, code: "gz", city: "广州", osm: end, homes: [{ sk: "广州|天河", ids: [13],
    name: community, ...merged }] };
  assert.ok(Market.valid(doc, "gz", "广州"));
  assert.throws(() => collectRows([{ ...rows[0], zone: undefined }]));
  assert.equal(collectRows([rows[0], { ...rows[1], zone: "另一片区" }]).size, 0);
  const ref = `<a href="/xiaoqu/gz/2812010405.html">${community} <span>小区详情</span></a>`;
  const linked = extra => reviewPages([ask, lease], f =>
    details(f) + (f.includes("esf") ? ref : extra)).out.get("fang/gz.json");
  const across = extra => {
    const [a, b] = linked(extra);
    return collectRows([a, { ...b, zone: "另一片区" }]).size;
  };
  assert.equal(across(ref), 1);
  const [primary, linkedLease] = linked(ref);
  const remote = { ...linkedLease, zone: "另一片区" };
  const legacy = { ...primary, id: "8_123454321", estateId: undefined, amount: 60000, total: 384 };
  const checks = new Map();
  const checked = collectOffers({ code: "gz", listings: [], apartments: [], checks, fang: [legacy, remote, primary] });
  const record = checked.get(keyFor("天河", community));
  assert.equal(record.ask.count, 1);
  assert.equal(record.ask.id, primary.id);
  assert.equal(record.rent.count, 1);
  assert.ok(checks.get(keyFor("天河", community)).noProject);
  assert.equal(collectRows([remote, primary, { ...legacy, zone: "第三片区" }]).size, 0);
  assert.equal(collectRows([remote, primary, { ...legacy, estateId: "2812010406" }]).size, 0);
  assert.equal(across(""), 0);
  assert.equal(across(ref.replace("/gz/", "/bj/")), 0);
  assert.equal(across(ref.replace(community, "相似花园")), 0);
  assert.equal(across("猜你喜欢 " + ref), 0);
  assert.equal(across(ref + ref.replace("0405", "0406")), 0);
  assert.equal(collectRows(linked(ref.replace("0405", "0406"))).size, 0);
  assert.throws(() => collectRows([{ ...rows[0], estateId: "12" }]), /小区详情编号/);
  for (const h of [sale.replace("广州", "深圳"), sale.replace("400万", "420万"), sale.replace("天河-", "黄埔-"),
    sale.replace("发布", "更新"), sale.replace("户型", "户型 工业").replace("看房", "写字楼"),
    sale + " 发布 " + end]) assert.throws(() => reviewPages([ask], () => h));
  for (const h of [html.replace("天河", "海珠"), html.replace("整租", "合租"), html.replace("64㎡", "74㎡"),
    html.replace("4500 租金", "14500 租金"), html.replace("4500.00", "5500.00"), html.replace("2室", "3室"),
    html.replace(community, "别的花园"), html + " 房源已下架"]) assert.throws(() => reviewPages([lease], () => h));
  assert.throws(() => reviewPages([{ ...lease, price: 5500 }], details));
  assert.throws(() => reviewPages([{ ...lease, url: lease.url.replace("/gz/", "/sz/") }], () => html));
});

test("房天下整租更新日期与二手发布日期分别核实，拒绝合租、错位价格和过期报价", () => {
  const observed = end + "T04:01:25Z";
  const base = { reviewed: true, code: "sz", name: community, district, observed, area: 64, rooms: 2, date: end };
  const rent = { ...base, id: "3_111222333", kind: "zf", use: "住宅整租", amount: 5600, dateBasis: "更新" };
  const ask = { ...base, id: "8_1122334455", kind: "esf", use: "二手住宅", amount: 62500, total: 400, dateBasis: "发布" };
  const read = fang => collectOffers({ code: "sz", listings: [], apartments: [], fang }).get(keyFor(district, community));
  const offers = read([rent, ask]);
  assert.equal(offers.rent.fang, 1);
  assert.equal(offers.rent.value, 87.5);
  assert.equal(offers.layouts.two.value, 5600);
  assert.equal(offers.ask.source, "fang");
  assert.equal(offers.ask.id, ask.id);
  assert.equal(offers.xfl, undefined);
  assert.ok(Market.hasDates(offers.layouts.two));
  const doc = { schema: 1, code: "sz", city: "深圳", osm: end, homes: [{ sk: "深圳|南山", ids: [13], name: community, ...offers }] };
  assertPublicFields(doc);
  assert.ok(Market.valid(doc, "sz", "深圳"));
  for (const raw of [{ ...rent, use: "合租" }, { ...rent, dateBasis: "发布" }, { ...ask, total: 500 },
    { ...ask, reviewed: false }, { ...ask, date: "2027-01-01" }, { ...rent, id: "https://unsafe.invalid" }]) {
    assert.throws(() => fangListing(raw, "sz"));
  }
  assert.throws(() => read([ask, ask]), /重复/);
  assert.equal(read([{ ...rent, date: "2026-05-01" }]), undefined);
  const broken = structuredClone(doc);
  broken.homes[0].ask.id = "100000000000001";
  assert.ok(!Market.valid(broken, "sz", "深圳"));
  broken.homes[0].ask.id = ask.id;
  broken.homes[0].layouts.two.fang = 2;
  assert.ok(!Market.valid(broken, "sz", "深圳"));
});

test("房天下桌面挂牌只取主卡片并核对商品房用途，签约与页面均价不会充当挂牌价", () => {
  const row = { kind: "esf", url: "https://sz.esf.fang.com/chushou/8_123456789.htm", code: "sz", name: community,
    district, plate, date: end, at: end + "T03:22:00Z", price: 60000, rooms: 2, area: 80 };
  const html = `<title>近花园，深圳南山${plate}${community}二手房二室 - 房天下</title>
    房天下&gt;深圳二手房&gt;南山二手房&gt;${plate}二手房&gt;${community}二手房
    产权性质 商品房 挂牌时间 ${end} 有无电梯 有 480万 2室1厅1卫 户型 80平米 建筑面积 60000元/平米 单价
    ${community}小区信息 参考均价55555元/平米 物业类型 住宅
    小区成交记录 320万 1室1厅1卫 户型 80平米 建筑面积 40000元/平米 单价`;
  const parse = text => reviewPages([row], file => {
    assert.equal(file, "sz-contracts-8_123456789.html");
    return text;
  }).out.get("fang/sz.json")[0];
  const result = parse(html);
  const { ask } = collectOffers({ code: "sz", listings: [], apartments: [], fang: [result] }).get(keyFor(district, community));
  assert.equal(ask.value, 60000);
  assert.equal(ask.desktop, true);
  assert.equal(Market.fangSaleLink("sz", ask), row.url);
  assert.equal(Market.fangSaleLink("sz", { ...ask, id: "../8_123456789" }), "");
  assert.equal(Market.fangSaleLink("sz", { ...ask, desktop: undefined }), "https://m.fang.com/esf/sz/8_123456789.html");
  const link = `<a href="https://sz.esf.fang.com/house-xm2810017999/">${community}二手房</a>`;
  const page = html.replace(`&gt;${community}二手房`, "&gt;" + link);
  const withId = parse(page);
  assert.equal(withId.estateId, "2810017999");
  assert.equal(withId.estateUrl, "https://sz.esf.fang.com/house-xm2810017999/");
  assert.equal(parse(page.replace("sz.esf.", "gz.esf.")).estateId, undefined);
  assert.equal(parse(html + link).estateId, undefined);
  assert.equal(parse(page.replace("产权性质", page.slice(page.indexOf("房天下&gt;"), page.indexOf("产权性质"))
    .replace("2810017999", "2810017998") + " 产权性质")).estateId, undefined);
  const mobile = { ...result, id: "8_123456788", desktop: undefined, tenureType: undefined, dateBasis: "发布",
    estateId: "2810017999", zone: "另一板块", amount: 62500, total: 500 };
  const paired = first => collectOffers({ code: "sz", listings: [], apartments: [], fang: [first, mobile] });
  assert.equal(paired(result).size, 0);
  assert.equal(paired(withId).get(keyFor(district, community)).ask.count, 2);
  assert.throws(() => paired({ ...withId, estateUrl: withId.estateUrl.replace("sz.", "gz.") }), /编号不符/);
  assert.throws(() => paired({ ...withId, estateId: undefined }), /编号不符/);
  const explicit = html.replace("近花园", community + "2室1厅东南")
    .replace("产权性质", `<h1>${community}2室1厅东南</h1> 产权性质`).replace("2室1厅1卫 户型", "暂无数据 暂无 户型");
  assert.equal(parse(explicit).rooms, 2);
  assert.throws(() => parse(explicit.replace("二手房二室", "二手房三室")));
  assert.throws(() => parse(explicit.replace("2室1厅东南</h1>", "3室1厅东南</h1>")));
  assert.throws(() => parse(explicit.replace("<h1>", "<h1>附近推荐")));
  assert.equal(fangListing({ ...result, refPrice: 26000 }, "sz"), null);
  for (const part of ["商品房", "挂牌时间", "参考均价", "建筑面积", "480万", "物业类型 住宅"]) {
    assert.throws(() => parse(html.replace(part, "待核对")));
  }
  assert.throws(() => parse(html.replace("近花园", "法拍")));
  assert.throws(() => parse(html.replace("近花园", "宝安碧涛苑3室2厅")));
  assert.throws(() => parse(html + "<h1>深圳市盐田区观海楼2室1厅</h1>"));
  assert.doesNotThrow(() => parse(html.replace("近花园", "南山" + community + "2室1厅")));
});

test("30 天与 90 天按逐套日期重算中位数、样本数、举例和面积段，首尾及跨日一致", () => {
  const offsets = [0, 30, 31, 90, 91];
  const base = { reviewed: true, code: "sz", name: community, district, zone: plate, rooms: 2 };
  const area = [69, 80, 95, 93, 51];
  const fang = offsets.flatMap((days, i) => {
    const date = new Date(Date.parse(end) - days * 86400000).toISOString().slice(0, 10);
    const item = { ...base, date, observed: i > 2 ? "2026-12-29T03:05:25Z" : end + "T01:01:00Z", area: area[i] };
    const amount = 60000 + 1000 * i;
    return [
      { ...item, id: "8_11022233" + i, kind: "esf", use: "二手住宅", amount, total: amount * item.area / 10000, dateBasis: "发布" },
      { ...item, id: "3_11122233" + i, kind: "zf", use: "住宅整租", amount: 6000 + 500 * i, dateBasis: "更新" },
    ];
  });
  const all = collectOffers({ code: "sz", listings: [], apartments: [], fang });
  const h = { sk: "深圳|南山", ids: [1], name: community, ...all.get(keyFor(district, community)) };
  const doc = { schema: 1, code: "sz", city: "深圳", osm: end, homes: [h] };
  const valid = () => Market.valid(doc, "sz", "深圳");
  assert.ok(valid());
  assertPublicFields(doc);
  assert.equal(Market.forWindow(h, 0), h);
  const short = Market.forWindow(h, 30), medium = Market.forWindow(h, 90);
  assert.deepEqual([h, medium, short].map(r => r.ask.count), [5, 4, 2]);
  assert.deepEqual([h, medium, short].map(r => r.ask.value), [62000, 61500, 60500]);
  assert.deepEqual([h, medium, short].map(r => r.layouts.two.value), [7000, 6750, 6250]);
  assert.equal(Market.layoutBand(short.layouts.two, 1).count, 2);
  assert.equal(Market.layoutBand(short.layouts.two, 2), null);
  assert.equal(Market.layoutBand(medium.layouts.two, 2).value, 7250);
  assert.equal(short.rent.count, 2);
  assert.equal(short.rent.value, 84.1);
  assert.equal(short.layouts.two.example.id, "3_111222330");
  assert.equal(short.ask.id, "8_110222330");
  const middle = Market.forSaleBand(medium, 2).ask;
  assert.deepEqual([middle.count, middle.value, middle.first, middle.last, middle.id],
    [2, 62500, "2026-10-01", "2026-11-29", "8_110222332"]);
  assert.equal(Market.forSaleBand(short, 2).ask, undefined);
  assert.equal(Market.forSaleBand(short, 1).ask, short.ask);
  assert.equal(Market.forSaleBand(h, 0).ask.medianArea, 51);
  assert.equal(Market.forSaleBand(medium, 0).ask, undefined);
  assert.equal(Market.forSaleBand(h, 3).ask, undefined);
  for (const patch of [{ band: 3 }, { count: 7 }, { first: start }, { medianArea: 115 }]) {
    const bad = structuredClone(doc);
    Object.assign(bad.homes[0].recent[90].ask.bands[0], patch);
    assert.equal(Market.valid(bad, "sz", "深圳"), false);
  }
  assert.equal(Market.forWindow(h, 30, "rent").ask, h.ask);
  assert.equal(Market.forWindow(h, 90, "ask").rent, h.rent);
  assert.equal(Market.forWindow({ ...h, recent: undefined }, 30).rent, undefined);
  assert.equal(Market.forWindow({ rent: { value: 10, count: 1, at: end, istay: 0 } }, 30).rent, undefined);
  assert.equal(Market.forWindow({ ask: { first: start, last: start, at: end } }, 90).ask, undefined);
  for (const patch of [q => { q[30].ask.first = start; }, q => { q[30].rent.count = 9; },
    q => { delete q[90].two; }, q => { q[30].other = q[30].rent; }, q => { q[30].two = q[90].two; },
    q => { q[30].two.example.date = start; }, q => { q[30].ask.value = 40000; }]) {
    const broken = structuredClone(doc);
    patch(broken.homes[0].recent);
    assert.equal(Market.valid(broken, "sz", "深圳"), false);
  }
  h.recent[30].two.example.phone = "unsupported";
  assert.throws(() => assertPublicFields(doc), /phone/);
});

test("安居客仅接受同户型整租，房屋编码、更新日、区位及价格相互印证", () => {
  const id = "4812021354000021";
  const name = "新湖花园(南山)";
  const row = { code: "sz", url: "https://sz.zu.anjuke.com/fangyuan/" + id,
    district, plate: "蛇口", name, price: 6800, at: end + "T10:30:00Z" };
  const html = `<title>〖多图〗${name}，蛇口租房，近地铁两居，南山租房-深圳58安居客</title>
    <p>6800元/月 2室1厅 68.00平方米</p><b>整租</b>
    <h3>房屋信息</h3><p>房屋编码：${id}，更新时间：2026年12月16日</p>
    <p>6800元/月 付3押1</p><p>户型： 2室1厅1卫</p>
    <p>类型： 普通住宅</p><p>楼层： 中层</p><p>朝向： 南</p>
    <p>面积： 68.00平方米</p><p>小区： ${name} (南山 蛇口)</p>
    <script>隐藏的报价 1元/月</script>`;
  const get = (text, manifest = row) => reviewPages([manifest], () => text).out.get("anjuke/sz.json");
  const records = get(html), quote = records[0];
  const read = anjuke => collectOffers({ code: "sz", listings: [], apartments: [], anjuke });
  const offers = read(records).get("南山|新湖花园");
  const alt = { ...row, url: row.url.replace("/fangyuan/", "/gfangyuan/") };
  const owner = html.replace("<p>类型： 普通住宅</p>", "");
  const gRows = get(owner, alt);
  assert.throws(() => get(owner));
  assert.throws(() => get(owner.replace("楼层：", ""), alt));
  assert.throws(() => get(owner + "房间出租", alt));
  assert.throws(() => get(html.replace("普通住宅", "写字楼"), alt));
  const gExample = read(gRows).get("南山|新湖花园").rent.example;
  assert.equal(Market.anjukeLink("sz", gExample), alt.url);
  assert.equal(Market.anjukeLink("sz", offers.rent.example), row.url);
  assert.equal(Market.anjukeLink("sz", { id: "../x" }), "");
  assert.throws(() => read([quote, gRows[0]]), /重复/);
  assert.throws(() => read([{ ...quote, gPage: "true" }]));
  assert.equal(offers.rent.value, 100);
  const g = offers.layouts.two;
  assert.equal(g.anjuke, 1);
  assert.equal(g.value, 6800);
  assert.equal(g.example.date, "2026-12-16");
  assert.equal(Market.dateBasis(g.example), "更新");
  assert.ok(Market.hasDates(g));
  const doc = { schema: 1, city: "深圳", code: "sz", osm: end, homes: [
    { sk: "深圳|南山", name: "新湖花园", ids: [11], ...offers },
  ] };
  assertPublicFields(doc);
  assert.ok(Market.valid(doc, "sz", "深圳"));
  g.example.gPage = true;
  assert.ok(Market.valid(doc, "sz", "深圳"));
  g.example.gPage = "true";
  assert.ok(!Market.valid(doc, "sz", "深圳"));
  delete g.example.gPage;
  for (const mutation of [html.replace("整租", "合租"), html.replace("南山 蛇口", "南山 南头"),
    html.replace("户型： 2室", "户型： 1室"), html.replace("6800元/月 付", "6700元/月 付"),
    html.replace("面积： 68", "面积： 88"), html.replace("16日", "32日"),
    html.replace("近地铁两居", "次卧"), html.replace(id, "4812021354000123"), html + "房源已下架"]) {
    assert.throws(() => get(mutation));
  }
  assert.throws(() => get(html, { ...row, price: 9900 }));
  assert.throws(() => get(html, { ...row, url: row.url.replace("sz.", "sh.") }));
  assert.throws(() => read([quote, quote]), /重复/);
  assert.throws(() => read([{ ...quote, detail: false }]));
  assert.throws(() => read([{ ...quote, whole: false }]));
  assert.equal(anjukeListing({ ...quote, date: "2026-01-30" }, "sz"), null);
  assert.equal(anjukeListing({ ...quote, name: "新湖花园(商住楼)" }, "sz"), null);
  for (const [code, id] of [["suzhou", "4875736638365700"], ["hf", "2507558971235340"]]) {
    assert.equal(anjukeListing({ ...quote, code, id }, code), null);
    assert.ok(anjukeListing({ ...quote, code, id: "3107196552781600" }, code));
  }
  assert.notEqual(anjukeListing({ ...quote, name: "新湖花园二期" }, "sz").key, "南山|新湖花园");
  g.example.id = "broken";
  assert.ok(!Market.valid(doc, "sz", "深圳"));
});

test("平台月均仅用于参考，跨年时间轴、同名冲突与住宅属性均独立校验", () => {
  const item = { code: "sz", slug: "sz", district, zone: plate, name: community, id: "108998873",
    month: "2026-12", points: Array.from({ length: 13 }, (_, i) => 55000 - i * 100), summary: 53800.42,
    at: "2026-12-30T16:05:10Z", residential: true, tenure: 70 };
  const key = keyFor(district, community);
  const trend = trendPrices([item], "sz").get(key);
  const h = { trend, ids: [1], sk: "深圳|南山", name: community };
  const doc = { schema: 1, code: "sz", city: "深圳", osm: end, homes: [h] };
  assertPublicFields(doc);
  assert.ok(Market.valid(doc, "sz", "深圳"));
  assert.equal(trend.at, "2026-12-31");
  assert.equal(trend.value, 53800);
  assert.equal(Market.trendUrl(trend, "sz"), "https://mfang.58.com/sz/xinfang/xq108998873/fangjia/");
  assert.equal(Market.trendUrl({ ...trend, id: "123/.." }, "sz"), "");
  assert.equal(Market.trendUrl(null), "");
  const series = Market.trendSeries(trend);
  assert.deepEqual(series[0], { date: "2025-12", value: 55000 });
  assert.deepEqual(series[1], { date: "2026-01", value: 54900 });
  assert.deepEqual(series.at(-1), { date: "2026-12", value: 53800 });
  assert.equal(Market.choose(h), "trend");
  assert.equal(Market.choose(h, null, "asking"), "trend");
  assert.equal(Market.choose(h, 62000), "platform");
  assert.equal(Market.choose({ ...h, deal: { count: 1 } }), "deal");
  for (const mode of ["deals", "verified", "observed", "observed3"]) assert.equal(Market.choose(h, null, mode), null);
  assert.equal(Market.comparable(h), null);
  const c = Market.coverage([{ market: h, priceSource: "trend" }]);
  assert.deepEqual([c.direct, c.asks, c.fang, c.trends, c.observed, c.robust, c.small], [1, 1, 0, 1, 0, 0, 0]);
  assert.equal(trendPrices([item, { ...item, id: "123456" }], "sz").size, 0);
  assert.equal(trendPrices([item], "sz", new Set([key])).size, 0);
  assert.throws(() => trendPrices([item, item], "sz"), /重复/);
  for (const patch of [{ month: "2026-10" }, { month: "2027-01" }, { summary: 52001.54 },
    { slug: "gz" }, { tenure: 40 }, { residential: false }, { points: [53800, 53800, 53800] },
    { points: [53000, 53800] }, { points: [54000, 380000, 53800] }]) {
    assert.throws(() => trendPrices([{ ...item, ...patch }], "sz"));
  }
});

test("同区同名的限时榜单价是最后一级平台参考，不能充当多条样本、成交或逐套挂牌", () => {
  const item = { district, name: community, slug: "d87c343p1r6", rank: 7, value: 72100, at: end, date: "2026-12-23" };
  const board = boardPrices([item], "sz").get(keyFor(district, community)).record;
  const h = { board, ids: [1], sk: "深圳|南山", name: community };
  const doc = { schema: 1, code: "sz", city: "深圳", osm: end, homes: [h] };
  assertPublicFields(doc);
  assert.ok(Market.valid(doc, "sz", "深圳"));
  assert.equal(Market.choose(h), "board");
  assert.equal(Market.choose(h, null, "asking"), "board");
  assert.equal(Market.choose(h, 75000), "platform");
  assert.equal(Market.choose({ ...h, ask: { count: 1 } }), "ask");
  assert.equal(Market.choose(h, null, "verified"), null);
  assert.equal(Market.choose(h, null, "deals"), null);
  assert.equal(Market.comparable(h), null);
  const c = Market.coverage([{ market: h, priceSource: "board" }]);
  assert.deepEqual([c.direct, c.asks, c.verified, c.fang, c.deals, c.small], [1, 1, 0, 1, 0, 0]);
  assert.throws(() => boardPrices([item, { ...item, name: "另一个小区" }], "sz"), /重复/);
  for (const patch of [{ slug: "../other" }, { date: "2026-08-31" }, { date: "2027-01-01" }, { rank: 0 }, { value: -1 }]) {
    assert.throws(() => boardPrices([{ ...item, ...patch }], "sz"));
  }
});

test("同一板块的标点变体只取一组，优先完全同名，不跨街区、分期或楼栋拼接", () => {
  const main = "南城·花园一期", other = "南城花园（一期）";
  const pairs = stats(detail, [[main, 4, 61000], [other, 1, 93000]], { district, plate });
  const tx = buildTransactions([...region, pairs], period);
  assert.equal(tx.records.size, 0);
  const variants = tx.spellings.get(keyFor(district, main));
  const selected = spellingSubset(variants, "南城花园一期");
  assert.deepEqual(selected, { name: main, value: 61000, count: 4, channels: 1, meanArea: 66, partialPlate: plate, omitted: 1 });
  assert.equal(spellingSubset(variants, other).value, 93000);
  assert.equal(spellingSubset(variants, "南城花园二期"), null);
  assert.equal(spellingSubset([variants[0], { ...variants[1], plate: "片区乙" }], main), null);
  assert.equal(spellingSubset([variants[0], { ...variants[1], deal_count: 4 }], "南城花园一期"), null);
  assert.equal(spellingSubset([variants[0], variants[0]], main), null);
});

const signature = { date: "2026-03-01", area: 80, unit: 45000, total: 360, rooms: 2 };
const block = { code: "sz", district, zone: plate, name: community, residential: true, at: "2026-12-30T21:00:00Z",
  id: "8_123456789", prices: [signature, { ...signature, unit: 50000, total: 400, date: "2026-05-01" },
    { ...signature, unit: 46000, total: 368, date: "2026-07-01" }] };

test("逐笔签约详情须有可见总价与匹配的头部，跨页面按日期、面积、单价去重", () => {
  const row = { url: "https://m.fang.com/chengjiao/sz/EX_3158678.html", code: "sz", district, plate, name: community,
    at: block.at, count: 1, price: 50000, date: "2026-10-29", rooms: 2, area: 80 };
  const html = `<title>深圳${district}区${plate}400万2室80.00平米-成交二手房-深圳房天下</title>
    深圳成交二手房 > ${district}区成交二手房 > ${plate}成交二手房
    <h1>示例花园 2室1厅 80㎡</h1> 成交总价 <b>400万</b> 单价 <b>50000元/平米</b>
    日期： 2026-10-29 来源： 市场信息 小区详情 <strong>${community}</strong> 参考均价：30000元/㎡
    小区成交记录（共1条） 4**万 2室1厅 80平米 签约时间：2026-10-29`;
  const parse = (v, sample = row) => reviewPages([sample], filename => {
    assert.equal(filename, "sz-contracts-EX_3158678.html");
    return v;
  }).out.get("contracts/sz.json")[0];
  const trade = parse(html);
  const find = (...rows) => contractBlocks(rows, "sz").get(keyFor(district, community));
  assert.equal(find(trade).value, 50000);
  assert.equal(find(trade, { ...trade, id: "EX_3158679" }).count, 1);
  const other = { ...trade, id: "EX_3158680", prices: [{ ...trade.prices[0], date: "2026-09-12" }] };
  const merged = find(trade, other);
  assert.equal(merged.count, 2);
  assert.deepEqual(merged.more, [other.id]);
  assert.ok(Market.validContract(merged, "sz"));
  assert.equal(find(trade, block).id, block.id);
  for (const more of [[], [merged.id], ["EX_3158680?z"], [other.id, "EX_3158681"], "bad"]) {
    assert.equal(Market.validContract({ ...merged, more }, "sz"), false);
  }
  for (const v of [html.replace("<b>400万", "<b>4**万"), html.replace("400万2室", "300万2室"),
    html.replace(community, "示例花园二期"), html.replace("80㎡", "88㎡"), html.replace("市场信息", "挂牌信息"),
    html.replace("50000元", "18000元")]) assert.throws(() => parse(v));
  assert.throws(() => parse(html, { ...row, area: 65 }));
});

test("跨片区只采纳各区都能逐字段印证的单笔签约，不带入同页其他交易", () => {
  const one = { ...block, zone: "乙片区", id: "EX_3158678", prices: [signature] };
  const next = { ...one, id: "EX_3158679", prices: [{ ...signature, date: "2026-08-02" }] };
  const linked = (...pages) => contractBlocks(pages, "sz").get(keyFor(district, community));
  for (const pages of [[block, one, next], [next, one, block]]) {
    const r = linked(...pages);
    assert.equal(r.id, one.id);
    assert.equal(r.count, 1);
    assert.equal(r.first, signature.date);
    assert.equal(r.last, signature.date);
    assert.equal(r.more, undefined);
    assert.ok(Market.validContract(r, "sz"));
  }
  assert.equal(linked(block, next), undefined);
  assert.equal(linked(block, one, { ...block, zone: "丙片区", id: "3_123456788", prices: block.prices.slice(1) }), undefined);
  assert.equal(linked({ ...block, prices: [{ ...signature, rooms: undefined }] }, one), undefined);
  for (const patch of [{ rooms: 3 }, { total: 360.1 }, { date: "2026-03-02" }, { area: 80.01 }, { unit: 45001 }]) {
    assert.equal(linked(block, { ...one, prices: [{ ...signature, ...patch }] }), undefined);
  }
  assert.equal(linked(block, { ...one, name: "示例花园" }), undefined);
  assert.equal(linked(block, one, { ...block, id: "3_123456789", name: "示例花园二期" }), undefined);
});

test("相同签约日期面积和单价不能掩盖户型或总价冲突", () => {
  const one = { ...block, id: "EX_3158680", prices: [signature] };
  const next = { ...one, id: "EX_3158681", prices: [block.prices[1]] };
  for (const patch of [{ rooms: 3 }, { total: 359.9 }]) {
    const bad = { ...one, id: "EX_3158682", prices: [{ ...signature, ...patch }] };
    for (const pages of [[bad, one, block], [one, block, bad]]) {
      assert.equal(contractBlocks(pages, "sz").size, 0);
      const r = contractBlocks([...pages, next], "sz").get(keyFor(district, community));
      assert.equal(r.count, 1);
      assert.equal(r.id, next.id);
    }
  }
});

test("跨分期共用的签约列表整组隔离，不能把两次抓取的差集当成分期独有成交", () => {
  const name = keyFor(district, community);
  const mixed = { ...block, id: "8_123456799", name: "示例花园二期", prices: [block.prices[0]] };
  const shifted = { ...block, id: "8_123456797", prices: [{ ...signature, date: "2026-08-09" }] };
  const trade = { ...shifted, id: "EX_3158679", prices: [{ ...signature, rooms: 2, date: "2026-09-10" }] };
  for (const pair of [[block, mixed], [mixed, block]]) {
    assert.equal(contractBlocks([...pair, shifted], "sz").size, 0);
    const results = contractBlocks([shifted, trade, ...pair], "sz");
    assert.equal(results.size, 1);
    assert.equal(results.get(name).id, trade.id);
    assert.equal(results.get(name).count, 1);
  }
});

test("同组签约只取一个网页，同名跨片区及不同分期重复的记录不分配", () => {
  const name = keyFor(district, community);
  const page = { ...block, id: "3_123456799", prices: [...block.prices, signature] };
  const t = contractBlocks([block, page], "sz").get(name);
  assert.deepEqual(t, { name: community, id: page.id, count: 3, value: 46000, meanArea: 80, singleBand: 1,
    first: "2026-03-01", last: "2026-07-01", at: "2026-12-31" });
  assert.equal(contractBlocks([block, { ...page, zone: "乙片区" }], "sz").size, 0);
  assert.equal(contractBlocks([block, { ...page, name: "示例花园" }], "sz").size, 0);
  assert.equal(contractBlocks([block, { ...page, name: "示例花园", prices: [signature] }], "sz").size, 0);
  assert.equal(contractBlocks([block], "sz", new Set([name])).size, 0);
  const disputed = { ...block, id: "3_123456780", prices: [signature, { ...signature, unit: 100000, total: 800 }] };
  const checks = new Map();
  assert.equal(contractBlocks([disputed], "sz", new Set(), checks).size, 0);
  assert.deepEqual(checks.get(name), { contract: "2026-12-31" });
  for (const records of [[block, disputed], [disputed, block]]) {
    const separate = new Map();
    assert.equal(contractBlocks(records, "sz", new Set(), separate).get(name).id, block.id);
    assert.equal(separate.size, 0);
  }
  assert.equal(contractBlocks([{ ...block, prices: [signature, signature] }], "sz").get(name).count, 1);
  assert.equal(contractBlocks([page, block], "sz").get(name).id, t.id);
  const doc = { schema: 1, code: "sz", city: "深圳", osm: "2026-12-15",
    homes: [{ name: community, sk: "深圳|南山", ids: [1], contract: t }] };
  assert.ok(Market.valid(doc, "sz", "深圳"));
  assertPublicFields(doc);
  t.prices = block.prices;
  assert.throws(() => assertPublicFields(doc), /不应发布/);
  delete t.prices;
  for (const bad of [{ count: 5 }, { count: 1 }, { at: "2026-06-01" }, { value: 798 }, { id: "8_../url" }]) {
    assert.equal(Market.validContract({ ...t, ...bad }, "sz"), false);
  }
  for (const bad of [{ total: 363 }, { date: "2026-02-29" }, { date: "2027-01-01" }, { area: 20 }, { rooms: 0 }]) {
    assert.throws(() => contractBlocks([{ ...block, prices: [{ ...signature, ...bad }] }], "sz"), /无法核对/);
  }
  assert.throws(() => contractBlocks([block], "gz"), /缺少城市/);
});

test("经纪成交和平台签约独立展示，选择单一来源并按小区去重", () => {
  const deal = { count: 2, value: 44800 }, contract = { count: 2, value: 56000 };
  const market = { deal, contract, ask: { count: 4, value: 64000 } };
  assert.equal(Market.choose(market, null, "deals", 3), null);
  assert.equal(Market.choose(market, null, "deals"), "deal");
  assert.equal(Market.choose(market), "ask");
  assert.equal(Market.choose({ contract }), "contract");
  assert.equal(Market.choose({ contract }, null, "asking"), null);
  contract.count++;
  assert.equal(Market.choose(market), "contract");
  assert.equal(Market.comparable(market).p, contract.value);
  const c = Market.coverage([{ market, priceSource: "contract" }]);
  assert.deepEqual([c.direct, c.broker, c.contracts, c.both, c.deals, c.robustDeals, c.paintedDeals], [1, 1, 1, 1, 1, 1, 1]);
  deal.count++;
  assert.equal(Market.choose(market), "deal");
  assert.equal(Market.choose(market, null, "verified"), "ask");
  assert.equal(Market.comparable(market).p, deal.value);
  assert.equal(Market.priceGap({ contract, ask: { value: 90000 } }), true);
});

test("签约栏目从已核对页面复核，忽略在售报价、推荐房源和未展示的内容", () => {
  const row = { url: "https://sz.esf.fang.com/chushou/8_123456789.htm", code: "sz",
    district, name: community, plate, at: block.at, count: 1 };
  const facts = "成交总价360万 签约时间2026-03-01 房屋信息2室1厅 成交单价45000元/㎡ 建筑面积80㎡";
  const head = `<title>深圳南山${plate}${community}二手房两室 - 房天下</title>
    <nav>深圳二手房 &gt; 南山二手房 &gt; ${plate}二手房 &gt; ${community}二手房</nav>
    <p>490万元/套</p><p>${community}小区信息</p><p>物业类型 住宅</p>`;
  const page = `${head}<h2>小区成交记录</h2><p>${facts}</p><script>${facts}</script>推荐房源 ${facts}`;
  const review = (text, r = row) => reviewPages([r], () => text).out.get("contracts/sz.json");
  assert.deepEqual(review(page), [{ ...block, prices: [signature] }]);
  assert.throws(() => review(page, { ...row, count: 2 }), /笔数/);
  assert.throws(() => review(page, { ...row, plate: "另一片区" }), /签约页面/);
  assert.throws(() => review(page.replace("360万", "250万")), /无法核对/);
  assert.throws(() => review(page.replace("物业类型 住宅", "物业类型 商业")), /签约页面/);
  assert.throws(() => review(page.replace("小区成交记录", "周边成交记录")), /签约页面/);
  assert.throws(() => review(page + "访问受限"), /无法核实/);
});

test("同室数按实标面积分组，60 和 90㎡ 正好归入下一档，保留日期与原报价", () => {
  const data = [lease(1, 4100, 59), lease(2, 5400, 60), lease(3, 7000, 80), lease(4, 7100, 89.95),
    lease(5, 9200, 90), lease(6, 3500, 42, 1)];
  const { rent, layouts } = summarizeLeases(data);
  const home = { sk: "深圳|南山", name: community, ids: [1], xfl: "1000000000001", rent, layouts };
  const doc = { schema: 1, city: "深圳", code: "sz", osm: start, homes: [home] };
  const price = i => Market.leaseFor(home, "two", "layout", i);
  const mid = price(1);
  assert.deepEqual([price(0).value, mid.count, mid.min, mid.value, mid.max, price(2).value],
    [4100, 3, 5400, 7000, 7100, 9200]);
  assert.equal(Market.layoutBand(layouts.one, 0), layouts.one);
  assert.equal(Market.layoutBand(layouts.one, 1), null);
  assert.equal(price(3), null);
  assert.equal(price(0.5), null);
  assert.equal(Market.leaseFor(home, "two", "direct", 1), rent);
  assert.equal(mid.low.area, 60);
  assert.equal(mid.high.area, 89.95);
  assert.equal(mid.high.amount, 7100);
  assert.equal(layouts.two.high.amount, 9200);
  assert.equal(mid.example.area, 80);
  assert.equal(Market.coverage([{ market: home }], "two", "layout", 0).small, 1);
  assert.equal(Market.coverage([{ market: home }], "two", "layout", 1).robustLayout, 1);
  assertPublicFields(doc);
  assert.ok(Market.valid(doc, "sz", "深圳"));
  for (const patch of [{ band: 2 }, { band: 0 }, { count: 4 }, { low: { ...mid.low, area: null } },
    { high: { ...mid.high, area: 90 } }, { high: { ...mid.high, id: mid.example.id } },
    { bands: [] }, { areas: { ...mid.areas, max: 90 } }]) {
    const bad = structuredClone(doc);
    Object.assign(bad.homes[0].layouts.two.bands[1], patch);
    assert.equal(Market.valid(bad, "sz", "深圳"), false);
  }
  const extra = structuredClone(doc);
  extra.homes[0].layouts.two.bands[1].example.privateNote = "不发布";
  assert.throws(() => assertPublicFields(extra), /不应发布/);

  const some = [null, 70, 80].map((area, i) => ({
    id: String(i + 1), source: "celine", date: "2026-12-21", at: end, rooms: 2, amount: 6000 + i * 500, area,
  }));
  const newRows = summarizeLeases(some);
  const group = newRows.layouts.two;
  assert.equal(group.count, 3);
  assert.equal(Market.layoutBand(group, 1).count, 2);
  assert.equal(Market.layoutBand(group, 1).value, 6750);
  assert.ok(Market.hasDates(Market.layoutBand(group, 1)));
  assert.equal(Market.layoutBand(group, 2), null);
  assert.equal(Market.layoutBand({ count: 1, example: { area: null } }, 0), null);
});

test("分批校验和离线校验共用同一规则，跨批重复地块、无效日期不会被缓存放行", async () => {
  const doc = { schema: 1, city: "深圳", code: "sz", osm: start,
    homes: Array.from({ length: 198 }, (_, i) => ({ name: community + i, sk: "深圳|南山", ids: [i + 1],
      contract: { name: community + i, value: 46000, meanArea: 80, count: 1,
        first: end, last: end, at: end, id: "8_123456" + i },
    })) };
  const verify = async expected => {
    assert.equal(Market.valid(doc, "sz", "深圳"), expected);
    assert.equal(await Market.validAsync(doc, "sz", "深圳"), expected);
  };
  await verify(true);
  doc.homes.at(-1).ids = [1];
  await verify(false);
  doc.homes.at(-1).ids = [199];
  await verify(true);
  doc.homes[97].contract.first = "2026-02-29";
  await verify(false);
  assert.equal(await Market.validAsync(null, "sz", "深圳"), false);
  for (const t of ["2026-02-29", "2026-13-01", null, "2026-01-01T12:00:00Z", ["2026-01-01"]]) {
    assert.equal(Market.day(t), false);
  }
  assert.ok(Market.day("2024-02-29") && Market.day("1970-01-01"));
});

test("小区跨片区重名时不导入，单独保留区域图层里的碑林区名称", () => {
  const a = { name: community, code: "sz", district, zone: "甲片区", detail: true, whole: true,
    date: "2026-12-18", amount: 6800, rooms: 2, area: 78, id: "1234567890123456", at: "2026-12-23T01:00:00Z" };
  const compute = (anjuke, excluded) => collectOffers({ code: "sz", listings: [], apartments: [], anjuke, excluded });
  assert.equal(compute([a]).size, 1);
  assert.equal(compute([a], new Set([keyFor(district, community)])).size, 0);
  assert.equal(compute([a, { ...a, zone: "乙片区", id: "1234567890123457" }]).size, 0);
  assert.equal(districtKey("碑林", "xian"), "碑林区");
  assert.equal(districtKey("碑林区", "xian"), "碑林区");
  assert.equal(districtKey("浦东", "sh"), "浦东新");
  assert.equal(districtKey("龙华区", "sz"), "龙华");
});

test("公开成交页按城市、区划、卧室数与日期核对，排除遮价、跨区、脚本和过期签约", () => {
  const home = { code: "suzhou", district: "姑苏", at: "2026-12-30T18:00:00Z" };
  const sale = { ...home, url: "https://sz.5i5j.com/solds/gusuqu/r2/" };
  const rent = { ...home, url: "https://sz.5i5j.com/leaseds/gusuqu/" };
  const title = type => `<title>成交记录-苏州姑苏${type}成交价格-苏州我爱我家官网</title>`;
  const card = (name, text, n = 2) => `<section class="record"><a>${name} ${n}室1厅1卫</a><p>${n}室1厅 &middot; 80平米 &middot; 南</p>${text}</section>`;
  const price = "成交日期：2026-11-09 240万 单价30000元/㎡";
  const purchase = title("二手房") + card("清风小区", price) + card("清风小区", price) +
    card("新风小区", price.replace("240", "**")) + card("东风小区", price.replace("30000", "29000")) +
    card("晚风小区", price, 3) + "<script>" + card("听风小区", price) + "</script>";
  const lease = title("租房") + card("清风小区", "签约日期：2026-12-31 4200元/月") +
    card("朝阳小区", "签约日期：2026-01-01 4200元/月") + card("清风小区", "签约日期：2027-01-02 4300元/月");
  const source = { "suzhou-5i5j-solds-gusuqu-r2.html": purchase, "suzhou-5i5j-leaseds-gusuqu.html": lease };
  const docs = reviewPages([sale, rent], name => source[name], new Map()).out.get("agency/suzhou.json");
  assert.deepEqual(docs.map(p => p.rows), [[["清风小区", "2026-11-09", 2, 80, 240, 30000]],
    [["清风小区", "2026-12-31", 2, 80, 4200]]]);
  assert.equal(docs[0].at, "2026-12-31");
  assert.throws(() => reviewPages([{ ...sale, code: "sz" }], () => purchase), /域名/);
  assert.throws(() => reviewPages([sale], () => purchase.replace("姑苏", "吴中")), /标题/);
  assert.throws(() => reviewPages([sale], () => lease), /标题/);
  assert.throws(() => reviewPages([sale], () => purchase + "访问频繁"), /核实/);
  assert.throws(() => reviewPages([sale], () => purchase.replaceAll("240万", "**万")), /完整成交/);
  assert.equal(Market.agencyLink({}, docs[0]), "");
});

test("旧区归属与板块简称限于核过的城市，跨平台旧区同名仍要排除商圈冲突", () => {
  for (const old of ["沧浪", "金阊区", "平江"]) assert.equal(districtKey(old, "suzhou"), "姑苏");
  for (const old of ["大港", "汉沽", "塘沽区"]) assert.equal(districtKey(old, "tj"), "滨海新");
  assert.equal(districtKey("平江县", "suzhou"), "平江县");
  assert.equal(districtKey("塘沽", "sh"), "塘沽");
  assert.equal(districtKey("布吉", "sz"), "布吉");
  const { portalDistrict } = require("../scripts/lib/home-samples");
  assert.equal(portalDistrict("sz", "布吉", "木棉湾"), "龙岗");
  assert.equal(portalDistrict("sz", "布吉", "罗湖"), "布吉");
  assert.equal(portalDistrict("suzhou", "高新区", "狮山"), "虎丘");
  assert.equal(portalDistrict("cd", "高新区", "狮山"), "高新区");
  assert.equal(portalDistrict("cd", "龙泉", "龙泉驿"), "龙泉驿");
  assert.equal(portalDistrict("nanjing", "雨花", "板桥"), "雨花台");
  assert.equal(portalDistrict("cs", "雨花", "板桥"), "雨花");
  const card = { code: "suzhou", district: "金阊", zone: "留园", name: "小区示例",
    rooms: 3, id: "2507558971235340", date: "2026-12-10", at: "2026-12-11T11:00:00Z", amount: 3500, area: 100,
    detail: true, whole: true };
  const options = { code: card.code, listings: [], apartments: [], anjuke: [card] };
  const key = keyFor("姑苏", card.name);
  assert.equal(collectOffers(options).get(key).rent.value, 35);
  const conflict = { ...card, district: "姑苏", zone: "彩香", id: "89755863254111" };
  assert.equal(collectOffers({ ...options, wuba: [conflict] }).has(key), false);
});

test("成交异常的小区整组留待核对，保留独立的租约，不按区级均价替换异常价格", () => {
  const { reviewAgencySales } = require("../scripts/lib/agency-pages");
  const row = (name, unit) => [name, "2026-11-03", 2, 100, unit / 100, unit];
  const page = { code: "bj", district: "朝阳", rows: [row("争议园", 8000), row("争议园", 48000),
    row("甲花园", 45000), row("乙花园", 49000), row("丙花园", 26000)] };
  const lease = { ...page, rent: true, rows: [["争议园", "2026-11-05", 2, 100, 5000]] };
  const { held, approved, areaReview } = reviewAgencySales([page, lease], new Map([["北京|朝阳", 71000]]));
  assert.equal(held.size, 1);
  assert.deepEqual(approved[0].rows, page.rows.slice(2));
  assert.deepEqual(approved[1], lease);
  assert.deepEqual(areaReview, [{ ...page, rows: page.rows.slice(0, 2) }]);
  const checks = new Map();
  const original = { ...areaReview[0], at: "2026-11-05", option: "", slug: "chaoyangqu", rent: false };
  assert.equal(agencyRecords([original], "bj", new Set(), checks, true).size, 0);
  assert.deepEqual(checks.get("朝阳|争议园"), { ijArea: "2026-11-05" });
  checks.clear();
  assert.equal(agencyRecords([original], "bj", new Set(), checks).size, 0);
  assert.deepEqual(checks.get("朝阳|争议园"), { ijSale: "2026-11-05" });
  checks.clear();
  agencyRecords([original], "bj", new Set(["朝阳|争议园"]), checks, true);
  assert.equal(checks.size, 0);
});

test("同日同面积同总价的室数冲突只冻结该笔，重复页面不能恢复它或抹掉独立租约", () => {
  const base = { code: "wuxi", district: "惠山", at: end, slug: "huishanqu", option: "", rent: false };
  const a = [community, "2026-04-11", 4, 99.58, 157, 15766];
  const b = [community, "2026-04-11", 3, 99.58, 157, 15766];
  const c = [community, "2026-04-13", 3, 100, 158, 15800];
  const lease = { ...base, rent: true, rows: [[community, "2026-11-01", 3, 100, 3000]] };
  for (const rows of [[a, b, a, c], [b, b, c, a], [c, b, a, b]]) {
    const result = agencyRecords([{ ...base, rows }, lease], "wuxi").get(keyFor(base.district, community));
    assert.equal(result.ijSale.count, 1);
    assert.equal(result.ijSale.value, 15800);
    assert.equal(result.ijRents[0].value, 3000);
  }
  assert.equal(agencyRecords([{ ...base, rows: [a, b] }], "wuxi").size, 0);
});

test("我爱我家成交按区、日期、总价和面积核验并跨页去重，苏州域名不会错认成深圳", () => {
  const district = "姑苏";
  const source = { code: "suzhou", slug: "gusuqu", district, at: end, option: "a3r2", rent: false };
  const a = [community, "2026-10-01", 2, 80, 240, 30000];
  const b = [community, "2026-11-02", 2, 80, 256, 32000];
  const c = [community, end, 2, 80, 248, 31000];
  const first = { ...source, rows: [a, b] };
  const next = { ...source, option: "r2n3", rows: [b, c] };
  const key = keyFor(district, community);
  const result = agencyRecords([first, next], "suzhou").get(key);
  const q = result.ijSale;
  assert.deepEqual([q.value, q.count, q.first, q.last], [31000, 3, a[1], end]);
  const h = { sk: "苏州|姑苏", ids: [17], name: community, ...result };
  assert.equal(Market.agencyLink({ ...h, code: "suzhou" }, q), "https://sz.5i5j.com/solds/gusuqu/r2n3/");
  assert.equal(Market.agencyLink({ ...h, code: "sz" }, q), "");
  assert.equal(Market.choose({ ...h, contract: { count: 2 } }, 26000, "observed3"), "ijSale");
  assert.equal(Market.choose({ ...h, contract: { count: 3 } }, 26000, "observed3"), "contract");
  assert.equal(Market.isDeal("ijSale"), true);
  const doc = { schema: 1, city: "苏州", code: "suzhou", osm: end, homes: [h] };
  assert.ok(Market.valid(doc, doc.code, doc.city));
  assertPublicFields(doc);
  for (const patch of [{ option: "../" }, { slug: "xiangchengqu" }, { first: "2025-10-10" }, { rooms: 2 }, { last: "2027-01-01" }]) {
    assert.equal(Market.validAgency({ ...q, ...patch }, doc.code, district), false);
  }
  assert.throws(() => agencyRecords([{ ...first, rows: [[...a.slice(0, 5), 9900]] }], "suzhou"), /总价/);
  assert.throws(() => agencyRecords([{ ...first, option: "r3" }], "suzhou"), /室数/);
  assert.throws(() => agencyRecords([first, first], "suzhou"), /快照/);
  assert.throws(() => agencyRecords([first], "sz"), /区划/);
  assert.equal(agencyRecords([first], "suzhou", new Set([key])).size, 0);
  assert.equal(agencyRecords([{ ...first, rows: [[community, "2025-01-01", 2, 80, 240, 30000]] }], doc.code).size, 0);
});

test("未区分租法的签约月租按室数另列，不进入整租、估租和按户型筛选", () => {
  const a = [community, "2026-09-22", 2, 76, 4000], b = [community, end, 2, 80, 4300];
  const page = { code: "sh", district: "浦东新", slug: "pudongxinqu", option: "", at: end, rent: true,
    rows: [b, a, b, [community, end, 1, 48, 3200], [community, "2026-05-01", 3, 102, 5000]] };
  const data = agencyRecords([page], "sh").get(keyFor("浦东", community, "sh"));
  const h = { code: "sh", sk: "上海|浦东新", name: community, ids: [21], ...data };
  const doc = { schema: 1, city: "上海", code: "sh", osm: end, homes: [h] };
  assert.ok(Market.valid(doc, doc.code, doc.city));
  assert.deepEqual(h.ijRents.map(t => [t.rooms, t.count, t.value]), [[1, 1, 3200], [2, 2, 4150]]);
  assert.equal(Market.agencyLink(h, h.ijRents[1]), "https://sh.5i5j.com/leaseds/pudongxinqu/");
  assert.equal(Market.leaseFor(h, "two"), null);
  assert.equal(Market.choose(h, 0, "observed"), null);
  assert.equal(Market.comparable(h), null);
  assert.equal(evidenceTotals([h]).leases, 0);
  assert.equal(evidenceTotals([h]).signed, 1);
  assert.equal(Market.canLocate(h), false);
  assert.equal(Market.needsCenter(h), true);
  h.center = [12147000, 3121000];
  assert.match(exampleView([h], "signed"), /signed=1/);
  assert.equal(exampleView([h], "rent"), "");
  assert.equal(exampleView([h], "sale"), "");
  assert.equal(exampleView([{ ...h, ids: [21, 22] }], "signed"), "");
  delete h.code;
  assertPublicFields(doc);
  h.ijRents.reverse();
  assert.equal(Market.valid(doc, "sh", "上海"), false);
  h.ijRents[0].phone = "不应出现此字段";
  assert.throws(() => assertPublicFields(doc), /不应发布/);
});

test("全城样本分开计成交与挂牌，只在买卖合计和 ≥3 条时做并集", () => {
  const a = { ids: [1], name: community, center: [11640000, 3990000], ijSale: { count: 2 }, ask: { count: 2 } };
  const b = { ids: [2], name: "示例花园二期", center: [11640800, 3990000], contract: { count: 3 }, rent: { count: 3 } };
  const c = { ids: [3, 4], name: "示例花园三期", ask: { count: 1 }, trend: {} };
  const rows = [a, b, c, { board: {}, guide: {} }];
  assert.deepEqual(evidenceTotals(rows), { deals: 2, listings: 2, observed: 3, robust: 1, leases: 1, dated: 0, shared: 0, signed: 0, paired: 0, paired3: 0 });
  assert.match(exampleView(rows, false), /^\?metric=resale&evidence=observed&lng=116/);
  assert.equal(exampleView(rows, true), "");
});

test("成交面积按未取整的逐笔面积划分，不推断均值或借用其他档笔数", () => {
  const { withSaleBands } = require("../scripts/lib/sale-bands");
  const rows = [59.99, 60, 89.99, 90, 110, 140].map((area, i) => ({
    area, value: 40000 + i * 1000, date: "2026-12-0" + (i + 1),
  }));
  const record = { count: rows.length, value: 42500, name: community, at: end, zone: "蛇口",
    slug: "shekou", page: 1, meanArea: 91.7, first: rows[0].date, last: rows.at(-1).date };
  const centanet = withSaleBands(record, rows, () => ({ slug: "shekou", page: 1 }));
  const h = { sk: "深圳|南山", name: community, ids: [1], centanet };
  const doc = { schema: 1, city: "深圳", code: "sz", osm: end, homes: [h] };
  assert.ok(Market.valid(doc, "sz", "深圳"));
  assertPublicFields(doc);
  assert.deepEqual(centanet.bands.map(g => g.count), [1, 2, 1, 1, 1]);
  assert.equal(Market.forSaleBand(h, -1), h);
  assert.equal(Market.forSaleBand({ centanet: record }, 2).centanet, undefined);
  const sliced = Market.forSaleBand(h, 1);
  assert.equal(sliced.centanet.value, 41500);
  assert.equal(sliced.centanet.last, rows[2].date);
  assert.equal(sliced.centanet.first, rows[1].date);
  assert.equal(Market.choose(sliced, 41000, "deals", 3), null);
  assert.equal(Market.choose(h, null, "deals", 3), "centanet");
  for (const change of [{ band: 2 }, { meanArea: 99 }, { page: -1 }, { first: "2026-10-02" }, { count: 3 }]) {
    const bad = structuredClone(doc);
    Object.assign(bad.homes[0].centanet.bands[1], change);
    assert.equal(Market.valid(bad, "sz", "深圳"), false);
  }
  const extra = structuredClone(doc);
  extra.homes[0].centanet.bands[0].contact = "不发布";
  assert.throws(() => assertPublicFields(extra), /字段/);
});

test("单一面积组也能核对，组价与全体冲突时只保留全体", () => {
  const source = stats("district,community,area_band", [[community, 4]], { district });
  source.rows[0].area_band = "60–90㎡";
  const get = () => buildTransactions([...region, full, source], period).records.get("南山|示例花园1期");
  const deal = get();
  assert.equal(deal.bands.length, 1);
  assert.equal(Market.forSaleBand({ deal }, 1).deal.count, 4);
  assert.equal(Market.forSaleBand({ deal }, 2).deal, undefined);
  source.rows[0].median_unit_price = 45600;
  assert.equal(get().bands, undefined);
});

test("来源中位数和挂牌内部的价差分别核对，整租按当前口径提示", () => {
  const ask = { value: 25000, count: 3, min: 20000, max: 30000 };
  assert.equal(Market.spread({ ask }), null);
  assert.equal(Market.wideSpread({ ask }).kind, "ask");
  assert.equal(Market.wideSpread({ ask }, 47000).high, "平台参考");
  assert.equal(Market.quoteSpread({ ...ask, count: 1 }, "ask"), null);
  assert.equal(Market.quoteSpread({ ...ask, max: 29999 }, "ask"), null);
  assert.equal(Market.quoteSpread(ask, "layout").high, "最高同室数月租");
  assert.equal(Market.quoteSpread(ask, "rent").high, "最高整租单价");
});

test("扩展城市的签约页需要同时匹配网站代号、区名、栏目和地图区划", () => {
  for (const [code, host, city, district, label, slug] of [
    ["tj", "tj", "天津", "南开", "南开", "nankaiqu"],
    ["tj", "tj", "天津", "滨海新", "滨海新区", "binhaixinqu"],
    ["wuxi", "wx", "无锡", "新吴", "新吴", "xinwuqu"],
    ["taiyuan", "ty", "太原", "万柏林区", "万柏林", "wanbailinqu"],
  ]) {
    const url = `https://${host}.5i5j.com/solds/${slug}/`;
    const doc = { code, district, url, at: "2026-12-28T12:20:00Z" };
    const html = `<title>成交-${city}${label}二手房成交价格-${city}我爱我家官网</title>
      清风家园 2室 1厅 1卫 2室1厅 · 80平米 · 南 成交日期：2026-11-09 136万 单价 17000元/㎡`;
    const pages = reviewPages([doc], () => html, new Map()).out.get("agency/" + code + ".json");
    const values = agencyRecords(pages, code).get(keyFor(label, "清风家园", code));
    assert.equal(values.ijSale.value, 17000);
    assert.equal(Market.agencyLink({ code, sk: city + "|" + district }, values.ijSale), url);
    assert.equal(Market.agencyLink({ code, sk: city + "|其他区" }, values.ijSale), "");
    assert.throws(() => reviewPages([doc], () => html.replace(label + "二手房", "其他区二手房"), new Map()));
  }
});

test("太原的街道前缀逐个绑定地块，重名、真实同名地块和分期冲突都不借价", () => {
  const city = "taiyuan";
  const entry = { code: city, name: "住宅苑一期", street: "滨河路", district: "晋源",
    id: 921, source: "滨河路住宅苑一期", evidence: ["https://example.org/project"] };
  const key = n => keyFor(entry.district, n, city);
  const addresses = agencyAddresses(city, new Set(), [entry]);
  const price = { ijSale: { name: entry.source, value: 10000 }, ijRents: [{ name: entry.source, rooms: 2 }] };
  const market = { addresses, agency: new Map([[key(entry.source), price]]),
    records: new Map(), offers: new Map(), guides: new Map() };
  const point = (name, id) => ({ x: 1, y: 5, lat: 37, row: [1, 5, name, id] });
  const group = (name, id) => ({ sk: "太原|晋源", norm: normalizeCommName(name), points: [point(name, id)] });
  const main = group(entry.name, entry.id);
  assert.equal(linkMarket([main], 111, market)[0].ijSale, price.ijSale);
  assert.equal(linkMarket([group(entry.name, 77)], 111, market).length, 0);
  assert.equal(linkMarket([group("住宅苑二期", 921)], 111, market).length, 0);
  assert.equal(linkMarket([group("住宅苑1期", 921)], 111, market).length, 0);
  assert.equal(linkMarket([main, group(entry.source, 77)], 111, market)[0].name, entry.source);
  assert.equal(linkMarket([main, group(entry.source, 77)], 111, market).length, 1);
  assert.equal(agencyAddresses(city, new Set([key(entry.name)]), [entry]).size, 0);
  assert.equal(agencyAddresses("sh", new Set(), [entry]).size, 0);
  assert.throws(() => agencyAddresses(city, new Set(), [entry, entry]), /编号/);
  assert.throws(() => agencyAddresses(city, new Set(), [{ ...entry, source: "滨河路住宅苑二期" }]), /编号/);
  assert.throws(() => agencyAddresses(city, new Set(), [{ ...entry, evidence: [] }]), /依据/);
  price.ijRents[0].name = "滨河路住宅苑二期";
  assert.equal(linkMarket([main], 111, market).length, 0);
});

test("经纪年度统计不能伪装成季度成交，独立窗口可有不同的最后一日", () => {
  const deal = { name: community, count: 4, value: 63000, channels: 2, meanArea: 88 };
  const period = { start: "2026-01-01", end: "2026-12-30", last: "2026-12-21" };
  const qPeriod = { start: "2026-10-01", end: "2026-12-31", last: "2026-12-26" };
  const home = { name: community, sk: "深圳|南山", ids: [233], deal };
  const base = { schema: 1, osm: "2026-12-29", city: "深圳", code: "sz", period };
  assert.equal(Market.forSaleQuarter({ ...home, period }).deal, undefined);
  const qDeal = { ...deal, count: 2, value: 61000 };
  const doc = { ...base, qPeriod, homes: [{ ...home, qDeal }] };
  assertPublicFields(doc);
  assert.ok(Market.valid(doc, "sz", "深圳"));
  const filtered = Market.forSaleQuarter({ ...doc.homes[0], period, qPeriod });
  assert.equal(filtered.deal.value, 61000);
  assert.equal(filtered.period.last, "2026-12-26");
  assert.equal(Market.forSaleBand(filtered, 1).deal, undefined);
  assert.equal(Market.choose(filtered, null, "deals3"), null);
  assert.equal(home.deal.value, 63000);
  for (const changed of [undefined, period, { ...qPeriod, last: "2027-01-01" }, { ...qPeriod, start: "2026-10-02" }]) {
    assert.equal(Market.valid({ ...doc, qPeriod: changed }, "sz", "深圳"), false);
  }
  assert.equal(Market.inWindow("2027-01-02", "2027-01-01", 30), false);
  assert.equal(Market.inWindow("2026-12-02", "2027-01-01", 30), true);
  assert.equal(Market.inWindow("2026-12-01", "2027-01-01", 30), false);
});

test("季度只按声明的区域发布，不以缺页缩小范围或跳过未对平的有名片区", () => {
  const add = (doc, part = plate) => {
    const r = structuredClone(doc);
    const row = { ...r.rows[0], district: "福田" };
    if (row.plate) row.plate = part;
    r.rows.push(row);
    r.total_groups++;
    return r;
  };
  const pages = [add(region[0]), add(region[1]), full];
  assert.throws(() => reviewedQuarter(pages, period), /不足/);
  assert.throws(() => reviewedQuarter(pages, period, ["南山", "福田"]), /仍有片区/);
  for (const list of [[], ["南山", "南山"], ["南山区"], null]) {
    assert.throws(() => reviewedQuarter(pages, period, list), /区名/);
  }
  const q = reviewedQuarter(pages, period, ["南山"]);
  assert.equal(q.checked, 5);
  assert.equal(q.total, 5);
  assert.deepEqual(q.period.districts, ["南山"]);
  const other = structuredClone(full);
  other.filters.district = "福田";
  other.rows.forEach(t => { t.district = "福田"; });
  const both = pages.concat(other);
  assert.equal(reviewedQuarter(both, period).records.size, 4);
  const selected = reviewedQuarter(both, period, ["福田"]);
  assert.deepEqual([...selected.records.keys()], ["福田|示例花园1期", "福田|公寓2期"]);
  const missing = [add(region[0]), add(region[1], "未知片区"), full];
  assert.throws(() => reviewedQuarter(missing, period, ["南山", "福田"]), /不足/);
});

test("汇总服务限流时保留安全的等待提示，不复述响应内容", () => {
  const message = value => httpFailure({ status: 429, headers: new Headers({ "Retry-After": value }) }).message;
  assert.match(message("120"), /HTTP 429，至少等待 120 秒/);
  assert.match(message("Sat, 02 Jan 2027 12:00:00 GMT"), /2027-01-02T12:00:00/);
  assert.doesNotMatch(message("bad-value"), /bad-value/);
  assert.match(httpFailure({ status: 502 }).message, /停止本轮，不自动重试/);
});

test("配租公告的发布部门、金额、口径和原名必须可核对，空缺的费用保持为空", () => {
  const { allocationNotices } = require("../scripts/lib/allocation-notices");
  const all = allocationNotices();
  const byName = name => all.find(item => item.name === name);
  const plan = byName("创智云城4栋AB座");
  assert.equal(plan.allocation.fee, null);
  assert.equal(plan.allocation.rate, 48.6);
  assert.equal(plan.program.date, "2026-11-21");
  for (const h of all) {
    assert.equal(h.center, undefined);
    assert.equal(h.ids, undefined);
    assert.equal(Market.choose(h, null), null);
    assert.equal(Market.leaseFor(h, "two"), null);
    assert.equal(Market.comparable(h), null);
    assert.equal(Market.needsCenter(h), false);
  }
  const batch = require("../scripts/lib/allocation-notices.json")[0];
  const apply = (change = {}) => allocationNotices([{ ...batch, ...change }], []);
  const invalid = patch => assert.throws(() => apply(patch), /项目|来源|费用|公告/);
  invalid({ date: "2026-11-31" });
  invalid({ url: batch.url.replace(".gov.cn/", ".gov.cn.example.org/") });
  invalid({ agency: "其他机构" });
  invalid({ rows: [batch.rows[0], batch.rows[0]] });
  const [district, name, rate, fee, note] = batch.rows[0];
  invalid({ rows: [[district, name, 0, fee, note]] });
  invalid({ rows: [[district, name, rate, -1, note]] });
  assert.throws(() => allocationNotices([batch], [{ name, sk: "深圳|" + district, program: {} }]), /冲突/);
});
