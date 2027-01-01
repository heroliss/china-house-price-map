const { test } = require("node:test");
const assert = require("node:assert/strict");
const math = require("../src/atlas_math");
const osm = require("../src/osm_geometry");
const lines = require("../src/osm_lines");
const { applyBoardPage, parseBoardPage } = require("../scripts/lib/community-snapshot");
const { publishBoards, communityNameIndex } = require("../scripts/lib/board-publication");
const { namesByDistrict } = require("../scripts/lib/home-anchors");

test("稳定度相对固定锚点，重复绘制不漂移，关闭、换指标、换量级或远移即重算", () => {
  const first = [100, 200, 350, 400, 500, 540, 680];
  const next = first.map(n => n * 1.7);
  const start = { cx: 0, cy: 0, w: 100, h: 60 };
  const anchor = math.stableStops(null, start, "resale", first, 60).anchor;
  const stops = (cx, s, signature = "resale", changes = {}) =>
    math.stableStops(anchor, { ...start, cx, ...changes }, signature, next, s);
  assert.equal(stops(1, 0).anchor, null);
  assert.deepEqual(stops(1, 0).stops, next);
  assert.equal(stops(38, 60).stops, first);
  assert.equal(stops(0, 60).stops, next); // stationary first-load refinement
  assert.equal(stops(38, 60, "rent").stops, next);
  assert.equal(stops(38, 60, "resale", { w: 50, h: 30 }).stops, next);
  assert.equal(stops(0, 60, "resale", { cy: 23 }).stops, first);
  assert.equal(stops(69, 100).stops, first);
  const middle = stops(69, 60);
  assert.ok(middle.blend > 0 && middle.blend < 1);
  assert.ok(middle.stops.every((x, i) => x > first[i] && x < next[i] && (!i || x > middle.stops[i-1])));
  assert.deepEqual(stops(69, 60), middle);
  assert.equal(stops(110, 60).stops, next);
  assert.notEqual(stops(210, 100).anchor, anchor);
  assert.deepEqual(math.readScaleStops(first.join(","), "元/㎡"), first);
  for (const raw of ["", "0,1,2,3,4,5,6", "9,8,7,6,5,4,3", "1,2,2,3,4,5,6", "1e6,2,3,4,5,6,7", "1,2,3,4,5,6,9999999"]) {
    assert.equal(math.readScaleStops(raw, "元/㎡"), null);
  }
});

test("多面地块保留孔洞与独立外环，负编号和同号道路互不混用，坏环整条拒绝", () => {
  const a = [11400000, 2200000, 1000, 0, 0, 1000, -1000, 0];
  const b = [11400200, 2200200, 100, 0, 0, 100, -100, 0];
  const c = [11402000, 2200300, 200, 0, 0, 200, -200, 0];
  const row = [-38, "示例小区", 11400100, 2200100, a, b, c];
  const coord = (x, y) => [x, y];
  const value = osm.decodeArea(row, true, coord);
  assert.deepEqual(value.center, [114.001, 22.001]);
  const shape = osm.projectArea(value, (x, y) => ({ x, y }));
  assert.equal(shape._d.match(/Z/g).length, 3);
  assert.equal(shape._bbox.maxX, 114.022);
  assert.match(osm.sourceUrl(shape.osmId), /relation\/38$/);
  assert.match(osm.sourceUrl(38), /way\/38$/);
  assert.equal(osm.sourceUrl("w2?url=a"), "");
  for (const invalid of [[0, 0, 1, 1, 1, 1], [0, 1, 2], [18100000, 0, 1, 1, 3, 4]]) {
    assert.equal(osm.decodeArea([...row, invalid], true, coord), null);
  }
  assert.equal(osm.decodeArea([38, "旧快照", ...a], false, coord, pts => pts[0]).rings.length, 1);
  assert.ok(!osm.validIndex({ schema: 2, nameGroups: 20, tiles: [] }));
  assert.deepEqual(osm.tiles([[11000000, 0, 11399000, 2300000], [11400000, 2200000, 11490000, 2300000]], 114, 22, .02, .02), [1, 0]);
});

test("距离取线段上的最近点，按类别去重，跨出阈值和损坏的几何不出现", () => {
  const rail = [1, "tracks", "示例线", [11398000, 2200100, 4000, 0]];
  const other = [2, "urbanRail", "另一线", [11398000, 2200200, 4000, 0]];
  const coast = [3, "coast", "", [11399000, 2199950, 2000, 0]];
  const out = lines.nearest([{ lines: [other, rail, coast] }], 114, 22, 300);
  assert.equal(out.length, 2);
  assert.equal(out[0].family, "coast");
  assert.equal(out[1].ref, "w1");
  assert.ok(Math.abs(out[1].distance - 111.195) < .01);
  assert.ok(Math.abs(out[1].lon - 114) < .00001);
  assert.equal(lines.nearest([{ lines: [rail] }], 114, 22, 100).length, 0);
  assert.equal(lines.bounds([1, "tracks", "坏线", [11398000, 2200100, 0, 0]]), null);
  assert.equal(lines.bounds([1, "unknown", "", rail[3]]), null);
});


test("榜单归属和跨年月份校验，单独更新板块参考价不能刷新小区日期", () => {
  const task = { city: "深圳", district: "南山", name: "蛇口", code: "sz" };
  const html = '<title>深圳南山房价</title><div class="select"><span>南山区/蛇口</span></div>' +
    '<div class="data-num price"><i>51,500</i>元/平</div><p>12月参考均价</p>';
  const at = "2026-01-01T01:30:00.000Z";
  const result = parseBoardPage(html, task, at);
  assert.deepEqual(result, { items: [], reference: { p: 51500, period: "2025-12" } });
  assert.equal(parseBoardPage(html.replace("深圳", "北京"), task, at), null);
  assert.equal(parseBoardPage(html, { ...task, district: "龙华" }, at), null);
  assert.equal(parseBoardPage(html, task, "2026-03-08").reference, undefined);
  const { parseDistrictPage } = require("../scripts/lib/community-snapshot");
  const area = '<title>南山房价_深圳南山房价走势_南山二手房价格</title><div class="select"><span>南山</span></div>' +
    '<div class="cfj-nav-conbox esf"><h3>二手房房价走势</h3>';
  const fresh = '<div class="cfj-nav-conbox new"><div class="data-num price"><i>98000</i>元/平</div><p>1月参考均价</p>';
  const districtTask = { ...task, slug: "sz_list_2" };
  assert.deepEqual(parseDistrictPage(area + fresh, districtTask, at), { items: [], reference: undefined });
  assert.equal(parseDistrictPage(area + fresh, { ...districtTask, district: "南山西" }, at), null);
  const sale = '<div class="data-num price"><i>79000</i>元/平</div><p>1月参考均价 <span>5%</span></p>';
  assert.equal(parseDistrictPage(area + sale + fresh, districtTask, at).reference.p, 79000);
  const slug = "sz_list_2_3";
  const shard = { code: "sz", plates: { [slug]: [{ id: "3", p: 58000 }] }, updatedAt: "2025-11-15" };
  assert.ok(applyBoardPage(shard, slug, result, at));
  assert.equal(shard.dates[slug], "2025-11-15");
  assert.equal(shard.references[slug].at, at);
  assert.equal(applyBoardPage(shard, slug, result, "2025-12-20"), false);
  assert.equal(applyBoardPage(shard, slug, { reference: { p: 302000, period: "2026-01" }, items: [] }, "2026-01-03"), false);
  assert.ok(applyBoardPage(shard, slug, { items: [{ id: "3", p: 220000 }] }, "2026-01-05"));
  assert.equal(shard.plates[slug][0].review, true);
});

test("同一小区只保留最近的记录，待复核的价格不从旧榜单或详情复活", () => {
  const slug = "sz_list_3_2";
  const d = { city: "深圳", code: "sz", du: "sz_list_3", plates: [{ u: slug, n: "蛇口", p: 50000, rp: 46000 }] };
  const market = { platesByDistrict: { "深圳|南山": d } };
  const make = (id, n, p) => ({ c: "sz", id, n, p });
  const shard = { city: "深圳", code: "sz", updatedAt: "2026-02-11",
    plates: { [slug]: [make("42", "花园", 54000), make("49", "待复核", 5000)],
      sz_list_pinggu: [make("42", "旧名", 44000), make("49", "另一名字", 41900)] },
    details: { "49": { price: 5000 } }, dates: { [slug]: "2026-02-11", sz_list_pinggu: "2026-01-01" },
    references: { [slug]: { p: 51000, period: "2026-02", at: "2026-02-11" } } };
  const out = publishBoards(market, [shard]);
  assert.equal(out.samples, 1);
  assert.equal(out.held, 1);
  assert.equal(out.duplicates, 2);
  assert.equal(shard.details["49"], undefined);
  assert.equal(d.plates[0].p, 51000);
  assert.deepEqual(communityNameIndex([shard]), { sz: "花园" });
  const before = structuredClone(shard);
  assert.equal(publishBoards(market, [shard]).held, 1);
  assert.deepEqual(shard, before);
  assert.equal(namesByDistrict(market, [shard]).get("深圳|南山").get("花园").size, 1);
  d.cityScope = true;
  assert.equal(namesByDistrict(market, [shard]).size, 0);
  shard.references[slug].period = "2025-12";
  assert.throws(() => publishBoards(market, [shard]), /回退/);
});

test("小区重名、板块离群中心、两公里样本半径和单一高价的影响上限", () => {
  const { homeAnchor } = require("../src/community_math");
  const here = { x: 0, y: 0, lat: 0 }, near = { ...here, x: .1 }, far = { ...here, y: 2 };
  assert.equal(homeAnchor([here, far], 111.32), null);
  assert.equal(homeAnchor([here], 111.32, true), null);
  assert.ok(homeAnchor([here, near, far], 111.32, true));
  const evidence = {};
  const estimate = math.estimatePrice(10000, here, [{ ...near, p: 900000 }, { ...far, p: 7000 }], 1, [], evidence);
  assert.equal(evidence.samples, 1);
  assert.equal(evidence.nearest, 100);
  assert.ok(estimate > 10000 && estimate < 12500);
  assert.equal(math.estimatePrice(10000, here, [{ ...far, p: 30000 }], 1), 10000);
  assert.equal(math.estimatePrice(null, here, [], 1), null);
});

test("区县目录只从二手区补充板块，刷新保留已核对的原价和日期", () => {
  const { directoryEntry } = require("../scripts/update-street-plates");
  const at = "2026-02-01T01:30:00.000Z";
  const header = '<title>南山房价_深圳南山房价走势_南山二手房价格</title><div class="select"><span>南山</span></div>';
  const panel = '<div class="cfj-nav-conbox esf"><h3>二手房房价走势</h3>' +
    '<div class="data-num price"><i>79000</i>元/平</div><p>1月参考均价</p>';
  const row = (n, k) => `<li><a href="https://m.fang.com/fangjia/sz_list_3_${k}/"><h3>${n}</h3><div class="price"><span>60600</span>元/㎡</div></a></li>`;
  const fresh = '<div class="cfj-nav-conbox new"><h3>新房房价走势</h3>' + row("后海", 13);
  const item = { dn: "南山区", du: "sz_list_3" };
  const first = directoryEntry(header + panel + row("蛇口", 4) + fresh, "深圳", "sz", item, at);
  assert.equal(first.entry.ranking, true);
  assert.equal(first.entry.plates.length, 1);
  assert.equal(first.result.reference.p, 79000);
  const prior = { ...first.entry, reference: { p: 80300, at: "2026-01-25", period: "2026-01" } };
  prior.plates[0].p = 87000;
  const html = header + panel + row("蛇口", 4) + row("西丽", 5) + fresh;
  const again = directoryEntry(html, "深圳", "sz", item, at, prior);
  assert.deepEqual(again.entry.plates.map(p => p.p), [87000, 60600]);
  assert.deepEqual(again.entry.reference, prior.reference);
  assert.equal(directoryEntry(html, "北京", "sz", item, at, prior), null);
  assert.equal(directoryEntry(header + fresh, "深圳", "sz", item, at, prior), null);
  const empty = directoryEntry(header + panel + fresh, "深圳", "sz", item, at);
  assert.deepEqual(empty.entry.plates, []);
  assert.equal(empty.entry.ranking, true);
});

test("同日优先板块，区县榜不能解除同日复核，跨北京自然日可采用新榜单", () => {
  const slug = "sz_list_3_4", du = "sz_list_3", at = "2026-02-05T15:55:00.000Z";
  const d = { city: "深圳", code: "sz", district: "南山", du, ranking: true, plates: [{ u: slug, n: "蛇口", p: 72000 }] };
  const record = { c: "sz", id: "2222", p: 61000, n: "花园" };
  const blocked = { ...record, id: "3333", n: "苑" };
  const market = { platesByDistrict: { "深圳|南山": d } };
  const shard = { city: "深圳", code: "sz", dates: { [slug]: "2026-02-04T20:05:00.000Z", [du]: at },
    plates: { [slug]: [record], [du]: [{ ...record, p: 64000 }, blocked] }, held: { [slug]: ["3333"] },
    references: { [du]: { period: "2026-02", p: 58000, at } }, updatedAt: at };
  const r = publishBoards(market, [shard]);
  assert.equal(r.held, 1);
  assert.equal(r.samples, 1);
  assert.deepEqual(shard.plates[slug], [record]);
  assert.equal(d.reference.p, 58000);
  const next = "2026-02-05T16:01:00.000Z";
  assert.ok(applyBoardPage(shard, du, { items: [blocked, { ...record, p: 64000 }] }, next));
  assert.equal(publishBoards(market, [shard]).held, 0);
  assert.equal(shard.plates[du].length, 2);
  assert.equal(shard.plates[slug], undefined);
});

test("视野分片优先于边缘预取，最近五处可按类型和名称去重", () => {
  const { closestFacilities } = require("../src/micro_geo");
  const rows = [["车站", 500], ["商场", 100], ["中心", 200], ["车站", 1], ["异地", 203],
    ["学校", 501], ["超市", 400], ["公园", 210], ["公园", 412]].map(([name, m]) => ({ name, kind: "place", m }));
  rows.push({ name: "中心", kind: "park", m: 299 });
  assert.deepEqual(closestFacilities(rows, () => true, p => p.m, p => p.name).nearest.map(t => t.distance), [1, 100, 200, 203, 210]);
  const result = closestFacilities(rows, k => k === "place", p => p.m, p => p.name, 7);
  assert.deepEqual(result.nearest.map(t => t.distance), [1, 100, 200, 203, 210, 400, 501]);
  assert.equal(result.count, 9);
  const points = [
    { kind: "exit", m: 260 }, { kind: "bus", m: 60 }, { kind: "subway", m: 260 },
    { kind: "exit", m: 180 }, { kind: "bus", m: 45 }, { kind: "market", m: 340 },
    { kind: "mall", m: 190 }, { kind: "subway", m: NaN }, { kind: "mall", m: 500 },
  ];
  const types = closestFacilities(points, () => true, p => p.m, null, 5, p => p.kind);
  assert.deepEqual(types.nearest.map(t => t.distance), [45, 180, 190, 260, 340]);
  assert.equal(types.count, points.length);
  const groups = closestFacilities(points, () => true, p => p.m, null, 2,
    p => ["market", "mall"].includes(p.kind) ? "购物" : "交通");
  assert.deepEqual(groups.nearest.map(t => t.p.kind), ["bus", "mall"]);
  const tiles = [[0, 200, 20, 210], [650, 3, 701, 14], [50, 31, 60, 45]];
  assert.deepEqual(osm.tiles(tiles, 0, 0, .01, .003, .009, .001), [2, 1, 0]);
});

test("按线段量距的网格索引与逐段投影一致，跨网格长线及阈值边界不漏算", () => {
  const rows = [[1, "coast", "", [11291000, 2299300, 17000, 2400]],
    [2, "tracks", "铁路线", [11304000, 2300800, 3200, 950]],
    [3, "coast", "", [11250000, 2296000, 103000, 8400]]];
  const tiles = [{ lines: rows }];
  for (const family of ["coast", "rail", "river"]) {
    const grid = lines.lineGrid(tiles, family);
    for (let i = 0; i < 130; ++i) {
      const lon = 112.95 + i / 900, lat = 23 + Math.sin(i) / 110;
      const target = lines.nearest(tiles, lon, lat).find(p => p.family === family);
      const actual = lines.nearestMeters(grid, lon, lat, 2000);
      assert.equal(actual, target?.distance ?? Infinity);
      if (Number.isFinite(actual) && actual > 5) {
        assert.equal(lines.nearestMeters(grid, lon, lat, actual), actual);
        assert.equal(lines.nearestMeters(grid, lon, lat, actual - 4), Infinity);
      }
    }
  }
});


test("面状配套取最近边界，保留内院空洞、孤立部分与跨格长边", () => {
  const x = 11400000, y = 2300000;
  const latitude = y / 1e5;
  const dx = 1.11195 * Math.cos(latitude * Math.PI / 180);
  const square = (cx, cy, size) => [cx - size, cy - size, 2 * size, 0, 0, 2 * size, -2 * size, 0];
  const park = [-104, "park", x - 1500, y, square(x, y, 1900), square(x, y, 650), square(x+3800, y, 300)];
  const dist = (xx, yy, radius = 2000) => osm.closestArea(park, xx / 1e5, yy / 1e5, radius)?.distance;
  assert.ok(Math.abs(dist(x, y) - dx * 650) < .001);
  assert.equal(dist(x, y, 200), undefined);
  assert.equal(dist(x - 1500, y), 0);
  assert.equal(dist(x + 3650, y), 0);
  assert.ok(Math.abs(dist(x - 2100, y) - dx * 200) < .001); // final closing segment
  assert.ok(Math.abs(dist(x + 4300, y) - dx * 200) < .001);
  assert.equal(dist(x, y, 4001), undefined);
  assert.equal(osm.closestArea([1, "port", x, y, [x, y, 5, NaN, 2, 8]], 114, 23, 500), null);
  const large = [21, "port", x, y, square(x, y, 6200)];
  const grid = lines.spatialGrid([{ shade: [park, large] }], "shade", row => osm.areaBounds(row));
  const found = [];
  lines.visitGrid(grid, (x + 4299) / 1e5, latitude, 500, row => found.push(row[0]));
  assert.deepEqual(found.sort(), [-104, 21]);
  assert.equal(grid.long.length, 1);
});


test("区县周榜只有一个同价小区时，保留独立报价，不把榜单数量当作均价样本数", () => {
  const { parseDistrictPage } = require("../scripts/lib/community-snapshot");
  const { withDistrictReference, conflictingReference } = require("../scripts/lib/price-view");
  const at = "2026-02-01T01:30:00.000Z";
  const header = '<title>南山房价_深圳南山房价走势_南山二手房价格</title><div class="select"><span>南山</span></div>' +
    '<div class="cfj-nav-conbox esf"><h3>二手房房价走势</h3><div class="data-num price"><i>79000</i>元/平</div><p>1月参考均价</p>';
  const row = '<section>本周小区排行榜<a href="https://m.fang.com/fangjia/xiaoqu/sz/31.html">' +
    '<h3>实例小区</h3><span class="price"><i>79001</i></span></a></section>';
  const task = { city: "深圳", district: "南山", code: "sz", slug: "sz_list_1" };
  const result = parseDistrictPage(header + row, task, at);
  const d = { du: task.slug, code: "sz", ranking: true, reference: { ...result.reference, at } };
  assert.equal(result.reference.singleMatch, true);
  assert.ok(!parseDistrictPage(header + row.replace("79001", "65000"), task, at).reference.singleMatch);
  const base = { price: 67000, period: "2025-09", oldPeriod: true, source: "聚汇数据" };
  assert.equal(withDistrictReference(base, d, "2025-12").price, 67000);
  assert.ok(withDistrictReference(base, d, "2025-12").alternate.singleMatch);
  assert.equal(withDistrictReference(null, d, "2025-12"), null);
  assert.ok(conflictingReference({ ...base, price: 37000 }, result.reference));
});
