const { test } = require("node:test");
const assert = require("node:assert/strict");
const Market = require("../src/market_math");
const { suId, suPair, suQuote, suDistrict } = require("../scripts/lib/suzhou-board");
const { reviewPages } = require("../scripts/review-home-pages");
const { refreshBoard } = require("../scripts/lib/offer-refresh");
const { collectOffers, keyFor } = require("../scripts/lib/home-samples");
const { assertPublicFields } = require("../scripts/lib/verify-home-markets");

const code = "suzhou", name = "示范园一期", district = "高新区";
const at = "2027-01-02", id = "00000123ab321cde00000001";
const url = "https://szfang.szfcweb.cn/resourcesDetail?uniqueName=" + id;
const mark = "2026123101111";
const listed = [name, district + " / 85 ㎡", "测试机构", "2026-12-31", "170 万元", "苏房码：" + mark].join("\n");
const unit = "1/1 " + name + " 170 万元 所属区域 高新区 规划用途 住宅 是否抵押 否 建筑面积 85㎡ 挂牌日期 2026-12-31 苏房码 " + mark;
const detail = unit + " 其它机构挂牌信息 暂无 风险提示";
const record = suPair(listed, detail, url, at);
const batch = (rows, fang = []) => collectOffers({ code, listings: [], apartments: [], suBoard: rows, fang })
  .get(keyFor("虎丘", name, code));

test("苏找房在两页核实公开住宅的挂牌日、总价和面积，省略室数和个人信息", () => {
  assert.deepEqual(record, { kind: "sale", id, district, name, quote: 170, area: 85, date: "2026-12-31", at, use: "住宅" });
  const q = suQuote(record, code);
  assert.deepEqual(q, { source: "suBoard", id, area: 85, amount: 20000, total: 170, date: "2026-12-31", at });
  assert.equal(suId(url), id);
  assert.equal(Market.suBoardLink(code, q), url);
  assert.equal(Market.suBoardLink("sz", q), "");
  assert.equal(Market.suBoardLink(code, { ...q, source: "fang" }), "");
  assert.equal(suDistrict(district), "虎丘");
  assert.equal(suDistrict("工业园区"), undefined);
  const row = { name, district, url, code, listAt: at + "T06:00:00Z", at: at + "T06:01:00Z" };
  const files = new Map([["su-sale-" + id + "-list.txt", listed], ["su-sale-" + id + ".txt", detail]]);
  const review = source => reviewPages([source], f => files.get(f)).out;
  assert.deepEqual(review(row).get("suzhou-board/suzhou.json"), [record]);
  assert.ok(!JSON.stringify([...review(row)]).includes(mark));
  for (const patch of [{ name: name + "东区" }, { listAt: row.at.replace("06:01", "06:02") },
    { date: record.date }, { district: "吴中区" }, { code: "sz" }]) assert.throws(() => review({ ...row, ...patch }));
});

test("售房公示只有一组原价时才采纳，跳过错区、无住宅用途、多家异价和失效页", () => {
  const more = "其它机构挂牌信息 170万元 挂牌日期：2026-12-30 苏房码：2026123001111 风险提示";
  const several = unit + " " + more;
  assert.deepEqual(suPair(listed, several, url, at), record);
  for (const d of [unit, several.replace("170万元", "180万元"), several.replace("170万元", ""),
    several.replace("170万元", "更多 170万元"), detail.replace("住宅", "非住宅"), detail.replace(mark, "2026123102222"),
    detail.replace("31", "29"), detail.replace("85㎡", "84㎡"), detail.replace(district, "吴中区"),
    detail.replace("一期", "二期"), detail + "已下架", detail + "请先登录", detail + "安全验证"]) {
    assert.equal(suPair(listed, d, url, at), null);
  }
  for (const u of [url + "&other=1", url.toUpperCase(), url.replace("szfang.", "www."), url + "/", url.slice(0, -1)]) {
    assert.equal(suId(u), null);
  }
  for (const patch of [{ area: 80.001 }, { quote: 0 }, { date: "2027-01-03" }, { date: "2026-07-01" },
    { use: "办公" }, { id: mark }, { rooms: 0 }, { kind: "rent" }, { agent: "某经纪" }, { name: "示范路123号" }]) {
    assert.equal(suQuote({ ...record, ...patch }, code), null);
  }
  assert.equal(suQuote(record, "sz"), null);
});

test("苏州公示跨来源去重后再统计时段和面积档，不编造户型", () => {
  const fang = { reviewed: true, code, name, district: "虎丘", zone: "狮山", observed: at + "T04:01:25Z",
    area: 85, rooms: 2, date: "2026-12-29", id: "8_1122334455", kind: "esf", use: "二手住宅",
    amount: 20000, total: 170, dateBasis: "发布" };
  const old = { ...record, area: 100, quote: 240, date: "2026-10-25", id: id.slice(0, -1) + "2" };
  const { ask, recent } = batch([record, old], [fang]);
  assert.equal(ask.count, 2);
  assert.equal(ask.suBoard, 2);
  assert.equal(ask.value, 22000);
  assert.ok(!Object.hasOwn(ask.example, "rooms"));
  assert.equal(ask.bands.length, 2);
  assert.equal(Market.xflSaleCount(ask), 0);
  assert.equal(Market.forWindow({ ask, recent }, 30, "ask").ask.value, 20000);
  const h = { name, sk: "苏州|虎丘", ids: [710], ask, recent };
  const file = { schema: 1, code, city: "苏州", osm: "2026-12-29", homes: [h] };
  assertPublicFields(file);
  assert.ok(Market.valid(file, code, file.city));
  for (const patch of [{ id: id + "." }, { suBoard: 3 }, { suBoard: undefined },
    { example: { ...ask.example, rooms: 1 } }, { example: { ...ask.example, total: 999 } }]) {
    assert.ok(!Market.valid({ ...file, homes: [{ ...h, ask: { ...ask, ...patch } }] }, code, file.city));
  }
  const agencyFirst = batch([record], [{ ...fang, date: "2027-01-01" }]).ask;
  assert.equal(agencyFirst.count, 1);
  assert.equal(agencyFirst.fang, 1);
  assert.equal(agencyFirst.example.rooms, 2);
  const refresh = rows => refreshBoard(code, "suzhou-board", [record], rows);
  const change = { ...record, at: "2027-01-03", date: "2027-01-01", quote: 166 };
  assert.deepEqual(refresh([change]), [change]);
  for (const r of [[record], [change, change], [{ ...change, date: record.date }], [{ ...change, area: 86 }]]) {
    assert.throws(() => refresh(r));
  }
});

test("同区出售挂牌按单价给出两端原页，原报价、面积段和时段各自核对", () => {
  const make = (i, area, quote, date) => ({ ...record, id: id.slice(0, -1) + i, area, quote, date });
  const older = make(2, 101, 202, "2026-11-25");
  const low = make(3, 118, 212.4, "2026-12-12");
  const high = make(4, 75, 180, "2026-12-13");
  const one = make(5, 62, 124, "2026-11-29");
  const { ask, recent } = batch([record, older, low, high, one]);
  const home = { name, sk: "苏州|虎丘", ids: [700], ask, recent };
  const file = { schema: 1, code, city: "苏州", osm: "2026-12-29", homes: [home] };
  const validate = q => Market.valid({ ...file, homes: [{ ...home, ask: q }] }, code, "苏州");
  assertPublicFields(file);
  assert.ok(validate(ask));
  assert.equal(ask.count, 5);
  assert.equal(ask.example.amount, 20000);
  assert.deepEqual([ask.low.id, ask.low.source, ask.low.example.total], [low.id, "suBoard", low.quote]);
  assert.deepEqual([ask.high.id, ask.high.example.amount, ask.high.example.total], [high.id, 24000, high.quote]);
  const small = Market.forSaleBand(home, 1).ask, justSmall = Market.forSaleBand(Market.forWindow(home, 30, "ask"), 1).ask;
  assert.equal(small.count, 3);
  assert.equal(small.high.id, high.id);
  assert.equal(justSmall.count, 2);
  assert.equal(justSmall.high.id, high.id);
  assert.equal(justSmall.value, 22000);
  assert.ok(!Market.forSaleBand(home, 2).ask.high);
  const top = ask.high;
  for (const patch of [{ id: low.id }, { source: "fang" }, { desktop: true }, { id: ".." }]) {
    assert.ok(!validate({ ...ask, high: { ...top, ...patch } }));
  }
  for (const sample of [{ rooms: 2 }, { amount: 23000 }, { area: 120 }, { date: "2026-11-20" }, { total: 190 }]) {
    assert.ok(!validate({ ...ask, high: { ...top, example: { ...top.example, ...sample } } }));
  }
  const extra = { ...home, ask: { ...ask, low: { ...ask.low, phone: "不应公开" } } };
  assert.throws(() => assertPublicFields({ ...file, homes: [extra] }), /不应发布/);
});

test("只有两套时同时保留报价，同一套不得因来源、室数缺失或面积取整重复计数", () => {
  const fang = { reviewed: true, code, name, district: "虎丘", zone: "狮山", observed: at + "T04:01:25Z",
    area: 85.23, rooms: 2, date: "2026-12-29", id: "8_1122334455", kind: "esf", use: "二手住宅",
    amount: Math.round(1700000 / 85.23), total: 170, dateBasis: "发布" };
  assert.equal(batch([record], [fang]).ask.count, 1);
  const precise = { ...record, area: 85.11 };
  const group = batch([precise], [fang]).ask;
  assert.equal(group.count, 2);
  assert.equal(group.source, "fang");
  assert.equal(group.example.rooms, 2);
  assert.equal(group.high.source, "suBoard");
  assert.equal(group.high.example.rooms, undefined);
  assert.equal(group.high.example.area, precise.area);
  assert.equal(group.high.example.total, precise.quote);
  assert.equal(group.low, undefined);
});

test("园区房源按街道代码分开，同名依赖已核对的地块，缺依据不进地图", () => {
  const park = require("../src/suzhou_park");
  const { agencyRecords } = require("../scripts/lib/agency-records");
  const names = ["城邦花园", "天骄花园", "泾园二村", "示范园一期"];
  const expected = ["吴中", "虎丘", "虎丘", park.area];
  assert.deepEqual(names.map(n => suDistrict(park.area, n)), expected);
  assert.equal(park.ref("天骄花园").street, "娄葑");
  assert.equal(park.ref("城邦花园").street, "金鸡湖");
  assert.equal(park.district("泾园二村一期"), park.area);
  assert.equal(park.quoteDistrict(code, { district: "吴中", zone: "斜塘", name }), park.area);
  assert.equal(park.quoteDistrict(code, { district: "吴中", zone: "木渎", name }), "吴中");
  const site = { code, name: "泾园二村南区", sk: "苏州|虎丘", ids: [865853309] };
  assert.equal(park.place(site).osm, site.ids[0]);
  assert.equal(park.place({ ...site, code: "sz" }), null);
  assert.equal(park.place({ ...site, ids: [123] }), null);
  assert.equal(park.place({ ...site, sk: "苏州|吴中" }), null);
  const rows = names.map(n => [n, "2026-12-24", 2, 80, 160, 20000]);
  const pages = [{ code, at, rows, district: "吴中", slug: "yuanqu", rent: false, option: "" }];
  const output = agencyRecords(pages, code);
  for (const [i, n] of names.entries()) {
    const d = expected[i], sk = "苏州|" + d;
    const h = { sk, name: n, ...output.get(keyFor(d, n, code)) };
    assert.equal(h.ijSale.value, 20000);
    assert.ok(Market.agencyLink({ ...h, code }, h.ijSale).includes("/yuanqu/"));
    const file = { schema: 1, code, city: "苏州", osm: "2026-12-29", homes: [{ ...h, ids: [710] }] };
    assert.equal(Market.valid(file, code, file.city), d !== park.area);
  }
});

test("区划冲突只能保留经核实的原名签约，不把重复和有争议的编号当成空白", () => {
  const { parkReview } = require("../scripts/lib/home-lookup");
  const key = "虎丘|淞泽家园七区", loc = "苏州|吴中|淞泽家园7区";
  const ijSale = { slug: "yuanqu", name: "淞泽家园（七区）" };
  const index = { districts: new Set(["虎丘", "吴中", "相城"]), sites: new Map() };
  const check = patch => parkReview(index, key, { ijSale: { ...ijSale, ...patch } });
  assert.ok(!check());
  const anchor = { sk: "苏州|吴中", points: [{ row: [0, 0, "淞泽家园七区", 518848450] }] };
  index.sites.set(loc, anchor);
  assert.ok(check());
  assert.ok(!check({ slug: "wuzhong" }));
  assert.ok(!check({ name: "淞泽家园（八区）" }));
  assert.ok(!parkReview(index, "吴中|淞泽家园七区", { ijSale }));
  index.sites.set(loc.replace("吴中", "相城"), null);
  assert.ok(!check());
  index.sites.delete(loc.replace("吴中", "相城"));
  anchor.points[0].row[3]++;
  assert.ok(!check());
});
