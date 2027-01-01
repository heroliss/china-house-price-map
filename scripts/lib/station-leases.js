// Station searches can cross administrative borders. The query station is
// never the district and need not be the closest station on each card.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { normalizeCommName } = require("../../src/community_math");
const { agencyRentalLink, agencyRentalQuote, agencyRentalZone } = require("../../src/market_math");
const { observedDate } = require("./home-samples");
const { publicHtml, visibleText } = require("./home-offers");
const { BUILTIN_CITY_CODES } = require("./cities");

const stationName = s => typeof s === "string" && /^[\u3400-\u9fff0-9a-zA-Z·]{2,16}$/.test(s);
const places = /^[\u3400-\u9fff0-9a-zA-Z·.-]{1,19}$/;
const community = /^[\u3400-\u9fff0-9a-zA-Z()（）·.-]{3,36}$/;
const route = (code, id) => typeof id === "string" && id.startsWith("subway/ss") && agencyRentalLink(code, { id });

function stationSource({ code, url, at, station }) {
  const id = url.match(/^https:\/\/[a-z]+\.5i5j\.com\/zufang\/(subway\/ss\d+(?:\/[a-z0-9]+)?)\/$/)?.[1];
  assert.ok(route(code, id) === url && stationName(station), "车站出租页的城市、站名或网址不符");
  observedDate(at);
  return { code, station, id, at, file: code + "-5i5j-" + id.replaceAll("/", "-") + ".html" };
}

function stationPage(html, { code, station, id, at }) {
  const body = publicHtml(html);
  const title = visibleText(body.match(/<title\b[^>]*>([^<]{1,300})<\/title>/i)?.[1] || "");
  const city = [...BUILTIN_CITY_CODES].find(([, value]) => value === code)?.[0];
  const start = city + station, end = "租房-" + city + "小区房源-房屋出租-房租价格-我爱我家";
  const filters = title.slice(start.length, -end.length);
  assert.ok(city && stationName(station) && route(code, id) && title.startsWith(start) && title.endsWith(end) &&
    /^(?:\d+(?:-\d+)?(?:元|㎡)(?:以下|以上)?|[一二三四五六]室(?:及以上)?|业主直租|整租|精装|简装|最新发布|近地铁|随时看房)*$/.test(filters),
  "车站名称或出租页标题不符");
  const day = observedDate(at);
  const text = visibleText(body.replace(/<h2\b[^>]*>/gi, " ## ")).replace(/&middot;|&#183;/gi, "·");
  const cards = text.split(/猜你喜欢|同价位小区|周边在租|同商圈小区|附近房源|推荐房源|相关房源|为你推荐/)[0].split("## ");
  const seen = new Set(), rows = [];
  for (const card of cards) {
    if (/商水商电|短租|合租|已下架|隔断|已租出|已失效|床位|商办|日租|分租/.test(card)) continue;
    const m = /^整租·([\u3400-\u9fff0-9a-zA-Z·.-]{1,19})·([\u3400-\u9fff0-9a-zA-Z()（）·.-]{3,36})·([1-8])室(?:·\d厅)? \3 室 \d 厅 · (\d+(?:\.\d{1,2})?)㎡ · [东南西北/ ]{1,12} · [高中低底顶]楼层\/\d+层(?: · [\u3400-\u9fff]{1,8})? \1 \2 · 距离地铁([\u3400-\u9fff0-9a-zA-Z·]{2,16}?)(\d{1,4})米 \d+\s*人关注 · 近30天带看\s*\d+\s*次 · (20\d\d-\d\d-\d\d)发布 ([1-9]\d{2,5})\s*元\/月 出租方式：整租(?: |$)/.exec(card);
    if (!m) continue;
    const [, zone, name, n, a, near, meters, date, p] = m;
    const rooms = Number(n), area = Number(a), amount = Number(p), distance = Number(meters);
    if (!agencyRentalQuote({ id, date, rooms, area, amount }) || date > day ||
        Date.parse(day) - Date.parse(date) > 183 * 86400000 || distance < 1 || distance > 2600) continue;
    const row = [zone, name, near, distance, date, rooms, area, amount];
    if (!seen.has(row.join("|"))) rows.push(row);
    seen.add(row.join("|"));
  }
  assert.ok(rows.length && rows.length <= 40, "没有近期整租卡片或记录数异常");
  return { code, station, id, at, rows };
}

// Both the residential anchor and subway POI use the original integer WGS84
// coordinates. GCJ-02 is only used when locating a district in the atlas.
function stationIndex(root, homes) {
  const read = file => JSON.parse(fs.readFileSync(path.join(root, "data", "osm", file + ".json"), "utf8"));
  const tiles = read("index").tiles, stops = new Map();
  const points = [...homes.values()].flatMap(list => list.flatMap(h => h.points.map(p => p.row)));
  for (const [i, [west, south, east, north]] of tiles.entries()) {
    if (!points.some(([x, y]) => x >= west - 5000 && x <= east + 5000 && y >= south - 4000 && y <= north + 4000)) continue;
    for (const [x, y, kind, name] of read("tile-" + i).pois) {
      if (kind !== "subway" || !name) continue;
      if (!stops.has(name)) stops.set(name, []);
      stops.get(name).push([x, y]);
    }
  }
  return stops;
}

function distance(stops, name, [x, y]) {
  const scale = Math.cos(y * Math.PI / 18e6);
  const variants = [name, name.endsWith("站") ? name.slice(0, -1) : name + "站"];
  let min = Infinity;
  for (const key of variants) for (const [p, q] of stops.get(key) || []) {
    min = Math.min(min, 1.11195 * Math.hypot((x - p) * scale, y - q));
  }
  return min;
}

function stationLeases(code, pages, homes, stops) {
  const unique = new Map(), routes = new Set(), stations = new Map(), matched = [];
  for (const h of homes) {
    unique.set(h.norm, unique.has(h.norm) || h.points.length !== 1 ? null : h);
  }
  for (const { code: source, id, at, station, rows } of pages) {
    const path = typeof id === "string" && id.split("/")[1];
    assert.ok(code === source && route(code, id) && stationName(station) && !routes.has(id) &&
      (!stations.has(path) || stations.get(path) === station) && Array.isArray(rows) && rows.length && rows.length <= 40,
    "车站出租页的城市、站名、页码或记录数异常");
    routes.add(id);
    stations.set(path, station);
    const observed = observedDate(at);
    for (const row of rows) {
      assert.ok(Array.isArray(row) && row.length === 8, "缺少站点整租的位置或房源信息");
      const [zone, name, near, meters, date, rooms, area, amount] = row;
      assert.ok(typeof zone === "string" && places.test(zone) && typeof name === "string" && community.test(name) &&
        stationName(near) && Number.isInteger(meters) && meters > 0 && meters <= 2600 &&
        agencyRentalQuote({ id, date, rooms, area, amount }) && date <= observed, "站点整租的区位、金额或日期异常");
      if (Date.parse(observed) - Date.parse(date) > 183 * 86400000) continue;
      const home = unique.get(normalizeCommName(name));
      if (!home) continue;
      const district = home.sk.split("|")[1], point = home.points[0].row;
      if (!agencyRentalZone(code, district) || point[2] !== name ||
          distance(stops, station, point) > 2400 || Math.abs(distance(stops, near, point) - meters) > 250) continue;
      matched.push({ name, zone, district, item: { source: "agency", at: observed, id, date, rooms, area, amount } });
    }
  }
  return matched;
}

module.exports = { stationSource, stationPage, stationIndex, stationLeases };
