const { test } = require("node:test");
const assert = require("node:assert/strict");
const UnitSites = require("../src/unit_sites");
const { collectOffers, keyFor } = require("../scripts/lib/home-samples");
const { anjukeOffer, fangMobilePage } = require("../scripts/lib/home-offers");
const { checkProjectOutline } = require("../scripts/lib/project-sites");

function offer({ id, area, amount, rooms, total, date, parent, district, zone }) {
  return { code: "sz", id, area, amount, rooms, total, date, name: parent, district, zone, kind: "esf",
    observed: "2027-01-01T07:38:09.413Z", reviewed: true, use: "二手住宅", dateBasis: "发布" };
}

function assemble(fang, offerNames) {
  return collectOffers({ code: "sz", listings: [], apartments: [], fang, offerNames });
}

test("房源标题限定的分期只移动原套，保留同目录其他挂牌，不建立整盘别名", () => {
  for (const r of UnitSites.rows) {
    const row = offer(r), key = keyFor(r.district, r.name, "sz"), parent = keyFor(r.district, r.parent, "sz");
    assert.equal(UnitSites.resolve("sz", row), r);
    const names = new Map();
    const a = assemble([row], names);
    assert.equal(a.get(key).ask.id, r.id);
    assert.equal(a.get(key).ask.count, 1);
    assert.equal(a.has(parent), false);
    assert.equal(names.has(key), false);
    const other = { ...row, id: "8_1012345678", date: "2026-12-21" };
    const b = assemble([row, other], names);
    assert.equal(b.get(key).ask.count, 1);
    assert.equal(b.get(parent).ask.id, other.id);
    assert.equal(names.get(parent), r.parent);
    assert.throws(() => assemble([row, row]), /重复/);
    assert.equal(assemble([{ ...row, rooms: row.rooms + 1 }]).size, 0);
    const h = { sk: "深圳|南山", name: r.name, ids: [r.osm], ask: a.get(key).ask };
    assert.equal(UnitSites.example(h), r);
    assert.equal(UnitSites.example({ ...h, ids: [r.osm, 7] }), null);
    assert.equal(UnitSites.example({ ...h, name: r.parent }), null);
    assert.doesNotThrow(() => checkProjectOutline(h.sk, key, r.name, [r.osm]));
    assert.throws(() => checkProjectOutline(h.sk, key, r.name, [r.osm + 1]), /地块/);
    assert.throws(() => checkProjectOutline(h.sk, parent, r.parent, [r.osm], key), /地块/);
  }
});

test("换城市、改日期、改金额、混入租房或项目编号不能沿用已审房源与楼栋的关系", () => {
  for (const r of UnitSites.rows) {
    const raw = offer(r);
    assert.equal(UnitSites.resolve("gz", { ...raw, code: "gz" }), undefined);
    assert.equal(UnitSites.resolve("sz", { ...raw, kind: "zf" }), undefined);
    for (const change of [{ name: r.name }, { amount: r.amount - 1 }, { date: "2026-12-11" },
      { total: 320 }, { area: r.area + 1 }, { estateId: "2810999999" }, { district: "福田" },
      { zone: "前海" }, { reviewed: false }, { desktop: true }, { use: "商铺" }, { dateBasis: "更新" }]) {
      assert.equal(UnitSites.resolve("sz", { ...raw, ...change }), null);
    }
  }
});

test("重新读取同编号房源时，分期只出现在推荐列表或总盘字段不能恢复已审标题", () => {
  for (const r of UnitSites.rows) {
    const source = { url: `https://m.fang.com/esf/sz/${r.id}.html`, name: r.parent, district: r.district,
      code: "sz", plate: r.zone, at: "2027-01-01T00:00:00Z" };
    const parse = headline => fangMobilePage(`<title>${headline},深圳${r.district}${r.zone}${r.parent}二手房${r.rooms}室-房天下</title>
      ${r.total}万 总价 ${r.rooms}室1厅 户型 ${r.area}㎡ 建筑面积 单价 ${r.amount}元/平米
      发布 ${r.date} 小区 ${r.parent}(${r.district}-${r.zone}) 同小区其它房源 ${r.headline}`, source, "深圳");
    assert.equal(UnitSites.resolve("sz", parse("：" + r.headline)), r);
    assert.equal(parse(r.parent), null);
    assert.equal(parse(r.name + "旁边"), null);
  }
});

function lease({ id, amount, area, date, rooms, parent, district, zone }) {
  return { code: "sz", id, amount, area, date, rooms, name: parent, district, zone,
    at: "2027-01-01T05:00:00Z", detail: true, whole: true };
}

test("明确标注分期或多层的安居客整租只计一次，别墅、同名小区与总盘各自独立", () => {
  for (const r of UnitSites.rentals) {
    const raw = lease(r);
    const key = keyFor(r.district, r.name, "sz"), parent = keyFor(r.district, r.parent, "sz");
    const names = new Map();
    const assembleRent = anjuke => collectOffers({ code: "sz", offerNames: names, listings: [], apartments: [], anjuke });
    const single = assembleRent([raw]);
    assert.equal(single.size, 1);
    assert.equal(single.get(key).rent.count, 1);
    assert.equal(single.get(key).rent.example.id, r.id);
    assert.equal(names.size, 0);
    const other = { ...raw, id: "4874000000012345", amount: 6100 };
    const mixed = assembleRent([raw, other]);
    assert.equal(mixed.size, 2);
    assert.equal(mixed.get(parent).rent.example.id, other.id);
    assert.equal(mixed.get(key).layouts.two.example.amount, r.amount);
    assert.equal(names.get(parent), r.parent);
    assert.throws(() => assembleRent([raw, raw]), /重复/);
    assert.throws(() => checkProjectOutline("深圳|南山", key, r.name, [r.osm, 123]), /地块/);
    const h = { sk: "深圳|南山", ids: [r.osm], name: r.name, ...single.get(key) };
    const wrong = { ...h, ids: [1169319903] };
    assert.equal(UnitSites.leaseExample(h, h.rent.example), r);
    assert.equal(UnitSites.leaseExample(wrong, h.rent.example), null);
    assert.equal(UnitSites.validLeases(h, [h.rent, h.layouts.two]), true);
    assert.equal(UnitSites.validLeases(wrong, [h.rent]), false);
    const original = { sk: h.sk, name: r.parent };
    assert.equal(UnitSites.leaseExample(original, h.rent.example), undefined);
    assert.equal(UnitSites.validLeases(original, [h.rent]), true);
    assert.equal(UnitSites.validLeases({ ...original, name: "别名" }, [h.rent]), false);
    assert.equal(UnitSites.validLeases({ ...original, ids: [r.osm] }, [h.rent]), false);
    assert.equal(UnitSites.validLeases({ ...h, name: r.parent, recent: { 30: { two: h.layouts.two } } }, []), false);
    assert.equal(UnitSites.validLeases(wrong, [{ anjuke: 1, bands: [{ low: h.rent.example }] }]), false);
    assert.equal(UnitSites.validLeases(h, [{ anjuke: 1, bands: {} }]), false);
    for (const changes of [{ amount: 6000 }, { district: "宝安" }, { zone: "前海" }, { name: "碧涛苑" },
      { date: "2026-12-29" }, { rooms: 3 }, { area: r.area + 1 }, { gPage: true }, { housingUse: "公寓" }]) {
      assert.equal(assembleRent([{ ...raw, ...changes }]).size, 0);
    }
  }
});

test("整租复核必须保留明确的住宅属性、楼层及分期，拒收与标题冲突的地址", () => {
  for (const r of UnitSites.rentals) {
    const raw = lease(r), { id, parent, zone, amount, area, date, floors } = r;
    const row = { code: "sz", url: "https://sz.zu.anjuke.com/fangyuan/" + id,
      name: parent, district: "南山", plate: zone, price: amount, at: raw.at };
    const html = `<title>${parent}，${zone}租房，${r.headline || parent} 两居，南山租房-深圳58安居客</title>
      <p>${amount}元/月 2室2厅 ${area}平方米</p><b>整租</b>
      <p>房屋编码：${id}，更新时间：2026年12月${date.slice(-2)}日</p><p>${amount}元/月 付1押2</p>
      <p>户型： 2室2厅1卫 类型： 普通住宅 楼层： 低层(共${floors}层)</p>
      <p>面积： ${area}平方米</p><p>小区： ${parent} (南山 ${zone})</p>`;
    const parse = text => anjukeOffer(text, row, "深圳");
    assert.deepEqual(parse(html), raw);
    assert.equal(parse(html.replace("普通住宅", "公寓")), null);
    assert.equal(parse(html.replace("低层(共" + floors + "层)", "低层(共2层)")), null);
    assert.equal(parse(html.replace(" 两居", " 别墅两居")), null);
    if (r.headline) {
      assert.equal(parse(html.replace("一期", "")), null);
      assert.equal(parse(html.replace("一期", "二期")), null);
      assert.equal(parse(html + "<p>地址 海德三道201号</p>"), null);
    }
  }
});
