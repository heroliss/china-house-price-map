const { test } = require("node:test");
const assert = require("node:assert/strict");
const { reviewPages } = require("../scripts/review-home-pages");
const { trendPrices } = require("../scripts/lib/home-samples");
const { trendUrl, trendSeries, validTrend, validPastTrend, choose, coverage } = require("../src/market_math");

const row = {
  code: "sz", district: "南山", name: "示范花园", plate: "蛇口", at: "2027-01-12T04:00:00Z",
  url: "https://mfang.58.com/sz/xinfang/xq100001234/fangjia/", price: 51025.77, month: "2027-01",
};
const page = `示范花园房价走势，示范花园近36个月二手房房价查询-深圳58同城爱房
示范花园
参考价格 55000元/m²
物业类型 住宅
土地使用年限 70年
区县 南山
街镇 蛇口
地址 南山-蛇口 示例路
示范花园房价走势
示范花园1月份二手房均价 51025.77元/㎡ ， 环比数据
示范花园近36个月房价均价查询
2026年11月
52000 元/㎡
- 持平
2026年12月
51000 元/㎡
1.92%
2027年01月
51025.77 元/㎡
0.05%
示范花园周边小区房价走势
2027年01月
62000 元/㎡`;

function parse(text = page, patch = {}) {
  const { out } = reviewPages([{ ...row, ...patch }], file => {
    assert.equal(file, "sz-wuba-monthly-100001234.txt");
    return text;
  });
  assert.deepEqual([...out.keys()], ["monthly/sz.json"]);
  return out.get("monthly/sz.json")[0];
}

test("月均参考以显式年月、分月序列和摘要共同核对，忽略页头与附近项目", () => {
  const r = parse();
  assert.equal(r.summary, row.price);
  const [t] = trendPrices([r], "sz").values();
  assert.equal(trendUrl(t, "sz"), row.url);
  assert.deepEqual(trendSeries(t), [
    { date: "2026-11", value: 52000 }, { date: "2026-12", value: 51000 }, { date: "2027-01", value: 51026 },
  ]);
  assert.equal(t.count, undefined);
  const extra = Array.from({ length: 10 }, (_, i) => "2026年" + (i + 1) + "月\n54000 元/㎡\n").join("");
  const replaced = page.replace("2026年11月", extra + "2026年11月");
  assert.equal(parse(replaced).points.length, 13);
  assert.equal(parse(replaced.replace("2026年1月", "2025年12月\n53000 元/㎡\n2026年1月")).points.length, 13);
});

test("拒绝月份断档、末期错价、用途不明及标题或位置有冲突的月均价", () => {
  for (const [a, b] of [
    ["2026年11月", "2026年10月"], ["2026年12月", "2027年01月"], ["51025.77 元", "51025.78 元"],
    ["51025.77元", "51025.78元"], ["51000 元/㎡", "待定"], ["住宅", "公寓"], ["70年", "40年"],
    ["南山-蛇口", "南山-其他"], ["街镇 蛇口", "街镇 蛇口\n街镇 南头"], ["深圳58", "广州58"],
    ["示范花园周边小区", "其他小区"], ["近36个月房价均价查询", "近12个月房价均价查询"],
  ]) assert.throws(() => parse(page.replace(a, b)), a);
  for (const patch of [
    { price: 55000 }, { name: "示范花园二期" }, { month: "2026-01" }, { at: "2026-12-30T17:00:00Z" },
    { district: "罗湖" }, { plate: "南头" }, { code: "gz" }, { url: row.url + "?from=other" },
    { url: row.url.replace("/sz/", "/sh/") }, { url: row.url.replace("/xq", "/../xq") },
  ]) assert.throws(() => parse(page, patch), JSON.stringify(patch));
});

test("历史月表只作对照，要求唯一地块、准确地址及 36 个月完整原表", () => {
  const prefix = Array.from({ length: 33 }, (_, i) => {
    const month = new Date(Date.UTC(2024, 1 + i, 1));
    return month.getUTCFullYear() + "年" + (month.getUTCMonth() + 1) + "月\n52500 元/㎡\n";
  }).join("");
  const full = page.replace("2026年11月", prefix + "2026年11月").split("示范花园周边小区")[0];
  const parseHistory = (text, patch = {}) => reviewPages([{
    ...row, at: "2027-04-01T01:00:00Z", historyOsm: 798, address: "示例路", ...patch,
  }], () => text).out.get("monthly-history/sz.json")[0];
  const r = parseHistory(full);
  const [{ id, series }] = trendPrices([r], "sz", new Set(), true).values();
  assert.equal(id, 798);
  assert.equal(series.points.length, 13);
  assert.equal(trendUrl(series, "sz"), row.url);
  assert.ok(!validTrend(series, "sz") && validPastTrend(series, "sz"));
  assert.throws(() => trendPrices([r], "sz"));
  assert.throws(() => parseHistory(page));
  assert.throws(() => parseHistory(full.replace("2024年6月", "2024年4月")));
  for (const patch of [{ at: row.at }, { at: "2027-06-01T00:00:00Z" }, { historyOsm: 0 }, { address: "其他路" }]) {
    assert.throws(() => parseHistory(full, patch));
  }
  const h = { pastTrend: series };
  assert.equal(choose(h, null), null);
  assert.equal(choose(h, null, "observed"), null);
  assert.equal(coverage([{ market: h, estimated: true }], "two", "auto").trends, 0);
});
