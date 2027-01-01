const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const Market = require("../src/market_math");
const { reviewPages } = require("../scripts/review-home-pages");
const { collectOffers, historicalSaleGuides, linkMarket } = require("../scripts/lib/home-samples");
const { assertPublicFields } = require("../scripts/lib/verify-home-markets");
const { encodeMarket, guardReplacement, summarize } = require("../scripts/import-home-markets");
const { prepareRelease, publishFiles } = require("../scripts/promote-home-markets");

const name = "南玻花园";
const saleGuide = { page: 43, number: 1801, street: "蛇口", value: 68000 };
const home = { sk: "深圳|南山", name, ids: [123], saleGuide };
const doc = { schema: 1, city: "深圳", code: "sz", osm: "2026-12-29", homes: [home] };

test("历史参考价只保留深圳原表的行政区、页码、序号和单价，不计入样本", async () => {
  assert.equal(Market.valid(doc, "sz", "深圳"), true);
  assert.equal(await Market.validAsync(doc, "sz", "深圳"), true);
  assert.equal(Market.canLocate(home), false);
  assert.equal(Market.needsCenter(home), false);
  assert.equal(Market.comparable(home), null);
  assertPublicFields(doc);
  const counts = summarize(doc);
  assert.equal(counts.saleGuides, 1);
  for (const k of ["sales", "deals", "observed", "leases", "listings", "paired", "robust", "historic", "shared"]) {
    assert.equal(counts[k], 0, k);
  }
  for (const update of [{ page: 1 }, { number: 1801.5 }, { value: 68001 }, { street: "" }, { number: 3596, page: 84 }]) {
    assert.equal(Market.validSaleGuide({ ...saleGuide, ...update }, "sz", "南山"), false);
  }
  for (const [page, number, district] of [[1, 1, "罗湖"], [1, 33, "罗湖"], [2, 34, "罗湖"], [84, 3595, "前海"]]) {
    assert.equal(Market.validSaleGuide({ ...saleGuide, page, number }, "sz", district), true);
  }
  for (const update of [{ ids: [1, 2] }, { name: "职工宿舍" }, { sk: "深圳|龙华" }]) {
    assert.equal(Market.valid({ ...doc, homes: [{ ...home, ...update }] }, "sz", "深圳"), false);
  }
  assert.equal(Market.validSaleGuide(saleGuide, "gz", "南山"), false);
  assert.throws(() => assertPublicFields({ ...doc, homes: [{ ...home, saleGuide: { ...saleGuide, phone: "禁止发布" } }] }));
  assert.throws(() => historicalSaleGuides({ ...Market.saleEdition, rows: Array(3595).fill([]) }), /版本或内容/);
  assert.throws(() => guardReplacement(doc, { ...doc, homes: [] }), /saleGuides/);
});

test("历史参考的名称与唯一地块须严格相同，别名不能借用", () => {
  const binding = { records: new Map(), offers: new Map(), guides: new Map(),
    saleGuides: new Map([["南山|" + name, { name, guide: saleGuide }]]) };
  const match = (...names) => linkMarket([{ sk: "深圳|南山", norm: name,
    points: names.map((n, i) => ({ x: 10, y: 10, row: [11390000, 2250000, n, i + 123] })) }], 1, binding);
  assert.deepEqual(match(name), [home]);
  assert.deepEqual(match(name + "东区"), []);
  assert.deepEqual(match(name, name), []);
});

function release(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "house-publish-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const base = path.join(root, "data/home-markets");
  const input = path.join(root, "candidate");
  const output = path.join(base, "sz.json");
  const file = path.join(input, "sz.json");
  for (const dir of [base, input, path.join(root, "data/osm")]) fs.mkdirSync(dir, { recursive: true });
  const before = encodeMarket(doc);
  const next = encodeMarket({ ...doc, homes: [{ ...home, ids: [124] }] });
  fs.writeFileSync(output, before);
  fs.writeFileSync(file, next);
  fs.writeFileSync(path.join(root, "data/osm/index.json"), "{}");
  const prepare = (check = () => {}) => prepareRelease(root, input, ["sz"], check);
  return { prepare, next, before, output, file };
}

test("完整核对后仅替换已验字节，候选目录后续写入不能混入", t => {
  const { prepare, next, before, output, file } = release(t);
  const changes = prepare((root, get) => assert.equal(get("data/home-markets/sz.json").homes[0].ids[0], 124));
  assert.equal(fs.readFileSync(output, "utf8"), before);
  fs.writeFileSync(file, "{}");
  publishFiles(changes);
  assert.equal(fs.readFileSync(output, "utf8"), next);
  fs.writeFileSync(file, next);
  assert.deepEqual(prepare(), []);
});

test("候选分片重复键、验证失败或提交前原文变化均不覆盖", t => {
  const { prepare, next, before, output, file } = release(t);
  assert.throws(() => prepare(() => { throw Error("区位核对失败"); }), /区位/);
  const plan = prepare();
  fs.writeFileSync(file, '{"code":"隐藏内容",' + next.slice(1));
  assert.throws(() => prepare(), /重复键/);
  assert.equal(fs.readFileSync(output, "utf8"), before);
  fs.writeFileSync(output, "保留新值");
  assert.throws(() => publishFiles(plan), /已修改/);
  assert.equal(fs.readFileSync(output, "utf8"), "保留新值");
});

test("多分片提交在途中失败可恢复已写入的原文并清理临时文件", t => {
  const { prepare, output, before } = release(t);
  const plan = prepare();
  const other = output + ".other";
  fs.writeFileSync(other, "二");
  plan.push({ target: other, text: "三", before: "二" });
  const move = fs.renameSync;
  t.mock.method(fs, "renameSync", (file, target) => {
    if (target === other) throw Error("模拟磁盘错误");
    move(file, target);
  });
  assert.throws(() => publishFiles(plan), /模拟磁盘错误/);
  assert.equal(fs.readFileSync(output, "utf8"), before);
  assert.equal(fs.readFileSync(other, "utf8"), "二");
  assert.equal(fs.readdirSync(path.dirname(output)).length, 2);
});

test("不覆盖其他进程留下的文件，回滚异常时保留原分片", t => {
  const { prepare, output, before } = release(t);
  const plan = prepare();
  const backup = output + "." + process.pid + ".previous";
  fs.writeFileSync(backup, "旧文件");
  assert.throws(() => publishFiles(plan), { code: "EEXIST" });
  assert.equal(fs.readFileSync(backup, "utf8"), "旧文件");
  assert.equal(fs.readFileSync(output, "utf8"), before);
  fs.unlinkSync(backup);
  const other = output + ".other";
  fs.writeFileSync(other, "二");
  plan.push({ target: other, text: "三", before: "二" });
  const move = fs.renameSync;
  t.mock.method(fs, "renameSync", (file, target) => {
    if (target === other || file === backup) throw Error("模拟失败");
    move(file, target);
  });
  assert.throws(() => publishFiles(plan), /回滚未完成/);
  assert.equal(fs.readFileSync(backup, "utf8"), before);
  assert.equal(fs.readFileSync(other, "utf8"), "二");
});

test("商住项目只接受有同街道住宅依据的明示普通住宅整租", () => {
  const name = "兰园商住楼", key = "南山|" + name;
  const item = { id: "4200000000000891", code: "sz", name, district: "南山", plate: "蛇口",
    price: 10800, at: "2026-12-18T12:00:00+08:00" };
  const html = `<title>${name}，蛇口租房，三居，南山租房-深圳58安居客</title>
    <p>10800元/月 3室2厅 152.03平方米</p><b>整租</b>
    <h3>房屋信息</h3><p>房屋编码：${item.id}，更新时间：2026年11月16日</p>
    <p>10800元/月 付1押2</p><p>户型： 3室2厅2卫</p><p>面积： 152.03平方米</p>
    <p>楼层： 中楼层</p><p>朝向： 朝南</p><p>类型： 普通住宅</p>
    <p>小区： ${name} (南山 蛇口)</p>`;
  const review = content => reviewPages([{ ...item, url: Market.anjukeLink("sz", item) }], () => content).out.get("anjuke/sz.json");
  const anjuke = review(html);
  assert.equal(anjuke[0].housingUse, "普通住宅");
  for (const alt of ["办公", "公寓", "商用"]) assert.throws(() => review(html.replace("普通住宅", alt)));
  const guides = new Map([[key, { street: "招商街道", page: 159, values: [null, 70, null] }]]);
  const saleGuides = new Map([[key, { name, guide: { street: "招商", number: 1893, value: 68000, page: 45 } }]]);
  const collect = opts => collectOffers({ code: "sz", anjuke, guides, saleGuides, apartments: [], listings: [], ...opts });
  assert.equal(collect().get(key).layouts.three.value, 10800);
  for (const update of [
    { guides: null }, { guides: new Map([[key, { street: "蛇口街道" }]]) }, { saleGuides: null },
    { anjuke: [{ ...anjuke[0], housingUse: "公寓" }] }, { anjuke: [{ ...anjuke[0], gPage: true }] },
    { anjuke: [{ ...anjuke[0], name: "兰园(商住楼)" }] }, { excluded: new Set([key]) },
  ]) assert.equal(collect(update).size, 0);
  const match = (street, n = 1) => linkMarket([{ sk: "深圳|南山", norm: name,
    points: Array.from({ length: n }, (_, i) => ({ x: 10, y: 10, row: [11390000, 2250000, name, 103 + i] })) }], 1,
  { records: new Map(), offers: collect(), guides: new Map([[key, { ...guides.get(key), street }]]), saleGuides });
  const h = match("招商街道")[0];
  assert.equal(h.saleGuide.number, 1893);
  assert.equal(h.rent.anjuke, 1);
  assert.throws(() => match("蛇口街道"), /商住项目/);
  assert.throws(() => match("招商街道", 2), /商住项目/);
});

function withLookup(t) {
  const { linkedToken } = require("../scripts/lib/home-lookup");
  const fixture = release(t);
  const extra = { ...doc, homes: [] };
  extra.token = linkedToken(extra);
  const output = path.join(path.dirname(path.dirname(fixture.output)), "home-lookup", "sz.json");
  const input = path.join(path.dirname(fixture.file), "lookup", "sz.json");
  fs.mkdirSync(path.dirname(input));
  fs.writeFileSync(input, encodeMarket(extra));
  const main = encodeMarket({ ...JSON.parse(fixture.next), lookup: extra.token });
  fs.writeFileSync(fixture.file, main);
  return { ...fixture, child: { input, output, extra }, main };
}

test("首发查价与原行情一并核验，拒绝混用、重复键和核验后写入", t => {
  const { prepare, output, main, child: { input, output: target, extra } } = withLookup(t);
  assert.equal(fs.existsSync(target), false);
  fs.writeFileSync(input, encodeMarket({ ...extra, osm: "2026-12-25" }));
  assert.throws(() => prepare(), /查价目录混用/);
  fs.writeFileSync(input, '{"city":"其他",' + encodeMarket(extra).slice(1));
  assert.throws(() => prepare(), /查价目录混用/);
  fs.writeFileSync(input, encodeMarket(extra));
  const plan = prepare((root, json) => {
    assert.deepEqual(json("data/home-lookup/sz.json"), extra);
    assert.equal(json("data/home-markets/sz.json").lookup, extra.token);
  });
  assert.equal(plan.length, 2);
  assert.equal(plan[1].before, null);
  fs.writeFileSync(input, "{}");
  publishFiles(plan);
  assert.equal(fs.readFileSync(output, "utf8"), main);
  assert.equal(fs.readFileSync(target, "utf8"), encodeMarket(extra));
  fs.writeFileSync(input, encodeMarket(extra));
  assert.deepEqual(prepare(), []);
  fs.writeFileSync(target, encodeMarket({ ...extra, osm: "2026-12-27" }));
  assert.throws(() => prepare(), /原查价目录不一致/);
});

test("首发查价如后续写入失败，撤回新分片并恢复已有行情", t => {
  const { prepare, before, output, child } = withLookup(t);
  const other = output + ".other";
  fs.writeFileSync(other, "原值");
  const plan = prepare();
  plan.push({ target: other, before: "原值", text: "新值" });
  const rename = fs.renameSync;
  t.mock.method(fs, "renameSync", (file, target) => {
    if (target === other) throw Error("最后一步写入失败");
    rename(file, target);
  });
  assert.throws(() => publishFiles(plan), /最后一步/);
  assert.ok(!fs.existsSync(child.output));
  assert.equal(fs.readFileSync(output, "utf8"), before);
  assert.deepEqual(fs.readdirSync(path.dirname(child.output)), []);
});
