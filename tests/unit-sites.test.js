const { test } = require("node:test");
const assert = require("node:assert/strict");
const UnitSites = require("../src/unit_sites");
const { collectOffers, keyFor } = require("../scripts/lib/home-samples");
const { fangMobilePage } = require("../scripts/lib/home-offers");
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
