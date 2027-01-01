// Public "小区成交记录" blocks, never the listing's current asking price.
// Keep one block or one set of individually linked trades per home. Their
// samples may overlap with each other and with the broker aggregates.
const assert = require("node:assert/strict");
const { noteSpread } = require("./price-notices");
const { withSaleBands } = require("./sale-bands");
const { day, noEstimate, validContract } = require("../../src/market_math");
const { observedDate, keyFor } = require("./home-samples");

// A boundary between two marketing areas can run through one estate.
// Retain only the individual contract attested in every other area.
// An unrelated row in the same rotating sidebar is not corroboration.
function sameTradeAcrossAreas(trade, areas, blocks) {
  const missing = new Set(areas);
  missing.delete(trade.zone);
  for (const { name, zone, rows } of blocks) {
    const row = rows.get(trade.signature);
    if (name === trade.name && row?.rooms === trade.rooms && row.total === trade.total) missing.delete(zone);
  }
  return !missing.size;
}

function contractBlocks(pages, code, excluded = new Set(), checks) {
  const identifiers = new Map(), zones = new Map(), signatures = new Map();
  const candidates = [], ambiguous = new Set(excluded);
  const conflicting = new Set(), mobile = new Map(), facts = new Map();
  for (const page of pages) {
    const { name, district, zone, id, prices, residential } = page;
    assert.ok(page.code === code && [name, district, zone].every(v =>
      typeof v === "string" && v.trim() === v && v.length && v.length <= 60) &&
      typeof residential === "boolean" && Array.isArray(prices) && prices.length >= 1 && prices.length <= 4,
    "签约栏目缺少城市、区、片区、小区或签约明细");
    const signed = /^EX_\d{6,12}$/.test(id);
    assert.ok(signed ? prices.length === 1 && Number.isInteger(prices[0].rooms) :
      /^(?:3|8|16)_\d{6,12}$/.test(id), "签约来源编号或明细笔数错误");
    const at = observedDate(page.at);
    const key = keyFor(district, name, code);
    if (identifiers.has(id) && identifiers.get(id) !== key) {
      ambiguous.add(key);
      ambiguous.add(identifiers.get(id));
    }
    identifiers.set(id, key);
    if (!zones.has(key)) zones.set(key, new Set());
    zones.get(key).add(zone);
    if (noEstimate(name) || /写字楼|商铺|商住|办公|酒店|商业|别墅|商厦|宿舍|车位|厂房/.test(name)) ambiguous.add(key);
    const rows = new Map();
    for (const r of prices) {
      const { date, unit, total, area, rooms } = r;
      // Portal totals may be rounded to whole 万元. The quoted unit is
      // rounded to the nearest yuan and the area is expressed in m².
      assert.ok(day(date) && date <= at && Date.parse(at) - Date.parse(date) <= 365 * 86400000 &&
        Number.isInteger(unit) && unit >= (code === "sz" ? 8000 : 1000) && unit <= (code === "sz" ? 300000 : 400000) &&
        Number.isFinite(area) && area >= 15 && area <= 600 &&
        (rooms === undefined ? residential : Number.isInteger(rooms) && rooms >= 1 && rooms <= 8) &&
        Number.isFinite(total) && total > 0 && Math.abs(total * 10000 - area * unit) <= 5000 + area * .51,
      name + " 的签约日期、面积、户型或总价无法核对");
      // Even different phases and parent estates sometimes display the
      // exact same rows. Never assign a shared row to either name.
      const signature = [date, area, unit].join("|");
      if (signatures.has(signature) && signatures.get(signature) !== key) conflicting.add(signature);
      signatures.set(signature, key);
      const previous = facts.get(signature);
      if (previous && (previous.total !== total ||
          previous.rooms != null && rooms != null && previous.rooms !== rooms)) conflicting.add(signature);
      if (!previous || rooms != null) facts.set(signature, r);
      rows.set(signature, r);
    }
    if (!signed) {
      candidates.push({ key, id, name, at, zone, rows });
      continue;
    }
    const trades = mobile.get(key) || [];
    const [[signature, price]] = rows;
    if (trades.some(t => t.name !== name || (t.id === id && t.signature !== signature))) ambiguous.add(key);
    trades.push({ signature, ...price, name, at, id, zone });
    mobile.set(key, trades);
  }

  // The desktop sidebar can be a rotating, development-wide list. If
  // two names share a row, the rows only visible in one capture may also
  // belong to a different phase. Quarantine those names for all sidebar
  // captures, not just the matching rows. Individual EX_ pages have their
  // own community identity and are checked per transaction below.
  const mixedBlocks = new Set(candidates.filter(({ rows }) =>
    [...rows.keys()].some(signature => conflicting.has(signature))).map(({ key }) => key));

  // Reserve one link per distinct contract. Do not inflate the group if
  // the same date, area and quoted price reappear with a different page id.
  for (const [key, trades] of mobile) {
    const areas = zones.get(key);
    const blocks = areas.size > 1 ? candidates.filter(t => t.key === key) : null;
    if (blocks && (mixedBlocks.has(key) || blocks.some(t => t.name !== trades[0].name))) continue;
    const rows = new Map(), at = trades.map(t => t.at).sort().at(-1);
    for (const t of trades.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id))) {
      if (conflicting.has(t.signature) || rows.has(t.signature) ||
          Date.parse(at) - Date.parse(t.at) > 7 * 86400000 ||
          Date.parse(at) - Date.parse(t.date) > 365 * 86400000) continue;
      if (blocks && !sameTradeAcrossAreas(t, areas, blocks)) continue;
      rows.set(t.signature, t);
      if (rows.size === 4) break;
    }
    if (!rows.size) continue;
    const [id, ...more] = Array.from(rows.values(), t => t.id);
    candidates.push({ key, id, name: trades[0].name, at, rows, more });
  }

  const result = new Map(), spread = new Map();
  for (const { key, id, name, at, rows, more } of candidates) {
    if (ambiguous.has(key) ||
        (!id.startsWith("EX_") && (mixedBlocks.has(key) || zones.get(key).size > 1))) continue;
    const clean = [...rows.values()];
    const count = clean.length;
    if (!count) continue;
    const units = clean.map(r => r.unit).sort((a, b) => a - b);
    if (units.at(-1) > units[0] * 1.8) {
      noteSpread(spread, key, "contract", at);
      continue;
    }
    const dates = clean.map(r => r.date).sort();
    const value = Math.round((units[Math.floor(count / 2)] + units[Math.floor((count - 1) / 2)]) / 2);
    const meanArea = Math.round(clean.reduce((sum, r) => sum + r.area, 0) * 10 / count) / 10;
    const record = { name, id, ...(more?.length ? { more } : {}), count, value, meanArea, first: dates[0], last: dates.at(-1), at };
    assert.ok(validContract(record, code), name + " 的签约汇总异常");
    const previous = result.get(key);
    const stronger = count >= 3 && previous?.count < 3;
    const sameTier = (count >= 3) === (previous?.count >= 3);
    if (!previous || stronger || (sameTier && (record.last > previous.last ||
        (record.last === previous.last && (count > previous.count ||
          (count === previous.count && id < previous.id)))))) {
      result.set(key, withSaleBands(record, clean, entries => {
        if (!id.startsWith("EX_")) return { id };
        const [firstId, ...extra] = entries.map(t => t.id);
        return { id: firstId, ...(extra.length ? { more: extra } : {}) };
      }));
    }
  }
  // A different, independently verifiable block may still be usable.
  for (const [key, issue] of spread) {
    if (!result.has(key)) noteSpread(checks, key, "contract", issue.contract);
  }
  return result;
}

module.exports = { contractBlocks };
