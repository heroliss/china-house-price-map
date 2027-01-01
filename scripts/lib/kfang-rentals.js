// Both the rental catalogue and the actual detail must say 整租. A
// document timestamp only excludes old pages. It is never a listing date.
const { publicHtml, visibleText } = require("./home-offers");
const { day } = require("../../src/market_math");
const cityName = { sz: "深圳", fs: "佛山", gz: "广州" };
const word = s => typeof s === "string" && /^[\u3400-\u9fffA-Za-z0-9·.()（）-]{2,36}$/u.test(s);
const allowed = p => !!p && Object.hasOwn(cityName, p.code) && [p.name, p.district, p.zone].every(word) &&
  typeof p.estate === "string" && /^[1-9]\d{3,10}$/.test(p.estate);
const unsuitable = /商住|别墅|复式|隔断|转租|合租|分租|独立出租|独卫单间|隔间|床位|主卧|次卧|招租单间|日租|(?<!最)短租|长包房|民宿|办公|写字楼|商铺|厂房|商务公寓|宿舍|酒店|商水|商电|房源失效|房源不存在|已出租|已租出|已下架|已过期|已失效|暂停出租/;

function validUnit(p) {
  return allowed(p) && typeof p.id === "string" && /^[1-9]\d{5,9}$/.test(p.id) && !unsuitable.test(p.name) &&
    Number.isFinite(p.area) && p.area >= 15 && p.area <= 300 && p.area / p.rooms >= 9 && p.area / p.rooms < 150 &&
    Number.isInteger(p.rooms) && p.rooms >= 1 && p.rooms <= 8 &&
    Number.isInteger(p.amount) && p.amount >= 300 && p.amount <= 200000 &&
    p.amount / p.area >= 5 && p.amount / p.area <= 500;
}

function validKfangRent(p, at) {
  return validUnit(p) && p.whole === true && p.detail === true && p.use === "住宅" && p.date === undefined &&
    day(at) && day(p.pageDay) && p.pageDay <= at && Date.parse(at) - Date.parse(p.pageDay) <= 183 * 86400000;
}

function readPage(html, code, route, title) {
  const page = publicHtml(html);
  const canonical = [...page.matchAll(/<link\b[^>]*rel="canonical"\s+href="([^"]+)"[^>]*>/gi)];
  const titles = [...page.matchAll(/<title\b[^>]*>([\s\S]*?)<\/title>/gi)];
  if (canonical.length !== 1 || titles.length !== 1 || visibleText(titles[0][1]) !== title ||
      canonical[0][1] !== "https://" + code + ".kfang.com/" + route) return null;
  return page;
}

function anchors(page) {
  return Array.from(page.matchAll(/<a\b[^>]*?\shref="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi),
    m => ({ url: m[1], label: visibleText(m[2]), at: m.index }));
}

const directory = (code, id) => "https://m.kfang.com/" + code + "/xiaoqu/" + id + ".html";
const rentalList = (code, id) => "https://m.kfang.com/" + code + "/xiaoqu/zufang/" + id;

function kfangRentCards(html, project) {
  if (!allowed(project)) return null;
  const { code, name, estate, district, zone } = project, city = cityName[code];
  const page = readPage(html, code, "xiaoqu/zufang/" + estate,
    "「" + city + name + "租房子」" + name + "房屋出租-价格租金-" + city + "看房网");
  if (!page) return null;
  const links = anchors(page).filter(a => a.url === directory(code, estate));
  if (links.length !== 1 || !links[0].label.startsWith(name + " " + district + " · " + zone + " / ") ||
      !/[1-9]\d* 套在租 \//.test(links[0].label)) return null;
  const main = page.slice(links[0].at).split(/猜你喜欢|为您推荐|附近房源|暂无在租房源|小区周边|周边推荐/)[0];
  const result = new Map(), seen = new Set(), blocked = new Set();
  for (const m of main.matchAll(/<a\b[^>]*\sdata-id="([1-9]\d{5,9})" data-source="KFANG"[^>]*?\sdata-type="RENT"[^>]*>([\s\S]*?)<\/a>/g)) {
    const id = m[1], text = visibleText(m[2]);
    if (seen.has(id)) blocked.add(id);
    seen.add(id);
    if (!text.startsWith(name + " ") || unsuitable.test(text)) continue;
    const fields = /^([1-8])室(\d)厅 (\d+(?:\.\d{1,2})?)㎡ 整租 \1室\2厅 \/ \3㎡ \/ 朝[东南西北]{1,2} \/ (\S+) (\S+) (?:[^/]{1,50} )?([1-9]\d{2,5}) 元\/月(?: |$)/.exec(text.slice(name.length + 1));
    if (!fields || fields[4] !== district || fields[5] !== zone || text.split("元/月").length !== 2) continue;
    const unit = { code, name, estate, district, zone, id, rooms: +fields[1], area: +fields[3], amount: +fields[6] };
    if (validUnit(unit)) result.set(id, { unit, layout: fields[1] + "室" + fields[2] + "厅", size: fields[3] });
  }
  return [...result.values()].filter(t => !blocked.has(t.unit.id));
}

function kfangRentProject(html, project) {
  if (!allowed(project)) return false;
  const { code, name, estate, district, zone } = project, city = cityName[code];
  const page = readPage(html, code, "xiaoqu/" + estate + ".html",
    "「" + city + name + "小区房价」" + name + "二手房-租房价格-买卖信息-" + city + "看房网");
  if (!page) return false;
  const header = page.split("查看更多小区信息")[0], text = visibleText(header);
  return text.includes(" " + district + " " + zone + " 关注 ") && text.includes(" 用途 住宅 楼栋数 ") &&
    anchors(header).some(a => a.url === rentalList(code, estate) && /^[1-9]\d* 套 在租房源$/.test(a.label));
}

function kfangRentDetail(html, card, at) {
  if (!card || !validUnit(card.unit)) return null;
  const { unit, layout, size } = card;
  const { name, code, id, estate, district, zone } = unit, city = cityName[code];
  if (!/^\d{2,3}(?:\.\d{1,2})?$/.test(size) || +size !== unit.area || !/^[1-8]室\d厅$/.test(layout) || !layout.startsWith(unit.rooms + "室")) return null;
  const label = name + " " + layout + " " + size + "㎡ 整租";
  const page = readPage(html, code, "zufang/" + id + ".html",
    "「" + city + name + "租房」" + label + "-" + district + zone + name + "房屋出租价格-" + city + "看房网");
  if (!page) return null;
  const stamps = [...page.matchAll(/<meta\b[^>]*property="bytedance:published_time"\s+content="(20\d\d-\d\d-\d\d)T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d\+08:00"[^>]*>/gi)];
  if (stamps.length !== 1) return null;
  const row = { ...unit, pageDay: stamps[0][1], use: "住宅", detail: true, whole: true };
  if (!validKfangRent(row, at)) return null;
  const header = page.split(/小区概况|租房群|同小区房源|推荐房源/)[0], text = visibleText(header);
  const price = " " + unit.amount + " 元/月 租金 " + layout + " 户型 " + size + " ㎡ 面积 ";
  if (!text.includes(label + " 关注 整租 ") || !text.includes(price) || text.split("元/月").length !== 2 ||
      !text.includes(" 水电 民水民电 小区 " + name + " ") || unsuitable.test(text)) return null;
  const links = anchors(page);
  const homes = links.filter(a => a.at < header.length && a.label.startsWith("小区 "));
  if (homes.length !== 1 || homes[0].url !== directory(code, estate) || homes[0].label !== "小区 " + name ||
      !links.some(a => a.url === directory(code, estate) && a.label === "进入小区") ||
      !links.some(a => a.url === rentalList(code, estate) + "?roomId=" + id && a.label === "全部租房")) return null;
  return row;
}

module.exports = { kfangRentProject, kfangRentCards, kfangRentDetail, validKfangRent };
