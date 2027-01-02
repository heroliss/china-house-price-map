// 南京市房屋租赁服务监管平台同时公示二手房和租赁房源。
// 核验标记只说明权属经过核验，报价和挂牌日仍取自每套的发布页。
const { eligibleLookupName, day, njBoardPrice } = require("../../src/market_math");
const { publicHtml, visibleText } = require("./home-offers");

const districts = new Set("玄武 秦淮 建邺 鼓楼 浦口 栖霞 雨花台 江宁 六合 溧水 高淳".split(" "));
const layouts = "零一二三四五六七八";
const seal = /title="已通过权属核验">\s*验\s*<\/div>/u;
const kinds = new Set(["rent", "stock"]);

function validCard(r) {
  if (!kinds.has(r?.kind) || !districts.has(r.district) || !eligibleLookupName(r.name) ||
      /[、,，&]|等小区|片区[（(]|地块|安居工程|[路巷街弄段道]\d+(?:[-、]\d+)?号|[栋幢]\d+/u.test(r.name)) return false;
  return njBoardPrice(r.id, r.rooms, r.area, r.quote, r.kind === "rent");
}

function confirmed(r, code) {
  return code === "nanjing" && validCard(r) && r.verified === true &&
    ["住宅", "一般住宅"].includes(r.use) && day(r.date) && day(r.listAt) && day(r.at) &&
    r.date <= r.listAt && r.listAt <= r.at && Date.parse(r.at) - Date.parse(r.listAt) <= 2 * 86400000 &&
    (r.kind === "stock" ? r.tenure === "私有房产" :
      r.tenure === "整租" && ["精装", "简装", "精装修", "简单装修"].includes(r.finish));
}

function checked(html) {
  const s = publicHtml(html);
  if (!s.includes("南京市房屋租赁服务监管平台") || !s.includes("njzl.njfcj.gov.cn")) {
    throw Error("无法确认南京房源页面来源");
  }
  return s;
}

// 同一批次核对住宅出售或整租的公开列表和详情。只读页面显示的项目名、
// 行政区、面积、户型和报价，不保留具体楼栋门牌、核验码或联系方式。
function njCards(html, kind, page) {
  const body = checked(html);
  if (!kinds.has(kind) || !Number.isInteger(page) || page < 1 || page > 100 ||
      !body.includes(`data-index='${page}' class='active btn-active-filter'>${page}</a>`)) return null;
  const cards = [], seen = new Set();
  for (const [, type, id, part] of body.matchAll(/<a target="_blank" href="(stock|rent)\/show\/(\d+)">([\s\S]*?)<\/a>/gu)) {
    if (type !== kind || seen.has(id)) return null;
    seen.add(id);
    const rental = type === "rent";
    if (!seal.test(part) || rental && !/label">整租<\/div>/u.test(part)) continue;
    const name = /<img [^>]*?\balt="([^"]+)"/u.exec(part)?.[1]?.trim();
    const district = (rental ? /ib fs14 c999 vlm">([^<]+)区<\/div>/u :
      /location">([^<-]+)区-/u).exec(part)?.[1];
    const area = Number(/vlm fs14">([\d.]+)㎡</u.exec(part)?.[1]);
    const rooms = layouts.indexOf(/vlm fs14">([一二三四五六七八])居室</u.exec(part)?.[1]);
    const total = /price_num">([\d.]+)<\/div>\s*(万元|元\/月)/u.exec(part);
    if (!total || total[2] !== (rental ? "元/月" : "万元")) continue;
    const item = { kind, id, name, district, area, rooms, quote: Number(total[1]) };
    if (validCard(item)) cards.push(item);
  }
  return seen.size && seen.size <= 20 ? cards : null;
}

function njDetail(html, card, listAt, at) {
  if (!validCard(card)) return null;
  const s = checked(html);
  const { kind, id, district, name, area, rooms, quote } = card;
  const rental = kind === "rent";
  if (!seal.test(s) || !s.includes(`src="home/ewm?type=${kind}&id=${id}"`) ||
      !s.includes(`id="complain-btn" data-id="${id}"`) ||
      /<title>([^<]+)<\/title>/u.exec(s)?.[1]?.trim() !== name) return null;
  const text = visibleText(s);
  if (/已下架|挂牌已撤销|房源不存在|该房源已(出租|出售|失效)|法拍|司法拍卖|起拍价/u.test(text)) return null;
  const head = text.split(" 挂牌时间 ");
  if (head.length !== 2) return null;
  const info = head[0].split(" 投诉 验 ");
  if (info.length !== 2 || !info[1].startsWith(name + " ")) return null;
  const facts = info[1].slice(name.length + 1);
  const line = /^([\d.]+) (万元|元\/月) (?:[^\s\d]{2,8} )?([\d.]+)㎡ 面积 ([一二三四五六七八])居室 户型 /u.exec(facts);
  if (!line || Number(line[1]) !== quote || line[2] !== (rental ? "元/月" : "万元") ||
      Number(line[3]) !== area || layouts.indexOf(line[4]) !== rooms ||
      !facts.includes(" 所在区域 " + district + "区-")) return null;
  const use = / 房屋用途 (\S+) 装修程度 /u.exec(facts)?.[1];
  const finish = / 装修程度 (\S+) 所在楼层 /u.exec(facts)?.[1];
  const tenure = (rental ? / 租赁方式 (\S+) 房屋用途 /u : / 权属情况 (\S+) 所在区域 /u).exec(facts)?.[1];
  if (rental && !facts.includes(" 所在小区 " + name + " 所在区域 ")) return null;
  const stamp = (rental ? /^(\d{4})年(\d\d)月(\d\d)日 /u : /^(\d{4})-(\d\d)-(\d\d) /u).exec(head[1]);
  if (!stamp) return null;
  const row = { kind, id, district, name, area, rooms, quote, date: stamp.slice(1).join("-"),
    listAt, at, use, tenure, ...(rental ? { finish } : {}), verified: true };
  return confirmed(row, "nanjing") ? row : null;
}

function njQuote(row, code) {
  if (!confirmed(row, code)) return null;
  const { id, area, rooms, quote, at, date } = row;
  const common = { source: "njBoard", id, area, rooms, at, date };
  return row.kind === "rent" ? { ...common, amount: quote } :
    { ...common, amount: Math.round(quote * 10000 / area), total: quote };
}

module.exports = { njCards, njDetail, njQuote, validCard };
