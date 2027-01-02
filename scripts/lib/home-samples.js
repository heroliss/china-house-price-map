const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { normalizeCommName, homeAnchor } = require("../../src/community_math");
const { rememberProject } = require("./home-lookup");
const { spellingSubset } = require("./sz-deals");
const { szRentalZones } = require("../../src/municipal_math");
const { listingDistrict } = require("./market-areas");
const { noteSpread } = require("./price-notices");
const { celineProject } = require("./home-offers");
const { njQuote } = require("./nanjing-board");
const { includeShanghai, shQuote } = require("./shanghai-board");
const park = require("../../src/suzhou_park");
const { suQuote, suDistrict } = require("./suzhou-board");
const { nbQuote } = require("./ningbo-board");
const { validKfangRent } = require("./kfang-rentals");
const { validKfangUnit } = require("./kfang-sales");
const UnitSites = require("../../src/unit_sites");
const { confirmedProject, checkProjectOutline, fangLocalName } = require("./project-sites");
const { day, xflSaleCount, layoutKeys, areaBand, offerWindows, leaseAnchor, inWindow, needsCenter, hasDates, validBoard, trendCity, validTrend, validPastTrend, saleEdition, validSaleGuide, validGuide, rentPublication, noEstimate, anjukeId, wubaId, rentChannels, agencyRentalZone, agencyRentalLink, agencyRentalQuote, agencySaleLink, agencySaleQuote, isReviewedCity } = require("../../src/market_math");

const label = x => typeof x === "string" && x === x.trim() && x.length > 0 && x.length <= 64 && !/[|\p{Cc}]/u.test(x);

// Use the portal district, not the district of the nearest plate or a station.
// A district-wide identity remains ambiguous when its polygons are far apart.
function districtKey(name, code) {
  // The province layer removes the final 区/市. Some portal filters also
  // shorten a 新区 or use a management zone as the district.
  if (code === "dg" || code === "zs") name = name.replace(/(?:街道|镇)$/, base =>
    name.length - base.length >= 2 ? "" : base);
  if (code === "cs" && name === "长沙县") return "长沙";
  if (code === "nc" && name === "南昌县") return "南昌";
  if (code === "xian" && ["碑林", "碑林区"].includes(name)) return "碑林区";
  if (code === "taiyuan" && ["万柏林", "万柏林区"].includes(name)) return "万柏林区";
  if (code === "suzhou" && name === "高新区") return "虎丘";
  if (code === "suzhou" && name === park.area) return name;
  if (code === "sh" && name === "浦东") return "浦东新";
  // 整区合并沿用旧区名的房源。数据来源和行政区调整依据见 docs/HOME_DATA.md。
  if (code === "suzhou" && /^(?:金阊|平江|沧浪)区?$/.test(name)) return "姑苏";
  if (code === "tj" && /^(?:塘沽|汉沽|大港)区?$/.test(name)) return "滨海新";
  if (code === "huizhou") {
    if (["博罗县", "惠东县", "龙门县"].includes(name)) return name.slice(0, -1);
    if (["大亚湾", "大亚湾区"].includes(name)) return "惠阳";
    if (["仲恺", "仲恺高新区"].includes(name)) return "惠城";
  }
  if (code === "zs" && ["东区", "南区", "西区", "火炬开发区"].includes(name)) return name;
  return name.replace(/(区|市)$/, "");
}
function keyFor(district, name, code) {
  const sip = code === "suzhou" && (district === park.area || district === "工业园");
  return (sip ? park.district(name) : districtKey(district, code)) + "|" + normalizeCommName(name);
}
const median = a => (a[Math.floor((a.length - 1) / 2)] + a[Math.floor(a.length / 2)]) / 2;
const tenth = v => Math.round(v * 10) / 10;
const validId = t => typeof t === "string" && /^\d{12,21}$/.test(t);
function observedDate(s) {
  assert.ok(typeof s === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(s) &&
    day(s.slice(0, 10)) && Number.isFinite(Date.parse(s)), "缺少有效的观察日期或时区");
  return new Date(Date.parse(s) + 28800000).toISOString().slice(0, 10);
}

function observedRange(rows) {
  const dates = rows.map(t => t.at).sort();
  const since = dates[0], at = dates.at(-1);
  return at === since ? { at } : { since, at };
}

// Each card is a quote, not necessarily a distinct flat. Count identical
// size/price/layout only once, including when posted on two platforms.
function rentExample(t) {
  const { amount, area, rooms, source, id, date } = t;
  return { amount, area, rooms, source, id, ...(t.mandate ? { mandate: t.mandate } : {}), ...(t.detailAt ? { detailAt: t.detailAt } : {}),
    ...(t.gPage ? { gPage: true } : {}), ...(date ? { date } : {}) };
}

// Per-group posting dates are separate from the day the pages were checked.
function datesOf(rows) {
  const dates = rows.map(r => r.date).sort();
  return dates[0] ? { first: dates[0], last: dates.at(-1) } : {};
}

function sourceCounts(rows) {
  const counts = { istay: 0 };
  for (const row of rows) {
    if (rentChannels.includes(row.source)) counts[row.source] = (counts[row.source] || 0) + 1;
    if (row.source === "agency" && row.id.startsWith("subway/")) counts.byStation = (counts.byStation || 0) + 1;
  }
  if (counts.agency) counts.byStation ??= 0;
  return { ...counts, ...datesOf(rows) };
}

// Count areas from the retained sample itself, after date, duplication
// and spread checks. A single quote carries its own area on the example.
function leaseAreas(group) {
  if (group.length < 2) return {};
  const areas = group.map(t => t.area).filter(Number.isFinite).sort((a, b) => a - b);
  return areas.length ? { areas: {
    count: areas.length, min: areas[0], median: median(areas), max: areas.at(-1),
  } } : {};
}

// Sorted whole-home totals, without replacing absent floor areas by an
// equivalent area. Single-area groups can reuse the original object.
function monthlyGroup(group) {
  const value = median(group.map(t => t.amount));
  const example = group[Math.floor((group.length - 1) / 2)];
  return {
    value: Math.round(value), count: group.length, min: group[0].amount, max: group.at(-1).amount,
    ...sourceCounts(group), ...observedRange(group),
    ...leaseAreas(group),
    example: rentExample(example),
    ...(group[0].amount < example.amount ? { low: rentExample(group[0]) } : {}),
    // 两条时中位数可能不是任何一套的报价，保留第二套可直接复核。
    // 更多时只补高于示例的上限，仍按日期和面积档各自取样。
    ...(group.length === 2 || group.at(-1).amount > example.amount ? { high: rentExample(group.at(-1)) } : {}),
  };
}

function layoutGroup(group) {
  const g = monthlyGroup(group);
  const a = g.areas;
  if (a && (a.count !== g.count || areaBand(a.min) !== areaBand(a.max))) {
    const buckets = new Map();
    for (const t of group) {
      const band = areaBand(t.area);
      if (band < 0) continue;
      if (!buckets.has(band)) buckets.set(band, []);
      buckets.get(band).push(t);
    }
    g.bands = [...buckets].sort(([a], [b]) => a - b).map(([band, rows]) =>
      ({ band, ...monthlyGroup(rows) }));
  }
  return g;
}

// Only the actual advertised totals for properties of the selected bedroom
// count enter this view. An area conversion could put a listing over budget.
function layoutTotals(rows, kept) {
  const layouts = {};
  for (const [index, name] of layoutKeys.entries()) {
    const all = rows.filter(t => t.rooms === index + 1).sort((a, b) => a.amount - b.amount);
    if (!all.length || (all.length === 2 && all[1].amount > all[0].amount * 3)) continue;
    const mid = median(all.map(t => t.amount));
    const group = all.filter(t => t.amount * 3 >= mid && t.amount <= mid * 3);
    if (!group.length || (all.length > 1 && group.length === 1)) continue;
    const g = layoutGroup(group);
    kept?.set(g, group);
    layouts[name] = g;
  }
  return layouts;
}

function cleanOffers(offers, rental, onSpread) {
  const seen = new Map();
  // 没有室数的出售公示也可能是平台上同一套房。只在有这种来源时，
  // 另外按面积与总价对照，不能借此合并两个室数明确的不同房型。
  const saleAreas = !rental && offers.some(t => t.source === "suBoard") ? new Map() : null;
  const candidates = offers.filter(t => {
    if (!Number.isFinite(t.area) || t.area < 15 || t.area > (rental ? 600 : 1000) ||
        (!rental && t.source === "suBoard" ? t.rooms !== undefined : !Number.isInteger(t.rooms) || t.rooms < 1 || t.rooms > 8) ||
        !day(t.at) || !Number.isInteger(t.amount) || t.amount <= 0 || (rental && (t.amount < 300 || t.amount > 200000))) return false;
    // A few villa adverts are coded as studios even at 250–560 m².
    // Do not use these as a one-room price or scale them to a typical flat.
    if (rental && t.rooms === 1 && t.area >= 150) return false;
    // Newest first. The same rent may be posted on one portal with a
    // rounded area (68 m²) and on another with the precise area (68.06 m²).
    // Count it once. Do not collapse two distinct precise floor areas.
    const key = rental ? t.rooms + "/" + t.amount : t.rooms + "/" + t.area;
    const peers = seen.get(key) || [];
    const sameArea = area => area === t.area ||
      (Number.isInteger(area) || Number.isInteger(t.area)) && Math.round(area) === Math.round(t.area);
    // 看房网 can quote the same unit at 60,400 while another site
    // publishes 60,412. Keep the latest record, never add the two counts.
    const samePrice = p => Math.abs(p.amount - t.amount) <=
      (p.source !== t.source && [t, p].some(q => q.source === "kfang" && q.amount % 100 === 0) ? 51 : 1);
    if (peers.some(p => rental ? sameArea(p.area) : samePrice(p))) return false;
    if (saleAreas) {
      const meter = Math.round(t.area);
      const matches = saleAreas.get(meter) || [];
      if (matches.some(p => (p.source === "suBoard" || t.source === "suBoard") && sameArea(p.area) &&
          (samePrice(p) || p.total && t.total && p.total === t.total))) return false;
      matches.push(t);
      saleAreas.set(meter, matches);
    }
    peers.push(t);
    seen.set(key, peers);
    return true;
  }).map(t => ({ ...t, unit: rental ? t.amount / t.area : t.amount }))
    .filter(t => rental ? t.unit >= 5 && t.unit <= 500 : t.unit >= 1000 && t.unit <= 400000)
    .sort((a, b) => a.unit - b.unit || a.id.localeCompare(b.id));
  // An advert can say “整租” yet pair the price of one room with the
  // floor area of the entire flat. Require a specific contradiction within
  // this development, not a citywide price floor. Do this before computing
  // the median so repeated copies cannot crowd out ordinary whole homes.
  const values = rental ? candidates.filter(t => {
    if (t.rooms !== 1 || t.area < 75) return true;
    const others = candidates.filter(p => p.rooms >= 2 && p.area >= t.area * .75 && p.area <= t.area * 1.25);
    return !others.length || t.unit * 2 >= median(others.map(p => p.unit));
  }) : candidates;
  if (!values.length) return [];
  const center = median(values.map(t => t.unit));
  const factor = rental ? 2.1 : 1.8;
  const reject = () => {
    onSpread?.(observedRange(values).at);
    return [];
  };
  if (values.length === 2 && values[1].unit > factor * values[0].unit) return reject();
  const clean = values.filter(t => t.unit * factor >= center && t.unit <= factor * center);
  if (!clean.length || (values.length > 1 && clean.length === 1)) return reject();
  return clean;
}

const askChannels = ["fang", "kfang", "agency", "njBoard", "nbBoard", "suBoard"];

// 逐套保留原始挂牌的面积、原报单价与总价。不能拿组中位数拼出一套房，
// 也不拿取整后的单价反推未公布的总价。同类成交仅指向提供它的那一页。
function saleSample(t) {
  const { id, source, area, rooms, amount, date, total } = t;
  const example = { area, ...(rooms !== undefined ? { rooms } : {}), amount, date, ...(total !== undefined ? { total } : {}) };
  if (source === "nbBoard" && t.comparable) example.comparable = t.comparable;
  return { ...(askChannels.includes(source) ? { source } : {}), ...(t.desktop ? { desktop: true } : {}), id, example };
}

function summaryOf(clean, rental, split = true) {
  if (!clean.length) return null;
  const rates = clean.map(t => t.unit);
  const round = rental ? tenth : Math.round;
  const mid = median(rates);
  const result = {
    value: round(mid), count: clean.length, min: round(rates[0]), max: round(rates.at(-1)),
    ...observedRange(clean),
  };
  if (rental) {
    const example = clean.reduce((a, b) => Math.abs(a.unit - mid) <= Math.abs(b.unit - mid) ? a : b);
    Object.assign(result, sourceCounts(clean), leaseAreas(clean));
    result.example = rentExample(example);
    if (clean.every(t => t.rooms > layoutKeys.length)) result.largeOnly = true;
  } else if (clean.every(t => t.date)) {
    Object.assign(result, datesOf(clean));
    result.medianArea = tenth(median(clean.map(t => t.area).sort((a, b) => a - b)));
    const example = clean[Math.floor((clean.length - 1) / 2)];
    for (const key of askChannels) {
      const count = clean.filter(t => t.source === key).length;
      if (count) result[key] = count;
    }
    const station = clean.filter(t => t.source === "agency" && t.id.startsWith("station/")).length;
    if (station) result.byStation = station;
    Object.assign(result, saleSample(example));
    // 按单价而非总价排序。只有两套时保留第二套。各面积段及日期窗口各自取样。
    if (clean[0].amount < example.amount) result.low = saleSample(clean[0]);
    if (clean.length === 2 || clean.at(-1).amount > example.amount) result.high = saleSample(clean.at(-1));
    if (split) {
      const buckets = new Map();
      for (const q of clean) {
        const band = areaBand(q.area);
        if (!buckets.has(band)) buckets.set(band, []);
        buckets.get(band).push(q);
      }
      if (buckets.size === 1) result.singleBand = buckets.keys().next().value;
      else result.bands = [...buckets].sort(([a], [b]) => a - b).map(([band, rows]) =>
        ({ band, ...summaryOf(rows, false, false) }));
    }
  }
  return result;
}

function summarize(offers, rental) {
  return summaryOf(cleanOffers(offers, rental), rental);
}

function summarizeLeases(offers, kept, onSpread) {
  const known = cleanOffers(offers, true, onSpread);
  const rows = [...known];
  // An explicitly verified whole-home rent without floor area is eligible
  // only as a monthly total. Collapse duplicates with any known-area quote.
  const seen = new Set(offers.filter(t => t.area != null).map(t => t.rooms + "/" + t.amount));
  for (const t of offers) {
    if (t.area !== null || !["istay", "celine", "nbBoard"].includes(t.source) || !day(t.date) || !day(t.at) ||
        !Number.isInteger(t.rooms) || t.rooms < 1 || t.rooms > layoutKeys.length ||
        !Number.isInteger(t.amount) || t.amount < 300 || t.amount > 200000) continue;
    const key = t.rooms + "/" + t.amount;
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push(t);
  }
  const rent = summaryOf(known, true);
  if (rent) kept?.set(rent, known);
  return { rent, layouts: layoutTotals(rows, kept) };
}

// Keep different building types separate. Multiple distinct records for an
// identical name are left out rather than choosing the highest rate.
function historicGuides(pages, village = false) {
  const last = village ? 205 : 432;
  const source = "https://zjj.sz.gov.cn/fwzljgcx/vue/main" + (village ? "/village" : "") + "?page=2";
  const byKey = new Map(), seen = new Set();
  assert.equal(pages.length, last, "深圳历史租金表必须完整");
  for (const doc of pages) {
    const { page, rows } = doc;
    assert.ok(doc.year === 2022 && doc.source === source &&
      Number.isInteger(page) && page > 0 && page <= last && !seen.has(page), "租金表页码或版本不符");
    seen.add(page);
    // The village list has 2,043 rows over 205 pages, including a
    // duplicate 海汇小区 and different prices for two 黄埔村 entries.
    const remaining = village ? 3 : 9;
    assert.ok(Array.isArray(rows) && rows.length === (page === last ? remaining : 10), "租金表条数有变，第 " + page + " 页");
    for (const row of rows) {
      assert.ok(Array.isArray(row) && row.length === (village ? 7 : 6) && row.every(t => typeof t === "string"), "历史列无效");
      const [district, street, name, ...prices] = row;
      if (!szRentalZones[district]?.split(" ").includes(street.replace(/街道$/, "")) ||
          !name || !street.endsWith("街道")) continue;
      const values = prices.map(p => !p || p === "-" ? null : Number(p));
      if (!values.some(Boolean) || !values.every(n => n === null || (Number.isInteger(n) && n > 0 && n <= (village ? 50000 : 600)))) continue;
      const k = keyFor(district, name);
      const previous = byKey.get(k);
      if (!byKey.has(k)) byKey.set(k, { street, values, page, ...(village ? { name } : {}) });
      else if (village || previous?.street !== street || String(previous?.values) !== String(values)) byKey.set(k, null);
    }
  }
  return new Map([...byKey].filter(([, row]) => row));
}

// The source is a closed, historical edition, so the transcription can be
// checked independently of the original PDF at every import.
function historicalSaleGuides(doc) {
  assert.ok(doc?.source === saleEdition.source && doc.published === saleEdition.published &&
    Array.isArray(doc.rows) && doc.rows.length === 3595 &&
    createHash("sha256").update(JSON.stringify(doc.rows)).digest("hex") ===
      "bdeda9a2904fb24cc0b1a15d8a3de41476009c3525fe9cfc66430d63e1af0b20", "深圳二手住房历史表版本或内容不符");
  const result = new Map();
  for (const [i, row] of doc.rows.entries()) {
    const [page, number, district, street, title, value] = row;
    const guide = { page, number, street, value };
    assert.ok(number === i + 1 && validSaleGuide(guide, "sz", district), "历史参考价行号或分区不符");
    // Only remove a typesetting space in a numeric address.
    const name = title.replace(/(\d) (?=号)/g, "$1");
    const key = keyFor(district, name, "sz");
    result.set(key, result.has(key) ? null : { name, guide });
  }
  for (const [key, item] of result) if (!item) result.delete(key);
  return result;
}

// The Guangdong publications mix individual properties, streets and
// districts. Only a unique, exact, same-district project may be linked.
// Unreadable (wrapped) labels remain null and count for integrity checks.
function publicationGuides(doc, code) {
  const edition = rentPublication(code);
  assert.ok(edition && doc?.year === edition.year && doc.source === edition.source &&
    Array.isArray(doc.pages) && doc.pages.length === edition.pages, "住宅租金表版本不符");
  let prev = 0;
  const index = new Map();
  let headers = 0, count = 0, facts = 0;
  for (const [i, item] of doc.pages.entries()) {
    const { page, district, sections } = item;
    assert.ok(page > prev && (code !== "gz" || page === i + 7) && (code !== "jm" || page === i + 26) &&
      Array.isArray(sections) && sections.length, "租金表页码不连续");
    prev = page;
    headers += sections.length;
    for (const { street, rows } of sections) {
      assert.ok(label(street) && Array.isArray(rows) && rows.length, "租金表缺街镇或行");
      for (const [name, ...values] of rows) {
        const guide = { street, page, values };
        assert.ok(validGuide(guide, code, district), "居住用房参考价列错位，第 " + page + " 页");
        count++;
        facts += values.filter(x => x !== null).length;
        if (!label(name) || name.length < 3 || noEstimate(name) || !values.slice(0, 2).some(Boolean) ||
            /[：，、]|(?:路|街|大道|社区|巷|镇|路段|区域|片区|一带|居委会|街道)$/.test(name) ||
            (name.endsWith("村") && !name.endsWith("新村"))) continue;
        const key = keyFor(district, name, code);
        index.set(key, index.has(key) ? null : { name, ...guide });
      }
    }
  }
  assert.ok(count === edition.rows && headers === edition.sections &&
    (code !== "jm" || facts === 1314), "租金表不完整");
  return new Map([...index].filter(([, entry]) => entry));
}

function shanghaiOffers(code, rows, excluded) {
  const groups = new Map(), seen = new Set(), result = new Map();
  for (const row of rows) {
    const q = shQuote(row, code);
    assert.ok(q && !seen.has(q.id), "上海整租公示的期限、编号或价格不符");
    seen.add(q.id);
    const k = keyFor(row.district, row.name, code);
    if (excluded.has(k)) continue;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push({ row, q });
  }
  for (const [key, items] of groups) {
    const { name, street } = items[0].row;
    if (items.some(t => t.row.name !== name || t.row.street !== street)) continue;
    const quotes = recentRows(items.map(t => t.q), 0).sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id));
    const anchor = quotes[0].at;
    const { rent, layouts } = summarizeLeases(quotes.filter(t => t.mandate.end >= anchor));
    if (rent) result.set(key, { name, group: { rent, ...(Object.keys(layouts).length ? { layouts } : {}) } });
  }
  return result;
}

function selectLeases(rows, kept, onSpread) {
  // Never pool dated and undated prices. For each type of comparison, use
  // undated visible cards only if no usable dated whole-home offer exists.
  const dated = summarizeLeases(rows.filter(t => t.date).sort((a, b) =>
    b.date.localeCompare(a.date) || b.at.localeCompare(a.at) || a.id.localeCompare(b.id)), kept, onSpread);
  const other = summarizeLeases(rows.filter(t => !t.date), null, dated.rent ? undefined : onSpread);
  return { rent: dated.rent || other.rent, layouts: { ...other.layouts, ...dated.layouts } };
}

// Use the actual, already reviewed and deduplicated observations. Never
// apply the latest date in a group to its older offers, or reuse the old
// median in a narrower time or floor-area band.
function windowTotals(row, kept) {
  const anchor = leaseAnchor(row);
  const groups = { ask: row.ask, rent: row.rent, ...row.layouts };
  for (const days of offerWindows) {
    for (const [key, g] of Object.entries(groups)) {
      const end = key === "ask" ? g?.at : anchor;
      if (!g?.last || !inWindow(g.last, end, days) || inWindow(g.first, end, days)) continue;
      const subset = kept.get(g).filter(t => inWindow(t.date, end, days));
      assert.ok(subset.length && subset.length < g.count, "日期筛选分组错误");
      const view = (row.recent ||= {})[days] ||= {};
      view[key] = key === "ask" || key === "rent" ? summaryOf(subset, key === "rent") : layoutGroup(subset);
    }
  }
}

function verifiedSales(item, proofs, code) {
  const rows = [];
  for (const t of item.sale) {
    // 卓越维港南区，270.46 ㎡ / 2,130 万。与公开拍卖报道的标的高度相似，
    // 暂不纳入普通二手挂牌。仅隔离该套，不影响独立成交。https://c.460.net.cn/a/622697.html
    if (code === "sz" && t.id === "7655592600056905779") continue;
    const p = proofs.get(t.id);
    if (!p) continue;
    assert.ok(p.code === code && p.community === item.id && p.unit === t.unit && p.rooms === t.rooms &&
      Number.isFinite(p.area) && Math.abs(p.area - t.area) <= .01 && day(p.date), "挂牌详情与小区卡片不一致");
    const at = observedDate(p.observed);
    if (p.date > at || Date.parse(at) - Date.parse(p.date) > 365 * 86400000) continue;
    assert.ok(Math.abs(Date.parse(at) - Date.parse(observedDate(item.observed))) <= 7 * 86400000,
      "挂牌核对和小区页面不在同一观察窗口");
    // Exclude large conflicts. Never infer a different community from a price.
    if (item.years && p.built && (p.built < item.years[0] - 5 || p.built > item.years[1] + 5)) continue;
    if (code === "sz" && (t.unit < 8000 || t.unit > 300000)) continue;
    assert.ok(p.total === undefined || (Number.isFinite(p.total) && p.total > 0 &&
      Math.abs(p.total * 10000 - t.unit * t.area) <= Math.max(5000, p.total * 50)), "挂牌示例的总价与单价、面积不符");
    rows.push({ id: t.id, at, date: p.date, amount: t.unit, area: t.area, rooms: t.rooms,
      source: "xfl", ...(p.total !== undefined ? { total: p.total } : {}) });
  }
  return recentRows(rows, 365);
}

// Filter against the last observation in each group. Checking another
// card today must not make a much older observation look current.
function recentRows(rows, days) {
  const latest = rows.reduce((last, t) => Math.max(last, Date.parse(t.at)), 0);
  return rows.filter(t => latest - Date.parse(t.at) <= 7 * 86400000 &&
    (!t.date || latest - Date.parse(t.date) <= days * 86400000));
}

// Offline review of visible residential listings. Portal update dates are
// distinct from first publication. Keep only the minimum facts, never agents,
// descriptions, contact data or full addresses. No guesses from URL ids.
function fangListing(raw, code) {
  assert.ok(isReviewedCity(code) && raw?.code === code && ["esf", "zf"].includes(raw.kind) &&
    label(raw.district) && label(raw.name) && raw.name.length >= 3 && raw.reviewed === true && day(raw.date) &&
    (label(raw.zone) || (code === "sz" && raw.zone === undefined)), "缺少房天下逐套核对记录");
  const lease = raw.kind === "zf";
  if (raw.building !== undefined) {
    assert.ok(code === "sz" && !lease && !raw.desktop && raw.building === "独栋" &&
      !raw.sourceName && raw.rooms >= 3 && raw.area >= 120 && raw.area <= 800 &&
      raw.amount === Math.round(raw.total * 10000 / raw.area), "独栋挂牌需按总价和建筑面积复算");
  }
  if (raw.estateId !== undefined || raw.estateUrl !== undefined) {
    assert.ok(label(raw.zone) && typeof raw.estateId === "string" && /^[1-9]\d{8,11}$/.test(raw.estateId) &&
      (raw.desktop ? raw.estateUrl === `https://${code}.esf.fang.com/house-xm${raw.estateId}/` :
        raw.estateUrl === undefined), "房天下小区详情编号不符");
  }
  // This source also labels a separate development-wide reference. Keep
  // it for plausibility checks only, never substitute it for a unit price.
  if (raw.desktop !== undefined) {
    assert.ok(!lease && raw.desktop === true && label(raw.zone) && raw.tenureType === "商品房" &&
      Number.isSafeInteger(raw.refPrice) && raw.refPrice > 0, "缺少桌面挂牌的商品房用途或同页小区参考");
  }
  if (raw.refPrice !== undefined) {
    assert.ok(!lease && (raw.desktop || raw.estateId) && Number.isSafeInteger(raw.refPrice) && raw.refPrice > 0,
      "缺少同一项目的挂牌参考依据");
    if (raw.amount > raw.refPrice * 1.8 || raw.refPrice > raw.amount * 1.8) return null;
  }
  if (raw.sourceName !== undefined) {
    // The 海滨花园 listing appears with and without its 蛇口 qualifier.
    // Never strip arbitrary parentheses, numbers or phases to make a match.
    const same = normalizeCommName(raw.name) === normalizeCommName(raw.sourceName);
    // Address and building name independently confirmed at 爱榕路 48 号.
    // The shorter portal name is restricted to these reviewed offers.
    const qualified = code === "sz" && raw.district === "南山" && (
      (raw.sourceName === "海滨花园(蛇口)" && raw.name === "海滨花园") ||
      (lease && raw.name === "雍景湾花园" && raw.sourceName === "雍景湾" &&
        ["3_513054476", "3_513054566", "3_513054454"].includes(raw.id)));
    assert.ok(same || qualified, "挂牌原名和核对名称不一致");
  }
  const at = observedDate(raw.observed);
  assert.ok(typeof raw.id === "string" && /^[38]_\d{8,12}$/.test(raw.id) &&
    raw.date <= at && raw.dateBasis === (lease ? "更新" : raw.desktop ? "挂牌" : "发布") &&
    raw.use === (lease ? "住宅整租" : "二手住宅"), "房源编号、日期或用途不符");
  const { area, rooms, amount } = raw;
  assert.ok(Number.isFinite(area) && area >= 15 && area <= (lease ? 600 : 1000) &&
    Number.isInteger(rooms) && rooms >= 1 && rooms <= 8 && Number.isInteger(amount) &&
    (lease ? amount >= 300 && amount <= 200000 && amount / area >= 5 && amount / area <= 500 :
      amount >= (code === "sz" ? 8000 : 1000) && amount <= (code === "sz" ? 300000 : 400000) && Number.isFinite(raw.total) &&
      Math.abs(raw.total * 10000 / area - amount) < 3), "挂牌总价、单价、面积或户型不一致");
  if (Date.parse(at) - Date.parse(raw.date) > (lease ? 183 : 365) * 86400000) return null;
  return { at, source: "fang", id: raw.id, date: raw.date, amount, area, rooms, ...(!lease ? { total: raw.total } : {}), ...(raw.desktop ? { desktop: true } : {}) };
}

// A search page may put a neighbourhood in the district field. Do not
// remap an arbitrary "布吉" or "高新" without the matching city and zone.
const bujiAreas = new Set(["布吉街", "木棉湾", "大芬", "长龙", "上水径", "下水径", "南岭", "丹竹头", "布吉关"]);
const suzhouAreas = new Set(["狮山", "浒墅关", "通安", "科技城", "枫桥", "横塘", "马涧"]);
function portalDistrict(code, district, zone) {
  // 金湾区政府的镇街目录列出南水、平沙。不能由港区名推断其他板块的归属。
  if (code === "zh" && ["高栏港", "高栏港区"].includes(district) &&
      ["平沙", "平沙镇", "南水", "南水镇"].includes(zone)) return "金湾";
  if (code === "cd" && district === "龙泉" && zone === "龙泉驿") return "龙泉驿";
  if (code === "nanjing" && district === "雨花" && ["雨花新村", "板桥"].includes(zone)) return "雨花台";
  if (code === "sz" && district === "布吉" && bujiAreas.has(zone)) return "龙岗";
  if (code === "suzhou" && ["高新", "高新区"].includes(district) && suzhouAreas.has(zone)) return "虎丘";
  return district;
}

// The project field conflicts with an explicit name in the headline or
// description. Re-importing an archived card cannot resolve its address.
const conflictingLeaseIds = new Set([
  "suzhou/4875736638365700", // 蠡墅花园天华苑东区 / 石湖景苑
  "hf/2507558971235340", // 合浦东村 / 芳草雅苑
]);

// Preserve phases and tower suffixes. Only a redundant, explicit district
// qualifier in parentheses is removed from a confirmed rental record.
function portalLease(raw, code, source) {
  const { district, zone, name, id, date, amount, area, rooms } = raw;
  const aj = source === "anjuke";
  assert.ok(raw.code === code && (raw.gPage === undefined || (aj && raw.gPage === true)) &&
    (aj ? anjukeId(id) : wubaId(id)) && label(name) && label(district) &&
    label(zone) && name.length >= 3 && raw.detail === true && raw.whole === true && day(date),
  (aj ? "安居客" : "58 同城") + "整租缺少同城市的房屋编码、区位或日期");
  const at = observedDate(raw.at);
  assert.ok(date <= at && Number.isInteger(amount) && amount >= 300 && amount <= 200000 &&
    Number.isInteger(rooms) && rooms >= 1 && rooms <= 8 && Number.isFinite(area) &&
    area >= 15 && area <= 600 && amount / area >= 5 && amount / area <= 500, "整租单价、面积或日期不符");
  if (Date.parse(at) - Date.parse(date) > 183 * 86400000) return null;
  if (aj && conflictingLeaseIds.has(code + "/" + id)) return null;
  const site = aj && UnitSites.resolveLease(code, raw);
  if (site === null) return null;
  const trimmed = name.replace(/[（(]([^()（）]+)[)）]$/, (suffix, place) => place === district ? "" : suffix);
  const mixed = trimmed.includes("商住楼");
  if (mixed && !(aj && code === "sz" && !raw.gPage && name === trimmed && /^[^()（）]+商住楼$/.test(name) &&
      raw.housingUse === "普通住宅")) return null;
  if (trimmed.length < 3 || noEstimate(trimmed) || /(?:办公|写字楼|酒店|商铺|商业|工业|仓库|厂房|宿舍|车位|车库)/.test(trimmed)) return null;
  const key = keyFor(portalDistrict(code, district, zone), site?.name || trimmed, code);
  return { key, ...(site ? { site } : {}), ...(mixed ? { project: name } : {}), item: { source, at, id, date, amount, area, rooms,
    ...(raw.gPage ? { gPage: true } : {}) } };
}

const anjukeListing = (raw, code) => portalLease(raw, code, "anjuke");
const wubaListing = (raw, code) => portalLease(raw, code, "wuba");

// A letting page identifies the community, not a specific listing. Filters
// may show overlapping flats. Reject inconsistent identities in either
// direction before deduplicating the numeric quotes across all publishers.
function agencyLeases(pages, code, excluded = new Set(), stationRows = []) {
  return agencyQuotes({ pages, code, excluded, stationRows });
}

function agencyAsks(pages, code, excluded = new Set(), rentalPages = [], stationRows = []) {
  return agencyQuotes({ pages, code, excluded, rentalPages, stationRows, sale: true });
}

// The same portal uses numeric community ids in both sections. Reject
// ambiguous matches before counting quotes found on multiple result pages.
function agencyQuotes({ pages, code, excluded, stationRows = [], sale = false, rentalPages = [] }) {
  const ineligible = name => noEstimate(name) || /商铺|商厦|商住|写字楼|宿舍|厂房|酒店|底商|仓库|学校|商业|工业|园区$|车位|地下|大厦$|办公|别墅|公寓|商务|公司|中心$|人才住房|城中村|服务式/.test(name);
  const names = new Map(), communities = new Map(), ambiguous = new Set(excluded);
  const urls = new Set(), quotes = [];
  const link = sale ? agencySaleLink : agencyRentalLink;
  function register(page) {
    const { id, name, zone } = page;
    const key = keyFor(park.quoteDistrict(code, page), name, code);
    const signature = [id, zone, name].join("|");
    if (names.has(key) && names.get(key) !== signature) ambiguous.add(key);
    if (communities.has(id) && communities.get(id) !== key) {
      ambiguous.add(key);
      ambiguous.add(communities.get(id));
    }
    names.set(key, signature);
    communities.set(id, key);
    return key;
  }
  for (const page of rentalPages) register(page);
  for (const page of pages) {
    const { name, district, zone, id, option, rows } = page;
    const linkId = option ? id + "/" + option : id;
    assert.ok(page.code === code && [name, district, zone].every(label) && name.length >= 3 &&
      typeof id === "string" && /^[1-9]\d{2,17}$/.test(id) && typeof option === "string" &&
      agencyRentalZone(code, district) && link(code, { source: "agency", id: linkId }) &&
      Array.isArray(rows) && rows.length > 0 && rows.length <= 40 && !urls.has(linkId),
    "我爱我家小区挂牌页的编号、区划或记录数无效，或页面重复");
    urls.add(linkId);
    const at = observedDate(page.at), key = register(page);
    if (ineligible(name)) continue;
    for (const row of rows) {
      assert.ok(Array.isArray(row) && row.length === (sale ? 5 : 4),
        sale ? "出售挂牌仅接收标注日期、室数、面积、单价和总价" : "整租挂牌仅接收发布日期、室数、面积、月租");
      const [date, rooms, area, amount, total] = row;
      const item = { source: "agency", at, id: linkId, date, rooms, area, amount };
      if (sale) item.total = total;
      assert.ok((sale ? agencySaleQuote(item) : agencyRentalQuote(item)) && date <= at,
        "我爱我家挂牌的室数、报价、面积或日期不符");
      if (Date.parse(at) - Date.parse(date) <= (sale ? 365 : 183) * 86400000) quotes.push({ key, item });
    }
  }
  // Numeric community pages fix the identity. A station search can only
  // supplement them when its repeated card address agrees with that page.
  const zones = new Map(), uncertain = new Set();
  for (const { name, district, zone } of stationRows) {
    const key = keyFor(district, name, code);
    if (zones.has(key) && zones.get(key) !== zone) uncertain.add(key);
    zones.set(key, zone);
  }
  for (const { name, district, zone, item } of stationRows) {
    assert.ok(item?.source === "agency" && link(code, item) &&
      (sale ? item.id.startsWith("station/") && agencySaleQuote(item) :
        item.id.startsWith("subway/") && agencyRentalQuote(item)), "车站挂牌类型或报价不符");
    const key = keyFor(district, name, code);
    if (ineligible(name) || uncertain.has(key) || names.has(key) && !names.get(key).endsWith("|" + zone + "|" + name)) continue;
    quotes.push({ key, item });
  }
  return quotes.filter(t => !ambiguous.has(t.key));
}

function reviewedRentals(item, code, proofs, skip) {
  const rows = [], at = observedDate(item.observed);
  for (const t of item.rent) {
    if (!validId(t.id) || skip.has(t.id)) continue;
    const card = { id: t.id, at, amount: t.amount, area: t.area, rooms: t.rooms, source: "xfl" };
    const proof = proofs.get(t.id);
    if (proof) {
      assert.ok(proof.code === code && proof.id === t.id && proof.community === item.id, "整租详情与小区不一致");
      const detailAt = observedDate(proof.observed);
      assert.ok(Math.abs(Date.parse(detailAt) - Date.parse(at)) <= 7 * 86400000, "整租详情和小区页面复核间隔过长");
      if (["unavailable", "mismatch", "shared"].includes(proof.discard)) continue;
      assert.ok(!proof.discard && proof.rooms === t.rooms && proof.amount === t.amount &&
        Number.isFinite(proof.area) && proof.area >= 15 && proof.area <= 600 &&
        (t.area === proof.area || (Number.isInteger(t.area) && Math.abs(t.area - proof.area) < 1)),
      "整租详情的户型、金额或面积不符");
      // Keep the advertised date unknown even after verifying this link.
      card.area = proof.area;
      card.at = detailAt;
      card.detailAt = detailAt;
    }
    rows.push(card);
  }
  return rows;
}

// The rental detail has no user-visible listing date. Its site timestamp
// can reject a stale page, never promote one into a dated group. Require
// one site per name and one name per site within this source.
function kfangRentalGroups(rows, code, excluded, reserve) {
  const groups = new Map(), sites = new Map(), mixed = new Set(excluded);
  for (const row of rows) {
    const at = observedDate(row.at);
    assert.ok(row.code === code && validKfangRent(row, at), "看房网整租的小区、用途、核对时间或房源有误");
    reserve("kfang-zf/" + row.id);
    const key = keyFor(row.district, row.name, code);
    const other = sites.get(row.estate);
    if (other && other !== key) {
      mixed.add(other);
      mixed.add(key);
    }
    sites.set(row.estate, key);
    if (!groups.has(key)) groups.set(key, { estate: row.estate, zone: row.zone, name: row.name, items: [] });
    const group = groups.get(key);
    if (group.estate !== row.estate || group.zone !== row.zone || group.name !== row.name) mixed.add(key);
    const { id, amount, area, rooms } = row;
    group.items.push({ source: "kfang", id, amount, area, rooms, at });
  }
  for (const key of mixed) groups.delete(key);
  return groups;
}

function addKfangSales(rows, code, excluded, reserve, asks) {
  const estates = new Map(), groups = new Map(), mixed = new Set();
  for (const row of rows) {
    assert.ok(row?.code === code && row.detail === true && row.use === "住宅" &&
      day(row.date) && validKfangUnit(row), "看房网房源详情或住宅用途无效");
    reserve("kfang/" + row.id);
    const at = observedDate(row.at);
    if (row.date > at || Date.parse(at) - Date.parse(row.date) > 365 * 86400000) continue;
    const key = keyFor(row.district, row.name, code);
    const other = estates.get(row.estate);
    if (other && other !== key) {
      mixed.add(other);
      mixed.add(key);
    }
    estates.set(row.estate, key);
    if (excluded.has(key) && !confirmedProject(code, key, "kfang", row)) {
      mixed.add(key);
      continue;
    }
    if (!groups.has(key)) groups.set(key, { estate: row.estate, zone: row.zone, items: [] });
    const group = groups.get(key);
    if (group.estate !== row.estate || group.zone !== row.zone) mixed.add(key);
    const { id, area, rooms, amount, total, date } = row;
    group.items.push({ source: "kfang", id, area, rooms, amount, total, date, at });
  }
  for (const [key, group] of groups) {
    if (mixed.has(key)) continue;
    if (!asks.has(key)) asks.set(key, []);
    asks.get(key).push(...group.items);
  }
}

// A heading can point to the adjacent project or even the wrong district.
// Never move these listings to a second name based on the heading alone.
const disputedSales = new Map([
  // https://sz.esf.fang.com/chushou/8_1025361332.htm
  ["8_1025361332", { key: "南山|碧涛苑公寓", issue: "salePlace", at: "2027-01-01" }],
  // https://m.fang.com/esf/sz/8_1024642210.html
  ["8_1024642210", { key: "南山|招商海琴花园", issue: "saleName", at: "2027-01-01" }],
]);

function collectOffers({ code, offerNames = new Map(), checks, uses, guides, saleGuides, listings, apartments, catalogue, fang = [], njBoard = [], nbBoard = [], suBoard = [], kfang = [], kfangRentals = [], anjuke = [], wuba = [], agencySales = [], agencyRentals = [], stationRows = [], stationSales = [],
  proofs = new Map(), leaseProofs = new Map(), excluded = new Set(), previous = new Map(),
  aliases = new Map(), combined = new Map(), skipSales = new Set(), skipRents = new Set() }) {
  const xfl = new Map(), rentals = new Map(), asks = new Map();
  const used = new Set();
  const reserve = id => {
    assert.ok(!used.has(id), "重复房源编号或多次快照混用 " + id);
    used.add(id);
  };
  // Retain literal project names privately for the name-only directory.
  // Collect all competing spellings, including those rejected below.
  for (const row of [...agencyRentals, ...agencySales]) {
    rememberProject(offerNames, keyFor(park.quoteDistrict(code, row), row.name, code), row.name);
  }
  for (const row of [...stationRows, ...stationSales, ...kfang]) {
    rememberProject(offerNames, keyFor(row.district, row.name, code), row.name);
  }
  for (const info of listings) {
    assert.ok(info?.n && info.district && validId(info.id) && Array.isArray(info.sale) && Array.isArray(info.rent));
    const key = keyFor(listingDistrict(code, info), info.n, code);
    rememberProject(offerNames, key, info.n);
    if (excluded.has(key) || (code === "dg" && excluded.has(keyFor(info.district, info.n, code)))) continue;
    reserve("house/" + info.id);
    for (const t of [...info.sale, ...info.rent]) {
      assert.ok(validId(t.id), "房源编号无效");
      reserve("offer/" + t.id);
    }
    // The two catalogues mix phases at 海境界. Neither reassign the
    // units by floor area nor let unlabelled offers enter a phase.
    // https://news.szhome.com/306009.html
    if (code === "sz" && (info.id === "6782470497050296589" || info.id === "6581417086545821956")) {
      noteSpread(checks, keyFor("南山", "海境界家园一期"), "phaseMix", "2027-01-01");
      noteSpread(checks, keyFor("南山", "海境界家园二期"), "phaseMix", "2027-01-01");
      continue;
    }
    if (!xfl.has(key)) xfl.set(key, info);
    else if (xfl.get(key)?.id !== info.id) xfl.set(key, null);
  }
  for (const t of apartments) {
    if (t.discard || t.addressCheck !== true || !t.name || !t.region || !day(t.date)) continue;
    const m = /^https:\/\/istay\.cn\/zh\/(sz|bj|sh)\/product\/([\da-f-]{36})$/.exec(t.url);
    if (!m || m[1] !== code) continue;
    reserve("istay/" + m[2]);
    const at = observedDate(t.at);
    if (t.date > at || Date.parse(at) - Date.parse(t.date) > 183 * 86400000) continue;
    const key = keyFor(t.region, t.name, code);
    rememberProject(offerNames, key, t.name);
    if (!rentals.has(key)) rentals.set(key, []);
    rentals.get(key).push({ at, source: "istay", id: m[2], date: t.date, amount: t.price, area: t.size, rooms: t.rooms });
  }
  if (catalogue) {
    assert.ok(code === "sz" && Array.isArray(catalogue.rows) && catalogue.rows.length, "整租目录不符");
    const at = observedDate(catalogue.at);
    for (const t of catalogue.rows) {
      assert.ok(t.name && t.region && typeof t.id === "string" && /^\d{1,8}$/.test(t.id) &&
        day(t.date) && day(t.updated) && t.date <= t.updated, "整租目录字段不符");
      reserve("celine/" + t.id);
      if (t.updated > at || Date.parse(at) - Date.parse(t.date) > 183 * 86400000) continue;
      const name = celineProject(t);
      if (!name) continue;
      const key = keyFor(t.region, name, code);
      rememberProject(offerNames, key, t.name);
      if (!rentals.has(key)) rentals.set(key, []);
      rentals.get(key).push({ at, source: "celine", id: t.id, date: t.date, amount: t.price, area: t.size, rooms: t.rooms });
    }
  }
  // Names repeated across two different subdistricts on a portal are
  // unsafe even if only one of the locations has an OSM outline.
  const zones = new Map(), ambiguous = new Set(excluded), verified = [];
  for (const [rows, parse] of [[anjuke, anjukeListing], [wuba, wubaListing]]) {
    for (const raw of rows) {
      const quote = parse(raw, code);
      if (!quote) continue;
      const { key, item } = quote;
      if (!quote.site) rememberProject(offerNames, key, raw.name);
      if (quote.project) {
        const sale = saleGuides?.get(key), rent = guides?.get(key);
        if (sale?.name !== quote.project || rent?.street !== sale.guide.street + "街道" ||
            aliases.has(key) || [...aliases.values()].some(a => a.key === key) || uses?.has(key)) continue;
      }
      reserve(item.source + "/" + item.id);
      if (zones.has(key) && zones.get(key) !== raw.zone) ambiguous.add(key);
      zones.set(key, raw.zone);
      verified.push(quote);
    }
  }
  for (const { key, item } of verified) {
    if (ambiguous.has(key)) continue;
    if (!rentals.has(key)) rentals.set(key, []);
    rentals.get(key).push(item);
  }
  for (const { key, item } of agencyLeases(agencyRentals, code, excluded, stationRows)) {
    if (!rentals.has(key)) rentals.set(key, []);
    rentals.get(key).push(item);
  }
  for (const { key, item } of agencyAsks(agencySales, code, excluded, agencyRentals, stationSales)) {
    if (!asks.has(key)) asks.set(key, []);
    asks.get(key).push(item);
  }
  // 公示的房源按挂牌处理。只接收逐页核对过的记录，
  // 与平台报价一起做跨来源去重、日期、面积和离散程度检查。
  function addBoard(rows, parse, city) {
    for (const row of rows) {
      const item = parse(row, code);
      assert.ok(item, city + "挂牌的来源、用途、价格或日期不符");
      const rental = row.kind === "rent";
      reserve(item.source + (rental ? "/rent/" : "/sale/") + item.id);
      const district = item.source === "suBoard" ? suDistrict(row.district, row.name) : row.district;
      const key = keyFor(district, row.name, code);
      rememberProject(offerNames, key, row.name);
      if (excluded.has(key) || uses?.has(key)) continue;
      const bucket = rental ? rentals : asks;
      if (!bucket.has(key)) bucket.set(key, []);
      bucket.get(key).push(item);
    }
  }
  addBoard(njBoard, njQuote, "南京");
  addBoard(nbBoard, nbQuote, "宁波");
  addBoard(suBoard, suQuote, "苏州");
  addKfangSales(kfang, code, excluded, reserve, asks);
  const fangGroups = new Map(), uncertain = new Set(excluded), detached = new Set();
  const fangProjects = new Map(), mismatched = new Set();
  for (const raw of fang) {
    const item = fangListing(raw, code);
    if (!item) continue;
    reserve("fang/" + raw.kind + "/" + raw.id);
    const unit = UnitSites.resolve(code, raw);
    if (unit === null) continue;
    const key = keyFor(portalDistrict(code, raw.district, raw.zone), unit?.name || fangLocalName(code, raw), code);
    // A specific phase from a headline never becomes a directory alias.
    if (!unit) rememberProject(offerNames, key, raw.sourceName || raw.name);
    if (raw.building || uses?.get(key)?.reference.kind === "独栋住宅" && raw.kind === "esf") {
      const site = uses?.get(key);
      assert.ok(site?.reference.kind === "独栋住宅" && site.name === raw.name &&
        raw.building === "独栋", "不能将低层住宅与普通挂牌混用 " + raw.name);
      detached.add(item);
    }
    const dispute = code === "sz" && raw.kind === "esf" && disputedSales.get(raw.id);
    if (dispute) {
      if (key === dispute.key) noteSpread(checks, key, dispute.issue, dispute.at);
      continue;
    }
    if (raw.estateId) {
      const other = fangProjects.get(raw.estateId);
      if (other && other !== key) {
        mismatched.add(other);
        mismatched.add(key);
      }
      fangProjects.set(raw.estateId, key);
    }
    if (!fangGroups.has(key)) fangGroups.set(key, []);
    fangGroups.get(key).push({ raw, item, bucket: raw.kind === "zf" ? rentals : asks });
  }
  for (const [key, rows] of fangGroups) {
    const zones = new Set(rows.map(t => t.raw.zone).filter(Boolean));
    const estates = new Set(rows.map(t => t.raw.estateId).filter(Boolean));
    const sameName = rows.every(({ raw }) => raw.name === rows[0].raw.name && !raw.sourceName);
    // Rental pages print the two labels joined together (蓬江区滨江新区).
    // A matching sale page separates district and plate. Allow the single
    // misplaced 区 only when the full strings and the original names match.
    const sale = zones.size > 1 && rows.find(({ raw }) => raw.kind === "esf" &&
      !raw.desktop && raw.district.endsWith("区") && raw.zone)?.raw;
    const sameLocation = sale && rows.every(({ raw }) => raw.name === sale.name && !raw.sourceName &&
      (raw.district === sale.district && raw.zone === sale.zone ||
       raw.kind === "zf" && raw.district + "区" === sale.district && raw.zone === "区" + sale.zone));
    if (mismatched.has(key)) { uncertain.add(key); continue; }
    if (excluded.has(key) && !rows.every(t => confirmedProject(code, key, "fang", t.raw))) continue;
    let keep = rows;
    if (estates.size > 1) { uncertain.add(key); continue; }
    if (zones.size > 1 && !sameLocation) {
      // If each plate independently links to the same project, only keep
      // those linked units. An unlinked legacy advert is not corroboration
      // and must not cancel all the other verified records either.
      keep = rows.filter(t => t.raw.estateId);
      const distinct = new Set(keep.map(t => t.raw.zone));
      if (!sameName || estates.size !== 1 || distinct.size !== zones.size) {
        uncertain.add(key);
        continue;
      }
      if (keep.length !== rows.length) {
        uncertain.add(key); // do not reinsert unlinked prior units below
        noteSpread(checks, key, "noProject", keep.map(t => t.item.at).sort().at(-1));
      }
    }
    for (const { item, bucket } of keep) {
      if (!bucket.has(key)) bucket.set(key, []);
      bucket.get(key).push(item);
    }
  }
  if (previous.size) {
    const renamed = new Set([...aliases.keys(), ...[...aliases.values()].map(a => a.key)]);
    for (const [key, group] of previous) {
      if (renamed.has(key) || excluded.has(key)) continue;
      for (const t of group.rows) {
        if ((t.source === "anjuke" ? ambiguous : uncertain).has(key)) continue;
        reserve(t.source + (t.source === "fang" ? "/zf/" : "/") + t.id);
        if (!rentals.has(key)) rentals.set(key, []);
        rentals.get(key).push(t);
      }
    }
  }
  const backup = kfangRentalGroups(kfangRentals, code, excluded, reserve);
  const output = new Map();
  function group(item, ...keys) {
    const rent = keys.flatMap(k => rentals.get(k) || []);
    const offers = keys.flatMap(k => asks.get(k) || []);
    const row = {};
    if (item) {
      if (!skipSales.has(item.id)) offers.push(...verifiedSales(item, proofs, code));
      rent.push(...reviewedRentals(item, code, leaseProofs, skipRents));
    }
    // Never pool two undated channels or fill an intentionally withheld
    // spread with another quote. Use one separately checked fallback.
    if (!rent.length && backup.size && keys.every(k => !uses?.has(k) && !checks?.get(k)?.rent)) {
      const candidates = keys.map(k => backup.get(k)).filter(Boolean);
      if (candidates.length === 1) rent.push(...candidates[0].items);
    }
    // A matching complex name is insufficient for a detached listing.
    // Only the separately reviewed building type may enter its unit price.
    if (keys.some(k => uses?.get(k)?.reference.kind === "独栋住宅") || offers.some(t => detached.has(t))) {
      if (keys.length !== 1) return null;
      assert.ok(offers.every(t => detached.has(t)), "需独立核对每套独栋建筑类型 " + keys[0]);
    }
    // One local observation window per home. Never blend old saved offers
    // into a refreshed sample under the latest date.
    const kept = new Map();
    const notice = kind => checks && keys.length === 1 ?
      at => noteSpread(checks, keys[0], kind, at) : undefined;
    const sales = cleanOffers(recentRows(offers, 365).sort((a, b) => b.date.localeCompare(a.date)), false, notice("ask"));
    if (sales.length && keys.some(k => uses?.get(k)?.parts)) {
      // A shared portal name need not cover the same buildings or uses
      // as the map outline. Preserve examples, never pool the phases.
      const recent = [...sales].sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
      const seen = new Set();
      row.unphased = [];
      for (const t of recent) {
        const key = (t.source || "xfl") + "/" + t.id;
        if (seen.has(key)) continue;
        seen.add(key);
        row.unphased.push(summaryOf([t], false));
        if (row.unphased.length === 5) break;
      }
    } else if (sales.length) {
      row.ask = summaryOf(sales, false);
      kept.set(row.ask, sales);
    }
    const { rent: r, layouts } = selectLeases(recentRows(rent, 183), kept, notice("rent"));
    if (r) row.rent = r;
    if (Object.keys(layouts).length) row.layouts = layouts;
    windowTotals(row, kept);
    if (xflSaleCount(row.ask) || row.unphased?.some(xflSaleCount) || [r, ...Object.values(layouts)].some(q => q && !q.kfang && !hasDates(q))) row.xfl = item.id;
    return r || row.layouts || row.ask || row.unphased ? row : null;
  }
  for (const key of new Set([...xfl.keys(), ...rentals.keys(), ...asks.keys(), ...backup.keys()])) {
    const row = group(xfl.get(key), key);
    if (row) output.set(key, row);
  }
  // Keep only one listing page. A candidate still needs a single reviewed
  // OSM id and no competing geometry before linkMarket can apply it.
  for (const [key, a] of aliases) {
    if (a.dealOnly || !output.has(key) || !output.has(a.key)) continue;
    let page = xfl.get(key) || xfl.get(a.key);
    if (xfl.has(key) && xfl.has(a.key)) {
      // 深圳卫健委按门牌区分前海路 189 号一期与 70 号二期。
      // 只用标出 189 号的目录。另一目录只写前海路，不能叠加。
      const phase = xfl.get(key), original = xfl.get(a.key);
      if (code !== "sz" || a.id !== 247154074 || key !== "南山|泛海拉菲花园1期" ||
          a.key !== "南山|泛海拉菲花园" || phase?.id !== "6581417113343230215" ||
          original?.id !== "6587276438922068237" || phase.plate !== "前海" || original.plate !== "前海") continue;
      page = original;
    }
    const row = group(page, key, a.key);
    if (row) combined.set(key, row);
  }
  return output;
}

function boardPrices(rows, code) {
  const out = new Map(), slots = new Set();
  for (const t of rows) {
    const { value, date, at, slug, rank, name, district } = t;
    const record = { value, date, at, slug, rank };
    assert.ok((t.code === code || code === "sz" && !t.code) && validBoard(record, code) &&
      typeof name === "string" && typeof district === "string" && name && district && !noEstimate(name),
    "榜单城市、价格或日期不符");
    const key = keyFor(district, name, code), slot = [slug, date, rank].join("/");
    assert.ok(!slots.has(slot) && !out.has(key), "小区参考价或榜单位置重复 " + name);
    slots.add(slot);
    out.set(key, { name, record });
  }
  return out;
}

// The figure at the top of a portal page can be different from its dated
// series. Require both the explicitly dated last point and the matching
// monthly summary. A publication month is not a listing or sale date.
function trendPrices(facts, code, excluded = new Set(), history = false) {
  const index = new Map(), blocked = new Set(excluded), seen = new Set();
  for (const fact of facts) {
    const { name, district, zone, id, month, points, summary } = fact;
    const at = observedDate(fact.at);
    const t = { name, zone, id, month, points, value: Math.round(summary), at };
    assert.ok(code === fact.code && fact.slug === trendCity(code) && label(name) && label(district) && label(zone) &&
      fact.residential === true && fact.tenure === 70 && Number.isFinite(summary) && (history ?
        Number.isSafeInteger(fact.historyOsm) && fact.historyOsm !== 0 && label(fact.address) &&
          validPastTrend({ ...t, address: fact.address }, code) :
        fact.historyOsm === undefined && validTrend(t, code)),
    "月度二手参考价缺少住宅用途、月份或有效价格");
    assert.ok(!seen.has(id), "重复的月度参考页");
    seen.add(id);
    if (noEstimate(name) || /写字楼|别墅|商务公寓|办公|商住|商业|酒店|厂房|产业园|商铺|车库|城中村|自建房/.test(name)) continue;
    const key = keyFor(district, name, code);
    if (index.has(key)) blocked.add(key);
    index.set(key, history ? { id: fact.historyOsm, series: { ...t, address: fact.address } } : t);
  }
  for (const key of blocked) index.delete(key);
  return index;
}

function linkMarket(homes, scale, { entrusted, checks, notices, records, quarter, contracts, centanet, agency, addresses, offers, sharedRooms, guides, saleGuides, villages, programs, uses, boards, trends, pastTrends, spellings, aliases = new Map(), combined = new Map() }) {
  const result = [];
  const occupied = new Set(homes.map(h => h.sk.split("|")[1] + "|" + h.norm));
  for (const { sk, norm, points } of homes) {
    const center = homeAnchor(points, scale);
    if (!center || norm.length < 3 || /^(?:\d+号?)?(栋|幢|宿舍|宿舍楼|教工宿舍|职工住宅|职工宿舍)$/.test(norm)) continue;
    const k = sk.split("|")[1] + "|" + norm;
    const ids = points.map(p => p.row[3]).sort((a, b) => a - b);
    const name = points[0].row[2];
    const a = aliases.get(k);
    const alternativeKey = a && ids.length === 1 && ids[0] === a.id && !occupied.has(a.key) ? a.key : null;
    // These names only describe one dwelling type in the sales register.
    // Do not transfer the association to listings, guides or other portals.
    const alias = a?.dealOnly ? null : alternativeKey;
    // Never derive the quarter's price or count from a longer median.
    // Each window must resolve to the same reviewed site independently.
    function saleGroup(rows, names) {
      const typed = a?.dealOnly && name === a.name && alternativeKey && rows.get(alternativeKey);
      const extra = alias && a.salesKey && !occupied.has(a.salesKey) ? rows.get(a.salesKey) : null;
      return rows.get(k) || (alias && rows.get(alias)) ||
        (typed && typed.name === a.source && !typed.partialPlate && typed) ||
        (extra && extra.name === a.salesName && extra) || spellingSubset(names?.get(k), name);
    }
    const deal = saleGroup(records, spellings);
    const qDeal = quarter && saleGroup(quarter.records, quarter.spellings);
    const original = (portal) => {
      const alt = alias && portal?.get(alias);
      return portal?.get(k) || (alt && alt.name === a.source && alt);
    };
    const contract = original(contracts), trade = original(centanet);
    const historical = guides.get(k);
    const guide = !historical?.name ? historical :
      (sk.split("|")[0] !== "江门" || ids.length === 1) && points.every(p => p.row[2] === historical.name) ?
        { street: historical.street, page: historical.page, values: historical.values } : null;
    const other = alias && (combined.get(k) || (!offers.has(k) && offers.get(alias)));
    const registry = sk.startsWith("上海|") && ids.length === 1 && !a && !checks?.get(k)?.rent && entrusted?.get(k);
    const offer = includeShanghai(other || offers.get(k), registry, name);
    if (offer) checkProjectOutline(sk, k, name, ids, other && alias);
    const platform = boards?.get(k);
    const board = platform?.name === name ? platform.record : null;
    const historic = villages?.get(k);
    // Village prices are totals per dwelling. Never use a fuzzy name,
    // include them in market medians or treat them as a unit rent.
    const village = historic?.name === name && !guide && ids.length === 1 ?
      { street: historic.street, values: historic.values, page: historic.page } : null;
    const notice = programs?.get(k);
    let program;
    if (notice && notice.name === name) {
      assert.deepEqual(ids, notice.ids, name + " 的项目范围已变化");
      program = notice.reference;
    }
    const special = uses?.get(k);
    if (special) {
      assert.ok(name === special.name && ids.length === 1 && ids[0] === special.id, name + " 的用途核对范围已变化");
    }
    const past = saleGuides?.get(k);
    // Seven same-district projects occur in different subdistricts in the
    // two editions. Leave out the sale reference until reconciled.
    const ordinaryOrHouse = !special || ["独栋住宅", "别墅地块"].includes(special.reference.kind);
    const saleGuide = past?.name === name && ids.length === 1 && !village && !program && ordinaryOrHouse &&
      (!guide || guide.street === past.guide.street + "街道") && !noEstimate(name) ? past.guide : null;
    if (sk.startsWith("深圳|") && norm.endsWith("商住楼") && offer?.rent?.anjuke) {
      assert.ok(guide && saleGuide && !other, name + " 的商住项目需复核住宅房源、街道和唯一地块");
    }
    const roomGroup = sharedRooms?.get(k);
    const shared = ids.length === 1 && !program && !special && roomGroup?.name === name ? roomGroup.shared : null;
    const trend = !village && !program && !special && !noEstimate(name) ? original(trends) : null;
    const historicalSeries = pastTrends?.get(k);
    const pastTrend = !trend && !village && !program && !special && !noEstimate(name) && ids.length === 1 &&
      ids[0] === historicalSeries?.id && name.replace(/[ ·]/g, "") === historicalSeries.series.name.replace(/[ ·]/g, "") ?
      historicalSeries.series : null;
    let independent = !noEstimate(name) && agency?.get(k);
    const address = addresses?.get(k);
    if (!independent && address && address.name === name && ids.length === 1 &&
        ids[0] === address.id && !occupied.has(address.key) && !noEstimate(name)) {
      const alternate = agency?.get(address.key);
      if (alternate && [alternate.ijSale, ...alternate.ijRents || []]
        .every(t => !t || t.name === address.source)) independent = alternate;
    }
    // Independent of the price index, even for an otherwise unpriced home.
    // Do not transfer a conflict across a spelling, phase or address alias.
    if (checks?.has(k) && notices && ids.length === 1 && !program && !special && !noEstimate(name)) {
      // An old village rent schedule does not resolve a conflict between
      // today's lease listings. Never add a resale comparison for a village.
      const held = checks.get(k);
      const issues = village ? Object.fromEntries(Object.entries(held)
        .filter(([kind]) => kind === "rent" || kind === "tenure")) : { ...held };
      if (independent?.ijSale) { delete issues.ijSale; delete issues.ijArea; }
      if (trade) delete issues.centanet;
      if (offer?.ask) delete issues.ask;
      if (offer?.rent && issues.rent) {
        // When the dated cohort fails, the map can still show a separately
        // labelled undated card. Do not hide the reason for the fallback.
        if (!hasDates(offer.rent)) issues.datedRent = issues.rent;
        delete issues.rent;
      }
      if (Object.keys(issues).length) notices.push({ id: ids[0], sk, name, issues });
    }
    if (!deal && !qDeal && !contract && !trade && !independent && !guide && !saleGuide && !offer && !shared && !board && !trend && !pastTrend && !village && !program && !special) continue;
    const h = { sk, name, ids, ...(deal ? { deal } : {}), ...(qDeal ? { qDeal } : {}), ...(contract ? { contract } : {}),
      ...(trade ? { centanet: trade } : {}), ...independent, ...(board ? { board } : {}), ...(trend ? { trend } : {}), ...offer,
      ...(pastTrend ? { pastTrend } : {}),
      ...(shared ? { shared } : {}), ...(other ? { offerName: a.source } : {}), ...(guide ? { guide } : {}),
      ...(saleGuide ? { saleGuide } : {}), ...(village ? { village } : {}), ...(program ? { program } : {}),
      ...(special ? { usage: special.reference } : {}) };
    if (special?.parts) {
      assert.ok(!h.ask && !h.deal && !h.qDeal && !h.contract && !h.centanet && !h.ijSale && !h.board,
        name + " 的分期用途不同，需重新核对分期后再计入售价");
      // Context only. Even adjacent phases can have different property uses.
      // Fail a refresh if a phase now has a separate polygon or source name.
      h.partSales = special.parts.map(part => {
        const key = keyFor(sk.split("|")[1], part);
        const r = records.get(key);
        assert.ok(!occupied.has(key) && r?.name === part && !r.partialPlate, part + " 需重新核对成交分期");
        const { name, count, channels, value, meanArea } = r;
        return { name, count, channels, value, meanArea };
      });
    }
    if (needsCenter(h)) h.center = center.row.slice(0, 2);
    else if (h.ids.length === 1 && (h.usage || h.program || h.village)) h.reviewPoint = center.row.slice(0, 2);
    result.push(h);
  }
  return result.sort((a, b) => a.ids[0] - b.ids[0]);
}

module.exports = { shanghaiOffers, observedDate, agencyLeases, agencyAsks, boardPrices, trendPrices, anjukeListing, wubaListing, fangListing, verifiedSales, selectLeases, collectOffers, historicGuides, historicalSaleGuides, publicationGuides, districtKey, portalDistrict, keyFor, linkMarket, summarize, summarizeLeases };
