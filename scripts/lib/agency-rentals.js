// Public listings on a named community letting page. They are separate
// from the district's signed rental records (which may include rooms).
const assert = require("node:assert/strict");
const { agencyRentalZone, agencyRentalQuote, agencyRentalLink } = require("../../src/market_math");
const { observedDate } = require("./home-samples");
const { publicHtml, visibleText } = require("./home-offers");
const { BUILTIN_CITY_CODES } = require("./cities");
const cities = new Map([...BUILTIN_CITY_CODES].map(([city, code]) => [code, city]));

function rentalSource({ code, district, name, plate, url, at }) {
  const m = /^https:\/\/[a-z]+\.5i5j\.com\/zufang\/(\d+)(?:\/([a-z0-9]+))?\/$/.exec(url);
  assert.ok(m && cities.has(code) && agencyRentalZone(code, district) &&
    typeof name === "string" && /^[\u3400-\u9fff0-9a-zA-Z()（）·.-]{3,36}$/.test(name) &&
    typeof plate === "string" && /^[\u3400-\u9fff0-9a-zA-Z·.-]{1,19}$/.test(plate),
  "缺少小区出租页或城市、区县、板块、小区名不符");
  const [, id, option = ""] = m;
  const key = option ? id + "/" + option : id;
  assert.equal(agencyRentalLink(code, { id: key }), url, "出租页域名或条件不符");
  observedDate(at);
  return { code, district, zone: plate, name, id, option, at,
    file: code + "-5i5j-zufang-" + key.replace("/", "-") + ".html" };
}

function rentalPage(html, source) {
  const { code, district, zone, name, id, option, at } = source;
  const city = cities.get(code), day = observedDate(at);
  const body = publicHtml(html);
  const title = visibleText(body.match(/<title\b[^>]*>([^<]{1,300})<\/title>/i)?.[1] || "");
  const main = "〖" + name + "租房信息_" + city + name + "房屋出租价格〗";
  assert.ok(title.startsWith(main) &&
    /^(?:最新发布|租金从低到高|租金从高到低|面积从小到大|面积从大到小)?-我爱我家$/.test(title.slice(main.length)),
  "小区出租页标题不符");
  const text = visibleText(body.replace(/<h2\b[^>]*>/gi, " ## ")).replace(/&gt;/gi, ">")
    .replace(/\s*>\s*/g, ">").replace(/&middot;|&#183;/gi, "·");
  const trails = [...text.matchAll(/我爱我家([\u3400-\u9fff]{2,5})>\1租房>([\u3400-\u9fff0-9]{1,12})租房>([\u3400-\u9fffa-zA-Z0-9·.-]{1,19})租房>([\u3400-\u9fffa-zA-Z0-9()（）·.-]{3,36})租房/g)];
  const t = trails.at(-1);
  const labels = { sh: { 浦东: "浦东新" }, suzhou: { 园区: "吴中", 新区: "虎丘" },
    taiyuan: { 万柏林: "万柏林区" }, tj: { 滨海新区: "滨海新" } };
  assert.ok(t && new Set(trails.map(t => t[0])).size === 1 && t[1] === city &&
    (labels[code]?.[t[2]] || t[2]) === district && t[3] === zone && t[4] === name,
  "出租页导航中的区县、板块或小区不符");
  const key = option ? id + "/" + option : id;
  const cards = text.slice(t.index).split(/猜你喜欢|同价位小区|周边在租|同商圈小区|附近房源|推荐房源/)[0].split("## ");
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
  assert.ok(rows.length && rows.length <= 40, "没有可核对的近期整租挂牌或页面记录数异常");
  return { code, district, name, zone, at, id, option, rows };
}

module.exports = { rentalSource, rentalPage };
