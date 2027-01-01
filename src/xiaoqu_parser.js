/**
 * Shared parser & coordinate converter for street-plate community lists and community detail specs.
 * Works in Node.js (local server / pre-warm scripts) and mirrors browser-side fallback logic.
 */

function bd09ToGcj02(bdLon, bdLat) {
  const x = Number(bdLon) - 0.0065;
  const y = Number(bdLat) - 0.006;
  const z = Math.sqrt(x * x + y * y) - 0.00002 * Math.sin(y * Math.PI * 3000.0 / 180.0);
  const theta = Math.atan2(y, x) - 0.000003 * Math.cos(x * Math.PI * 3000.0 / 180.0);
  const gcjLon = z * Math.cos(theta);
  const gcjLat = z * Math.sin(theta);
  return [Number(gcjLon.toFixed(6)), Number(gcjLat.toFixed(6))];
}

function wgs84ToGcj02Coord(lon, lat) {
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return [lon, lat];
  if (lon < 72.004 || lon > 137.8347 || lat < 0.8293 || lat > 55.8271) return [lon, lat];
  if (lon >= 119.8 && lon <= 122.3 && lat >= 21.7 && lat <= 25.5) return [Number(lon.toFixed(6)), Number(lat.toFixed(6))];
  const a = 6378245.0, ee = 0.006693421622965943;
  const x = lon - 105.0, y = lat - 35.0;
  let dLat = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  dLat += ((20 * Math.sin(6 * x * Math.PI) + 20 * Math.sin(2 * x * Math.PI)) * 2) / 3;
  dLat += ((20 * Math.sin(y * Math.PI) + 40 * Math.sin((y / 3) * Math.PI)) * 2) / 3;
  dLat += ((160 * Math.sin((y / 12) * Math.PI) + 320 * Math.sin((y * Math.PI) / 30)) * 2) / 3;
  let dLon = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  dLon += ((20 * Math.sin(6 * x * Math.PI) + 20 * Math.sin(2 * x * Math.PI)) * 2) / 3;
  dLon += ((20 * Math.sin(x * Math.PI) + 40 * Math.sin((x / 3) * Math.PI)) * 2) / 3;
  dLon += ((150 * Math.sin((x / 12) * Math.PI) + 300 * Math.sin((x / 30) * Math.PI)) * 2) / 3;
  const radLat = (lat / 180.0) * Math.PI;
  let magic = Math.sin(radLat);
  magic = 1 - ee * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180.0) / (((a * (1 - ee)) / (magic * sqrtMagic)) * Math.PI);
  dLon = (dLon * 180.0) / ((a / sqrtMagic) * Math.cos(radLat) * Math.PI);
  return [Number((lon + dLon).toFixed(6)), Number((lat + dLat).toFixed(6))];
}

function gcj02ToWgs84Coord(gLon, gLat) {
  if (!Number.isFinite(gLon) || !Number.isFinite(gLat)) return [gLon, gLat];
  if (gLon >= 119.8 && gLon <= 122.3 && gLat >= 21.7 && gLat <= 25.5) return [Number(gLon.toFixed(6)), Number(gLat.toFixed(6))];
  const [eLon, eLat] = wgs84ToGcj02Coord(gLon, gLat);
  return [Number((2 * gLon - eLon).toFixed(6)), Number((2 * gLat - eLat).toFixed(6))];
}

const microTagCatalog = typeof osmCatalog !== "undefined" ? osmCatalog : module.require("./osm-catalog.json");
function classifyMicroPoiTags(tags) {
  if (!tags || typeof tags !== "object") return "";
  if (tags.railway === "subway_entrance") return "exit";
  if (tags.public_transport === "platform" && tags.bus === "yes") return "bus";
  if (tags.public_transport === "station" || ["station", "halt"].includes(tags.railway)) {
    if (tags.station === "subway" || tags.subway === "yes") return "subway";
    if (tags.bus === "yes" && tags.train !== "yes") return "busHub";
    if (tags.train === "yes") return "rail";
  }
  if ((tags.military || tags["aerodrome:type"] === "military") && tags.aeroway === "aerodrome") return "";
  const pairs = new Set(Object.entries(tags).map(([k, v]) => k + "=" + v));
  for (const [kind, st] of Object.entries(microTagCatalog)) {
    if (kind === "park" && tags.access === "private") continue;
    if (st.tags.some(tag => pairs.has(tag))) return kind;
  }
  return "";
}

function cleanText(raw) {
  return String(raw || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<i[^>]*icon-intro[^>]*>[\s\S]*?<\/i>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function stripEthnicAdminSuffix(name) {
  return String(name || "")
    .replace(/(特别行政区|维吾尔自治区|壮族自治区|回族自治区|自治区|自治州|自治县|自治旗|地区|盟|市|县|区|旗)$/g, "")
    .replace(/(土家族苗族|哈尼族彝族|壮族苗族|苗族侗族|布依族苗族|藏族羌族|蒙古族藏族|傣族景颇族|黎族苗族|傈僳族|柯尔克孜|哈萨克|朝鲜族|蒙古族|土家族|彝族|白族|傣族|藏族|回族|黎族|苗族|瑶族|壮族|满族|侗族)$/g, "");
}

// Keep links scoped to the requested city/district, including during an
// on-demand query. A city page also contains links to unrelated regions.
function readDistrictLinks(html, code) {
  const links = new Map();
  for (const [, slug, body] of String(html).matchAll(/<a\b[^>]*\bhref=["']https?:\/\/m\.fang\.com\/fangjia\/([a-z0-9]+_list_\d+)\/?["'][^>]*>([\s\S]{1,1200}?)<\/a>/gi)) {
    if (!slug.startsWith(code + "_list_")) continue;
    const title = body.match(/<h3\b[^>]*>([\s\S]*?)<\/h3>/i);
    const text = cleanText(body);
    const m = text.match(/^(?:\d+\s*)?([^\d\s]+?)(?:\s*([\d,]+)\s*元|\s*$)/);
    const dn = (title ? cleanText(title[1]) : m?.[1] || "").replace(/房价$/, "").trim();
    if (!dn || dn.includes("周边") || dn.includes("房价") || dn.length > 60) continue;
    const price = Number((m?.[2] || text.match(/([\d,]+)\s*元/)?.[1] || "").replace(/,/g, ""));
    const fp = price >= 800 && price <= 450000 ? Math.round(price) : null;
    if (fp || !links.has(slug)) links.set(slug, { dn, du: slug, fp });
  }
  return [...links.values()];
}

function findDistrictLink(links, name) {
  const exact = links.filter(link => link.dn === name);
  if (exact.length) return exact.length === 1 ? exact[0] : null;
  const key = stripEthnicAdminSuffix(name);
  if (key.length < 2) return null;
  const normalized = links.filter(link => link.dn === key || stripEthnicAdminSuffix(link.dn) === key);
  return normalized.length === 1 ? normalized[0] : null;
}

// Mobile market pages contain independent second-hand and new-home panels.
// Never use the new-home panel to fill a gap in the resale directory.
function resaleSection(html) {
  const body = String(html || "");
  const start = body.search(/class=["']cfj-nav-conbox esf["']/);
  const sale = start < 0 ? body : body.slice(start);
  const end = sale.search(/class=["']cfj-nav-conbox new["']|<h3>\s*新房房价走势\s*<\/h3>/);
  return end < 0 ? sale : sale.slice(0, end);
}

function readMarketPlates(html, districtSlug, scale = 1) {
  if (!/^[a-z0-9]+_list_\d+$/i.test(districtSlug) || !Number.isFinite(scale) || scale <= 0) return [];
  const rows = [];
  const names = new Set();
  for (const [, body] of resaleSection(html).matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)) {
    const link = body.match(/^\s*<a\b[^>]*\bhref=["']https?:\/\/m\.fang\.com\/fangjia\/([a-z0-9]+_list_\d+_\d+)\/?["']/i);
    if (!link?.[1].startsWith(districtSlug + "_")) continue;
    const n = cleanText(body.match(/<h3\b[^>]*>([\s\S]*?)<\/h3>/i)?.[1]);
    const price = body.match(/<div\s+class=["']price["'][^>]*>\s*<span[^>]*>\s*([\d,]+)\s*<\/span>[^<]*<\/div>/i);
    if (!price || !n || n.includes("周边") || names.has(n)) continue;
    const raw = Number(price[1].replace(/,/g, ""));
    if (!(raw >= 800 && raw <= 450000)) continue;
    const change = body.slice(price.index + price[0].length).match(/^\s*<span\s+class=["']([^"']*)["'][^>]*>([^<]*)<\/span>/i);
    const item = { n, u: link[1], p: Math.round(raw * scale) };
    if (scale !== 1) item.rp = raw;
    if (change) { item.changeText = cleanText(change[2]); item.changeClass = change[1]; }
    names.add(n);
    rows.push(item);
  }
  return rows;
}

function parsePlateCommunitiesHtml(html, scaleFactor = 1) {
  const sf = Number.isFinite(Number(scaleFactor)) && Number(scaleFactor) > 0 ? Number(scaleFactor) : 1;
  const list = [];
  const seen = new Set();

  // Pattern 1: <a href="https://m.fang.com/fangjia/xiaoqu/sz/2810892334.html">...<h3 class="lp">恒裕滨城</h3><span class="price"><i>170043</i>...<span class="jt-up-n"><i>2.09</i>%
  const re = /href=["']https?:\/\/m\.fang\.com\/(?:fangjia\/)?xiaoqu\/([a-z0-9]+)\/(\d+)\.html["'][^>]*>([\s\S]{1,600}?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const cityCode = m[1];
    const id = m[2];
    if (seen.has(id)) continue;
    const inner = m[3];
    const nameMatch = inner.match(/<h3[^>]*>([\s\S]*?)<\/h3>/i);
    const priceMatch = inner.match(/class=["']price["'][^>]*>[\s\S]*?([\d,]{3,7})/i) || inner.match(/([\d,]{4,7})\s*元/);
    if (!nameMatch || !priceMatch) continue;
    const name = cleanText(nameMatch[1]);
    const rawPrice = Math.round(Number(String(priceMatch[1]).replace(/,/g, "")));
    if (!name || !Number.isFinite(rawPrice) || rawPrice < 800 || rawPrice > 600000) continue;

    let mom = "--%";
    const chgMatch = inner.match(/class=["']([^"']*(?:jt-up|jt-dn|up|down|red|green)[^"']*)["'][^>]*>([\s\S]*?)<\/span>/i);
    if (chgMatch) {
      const cls = chgMatch[1];
      const num = Number(cleanText(chgMatch[2]).replace(/[^\d.+-]/g, ""));
      if (Number.isFinite(num)) {
        const isDown = /dn|down|green/i.test(cls);
        const signed = isDown ? -Math.abs(num) : Math.abs(num);
        mom = `${signed >= 0 ? "+" : ""}${signed.toFixed(2)}%`;
      }
    }

    seen.add(id);
    list.push({
      id,
      c: cityCode,
      n: name,
      p: Math.round(rawPrice * sf),
      rp: sf !== 1 ? rawPrice : undefined,
      m: mom,
    });
    if (list.length >= 24) break;
  }
  return list;
}

function parseCommunityDetailHtml(html, cityCode = "", xqId = "", scaleFactor = 1) {
  const sf = Number.isFinite(Number(scaleFactor)) && Number(scaleFactor) > 0 ? Number(scaleFactor) : 1;
  const info = {
    schemaV: 2,
    id: String(xqId || ""),
    c: String(cityCode || ""),
    name: "",
    rawPrice: null,
    price: null,
    mom: "",
    rating: null,
    address: "",
    areaRegion: "",
    developer: "",
    propertyCompany: "",
    propertyFee: "",
    year: null,
    propType: "",
    archType: "",
    households: null,
    buildings: null,
    buildingArea: "",
    greenRate: "",
    plotRatio: null,
    tenure: "",
    water: "",
    power: "",
    heating: "",
    gas: "",
    parking: "",
    parkingCount: null,
    subScores: null,
    rankNote: "",
    mainLayouts: "",
    lng: null,
    lat: null,
    saleSamples: [],
    rentSamples: [],
    dealSamples: [],
    nearbyComms: [],
    estRentYield: null,
  };

  // Title / Name
  const titleM = html.match(/<title>([^<-_—]+)/i);
  if (titleM) info.name = cleanText(titleM[1]).replace(/(详情|二手房|房价|小区).*$/, "").trim();

  // Meta description fallback for developer & address
  const descM = html.match(/<meta\s+name=["']Description["']\s+content=["']([^"']+)["']/i);
  if (descM) {
    const desc = descM[1];
    const devM = desc.match(/由([^，,。]+?)负责开发/);
    if (devM) info.developer = cleanText(devM[1]);
    const addrM = desc.match(/小区地址是([^，,。]+?)(?:套|，|,|$)/);
    if (addrM) info.address = cleanText(addrM[1]).replace(/^区/, "");
    const yrM = desc.match(/竣工时间(\d{4})年/);
    if (yrM) info.year = Number(yrM[1]);
  }

  // Score rating (e.g. 9.3分)
  const rateM = html.match(/>(\d\.\d)\s*分</);
  if (rateM) info.rating = Number(rateM[1]);

  // Price & MoM on xiaoqu page
  const topPriceM = html.match(/class=["']top-price["'][\s\S]{0,260}?<strong>([\d,]+)<\/strong>[\s\S]{0,180}?(?:class=["']([^"']*jt-[^"']*)["'][^>]*>([\d.]+)%|)/i);
  if (topPriceM) {
    const rp = Number(String(topPriceM[1]).replace(/,/g, ""));
    if (rp >= 800 && rp <= 600000) {
      info.rawPrice = rp;
      info.price = Math.round(rp * sf);
    }
    if (topPriceM[3]) {
      const down = /dn|down|green/i.test(topPriceM[2] || "");
      const v = Number(topPriceM[3]);
      if (Number.isFinite(v)) info.mom = `${down ? "-" : "+"}${v.toFixed(2)}%`;
    }
  }

  // Exact BD-09 static map coordinates -> GCJ-02
  const markerM = html.match(/markers=([\d.]+)\s*,\s*([\d.]+)/i) || html.match(/center=([\d.]+)\s*,\s*([\d.]+)/i);
  if (markerM) {
    const bLon = Number(markerM[1]), bLat = Number(markerM[2]);
    if (bLon > 72 && bLon < 138 && bLat > 15 && bLat < 55) {
      const [gLon, gLat] = bd09ToGcj02(bLon, bLat);
      info.lng = gLon;
      info.lat = gLat;
    }
  }

  // Structured flextable building specs
  const specRe = /<li>\s*<span>\s*([^<]+?)\s*<\/span>\s*<p>([\s\S]*?)<\/p>\s*<\/li>/gi;
  let sm;
  while ((sm = specRe.exec(html))) {
    const k = cleanText(sm[1]);
    const v = cleanText(sm[2]);
    if (!k || !v || v === "暂无") continue;
    if (k.includes("建筑年代") || k.includes("竣工")) {
      const y = Number((v.match(/(19\d{2}|20\d{2})/) || [])[1]);
      if (y) info.year = y;
    } else if (k.includes("物业类型")) info.propType = v;
    else if (k.includes("建筑类型")) info.archType = v;
    else if (k.includes("房屋总数") || k.includes("总户数")) {
      const h = Number((v.match(/(\d+)/) || [])[1]);
      if (h) info.households = h;
    } else if (k.includes("楼栋总数")) {
      const b = Number((v.match(/(\d+)/) || [])[1]);
      if (b) info.buildings = b;
    } else if (k.includes("绿化率")) info.greenRate = v;
    else if (k.includes("容积率")) {
      const pr = Number((v.match(/([\d.]+)/) || [])[1]);
      if (pr > 0 && pr < 25) info.plotRatio = Number(pr.toFixed(2));
    } else if (k.includes("物业费")) info.propertyFee = v;
    else if (k.includes("物业公司")) info.propertyCompany = v;
    else if (k.includes("开发商") && !info.developer) info.developer = v;
    else if (k.includes("产权")) info.tenure = v.includes("70") ? "70年住宅" : v.slice(0, 14);
    else if (k.includes("供水")) info.water = v.slice(0, 14);
    else if (k.includes("供电")) info.power = v.slice(0, 14);
    else if (k.includes("供暖")) info.heating = v.slice(0, 14);
    else if (k.includes("供气")) info.gas = v.slice(0, 14);
    else if (k.includes("停车位") || k.includes("车位")) {
      info.parking = v.slice(0, 28);
      const pc = Number((v.match(/(\d{1,6})/) || [])[1]);
      if (pc > 0 && pc < 500000) info.parkingCount = pc;
    } else if (k.includes("建筑面积")) info.buildingArea = v.slice(0, 20);
    else if (k === "区域" || k.includes("所属区域")) info.areaRegion = v.slice(0, 24);
  }

  // Extract active resale & rental listing samples to compute real community rent yield
  const plain = cleanText(html);

  // Multi-dimension community evaluation scores (小区品质/户型/交通/教育/生活)
  const scoreMap = {};
  const scoreDefs = [
    ["quality", /小区品质\s*(\d+(?:\.\d+)?)/],
    ["layout", /户型评分\s*(\d+(?:\.\d+)?)/],
    ["traffic", /(?:区位交通|交通综合评分)\s*(\d+(?:\.\d+)?)/],
    ["edu", /教育资源\s*(\d+(?:\.\d+)?)/],
    ["life", /生活服务\s*(\d+(?:\.\d+)?)/],
  ];
  for (const [sk, reScore] of scoreDefs) {
    const sm2 = plain.match(reScore);
    if (sm2) {
      const sv = Number(sm2[1]);
      if (Number.isFinite(sv) && sv > 0 && sv <= 10) scoreMap[sk] = Number(sv.toFixed(1));
    }
  }
  if (Object.keys(scoreMap).length >= 2) info.subScores = scoreMap;

  // Popularity / plate ranking note & main layout summary
  const rankM = plain.match(/([^\s，,。]{2,12}人气小区榜第\d+名)/) || plain.match(/(\d+\s*\/\s*\d+\s*商圈排名)/);
  if (rankM) info.rankNote = rankM[1].replace(/\s+/g, "");
  const layM = plain.match(/户型主要有([^。]{6,90})。/);
  if (layM) info.mainLayouts = layM[1].replace(/\s+/g, " ").trim().slice(0, 72);

  const saleRe = /建面[:：]?\s*([\d.]+)\s*㎡\s*(\d室\d厅)[\s\S]{0,60}?([\d.]+)\s*万\s*([\d,]+)\s*元\/㎡/g;
  let slm;
  while ((slm = saleRe.exec(plain)) && info.saleSamples.length < 3) {
    info.saleSamples.push({
      area: Number(slm[1]),
      layout: slm[2],
      totalWan: Number(slm[3]),
      unitPrice: Number(String(slm[4]).replace(/,/g, "")),
    });
  }

  // Historical signed transactions
  const dealRe = /([\d.]+)\s*㎡\s*(\d室\d厅)[^签]{0,36}?签约时间[:：]\s*(\d{4}-\d{2}-\d{2})\s*([\d.]+)\s*万\s*([\d,]+)\s*元\/㎡/g;
  let dlm;
  while ((dlm = dealRe.exec(plain)) && info.dealSamples.length < 3) {
    info.dealSamples.push({
      area: Number(dlm[1]),
      layout: dlm[2],
      date: dlm[3],
      totalWan: Number(dlm[4]),
      unitPrice: Number(String(dlm[5]).replace(/,/g, "")),
    });
  }

  // Nearby peer communities with build year & price
  const nearSeen = new Set();
  const nearRe = /(?:看过\s+)?([^\s\d，,。]{2,14})\s+((?:19|20)\d{2})年建\s+([\d,]{3,7})\s*元\/[㎡平]/g;
  let nrm;
  while ((nrm = nearRe.exec(plain)) && info.nearbyComms.length < 5) {
    const nm = nrm[1].trim();
    const yr = Number(nrm[2]);
    const pr = Number(String(nrm[3]).replace(/,/g, ""));
    if (!nm || nm === info.name || nearSeen.has(nm) || !pr || pr < 800) continue;
    nearSeen.add(nm);
    info.nearbyComms.push({ name: nm, year: yr, price: Math.round(pr * sf) });
  }

  // 历史小区详情里合租、整租可能相邻。不要跨过下一个户型或出租方式取金额。
  const rentRe = /(?:([1-9]\d{0,2}(?:\.\d{1,2})?)\s*㎡\s*)?([1-8]室\d厅)\s*整租(?:(?!\d室\d厅|合租|整租|床位|日租|短租|主卧|次卧|隔断)[\s\S]){0,45}?([\d,]+)\s*元\/月/g;
  let rtm;
  while ((rtm = rentRe.exec(plain)) && info.rentSamples.length < 3) {
    const monthly = Number(String(rtm[3]).replace(/,/g, ""));
    if (monthly >= 300 && monthly <= 250000) {
      info.rentSamples.push({
        whole: true,
        area: rtm[1] ? Number(rtm[1]) : null,
        layout: rtm[2],
        monthly,
      });
    }
  }

  // Compute empirical community rental yield if paired area/layout rent + unit price exist
  const refUnit = info.rawPrice || info.saleSamples[0]?.unitPrice;
  const rentWithArea = info.rentSamples.find(r => r.whole && r.area >= 20 && r.area <= 600);
  if (refUnit && rentWithArea) {
    const yld = ((rentWithArea.monthly * 12) / (refUnit * rentWithArea.area)) * 100;
    if (yld >= 0.4 && yld <= 9.5) info.estRentYield = Number(yld.toFixed(2));
  }

  return info;
}

function parseXfEstatesFallbackHtml(html, scaleFactor = 1) {
  const sf = Number.isFinite(Number(scaleFactor)) && Number(scaleFactor) > 0 ? Number(scaleFactor) : 1;
  const list = [];
  const seen = new Set();
  const re = /href=["']https?:\/\/m\.fang\.com\/xf\/([a-z0-9]+)\/(\d+)\.html?["'][^>]*>([\s\S]{1,700}?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const cityCode = m[1], id = m[2];
    if (seen.has(id)) continue;
    const plain = cleanText(m[3]);
    const pm = plain.match(/([\d,]{3,6})\s*元\/[平㎡m]/i);
    if (!pm) continue;
    const rawPrice = Math.round(Number(pm[1].replace(/,/g, "")));
    if (!rawPrice || rawPrice < 800 || rawPrice > 500000) continue;
    const name = plain.split(/\s+/)[0]?.trim();
    if (!name || name.length < 2) continue;
    seen.add(id);
    list.push({ id, c: cityCode, n: name, p: Math.round(rawPrice * sf), rp: sf !== 1 ? rawPrice : undefined, m: "在售楼盘", isXf: true });
    if (list.length >= 20) break;
  }
  return list;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    bd09ToGcj02,
    wgs84ToGcj02Coord,
    gcj02ToWgs84Coord,
    classifyMicroPoiTags,
    readDistrictLinks, findDistrictLink, readMarketPlates, resaleSection,
    parsePlateCommunitiesHtml,
    parseXfEstatesFallbackHtml,
    parseCommunityDetailHtml,
  };
}
