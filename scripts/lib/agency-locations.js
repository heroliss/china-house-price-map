// A filter URL is not proof of the location of every card underneath it.
// The same transaction may appear under several unrelated boards. Never
// relocate a price. Keep it only on a matching page with independent support.
const assert = require("node:assert/strict");
const { tradeDistrict } = require("../../src/suzhou_park");
const { agencyArea, agencyPlaceLink, agencySoldLink, agencyRentalZone, day } = require("../../src/market_math");
const { normalizeCommName } = require("../../src/community_math");
const { observedDate } = require("./home-samples");

const join = (...fields) => fields.join("|");
const label = name => typeof name === "string" && /^[\u3400-\u9fff0-9a-zA-Z()（）·.-]{3,36}$/.test(name);
const plate = zone => typeof zone === "string" && /^[\u3400-\u9fffa-zA-Z0-9·.-]{1,19}$/.test(zone);
const nearbyDay = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) <= 7 * 86400000;
function add(index, key, value) {
  if (!index.has(key)) index.set(key, new Set());
  index.get(key).add(value);
}

function locationIndex(code, { sales = [], rentals = [], labels = [], details = [] }) {
  const names = new Map(), ids = new Map(), byArea = new Map(), sold = new Map();
  const byId = new Map();
  function register(t, section) {
    const { id, option, name, district, zone } = t;
    const norm = normalizeCommName(name);
    const x = { id: option ? id + "/" + option : id, section, zone, at: observedDate(t.at) };
    assert.ok(t.code === code && label(name) && plate(zone) && agencyRentalZone(code, district) &&
      typeof id === "string" && /^[1-9]\d{2,17}$/.test(id) && typeof option === "string" &&
      agencyPlaceLink(code, x), "小区名称、区县、板块或核对页不符");
    const key = join(norm, district, zone);
    add(names, norm, key);
    add(ids, id, key);
    if (!byArea.has(key)) byArea.set(key, new Map());
    const sources = byArea.get(key), prev = sources.get(id);
    if (!prev || prev.x.at < x.at || (prev.x.at === x.at && prev.x.id.length > x.id.length)) {
      sources.set(id, { name, x });
    }
  }
  for (const t of sales) register(t, "ershoufang");
  for (const t of rentals) register(t, "zufang");
  for (const t of labels) register(t, t.section);
  for (const t of details) {
    const { id, name, date, rooms, area, zone } = t;
    const at = observedDate(t.at);
    assert.ok(code === t.code && label(name) && day(date) && date <= at && plate(zone) && agencySoldLink(code, id) &&
      Number.isInteger(rooms) && rooms >= 1 && rooms <= 6 && Number.isFinite(area) && area >= 15 && area <= 500,
    "已售详情的名称、区位、室数、面积或日期异常");
    const key = join(name, date, rooms, area);
    add(byId, id, join(key, zone));
    if (!sold.has(key)) sold.set(key, new Map());
    sold.get(key).set(id, { zone, at });
  }
  return (page, row, ambiguous) => {
    const [name, date, rooms, area] = row;
    const norm = normalizeCommName(name), places = names.get(norm);
    if (!places || !ambiguous && places.size !== 1) return;
    const matches = sold.get(join(name, date, rooms, area));
    let found;
    if (matches) {
      if (matches.size !== 1) return;
      const [id, source] = matches.entries().next().value;
      if (byId.get(id).size !== 1 || !nearbyDay(source.at, page.at)) return;
      found = { ...source, id };
    }
    if (ambiguous && !found) return;
    const zone = found?.zone || places.values().next().value.split("|")[2];
    const board = agencyArea(code, page.district, page.slug);
    if (board && board.zone !== zone) return;
    const sources = byArea.get(join(norm, page.district, zone));
    if (sources?.size !== 1) return;
    const [id, source] = sources.entries().next().value;
    if (source.name !== name || ids.get(id).size !== 1 || !nearbyDay(source.x.at, page.at)) return;
    if (!found) return source.x;
    return { ...source.x, at: found.at > source.x.at ? found.at : source.x.at, sold: found.id, date };
  };
}

// Collect issues before choosing any copy, independent of input order.
// Mark collisions on the same natural key as the transaction de-duplicator.
function saleLocations(pages, code, context = {}) {
  const routes = new Map(), districts = new Map(), boards = new Map();
  for (const page of pages) {
    if (page.rent || !Array.isArray(page.rows)) continue;
    const local = agencyArea(code, page.district, page.slug);
    for (const row of page.rows) {
      if (!Array.isArray(row)) continue;
      const [name, date, , area, total] = row;
      const norm = normalizeCommName(name);
      const key = join(norm, date, area, total);
      add(routes, key, tradeDistrict(code, page, name));
      if (local) add(boards, key, page.slug);
    }
  }
  for (const home of context.homes || []) add(districts, home.norm, home.sk.split("|")[1]);
  const verify = locationIndex(code, context);
  return (page, row) => {
    const [name, date, , area, total] = row;
    const norm = normalizeCommName(name);
    const key = join(norm, date, area, total);
    const locations = districts.get(norm);
    // Hangzhou filters sometimes return city-wide records even on
    // correctly titled district pages. Check namesakes city-wide there.
    const multiple = locations?.size > 1;
    const mixed = routes.get(key)?.size > 1 || boards.get(key)?.size > 1;
    // A seemingly unique board result can still be a recommendation
    // from another part of Hangzhou. Verify its zone on every card.
    const board = agencyArea(code, page.district, page.slug);
    if (!mixed && !(code === "hz" && (multiple || board))) return {};
    if (!locations?.has(tradeDistrict(code, page, name))) return null;
    const place = verify(page, row, multiple);
    return place ? { place } : null;
  };
}

// A signed rent can appear on both the district and a submarket page.
// A local rental page needs support from a separate district listing,
// a mapped home, or a sale. If a second district or board has the same
// name, do not let this supplemental feed displace the existing records.
function leaseLocations(pages, code, context = {}) {
  const districts = new Map(), boards = new Map(), parents = new Map();
  const districtRows = new Set();
  for (const h of context.homes || []) add(districts, h.norm, h.sk.split("|")[1]);
  for (const p of pages) {
    if (!Array.isArray(p.rows)) continue;
    const local = agencyArea(code, p.district, p.slug);
    for (const row of p.rows) {
      if (typeof row?.[0] !== "string") continue;
      const [name, date, , area, total] = row;
      const norm = normalizeCommName(name);
      if (local) add(boards, norm, p.slug);
      add(parents, norm, local?.parent || p.slug);
      if (p.rent && local) continue;
      add(districts, norm, tradeDistrict(code, p, name));
      if (p.rent) districtRows.add(join(norm, date, area, total));
    }
  }
  return (page, [name, date, , area, total]) => {
    const norm = normalizeCommName(name);
    const known = districts.get(norm);
    return known?.size === 1 && known.has(tradeDistrict(code, page, name)) && parents.get(norm)?.size === 1 &&
      boards.get(norm)?.size === 1 && !districtRows.has(join(norm, date, area, total));
  };
}

module.exports = { saleLocations, leaseLocations };
