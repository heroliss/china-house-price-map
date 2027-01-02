// Community list pages. A marked date is not evidence of a transaction,
// and a community list URL is not a permanent link to a particular unit.
const assert = require("node:assert/strict");
const { agencyRentalZone, agencyRentalQuote, agencyRentalLink, agencySaleQuote, agencySaleLink, agencySoldLink, day: validDay } = require("../../src/market_math");
const { observedDate } = require("./home-samples");
const { publicHtml, visibleText } = require("./home-offers");
const { BUILTIN_CITY_CODES } = require("./cities");
const cities = new Map([...BUILTIN_CITY_CODES].map(([city, code]) => [code, city]));

function listingSource({ code, district, name, plate, url, at }) {
  const m = /^https:\/\/[a-z]+\.5i5j\.com\/(zufang|ershoufang)\/(\d+)(?:\/([a-z0-9]+))?\/$/.exec(url);
  assert.ok(m && cities.has(code) && agencyRentalZone(code, district) &&
    typeof name === "string" && /^[\u3400-\u9fff0-9a-zA-Z()（）·.-]{3,36}$/.test(name) &&
    typeof plate === "string" && /^[\u3400-\u9fff0-9a-zA-Z·.-]{1,19}$/.test(plate),
  "缺少小区挂牌页或城市、区县、板块、小区名不符");
  const [, section, id, option = ""] = m;
  const sale = section === "ershoufang";
  const key = option ? id + "/" + option : id;
  const link = sale ? agencySaleLink : agencyRentalLink;
  assert.equal(link(code, { source: "agency", id: key }), url, "挂牌页域名或条件不符");
  observedDate(at);
  return { code, district, zone: plate, name, id, option, at, sale,
    file: code + "-5i5j-" + section + "-" + key.replace("/", "-") + ".html" };
}

function listingPage(html, source, locationOnly = false) {
  const { code, district, zone, name, id, option, at, sale } = source;
  const city = cities.get(code), day = observedDate(at);
  const body = publicHtml(html);
  const title = visibleText(body.match(/<title\b[^>]*>([^<]{1,300})<\/title>/i)?.[1] || "");
  const main = sale ? "〖" + name + "二手房_" + city + name + "二手房出售价格|买卖信息〗" :
    "〖" + name + "租房信息_" + city + name + "房屋出租价格〗";
  const sort = sale ? /^(?:最新发布|(?:总价|单价)从(?:低到高|高到低)|面积从(?:小到大|大到小))?-我爱我家$/ :
    /^(?:最新发布|租金从低到高|租金从高到低|面积从小到大|面积从大到小)?-我爱我家$/;
  assert.ok(title.startsWith(main) && sort.test(title.slice(main.length)), "小区挂牌页标题不符");
  const heading = sale ? /<h3\b[^>]*>/gi : /<h2\b[^>]*>/gi;
  const text = visibleText(body.replace(heading, " ## ")).replace(/&gt;/gi, ">")
    .replace(/\s*>\s*/g, ">").replace(/&middot;|&#183;/gi, "·");
  const trail = sale ?
    /我爱我家([\u3400-\u9fff]{2,5})>\1二手房>([\u3400-\u9fff0-9]{1,12})二手房>([\u3400-\u9fffa-zA-Z0-9·.-]{1,19})二手房>([\u3400-\u9fffa-zA-Z0-9()（）·.-]{3,36})二手房/g :
    /我爱我家([\u3400-\u9fff]{2,5})>\1租房>([\u3400-\u9fff0-9]{1,12})租房>([\u3400-\u9fffa-zA-Z0-9·.-]{1,19})租房>([\u3400-\u9fffa-zA-Z0-9()（）·.-]{3,36})租房/g;
  const trails = [...text.matchAll(trail)];
  const t = trails.at(-1);
  const labels = { sh: { 浦东: "浦东新" }, suzhou: { 园区: "工业园区", 新区: "虎丘" },
    taiyuan: { 万柏林: "万柏林区" }, tj: { 滨海新区: "滨海新" } };
  assert.ok(t && new Set(trails.map(t => t[0])).size === 1 && t[1] === city &&
    (labels[code]?.[t[2]] || t[2]) === district && t[3] === zone && t[4] === name,
  "挂牌页导航中的区县、板块或小区不符");
  if (locationOnly) return { code, district, name, zone, at, id, option, section: sale ? "ershoufang" : "zufang" };
  const key = option ? id + "/" + option : id;
  const segment = text.slice(t.index).split(/没有找到符合条件|为您推荐|猜你喜欢|同价位小区|周边在售|周边在租|同商圈小区|附近房源|推荐房源|相似房源/)[0];
  const cards = segment.split("## ").slice(1);
  const rows = sale ? saleRows(segment, cards, name, zone, day, key, code) : rentRows(cards, name, zone, day, key);
  assert.ok(rows.length && rows.length <= 40, "没有可核对的近期" + (sale ? "出售" : "整租") + "挂牌或页面记录数异常");
  return { code, district, name, zone, at, id, option, rows };
}

// Some Tianjin sale results mix private homes and public-tenancy transfers.
function markedPrivate(card) {
  return /私产|商品房|大产权|70年产权/.test(card) &&
    !/私产房吗|公产|非私产|非住宅|产变更|还迁|公有|国有房|企[业]?产|40年|50年|产权不|村产|居住权|回迁|大厦|商厦|保障|平房|地下/.test(card);
}

function saleRows(segment, cards, name, zone, day, key, code, stationHeading = "") {
  const count = /共找到([1-9]\d*)套/.exec(segment)?.[1];
  const station = key.startsWith("station/");
  if (stationHeading) {
    const sort = " 默认排序 总价 单价 面积 最新发布 小图 大图 ";
    if (code !== "tj" || !station || !segment.startsWith(stationHeading + sort) ||
        /共找到|二手房房源|默认排序/.test(segment.slice(stationHeading.length + sort.length)) ||
        !/^(?:甄选 )?## /.test(segment.slice(stationHeading.length + sort.length)) || cards.length > 40) return [];
  } else if (!count || !segment.includes("共找到" + count + "套" + (station ? "" : name) + "二手房房源") ||
      !station && !segment.includes("小区详情")) return [];
  const rows = [], seen = new Set(), block = zone + " " + name;
  for (const card of cards) {
    if (code === "tj" && !markedPrivate(card)) continue;
    if (/商水商电|已下架|已售|已失效|已成交|车位单卖|商办|商住|别墅|写字楼|办公|公寓|使用权|共有产权|拍卖|法拍|小产权|地下室|商铺|底商|一楼商|商用|经济适用/.test(card) ||
        card.split("人关注").length !== 2) continue;
    const field = /(?:^| )([1-8])室\d厅\d卫 · (\d+(?:\.\d{1,2})?)\s*平米 · [东南西北/ ]{1,12} · (?:[高中低底顶]楼层|底层|顶层)\/[1-9]\d{0,2}层 · [\u3400-\u9fff]{1,8}(?: · 约(?:19|20)\d\d年建成)? (.{1,107}?) \d+\s*人关注 · 近30天带看\s*\d+\s*次 · (20\d\d-\d\d-\d\d)(?:发布)? ([1-9]\d{0,4}(?:\.\d{1,3})?)\s*万 ([1-9]\d{3,5})\s*元\/m²(?: |$)/.exec(card);
    if (!field) continue;
    const [, n, a, address, date, v, u] = field;
    const rooms = Number(n), area = Number(a), amount = Number(u), total = Number(v);
    const place = station && /^([\u3400-\u9fff0-9a-zA-Z·.-]{1,19}) ([\u3400-\u9fff0-9a-zA-Z()（）·.-]{3,36})(?: · [^ #]{2,54}){0,3}$/.exec(address);
    if ((station ? !place : address !== block && !address.startsWith(block + " · ")) || address.includes("...") ||
        !agencySaleQuote({ id: key, date, rooms, area, amount, total }) || date > day ||
        Date.parse(day) - Date.parse(date) > 365 * 86400000) continue;
    const row = [date, rooms, area, amount, total];
    if (station) row.unshift(place[1], place[2]);
    if (!seen.has(row.join("|"))) rows.push(row);
    seen.add(row.join("|"));
  }
  return stationHeading || rows.length <= Number(count) ? rows : [];
}

function rentRows(cards, name, zone, day, key) {
  const rows = [], seen = new Set();
  const prefix = "整租·" + zone + "·" + name;
  for (const card of cards) {
    if (!card.startsWith(prefix + "·") || /商水商电|短租|合租|已下架|隔断|已租出|已失效|房间|床位|商办|已出租|日租|公寓|车位|分租/.test(card)) continue;
    const field = /^·([1-8])室(?:·\d厅)? \1\s*室\s*\d\s*厅 · (\d+(?:\.\d{1,2})?)㎡ · [东南西北/ ]{1,12} · [高中低底顶]楼层\/\d+层 · [\u3400-\u9fff]{1,8} (.{1,107}?) \d+\s*人关注 · 近30天带看\s*\d+\s*次 · (20\d\d-\d\d-\d\d)发布 ([1-9]\d{2,5})\s*元\/月 出租方式：整租(?: |$)/.exec(card.slice(prefix.length));
    if (!field) continue;
    const [, n, a, address, date, p] = field;
    const rooms = Number(n), area = Number(a), amount = Number(p);
    const block = zone + " " + name;
    if (address !== block && !address.startsWith(block + " · 距离地铁") || address.includes("...") ||
        !agencyRentalQuote({ id: key, date, rooms, area, amount }) || date > day ||
        Date.parse(day) - Date.parse(date) > 183 * 86400000) continue;
    const row = [date, rooms, area, amount];
    if (!seen.has(row.join("|"))) rows.push(row);
    seen.add(row.join("|"));
  }
  return rows;
}

// A sold detail may omit the amount. It may corroborate the address of
// a priced record, never supply a replacement price or an extra sale.
function soldLocation({ url, code, name, at, plate }, readPage) {
  const id = /\/sold\/([1-9]\d+)\.html$/.exec(url)?.[1], city = cities.get(code);
  assert.ok(city && id && agencySoldLink(code, id) === url && typeof name === "string" &&
    /^[\u3400-\u9fff0-9a-zA-Z()（）·.-]{3,36}$/.test(name) &&
    typeof plate === "string" && /^[\u3400-\u9fffa-zA-Z0-9·.-]{1,19}$/.test(plate),
  "缺少已售详情编号或无法确认城市、小区和商圈");
  const html = publicHtml(readPage(code + "-5i5j-sold-" + id + ".html"));
  const title = visibleText(html.match(/<title\b[^>]*>([^<]{1,300})<\/title>/i)?.[1] || "");
  const main = name + "二手房_" + name + " ";
  const unit = /^([1-6])室(?: \d厅)?(?: \d卫)?_([\u3400-\u9fff]+)我爱我家官网$/.exec(title.slice(main.length));
  assert.ok(title.startsWith(main) && unit && unit[2] === city, "已售详情页标题不符");
  const body = visibleText(html.replace(/<h1\b[^>]*>/gi, " ## ")).replace(/&gt;/gi, ">").replace(/\s*>\s*/g, ">");
  const trail = "我爱我家" + city + ">" + name + "已售二手房>当前已售二手房";
  const rows = body.split(trail);
  assert.equal(rows.length, 2, "已售详情导航不符");
  const card = rows[1].split("## ");
  assert.ok(card.length === 2 && card[1].startsWith(name + " "), "已售房源名称不符");
  const match = /^([1-6])室(?:\d厅)? (\d+(?:\.\d{1,2})?)\s*㎡.{0,150}?成交价.{0,56}?单价 (\d{4}\.\d\d\.\d\d) 成交日期.{0,93}?商圈：\s*([\u3400-\u9fffa-zA-Z0-9·.-]{1,19})(?: |$)/.exec(card[1].slice(name.length + 1));
  const zones = [...card[1].matchAll(/所在商圈\s*([\u3400-\u9fffa-zA-Z0-9·.-]{1,19})(?: |$)/g)];
  assert.ok(match && match[1] === unit[1] && match[4] === plate && zones.length === 1 &&
    zones[0][1] === plate, "已售详情缺少完整日期、面积或商圈不一致");
  const date = match[3].replaceAll(".", "-"), area = Number(match[2]);
  assert.ok(validDay(date) && date <= observedDate(at) && area >= 15 && area <= 500, "已售详情日期或面积不符");
  return { code, name, zone: plate, id, date, rooms: Number(match[1]), area, at };
}

module.exports = { listingSource, listingPage, soldLocation, saleRows };
