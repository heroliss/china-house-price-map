// Use the public unit card for the price and the linked information page
// for the listing date. Neither a crawl date nor an estate average qualifies.
const { publicHtml, visibleText } = require("./home-offers");
const { kfangSaleLink, day } = require("../../src/market_math");
const { BUILTIN_CITY_CODES } = require("./cities");
const cities = new Map([...BUILTIN_CITY_CODES].map(([name, code]) => [code, name]));
const textOnly = /^[\u3400-\u9fffA-Za-z0-9·.()（）-]{2,36}$/u;
const otherUse = /别墅|独栋|联排|叠拼|复式|跃层|商住|酒店|写字楼|办公|商铺|小产权|法拍|拍卖|使用权|车位|厂房|宿舍|商务公寓/;
const unavailable = /房源不存在|已下架|已过期|已售出|已成交|已失效|已出售|暂停出售|已被删除/;
const titleOf = page => visibleText(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(page)?.[1] || "");

function validKfangUnit(row) {
  const { id, code, name, district, zone, estate, total, rooms, area, amount } = row;
  return !!kfangSaleLink(code, { source: "kfang", id }) &&
    [name, district, zone].every(s => typeof s === "string" && textOnly.test(s)) &&
    typeof estate === "string" && /^[1-9]\d{3,10}$/.test(estate) &&
    !otherUse.test(name) && Number.isInteger(rooms) && rooms >= 1 && rooms <= 8 &&
    Number.isFinite(area) && area >= 15 && area <= 600 && area / rooms >= 9 && area / rooms <= 150 &&
    Number.isInteger(amount) && amount >= (code === "sz" ? 8000 : 1000) && amount <= (code === "sz" ? 300000 : 400000) &&
    Number.isFinite(total) && total > 0 &&
    // This source commonly rounds the displayed unit price to 100 yuan.
    Math.abs(amount - total * 10000 / area) <= (amount % 100 ? 2 : 51);
}

function kfangCard(html, code, id) {
  const city = cities.get(code);
  const detail = kfangSaleLink(code, { source: "kfang", id }, true);
  if (!city || !detail) return null;
  const base = detail.split("/ershoufang/")[0];
  const page = publicHtml(html);
  const title = titleOf(page);
  if (!title.startsWith("「" + city) || !title.endsWith("二手房出售信息-" + city + "看房网") || otherUse.test(title)) return null;
  const name = title.slice(1 + city.length).split("二手房」")[0];
  if (!textOnly.test(name) || !title.includes("二手房」" + name)) return null;
  const head = page.split("小区概况")[0];
  const card = visibleText(head);
  if (unavailable.test(card) || !card.includes("用途 住宅 ") || !card.includes("小区 " + name + " ")) return null;
  const units = [...card.matchAll(/([\d,.]+)\s*万\s+售价\s+([1-8])室(\d厅)?\s+户型\s+(\d+(?:\.\d{1,2})?)\s*㎡\s+面积.{0,120}?单价\s+(\d+)元\/㎡/g)];
  if (units.length !== 1) return null;
  const [, gross, room, hall = "", area, price] = units[0];
  if (!title.includes("-" + room + "室" + hall) ||
      (Number(area) >= 250 && /共[123]层/.test(card))) return null;
  const estates = new Set(), details = new Set(), locations = new Map();
  for (const a of page.matchAll(/<a\b[^>]*?\s+href\s*=\s*(["'])([^"']+)\1[^>]*>([\s\S]*?)<\/a>/gi)) {
    const text = visibleText(a[3]);
    if (text === "查看更多房源信息" && a.index < head.length) details.add(a[2]);
    if (!a[2].startsWith(base + "/xiaoqu/")) continue;
    const estate = /\/([1-9]\d{3,10})\.html$/.exec(a[2])?.[1];
    if (!estate) continue;
    if (text === "小区 " + name && a.index < head.length) estates.add(estate);
    const prefix = text.replace(/^小区手册\s*/, "");
    if (!prefix.startsWith(name + " ")) continue;
    const place = /^(\S{2,14}) · (\S{2,22}) \//.exec(prefix.slice(name.length + 1));
    if (!place) continue;
    if (!locations.has(estate)) locations.set(estate, new Set());
    locations.get(estate).add(place[1] + "|" + place[2]);
  }
  if (details.size !== 1 || !details.has(detail) || estates.size !== 1) return null;
  const [estate] = estates;
  const places = locations.get(estate);
  if (places?.size !== 1) return null;
  const [district, zone] = [...places][0].split("|");
  const row = { code, id, estate, district, zone, name, amount: Number(price), total: Number(gross.replaceAll(",", "")),
    area: Number(area), rooms: Number(room) };
  return validKfangUnit(row) ? { row, title, layout: room + "室" + hall } : null;
}

function kfangDetail(html, card, observed) {
  if (!card || !day(observed)) return null;
  const page = publicHtml(html), info = visibleText(page).split("温馨提示")[0];
  if (titleOf(page) !== card.title || unavailable.test(info) || otherUse.test(info)) return null;
  const { row } = card;
  if (!info.includes(row.name + " " + card.layout + " 基本信息 房屋户型 " + card.layout)) return null;
  const dates = [...info.matchAll(/交易信息 挂牌时间 (20\d\d\.\d\d\.\d\d) 房屋用途 住宅(?: |$)/g)];
  const sizes = [...info.matchAll(/建筑面积 (\d+(?:\.\d{1,2})?)\s*㎡/g)];
  if (dates.length !== 1 || sizes.length !== 1 || Number(sizes[0][1]) !== row.area) return null;
  const date = dates[0][1].replaceAll(".", "-");
  if (!day(date) || date > observed || Date.parse(observed) - Date.parse(date) > 365 * 86400000) return null;
  return { ...row, date, use: "住宅", detail: true };
}

module.exports = { validKfangUnit, kfangCard, kfangDetail };
