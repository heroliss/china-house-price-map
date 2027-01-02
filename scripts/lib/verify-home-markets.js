const assert = require("node:assert/strict");
const path = require("node:path");
const { nameLinks, outlineLinks } = require("./name-links");
const fs = require("node:fs");
const { BUILTIN_CITY_CODES } = require("./cities");
const HomeMarket = require("../../src/market_math");
const park = require("../../src/suzhou_park");
const { usageRecords } = require("./market-areas");
const { numberedSite } = require("./numbered-homes");
const { normalizeCommName, homeAnchor } = require("../../src/community_math");
const { loadChinaFeatures } = require("../../src/china_map_shared");
const { buildProjection } = require("../../src/simple_map_core");
const { MAP_BOX } = require("../../generate_china_map");
const { locateCities, summarize } = require("../import-home-markets");
const { linkedToken, eligibleName, parkReview } = require("./home-lookup");
const { keyFor } = require("./home-samples");
const { agencyAddresses } = require("./agency-records");

// Explicit field allowlists keep page content, contact details, credentials
// and any other unreviewed information out of the public snapshots.
function leaseGroups(h) {
  return Object.values(h.layouts || {}).flatMap(g => [g, ...(g.bands || [])]);
}

function offerViews(h) {
  return [h, ...(h.entrusted ? [h.entrusted] : []), ...(h.unphased || []).map(ask => ({ ask })), ...Object.values(h.recent || {}).map(({ ask, rent, ...layouts }) => ({ ask, rent, layouts }))];
}

function assertPublicFields(doc) {
  function only(obj, fields) {
    if (obj == null) return;
    const keys = fields.split(" ");
    for (const key of Object.keys(obj)) assert.ok(keys.includes(key), "不应发布的样本字段 " + key);
  }
  only(doc, "schema code city osm period qPeriod notices nameHints homes lookup token");
  for (const entry of doc.nameHints || []) only(entry, "id sk name otherNames");
  for (const note of doc.notices || []) {
    only(note, "id sk name issues");
    only(note.issues, "contract ask rent datedRent tenure salePlace saleName phaseMix noProject centanet ijSale ijArea ijRent ijPlace");
  }
  only(doc.period, "start end last");
  only(doc.qPeriod, "start end last districts");
  for (const h of doc.homes) {
    only(h, "name numberName sk ids center reviewPoint xfl offerName deal qDeal contract centanet ijSale ijRents ask rent layouts entrusted shared guide saleGuide board trend pastTrend recent village program usage partSales unphased held otherNames");
    only(h.entrusted, "rent layouts");
    if (h.held !== undefined) {
      assert.ok(!h.ids && HomeMarket.priceHolds(h.held), "价格暂缓说明仅限查价补充目录");
      only(h.held, Object.keys(HomeMarket.holdCategories).join(" "));
    }
    for (const part of h.partSales || []) only(part, "name count channels value meanArea");
    only(h.usage, "kind note source url location");
    only(h.trend, "name zone id month points value at");
    only(h.pastTrend, "name zone id month points value at address");
    only(h.board, "value date at slug rank");
    for (const g of h.ijRents || []) only(g, "name slug option rooms value count meanArea first last at");
    for (const [source, fields] of [["centanet", "slug page option"], ["contract", "id more"], ["ijSale", "slug option place"]]) {
      const stats = "value count meanArea first last " + fields;
      const fieldsForGroup = "name at singleBand bands " + (source === "centanet" ? "zone " : "") + stats;
      only(h[source], "quarter " + fieldsForGroup);
      only(h[source]?.quarter, fieldsForGroup);
      for (const group of [h[source], h[source]?.quarter]) {
        for (const row of group?.bands || []) only(row, "band " + stats);
        if (source === "ijSale") {
          for (const item of [group, ...group?.bands || []]) only(item?.place, "section id zone at sold date");
        }
      }
    }
    for (const g of [h.deal, h.qDeal]) {
      only(g, "name value count channels meanArea partialPlate omitted bands");
      for (const row of g?.bands || []) only(row, "band count value channels meanArea");
    }
    only(h.saleGuide, "street page number value");
    only(h.guide, "street values page");
    only(h.village, "street values page");
    only(h.program, "kind note date url operation");
    only(h.program?.operation, "period basis rate");
    if (h.shared) {
      only(h.shared.recent, "30 90");
      for (const x of [h.shared, ...Object.values(h.shared.recent || {})]) {
        only(x, "kind count value min max since at first last anjuke agency main secondary example low recent");
        for (const r of [x.example, x.low]) only(r, "amount area rooms room source id date gPage");
      }
    }
    only(h.recent, "30 90");
    for (const slice of Object.values(h.recent || {})) only(slice, "ask rent one two three four");
    for (const view of offerViews(h)) {
      const ask = "value count min max at since first last id medianArea fang kfang njBoard nbBoard suBoard agency byStation source desktop example low high";
      only(view.ask, "singleBand bands " + ask);
      for (const b of view.ask?.bands || []) only(b, "band " + ask);
      for (const q of [view.ask, ...(view.ask?.bands || [])]) {
        if (!q) continue;
        for (const x of [q.low, q.high]) only(x, "source desktop id example");
        for (const sample of [q.example, q.low?.example, q.high?.example]) {
          only(sample, "area rooms amount date total comparable");
          only(sample?.comparable, "area total unit");
        }
      }
      for (const q of [view.rent, ...leaseGroups(view)]) {
        only(q, "value count min max at since istay celine fang anjuke agency byStation wuba kfang njBoard nbBoard shBoard example first last" + (q === view.rent ? " largeOnly areas" : " areas low high band bands"));
        if (q?.agency) assert.ok(Number.isInteger(q.byStation), "缺少地铁周边整租的来源条数");
        only(q?.areas, "count min median max");
        for (const x of [q?.example, q?.low, q?.high]) {
          only(x, "amount area rooms source id date gPage detailAt mandate");
          only(x?.mandate, "start end type");
        }
      }
    }
  }
}

// A sale example uses the id on its enclosing group. Rentals carry an
// independent id per example. Include references used only in a size band.
function offerReferences(h, code, now) {
  const refs = new Set(), saleFacts = new Map();
  for (const view of offerViews(h)) {
    for (const ask of [view.ask, ...(view.ask?.bands || [])]) {
      if (!ask) continue;
      assert.ok(ask.at <= now, "出售挂牌核对日期异常");
      for (const unit of [ask, ask.low, ask.high]) {
        if (!unit) continue;
        // 地铁页覆盖多个小区。小区页可对应多条房源。逐套详情链接才必须一一对应。
        if (unit.source === "agency" && unit.id.startsWith("station/")) continue;
        const prefix = unit.source ? unit.source + "-esf/" + code : "xfl-esf";
        const ref = prefix + "/" + unit.id;
        refs.add(ref);
        if (unit.source === "agency" || !unit.example) continue;
        const item = { desktop: unit.desktop, example: unit.example };
        if (saleFacts.has(ref)) assert.deepEqual(saleFacts.get(ref), item, "同一出售详情页在分组间不一致");
        else saleFacts.set(ref, item);
      }
    }
    for (const q of [view.rent, ...leaseGroups(view)]) {
      if (!q) continue;
      assert.ok(q.at <= now, "整租挂牌核对日期异常");
      for (const x of [q.example, q.low, q.high]) if (x) {
        // Station results can include several different communities.
        if (x.source === "agency" && x.id.startsWith("subway/")) continue;
        if (x.source === "agency") refs.add("agency-rentals/" + code + "/" + x.id.split("/")[0]);
        else refs.add((["fang", "kfang", "njBoard", "nbBoard", "shBoard"].includes(x.source) ? x.source + "-zf/" + code : x.source) + "/" + x.id);
      }
    }
  }
  const rooms = new Set();
  if (h.shared) for (const g of [h.shared, ...Object.values(h.shared.recent || {})]) {
    assert.ok(g.at <= now, "合租挂牌核对日期异常");
    for (const x of [g.example, g.low]) {
      if (x?.source !== "anjuke") continue;
      const id = "anjuke/" + x.id;
      assert.ok(!refs.has(id), "同一房源同时标为合租和整租");
      rooms.add(id);
    }
  }
  return new Set([...refs, ...rooms]);
}

function verifyHomeMarkets(root, json, osm) {
  const codes = HomeMarket.codes;
  const dir = path.join(root, "data", "home-markets");
  assert.deepEqual(fs.readdirSync(dir).sort(), codes.map(c => c + ".json").sort(), "小区数据分片和发布清单不符");
  const byName = path.join(root, "data", "home-lookup");
  if (fs.existsSync(byName)) assert.ok(fs.readdirSync(byName).every(f => codes.some(c => f === c + ".json")),
    "查价目录中有清单之外的文件");
  const programs = json("scripts/lib/shenzhen-programs.json");
  const aliases = json("scripts/lib/shenzhen-aliases.json");
  const cities = new Map(), docs = new Map();
  const now = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  const identifiers = new Set();
  for (const code of codes) {
    const city = [...BUILTIN_CITY_CODES].find(([, c]) => c === code)?.[0];
    const doc = json("data/home-markets/" + code + ".json");
    assert.ok(HomeMarket.valid(doc, code, city), code + " 小区数据字段或数值异常");
    assertPublicFields(doc);
    assert.equal(doc.osm, osm.timestamp.slice(0, 10), "地块版本已更新，请复核小区样本");
    for (const p of [doc.period, doc.qPeriod]) if (p) assert.ok(p.end <= now, "未来的成交记录");
    const supplement = json("data/home-lookup/" + code + ".json");
    assert.ok(HomeMarket.validLookup(supplement, code, city, doc.lookup) &&
      doc.lookup === linkedToken(supplement), city + " 行情和查价目录的批次不一致");
    assertPublicFields(supplement);
    const related = nameLinks(doc.homes, supplement.homes);
    for (const h of doc.homes) {
      assert.deepEqual(h.otherNames, related.get(h), city + " 查价入口与同区目录不符 " + h.name);
    }
    for (const field of ["period", "qPeriod", "osm"]) assert.deepEqual(supplement[field], doc[field], "参考期不一致");
    const records = new Map(), serials = new Set(), lookup = new Map();
    const addresses = agencyAddresses(code);
    const uses = usageRecords(code);
    const blocked = new Set();
    const exclude = name => { if (name) blocked.add(normalizeCommName(name)); };
    if (code === "sz") for (const a of aliases) {
      for (const name of [a.name, a.source, a.salesName]) exclude(name);
    }
    for (const a of addresses.values()) { exclude(a.name); exclude(a.source); }
    for (const h of [...doc.homes, ...supplement.homes]) {
      const district = h.sk.split("|")[1];
      if (code === "suzhou" && (park.ref(h.name) || district === park.area)) {
        assert.ok(park.place({ ...h, code }), "园区项目的分区或地块已变化 " + h.name);
        if (park.conflict(h.name)) assert.ok(!h.ids, "园区区界待核的签约不能赋给地块 " + h.name);
      }
      const key = keyFor(district, h.name, code);
      assert.ok(!records.has(key) && !lookup.has(key), "重复小区 " + h.sk + " " + h.name);
      if (h.ids) {
        records.set(key, h);
        exclude(h.name);
        exclude(h.numberName);
        for (const part of h.partSales || []) exclude(part.name);
      } else {
        assert.ok(eligibleName(h.name) && !blocked.has(normalizeCommName(h.name)), "查价原名重复或用途待核 " + h.name);
        exclude(h.name);
        lookup.set(key, h);
      }
      for (const [index, source] of [h.deal?.name, h.qDeal?.name, h.contract?.name, h.centanet?.name, h.trend?.name, h.offerName].entries()) {
        if (!source || source === h.numberName || normalizeCommName(source) === normalizeCommName(h.name)) continue;
        assert.ok(code === "sz" && h.ids.length === 1 && aliases.some(a => a.id === h.ids[0] &&
          a.district === district && a.name === h.name && a.evidence.startsWith("https://") &&
          (a.source === source && (!a.dealOnly || index < 2 && a.also?.length >= 2) ||
           index < 2 && a.salesName === source && a.also?.length)),
        "未确认的别名 " + h.name);
      }
      const linked = new Set((h.ids || []).map(id => "osm/" + id));
      if (h.usage) {
        const entry = uses.find(t => t.district === district && Object.hasOwn(t.sites, h.name));
        assert.ok(entry && h.ids.length === 1 && h.ids[0] === entry.sites[h.name], "用途资料与地块不符");
        assert.deepEqual(entry.reference, h.usage);
        assert.deepEqual(h.partSales?.map(t => t.name), entry.parts, "分期来源名称变化");
      }
      if (h.saleGuide) {
        assert.ok(!serials.has(h.saleGuide.number), "历史参考价序号重复 " + h.saleGuide.number);
        serials.add(h.saleGuide.number);
      }
      if (h.program) {
        const entry = programs.find(t => t.district === district && t.name === h.name);
        assert.ok(entry && h.program.date <= now, "专项住房来源不明或披露日期超前");
        assert.deepEqual(entry.reference, h.program);
        assert.deepEqual(entry.ids, h.ids);
      }
      if (h.board) {
        assert.ok(h.board.at <= now, "小区榜单核对日期异常");
        linked.add(["board", code, h.board.slug, h.board.date, h.board.rank].join("/"));
      }
      const monthly = h.trend || h.pastTrend;
      if (monthly) {
        assert.ok(monthly.at <= now, "月度参考核对日期异常");
        linked.add("monthly/" + code + "/" + monthly.id);
      }
      for (const group of [h.ijSale, ...h.ijSale?.bands || [], h.ijSale?.quarter, ...h.ijSale?.quarter?.bands || []]) if (group?.place) {
        assert.ok(group.place.at <= now, "成交位置核对日异常");
      }
      for (const item of [h.ijSale, ...h.ijRents || []].filter(Boolean)) {
        assert.ok(item.at <= now, "我爱我家核对日异常");
        if (park.trade(code, item.slug)) {
          assert.equal(park.district(item.name), district, "园区来源与查价区县不一致 " + item.name);
          const site = park.ref(item.name)?.osm;
          if (site) assert.deepEqual(h.ids, [site], "园区地块名称或编号已变化 " + item.name);
        }
        if (item.name !== h.numberName && normalizeCommName(item.name) !== normalizeCommName(h.name)) {
          const match = addresses.get(key);
          assert.ok(match?.source === item.name && match.name === h.name &&
            h.ids.length === 1 && h.ids[0] === match.id, "未核对的街道和小区 " + item.name);
        }
        linked.add(["agency", code, district, normalizeCommName(item.name)].join("/"));
      }
      if (h.centanet) {
        assert.ok(h.centanet.at <= now, "中原成交核对日期异常");
        linked.add("centanet/" + district + "/" + normalizeCommName(h.centanet.name));
      }
      if (h.contract) {
        assert.ok(h.contract.at <= now, "平台签约核对日期异常");
        for (const id of [h.contract.id, ...h.contract.more || []]) linked.add("contract/" + code + "/" + id);
      }
      if (h.xfl) linked.add("house/" + h.xfl);
      for (const ref of offerReferences(h, code, now)) linked.add(ref);
      for (const d of [h.deal, h.qDeal]) if (d) linked.add("sz/" + district + "/" + normalizeCommName(d.name));
      for (const source of linked) {
        assert.ok(!identifiers.has(source), "多处引用同一报价 " + source);
        identifiers.add(source);
      }
    }
    const empty = new Map();
    assert.equal(doc.homes.filter(h => h.usage).length, uses.reduce((n, u) => n + Object.keys(u.sites).length, 0),
      city + " 用途资料未全部定位");
    if (code === "sz") {
      assert.equal(doc.homes.filter(h => h.program).length, programs.length, "政策住房项目未全部定位");
      for (const section of aliases.filter(a => a.base)) {
        assert.deepEqual(records.get(keyFor(section.district, section.name))?.ids, [section.id],
          "分区地块范围发生变化 " + section.name);
      }
    }
    for (const { name, sk, id, issues } of doc.notices || []) {
      const key = keyFor(sk.split("|")[1], name, code);
      const h = records.get(key);
      if (issues.datedRent) assert.ok(h?.rent && !h.rent.last && !issues.rent, "有日期整租价差提示必须对应独立的无日期参考");
      if (h) {
        assert.ok(h.name === name && h.ids.length === 1 && h.ids[0] === id, "价差提示与小区不符 " + name);
        assert.ok(!(h.contract && issues.contract || h.ask && issues.ask || h.rent && issues.rent || h.centanet && issues.centanet ||
          h.ijSale && (issues.ijSale || issues.ijArea)), "同组记录不能既展示又标为停用 " + name);
      } else records.set(key, { name, sk, ids: [id] });
      for (const at of Object.values(issues)) assert.ok(at <= now, "价差提示日期超前 " + name);
    }
    cities.set(city, { records, lookup, aliases: empty, offers: empty, guides: empty });
    docs.set(city, doc);
  }
  const projection = buildProjection(loadChinaFeatures(root), MAP_BOX);
  const results = {};
  const checked = new Map();
  for (const [city, candidates] of locateCities(cities, projection, checked)) {
    const index = checked.get(city);
    for (const [key, record] of cities.get(city).lookup) {
      const [district, norm] = key.split("|");
      const cross = city === "苏州" && parkReview(index, key, record);
      if (cross) assert.ok(!record.ask && !record.rent && !record.layouts && !record.contract && !record.deal,
        "异区地块不能合并其他来源 " + record.name);
      assert.ok(index.districts.has(district) && (!index.footprints.has(norm) || cross),
        "查价目录区名不符或已有同名轮廓 " + record.sk + " " + record.name);
    }
    const doc = docs.get(city);
    for (const h of doc.homes) if (h.numberName !== undefined) {
      const p = numberedSite(index, h.sk, h.numberName);
      assert.ok(p && p.row[3] === h.ids[0] && p.row[2] === h.name, "编号对应的唯一地块已变化 " + h.name);
    }
    const hints = outlineLinks(doc.homes, [...cities.get(city).lookup.values()], index.groups);
    assert.deepEqual(doc.nameHints || [], hints, city + " 同区查价入口或地块已变化");
    const expected = cities.get(city).records;
    for (const { sk, norm, points } of candidates) {
      const key = sk.split("|")[1] + "|" + norm;
      const h = expected.get(key);
      const center = homeAnchor(points, projection.scale);
      assert.ok(h && center, "同名地块歧义 " + sk + " " + norm);
      assert.equal(h.name, points[0].row[2], "地块名称不一致");
      assert.deepEqual(points.map(p => p.row[3]).sort((a, b) => a - b), h.ids, "地块编号不符 " + h.name);
      assert.deepEqual(h.center, HomeMarket.needsCenter(h) ? center.row.slice(0, 2) : undefined,
        "周边估算样本坐标有误 " + h.name);
      const locateOnly = !h.center && h.ids.length === 1 && (h.usage || h.program || h.village);
      assert.deepEqual(h.reviewPoint, locateOnly ? center.row.slice(0, 2) : undefined, "项目资料坐标有误 " + h.name);
      expected.delete(key);
    }
    assert.equal(expected.size, 0, "无法匹配区内地块 " + city + " " + [...expected.keys()].slice(0, 3).join(" "));
    results[city] = summarize(docs.get(city));
  }
  return results;
}

module.exports = { assertPublicFields, offerReferences, verifyHomeMarkets };
