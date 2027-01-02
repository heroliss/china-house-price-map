const { test } = require("node:test");
const assert = require("node:assert/strict");
const Market = require("../src/market_math");
const { shCard, shId, shPair, shQuote, refreshShanghai, includeShanghai } = require("../scripts/lib/shanghai-board");
const { shanghaiOffers } = require("../scripts/lib/home-samples");
const { reviewPages } = require("../scripts/review-home-pages");

const name = "示例花园", id = "10000000001111", at = "2027-01-02";
const url = "https://zfzl.fgj.sh.gov.cn/information/housePropertyInfo.html?flag=0&houseid=" + id;
const list = "整租-示例花园-二居室\n72.50m²/示例街道\n浦东新区经纪机构示例\n6000 元/月";
const text = "房源信息 整租・示例花园・二居室 面积 72.5m² 户型 二居室 浦东新区 示例街道 挂牌信息 经纪机构 " +
  "委托(经营合同)开始日期：2026-12-01 委托(经营合同)截至日期：2027-02-01 6000 元/月";
const row = { code: "sh", district: "浦东", name, url,
  listAt: "2027-01-02T08:00:00+08:00", at: "2027-01-02T09:00:00+08:00" };

function checked(values = {}) {
  const files = new Map([[`sh-rent-${id}-list.txt`, list], [`sh-rent-${id}.txt`, text]]);
  return reviewPages([{ ...row, ...values }], key => files.get(key)).out.get("shanghai-board/sh.json")[0];
}

function sample(entries) {
  return [...shanghaiOffers("sh", entries, new Set()).values()][0];
}

function valid(fields, code = "sh", sk = "上海|浦东新") {
  const city = sk.split("|")[0];
  return Market.valid({ schema: 1, code, city, osm: "2026-12-29",
    homes: [{ sk, name, ids: [20], center: [12150000, 3120000], ...fields }] }, code, city);
}

test("上海公示整租逐套核对两页和委托期，页面编号、街道、室数、面积、金额、委托主体均须一致", () => {
  const c = shCard(list, url);
  assert.equal(c.id, id);
  const x = checked();
  assert.deepEqual(x, { ...c, start: "2026-12-01", end: "2027-02-01", at, listed: at });
  assert.equal(Market.shBoardLink("sh", shQuote(x, "sh")), url);
  assert.equal(Market.shBoardLink("sz", shQuote(x, "sh")), "");
  for (const value of [url + "&id=1", url + "#", url.replace("flag=0", "flag=1"), url.replace(id, "001"), url.replace(".cn/", ".cn.a/")]) {
    assert.equal(shId(value), null);
  }
  for (const [a, b] of [["示例花园", "示例花园二期"], ["浦东新区", "杨浦区"], ["示例街道", "其他街道"],
    ["二居室", "一居室"], ["72.5m", "75m"], ["6000", "6500"], ["经纪机构", "代理经租"],
    ["2026-12-01", "2027-01-03"], ["2027-02-01", "2027-01-01"], ["2027-02-01", "----"],
    ["2027-02-01", "2027-02-29"], ["委托(经营合同)截至日期", "发布日期"]]) {
    assert.equal(shPair(c, text.replace(a, b), url, at, at), null, a + "→" + b);
  }
  for (const more of ["房源已下架", "合租", "登录后查看", " 6000 元/月", text]) {
    assert.equal(shPair(c, text + " " + more, url, at, at), null);
  }
  assert.equal(shPair(c, text, url + "1", at, at), null);
  assert.equal(shPair(c, text, url, "2026-12-25", at), null);
  assert.throws(() => checked({ date: "2026-12-01" }));
  assert.throws(() => checked({ district: "静安" }));
  assert.throws(() => checked({ listAt: "2027-01-02T10:00:00+08:00" }));
  assert.throws(() => checked({ name: "示例花园二期" }));
});

test("上海整租列表只收住宅和合理整租金额，更新只允许同一套更晚复核", () => {
  for (const value of ["示例花园1号楼", "示例花园商铺", "酒店公寓", "示例花园别墅", "示例路123弄", "1-203号"]) {
    assert.equal(shCard(list.replace(name, value), url), null);
  }
  for (const [old, value] of [["整租", "合租"], ["6000", "60"], ["72.50", "0"], ["元/月", "元/天"], ["浦东新区", "海曙区"]]) {
    assert.equal(shCard(list.replace(old, value), url), null);
  }
  const x = checked(), newer = { ...x, at: "2027-01-03", amount: 6100 };
  const refresh = next => refreshShanghai("sh", "shanghai-board", [x], next);
  for (const change of [{ district: "黄浦" }, { name: name + "二期" }, { street: "其他" }, { rooms: 4 },
    { area: 75 }, { end: at }, { listed: "2027-01-05" }, { detail: "额外字段" }]) {
    assert.throws(() => refresh([{ ...newer, ...change }]));
  }
  assert.throws(() => refresh([x]));
  assert.throws(() => refresh([newer, newer]));
  assert.deepEqual(refresh([newer]), [newer]);
  assert.deepEqual(refresh([]), [x]);
});

test("公示委托独立于带日期的挂牌和无日期平台样本，不参与近期筛选、买租配对或周边估算", () => {
  const x = checked(), second = { ...x, id: "10000000001112", amount: 6500 };
  const pair = sample([x, second, { ...x, id: "10000000001113", amount: 6250, area: 74 }]);
  const h = includeShanghai(undefined, pair, name);
  assert.equal(valid(h), true);
  assert.equal(h.rent.count, 3);
  assert.equal(h.layouts.two.value, 6250);
  assert.equal(Market.hasDates(h.rent), false);
  assert.equal(Market.needsCenter(h), true);
  assert.equal(Market.comparable(h), null);
  assert.equal(Market.forWindow(h, 30).rent, undefined);
  assert.equal(Market.forWindow(h, 90).layouts, undefined);
  assert.equal(includeShanghai(undefined, pair, name + "二期"), undefined);
  const prior = { xfl: "3000000000000000001", rent: { ...h.rent, count: 1, min: 82.8, max: 82.8, value: 82.8,
    example: { ...h.rent.example, source: "xfl", id: "3000000000000000002", area: 72.5, amount: 6000 } } };
  delete prior.rent.example.mandate;
  delete prior.rent.shBoard;
  delete prior.rent.areas;
  const separate = includeShanghai(prior, pair, name);
  assert.equal(valid(separate), true);
  assert.equal(separate.rent, prior.rent);
  assert.equal(Market.entrustedGroup(separate), pair.group);
  assert.equal(Market.forWindow(separate, 30).entrusted, undefined);
  assert.equal(sample([x, { ...second, street: "其他街道" }]), undefined);
  assert.throws(() => sample([x, x]));
});

test("不能伪造上海公示的来源、委托日期、位置、样本总数或登录后内容", () => {
  const h = sample([checked()]).group;
  assert.equal(valid(h), true);
  assert.equal(valid(h, "sz", "深圳|南山"), false);
  assert.equal(valid(h, "sh", "上海|杨浦区外"), false);
  assert.equal(valid({ ...h, ids: [20, 21] }), false);
  assert.equal(valid({ ...h, entrusted: h }), false);
  assert.equal(valid({ ...h, xfl: "3000000000000000001" }), false);
  for (const change of [{ id: "../" }, { source: "xfl" }, { date: at }, { mandate: null },
    { mandate: { ...h.rent.example.mandate, type: "未知" } }, { mandate: { ...h.rent.example.mandate, end: "2027-01-01" } }]) {
    assert.equal(valid({ ...h, rent: { ...h.rent, example: { ...h.rent.example, ...change } } }), false);
  }
  assert.equal(valid({ ...h, rent: { ...h.rent, shBoard: 2 } }), false);
  assert.equal(valid({ ...h, rent: { ...h.rent, first: at, last: at } }), false);
});
