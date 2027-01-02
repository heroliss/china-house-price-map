// 上海市住房租赁公共服务平台。只读整租列表的可见卡片和原详情，
// 不保存联系人、核验码或门牌。委托期限不能充当挂牌日期或成交日。
const assert = require("node:assert/strict");
const { day, eligibleLookupName, shDistrict } = require("../../src/market_math");

const prefix = "https://zfzl.fgj.sh.gov.cn/information/housePropertyInfo.html?flag=0&houseid=";
const roomMap = ["", "一", "二", "三", "四", "五", "六", "七", "八"];
const flat = s => s.replace(/\s+/gu, " ").trim();
const entry = /^[1-9]\d{0,14}$/;
const agencies = ["经纪机构", "代理经租", "个人"];
const closed = /房源已(?:下架|过期|撤销|失效|成交|出租)|暂停挂牌|房源不存在|委托已结束|登录后|验证码登录|请先登录|操作频繁|访问频繁|人机验证|验证身份|安全验证|访问受限|需登录|仅供测试|合租|按间出租|短租|日租/u;

function shId(url) {
  if (typeof url !== "string" || !url.startsWith(prefix)) return null;
  const id = url.slice(prefix.length);
  return entry.test(id) ? id : null;
}
function project(name) {
  return typeof name === "string" && eligibleLookupName(name) && name.length <= 42 &&
    /^[\p{Script=Han}a-zA-Z0-9()（）·\-－\s]+$/u.test(name) &&
    !/车位|商铺|别墅|写字楼|厂房|产业园|商场|仓库|办公|酒店|宿舍|工业园|合租|[路巷街弄段道]\d|[座幢栋室]$|号楼|层$|[\d-]+号$/u.test(name);
}

function cardFacts(c) {
  return c && typeof c.id === "string" && entry.test(c.id) && shDistrict(c.district) && project(c.name) &&
    typeof c.street === "string" && /^[\p{Script=Han}a-zA-Z0-9()（）·\-－]{2,30}$/u.test(c.street) && agencies.includes(c.agency) &&
    Number.isInteger(c.rooms) && c.rooms > 0 && c.rooms < roomMap.length &&
    Number.isFinite(c.area) && c.area >= 15 && c.area <= 600 && (c.rooms !== 1 || c.area < 150) &&
    Number.isInteger(c.amount) && c.amount >= 300 && c.amount <= 200000 && c.amount / c.area >= 5 && c.amount / c.area <= 500;
}

function shCard(text, url) {
  const id = shId(url);
  if (!id || typeof text !== "string" || closed.test(text)) return null;
  const s = flat(text);
  const m = /^整租-(.+)-([一二三四五六七八])居室 (\d+(?:\.\d{1,2})?)m²\/(\S+) (\S+?区)(经纪机构|代理经租|个人)\S* (\d+) 元\/月$/u.exec(s);
  if (!m || m[5] === "浦东区" || s.indexOf("整租-") !== s.lastIndexOf("整租-")) return null;
  const district = m[5] === "浦东新区" ? "浦东" : m[5].slice(0, -1);
  const item = { id, name: m[1], district, street: m[4], agency: m[6],
    rooms: roomMap.indexOf(m[2]), area: +m[3], amount: +m[7] };
  return cardFacts(item) ? item : null;
}

function shPair(card, text, url, listed, at) {
  if (!cardFacts(card) || shId(url) !== card.id || typeof text !== "string" ||
      !day(listed) || !day(at) || listed > at || Date.parse(at) - Date.parse(listed) > 7 * 86400000 || closed.test(text)) return null;
  const s = flat(text);
  const title = /房源信息 整租[・·](.+?)[・·]\s*([一二三四五六七八])居室 面积 (\d+(?:\.\d{1,2})?)m² /u.exec(s);
  const term = / 委托\(经营合同\)开始日期[:：]\s*(\d{4}-\d{2}-\d{2}) 委托\(经营合同\)截至日期[:：]\s*(\d{4}-\d{2}-\d{2})/u.exec(s);
  const money = [...s.matchAll(/(?:^| )(\d+) 元\/月(?= |$)/gu)];
  const district = card.district === "浦东" ? "浦东新区" : card.district + "区";
  if (!title || title[1] !== card.name || roomMap[card.rooms] !== title[2] || Number(title[3]) !== card.area ||
      !s.includes(" " + district + " " + card.street + " 挂牌信息 ") || money.length !== 1 || +money[0][1] !== card.amount ||
      !term || !s.includes(" 挂牌信息 " + card.agency) || s.split("挂牌信息").length !== 2 ||
      s.split("委托(经营合同)开始日期").length !== 2 || s.split("委托(经营合同)截至日期").length !== 2 || s.split("房源信息").length !== 2 ||
      !day(term[1]) || !day(term[2]) || term[1] > at || term[2] < at) return null;
  const { id, name, street, agency, rooms, area, amount } = card;
  return { id, district: card.district, name, street, agency, rooms, area, amount,
    start: term[1], end: term[2], listed, at };
}

function shQuote(row, code) {
  if (code !== "sh" || !cardFacts(row) || !day(row.start) || !day(row.end) || !day(row.listed) || !day(row.at) ||
      row.start > row.at || row.at > row.end || row.listed > row.at ||
      Date.parse(row.at) - Date.parse(row.listed) > 7 * 86400000 ||
      Object.keys(row).some(k => !"id district name street agency rooms area amount start end listed at".split(" ").includes(k))) return null;
  const { id, rooms, area, amount, start, end, at } = row;
  return { source: "shBoard", id, rooms, area, amount, at, mandate: { start, end, type: row.agency } };
}

// 与经纪挂牌日分开核查。换房源、改期限和重报价格都必须重新对照卡片和原页。
function refreshShanghai(code, section, before, next) {
  assert.ok(section === "shanghai-board" && Array.isArray(before) && Array.isArray(next), "上海整租公示批次无效");
  const checked = new Map();
  for (const batch of [before, next]) {
    const seen = new Set();
    for (const row of batch) {
      assert.ok(shQuote(row, code), "上海整租公示字段或期限无效");
      assert.ok(!seen.has(row.id), "同批次的公示房源编号重复");
      seen.add(row.id);
      const old = checked.get(row.id);
      if (old) {
        assert.ok(["district", "name", "street", "rooms", "area"].every(k => old[k] === row[k]), "上海整租公示的房源归属有变化");
        assert.ok(row.at > old.at && row.listed >= old.listed && row.start >= old.start, "上海整租复核日期倒退或重复");
      }
      checked.set(row.id, row);
    }
  }
  return [...checked.values()];
}

// 保留原有平台报价，另开入口查委托公示。只有整租单价、户型均为空时
// 才在地图直接显示公示，避免用少数委托替换完整的同户型报价。
function includeShanghai(offer, pair, name) {
  if (!pair || pair.name !== name) return offer;
  if (offer?.rent || Object.keys(offer?.layouts || {}).length) return { ...offer, entrusted: pair.group };
  return { ...offer, ...pair.group };
}

module.exports = { shCard, shPair, shId, shQuote, cardFacts, includeShanghai, refreshShanghai };
