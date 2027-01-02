// 只读公开房源卡片和点开后的正文。只返回小区级定位、价格和核对所需字段，
// 不保留核验码、代理人、联系方式、门牌和限制状态细节。
const { day, eligibleLookupName, nbBoardPrice, nbSaleAmount } = require("../../src/market_math");

const districts = /^(海曙|江北|鄞州|镇海|北仑|奉化)区$|^(余姚|慈溪)市$|^(象山|宁海)县$/u;
const flat = text => text.replace(/\s+/gu, " ").trim();
const guid = "[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}";
const detailUrl = new RegExp("^(https://(?:esf|zl)\\.cnnbfdc\\.com)/(houselist|personlisting|rentallisting)/details\\?(housingSaleListingGUID|rentalListingGUID)=(" + guid + ")$");
const closed = /已过期|已下架|已撤销|已取消|已成交|停止挂牌|已失效|房源不存在|房源已租出|已售出|司法拍卖|起拍价|已查封|验证失败|需登录|请先登录|访问频繁|验证码登录|安全验证|仅供测试/u;

function listingId(url, kind) {
  if (typeof url !== "string" || !["sale", "personal", "rent"].includes(kind)) return null;
  // 个人出售的后续列表页有时带这个固定的展示开关。原页去掉
  // 开关后，房源标识、核验码和房价一致。拒绝未知参数和片段。
  const base = kind === "personal" ? url.replace(/&formOneHandling=0$/, "") : url;
  const m = detailUrl.exec(base);
  if (!m) return null;
  const rent = kind === "rent", personal = m[2] === "personlisting";
  const page = rent ? "rentallisting" : kind === "personal" ? "personlisting" : "houselist";
  if (m[2] !== page || rent !== m[1].includes("://zl.") || rent !== (m[3] === "rentalListingGUID")) return null;
  return (personal ? "p-" : "b-") + m[4];
}

function location(text) {
  const area = /(\S{2}[区市县])-/u.exec(text)?.[1];
  return area && districts.test(area) ? area : null;
}

function nbCard(visible, kind) {
  if (!["rent", "sale", "personal"].includes(kind)) return null;
  const s = flat(visible), rent = kind === "rent";
  if (closed.test(s) || /法拍|酒店|车位|办公|商住|商铺|厂房|地下室|日租|短租|合租|床位|别墅|独栋|联排|叠拼/u.test(s)) return null;
  const detail = rent ? /^([^/ ]+) 租赁核验码：(ZL\d{19}) /u.exec(s) :
    /^([^/ ]+)\s*\/\s*(\S{2}[区市县]) 核验编码：(\d{18}) /u.exec(s);
  if (!detail || s.split(/(?:租赁核验码|核验编码)：/u).length !== 2) return null;
  const name = detail[1], area = rent ? location(s) : detail[2];
  if (!area || !districts.test(area) || !eligibleLookupName(name) ||
      /[、，,/&]|地块|等小区|[路巷街弄段道]\d+(?:[-、]\d+)?号|[栋幢]\d+|[小大]区附近/u.test(name)) return null;
  const layout = / \| ([1-8])室\d厅\d厨\d卫 住宅 /u.exec(s);
  const rooms = layout ? +layout[1] : null;
  if (kind !== "sale" && (!rooms || !s.includes("-" + name + " | ") || location(s) !== area)) return null;
  if (kind === "sale" && !/ (?:非)?独家 .+ 住宅 共\d+层 /u.test(s)) return null;
  const price = rent ? / 住宅 整租 [^|]+? (\d+) 元\/月 约\s*(\d+)\s*平方米 .*?(\d{4}-\d\d-\d\d)$/u.exec(s) :
    / (\d{4}-\d\d-\d\d) ([\d.]+)万 (\d+) 元\/㎡ 约\s*(\d+)\s*平方米$/u.exec(s);
  if (!price) return null;
  const date = price[rent ? 3 : 1];
  const size = +price[rent ? 2 : 4], quote = +price[rent ? 1 : 2];
  if (!day(date) || size < 15 || size > 600 || !(quote > 0) ||
      (rent ? !s.includes("已认证") || quote < 300 || quote > 100000 : +price[3] < 1000 || +price[3] > 300000)) return null;
  return { name, kind, district: area.slice(0, -1), date, listArea: size, rooms, quote,
    ...(rent ? {} : { listUnit: +price[3] }) };
}

// 原页按挂牌提供近六个月同类成交示例，没有具体网签日。只保留“最近”
// 一例的公布数值，不把最高、最低或重复出现在别套挂牌下的记录当作多笔成交。
function recentCase(text) {
  const s = text.split("近6个月成交信息 ")[1]?.split("基本信息")[0]?.trim();
  if (!s) return null;
  const t = /^最近\s*(\d+)元\/㎡(?: (?:最高|最低)\s*\d+元\/㎡){0,2} 总价：([\d.]+)万元(?: 总价：[\d.]+万元){0,2} 面积：(\d+)㎡(?: 面积：\d+㎡){0,2}$/u.exec(s);
  if (!t) return null;
  const unit = +t[1], total = +t[2], area = +t[3];
  return unit >= 1000 && unit <= 300000 && area >= 15 && area <= 600 &&
    Math.abs(total * 10000 / unit - area) <= 1 ? { unit, total, area } : null;
}

function nbPair(listText, body, url, kind, at) {
  const card = nbCard(listText, kind), id = listingId(url, kind);
  if (!card || !id || !day(at) || card.date > at) return null;
  const rent = kind === "rent", { name, district } = card;
  const text = flat(body);
  const s = text.split("其他经纪人挂牌")[0];
  const code = (rent ? /租赁核验码：(ZL\d{19})\s/u : /核验编码：(\d{18})\s/u).exec(flat(listText))?.[1];
  if (!code || !text.includes("宁波市房产市场管理中心") ||
      !s.includes("核验码：" + code + " ") || closed.test(s)) return null;
  const m = /房屋面积：约\s*(\d+)\s*平方米/u.exec(s);
  const size = Number(m?.[1]);
  if (!(size >= 15 && size <= 600) || Math.abs(size - card.listArea) > (rent ? 1 : 0)) return null;
  const common = { ...card, id, at, area: size, verified: true };
  if (rent) {
    const stamp = /发布时间：(\d{4})\/(\d\d?)\/(\d\d?) /u.exec(s);
    if (!stamp || stamp.slice(1).map(t => t.padStart(2, "0")).join("-") !== card.date ||
        !s.includes("所在小区：" + name + " ") || !s.includes("出租方式：整租 ") ||
        !s.includes("租金： " + card.quote + " 元/月") || !s.includes("户 型：" + card.rooms + "室") ||
        !/装修标准：(精装|简装|精装修|简单装修|中等装修|豪华装修) /u.test(s) ||
        /已出租|转租|隔断|床位|合租|日租|短租|分租|酒店式|服务式|商住|多种户型|主卧出租|次卧出租|独栋|联排|别墅/u.test(s)) return null;
    return { ...common, whole: true };
  }
  const quote = /挂牌价：?\s*([\d.]+) 万元 (?:单价：\s*)?(\d+) 元\/㎡/u.exec(s);
  const rooms = Number(/房屋户型：([1-8])室\d厅\d厨\d卫/u.exec(s)?.[1]);
  if (!quote || +quote[1] !== card.quote || Math.abs(+quote[2] - card.listUnit) > 1 ||
      Math.abs(card.quote * 10000 / +quote[2] - size) > 1 ||
      !rooms || card.rooms && card.rooms !== rooms || !s.includes("小区名称：" + name + " ") ||
      !s.includes("所在区域：" + district + (["慈溪", "余姚"].includes(district) ? "市" : ["象山", "宁海"].includes(district) ? "县" : "区")) ||
      !s.includes("挂牌日期：" + card.date + " ") || !s.includes("房屋用途：住宅 ") ||
      !s.includes("限制状态：无 ") || !/查封状态：无(?: |$)/u.test(s) ||
      kind === "sale" && !s.includes("房屋性质：私房 ") ||
      /拍卖|商住|别墅|独栋|联排|叠拼|经济适用房|保障性住房|共有产权/u.test(s)) return null;
  const comparable = recentCase(s);
  return { ...common, rooms, unit: +quote[2], ...(comparable ? { comparable } : {}) };
}

function nbQuote(row, code) {
  if (code !== "nb" || !row || row.verified !== true ||
      !["rent", "personal", "sale"].includes(row.kind) ||
      !day(row.at) || !day(row.date) || row.date > row.at || !eligibleLookupName(row.name) || typeof row.district !== "string" ||
      !/^(?:宁海|象山|余姚|慈溪|海曙|江北|鄞州|北仑|奉化|镇海)$/u.test(row.district)) return null;
  const { id, at, date, area, listArea, rooms, quote, unit, listUnit, comparable } = row;
  const rental = row.kind === "rent";
  if (!Number.isInteger(listArea) || listArea < 15 || listArea > 600 ||
      !nbBoardPrice(id, rooms, area, rental ? quote : unit, quote, rental) ||
      Math.abs(area - listArea) > (rental ? 1 : 0) ||
      Date.parse(at) - Date.parse(date) > (rental ? 183 : 365) * 86400000) return null;
  const source = "nbBoard";
  if (rental) {
    if (!Number.isInteger(area) || row.whole !== true || comparable !== undefined ||
        unit !== undefined || listUnit !== undefined || area !== listArea && rooms > 4) return null;
    // 两处都是约数。整租详情有时比卡片多 1㎡，只留同室数月租，
    // 不选其中一个数去计算单价、筛面积或推算别的户型。
    return { source, id, at, date, rooms, amount: quote, area: area === listArea ? area : null };
  }
  if (id.startsWith("p-") !== (row.kind === "personal") || row.whole !== undefined ||
      !Number.isSafeInteger(listUnit) || Math.abs(listUnit - unit) > 1 ||
      comparable !== undefined && !nbSaleAmount(comparable?.area, comparable?.total, comparable?.unit)) return null;
  const ref = comparable && { area: comparable.area, total: comparable.total, unit: comparable.unit };
  return { source, id, at, date, rooms, amount: unit, total: quote, area, ...(ref ? { comparable: ref } : {}) };
}

module.exports = { nbCard, nbPair, nbQuote, listingId };
