const { test } = require("node:test");
const assert = require("node:assert/strict");
const { reviewPages } = require("../scripts/review-home-pages");
const { collectOffers, keyFor } = require("../scripts/lib/home-samples");
const { assertPublicFields } = require("../scripts/lib/verify-home-markets");
const market = require("../src/market_math");

const at = "2026-12-20T16:45:12Z", id = "89000000012345";
const row = { name: "海畔花园", code: "sz", district: "南山", plate: "前海", price: 4200,
  url: `https://sz.58.com/zufang/${id}x.shtml`, at };
const ad = `海畔花园 2室1厅1卫 带电梯 63平米,示例路_南山前海整租房房源-深圳58同城租房网
2026-12-21
4200 元/月 押一付一
租赁方式：整租
房屋类型：2室1厅1卫 63.82 平 精装修
所在小区： 海畔花园 (在租 19 套)
所属区域： 南山 前海 距离地铁站800米
详细地址：示例路
联系方式：仅用于检查不会被导出`;

function review(text = ad, change = {}) {
  const { out } = reviewPages([{ ...row, ...change }], file => {
    assert.equal(file, `sz-wuba-${id}.txt`);
    return text;
  });
  return out.get("wuba/sz.json")[0];
}

function sample(wuba, anjuke = []) {
  return collectOffers({ code: "sz", listings: [], apartments: [], wuba, anjuke })
    .get(keyFor(row.district, row.name, row.code));
}

test("58 同城按页面日期核对整租，署名和可追溯链接保留在公开示例", () => {
  const r = review();
  assert.deepEqual(r, { code: "sz", name: row.name, id, district: "南山", zone: "前海", date: "2026-12-21",
    at, rooms: 2, amount: 4200, area: 63.82, detail: true, whole: true });
  const h = sample([r]);
  assert.equal(h.rent.wuba, 1);
  assert.equal(h.rent.at, "2026-12-21");
  assert.equal(h.layouts.two.value, 4200);
  assert.equal(h.rent.example.source, "wuba");
  assert.equal(market.dateBasis(h.rent.example), "页面标注");
  assert.ok(market.hasDates(h.rent));
  assert.equal(market.wubaLink("sz", h.rent.example), row.url);
  assert.equal(market.wubaLink("huizhou", { id }), row.url.replace("sz.", "huizhou."));
  assert.equal(market.wubaLink("sz", { id: id + "?q=1" }), "");
  const doc = { schema: 1, city: "深圳", code: "sz", osm: "2026-12-21",
    homes: [{ sk: "深圳|南山", name: row.name, ids: [42], ...h }] };
  assertPublicFields(doc);
  assert.ok(market.valid(doc, "sz", "深圳"));
  h.rent.wuba = 2;
  assert.equal(market.valid(doc, "sz", "深圳"), false);
});

test("拒绝合租、失效、缺日期、重名跨区、广告价与明细不一致的 58 房源", () => {
  for (const text of [
    ad.replace("方式：整租", "方式：合租"), ad.replace("带电梯", "主卧出租"), ad + "\n该房源已出租",
    ad.replace("2026-12-21", "刚刚"), ad.replace("2026-12-21", "2026-12-22"),
    ad.replace("2026-12-21", "2026-02-29"), ad.replace("2026-12-21", "2026-06-20"),
    ad.replace("2026-12-21", "页面收录于 2026-12-21"), ad.replace("4200", "1200"),
    ad.replace("63.82 平", "78 平"), ad.replace("类型：2室", "类型：1室"),
    ad.replace("区域： 南山", "区域： 福田"), ad.replace("小区： 海畔", "小区： 其他"),
    ad.replace("前海整租", "后海整租"), ad.replace("-深圳", "-上海"),
    ad + "\n5400 元/月 押一付一", ad + "\n房屋类型：2室1厅1卫 60 平",
  ]) assert.throws(() => review(text), /58 同城/);
  assert.throws(() => review(ad, { url: row.url.replace("sz.", "sh.") }), /58 同城/);
});

test("58 和安居客的同室数同面积同租金只计一次，跨板块同名需复核", () => {
  const r = review(), other = { ...r, id: "91000000001234" };
  assert.equal(sample([r], [other]).rent.count, 1);
  assert.equal(sample([r], [{ ...other, zone: "南头" }]), undefined);
  assert.equal(sample([{ ...r, whole: true, date: "2026-05-01" }]), undefined);
});
