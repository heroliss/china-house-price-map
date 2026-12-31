const test = require("node:test");
const assert = require("node:assert/strict");
const { createSourceClient, normalizeChange, parsePrice } = require("../scripts/lib/sources");
const { parseCityPage, parseDistrictRows } = require("../scripts/lib/creprice");
const { parseGotohuiCityDetail, parseDistrictLinks } = require("../scripts/lib/gotohui");
const { mergeAllDistrictRecords } = require("../scripts/update-china-data");
const { parse, query } = require("../src/micro_geo");
const { classifyMicroPoiTags, wgs84ToGcj02Coord, gcj02ToWgs84Coord } = require("../src/xiaoqu_parser");

test("拒绝非价格，保留零涨跌和负号", () => {
  assert.equal(parsePrice("12,345 元/㎡"), 12345);
  for (const text of ["--", "暂无", "2026年12月", "1.5万", "0", "-6700"]) assert.equal(parsePrice(text), null);
  assert.equal(normalizeChange("持平"), "--%");
  assert.equal(normalizeChange("0%"), "+0.00%");
  assert.equal(normalizeChange("1.5%", "price-down"), "-1.50%");
});

test("城市汇总与区县行允许嵌套标记，空值不能串到下一行", () => {
  const page = '<p>平均房价 <span class="cont_tim">（2026年11月挂牌）</span><span>12,345</span> 元/㎡ 环比：<em class="green">0.1%</em></p>' +
    '<table><tr><td><a href="/district/x.html?city=test">旧区</a></td><td>--</td><td></td></tr>' +
    '<tr><td><a href="/district/y.html?city=test">测试区</a></td><td>3,400</td><td><span class="green">1.3%</span></td></tr></table>';
  const result = parseCityPage({ name: "测试市", districts: true }, page);
  assert.equal(result.cityPrice, 12345);
  assert.equal(result.cityMom, "-0.10%");
  assert.deepEqual(parseDistrictRows(page).map(r => [r.name, r.price, r.mom]), [["测试区", 3400, "-1.30%"]]);
  assert.throws(() => parseCityPage({ name: "测试市" }, "请验证"));
});

test("滑块提示即使不含验证码字样也立即暂停该来源，保留其他来源", async t => {
  t.mock.method(console, "warn", () => {});
  const sent = [];
  const client = createSourceClient(async url => {
    sent.push(String(url));
    return new Response(sent.length === 1 ? "<html>请完成下列验证后继续：</html>" : "正常");
  });
  const get = name => client.fetchText("https://" + name + ".invalid/", { jitterMs: 0 });
  await assert.rejects(get("a"), { blocked: true });
  await assert.rejects(get("a"), { blocked: true });
  assert.equal(await get("b"), "正常");
  assert.deepEqual(sent, ["https://a.invalid/", "https://b.invalid/"]);
});

test("JSON 包装的 HTML 正确解包，限制页暂停同来源且只告警一次", async t => {
  // 断言模拟来源的警告，避免 GitHub Actions 把测试样例当成本次更新的故障。
  const warnings = t.mock.method(console, "warn", () => {});
  let calls = 0;
  const client = createSourceClient(async () => {
    if (++calls === 1) return Response.json("<p>测试</p>");
    return new Response("请输入验证码");
  });
  const get = () => client.fetchText("https://example.invalid/", { jitterMs: 0 });
  assert.equal(await get(), "<p>测试</p>");
  await assert.rejects(get(), { blocked: true });
  await assert.rejects(get(), { blocked: true });
  assert.equal(calls, 2);
  assert.equal(warnings.mock.callCount(), 1);
  assert.match(warnings.mock.calls[0].arguments[0], /^::warning::example\.invalid .*验证页/);
});

test("区县列表分别识别旧版表格和新版卡片，同比分列", () => {
  const row = '<tr class="housing-ranking-row"><td><a href="https://fangjia.gotohui.com/fjdata-123" class="housing-name" title="甲区">甲区</a></td><td><span class="housing-value">9,300</span><span class="housing-yoy">-7%</span></td></tr>';
  const link = '<a class="fj-city is-sub " href="https://fangjia.gotohui.com/fjdata-124" title="乙区"><b>12,000</b><em>4%</em><em class="fj-city-mom price-down">0.8%</em></a>';
  assert.equal(parseDistrictLinks(row)[0].mom, "--%");
  const record = parseGotohuiCityDetail(row + link);
  assert.deepEqual(record.districts.map(d => [d.name, d.price, d.mom]), [["甲区", 9300, "--%"], ["乙区", 12000, "-0.80%"]]);
});

test("数据源不可用时不丢区县基准和独立指标，不重复校准旧值", () => {
  const old = { "甲|北城区": { price: 11000, realDistrictFundamentals: true, peakPrice: 12500,
    source: "禧泰数据", fetchedAt: "2026-01-01", trendKey: "dist:甲|北城", newPrice: 11100, newPriceEstimated: false } };
  const meta = () => ({ ratioInfo: { ratio: 1.2, count: 3, hasEvidence: true } });
  const areas = new Set(["甲|北城"]);
  const fallback = mergeAllDistrictRecords({}, { "甲|北城": { price: 6000 } }, {}, "2026-02-01", meta, old, areas);
  assert.deepEqual(fallback.districtRecords["甲|北城区"], old["甲|北城区"]);
  assert.equal(fallback.districtRecords["甲|北城"], undefined);
  const fresh = mergeAllDistrictRecords({ "甲|北城区": [11500, "+0.1%"] }, {}, {}, "2026-02-01", meta, old, areas).districtRecords["甲|北城区"];
  assert.equal(fresh.price, 11500);
  assert.equal(fresh.newPrice, 11100);
  assert.equal(fresh.peakPrice, 12500);
  assert.equal(fresh.trendKey, "dist:甲|北城");
  assert.equal(fresh.fundamentalsAt, "2026-01-01");
});

test("住宅边界按面积取中心，去重，拒绝残缺响应和过大视野", () => {
  const geometry = [[0,0],[1,0],[2,0],[2,4],[0,4],[0,0]].map(([lon, lat]) => ({ lon, lat }));
  const block = { tags: { name: "示例", landuse: "residential" }, geometry };
  const school = { tags: { name: "学校", amenity: "school" }, center: { lon: 10, lat: 10 } };
  const data = parse({ elements: [block, block, school, school, {}] }, (x, y) => [x, y], classifyMicroPoiTags);
  assert.equal(data.res.length, 1);
  assert.equal(data.pois.length, 1);
  assert.deepEqual(data.res[0].center, [1, 2]);
  assert.throws(() => parse({ elements: [], remark: "timeout" }));
  assert.throws(() => query(-1, -1, 1, 1));
  assert.match(query(22, 114, 22.03, 114.03), /residential/);
  const [lon, lat] = gcj02ToWgs84Coord(...wgs84ToGcj02Coord(114, 22.5));
  assert.ok(Math.abs(lon - 114) + Math.abs(lat - 22.5) < 0.0001);
});

test("房天下只取本市区县链接，不能穿过缺价项借用下行房价", () => {
  const { parseFangDistrictRows } = require("../scripts/lib/fang");
  const li = (slug, name, price) => `<li><a href="https://m.fang.com/fangjia/${slug}/"><h3>${name}</h3>
    <div class="price"><span>${price}</span> 元/㎡</div><span class="jt-up">1.28%</span></a></li>`;
  const html = li("sz_list_85", "福田", "暂无") + li("sz_list_87", "南山", "91,234") +
    li("sz_list_87_9999", "科技园", "43000") + li("gz_list_1", "天河", "30000");
  const rows = parseFangDistrictRows(html, "sz");
  assert.deepEqual(rows.map(r => [r.name, r.price]), [["南山", 91234]]);
});

test("零次重试也会发出首次请求并处理返回值", async () => {
  const client = createSourceClient(async () => new Response("ok"));
  assert.equal(await client.fetchText("https://example.org/", { retries: 0, jitterMs: 0 }), "ok");
});

test("区县链接和商圈只接受当前来源层级，缺价不借下一行数字", () => {
  const { readDistrictLinks, findDistrictLink, readMarketPlates } = require("../src/xiaoqu_parser");
  const link = (slug, body) => `<li><a href="https://m.fang.com/fangjia/${slug}/">${body}</a></li>`;
  const plate = (name, price) => `<h3>${name}</h3><div class="price"><span>${price}</span>元/㎡</div>`;
  const list = readDistrictLinks(
    link("sz_list_87", plate("南山", "81,234")) + link("sz_list_85", "福田 74000元/㎡") +
    link("sz_list_999", "南山周边") + link("sz_list_87_1", "后海") + link("gz_list_9", "南沙"), "sz"
  );
  assert.equal(list.length, 2);
  assert.deepEqual(findDistrictLink(list, "南山区"), { dn: "南山", du: "sz_list_87", fp: 81234 });
  assert.equal(findDistrictLink(list, "福田区").fp, 74000);
  assert.equal(findDistrictLink(list, "山南山区"), null);
  assert.equal(findDistrictLink([...list, { dn: "南山", du: "sz_list_100" }], "南山区"), null);
  const html = link("sz_list_87_1", plate("甲", "暂无")) + link("sz_list_87_2", plate("乙", "50,000")) +
    link("sz_list_88_3", plate("丙", "40,000")) + link("gz_list_87_4", plate("丁", "30,000"));
  assert.deepEqual(readMarketPlates(html, "sz_list_87", 1.2),
    [{ n: "乙", u: "sz_list_87_2", p: 60000, rp: 50000 }]);
});
