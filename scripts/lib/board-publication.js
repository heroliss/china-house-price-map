// Keep board reference prices, ranking samples and property specifications on
// independent clocks. The date of one successful page cannot refresh a city.
const fs = require("node:fs");
const path = require("node:path");
const { writeJson } = require("./sources");
const { BUILTIN_CITY_CODES } = require("./cities");

const publishingDay = ms => Math.floor((ms + 8 * 3600000) / 86400000);

function verifyDate(at) {
  if (typeof at !== "string" || !/^\d{4}-\d\d-\d\d(?:T\d\d:\d\d:\d\d(?:\.\d{1,3})?Z)?$/.test(at) ||
      !Number.isFinite(Date.parse(at)) || new Date(at).toISOString().slice(0, 10) !== at.slice(0, 10) || Date.parse(at) > Date.now() + 86400000) {
    throw Error("小区快照日期无效 " + at);
  }
}
function verifyRef(ref) {
  verifyDate(ref?.at);
  const { p, period, at } = ref;
  if (!Number.isSafeInteger(p) || p < 800 || p > 450000 || !/^20\d\d-(?:0[1-9]|1[012])$/.test(period) ||
      period > new Date(Date.parse(at) + 8 * 3600000).toISOString().slice(0, 7)) throw Error("板块参考价或所属月无效");
}
function prepareMarket(market) {
  const boards = new Map();
  for (const d of Object.values(market.platesByDistrict)) {
    if (BUILTIN_CITY_CODES.get(d.city) !== d.code) throw Error("未知城市或城市编号不一致 " + d.city);
    for (const p of d.plates) {
      if (!p.u?.startsWith(d.du + "_") || !p.u.startsWith(d.code + "_list_") ||
          !/^[a-z0-9]+_list_\d+_\d+$/.test(p.u) || boards.has(p.u)) throw Error("板块编号重复或越界 " + p.u);
      // Migration of legacy prices previously multiplied by a district correction.
      if (p.rp != null) p.p = p.rp;
      delete p.rp;
      if (!Number.isSafeInteger(p.p) || p.p <= 0 || p.p > 1e6) throw Error("板块价格无效 " + p.u);
      boards.set(p.u, p);
    }
    delete d.scaleFactor;
  }
  market.schemaVersion = 2;
  market.cityCodes = { ...market.cityCodes, ...Object.fromEntries(BUILTIN_CITY_CODES) };
  return boards;
}

function reconcileShard(shard, boards, districts = new Map()) {
  const { city, code, updatedAt } = shard;
  if (!city || !code || BUILTIN_CITY_CODES.get(city) !== code) throw Error("小区分片城市不一致 " + city);
  verifyDate(updatedAt);
  const verified = new Map();
  const held = { ...shard.held };
  const dates = { ...shard.dates };
  let newest = "", removed = 0;
  const keep = new Map();
  for (const [slug, ref] of Object.entries(shard.references || {})) {
    const district = districts.get(slug);
    const p = district ? district.reference : boards.get(slug);
    if ((!district && !p) || !slug.startsWith(code + "_list_")) throw Error("板块与小区编号不一致 " + slug);
    verifyRef(ref);
    if (Date.parse(ref.at) > Date.parse(updatedAt)) throw Error("板块快照时间越界 " + slug);
    if (p?.period && (ref.period < p.period || Date.parse(ref.at) < Date.parse(p.at))) {
      throw Error("板块参考价日期回退 " + slug);
    }
    if (p && (ref.p < p.p * .55 || ref.p > p.p * 1.8)) {
      throw Error("板块参考价突变，请复核 " + slug);
    }
    if (district) district.reference = { ...ref };
    else {
      Object.assign(p, ref);
      delete p.m; // A new period cannot inherit last month's change.
    }
    if (ref.at > newest) newest = ref.at;
  }
  // An ID withheld from an older ranking may reappear on another page.
  // Defer to the newer observation only when it passed the same checks.
  const heldAt = new Map();
  for (const [slug, list] of Object.entries(held)) {
    if ((!boards.has(slug) && !districts.has(slug)) || !slug.startsWith(code + "_list_") || !Array.isArray(list)) throw Error("复核范围有误 " + slug);
    verifyDate(dates[slug]);
    for (const id of list) {
      if (!/^\d{1,22}$/.test(id)) throw Error("复核编号有误 " + slug);
      heldAt.set(id, Math.max(heldAt.get(id) || 0, Date.parse(dates[slug])));
    }
  }
  // Within a publishing day prefer the more precise board over the
  // district-wide list. A later day still wins irrespective of scope.
  const day = slug => publishingDay(Date.parse(dates[slug] || updatedAt));
  const rows = Object.entries(shard.plates).sort(([a], [b]) =>
    day(b) - day(a) || Number(boards.has(b)) - Number(boards.has(a)) ||
    Date.parse(dates[b] || updatedAt) - Date.parse(dates[a] || updatedAt) || a.localeCompare(b, "en"));
  for (const [slug, items] of rows) {
    const at = dates[slug] || updatedAt;
    verifyDate(at);
    dates[slug] = at;
    if (!slug.startsWith(code + "_list_") || !/^[a-z0-9]+_list_(?:pinggu|\d+(?:_\d+)?)$/.test(slug) ||
        !Array.isArray(items) || items.length > 100 || Date.parse(at) > Date.parse(updatedAt)) throw Error("小区榜单无效 " + slug);
    const accepted = [];
    const base = boards.get(slug)?.p || districts.get(slug)?.reference?.p;
    for (const item of items) {
      const { c, id, n, p } = item;
      if (c !== code || typeof id !== "string" || !/^\d{1,22}$/.test(id) ||
          typeof n !== "string" || !n || n.length > 150 || !Number.isSafeInteger(p) || p < 800 || p > 600000 ||
          item.rp != null || item.isXf) throw Error("小区样本无效 " + slug);
      // Resolve duplicate city/district rankings by ID and capture date. Do
      // not let an older spelling in another list turn into a second match.
      if (verified.has(id)) { removed++; continue; }
      verified.set(id, at);
      if (heldAt.has(id) && publishingDay(heldAt.get(id)) >= day(slug)) continue;
      if (item.review || (base && (p * 4 < base || p > base * 4))) {
        (held[slug] ||= []).push(id);
        heldAt.set(id, Date.parse(at));
        continue;
      }
      accepted.push(item);
    }
    if (accepted.length) keep.set(slug, accepted);
    else if (!held[slug]?.length) delete dates[slug];
  }
  for (const slug of Object.keys(held)) {
    held[slug] = [...new Set(held[slug].filter(id => Date.parse(dates[slug]) === heldAt.get(id) &&
      (!verified.has(id) || publishingDay(Date.parse(verified.get(id))) <= publishingDay(heldAt.get(id)))))];
    if (!held[slug].length) {
      if (!keep.has(slug)) delete dates[slug];
      delete held[slug];
    }
  }
  const excluded = new Set(Object.values(held).flat());
  for (const [slug, list] of keep) for (const item of list) {
    if (excluded.has(item.id)) throw Error("待复核记录出现在有效榜单 " + slug);
  }
  for (const id of Object.keys(shard.details || {})) if (excluded.has(id)) delete shard.details[id];
  shard.plates = Object.fromEntries([...keep].sort(([a], [b]) => a.localeCompare(b, "en")));
  shard.dates = dates;
  if (excluded.size) shard.held = held;
  else delete shard.held;
  if (Object.keys(shard.details || {}).length) shard.detailsAt ||= updatedAt;
  if (shard.detailsAt) {
    verifyDate(shard.detailsAt);
    if (Date.parse(shard.detailsAt) > Date.parse(updatedAt)) throw Error("小区详情日期有误 " + code);
  }
  return { newest, removed, held: excluded.size, samples: [...keep.values()].flat().length };
}

function communityNameIndex(shards) {
  // A substring search can now find candidate cities with one compact fetch,
  // without opening every price shard or sending the search term to a server.
  return Object.fromEntries(shards.map(s => [s.code, [...new Set(Object.values(s.plates).flat()
    .map(item => item.n.toLowerCase()))].sort().join("\n")]));
}

function directoryCounts(platesByDistrict) {
  const entries = Object.values(platesByDistrict);
  return {
    districtCount: entries.length,
    districtCountWithPlates: entries.filter(d => d.plates.length).length,
    districtCountWithRankings: entries.filter(d => d.ranking).length,
  };
}

function publishBoards(market, shards, folder) {
  const boards = prepareMarket(market);
  const districts = new Map();
  for (const district of Object.values(market.platesByDistrict)) {
    const { du, code, cityScope, ranking } = district;
    if (!ranking) continue;
    if (cityScope || !du?.startsWith(code + "_list_") || !/^[a-z0-9]+_list_\d+$/.test(du) || districts.has(du)) {
      throw Error("区县榜单编号重复或越界 " + du);
    }
    districts.set(du, district);
  }
  const counts = { cities: shards.length, boards: boards.size, refs: 0, districtRefs: 0, samples: 0, held: 0, duplicates: 0 };
  let newest = market.updatedAt || "";
  for (const shard of shards) {
    const result = reconcileShard(shard, boards, districts);
    if (result.newest > newest) newest = result.newest;
    counts.held += result.held;
    counts.samples += result.samples;
    counts.duplicates += result.removed;
    for (const key of Object.keys(shard.references || {})) {
      if (districts.has(key)) counts.districtRefs++;
      else counts.refs++;
    }
  }
  market.updatedAt = newest;
  Object.assign(market, directoryCounts(market.platesByDistrict));
  if (folder) {
    const dir = path.join(folder, "communities");
    fs.mkdirSync(dir, { recursive: true });
    for (const shard of shards) writeJson(path.join(dir, shard.code + ".json"), shard);
    writeJson(path.join(folder, "china_community_names.json"), communityNameIndex(shards));
    writeJson(path.join(folder, "china_street_plates.json"), market);
  }
  return counts;
}
module.exports = { directoryCounts, verifyRef, prepareMarket, reconcileShard, publishBoards, communityNameIndex };
