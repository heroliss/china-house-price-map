const assert = require("node:assert/strict");
const test = require("node:test");
const { checkProjectOutline, projects, districtSites, fangLocalName } = require("../scripts/lib/project-sites");
const { BUILTIN_CITY_CODES } = require("../scripts/lib/cities");
const { celineProject } = require("../scripts/lib/home-offers");
const { normalizeCommName } = require("../src/community_math");
const { collectOffers, keyFor } = require("../scripts/lib/home-samples");

const at = "2026-12-31T08:00:00Z";
const base = { code: "sz", district: "南山", area: 80, rooms: 2, date: "2026-12-01" };
const port = { ...base, kind: "zf", zone: "蛇口", name: "港湾花园", id: "8_1234567890",
  estateId: "2810263822", observed: at, reviewed: true, use: "住宅整租", dateBasis: "更新", amount: 6900 };
const dragon = { ...base, name: "龙城花园", zone: "后海", id: "1234567", estate: "114167",
  amount: 60000, total: 480, use: "住宅", at, detail: true };
const input = { code: "sz", listings: [], apartments: [], excluded: new Set(["南山|港湾花园", "南山|龙城花园"]) };

test("同名目录排重不能抹去已按门牌和项目号独立核对的房源", () => {
  const r = collectOffers({ ...input, fang: [port], kfang: [dragon] });
  assert.equal(r.get("南山|港湾花园").rent.value, 86.3);
  assert.equal(r.get("南山|龙城花园").ask.value, 60000);
  for (const t of [{ estateId: undefined }, { estateId: "2810263821" }, { name: "港湾花园(小区)" }, { zone: "前海" }]) {
    assert.equal(collectOffers({ ...input, fang: [{ ...port, ...t }] }).size, 0);
  }
  for (const t of [{ estate: "115561" }, { name: "龙城花园小区" }, { zone: "南油" }]) {
    assert.equal(collectOffers({ ...input, kfang: [{ ...dragon, ...t }] }).size, 0);
  }
  const second = { ...dragon, estate: "115561", id: "1234577" };
  assert.equal(collectOffers({ ...input, kfang: [dragon, second] }).size, 0);
  assert.equal(collectOffers({ ...input, kfang: [second, dragon] }).size, 0);
});

test("一个房天下项目编号指向不同小区或不同区县时，不给任一地块报价", () => {
  for (const t of [{ name: "港湾花园二期" }, { district: "宝安" }]) {
    const extra = { ...port, ...t, id: "8_1234567891" };
    for (const fang of [[port, extra], [extra, port]]) {
      assert.equal(collectOffers({ ...input, excluded: new Set(), fang }).size, 0);
    }
  }
});

test("通过独立项目号保留的挂牌须对应唯一的原名地块，不随分块或别名转移", () => {
  const covered = new Set(), codes = new Set();
  for (const p of projects) {
    const city = [...BUILTIN_CITY_CODES].find(([, code]) => code === p.code)[0];
    const k = p.district + "|" + p.name, sk = city + "|" + p.district;
    const name = p.mapName || p.name;
    assert.ok(p.address && p.directory.endsWith("/" + p.estate + ".html") && p.evidence.startsWith("https://"));
    covered.add(p.code + "|" + k);
    codes.add(p.code + "|" + p.source + "|" + p.estate);
    checkProjectOutline(sk, k, name, [p.osm]);
    assert.throws(() => checkProjectOutline(sk, k, name, [p.osm + 1]));
    assert.throws(() => checkProjectOutline(sk, k, name, [p.osm, p.osm + 1]));
    assert.throws(() => checkProjectOutline(sk, k, name + "北区", [p.osm]));
    assert.throws(() => checkProjectOutline(sk, "南山|其他小区", "其他小区", [p.osm], k));
  }
  assert.equal(covered.size, projects.length);
  assert.equal(codes.size, projects.length);
});

test("只按复核过的项目号去掉字面相同的区名，保留分期和方位", () => {
  const keys = new Set();
  for (const { code, name, zone, district, estate, osm } of districtSites) {
    const city = [...BUILTIN_CITY_CODES].find(([, c]) => code === c)[0];
    const key = district + "|" + normalizeCommName(name);
    const sk = city + "|" + district;
    keys.add(code + "|" + key);
    const t = { ...port, code, name: name + "(" + district + ")", zone, district, estateId: estate };
    assert.equal(fangLocalName(code, t), name);
    assert.equal(fangLocalName(code, { ...t, name: name + "（" + district + "）" }), name);
    for (const change of [{ zone: "未知" }, { district: "其他" }, { desktop: true }, { sourceName: t.name },
        { estateId: undefined }, { estateId: "1234567890" }, { name: name + "(一期)" }, { name: name + "（北区）" }]) {
      const raw = { ...t, ...change };
      assert.equal(fangLocalName(code, raw), raw.name);
    }
    checkProjectOutline(sk, key, name, [osm]);
    assert.throws(() => checkProjectOutline(sk, key, name, [osm + 1]));
    assert.throws(() => checkProjectOutline(sk, key, name, [osm, osm + 1]));
  }
  assert.equal(keys.size, districtSites.length);
  const t = { ...port, name: "金田花园(南山)", zone: "南山中心区", estateId: "2810258664" };
  const baseKey = "南山|金田花园";
  assert.equal(collectOffers({ ...input, fang: [t] }).get(baseKey).rent.value, 86.3);
  for (const change of [{ estateId: undefined }, { zone: "蛇口" }, { estateId: "1234567890" }]) {
    assert.equal(collectOffers({ ...input, fang: [{ ...t, ...change }] }).has(baseKey), false);
  }
  // Do not override an ambiguous city catalogue or ignore an ID collision.
  assert.equal(collectOffers({ ...input, excluded: new Set([baseKey]), fang: [t] }).size, 0);
  const other = { ...t, name: "金田花园二期", id: "8_1234567891" };
  assert.equal(collectOffers({ ...input, fang: [t, other] }).size, 0);
});

test("分期冲突的目录不按面积调换房源，单独核对的二期仍可用", () => {
  const checks = new Map();
  const listings = [
    { id: "6782470497050296589", n: "海境界家园", district: "南山", sale: [], rent: [] },
    { id: "6581417086545821956", n: "海境界家园(一期)", district: "南山", sale: [], rent: [] },
  ];
  const name = "海境界家园二期", key = keyFor("南山", name);
  const fang = [{ ...port, name, zone: "后海", estateId: "2810137172" }];
  const result = collectOffers({ ...input, checks, listings, fang });
  assert.equal(result.size, 1);
  assert.equal(result.get(key).rent.value, 86.3);
  assert.equal(result.get(key).xfl, undefined);
  assert.equal(checks.get(key).phaseMix, "2027-01-01");
  assert.equal(checks.get(keyFor("南山", "海境界家园一期")).phaseMix, "2027-01-01");
});

test("整租目录漏掉分期时，须回查原单套，不能落在未分期地块", () => {
  const a = { id: "383", region: "南山", name: "南海玫瑰园", rooms: 4, price: 24500, size: 128,
    date: "2026-11-12", updated: "2026-11-12" };
  const b = { ...a, id: "382", price: 52000, size: 244 };
  for (const change of [{ size: 127 }, { price: 26000 }, { rooms: 3 }, { id: "381" }, { updated: "2026-11-14" }]) {
    assert.equal(celineProject({ ...a, ...change }), null);
  }
  const offers = collectOffers({ ...input, catalogue: { at, rows: [a, b] } });
  assert.equal(offers.get(keyFor("南山", "南海玫瑰园二期")).rent.example.id, "383");
  assert.equal(offers.get(keyFor("南山", "南海玫瑰园三期")).rent.example.id, "382");
  assert.equal(offers.has("南山|南海玫瑰园"), false);
});
