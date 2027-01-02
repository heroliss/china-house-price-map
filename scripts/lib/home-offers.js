// Offline extraction of numeric offers from public, rendered listing cards.
// Keep enough to check the arithmetic and source link. Do not ingest embedded
// application state, agent profiles, phone numbers, descriptions or photos.
const { areaCorrection, usageRecords } = require("./market-areas");
const { normalizeCommName } = require("../../src/community_math");
const UnitSites = require("../../src/unit_sites");
const { day, anjukeLink } = require("../../src/market_math");

const specialSale = /法拍|司法拍卖|拍卖房|拍卖标的|起拍价|变卖价|竞拍房|法院查封|抵债房/;

function visibleText(fragment) {
  return fragment.replace(/<[^>]*>/g, " ").replace(/&nbsp;|&#160;/g, " ")
    .replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
}

function publicHtml(html) {
  const s = html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>|<!--[\s\S]*?-->/gi, " ");
  if (!s || /人机校验|操作频繁|安全验证|请先登录|登录后查看|访问频繁|滑动验证|访问受限|访问异常|验证码登录|captcha/i.test(visibleText(s))) {
    throw Error("无法核实公开房源页面");
  }
  return s;
}

function offerPage(html, record, code) {
  const s = publicHtml(html);
  const title = visibleText(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(s)?.[1] || "");
  const root = /^\/xiaoqu\/([a-z]+)-(\d{12,21})\.html$/.exec(record.url);
  if (!root || root[1] !== code || !record.name || !title.startsWith(record.name + ",") ||
      !title.includes("幸福里") || !visibleText(s).includes("小区概况")) {
    throw Error("小区名称或页面格式不符");
  }
  const norm = normalizeCommName(record.name);
  const result = { district: record.d, plate: record.plate, n: record.name, id: root[2], sale: [], rent: [] };
  const correction = areaCorrection(code, result.id);
  if (correction && title.startsWith(`${record.name},${record.name}房源,${correction.address},`) &&
      visibleText(s).includes(` ${record.name} ${correction.address} `)) result.address = correction.address;
  const years = /建造年代\s+((?:19|20)\d\d)年(?:\s*[-–至]\s*((?:19|20)\d\d)年)?/.exec(visibleText(s));
  if (years && +years[1] <= +(years[2] || years[1])) result.years = [+years[1], +(years[2] || years[1])];
  const cards = s.matchAll(/<a\b[^>]*class="ttfe-f-house-card (type-old-house|type-rental-house)\b[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g);
  let found = 0;
  const links = new Set();
  for (const [, type, href, content] of cards) {
    const text = visibleText(content);
    const link = /^\/(zufang|ershoufang)\/([a-z]+)-(\d{12,21})\.html$/.exec(href);
    if (!link || link[2] !== code || links.has(href)) continue;
    if (specialSale.test(text) || /已下架|已售|已出租|车位|车库|短租|合租|写字楼|商铺|酒店式|品牌公寓|床位/.test(text)) continue;
    const rental = type === "type-rental-house";
    if (rental !== (link[1] === "zufang")) continue;
    links.add(href);
    if (rental) {
      const m = /整租\s+(.+?)\s+([\d,]+)\s*元\/月\s+(\d)室(?:\d厅)?\/(\d+(?:\.\d+)?)平\//.exec(text);
      if (!m || normalizeCommName(m[1]) !== norm) continue;
      const amount = Number(m[2].replaceAll(",", ""));
      const rooms = Number(m[3]), area = Number(m[4]);
      found++;
      if (!rooms || amount < 300 || amount > 200000 || area < 15 || area > 600) continue;
      result.rent.push({ id: link[3], amount, area, rooms });
    } else {
      const m = /(\d)室(?:\d厅)?\s+(.+?)\s+(\d+(?:\.\d+)?)平\/.+?\s([\d,.]+)万\s+([\d,]+)元\/平/.exec(text);
      if (!m || normalizeCommName(m[2]) !== norm) continue;
      const rooms = Number(m[1]), area = Number(m[3]);
      const amount = Math.round(Number(m[4].replaceAll(",", "")) * 10000);
      const unit = Number(m[5].replaceAll(",", ""));
      found++;
      if (!rooms || !Number.isFinite(amount) || area < 15 || area > 1000 || !(unit > 0) ||
          Math.abs(unit * area - amount) > Math.max(5000, amount * .005)) continue;
      result.sale.push({ id: link[3], unit, area, rooms });
    }
  }
  if (links.size && !found) result.review = true;
  return result;
}

// The rental detail page often says only “-- 上架”. Checking its area
// and price today does not supply a listing date or confirm availability.
function rentProof(html, name, offer) {
  const body = publicHtml(html);
  const title = visibleText(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(body)?.[1] || "");
  const text = visibleText(body).split(/房屋配套|周边房源|相似房源|推荐房源|相关推荐|房源亮点/)[0];
  const expected = "整租·" + name;
  if (!name || !title.startsWith(name + "租房," + expected + ",") || !title.includes("幸福里")) return null;
  if (/已下架|已出租|已失效|已过期|已租出|暂不出租/.test(text)) return { id: offer.id, discard: "unavailable" };
  const m = /(?:^|\s)([1-9]\d{2,5}) 元\/月 (?:[^ ]{1,14} )?反馈 整租·(.{2,45}?) (?:房源发布人 )?房源发布机构 ([1-8])室(?:\d厅(?:\d卫)?|\d卫) 户型 (\d+(?:\.\d{1,2})?)㎡ 面积(?: |$)/.exec(text);
  if (!m || m[2] !== name) return null;
  // 个别详情沿用「整租」标题，却在当前房源中列出分卧室的合租信息。
  // 记录否决原因，避免跳过详情后重新采用目录里的整套面积和单间月租。
  if (/(?:^|\s)合租信息\s*(?:0?[1-9]|1\d)卧(?:\s|·|$)/u.test(text)) return { id: offer.id, discard: "shared" };
  if (/合租|车位出租|短租|床位|隔断|次卧|主卧出租|分租|办公|写字楼|酒店式|商住两用|商铺/.test(text)) return null;
  const [amount, rooms, area] = [Number(m[1]), Number(m[3]), Number(m[4])];
  if (rooms !== offer.rooms || amount !== offer.amount || !(area >= 15 && area <= 600) ||
      (area !== offer.area && (!Number.isInteger(offer.area) || Math.abs(area - offer.area) >= 1))) {
    return { id: offer.id, discard: "mismatch" };
  }
  return { id: offer.id, amount, rooms, area };
}

// The community page sometimes still displays a listing from years ago.
// Confirm the individual public page, including date, property type, name,
// price, floor area and room count before treating a sale as a dated quote.
function saleProof(html, name, offer) {
  const content = publicHtml(html);
  const title = visibleText(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(content)?.[1] || "");
  const text = visibleText(content).split("提示 签订")[0];
  if (specialSale.test(text) || !title.includes("二手房,") || !title.includes("幸福里") ||
      normalizeCommName(title.split("二手房,")[0]) !== normalizeCommName(name) ||
      /已下架|已售出|已过期|房源失效|车位|车库|写字楼|商铺|酒店式公寓|商务公寓/.test(text)) return null;
  const m = /([\d,.]+)\s*万\s+售价\s+(\d)室(?:\d厅)?\s+房型\s+([\d.]+)\s*平\s+建筑面积\s+单价\s+([\d,]+)元\/平\s+挂牌\s+(\d{4}-\d\d-\d\d)/.exec(text);
  if (!m || !/(?:^|\s)类型\s+(?:普通)?住宅(?:\s|$)/.test(text)) return null;
  const amount = Math.round(Number(m[1].replaceAll(",", "")) * 10000);
  const unit = Number(m[4].replaceAll(",", ""));
  const area = Number(m[3]), rooms = Number(m[2]);
  if (!(amount > 0) || rooms !== offer.rooms || unit !== offer.unit || Math.abs(area - offer.area) > .01 ||
      Math.abs(amount - unit * area) > Math.max(5000, amount * .005) ||
      !Number.isFinite(Date.parse(m[5])) || new Date(m[5]).toISOString().slice(0, 10) !== m[5]) return null;
  const built = Number(/年代\s+((?:19|20)\d\d)年/.exec(text)?.[1]);
  return { id: offer.id, unit, area, rooms, total: amount / 10000, date: m[5], ...(built ? { built } : {}) };
}

// Some public cards give an area rather than an administrative district.
// Resolve only these manually checked area/project pairs, never e.g. all
// of 前海 (which spans more than one district) or a generic 深圳 address.
function catalogueDistrict(area, name) {
  if (/^(?:南山|福田|罗湖|宝安|盐田|龙华|坪山|龙岗|光明)$/.test(area)) return area;
  const reviewed = {
    蛇口: ["晗山悦海", "太子湾湾玺", "鲸山别墅", "澳城花园", "伍兹公寓"],
    后海: ["漾日湾畔", "阳光海滨花园", "华润深圳湾悦府二期", "恒裕滨城二期"],
    前海: ["前海天境", "深业云海湾花园", "半山臻境"],
    深圳湾: ["恒裕滨城一期", "深圳湾公馆"],
  };
  if (area === "宝安中心" && name === "新锦安海纳公馆") return "宝安";
  if (Object.hasOwn(reviewed, area) && reviewed[area].some(n => normalizeCommName(n) === normalizeCommName(name))) return "南山";
  return "";
}

// Celine is a single broker. The catalogue provides displayed dates,
// district, name, layout and floor area on each public card.
// The catalogue can omit a phase stated on the individual listing.
// Require the same unit and terms as the independently checked detail.
// https://www.shenzhenhome.com/zh/listings/383 (二期), /382 (三期)
function celineProject(t) {
  if (t.region !== "南山") return t.name;
  if (t.id === "1171" || t.id === "1629") return null; // conflicting or omitted section
  if (t.name !== "南海玫瑰园") return t.name;
  if (t.rooms !== 4 || t.date !== "2026-11-12" || t.updated !== t.date) return null;
  if (t.id === "383" && t.size === 128 && t.price === 24500) return "南海玫瑰园二期";
  if (t.id === "382" && t.size === 244 && t.price === 52000) return "南海玫瑰园三期";
  return null;
}

function celineOffers(html) {
  const content = publicHtml(html);
  if (!/<title>[^<]*Celine 深圳租房<\/title>/.test(content)) throw Error("深圳整租目录页面不符");
  const matches = content.matchAll(/<a class="card" href="\/zh\/listings\/(\d{1,8})(?:\.html)?"([^>]*)>([\s\S]*?)<\/a>/g);
  const rows = [], seen = new Set();
  for (const [, id, attrs, body] of matches) {
    const text = visibleText(body);
    const loc = /<p class="card-loc">🏘️\s+([^<·]+(?:·[^< ]+)*)\s+·\s+([^<]+)<\/p>/.exec(body);
    if (!loc || seen.has(id) || /床位|短租|合租|单间出租|分租|车库出租|写字楼|已出租|已下架|室友/.test(text)) continue;
    const name = visibleText(loc[1]);
    const region = catalogueDistrict(loc[2].trim(), name);
    if (!region) continue;
    const rooms = Number(/data-beds="(\d+)"/.exec(attrs)?.[1]);
    const rawSize = Number(/data-size="([\d.]+)"/.exec(attrs)?.[1]);
    const size = rawSize === 0 && !text.includes("㎡") ? null : rawSize;
    const price = Number(/data-rent="(\d+)"/.exec(attrs)?.[1]);
    const dates = /录入于\s+(\d{4}-\d\d-\d\d)\s+更新于\s+(\d{4}-\d\d-\d\d)/.exec(text);
    if (!dates || !day(dates[1]) || !day(dates[2]) || dates[1] > dates[2] || name.length < 3 || !Number.isInteger(rooms) || rooms < 1 || rooms > 8 ||
        (size !== null && (!Number.isFinite(size) || size < 15 || size > 600)) || !Number.isInteger(price) || price < 300 || price > 200000 ||
        !new RegExp("(?:^|[^0-9])" + rooms + "室").test(text) ||
        (size !== null && !new RegExp("(?:^|[^0-9.])" + String(size).replace(".", "\\.") + "㎡").test(text)) ||
        !text.includes("¥" + price.toLocaleString("en-US") + " /月")) continue;
    const row = { id, region, name, price, size, rooms, date: dates[1], updated: dates[2] };
    const project = celineProject(row);
    const title = visibleText(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/i.exec(body)?.[1] || text.split("🏘️")[0]);
    const sections = title.match(/[一二三四五六七八九十\d]+期|[东西南北A-F一二三四五六七八九十]区/g) || [];
    if (!project || sections.some(s => !project.includes(s)) ||
        (project !== name && !title.includes(project))) continue;
    seen.add(id);
    rows.push(row);
  }
  if (!rows.length) throw Error("目录中没有可核对的整租记录");
  return rows;
}

function apartmentOffer(html, url) {
  const text = visibleText(publicHtml(html));
  const items = Array.from(html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g), m => JSON.parse(m[1]));
  const d = items.find(t => t?.["@type"] === "RealEstateListing" && t.url === url);
  if (!d || !/^https:\/\/istay\.cn\/zh\/(bj|sz|sh)\/product\/[a-f0-9-]{36}$/.test(url)) throw Error("不是指定的公开房源");
  const en = d.mainEntity, off = d.offers, spec = off?.priceSpecification;
  if (!/住房类型\s*整租/.test(text) || en?.["@type"] !== "Apartment" ||
      off?.availability !== "https://schema.org/InStock" || spec?.unitCode !== "MON" ||
      spec.priceCurrency !== "CNY" || spec.price !== off.price || off.priceCurrency !== "CNY") return null;
  const code = url.split("/")[4];
  const locality = en.address?.addressLocality?.toLowerCase();
  if (locality && !({ sz: ["深圳", "shenzhen"], bj: ["北京", "beijing"], sh: ["上海", "shanghai"] })[code].includes(locality)) return null;
  const q = en.floorSize;
  if (!Number.isSafeInteger(off.price) || off.price < 300 || off.price > 200000 ||
      !text.includes("租金 ¥ " + off.price.toLocaleString("en-US") + " / 月")) return null;
  if (q != null && (!Number.isFinite(q.value) || q.value < 15 || q.value > 600 ||
      q.unitCode !== "MTK" || !text.includes("面积 " + q.value + " m²"))) return null;
  const rooms = en.numberOfBedrooms;
  if (!Number.isInteger(rooms) || rooms < 1 || rooms > 8 ||
      !/^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/.test(d.datePosted) || !day(d.datePosted.slice(0, 10)) ||
      !Number.isFinite(Date.parse(d.datePosted))) return null;
  const date = new Date(Date.parse(d.datePosted) + 28800000).toISOString().slice(0, 10);
  const address = text.split("价格信息")[0].split("位置信息").at(-1).trim().split(/(?:\d[\d.,]*\s*k?m\s+|…\s+)/).at(-1);
  const name = d.name.split(/[，,、]/).at(-2)?.trim();
  if (!name || name.length < 3 || name.endsWith("站") || !text.includes("位置信息") || !address.includes(name)) return null;
  return { name, price: off.price, size: q?.value ?? null, rooms, date, addressCheck: true };
}

// Public listing text only. An update is not an initial publication date.
// A bare area, a search-result price or a recommendation is insufficient:
// require the same listing id, district, neighbourhood and development.
function anjukeOffer(html, row, city) {
  const { url, code, name, district, plate } = row;
  const shared = row.kind === "room";
  const id = url.split("/").pop();
  const gPage = url.includes("/gfangyuan/");
  if (!url || url !== anjukeLink(code, { id, gPage })) return null;
  const content = publicHtml(html);
  const title = visibleText(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(content)?.[1] || "").replace(/^(?:〖[^〗]*〗|【[^】]*】)/, "");
  if (!title.startsWith(name + "，" + plate + "租房，") ||
      !title.endsWith("，" + district + "租房-" + city + "58安居客") ||
      /短租|床位|日租|多人间|写字楼|商铺|工作室|办公|隔断|厂房|仓库|酒店|员工宿舍|整栋出租|多户型可选|可分租/.test(title) ||
      (shared ? /整租|阁楼|地下室|沙发床|二房东|合住房|转租费/ : /合租|找室友|次卧|主卧|单间出租/).test(title)) return null;
  const text = visibleText(content).split(/猜你喜欢|推荐房源|相似房源|附近房源/)[0];
  if (/已下架|已出租|已过期|无效房源|已失效|已被删除|不再出租|已租出|日租|短租|分租|隔断|床位|商水商电/.test(text) ||
      (shared ? /整租|宿舍|酒店|厂房|写字楼|商住|合住房|次卧隔|隔出|转租费|找床位|二房东|沙发床出租|多人间|阁楼|地下室|工位|车位出租|月付起/ :
        /合租|次卧|主卧出租|单间出租|房间出租/).test(text)) return null;
  const location = `小区： ${name} (${district} ${plate})`;
  const card = text.split(/房屋配套|房源概况|联系经纪人/)[0];
  if (!card.includes(location)) return null;
  const info = [...card.matchAll(/房屋编码：\s*(\d+)，更新时间：\s*(20\d\d)年(\d{1,2})月(\d{1,2})日/g)];
  const pattern = shared ? /(?:^| )([1-9]\d{2,5})元\/月 (\d)室(\d)厅 (\d+(?:\.\d{1,2})?)平方米 合租(?: |$)/g :
    /(?:^| )([1-9]\d{2,5})元\/月 (\d)室(\d)厅 (\d+(?:\.\d{1,2})?)平方米 整租(?: |$)/g;
  const rent = [...card.matchAll(pattern)];
  if (info.length !== 1 || info[0][1] !== id || rent.length !== 1 || rent[0].index >= info[0].index) return null;
  const [, , year, month, d] = info[0];
  const date = year + "-" + month.padStart(2, "0") + "-" + d.padStart(2, "0");
  const [, total, bedrooms, halls, sqm] = rent[0];
  const amount = Number(total), area = Number(sqm), rooms = Number(bedrooms);
  const fields = card.slice(info[0].index);
  if (!UnitSites.leasePageMatches(code, id, title, fields)) return null;
  const usage = /类型：\s*(\S+)/.exec(fields);
  // A personal listing may omit property type. Require its complete
  // detail card instead; a search snippet or a title can never supply it.
  if (usage ? !/^(?:普通住宅|公寓|住宅|新里洋房|花园洋房|老公房|高档住宅)$/.test(usage[1]) :
      !gPage || !card.includes("房屋信息") || !fields.includes("楼层：") || !fields.includes("朝向：") ||
      /商水|商电|办公|工位|工作室|厂房|仓库|商住|套中套|单独出租|车位出租/.test(text)) return null;
  const areas = [...fields.matchAll(/面积：\s*([\d.]+)平方米/g)];
  const totals = [...fields.matchAll(/(\d+)元\/月 付/g)];
  const plans = [...fields.matchAll(/户型：\s*(\d+)室(\d+)厅/g)];
  if (!day(date) || !fields.includes(location) || areas.length !== 1 || Number(areas[0][1]) !== area ||
      totals.length !== 1 || Number(totals[0][1]) !== amount || plans.length !== 1 ||
      plans[0][1] !== bedrooms || plans[0][2] !== halls) return null;
  const result = { code, district, name, zone: plate, id, ...(gPage ? { gPage } : {}), date, amount, area, rooms, detail: true, at: row.at };
  if (!shared) {
    // 商住楼 can be part of the registered project name. Only an explicit
    // residential unit permits the second (project and address) review.
    if (/商住楼$/.test(name) && usage?.[1] === "普通住宅" && !gPage &&
        !/商住两用|办公|商用|底商出租|商铺出租|商水|商电/.test(text)) result.housingUse = usage[1];
    return { ...result, whole: true };
  }
  const room = [...fields.matchAll(/房间：\s*(主卧|次卧)(?: |$)/g)];
  if (room.length !== 1 || !card.includes("房屋信息") || !fields.includes("楼层：") || !fields.includes("朝向：")) return null;
  return { ...result, source: "anjuke", shared: true, room: room[0][1] };
}

// The last breadcrumb is the portal's project. Links in the property
// description or recommendation cards must never bridge commercial areas.
function desktopEstate(page, code, name, trail) {
  const header = page.split(/<h1\b|基本信息|小区成交记录|推荐房源|周边小区/i, 1)[0];
  const refs = new Set();
  for (const a of header.matchAll(/<a\b[^>]*?\s+href\s*=\s*(["'])([^"']+)\1[^>]*>([\s\S]*?)<\/a>/gi)) {
    if (visibleText(a[3]) !== name + "二手房") continue;
    const context = visibleText(header.slice(0, a.index + a[0].length)).replace(/&gt;/g, ">").replace(/\s*>\s*/g, ">");
    if (!context.endsWith(">" + trail)) continue;
    const route = /^(?:https:\/\/([a-z]+)\.esf\.fang\.com)?\/house-xm([1-9]\d{8,11})\/$/.exec(a[2]);
    if (!route || route[1] && route[1] !== code) return {};
    refs.add(route[2]);
  }
  if (refs.size !== 1) return {};
  const [estateId] = refs;
  return { estateId, estateUrl: `https://${code}.esf.fang.com/house-xm${estateId}/` };
}

function desktopProperty(html, row, city) {
  const { url, code, name, district, plate: zone, at } = row;
  const id = /\/chushou\/((?:3|8|16)_\d{6,12})\.htm$/.exec(url)?.[1];
  if (!id || url !== `https://${code}.esf.fang.com/chushou/${id}.htm`) return null;
  const s = publicHtml(html);
  const title = visibleText(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(s)?.[1] || "");
  if (specialSale.test(title) || !title.includes(city + district + zone + name + "二手房") ||
      /写字楼|商铺|办公|别墅|独栋|车位|酒店|商住楼|商场|厂房|车库|商用|仓库|底商|宿舍/.test(title)) return null;
  const text = visibleText(s).replace(/&gt;/g, ">").replace(/\s*>\s*/g, ">");
  const trail = [city, district, zone, name].map(t => t + "二手房").join(">");
  if (!text.includes(trail) || !text.includes(name + "小区信息") ||
      /物业类型\s*(?:商业|写字楼|商住|别墅|办公|酒店|商铺)/.test(text)) return null;
  const headings = [...s.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)];
  const heading = headings.length === 1 ? visibleText(headings[0][1]) : "";
  return { id, name, district, zone, at, code, text, title, heading, estate: desktopEstate(s, code, name, trail) };
}

// The same page can show a current offer and unrelated historic trades.
// Prices outside the main unit card cannot supply the listing's fields.
function fangDesktopPage(html, row, city) {
  const property = desktopProperty(html, row, city);
  if (!property) return null;
  const { code, name, id, district, zone, at, text } = property;
  const detail = text.split(/小区成交记录|周边小区|推荐房源|同小区房源/)[0];
  // A seller's headline can contradict the portal's breadcrumb. Never
  // reassign this unit or drop the separately labelled community trades.
  if (code === "sz") {
    for (const headline of [property.heading, property.title]) {
      const label = /^(?:深圳市?)?(南山|宝安|盐田|福田|罗湖|龙岗|龙华|坪山|光明|大鹏)(?:区)?[^，,、 ]{2,24}[1-8]室\d厅/.exec(headline);
      if (label && !headline.startsWith(name) && label[1] !== district.replace(/区$/, "")) return null;
    }
  }
  if (!/^[38]_\d{8,12}$/.test(id) || !/(?:产权性质|房屋性质)\s*商品房/.test(detail) ||
      !/物业类型\s*(?:普通)?住宅/.test(detail) ||
      /已下架|已过期|已出售|已失效|已售出|房源已售|暂时无法查看|房源不存在/.test(detail)) return null;
  const units = [...detail.matchAll(/(?:^| )([\d,.]+)万\s*(?:(\d)室(?:\d厅)?(?:\d卫)?|暂无数据\s*暂无)\s*户型\s*([\d.]+)平米\s*建筑面积\s*(\d+)元\/平米\s*单价/g)];
  const dates = [...detail.matchAll(/挂牌时间\s*(20\d\d-\d\d-\d\d)/g)];
  const refs = [...detail.matchAll(/参考均价\s*(\d+)元\/平米/g)];
  if (units.length !== 1 || dates.length !== 1 || refs.length !== 1) return null;
  const [, gross, cardRooms, sqm, price] = units[0];
  // Some cards leave the room count blank. Require an exact, consistent
  // property heading and both room labels in the page title in that case.
  let rooms = cardRooms;
  if (!rooms) {
    const { title, heading } = property;
    const layout = heading.startsWith(name) && /^([1-8])室\d厅/.exec(heading.slice(name.length));
    if (!layout || !title.startsWith(name + layout[0]) ||
        !title.includes(name + "二手房" + "〇一二三四五六七八"[layout[1]] + "室")) return null;
    rooms = layout[1];
  }
  return { code, name, district, zone, id, kind: "esf", use: "二手住宅", desktop: true, tenureType: "商品房", ...property.estate,
    dateBasis: "挂牌", date: dates[0][1], observed: at, reviewed: true, refPrice: Number(refs[0][1]),
    amount: Number(price), area: Number(sqm), rooms: Number(rooms), total: Number(gross.replaceAll(",", "")) };
}

function contractPage(html, row, city) {
  const property = desktopProperty(html, row, city);
  if (!property) return null;
  const { id, name, district, zone, at, code, text } = property;
  const blocks = text.split("小区成交记录");
  if (blocks.length !== 2) return null;
  const area = blocks[1].split(/免责声明|推荐房源|周边小区/)[0].slice(0, 670);
  const residential = /物业类型\s*(?:普通)?住宅/.test(blocks[0]);
  const rows = area.matchAll(/成交总价\s*([\d.]+)\s*万\s*签约时间\s*(20\d\d-\d\d-\d\d)(?:\s*房屋信息\s*(\d)室(?:\d厅)?[^成，。]{0,26})?\s*成交单价\s*(\d+)元\/㎡\s*建筑面积\s*([\d.]+)\s*㎡/g);
  const cutoff = new Date(Date.parse(at) + 28800000).toISOString().slice(0, 10);
  const prices = [];
  for (const [, total, date, bedrooms, unit, sqm] of rows) {
    if (!day(date) || date > cutoff) return null;
    if (Date.parse(cutoff) - Date.parse(date) > 365 * 86400000) continue;
    prices.push({ date, area: Number(sqm), unit: Number(unit), total: Number(total),
      ...(bedrooms ? { rooms: Number(bedrooms) } : {}) });
  }
  return prices.length ? { code, district, name, zone, id, at, residential, prices } : null;
}

// Only the publicly visible transaction detail is used. Never infer a
// masked total from a unit price, or parse the subsequent recommendations.
function signedPage(html, row, city, cards) {
  const { url, code, name, district, plate: zone, at } = row;
  const id = /\/(EX_\d{6,12})\.html$/.exec(url)?.[1];
  if (!id || url !== `https://m.fang.com/chengjiao/${code}/${id}.html`) return null;
  const s = publicHtml(html);
  const title = visibleText(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(s)?.[1] || "");
  const text = visibleText(s.replace(/<title\b[^>]*>[\s\S]*?<\/title>/gi, " ")).replace(/&gt;/g, ">").replace(/\s*>\s*/g, ">");
  const top = text.split("小区详情");
  // Some detail pages link back to their full project. Others print the
  // exact project name only in the main heading. In the latter case require
  // the independently verified residential project card for this EX_ id.
  const card = cards?.find(x => x.kind === "chengjiao" && x.id === id);
  const compact = top.length === 1;
  if (compact) {
    if (!card || !/^[1-9]\d{8,11}$/.test(row.directory || "") ||
        !text.includes("小区成交记录")) return null;
    top[0] = text.split("小区成交记录")[0];
    const headings = [...s.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)];
    if (headings.length !== 1 || !visibleText(headings[0][1]).startsWith(name + " ")) return null;
  } else if (top.length !== 2 || !top[1].trim().startsWith(name + " ") ||
      !/参考均价|建筑年代|小区成交记录/.test(top[1])) return null;
  if (specialSale.test(top[0])) return null;
  if (cards) {
    if (!card) return null;
    for (const a of s.split("小区成交记录")[0].matchAll(/<a\b[^>]*?\s+href\s*=\s*(["'])([^"']+)\1[^>]*>([\s\S]*?)<\/a>/gi)) {
      if (visibleText(a[3]) !== "小区详情") continue;
      const target = /^(?:https:\/\/m\.fang\.com)?\/xiaoqu\/([a-z]+)\/([1-9]\d{8,11})\.html$/.exec(a[2]);
      if (!target || target[1] !== code || target[2] !== row.directory) return null;
    }
  }
  const place = [district, district + "区", district + "市", district + "县"].find(d =>
    top[0].includes(`${city}成交二手房>${d}成交二手房>${zone}成交二手房`));
  if (!place || !title.startsWith(city + place + zone)) return null;
  const header = /^([\d.]+)万([1-8])室([\d.]+)平米-成交二手房-(.+)房天下$/.exec(title.slice((city + place + zone).length));
  const fields = /(\S+) ([1-8])室(?:\d厅)? ([\d.]+)㎡ 成交总价 ([\d.]+) ?万 单价 (\d+) ?元\/平米 日期[：:]\s*(20\d\d-\d\d-\d\d) 来源[：:]\s*(?:市场信息|经纪人|中介|用户|房天下)/.exec(top[0]);
  if (!header || !fields || header[4] !== city || fields[1].length < 3 ||
      (compact && fields[1] !== name) || top[0].split("成交总价").length !== 2 ||
      !normalizeCommName(name).startsWith(normalizeCommName(fields[1]))) return null;
  const rooms = Number(fields[2]), area = Number(fields[3]), total = Number(fields[4]);
  const unit = Number(fields[5]), date = fields[6];
  if (Number(header[1]) !== total || Number(header[2]) !== rooms || Number(header[3]) !== area || !day(date)) return null;
  if (card && (card.rooms !== rooms || card.area !== area || card.date !== date || card.total !== total || card.unit !== unit)) return null;
  return { code, district, name, zone, id, at, residential: false, prices: [{ date, rooms, area, total, unit }] };
}

// The mobile portal labels an asking price with a publication date, and
// an entire lease with an update date. A masked deal, a weekly average or
// a related listing at the bottom of a page cannot substitute for either.
// 房天下 may file two listings in different commercial areas. Only the
// exact, city-specific "小区详情" target can disambiguate these listings.
function fangEstateId(html, code, name) {
  const found = new Set();
  const main = html.split(/同小区其它房源|周边新房|推荐房源|猜你喜欢/)[0];
  for (const a of main.matchAll(/<a\b[^>]*?\s+href\s*=\s*(["'])([^"']+)\1[^>]*>([\s\S]*?)<\/a>/gi)) {
    if (visibleText(a[3]).replace(/\s+/g, "") !== name.replace(/\s+/g, "") + "小区详情") continue;
    const route = /^(?:https:\/\/m\.fang\.com)?\/xiaoqu\/([a-z]+)\/([1-9]\d{8,11})\.html$/.exec(a[2]);
    if (!route || route[1] !== code) return;
    found.add(route[2]);
  }
  if (found.size === 1) return [...found][0];
}

// A pure detached development can list the total without a unit price.
// Require the card to identify both the building type and its location.
function detachedListing(text, title, row, city, common) {
  const { name, district, zone, code, kind } = common;
  if (code !== "sz" || kind !== "esf" || row.building !== "独栋" || !title.includes("独栋") ||
      !usageRecords(code).some(t => t.district === district &&
        t.reference.kind === "独栋住宅" && Object.hasOwn(t.sites, name))) return null;
  const cards = [...text.matchAll(/(?:^| )([1-9]\d{2,4}(?:\.\d{1,3})?)万 总价 ([3-8])室\d厅(?:\d卫)? 户型 ([1-9]\d{2}(?:\.\d{1,2})?)㎡ 建筑面积/g)];
  const stamps = [...text.matchAll(/ 发布 (20\d\d-\d\d-\d\d)(?: |$)/g)];
  const locations = [...text.matchAll(/ 小区 ([^ ]{2,44})\(([^ -]{1,16})-([^ )]{1,26})\)/g)];
  if (cards.length !== 1 || stamps.length !== 1 || locations.length !== 1 ||
      locations[0][1] !== name || locations[0][2] !== district || locations[0][3] !== zone ||
      locations[0].index <= stamps[0].index || stamps[0].index > cards[0].index + 320) return null;
  const [, gross, n, size] = cards[0], area = Number(size), total = Number(gross), rooms = Number(n);
  const card = text.slice(cards[0].index, stamps[0].index);
  if (!title.endsWith(city + district + zone + name + "二手房" + n + "室-房天下") ||
      !/ 楼层 [1-4]层 .{0,90}楼型 独栋(?: |$)/.test(card) ||
      /联排|叠拼|商住|公寓|单价|元\/平米|元\/㎡|面积待定|商用|小产权/.test(card) ||
      area < 120 || area > 800 || area / rooms < 20 || area / rooms > 150) return null;
  return { ...common, rooms, area, total, building: "独栋", amount: Math.round(total * 10000 / area),
    date: stamps[0][1], dateBasis: "发布", use: "二手住宅" };
}

function fangMobilePage(html, row, city) {
  const { code, name, district, plate, at } = row;
  const path = /^https:\/\/m\.fang\.com\/(esf|zf)\/([a-z]+)\/([38]_\d{8,12})\.html$/.exec(row.url);
  if (!path || code !== path[2] || !city || !plate || !name || !district) return null;
  const [, kind, , id] = path;
  const page = publicHtml(html);
  const title = visibleText(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(page)?.[1] || "");
  const body = visibleText(page.replace(/<title\b[^>]*>[\s\S]*?<\/title>/gi, " "));
  if (specialSale.test(title) || /商住|写字楼|办公|酒店|工业|商铺|车位|仓库|宿舍|小产权|合租|分租|次卧|主卧|短租|日租|床位|商业|商场|工作室|隔断|找室友|联排|叠拼/.test(title) ||
      /房源已下架|房源已售|已出售|房源已失效|房源已过期|房源已出租|已被删除|已成交|已租出/.test(body)) return null;
  const common = { code, kind, district, zone: plate, name, id, observed: at, reviewed: true };
  if (row.building !== undefined) return detachedListing(
    body.split(/小区成交记录|同小区其它房源|周边新房|猜你喜欢|推荐房源/)[0], title, row, city, common);
  if (/别墅|独栋/.test(title)) return null;
  const estateId = fangEstateId(page, code, name);
  if (estateId) common.estateId = estateId;
  if (kind === "esf") {
    if (!UnitSites.titleMatches(code, id, title)) return null;
    const match = title.match(/二手房([1-8])室-房天下$/);
    const text = body.split(/小区成交记录|同小区其它房源|周边新房/)[0];
    // A concatenated title cannot disambiguate 龙华区-龙华 from 龙华-区龙华.
    // An explicit district/plate on the unit card overrides any fallback.
    const locations = [...text.matchAll(/(?:^| )小区 ([^ ]{2,44})\(([^ -]{1,16})-([^ )]{1,26})\)/g)];
    if (!match || !title.endsWith(city + district + plate + name + match[0]) ||
        (locations.length ? locations.some(t => t[1] !== name || t[2] !== district || t[3] !== plate) :
          !body.includes(name + " 小区详情") && !body.includes(name + " 地址："))) return null;
    const main = [...text.matchAll(/(?:^|\s)([\d,.]+)万 总价 (\d)室(?:\d厅)?(?:\d卫)? 户型 ([\d.]+)㎡ 建筑面积.{0,55}?单价 (\d+)元\/平米/g)];
    const dates = [...text.matchAll(/(?:^|\s)发布 (20\d\d-\d\d-\d\d)/g)];
    if (main.length !== 1 || main[0][2] !== match[1] || dates.length !== 1 ||
        dates[0].index <= main[0].index || dates[0].index > main[0].index + 410) return null;
    const [, gross, rooms, sqm, price] = main[0];
    // Only the linked project's labelled monthly figure can flag a grossly
    // inconsistent unit. Other numbers on the page may refer to the plate.
    const summary = text.split(name + " 小区详情");
    if (estateId && summary.length === 2) {
      const refs = [...summary[1].split("小区行情周报")[0].matchAll(/本月均价 (\d+) ?元\/(?:m²|㎡|平米)/g)];
      if (refs.length > 1) return null;
      if (refs.length) {
        common.refPrice = Number(refs[0][1]);
        if (Number(price) > common.refPrice * 1.8 || common.refPrice > Number(price) * 1.8) return null;
      }
    }
    // The residential tab also contains townhouses without a villa tag.
    // A large, low-rise unit needs a use review before pooling it with flats.
    const card = text.slice(main[0].index, dates[0].index);
    if (Number(rooms) >= 4 && Number(sqm) >= 250 &&
        /楼层\s*(?:[高低中顶底]楼层|\d+层?)\s*\/\s*[123]层/.test(card)) return null;
    return { ...common, rooms: Number(rooms), area: Number(sqm), amount: Number(price),
      total: Number(gross.replaceAll(",", "")), date: dates[0][1], dateBasis: "发布", use: "二手住宅" };
  }
  const prefix = name + "租房_";
  if (!title.startsWith(prefix) || !title.endsWith("_" + city + "手机房天下")) return null;
  const rooms = title.slice(prefix.length).match(/^[^_]*_([1-8])_/);
  const text = body.split(/同小区出租房源|周边新房|周边二手房/)[0];
  // On some cards the street number separates the community from the
  // update stamp. Match it literally against the reviewed project address.
  const address = row.address;
  if (address !== undefined && (typeof address !== "string" ||
      !/^[\u3400-\u9fff0-9A-Za-z]{1,18}(?:路|街|道|巷|弄|里|环|段)[1-9]\d{0,4}(?:-[1-9]\d{0,3})?号$/.test(address))) return null;
  const main = [...text.matchAll(/(?:^|\s)(\d{3,6}) 元\/月 .{0,160}?([1-8])室(?:\d厅)?(?:\d卫)? 整租 ([\d.]+)㎡ 面积/g)];
  const dates = [...text.matchAll(/(20\d\d-\d\d-\d\d)更新/g)];
  const fees = [...text.matchAll(/(?:^|\s)(\d{3,6}) 租金\(元\/月\)/g)];
  // An advert can say 105 平米 in the headline but 131.25㎡ in
  // the facts table. Never derive a unit rent from conflicting areas.
  const headline = title.slice(prefix.length);
  const advertised = [...headline.matchAll(/(?:^|[^\d.])(\d{2,3}(?:\.\d+)?)\s*(?:平方米|平米|㎡|m²|平(?!方))/gi)];
  const headlinePhase = headline.split(name).slice(1).some(s => /^\s*(?:小区\s*)?[(（]?\s*(?:第?[一二三四五六七八九十\d]+期|[东西南北]区)/.test(s));
  if (headlinePhase || advertised.some(x => Math.abs(Number(x[1]) - Number(main[0]?.[3])) > 1)) return null;
  const stated = title.match(/(\d+(?:\.\d+)?)\s*元\/月/);
  if (!rooms || /合租|分租|床位出租|隔断间|房间出租|主卧出租|次卧出租/.test(text) ||
      main.length !== 1 || main[0][2] !== rooms[1] || dates.length !== 1 ||
      fees.length !== 1 || fees[0][1] !== main[0][1] ||
      (stated && Number(stated[1]) !== Number(main[0][1]))) return null;
  // A footer can repeat the bare details link. Only one section may
  // actually contain a location, following the unit and its fee table.
  const sections = text.split(" " + name + " 小区详情");
  const located = sections.slice(1).filter(s => s.trim());
  const tokens = located[0]?.trim().split(" ") || [];
  const place = tokens[0] === district + plate ||
    (tokens[0] === district && tokens[1] === plate && (!tokens[2] || /^(?:建成|建筑类型|小区测评)$/.test(tokens[2])));
  // Street intersections sometimes occur between the project and date.
  // Require an exact repeat on the same project's linked location card.
  // A landmark alone also needs the independently checked directory row.
  let location = address;
  if (!location && estateId && located.length === 1) {
    const addresses = [...located[0].matchAll(/(?:^| )地址：([^ ]+)(?= |$)/g)];
    const addressText = addresses.length === 1 && addresses[0][1];
    if (addressText && /^[\u3400-\u9fff0-9A-Za-z-]{4,36}$/u.test(addressText) &&
        !/合租|短租|转租|分租|室友|隔断|单间|公寓出租|不详|待定|附近楼盘/.test(addressText) &&
        (/[路街道巷弄里][\u3400-\u9fff0-9A-Za-z-]{1,23}$/u.test(addressText) ||
          (row.directory === estateId && /(?:花园|广场|中心|城|公园|站)旁$/.test(addressText))) &&
        text.slice(0, dates[0].index).endsWith(" " + name + " " + addressText + " ")) location = addressText;
  }
  const stamp = " " + name + " " + (location ? location + " " : "") + dates[0][0];
  if (text.indexOf(stamp) < main[0].index + main[0][0].length ||
      dates[0].index >= fees[0].index || fees[0].index >= sections[0].length ||
      located.length !== 1 || !located[0].startsWith(" ") || !place) return null;
  return { ...common, rooms: Number(rooms[1]), area: Number(main[0][3]), amount: Number(main[0][1]),
    date: dates[0][1], dateBasis: "更新", use: "住宅整租" };
}

module.exports = { publicHtml, visibleText, fangDesktopPage, fangMobilePage, signedPage, contractPage, anjukeOffer, apartmentOffer, celineProject, celineOffers, offerPage, saleProof, rentProof };
