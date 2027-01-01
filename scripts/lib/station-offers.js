// Station searches can cross administrative borders. The query station is
// never the district and need not be the closest station on each card.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { normalizeCommName } = require("../../src/community_math");
const { roomQuote, agencyRentalLink, agencyRentalQuote, agencyRentalZone, agencySaleLink, agencySaleQuote } = require("../../src/market_math");
const { observedDate } = require("./home-samples");
const { publicHtml, visibleText } = require("./home-offers");
const saleZones = require("../../src/agency_submarkets");
const { saleRows } = require("./agency-listings");
const { BUILTIN_CITY_CODES } = require("./cities");

const stationName = s => typeof s === "string" && /^[\u3400-\u9fff0-9a-zA-Z·]{2,16}$/.test(s);
const places = /^[\u3400-\u9fff0-9a-zA-Z·.-]{1,19}$/;
const community = /^[\u3400-\u9fff0-9a-zA-Z()（）·.-]{3,36}$/;
const saleRoute = (code, id) => typeof id === "string" && id.startsWith("station/ss") && agencySaleLink(code, { source: "agency", id });
const route = (code, id) => typeof id === "string" && id.startsWith("subway/ss") && agencyRentalLink(code, { id });

function stationSource({ code, url, at, station }) {
  const sale = url.match(/^https:\/\/[a-z]+\.5i5j\.com\/ershoufang\/subway\/(ss\d+(?:\/[a-z0-9]+)?)\/$/);
  if (sale) {
    const id = "station/" + sale[1];
    assert.ok(stationName(station) && saleRoute(code, id) === url, "车站出售页的城市、站名或网址不符");
    observedDate(at);
    return { code, station, id, at, sale: true, file: code + "-5i5j-" + id.replaceAll("/", "-") + ".html" };
  }
  const id = url.match(/^https:\/\/[a-z]+\.5i5j\.com\/zufang\/(subway\/ss\d+(?:\/[a-z0-9]+)?)\/$/)?.[1];
  assert.ok(route(code, id) === url && stationName(station), "车站出租页的城市、站名或网址不符");
  observedDate(at);
  return { code, station, id, at, file: code + "-5i5j-" + id.replaceAll("/", "-") + ".html" };
}

function stationPage(html, { code, station, id, at, sale = false, shared = false }) {
  assert.ok(!shared || code === "bj" && !sale, "仅核对北京出租站页的合租");
  const body = publicHtml(html);
  const title = visibleText(body.match(/<title\b[^>]*>([^<]{1,300})<\/title>/i)?.[1] || "");
  const city = [...BUILTIN_CITY_CODES].find(([, value]) => value === code)?.[0];
  if (sale) {
    const parts = title.split("二手房_" + city);
    assert.ok(city && stationName(station) && saleRoute(code, id) && parts.length === 2 &&
      parts[0].startsWith(station) && parts[1].endsWith(station + "二手房房源|出售信息价格_我爱我家") &&
      !/别墅|写字楼|办公|底商|公寓|使用权|拍卖|法拍|车位|商住|小产权|经济适用|商铺|共有产权|商用/.test(parts[0]),
    "车站名称或出售页标题不符");
    // 天津部分公开站页使用独立 H1 和完整的图文排序栏，不显示房源总数。
    const text = visibleText(body.replace(/<h1\b[^>]*>/gi, " # ").replace(/<h[23]\b[^>]*>/gi, " ## "))
      .replace(/&middot;|&#183;/gi, "·").split(/没有找到符合条件|为[您你]推荐|猜你喜欢|同价位小区|周边在售|同商圈小区|附近房源|推荐房源|相关房源|相似房源/)[0];
    const heads = code === "tj" ? [...text.matchAll(/(?:^| )# ([^# ]{2,75})二手房(?= 默认排序 )/g)] : [];
    let heading = "";
    if (heads.length) {
      const value = heads[0][1];
      assert.ok(heads.length === 1 && value.startsWith(station) && parts[0].startsWith(value) &&
        !/共找到|## [^# ]+二手房 |二手房房源 默认排序/.test(text), "天津出售列表的站名或排序冲突");
      heading = "# " + value + "二手房";
    }
    let segment;
    if (heading) {
      segment = text.slice(text.indexOf(heading));
    } else {
      // Both H1 and H2 occur. Start after a single result count next
      // to the expected stop. A headline alone can be a recommendation.
      const starts = [...text.matchAll(/(?:^| )(#{1,2}) ([^# ]{2,75})二手房 共找到[1-9]\d*套二手房房源 默认排序 总价 单价 面积 最新发布 /g)];
      assert.ok(starts.length === 1 && [station, parts[0]].includes(starts[0][2]) &&
        text.split(/共找到\d+套二手房房源/).length === 2, "车站出售列表的标题、套数或排序不符");
      const start = starts[0];
      segment = text.slice(start.index + start[0].indexOf(start[2]));
    }
    const rows = saleRows(segment, segment.split("## ").slice(1), "", "", observedDate(at), id, code, heading);
    assert.ok(segment.includes("默认排序") && rows.length && rows.length <= 40, "没有可核对的近期车站出售挂牌");
    return { code, station, id, at, rows };
  }
  const start = city + station, end = "租房-" + city + "小区房源-房屋出租-房租价格-我爱我家";
  const filters = title.slice(start.length, -end.length);
  assert.ok(city && stationName(station) && route(code, id) && title.startsWith(start) && title.endsWith(end) &&
    !filters.includes(shared ? "整租" : "合租") &&
    /^(?:\d+(?:-\d+)?(?:元|㎡)(?:以下|以上)?|[一二三四五六]室(?:及以上)?|业主直租|相寓|整租|合租|精装|简装|最新发布|近地铁|随时看房)*$/.test(filters),
  "车站名称或出租页标题不符");
  const day = observedDate(at);
  const text = visibleText(body.replace(/<h2\b[^>]*>/gi, " ## ")).replace(/&middot;|&#183;/gi, "·");
  const cards = text.split(/没有找到符合条件|猜你喜欢|同价位小区|周边在租|同商圈小区|附近房源|推荐房源|相关房源|相似房源|为[您你]推荐/)[0].split("## ");
  const seen = new Set(), rows = [];
  for (const card of cards) {
    if (card.includes(shared ? "整租" : "合租") ||
        /商水商电|短租|已下架|隔断|已租出|已失效|床位|商办|日租|分租|已出租|已过期/.test(card)) continue;
    const m = shared ?
      /^合租·([\u3400-\u9fff0-9a-zA-Z·.-]{1,19})·([\u3400-\u9fff0-9a-zA-Z()（）·.-]{3,36})·([2-8])室·(房间[A-H]?) \3 室 \d 厅 · (\d+(?:\.\d{1,2})?)㎡ · [东南西北/ ]{1,12} · [高中低底顶]楼层\/\d+层(?: · [\u3400-\u9fff]{1,8})? \1 \2(?: · 距离地铁([\u3400-\u9fff0-9a-zA-Z·]{2,16}?)(\d{1,4})米)? \d+\s*人关注 · 近30天带看\s*\d+\s*次 · (20\d\d-\d\d-\d\d)发布 ([1-9]\d{2,5})\s*元\/月 出租方式：合租(?: |$)/.exec(card) :
      /^整租·([\u3400-\u9fff0-9a-zA-Z·.-]{1,19})·([\u3400-\u9fff0-9a-zA-Z()（）·.-]{3,36})·([1-8])室(?:·\d厅)? \3 室 \d 厅 · (\d+(?:\.\d{1,2})?)㎡ · [东南西北/ ]{1,12} · [高中低底顶]楼层\/\d+层(?: · [\u3400-\u9fff]{1,8})? \1 \2(?: · 距离地铁([\u3400-\u9fff0-9a-zA-Z·]{2,16}?)(\d{1,4})米)? \d+\s*人关注 · 近30天带看\s*\d+\s*次 · (20\d\d-\d\d-\d\d)发布 ([1-9]\d{2,5})\s*元\/月 出租方式：整租(?: |$)/.exec(card);
    if (!m) continue;
    const room = shared ? m.splice(4, 1)[0] : null;
    const [, zone, name, n, a, near, meters, date, p] = m;
    const rooms = Number(n), area = Number(a), amount = Number(p), distance = meters ? Number(meters) : null;
    if (!near && code !== "bj") continue;
    const valid = shared ? roomQuote({ source: "agency", id, date, rooms, area, amount, room }, code) :
      agencyRentalQuote({ id, date, rooms, area, amount });
    if (!valid || date > day ||
        Date.parse(day) - Date.parse(date) > 183 * 86400000 || near && (distance < 1 || distance > 2600)) continue;
    const row = [zone, name, near || null, distance, date, rooms, area, amount];
    if (shared) row.push(room);
    if (!seen.has(row.join("|"))) rows.push(row);
    seen.add(row.join("|"));
  }
  assert.ok(rows.length && rows.length <= 40, shared ? "没有近期合租卡片或记录数异常" : "没有近期整租卡片或记录数异常");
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

// A missing distance is never converted to zero. The second path is
// stricter geographically and requires an independently known district.
function stationLeases(code, pages, homes, stops) {
  return stationOffers(code, pages, homes, stops, false);
}

function stationSales(code, pages, homes, stops) {
  return stationOffers(code, pages, homes, stops, true);
}

function stationRooms(code, pages, homes, stops) {
  assert.equal(code, "bj", "合租车站列表暂仅核对北京");
  return stationOffers(code, pages, homes, stops, false, true);
}

function stationOffers(code, pages, homes, stops, sale, shared = false) {
  const areas = new Map();
  for (const [city, district, , zone] of saleZones) {
    if (city !== code) continue;
    if (!areas.has(zone)) areas.set(zone, new Set());
    areas.get(zone).add(district);
  }
  const unique = new Map(), routes = new Set(), stations = new Map(), matched = [];
  for (const h of homes) {
    unique.set(h.norm, unique.has(h.norm) || h.points.length !== 1 ? null : h);
  }
  for (const { code: source, id, at, station, rows } of pages) {
    const path = typeof id === "string" && id.split("/")[1];
    assert.ok(code === source && (sale ? saleRoute : route)(code, id) && stationName(station) && !routes.has(id) &&
      (!stations.has(path) || stations.get(path) === station) && Array.isArray(rows) && rows.length && rows.length <= 40,
    "车站挂牌页的城市、站名、页码或记录数异常");
    routes.add(id);
    stations.set(path, station);
    const observed = observedDate(at);
    for (const row of rows) {
      assert.ok(Array.isArray(row) && row.length === (sale ? 7 : shared ? 9 : 8), "缺少站点挂牌的位置或房源信息");
      const [zone, name, near, meters] = row;
      const missing = sale || (code === "bj" && near === null && meters === null);
      const [date, rooms, area, amount, total] = row.slice(sale ? 2 : 4);
      const item = { source: "agency", at: observed, id, date, rooms, area, amount, ...(sale ? { total } : shared ? { room: total } : {}) };
      assert.ok(typeof zone === "string" && places.test(zone) && typeof name === "string" && community.test(name) &&
        (missing || (stationName(near) && Number.isInteger(meters) && meters > 0 && meters <= 2600)) &&
        (sale ? agencySaleQuote(item) : shared ? roomQuote(item, code) : agencyRentalQuote(item)) && date <= observed, "站点挂牌的区位、金额或日期异常");
      if (Date.parse(observed) - Date.parse(date) > (sale ? 365 : 183) * 86400000) continue;
      const home = unique.get(normalizeCommName(name));
      if (!home) continue;
      const district = home.sk.split("|")[1], point = home.points[0].row;
      if (!agencyRentalZone(code, district) || point[2] !== name ||
          distance(stops, station, point) > (missing ? 1200 : 2400)) continue;
      if (missing) {
        const districts = areas.get(zone);
        if (districts?.size !== 1 || !districts.has(district)) continue;
      } else if (Math.abs(distance(stops, near, point) - meters) > 250) continue;
      matched.push({ name, zone, district, item });
    }
  }
  return matched;
}

module.exports = { stationSource, stationPage, stationIndex, stationLeases, stationSales, stationRooms };
