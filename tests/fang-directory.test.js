const { test } = require("node:test");
const assert = require("node:assert/strict");
const { reviewPages } = require("../scripts/review-home-pages");
const { fangDirectory, matchesDirectory } = require("../scripts/lib/fang-directory");
const { fangListing, portalDistrict } = require("../scripts/lib/home-samples");

const name = "示例花园", code = "sz", district = "南山", plate = "蛇口", directory = "2800012345";
const date = "2026-10-29", at = "2026-12-31T16:08:00Z", root = "https://m.fang.com/";
const saleLink = root + "esf/sz/8_1122334455.html", rentLink = root + "zf/sz/3_123456789.html";
const dealLink = root + "chengjiao/sz/EX_3125678.html";
const listSale = `<a href="${saleLink}?source_page=30">三房 建面:90㎡ 3室1厅 东 示例花园 近地铁 450 万 50000元/㎡</a>`;
const project = `<title>示例花园详情，二手房，租房-深圳手机房天下</title>
  <h1>示例花园</h1>地址 海景路1号 52000 元/㎡ 小区参考价 二手房 租房 ${listSale}
  <a href="${rentLink}?source_page=30">整套出租 5120.00元/月 2室1厅 整租 南山-蛇口 5120 元/月</a>
  物业类型 普通住宅 房屋总数 300户 产权描述 普通住宅产权为70年
  <a href="${dealLink}">示例花园 80.00㎡2室1厅 朝南 /28层 签约时间：${date} 400 万 50000元/㎡</a>`;
const reverse = `<a href="${root}xiaoqu/sz/${directory}.html">示例花园 小区详情</a>`;
const sale = `<title>三房，深圳南山蛇口示例花园二手房3室-房天下</title>
  450万 总价 3室1厅2卫 户型 90㎡ 建筑面积 单价 50000元/平米 楼层 中楼层/28层
  发布 ${date} 小区 示例花园(南山-蛇口) ${reverse} 本月均价 52000元/m² 小区行情周报 本月挂牌均价 150000元/㎡`;
const rent = `<title>示例花园租房__2_整租5120.00元/月_深圳手机房天下</title>
  5120 元/月 2室1厅1卫 整租 65㎡ 面积 示例花园 ${date}更新
  费用明细 5120 租金(元/月) ${reverse} 南山 蛇口 建成 2009年`;
const deal = `<title>深圳南山区蛇口400万2室80.00平米-成交二手房-深圳房天下</title>
  深圳成交二手房 > 南山区成交二手房 > 蛇口成交二手房
  示例花园 2室1厅 80㎡ 成交总价 400万 单价 50000元/平米 日期： ${date} 来源： 市场信息
  小区详情 示例花园 参考均价：52000元/㎡`;
const row = { name, district, plate, code, directory, date, at, url: saleLink, price: 50000, rooms: 3, area: 90 };
const lease = { ...row, url: rentLink, rooms: 2, price: 5120, area: 65 };
const signed = { ...row, url: dealLink, rooms: 2, count: 1, area: 80 };
const check = (item, detail, list = project) => reviewPages([item], file => file === "sz-xiaoqu-" + directory + ".html" ? list : detail);

test("房天下住宅小区与三种逐套明细互证，签约与挂牌仍各计各的", () => {
  const cards = fangDirectory(project, code, name, "深圳");
  assert.deepEqual(cards.map(c => c.kind), ["esf", "zf", "chengjiao"]);
  const ask = check(row, sale).out.get("fang/sz.json")[0];
  assert.equal(ask.amount, 50000);
  assert.equal(ask.refPrice, 52000);
  assert.ok(matchesDirectory(cards, ask, directory));
  assert.equal(check(lease, rent).out.get("fang/sz.json")[0].amount, 5120);
  assert.equal(check(signed, deal).out.get("contracts/sz.json")[0].prices[0].date, date);
  assert.throws(() => check(signed, deal, project.replace(date, "2026-10-28")));
  assert.throws(() => check(signed, deal, project.replace("400 万", "405 万")));
  assert.throws(() => check({ ...row, directory: "../项目" }, sale), /编号/);
  assert.throws(() => check(row, sale, "安全验证" + project), /无法核实/);
});

test("同一挂牌的户型、金额、用途、小区编号或反向链接不一致时停用", () => {
  for (const bad of [
    project.replace("普通住宅", "写字楼"), project.replace("普通住宅", "普通住宅,商用"),
    project.replace("深圳手机", "广州手机"), project.replace("<h1>示例", "<h1>相邻"),
    project.replace("450 万", "460 万"), project.replace("3室", "2室"), project.replace("90㎡", "91㎡"),
    project.replace("50000元/㎡", "50001元/㎡"), project.replace("东 示例花园", "东 另一个花园"),
    project.replace("8_1122", "8_1133"), project.replace("esf/sz", "esf/gz"),
    project.replace(saleLink, "https://example.org/" + saleLink), project.replace("三房", "法拍三房"),
    project.replace(listSale, "") + "猜你喜欢" + listSale, project + listSale.replace("450 万", "460 万"),
  ]) assert.throws(() => check(row, sale, bad));
  for (const bad of [sale.replace("52000", "170000"), sale.replace("52000", "19000"),
    sale.replace(directory, "2800012346"), sale.replace(reverse, ""), sale.replace(date, "1900-01-01")]) {
    assert.throws(() => check(row, bad));
  }
  const [page] = check(row, sale).out.get("fang/sz.json");
  assert.equal(fangListing({ ...page, refPrice: 180000 }, code), null);
});

test("两页只接受同一套总价与面积算出的两个相邻整数，详情保留原刊单价", () => {
  const list = project.replace("90㎡", "109㎡").replace("450 万", "920 万").replace("50000元/㎡", "84404元/㎡");
  const unit = sale.replace("90㎡", "109㎡").replace("450万", "920万").replace("50000元/平米", "84403元/平米");
  const meta = { ...row, price: 84403, area: 109 };
  assert.equal(check(meta, unit, list).out.get("fang/sz.json")[0].amount, 84403);
  for (const invalid of [list.replace("84404", "84405"), list.replace("84404", "84402"),
    list.replace("109㎡", "110㎡"), list.replace("920 万", "919 万"), list.replace("3室", "2室")]) {
    assert.throws(() => check(meta, unit, invalid));
  }
  assert.throws(() => check(lease, rent, project.replaceAll("5120", "5121")));
});

test("签约页容许金额与单位分列，省略详情栏时必须由同一住宅目录逐项确认", () => {
  const spaced = deal.replace("400万 单价 50000元", "<b>400</b> 万 单价 <b>50000</b> 元");
  const full = spaced.replace("小区详情", `<a href="${root}xiaoqu/sz/${directory}.html">小区详情</a>`);
  const compact = spaced.split("小区详情")[0].replace("示例花园 2室1厅 80㎡", "<h1>示例花园 2室1厅 80㎡</h1>") +
    " 小区成交记录 4**万 2室1厅 80平米 50000元/平米";
  for (const valid of [full, compact]) {
    const x = check(signed, valid).out.get("contracts/sz.json")[0];
    assert.equal(x.prices[0].unit, 50000);
    for (const bad of [valid.replace("<b>400</b>", "<b>4**</b>"), valid.replace("<b>50000</b>", "<b>****</b>"),
      valid.replace("市场信息", "参考报价"), valid.replace("成交总价", "成交总价 成交总价"),
      valid.replace("80㎡", "81㎡"), valid.replace("示例花园", "另一个小区")]) {
      assert.throws(() => check(signed, bad));
    }
  }
  assert.throws(() => check(signed, full.replace(directory, "2800012346")));
  assert.throws(() => check({ ...signed, directory: undefined }, compact));
  assert.throws(() => check(signed, compact.replace("<h1>", "<div>").replace("</h1>", "</div>")));
  assert.throws(() => check(signed, compact, project.replace("EX_3125678", "EX_3125679")));
  assert.throws(() => check(signed, compact, project.replace("80.00㎡", "85.00㎡")));
});

test("整租允许区名和板块分列，须对上租金、房屋和完整区位", () => {
  for (const bad of [project.replace("5120.00", "5000.00"), project.replace("南山-", "福田-"),
    project.replace("2室1厅 整租", "3室1厅 整租"), project.replace("整套", "合租")]) {
    assert.throws(() => check(lease, rent, bad));
  }
  for (const bad of [rent.replace("蛇口", "蛇口港"), rent.replace("南山 蛇口", "南山 蛇口 后海"),
    rent.replace("65㎡", "66㎡"), rent.replace("5120 租金", "5100 租金"), rent.replace("更新", "发布")]) {
    assert.throws(() => check(lease, bad));
  }
});

test("珠海按高栏港下属已核对镇归入金湾，其他片区、其他城市不调整", () => {
  assert.equal(portalDistrict("zh", "高栏港", "平沙"), "金湾");
  assert.equal(portalDistrict("zh", "高栏港区", "南水镇"), "金湾");
  assert.equal(portalDistrict("zh", "高栏港", "港区"), "高栏港");
  assert.equal(portalDistrict("gz", "高栏港", "平沙"), "高栏港");
});

test("整租更新日前的路口或地标须与本小区地址逐字一致，不能借用周边推荐", () => {
  const fill = a => rent.replace(name + " " + date, name + " " + a + " " + date) + " 小区位置 地址：" + a;
  for (const a of ["招商东路与后海滨路的交汇处", "蛇口工业八路南端西则", "花园城旁"]) {
    const page = fill(a);
    const item = check(lease, page).out.get("fang/sz.json")[0];
    assert.equal(item.estateId, directory);
    assert.equal(item.amount, 5120);
    assert.equal(item.address, undefined);
    for (const bad of [page.replace("地址：" + a, "地址：其他路口"), page.replace(reverse, ""),
      page + " 地址：" + a, page.replace("小区位置", "周边新房")]) assert.throws(() => check(lease, bad));
  }
  assert.throws(() => check({ ...lease, directory: undefined }, fill("花园城旁")));
  assert.throws(() => check(lease, fill("蛇口工业路转租")));
});

test("房天下整租核对标题中的分期和面积，不能拿冲突面积计算单价", () => {
  const labelled = wording => rent.replace("_整租5120", "_" + wording + "整租5120");
  for (const word of ["示例花园 二期", "示例花园（北区）", "示例花园小区一期", "示例花园 小区（ 南区）", "精装修105平米", "顶层70.50㎡", "朝东77 平方米"]) {
    assert.throws(() => check(lease, labelled(word)));
  }
  assert.equal(check(lease, labelled("精装65.45㎡")).out.get("fang/sz.json")[0].area, 65);
});
