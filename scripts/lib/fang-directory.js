// Cross-check a dated unit against the residential community that links to
// it. A search result, an average or a related project is never a quote.
const { publicHtml, visibleText } = require("./home-offers");
const { day } = require("../../src/market_math");

function directoryCard(text, kind, id, name) {
  if (/法拍|拍卖|抵债|写字楼|商铺|办公|商用|车位|别墅|独栋|联排|酒店|商住|宿舍|合租|分租|日租|短租|隔断/.test(text)) return null;
  if (kind === "zf") {
    const m = /(?:^| )([1-8])室(?:\d厅)? 整租 ([^ -]{1,16})-([^ ]{1,26}) (\d{3,6}) ?元\/月$/.exec(text);
    if (!m) return null;
    const amounts = [...text.matchAll(/([\d.]+) ?元\/月/g)];
    if (!amounts.every(t => +t[1] === +m[4])) return null;
    return { kind, id, rooms: +m[1], district: m[2], zone: m[3], amount: +m[4] };
  }
  if (kind === "esf") {
    const m = / 建面[:：] ?(\d+(?:\.\d{1,2})?)㎡ ([1-8])室(?:\d厅)? (.{1,90}?) ([\d,.]+) ?万 (\d+)元\/㎡$/.exec(text);
    if (!m || text.split(/建面[:：]/).length !== 2 || !(" " + m[3] + " ").includes(" " + name + " ")) return null;
    return { kind, id, rooms: +m[2], area: +m[1], total: +m[4].replaceAll(",", ""), amount: +m[5] };
  }
  const m = /^([\d.]+)㎡ ?([1-8])室(?:\d厅)? .{0,40}?签约时间[:：] ?(20\d\d-\d\d-\d\d) ([\d.]+) ?万 (\d+)元\/㎡$/.exec(text.slice(name.length + 1));
  if (!m || !text.startsWith(name + " ") || !day(m[3])) return null;
  return { kind, id, area: +m[1], rooms: +m[2], date: m[3], total: +m[4], unit: +m[5] };
}

function fangDirectory(html, code, name, city) {
  const page = publicHtml(html);
  const title = visibleText(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(page)?.[1] || "");
  const headings = [...page.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)];
  if (title !== name + "详情，二手房，租房-" + city + "手机房天下" ||
      headings.length !== 1 || visibleText(headings[0][1]) !== name) return null;
  const main = page.slice(headings[0].index).split(/周边小区推荐|同价位小区推荐|猜你喜欢/)[0];
  const uses = [...visibleText(main).matchAll(/物业类型 ([^ ]+)/g)];
  if (uses.length !== 1 || !/^(?:普通住宅|住宅)$/.test(uses[0][1])) return null;
  const result = new Map();
  for (const a of main.matchAll(/<a\b[^>]*?\s+href\s*=\s*(["'])([^"']+)\1[^>]*>([\s\S]*?)<\/a>/gi)) {
    const m = /^(?:https:\/\/m\.fang\.com)?\/(esf|zf|chengjiao)\/([a-z]+)\/([38]_\d{8,12}|EX_\d{6,12})\.html(?:\?source_page=\d{1,4})?$/.exec(a[2]);
    if (!m || m[2] !== code || (m[1] === "chengjiao") !== m[3].startsWith("EX_")) continue;
    const key = m[1] + "/" + m[3];
    const unit = directoryCard(visibleText(a[3]), m[1], m[3], name);
    if (result.has(key) && JSON.stringify(result.get(key)) !== JSON.stringify(unit)) result.set(key, null);
    else result.set(key, unit);
  }
  return [...result.values()].filter(Boolean);
}

// Rents also need a reverse link and the same district and plate. The card
// usually omits floor area, which must be verified on the unit page.
function matchesDirectory(cards, entry, estateId) {
  if (!cards || !entry || typeof estateId !== "string" || !/^[1-9]\d{8,11}$/.test(estateId)) return false;
  const kind = entry.prices ? "chengjiao" : entry.kind;
  if (kind !== "chengjiao" && entry.estateId !== estateId) return false;
  const card = cards.find(t => t.kind === kind && t.id === entry.id);
  const detail = entry.prices ? entry.prices.length === 1 && entry.prices[0] : entry;
  if (!card || !detail) return false;
  if (kind === "esf" && card.amount !== detail.amount) {
    // Some cards round up while the unit detail rounds down. Compare in
    // yuan and hundredths of a square metre to keep an exact quotient exact.
    const total = Math.round(card.total * 10000), area = Math.round(card.area * 100);
    const unit = total * 100 / area;
    if (!Number.isSafeInteger(total) || !(total > 0) || !Number.isSafeInteger(area) || !(area > 0) ||
        Math.min(card.amount, detail.amount) !== Math.floor(unit) ||
        Math.max(card.amount, detail.amount) !== Math.ceil(unit)) return false;
    return card.rooms === detail.rooms && card.area === detail.area && card.total === detail.total;
  }
  return Object.keys(card).every(k => k === "kind" || k === "id" || detail[k] === card[k]);
}

module.exports = { fangDirectory, matchesDirectory };
