// Name-only records are an independent reading aid. Never create markers,
// price a polygon or infer a district from a missing location.
const { createHash } = require("node:crypto");
const { normalizeCommName, numberedName } = require("../../src/community_math");
const Market = require("../../src/market_math");
const park = require("../../src/suzhou_park");
const { numberedSite } = require("./numbered-homes");
const { includeShanghai } = require("./shanghai-board");

function rememberProject(index, key, name) {
  const [, norm] = key.split("|");
  // A portal name may have been rewritten by a site-specific exception.
  // The exception requires its mapped site, so keep the original out here.
  if (!name || normalizeCommName(name) !== norm || index.has(key) && index.get(key) !== name) index.set(key, null);
  else index.set(key, name);
}

function evidenceOnly(offer, held) {
  if (!offer) return {};
  const result = {};
  if (offer.ask && !held?.ask) {
    result.ask = offer.ask;
    if (Market.xflSaleCount(offer.ask)) result.xfl = offer.xfl;
  }
  if (!held?.rent && Market.hasDates(offer.rent)) result.rent = offer.rent;
  // A dated whole-home offer can report its room count but omit the
  // floor area. Keep that monthly total independent of per-m² prices.
  const layouts = Object.entries(offer.layouts || {}).filter(([, g]) => Market.hasDates(g));
  if (!held?.rent && layouts.length) result.layouts = Object.fromEntries(layouts);
  // Nested windows can also contain the rejected group. Keep exactly
  // the same categories as in the outer record, without changing the map.
  for (const [days, values] of Object.entries(offer.recent || {})) {
    const kept = Object.entries(values).filter(([k]) => k === "ask" ? result.ask : k === "rent" ? result.rent : result.layouts?.[k]);
    if (kept.length) (result.recent ||= {})[days] = Object.fromEntries(kept);
  }
  return result;
}

// Different source labels never share a price. A new offer spelling can
// be ignored without dropping an independently identified transaction.
// Do not relax digits, phase words, directions or district boundaries.
const plain = n => n.replace(/[()（）]/g, "");
function cosmeticOfferName(base, label, norm) {
  const stem = n => plain(n).replace(/[·・]/g, "").replace(/小区$/, "");
  return eligibleName(label) && normalizeCommName(label) === norm && stem(base) === stem(label);
}

// 仅允许两个明确核对过的园区项目保留独立的原名签约记录。必须有街道
// 依据和唯一的异区地块，不能转成地图报价，不能绕过其他名称或用途冲突。
function parkReview(index, key, record) {
  if (!record || !index.sites) return false;
  const items = [record.ijSale, ...record.ijRents || []].filter(Boolean);
  const name = items[0]?.name;
  const id = park.conflict(name);
  if (!id || key !== "虎丘|" + normalizeCommName(name) || park.district(name) !== "虎丘" ||
      !items.every(t => park.trade("suzhou", t.slug) && t.name === name)) return false;
  const number = numberedName(normalizeCommName(name));
  const target = numberedSite(index, "苏州|吴中", name);
  return target?.row[3] === id && normalizeCommName(target.row[2]) === normalizeCommName(name) &&
    [...index.districts].every(d => d === "吴中" || !index.sites.has("苏州|" + d + "|" + number));
}

function lookupRows(city, data, index) {
  const { districts, footprints } = index;
  const blocked = new Set();
  const exclude = k => blocked.add(k.split("|")[1]);
  const { aliases, addresses, contracts, centanet, agency, offers, offerNames, quarter, records } = data;
  for (const group of [aliases, addresses, data.programs, data.uses, data.villages, data.excluded]) {
    for (const key of group.keys()) exclude(key);
  }
  for (const project of [...aliases.values(), ...addresses.values()]) {
    exclude(project.key);
    if (project.salesKey) exclude(project.salesKey);
  }
  for (const item of data.uses.values()) {
    for (const name of item.parts || []) blocked.add(normalizeCommName(name));
  }

  const districtByName = new Map();
  for (const [key, issues] of data.checks) {
    if (!Market.priceHolds(issues)) { exclude(key); continue; }
    const [district, norm] = key.split("|");
    if (districtByName.has(norm) && districtByName.get(norm) !== district) blocked.add(norm);
    districtByName.set(norm, district);
  }
  const seen = new Set();
  for (const group of [records, contracts, centanet, agency, offers, data.entrusted, quarter?.records]) {
    if (!group) continue;
    for (const key of group.keys()) {
      const [district, norm] = key.split("|");
      if (districtByName.has(norm) && districtByName.get(norm) !== district) blocked.add(norm);
      districtByName.set(norm, district);
      seen.add(key);
    }
  }
  const homes = [];
  for (const key of seen) {
    const [district, norm] = key.split("|");
    if (!districts.has(district) || !norm || norm.length < 3 || blocked.has(norm)) continue;
    // Never pool medians, resolve competing literal spellings or transfer
    // a label from a different source to a set of anonymous offers.
    const channels = { deal: records.get(key),
      contract: contracts.get(key), centanet: centanet.get(key), ...agency.get(key) };
    const held = data.checks.get(key);
    if (held?.ijRent) delete channels.ijRents;
    if (held?.ijSale) delete channels.ijSale;
    if (held?.contract) delete channels.contract;
    if (held?.centanet) delete channels.centanet;
    const labels = new Set(Object.values(channels).flat().filter(Boolean).map(t => t.name));
    const literal = offerNames.get(key);
    const [confirmed] = labels;
    const separate = confirmed && literal && literal !== confirmed && cosmeticOfferName(confirmed, literal, norm);
    const extras = literal && !separate ? evidenceOnly(offers.get(key), held) : {};
    if (extras.ask || extras.rent || extras.layouts) labels.add(literal);
    // A quarterly update is optional. Parentheses around a phase or zone
    // cannot erase a verified base record, or justify attaching a median to
    // another spelling. Preserve the base only, never rewrite either name.
    const q = quarter?.records.get(key);
    if (q) {
      const [base] = labels;
      if (!base || base === q.name) {
        channels.qDeal = q;
        labels.add(q.name);
      } else if (plain(base) !== plain(q.name)) continue;
    }
    const registry = city === "上海" && !held?.rent && data.entrusted?.get(key);
    if (registry && !labels.size) labels.add(registry.name);
    const [name] = labels;
    if (footprints.has(norm) && (city !== "苏州" || !parkReview(index, key, channels) ||
        channels.contract || channels.centanet || channels.deal || channels.qDeal || Object.keys(extras).length || registry)) continue;
    if (labels.size !== 1 || normalizeCommName(name) !== norm || !eligibleName(name)) continue;
    // Some titles contain free text. A broker aggregate can also repeat a
    // transcription error across several updates. Require the exact name
    // independently in the project register, a dated offer or a signed page.
    // Only channels that survived the source, district, literal name and
    // price checks above can corroborate a title. A new listing must not
    // remove a pre-existing, independently named signed lease or sale.
    // A separately verified rental on an independent portal may already
    // be in the directory. Only consider retained, dated whole-home facts.
    const lease = extras.rent;
    const corroborated = registry?.name === name || extras.ask || channels.contract || channels.centanet ||
      channels.ijSale || channels.ijRents?.length || data.register.has(district + "|" + name) ||
      lease?.anjuke || lease?.agency || lease?.fang || lease?.wuba;
    if (!corroborated) {
      if (city === "深圳" && (!extras.rent || extras.rent.celine)) continue;
      if ([extras.rent, ...Object.values(extras.layouts || {})].some(g => g?.istay)) continue;
    }
    const verified = Object.fromEntries(Object.entries(channels).filter(([, value]) => value));
    homes.push({ sk: city + "|" + district, name, ...verified, ...includeShanghai(extras, registry, name), ...(held ? { held } : {}) });
  }
  return homes.sort((a, b) => a.sk < b.sk ? -1 : a.sk > b.sk ? 1 : a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
}

const eligibleName = Market.eligibleLookupName;

function linkedToken({ code, city, osm, period, qPeriod, homes }) {
  const data = JSON.stringify({ code, city, osm, period, qPeriod, homes });
  return createHash("sha256").update(data).digest("hex").slice(0, 24);
}

module.exports = { parkReview, rememberProject, lookupRows, linkedToken, eligibleName };
