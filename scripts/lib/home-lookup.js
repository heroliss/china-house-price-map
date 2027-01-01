// Name-only records are an independent reading aid. Never create markers,
// price a polygon or infer a district from a missing location.
const { createHash } = require("node:crypto");
const { normalizeCommName } = require("../../src/community_math");
const Market = require("../../src/market_math");

function rememberProject(index, key, name) {
  const [, norm] = key.split("|");
  // A portal name may have been rewritten by a site-specific exception.
  // The exception requires its mapped site, so keep the original out here.
  if (!name || normalizeCommName(name) !== norm || index.has(key) && index.get(key) !== name) index.set(key, null);
  else index.set(key, name);
}

function evidenceOnly(offer) {
  if (!offer) return {};
  const result = {};
  if (offer.ask) {
    result.ask = offer.ask;
    if (Market.xflSaleCount(offer.ask)) result.xfl = offer.xfl;
  }
  if (Market.hasDates(offer.rent)) result.rent = offer.rent;
  // A dated whole-home offer can report its room count but omit the
  // floor area. Keep that monthly total independent of per-m² prices.
  const layouts = Object.entries(offer.layouts || {}).filter(([, g]) => Market.hasDates(g));
  if (layouts.length) result.layouts = Object.fromEntries(layouts);
  // The source builder computes these only for dated base groups.
  if (offer.recent) result.recent = offer.recent;
  return result;
}

function lookupRows(city, data, { districts, footprints }) {
  const blocked = new Set(footprints);
  const exclude = k => blocked.add(k.split("|")[1]);
  const { aliases, addresses, contracts, centanet, agency, offers, offerNames, quarter, records } = data;
  for (const group of [aliases, addresses, data.programs, data.uses, data.villages, data.excluded, data.checks]) {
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
  const seen = new Set();
  for (const group of [records, contracts, centanet, agency, offers, quarter?.records]) {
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
    const labels = new Set(Object.values(channels).flat().filter(Boolean).map(t => t.name));
    const extras = offerNames.get(key) ? evidenceOnly(offers.get(key)) : {};
    if (extras.ask || extras.rent || extras.layouts) labels.add(offerNames.get(key));
    // A quarterly update is optional. Parentheses around a phase or zone
    // cannot erase a verified base record, or justify attaching a median to
    // another spelling. Preserve the base only, never rewrite either name.
    const q = quarter?.records.get(key);
    if (q) {
      const [base] = labels;
      const plain = n => n.replace(/[()（）]/g, "");
      if (!base || base === q.name) {
        channels.qDeal = q;
        labels.add(q.name);
      } else if (plain(base) !== plain(q.name)) continue;
    }
    const [name] = labels;
    if (labels.size !== 1 || normalizeCommName(name) !== norm || !eligibleName(name)) continue;
    // Some titles contain free text. A broker aggregate can also repeat a
    // transcription error across several updates. Require the exact name
    // independently in the project register, a dated offer or a signed page.
    if (city === "深圳" && !channels.contract && !channels.centanet && !extras.ask &&
        (!extras.rent || extras.rent.celine || extras.rent.istay) &&
        !data.register.has(district + "|" + name)) continue;
    if ([extras.rent, ...Object.values(extras.layouts || {})].some(g => g?.istay) && !extras.ask && !channels.ijSale && !channels.contract &&
        !data.register.has(district + "|" + name)) continue;
    const verified = Object.fromEntries(Object.entries(channels).filter(([, value]) => value));
    homes.push({ sk: city + "|" + district, name, ...verified, ...extras });
  }
  return homes.sort((a, b) => a.sk < b.sk ? -1 : a.sk > b.sk ? 1 : a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
}

const eligibleName = Market.eligibleLookupName;

function linkedToken({ code, city, osm, period, qPeriod, homes }) {
  const data = JSON.stringify({ code, city, osm, period, qPeriod, homes });
  return createHash("sha256").update(data).digest("hex").slice(0, 24);
}

module.exports = { rememberProject, lookupRows, linkedToken, eligibleName };
