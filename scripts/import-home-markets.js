#!/usr/bin/env node
// Offline, opt-in after review. The raw inputs stay outside the published site.
const fs = require("node:fs");
const { collectNumbered, rememberOutlines, resolveNumbered } = require("./lib/numbered-homes");
const { nameLinks, findRelatedNames, outlineLinks } = require("./lib/name-links");
const path = require("node:path");
const assert = require("node:assert/strict");
const { PROVINCES, loadChinaFeatures } = require("../src/china_map_shared");
const { buildProjection } = require("../src/simple_map_core");
const { MAP_BOX } = require("../generate_china_map");
const { parseSvgPathRings } = require("../src/map_geometry");
const { normalizeCommName } = require("../src/community_math");
const HomeMarket = require("../src/market_math");
const { usageRecords, districtCheck } = require("./lib/market-areas");
const { findCandidateHomes, insideHomes } = require("./lib/home-anchors");
const { BUILTIN_CITY_CODES } = require("./lib/cities");
const { districtKey, shanghaiOffers, collectOffers, boardPrices, trendPrices, historicGuides, historicalSaleGuides, publicationGuides, keyFor, linkMarket } = require("./lib/home-samples");
const { lookupRows, linkedToken } = require("./lib/home-lookup");
const { refreshShanghai } = require("./lib/shanghai-board");
const { refreshFang, refreshRentals, refreshBoard } = require("./lib/offer-refresh");
const { agencyAddresses, agencyRecords } = require("./lib/agency-records");
const { centanetSales } = require("./lib/centanet");
const { contractBlocks } = require("./lib/portal-contracts");
const { buildTransactions, reviewedQuarter } = require("./lib/sz-deals");
const { previousLeases, confirmLeases } = require("./lib/previous-leases");
const { stationIndex, stationLeases, stationSales, stationRooms } = require("./lib/station-offers");
const { collectRooms, separateTenure } = require("./lib/shared-rooms");
const { guardCoverage, guardLookup } = require("./compare-home-markets");
const { current, encodeMarket, lookupDirectory, publishFiles } = require("./lib/market-files");
const { evidenceTotals } = require("./lib/home-coverage");
const ROOT = path.join(__dirname, "..");

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function files(folder, pattern = /\.json$/) {
  if (!fs.existsSync(folder)) return [];
  return fs.readdirSync(folder).filter(name => pattern.test(name)).sort().map(name => readJson(path.join(folder, name)));
}

function collisions(pages, code) {
  const identities = new Map(), excluded = new Set();
  for (const page of pages) {
    for (const r of page.records) {
      const key = keyFor(r.d, r.name, code);
      if (identities.has(key) && identities.get(key) !== r.url) excluded.add(key);
      identities.set(key, r.url);
    }
  }
  return excluded;
}

function inputs(folder, code, city, osm, { stationRows, nearbySales, nearbyRooms = [], saleHomes = [], shanghai = [], suzhou = [] } = {}) {
  const stats = code === "sz" ? files(path.join(folder, "open"), /^\d{4}-.*\.json$/) : [];
  const periods = stats.filter(t => t.group_by?.join(",") === "district" && t.filters && !t.filters.q && !t.filters.district);
  if (stats.length && periods.length !== 1) throw Error("每次只核对一个成交统计窗口");
  const f = periods[0]?.filters;
  const tx = f ? buildTransactions(stats, { start: f.date_from, end: f.date_to }) : { records: new Map() };
  if (f) {
    console.log(code, "片区对平", tx.checked, "/", tx.total, "未覆盖", JSON.stringify(tx.missing),
      "未合并的多组同名", tx.skipped.length);
    assert.ok(tx.checked >= tx.total * .95, "分组覆盖不足，保留旧版");
  }
  const quarterly = code === "sz" ? files(path.join(folder, "quarter", "open"), /^\d{4}-.*\.json$/) : [];
  let quarter;
  if (quarterly.length) {
    // This is a separate query, with its own end date and area checks.
    const scope = path.join(folder, "quarter", "districts.json");
    quarter = reviewedQuarter(quarterly, HomeMarket.saleQuarter, fs.existsSync(scope) ? readJson(scope) : undefined);
    console.log(code, HomeMarket.saleQuarter.label, "片区对平", quarter.checked, "/", quarter.total,
      "未覆盖", JSON.stringify(quarter.missing), "未合并的多组同名", quarter.skipped.length);
  }
  const prefix = HomeMarket.listingCode(code);
  const xfl = path.join(folder, "xfl", prefix);
  const pages = files(xfl, /-list\.json$/);
  const excluded = collisions(pages, code);
  const named = new Set(pages.flatMap(p => p.records.map(r => [r.url, r.name, r.d, r.plate].join("|"))));
  const listings = files(path.join(xfl, "audit"), /^\d+\.json$/);
  for (const info of listings) {
    assert.ok(named.has([`/xiaoqu/${prefix}-${info.id}.html`, info.n, info.district, info.plate].join("|")),
      code + " 小区原名、编号或所属片区不能与目录对上");
  }
  const proofs = new Map();
  for (const proof of files(path.join(xfl, "proof"), /^\d+\.json$/)) {
    if (proof.discard) continue;
    assert.ok(proof.id && !proofs.has(proof.id), "重复挂牌详情");
    proofs.set(proof.id, proof);
  }
  const leaseProofs = new Map();
  for (const proof of files(path.join(xfl, "lease"), /^\d+\.json$/)) {
    assert.ok(proof.id && !leaseProofs.has(proof.id), "重复整租详情");
    leaseProofs.set(proof.id, proof);
  }
  const celine = path.join(folder, "celine.json");
  const catalogue = code === "sz" && fs.existsSync(celine) ? readJson(celine) : null;
  const sheets = code === "sz" ? files(path.join(folder, "zjj"), /^p\d{3}\.json$/) : [];
  const edition = HomeMarket.rentPublication(code);
  const reference = edition ? `${code}-rents-${edition.year}.json` : null;
  const guides = reference && fs.existsSync(path.join(folder, reference)) ?
    publicationGuides(readJson(path.join(folder, reference)), code) :
    sheets.length ? historicGuides(sheets) : new Map();
  const saleFile = path.join(folder, "sz-sale-2021.json");
  const saleGuides = code === "sz" && fs.existsSync(saleFile) ? historicalSaleGuides(readJson(saleFile)) : new Map();
  const villagesPath = path.join(folder, "zjv");
  const villageSheets = code === "sz" ? files(villagesPath, /^p\d{3}\.json$/) : [];
  const villages = villageSheets.length ? historicGuides(villageSheets, true) : new Map();
  const programs = new Map(), uses = new Map();
  const aliases = new Map();
  if (code === "sz") {
    for (const item of require("./lib/shenzhen-programs.json")) {
      const key = keyFor(item.district, item.name);
      assert.ok(!programs.has(key) && item.ids?.length && item.reference, "政策住房项目重复或信息不完整");
      programs.set(key, item);
    }
  }
  const reserved = new Set();
  for (const { district, sites, reference, parts } of usageRecords(code)) {
    if (parts) {
      assert.ok(Object.keys(sites).length === 1 && reference.kind === "分期成交" &&
        Array.isArray(parts) && parts.length >= 2 && parts.length <= 8, "分期范围不明");
      for (const name of parts) {
        const from = keyFor(district, name);
        assert.ok(!reserved.has(from), "分期成交重复关联 " + name);
        reserved.add(from);
      }
    }
    for (const [name, id] of Object.entries(sites)) {
      const key = keyFor(district, name);
      assert.ok(!uses.has(key) && !programs.has(key) && Number.isSafeInteger(id) && reference, "用途资料重复或不完整");
      uses.set(key, { name, id, reference, parts });
    }
  }
  if (code === "sz") {
    const sources = new Set(reserved);
    for (const { district, name, id, source, base, evidence, also = [], salesName, dealOnly } of require("./lib/shenzhen-aliases.json")) {
      const key = keyFor(district, name), from = keyFor(district, source);
      if (base !== undefined) {
        assert.ok(typeof base === "string" && base.length >= 2 && name.startsWith(base) && name !== base &&
          ![...aliases.values()].some(a => a.id === id), "小区分区与原名不一致或地块重复");
      }
      assert.ok(name && district && source && key !== from && !aliases.has(key) && !sources.has(from) &&
        (base !== source || name === base + "小区" && also.length >= 2) &&
        Number.isSafeInteger(id) && Array.isArray(also) &&
        [evidence, ...also].every(url => url?.startsWith("https://")), "别名冲突或依据缺失");
      sources.add(from);
      let salesKey;
      if (salesName !== undefined) {
        salesKey = keyFor(district, salesName);
        // The sales table and the listing can use different parentheses
        // around the same phase. Both literal spellings remain in the audit.
        const widthOnly = salesKey === from && salesName !== source &&
          salesName.replaceAll("（", "(").replaceAll("）", ")") === source;
        assert.ok(salesName.length >= 3 && salesKey !== key && (widthOnly || !sources.has(salesKey)) && also.length,
          "成交别名与报价别名重复，或缺少补充依据");
        sources.add(salesKey);
      }
      if (dealOnly !== undefined) {
        assert.ok(dealOnly === true && !salesName && !base && also.length >= 2 &&
          evidence === "https://www.openstreetmap.org/way/" + id, "按住宅类型核对的成交需要唯一地块和独立依据");
      }
      aliases.set(key, { key: from, id, name, source, salesName, salesKey, dealOnly });
    }
  }
  const combined = new Map();
  // 深圳海昌街 3 号的目录只列 1986–1992 年房屋，但部分在售详情写着
  // 2012 年、30 层。只保留另行核对的成交，不把有疑问的挂牌分配给邻盘。
  // https://m.xflapp.com/xiaoqu/sz-6587276433771462916.html
  // https://m.xflapp.com/ershoufang/sz-7639956343818305562.html
  const skipSales = new Set(code === "sz" ? ["6587276433771462916"] : []);
  // 待核查的单条未标日期报价。德馨花园 4 室 126㎡ 标为整租 3000 元，
  // 龟山花园 407㎡ 标为 20 万元/月。暂不以这些孤例推算普通户型的月租。
  // https://m.xflapp.com/zufang/sz-7721290845340909622.html
  // https://m.xflapp.com/zufang/sz-7153604578452176934.html
  const skipRents = new Set(code === "sz" ? ["7721290845340909622", "7153604578452176934"] : []);
  const reviewed = path.join(folder, "fang", code + ".json");
  const updates = path.join(folder, "review", "fang", code + ".json");
  const base = fs.existsSync(reviewed) ? readJson(reviewed) : [];
  const refreshed = fs.existsSync(updates) ? refreshFang(code, base, readJson(updates)) : base;
  // 龙城新苑这条 35㎡ 大单间在发布前复核时已跳回租房首页。小区资料没有列出
  // 这个面积段的户型，暂时无法排除分隔出租。保留独立核对过的其他整租。
  // https://m.fang.com/zf/sz/3_512225279.html
  // https://m.fang.com/xiaoqu/strategy/sz/2810171295.html
  const fang = code === "sz" ? refreshed.filter(t => t.kind !== "zf" || t.id !== "3_512225279") : refreshed;
  const kfang = path.join(folder, "kfang-sales", code + ".json");
  function reviewedUnits(section, refresh = refreshRentals) {
    const original = path.join(folder, section, code + ".json");
    const patch = path.join(folder, "review", section, code + ".json");
    const rows = fs.existsSync(original) ? readJson(original) : [];
    return fs.existsSync(patch) ? refresh(code, section, rows, readJson(patch)) : rows;
  }
  const whole = reviewedUnits("anjuke");
  const priorPath = path.join(folder, "previous-leases", code + ".json");
  const previous = fs.existsSync(priorPath) ?
    previousLeases(readJson(priorPath), code, city, osm, { anjuke: whole, fang }) : new Map();
  const checks = new Map();
  const { anjuke, shared } = separateTenure(code, whole, reviewedUnits("colease"), checks);
  const sharedRooms = collectRooms(code, shared, nearbyRooms, { excluded, anjuke, previous });
  const salePages = path.join(folder, "agency-sales", code + ".json");
  const rentalPages = path.join(folder, "agency-rentals", code + ".json");
  const agencySales = fs.existsSync(salePages) ? readJson(salePages) : [];
  const agencyRentals = fs.existsSync(rentalPages) ? readJson(rentalPages) : [];
  const kfangRentals = path.join(folder, "kfang-rentals", code + ".json");
  const register = new Set(pages.flatMap(p => p.records.map(r => districtKey(r.d, code) + "|" + r.name)));
  for (const { rows } of sheets) {
    for (const [d, , name] of rows) if (guides.has(keyFor(d, name))) register.add(districtKey(d) + "|" + name);
  }
  for (const [key, info] of saleGuides) register.add(key.split("|")[0] + "|" + info.name);
  const offerNames = new Map();
  const offers = collectOffers({ code, offerNames, checks, uses, guides, saleGuides, excluded, listings, proofs, leaseProofs, catalogue, aliases, combined, skipSales, skipRents, fang,
    njBoard: reviewedUnits("nanjing-board", refreshBoard),
    nbBoard: reviewedUnits("ningbo-board", refreshBoard),
    suBoard: refreshBoard(code, "suzhou-board", reviewedUnits("suzhou-board", refreshBoard), suzhou),
    kfang: fs.existsSync(kfang) ? readJson(kfang) : [],
    kfangRentals: fs.existsSync(kfangRentals) ? readJson(kfangRentals) : [],
    anjuke, previous, stationRows, stationSales: nearbySales, wuba: reviewedUnits("wuba"),
    agencySales, agencyRentals,
    apartments: files(path.join(folder, "stay", code + "-facts")) });
  const boardPath = path.join(folder, "fang", code + "-boards.json");
  const boards = boardPrices(fs.existsSync(boardPath) ? readJson(boardPath) : [], code);
  const monthly = path.join(folder, "monthly", code + ".json");
  const trends = fs.existsSync(monthly) ? trendPrices(readJson(monthly), code, excluded) : new Map();
  const older = path.join(folder, "monthly-history", code + ".json");
  const pastTrends = fs.existsSync(older) ? trendPrices(readJson(older), code, excluded, true) : new Map();
  const blocks = path.join(folder, "contracts", code + ".json");
  const contracts = contractBlocks(fs.existsSync(blocks) ? readJson(blocks) : [], code, excluded, checks);
  const centanetPath = path.join(folder, "centanet", code + ".json");
  const centanet = code === "sz" && fs.existsSync(centanetPath) ? centanetSales(readJson(centanetPath), excluded, checks) : new Map();
  const agencyPath = path.join(folder, "agency", code + ".json");
  const locationFile = path.join(folder, "agency-locations", code + ".json");
  const { labels, details } = fs.existsSync(locationFile) ? readJson(locationFile) : {};
  const context = { homes: saleHomes, sales: agencySales, rentals: agencyRentals, labels, details };
  const agency = fs.existsSync(agencyPath) ? agencyRecords(readJson(agencyPath), code, excluded, checks, false, context) : new Map();
  const areaReview = path.join(folder, "review", "agency-area", code + ".json");
  if (fs.existsSync(areaReview)) agencyRecords(readJson(areaReview), code, excluded, checks, true);
  const addresses = agencyAddresses(code, excluded);
  const publicOffers = reviewedUnits("shanghai-board", refreshShanghai);
  const entrusted = shanghaiOffers(code, shanghai.length ?
    refreshShanghai(code, "shanghai-board", publicOffers, shanghai) : publicOffers, excluded);
  return { ...tx, quarter, register, entrusted, excluded, offerNames, checks, contracts, centanet, agency, addresses, offers, sharedRooms, previous, boards, trends, pastTrends, guides, saleGuides, villages, programs, uses, aliases, combined };
}

function locateCities(cities, projection, lookupReview) {
  const allNames = new Set(), regions = new Map();
  for (const [city, data] of cities) {
    const districts = new Map();
    regions.set(city, districts);
    // 工业园区可以是房源目录中的区域，不生成行政边界，不参与地块归属。
    const lookupAreas = city === "苏州" ? ["工业园区"] : [];
    if (lookupReview) lookupReview.set(city, { names: new Set(), districts: new Set(lookupAreas), footprints: new Set() });
    if (data.cityNames) for (const name of data.cityNames) allNames.add(name);
    for (const group of [data.records, data.lookup, data.quarter?.records, data.quarter?.spellings, data.checks, data.contracts, data.centanet, data.agency, data.addresses, data.offers, data.entrusted, data.sharedRooms, data.guides, data.saleGuides, data.villages,
      data.programs, data.uses, data.aliases, data.boards, data.trends, data.pastTrends, data.spellings]) {
      if (!group) continue;
      for (const k of group.keys()) {
        const [d, name] = k.split("|");
        const sk = city + "|" + d;
        if (!districts.has(sk)) districts.set(sk, new Set());
        if (name && name.length >= 3) {
          allNames.add(name);
          lookupReview?.get(city).names.add(name);
          districts.get(sk).add(name);
        }
      }
    }
  }
  const related = findRelatedNames(lookupReview), numbered = collectNumbered(lookupReview);
  const candidates = findCandidateHomes(ROOT, projection, allNames, normalizeCommName, norm => {
    const numeric = numbered?.(norm);
    return related?.(norm) || numeric;
  });
  const homes = new Map([...cities.keys()].map(city => [city, []]));
  const areas = [];
  for (const [, province] of PROVINCES) {
    const layer = readJson(path.join(ROOT, "data", "layers", "province-" + province + ".json"));
    for (const r of layer.regions) {
      const city = r.sk?.split("|")[0];
      const keys = regions.get(city)?.get(r.sk) || cities.get(city)?.cityNames;
      if (r.underlaySeal || (!keys && !HomeMarket.isReviewedCity(BUILTIN_CITY_CODES.get(city)))) continue;
      const shape = parseSvgPathRings(r.d);
      if (!shape) continue;
      areas.push({ sk: r.sk, geo: shape });
      // Reject city-wide homonyms in the directory even if the only home
      // with that name is in another district, or disputed at a boundary.
      const index = lookupReview?.get(city);
      if (index && r.sk.startsWith(city + "|")) index.districts.add(r.sk.split("|")[1]);
      if (!keys && !index) continue;
      if (index) rememberOutlines(index, r.sk, candidates, insideHomes, shape);
      for (const norm of index?.related || []) {
        const points = insideHomes(candidates.get(norm), shape);
        if (points.length === 1) index.groups.push({ sk: r.sk, points });
      }
      for (const norm of index?.names || keys) {
        const points = insideHomes(candidates.get(norm), shape);
        if (!points.length) continue;
        if (index) index.footprints.add(norm);
        if (keys?.has(norm)) homes.get(city).push({ sk: r.sk, norm, points });
      }
    }
  }
  const belongs = districtCheck(areas);
  for (const [city, groups] of homes) homes.set(city, groups.filter(belongs));
  for (const index of lookupReview?.values() || []) {
    index.groups = index.groups.filter(belongs);
    // 有争议的编号仍然占位，跨区核对时不能把它当成没有地块。
    for (const [key, group] of index.sites) if (group && !belongs(group)) index.sites.set(key, null);
  }
  return homes;
}

function summarize(data) {
  const a = data.homes;
  return { ...evidenceTotals(a), homes: a.length, footprints: a.reduce((n, h) => n + h.ids.length, 0),
    sales: a.filter(h => HomeMarket.dealKey(h) || h.ask || h.board || h.trend).length, trends: a.filter(h => h.trend).length, boards: a.filter(h => h.board).length,
    broker: a.filter(h => h.deal).length,
    contracts: a.filter(h => h.contract).length, centanet: a.filter(h => h.centanet).length,
    ijSales: a.filter(h => h.ijSale).length, ijRents: a.filter(h => h.ijRents).length,
    overlap: a.filter(h => HomeMarket.saleChannels.filter(source => h[source]).length > 1).length,
    areaBands: a.filter(h => h.deal?.bands).length,
    partialDeals: a.filter(h => h.deal?.partialPlate).length, rent: a.filter(h => h.rent).length,
    layouts: a.filter(h => h.layouts).length,
    robustRent: a.filter(h => h.rent?.count >= 3).length, historic: a.filter(h => h.guide).length,
    saleGuides: a.filter(h => h.saleGuide).length,
    villages: a.filter(h => h.village).length, programs: a.filter(h => h.program).length, uses: a.filter(h => h.usage).length };
}

// Nearby station result pages can span several districts. Search the
// entire city for homonyms before associating a listing with a home.
function locateStationPages(folder, byCity, projection) {
  const pending = new Map(), records = new Map();
  for (const [city, code] of byCity) {
    const file = path.join(folder, "agency-stations", code + ".json");
    const pages = fs.existsSync(file) ? readJson(file) : [];
    const saleFile = path.join(folder, "agency-station-sales", code + ".json");
    const sales = fs.existsSync(saleFile) ? readJson(saleFile) : [];
    const roomsFile = path.join(folder, "agency-station-rooms", code + ".json");
    const rooms = fs.existsSync(roomsFile) ? readJson(roomsFile) : [];
    const cityNames = new Set([...pages, ...sales, ...rooms].flatMap(p => p.rows.map(r => normalizeCommName(r[1]))));
    // A district supplied by a sales page cannot be used to decide
    // whether the same name occurs elsewhere in the city.
    const trades = path.join(folder, "agency", code + ".json");
    if (fs.existsSync(trades)) for (const page of readJson(trades)) {
      if (!page.rent) for (const [name] of page.rows) cityNames.add(normalizeCommName(name));
    }
    if (!cityNames.size) continue;
    pending.set(city, { pages, sales, rooms, cityNames });
  }
  if (!pending.size) return records;
  const locations = locateCities(pending, projection);
  const stops = stationIndex(ROOT, locations);
  for (const [city, { pages, sales, rooms }] of pending) {
    const code = byCity.get(city), saleHomes = locations.get(city);
    records.set(city, {
      saleHomes,
      nearbyRooms: rooms.length ? stationRooms(code, rooms, saleHomes, stops) : [],
      stationRows: pages.length ? stationLeases(code, pages, saleHomes, stops) : [],
      nearbySales: sales.length ? stationSales(code, sales, saleHomes, stops) : [],
    });
  }
  return records;
}

function guardReplacement(old, doc) {
  const { city } = doc;
  guardCoverage(old, doc);
  const prev = summarize(old), current = summarize(doc);
  for (const k of ["observed", "robust", "dated", "shared", "deals", "broker", "contracts", "centanet", "ijSales", "ijRents", "boards", "trends", "listings", "rent", "leases", "layouts", "historic", "saleGuides", "villages", "programs", "uses"]) {
    if (prev[k] && current[k] < prev[k] * .9) throw Error(city + " " + k + "样本数大幅下降，请在独立目录复核");
  }
  const districts = doc.qPeriod?.districts;
  if (old.qPeriod && districts && !old.qPeriod.districts?.every(d => districts.includes(d))) {
    throw Error(city + " 的季度统计范围缩小");
  }
  for (const key of ["period", "qPeriod"]) {
    if (old[key] && (!doc[key] || doc[key].last < old[key].last)) throw Error(city + " 的成交数据日期倒退");
  }
}

function importMarkets(folder, output, codes, { shanghai, suzhou } = {}) {
  const date = readJson(path.join(ROOT, "data/osm/index.json")).timestamp.slice(0, 10);
  const byCity = new Map();
  for (const code of codes) {
    const city = [...BUILTIN_CITY_CODES].find(([, id]) => id === code)?.[0];
    if (!city) throw Error("未知城市 " + code);
    byCity.set(city, code);
  }
  const projection = buildProjection(loadChinaFeatures(ROOT), MAP_BOX);
  const evidence = locateStationPages(folder, byCity, projection);
  const cities = new Map();
  for (const [city, code] of byCity) {
    const existing = evidence.get(city);
    const recent = code === "sh" && shanghai ? { shanghai } : code === "suzhou" && suzhou ? { suzhou } : {};
    cities.set(city, inputs(folder, code, city, date, { ...existing, ...recent }));
  }
  const lookupReview = new Map();
  const located = locateCities(cities, projection, lookupReview);
  const checked = [];
  const extra = lookupDirectory(output);
  for (const [city, data] of cities) {
    const code = BUILTIN_CITY_CODES.get(city);
    if (data.previous.size) confirmLeases(data.previous, located.get(city));
    const notices = [];
    const homes = linkMarket(located.get(city), projection.scale, { ...data, notices });
    const doc = { schema: 1, code, city, osm: date, ...(data.period ? { period: data.period } : {}),
      ...(data.quarter ? { qPeriod: data.quarter.period } : {}), ...(notices.length ? { notices } : {}), homes };
    assert.ok(homes.every(h => [h.deal, h.qDeal].every(d => !d || normalizeCommName(h.name) === normalizeCommName(d.name) ||
      data.aliases.get(keyFor(h.sk.split("|")[1], h.name))?.id === h.ids[0])), "小区名称冲突");
    const lookup = { schema: 1, code, city, osm: date, ...doc.period && { period: doc.period },
      ...doc.qPeriod && { qPeriod: doc.qPeriod }, homes: lookupRows(city, data, lookupReview.get(city)) };
    lookup.homes = resolveNumbered(homes, lookup.homes, lookupReview.get(city), notices, data);
    for (const [row, names] of nameLinks(homes, lookup.homes)) row.otherNames = names;
    const hints = outlineLinks(homes, lookup.homes, lookupReview.get(city).groups);
    if (hints.length) doc.nameHints = hints;
    doc.lookup = lookup.token = linkedToken(lookup);
    assert.ok(HomeMarket.valid(doc, code, city), city + " 的小区样本字段无效");
    assert.ok(HomeMarket.validLookup(lookup, code, city, doc.lookup), city + " 查价补充分片无效");
    const file = path.join(output, code + ".json");
    const child = path.join(extra, code + ".json");
    const before = current(file), prior = current(child);
    if (before !== null) {
      const old = JSON.parse(before);
      guardReplacement(old, doc);
      if (old.lookup) {
        const origin = prior && JSON.parse(prior);
        assert.ok(old.lookup === origin?.token && old.lookup === linkedToken(origin), "原查价目录不一致 " + code);
        guardLookup(origin, lookup);
      } else assert.equal(prior, null, "查价目录缺少配套行情 " + code);
    } else assert.equal(prior, null, "查价目录缺少配套行情 " + code);
    console.log(city, JSON.stringify({ ...summarize(doc), nameOnly: lookup.homes.length }));
    checked.push({ target: file, before, text: encodeMarket(doc) },
      { target: child, before: prior, text: encodeMarket(lookup) });
  }
  publishFiles(checked.filter(t => t.text !== t.before));
}

if (require.main === module) {
  const [folder, output, ...codes] = process.argv.slice(2);
  if (!folder || !output || !codes.length) throw Error("需要来源目录、输出目录和城市代码");
  importMarkets(folder, output, codes);
}

module.exports = { encodeMarket, guardReplacement, importMarkets, inputs, summarize, collisions, locateCities, locateStationPages };
