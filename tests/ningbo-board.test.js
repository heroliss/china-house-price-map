const { test } = require("node:test");
const assert = require("node:assert/strict");
const Market = require("../src/market_math");
const { nbCard, nbPair, nbQuote, listingId } = require("../scripts/lib/ningbo-board");
const { reviewPages } = require("../scripts/review-home-pages");
const { collectOffers, summarize } = require("../scripts/lib/home-samples");

const guid = "10000000-0000-4000-8000-000000000001";
const visit = "2027-01-02";
const code = "nb";
const note = "近6个月成交信息 最近 20019元/㎡ 最高 25000元/㎡ 最低 20000元/㎡ 总价：160万元 总价：250万元 总价：200万元 面积：80㎡ 面积：100㎡ 面积：100㎡";
const rec = { unit: 20019, total: 160, area: 80 };

function fixtures(kind) {
  const rent = kind === "rent", personal = kind === "personal";
  const id = (personal ? "p-" : "b-") + guid;
  const url = "https://" + (rent ? "zl" : "esf") + ".cnnbfdc.com/" +
    (personal ? "personlisting" : rent ? "rentallisting" : "houselist") + "/details?" +
    (rent ? "rentalListingGUID=" : "housingSaleListingGUID=") + guid;
  const row = { code, kind, district: "海曙", name: "示例花园", url,
    listAt: "2027-01-02T08:00:00+08:00", at: "2027-01-02T08:02:00+08:00" };
  const mark = rent ? "ZL" + "1".repeat(19) : "9".repeat(18);
  const prefix = "海曙区-示例花园 | 3室2厅1厨1卫 住宅 ";
  const list = rent ? "示例花园 租赁核验码：" + mark + " " + prefix + "整租 已认证 3600 元/月 约 95 平方米 2027-01-01" :
    "示例花园 / 海曙区 核验编码：" + mark + " " + (personal ? prefix : "非独家 机构 住宅 ") +
      "共7层 2027-01-01 220万 23036 元/㎡ 约 95 平方米";
  const detail = "核验码：" + mark + " 房屋面积：约 95 平方米 " +
    (rent ? "所在小区：示例花园 出租方式：整租 租金： 3600 元/月 户 型：3室2厅1厨1卫 装修标准：精装 发布时间：2027/1/1 " :
      "挂牌价： 220 万元 单价： 23037 元/㎡ " + note + " 基本信息 小区名称：示例花园 所在区域：海曙区 " +
      "房屋户型：3室2厅1厨1卫 房屋用途：住宅 房屋性质：私房 挂牌日期：2027-01-01 限制状态：无 查封状态：无 ") +
      "宁波市房产市场管理中心";
  return { row, list, detail, id, mark };
}

function reviewed(kind, change = x => x) {
  const { list, detail, row, id } = fixtures(kind);
  const files = new Map([[`nb-${kind}-${id}-list.txt`, list], [`nb-${kind}-${id}.txt`, change(detail)]]);
  const { out } = reviewPages([row], f => files.get(f));
  assert.deepEqual([...out.keys()], ["ningbo-board/nb.json"]);
  return out.get("ningbo-board/nb.json")[0];
}

test("宁波经纪、个人挂牌与整租均核对原卡和正文，保留原单价及约数面积，去掉核验码", () => {
  for (const kind of ["sale", "personal", "rent"]) {
    const { row, list, detail, id, mark } = fixtures(kind);
    assert.equal(listingId(row.url, kind), id);
    assert.equal(listingId(row.url + "&formOneHandling=0", kind), kind === "personal" ? id : null);
    assert.equal(listingId(row.url + "&formOneHandling=0&next=1", kind), null);
    assert.equal(listingId(row.url + "&formOneHandling=1", kind), null);
    const r = reviewed(kind);
    const rental = kind === "rent";
    assert.deepEqual(nbPair(list, detail, row.url, kind, visit), r);
    const q = nbQuote(r, code);
    assert.equal(Market.nbBoardLink(code, q, rental), row.url);
    assert.equal(Market.nbBoardLink("hz", q, rental), "");
    assert.equal(Market.nbBoardLink(code, { ...q, id: id + "#x" }, rental), "");
    assert.equal(q.amount, rental ? 3600 : 23037);
    assert.equal(q.total, rental ? undefined : 220);
    assert.equal(q.area, 95);
    assert.equal(q.rooms, 3);
    assert.equal(q.date, "2027-01-01");
    assert.deepEqual(q.comparable, rental ? undefined : rec);
    assert.ok(!JSON.stringify(r).includes(mark));
    for (const patch of [{ at: "2026-12-31" }, { verified: false }, { id: id + ".txt" }, { date: "2026-02-31" },
      { kind: "room" }, { district: "南山" }, { name: "示例写字楼" }, { quote: "NaN" }, { listArea: 98 },
      { at: "2028-01-03" }, { rooms: 0 }, { comparable: { ...rec, total: 320 } }]) {
      assert.equal(nbQuote({ ...r, ...patch }, code), null);
    }
    assert.equal(nbQuote(r, "sz"), null);
    const q2 = { ...q, source: "fang", id: "3_119988775" };
    assert.equal(summarize([q, q2], rental).count, 1);
  }
});

test("宁波拒收未覆盖的租赁路径、拼接卡片和核验信息残缺的页面", () => {
  const rental = fixtures("rent");
  const id = "p-" + guid;
  assert.equal(listingId(rental.row.url.replace("rentallisting", "personlisting"), "rent"), null);
  assert.equal(nbQuote({ ...reviewed("rent"), id }, code), null);
  assert.equal(Market.nbBoardLink(code, { source: "nbBoard", id }, true), "");
  for (const kind of ["sale", "rent", "personal"]) {
    const { list, detail, row: { url }, mark } = fixtures(kind);
    assert.equal(nbCard(list + " " + list, kind), null);
    assert.equal(nbPair(list, detail.replace(mark, mark + "9"), url, kind, visit), null);
    const unknown = kind === "rent" ? detail.replace("整租", "整租待定") : detail.replace("状态：无", "状态：无法确认");
    assert.equal(nbPair(list, unknown, url, kind, visit), null);
  }
});

test("核验码、挂牌状态、用途、时间、户型或地址不一致时停用，面积冲突不补算", () => {
  for (const kind of ["sale", "personal", "rent"]) {
    const { row, list, detail, mark } = fixtures(kind);
    const { url } = row;
    const bad = [detail.replace(mark, "2".repeat(18)), detail.replace("示例花园", "另一个小区"),
      detail.replace("95 平", "97 平"), detail + "已下架", detail + "已过期", detail + "已查封",
      detail.replace("宁波市房产市场管理中心", ""), detail + " 验证失败"];
    if (kind === "rent") bad.push(detail.replace("整租", "合租"), detail.replace("3室", "2室"),
      detail.replace("精装", "毛坯"), detail.replace("3600", "3000"), detail.replace("/1/1", "/1/2"));
    else bad.push(detail.replace("海曙区", "鄞州区"), detail.replace("住宅", "办公"), detail.replace("220 万", "200 万"),
      detail.replace("95 平", "96 平"), detail.replace("23037", "23039"), detail.replace("查封状态：无", "查封状态：有"),
      detail.replace("2027-01-01", visit), detail + " 司法拍卖");
    for (const text of bad) assert.equal(nbPair(list, text, url, kind, visit), null);
    assert.equal(nbPair(list, detail, url, kind, "2026-12-31"), null);
    for (const text of [list + "已撤销", list.replace("住宅", "商铺"), list.replace(mark, "123")]) {
      assert.equal(nbCard(text, kind), null);
    }
    for (const edit of [{ date: visit }, { url: url + "&next=url" }, { url: url.replace("cnnbfdc.com", "example.org") },
      { name: "示例花园一期" }, { code: "sz" }, { district: "江北" }, { kind: "../sale" },
      { listAt: "2027-01-02T11:00:00+08:00" }, { listAt: "2027-01-01T11:00:00+08:00" }]) {
      assert.throws(() => reviewPages([{ ...row, ...edit }], f => f.includes("list.txt") ? list : detail));
    }
  }
});

function snapshot(fields, c = code, city = "宁波") {
  return Market.valid({ schema: 1, code: c, city, osm: "2026-12-29",
    homes: [{ ...fields, sk: city + "|海曙", name: "示例花园", ids: [10], center: [12153000, 2987100] }] }, c, city);
}

test("同类成交示例从属于所选挂牌，独立于买卖成交笔数、日期、价格和面积筛选", () => {
  const sale = reviewed("sale"), rent = reviewed("rent");
  const sample = { code, listings: [], apartments: [], nbBoard: [sale, rent] };
  const entries = collectOffers(sample);
  assert.equal(entries.size, 1);
  assert.throws(() => collectOffers({ ...sample, nbBoard: [sale, sale] }), /重复/);
  assert.throws(() => collectOffers({ ...sample, code: "sz" }), /宁波/);
  assert.equal(collectOffers({ ...sample, excluded: new Set(entries.keys()) }).size, 0);
  const h = [...entries.values()][0];
  assert.equal(snapshot(h), true);
  assert.equal(h.ask.value, 23037);
  assert.equal(h.ask.nbBoard, 1);
  assert.equal(h.ask.singleBand, 2);
  assert.deepEqual(h.ask.example.comparable, rec);
  assert.equal(h.layouts.three.value, 3600);
  assert.equal(h.rent.value, 37.9);
  assert.equal(h.rent.nbBoard, 1);
  assert.equal(h.deal, undefined);
  assert.equal(Market.xflSaleCount(h.ask), 0);
  assert.equal(Market.dateBasis(h.rent.example), "发布");
  assert.equal(Market.forSaleBand(h, 1).ask, undefined);
  assert.equal(Market.forSaleBand(h, 2).ask.value, 23037);
  assert.equal(snapshot({ ask: h.ask }, "sz", "深圳"), false);
  assert.equal(snapshot({ rent: h.rent, layouts: h.layouts }, "sz", "深圳"), false);
  for (const change of [{ source: "agency" }, { id: "0999999" }, { nbBoard: 2 },
    { example: { ...h.ask.example, total: 120 } },
    { example: { ...h.ask.example, comparable: { ...rec, unit: 2000 } } }]) {
    assert.equal(snapshot({ ...h, ask: { ...h.ask, ...change } }), false);
  }
  const altered = reviewed("sale", text => text.replace("160万元", "20万元"));
  assert.equal(altered.comparable, undefined);
  assert.equal(nbQuote(altered, code).amount, 23037);
});

test("同一整套在两处约数相差 1㎡ 时保留原月租，不生成单价或面积分档", () => {
  const rent = reviewed("rent", text => text.replace("95 平", "96 平"));
  const [h] = collectOffers({ code, listings: [], apartments: [], nbBoard: [rent] }).values();
  assert.equal(h.rent, undefined);
  assert.equal(h.layouts.three.example.area, null);
  assert.equal(h.layouts.three.value, 3600);
  assert.equal(Market.layoutBand(h.layouts.three, 2), null);
  assert.equal(snapshot(h), true);
  assert.equal(snapshot(h, "sz", "深圳"), false);
});
