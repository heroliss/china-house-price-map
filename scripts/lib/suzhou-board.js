// 苏州市区房产交易网上服务平台。只读用户可见的二手房卡片、
// 房源信息和其它机构挂牌信息。苏房码只用于在内存中核对，不写入结果。
const { day, eligibleLookupName, suBoardLink, suBoardPrice } = require("../../src/market_math");

const park = require("../../src/suzhou_park");
const regions = new Map([
  ["姑苏区", "姑苏"], ["相城区", "相城"], ["吴江区", "吴江"], ["吴中区", "吴中"], ["高新区", "虎丘"]
]);
const flat = s => s.trim().replace(/\s+/gu, " ");
const project = s => typeof s === "string" && eligibleLookupName(s) &&
  /^[\p{Script=Han}A-Za-z0-9（）()·.\-－\s]+$/u.test(s) &&
  !/墅|联排|独栋|叠拼|商铺|办公|酒店|[路街道巷弄里]\s*\d+|分割|自建房|工业园|厂房|车库|仓库|[栋幢楼室座]$|\d+号(?:院)?$|号楼|[0-9]{6}/u.test(s);
const invalid = /已下架|已售出|暂停交易|已失效|已撤销|撤牌|已成交|挂牌终止|访问受限|请先登录|服务异常|不可售|暂不可|仅供测试|安全验证|操作频繁/;
const fields = new Set("kind id name district area quote date at use".split(" "));

function suQuote(row, code) {
  if (code !== "suzhou" || !row || row.kind !== "sale" || row.use !== "住宅" ||
      Object.keys(row).some(k => !fields.has(k)) || !suDistrict(row.district, row.name) || !project(row.name) ||
      !day(row.at) || !day(row.date) || row.date > row.at || Date.parse(row.at) - Date.parse(row.date) > 90 * 86400000 ||
      !suBoardPrice(row.id, row.area, row.quote)) return null;
  const { id, area, quote: total, date, at } = row;
  return { source: "suBoard", id, area, total, date, at, amount: Math.round(total * 10000 / area) };
}

function suId(url) {
  if (typeof url !== "string") return null;
  const id = url.split("uniqueName=")[1];
  return id && suBoardLink("suzhou", { source: "suBoard", id }) === url ? id : null;
}

// 其它机构在同一房源下列出不同报价时，不能把其中一条当作唯一拟售价。
// 同价也只保留当前房源一次，不把机构数当成房源数。
function samePrices(text, total) {
  const blocks = flat(text).split("其它机构挂牌信息 ");
  if (blocks.length !== 2 || !blocks[1].includes("风险提示")) return false;
  const offers = blocks[1].split("风险提示")[0].trim();
  if (offers === "暂无") return true;
  const n = (offers.match(/苏房码/g) || []).length;
  const prices = [...offers.matchAll(/(?:^|\s)([1-9]\d{0,4}(?:\.\d{1,4})?)\s*万元/g)];
  return n > 0 && n <= 24 && prices.length === n && (offers.match(/挂牌日期/g) || []).length === n &&
    offers.split("万元").length === n + 1 && prices.every(m => +m[1] === total) &&
    !/更多|查看全部|展开|条记录|下一页/.test(offers);
}

function suPair(card, detail, url, at) {
  const id = suId(url);
  if (!id || typeof card !== "string" || typeof detail !== "string" || invalid.test(card) || invalid.test(detail)) return null;
  const rows = card.trim().split(/\n+/).map(flat).filter(Boolean);
  if (![5, 6].includes(rows.length)) return null;
  const [name, summary] = rows, [date, total, proof] = rows.slice(-3);
  const size = /^(\S+) \/ ([1-9]\d{1,2}(?:\.\d{1,2})?) ㎡$/.exec(summary);
  const price = /^([1-9]\d{0,4}(?:\.\d{1,4})?) 万元$/.exec(total);
  const ref = /^苏房码：([1-9]\d{12})$/.exec(proof);
  if (!size || !price || !ref) return null;
  const entry = { kind: "sale", id, name, district: size[1], area: +size[2], quote: +price[1], date, at, use: "住宅" };
  if (!suQuote(entry, "suzhou") || !samePrices(detail, entry.quote)) return null;
  const text = flat(detail).split("其它机构挂牌信息 ")[0].trim();
  const parts = /^(?:\d+\/\d+ )?(.+?) ([1-9]\d{0,4}(?:\.\d{1,4})?) 万元 所属区域 (\S+) 规划用途 住宅 是否抵押 (?:是|否|未知|--) 建筑面积 ([1-9]\d{1,2}(?:\.\d{1,2})?)㎡ 挂牌日期 (\d{4}-\d{2}-\d{2}) 苏房码 (\d{13})$/u.exec(text);
  if (!parts || parts[1] !== name || +parts[2] !== entry.quote || parts[3] !== entry.district ||
      +parts[4] !== entry.area || parts[5] !== date || parts[6] !== ref[1]) return null;
  return entry;
}

// 仅按已核对的园区住宅名称补区县。其余保留园区原名用于补充目录。
function suDistrict(label, name) {
  if (label === park.area && name) return park.district(name);
  return regions.get(label);
}
module.exports = { suId, suPair, suQuote, suDistrict };
