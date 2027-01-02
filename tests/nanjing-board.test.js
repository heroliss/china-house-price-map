const { test } = require("node:test");
const assert = require("node:assert/strict");
const Market = require("../src/market_math");
const { njCards, njDetail, njQuote } = require("../scripts/lib/nanjing-board");
const { reviewPages } = require("../scripts/review-home-pages");
const { collectOffers, summarize } = require("../scripts/lib/home-samples");

const banner = "<header>南京市房屋租赁服务监管平台 njzl.njfcj.gov.cn</header>";
const seal = '<div title="已通过权属核验">验</div>';
const visit = "2027-01-02";
const code = "nanjing";
const unit = { code, name: "示例花园", district: "江宁", page: 1,
  listAt: "2027-01-01T16:00:00Z", at: "2027-01-02T00:09:00+08:00" };
const id = "1000001";

function fixtures(kind) {
  const rent = kind === "rent";
  const url = `https://njzl.njfcj.gov.cn/${kind}/show/${id}`;
  const price = rent ? "4200" : "208";
  const currency = rent ? "元/月" : "万元";
  const row = { ...unit, url };
  const list = `${banner}<a data-index='1' class='active btn-active-filter'>1</a>
   <a target="_blank" href="${kind}/show/${id}">${seal}<img alt="示例花园">
   ${rent ? '<div class="label">整租</div><div class="ib fs14 c999 vlm">江宁区</div>' : '<div class="location">江宁区-测试</div>'}
   <div class="vlm fs14">80㎡</div><div class="vlm fs14">二居室</div>
   <div class="price_num">${price}</div>${currency}</a>`;
  const detail = `<title>示例花园</title>${banner}
    <img src="home/ewm?type=${kind}&id=${id}"><div id="complain-btn" data-id="${id}">投诉</div>
    ${seal} 示例花园 ${price} ${currency} 80㎡ 面积 二居室 户型 室内
    ${rent ? "租赁方式 整租 " : ""}房屋用途 住宅 装修程度 精装 所在楼层 中
    ${rent ? "所在小区 示例花园" : "权属情况 私有房产"} 所在区域 江宁区-测试
    挂牌时间 ${rent ? "2027年01月01日" : "2026-12-31"} 地址 仅供核对
    <script>挂牌时间 2027-01-02</script>`;
  return { list, detail, row };
}

function reviewed(kind) {
  const { list, detail, row } = fixtures(kind);
  const files = new Map([[`nj-${kind}-list-1.html`, list], [`nj-${kind}-${id}.html`, detail]]);
  const { out } = reviewPages([row], f => files.get(f));
  assert.deepEqual([...out.keys()], ["nanjing-board/nanjing.json"]);
  return out.get("nanjing-board/nanjing.json")[0];
}

test("南京监管平台只提取公示的逐套挂牌，列表、房源、日期和报价各自核对", () => {
  const sale = reviewed("stock"), rent = reviewed("rent");
  const common = { id, district: "江宁", name: "示例花园", area: 80, rooms: 2,
    listAt: visit, at: visit, use: "住宅", verified: true };
  assert.deepEqual(sale, { ...common, kind: "stock", quote: 208, tenure: "私有房产", date: "2026-12-31" });
  assert.deepEqual(rent, { ...common, kind: "rent", quote: 4200, tenure: "整租", finish: "精装", date: "2027-01-01" });
  for (const item of [sale, rent]) {
    assert.equal(njQuote(item, "sz"), null);
    for (const change of [{ at: "2026-01-02" }, { listAt: "2026-12-29" }, { verified: 1 },
      { at: "2027-01-05" }, { date: "2027-01-03" }, { use: "商业" }, { name: "示例路53号" },
      { id: "0001000" }, { district: "南山" }, { quote: 1 }]) {
      assert.equal(njQuote({ ...item, ...change }, code), null);
    }
  }
});

test("南京列表未核验、页面受限、标题错位、毛坯出租和口径冲突均停用", () => {
  for (const kind of ["stock", "rent"]) {
    const { row, list, detail } = fixtures(kind);
    const [card] = njCards(list, kind, 1);
    assert.ok(card);
    assert.deepEqual(njCards(list.replace(seal, ""), kind, 1), []);
    assert.equal(njCards(list, kind, 2), null);
    assert.equal(njCards(list, kind === "rent" ? "stock" : "rent", 1), null);
    assert.equal(njCards(list + list, kind, 1), null);
    assert.throws(() => njCards(list + "登录后查看", kind, 1), /公开房源/);
    assert.throws(() => njDetail(detail.replace(banner, ""), card, visit, visit), /来源/);
    assert.throws(() => njDetail(detail + "captcha", card, visit, visit), /公开房源/);
    const cases = [detail.replace(seal, ""), detail.replace("二居室", "三居室"), detail.replace("80㎡", "80.8㎡"),
      detail.replace("江宁区-", "鼓楼区-"), detail.replace("示例花园", "示例花园一期"),
      detail.replace("1000001", "1000002"), detail.replace("住宅", "办公"), detail + " 房源已下架",
      detail.replace(String(card.quote), "470"), detail + " 司法拍卖"];
    if (kind === "rent") cases.push(detail.replace("整租", "合租"), detail.replace("精装", "毛坯"),
      detail.replace("小区 示例花园", "小区 临近花园"), detail.replace("元/月", "元/天"));
    else cases.push(detail.replace("私有房产", "其它"), detail.replace("万元", "元"));
    for (const html of cases) assert.equal(njDetail(html, card, visit, visit), null);
    for (const change of [{ code: "sz" }, { date: visit }, { district: "鼓楼" },
      { url: row.url + "?id=1" }, { listAt: "2027-01-02T01:10:00+08:00" }, { listAt: "2027-01-01" }]) {
      assert.throws(() => reviewPages([{ ...row, ...change }], f => f.includes("list") ? list : detail));
    }
  }
});

test("监管平台挂牌参与真实面积和室数筛选，与同价同户型去重，不能当成交或跨城市复用", () => {
  const sale = reviewed("stock"), rent = reviewed("rent");
  const sample = { code, listings: [], apartments: [], njBoard: [sale, rent] };
  const entries = collectOffers(sample);
  assert.equal(entries.size, 1);
  assert.throws(() => collectOffers({ ...sample, njBoard: [sale, sale] }), /重复/);
  assert.throws(() => collectOffers({ ...sample, code: "sz" }), /南京/);
  assert.equal(collectOffers({ ...sample, excluded: new Set(entries.keys()) }).size, 0);
  const h = [...entries.values()][0];
  assert.equal(h.ask.value, 26000);
  assert.equal(h.ask.njBoard, 1);
  assert.equal(h.ask.singleBand, 1);
  assert.equal(h.layouts.two.value, 4200);
  assert.equal(h.rent.value, 52.5);
  assert.equal(h.rent.njBoard, 1);
  assert.equal(h.deal, undefined);
  assert.equal(Market.xflSaleCount(h.ask), 0);
  assert.equal(Market.njBoardLink(code, h.ask), fixtures("stock").row.url);
  assert.equal(Market.njBoardLink(code, h.rent.example, true), fixtures("rent").row.url);
  assert.equal(Market.njBoardLink("sz", h.ask), "");
  assert.equal(Market.njBoardLink(code, { ...h.ask, id: "123456?x" }), "");
  assert.equal(Market.dateBasis(h.rent.example), "挂牌");
  for (const source of [rent, sale]) {
    const one = njQuote(source, code);
    const two = { ...one, source: "fang", id: "9988277" };
    assert.equal(summarize([one, two], source.kind === "rent").count, 1);
  }
  const snapshot = (fields, c = code, city = "南京") => Market.valid({ schema: 1, code: c, city, osm: "2026-12-29",
    homes: [{ ...fields, sk: city + "|江宁", name: "示例花园", ids: [1], center: [11878550, 3206000] }] }, c, city);
  assert.equal(snapshot(h), true);
  assert.equal(snapshot({ rent: h.rent, layouts: h.layouts }, "sz", "深圳"), false);
  assert.equal(snapshot({ ask: h.ask }, "sz", "深圳"), false);
  for (const change of [{ source: "agency" }, { id: "0999999" }, { njBoard: 2 },
    { example: { ...h.ask.example, total: 207 } }]) assert.equal(snapshot({ ...h, ask: { ...h.ask, ...change } }), false);
});
