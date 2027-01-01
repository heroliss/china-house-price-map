// 房间的月租和整套住房的月租分别汇总。只允许同区原名、单一地块，
// 不串用整租别名，不以面积换算，也不把不同卧室当成同类户型。
const assert = require("node:assert/strict");
const { roomQuote, noEstimate, inWindow, offerWindows } = require("../../src/market_math");
const { observedDate, keyFor, portalDistrict } = require("./home-samples");

// 两份南光村页面同为两室、月租 500 元，描述高度相似，一份写
// 80㎡ 整租，另一份写 25㎡ 次卧。无法据此判断究竟出租哪一部分。
// https://sz.zu.anjuke.com/gfangyuan/4398521061366792
// https://sz.zu.anjuke.com/gfangyuan/4398567148856331
const held = new Set(["4398521061366792", "4398567148856331"]);
function separateTenure(code, whole, rooms, checks) {
  if (code !== "sz") return { anjuke: whole, shared: rooms };
  const keep = raw => {
    if (!held.has(raw.id)) return true;
    assert.ok(raw.code === code && raw.name === "南光村" && raw.district === "南山", "需重新核对租法存疑的房源编号");
    const key = keyFor(raw.district, raw.name, code);
    const when = observedDate(raw.at);
    const notes = checks.get(key) || {};
    if (!notes.tenure || when > notes.tenure) notes.tenure = when;
    checks.set(key, notes);
    return false;
  };
  return { anjuke: whole.filter(keep), shared: rooms.filter(keep) };
}

const label = v => typeof v === "string" && v === v.trim() && v.length && v.length <= 64 && !/[|\p{Cc}]/u.test(v);
function portalRoom(raw, code) {
  const { district, name, zone, id, room, date, area, rooms, amount } = raw;
  const at = observedDate(raw.at);
  const item = { source: "anjuke", id, room, date, area, rooms, amount, at,
    ...(raw.gPage !== undefined ? { gPage: raw.gPage } : {}) };
  assert.ok(raw.code === code && raw.source === item.source && label(name) && label(zone) && label(district) &&
    raw.detail === true && raw.shared === true && raw.whole === undefined && roomQuote(item, code) && date <= at,
  "合租房间的城市、编码、租金或更新时间不符");
  return { name, district: portalDistrict(code, district, zone), zone, item };
}

function totals(rows) {
  const count = rows.length;
  const amounts = rows.map(t => t.amount);
  const main = rows.filter(t => t.room === "主卧").length;
  const secondary = rows.filter(t => t.room === "次卧").length;
  const anjuke = main + secondary;
  const dates = rows.map(t => t.date).sort(), seen = rows.map(t => t.at).sort();
  const at = seen.at(-1), since = seen[0];
  const sample = ({ id, source, gPage, room, rooms, date, area, amount }) =>
    ({ id, source, ...(gPage ? { gPage } : {}), room, rooms, date, area, amount });
  const i = Math.floor((count - 1) / 2), example = sample(rows[i]);
  const value = Math.round((amounts[i] + amounts[count - 1 - i]) / 2);
  return { kind: "room", count, value, min: amounts[0], max: amounts.at(-1), main, secondary,
    anjuke, agency: count - anjuke, first: dates[0], last: dates.at(-1), at, ...(since !== at ? { since } : {}),
    example, ...(amounts[0] < example.amount ? { low: sample(rows[0]) } : {}) };
}

function sharedListing(rows) {
  const at = rows.reduce((d, t) => t.at > d ? t.at : d, "");
  const kept = [], seen = new Set();
  for (const t of [...rows].sort((a, b) => b.date.localeCompare(a.date) || b.at.localeCompare(a.at) ||
    b.source.localeCompare(a.source) || a.id.localeCompare(b.id))) {
    const key = [t.rooms, t.area, t.amount].join("/");
    // 价格、面积和套内室数都相同的卡片只记一次，包括跨站转载。
    if (seen.has(key) || !inWindow(t.date, at, 183) || !inWindow(t.at, at, 7)) continue;
    seen.add(key);
    kept.push(t);
  }
  kept.sort((a, b) => a.amount - b.amount);
  if (!kept.length || kept.at(-1).amount > 2.5 * kept[0].amount) return null;
  const shared = totals(kept);
  for (const days of offerWindows) {
    const part = kept.filter(t => inWindow(t.date, shared.at, days));
    if (part.length && part.length < kept.length) (shared.recent ||= {})[days] = totals(part);
  }
  return shared;
}

function collectRooms(code, rows, station, { excluded = [], anjuke = [], previous = new Map() } = {}) {
  const used = new Set(anjuke.map(t => t.id)), blocked = new Set(excluded);
  for (const { rows } of previous.values()) for (const x of rows) if (x.source === "anjuke") used.add(x.id);
  const groups = new Map(), zones = new Map();
  const portal = rows.map(t => {
    const result = portalRoom(t, code);
    assert.ok(!used.has(result.item.id), "合租房屋编码重复或已用于整租");
    used.add(result.item.id);
    return result;
  });
  for (const { name, district, zone, item } of [...portal, ...station]) {
    if (name.length < 3 || noEstimate(name) ||
        /商住|商业|商铺|办公|宿舍|别墅|酒店|工业|厂房|车位|仓库|公租房|写字楼|地下室|保障房/.test(name)) continue;
    const key = keyFor(district, name, code), spot = key + "|" + item.source;
    if (!groups.has(key)) groups.set(key, { name, items: [] });
    const group = groups.get(key);
    if (group.name !== name || (zones.has(spot) && zones.get(spot) !== zone)) blocked.add(key);
    zones.set(spot, zone);
    group.items.push(item);
  }
  const result = new Map();
  for (const [k, { name, items }] of groups) {
    if (blocked.has(k)) continue;
    const shared = sharedListing(items);
    if (shared) result.set(k, { name, shared });
  }
  return result;
}

module.exports = { separateTenure, portalRoom, sharedListing, collectRooms };
