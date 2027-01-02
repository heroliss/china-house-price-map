#!/usr/bin/env node
// Convert a reviewed local directory to numeric observations. No network,
// hidden API, page source, contact information or photos in the output.
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { BUILTIN_CITY_CODES } = require("./lib/cities");
const { agencySource, agencyPage, reviewAgencySales } = require("./lib/agency-pages");
const { agencyRecords } = require("./lib/agency-records");
const { listingSource, listingPage, soldLocation } = require("./lib/agency-listings");
const { portalRoom } = require("./lib/shared-rooms");
const { stationSource, stationPage } = require("./lib/station-offers");
const { fangDirectory, matchesDirectory } = require("./lib/fang-directory");
const { contractBlocks } = require("./lib/portal-contracts");
const { fangDesktopPage, fangMobilePage, signedPage, contractPage, offerPage, apartmentOffer, anjukeOffer, celineOffers, saleProof, rentProof } = require("./lib/home-offers");
const { wubaOffer } = require("./lib/wuba-rentals");
const { wubaTrend } = require("./lib/wuba-trend");
const { observedDate, fangListing, anjukeListing, wubaListing, agencyLeases, agencyAsks } = require("./lib/home-samples");
const { suId, suPair } = require("./lib/suzhou-board");
const { shCard, shId, shPair, shQuote } = require("./lib/shanghai-board");
const { nbPair, nbQuote, listingId } = require("./lib/ningbo-board");
const { njCards, njDetail } = require("./lib/nanjing-board");
const { kfangCard, kfangDetail } = require("./lib/kfang-sales");
const { kfangRentProject, kfangRentCards, kfangRentDetail } = require("./lib/kfang-rentals");
const { listingCode, wubaCity, wubaLink, kfangSaleLink, kfangRentLink } = require("../src/market_math");

const validCodes = new Set(BUILTIN_CITY_CODES.values());
const field = s => typeof s === "string" && !!s.trim() && s.length <= 120 && !/[\p{Cc}|]/u.test(s);
const xfl = /^https:\/\/m\.xflapp\.com(\/xiaoqu\/([a-z]+)-(\d{12,21})\.html)$/;
const stay = /^https:\/\/istay\.cn\/zh\/(sz|bj|sh)\/product\/([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/;

function listedDistricts() {
  const layers = path.resolve(__dirname, "../data/layers");
  const lookup = new Map();
  for (const file of fs.readdirSync(layers).filter(x => /^province-.*\.json$/.test(x))) {
    const { regions } = JSON.parse(fs.readFileSync(path.join(layers, file), "utf8"));
    for (const r of regions) if (r.sk && r.price > 0 && !r.underlaySeal) lookup.set(r.sk, r.price);
  }
  return lookup;
}

function reviewPages(rows, readPage, prices) {
  assert.ok(Array.isArray(rows) && rows.length, "缺少房源核对清单");
  const records = new Map(), out = new Map(), seen = new Set();
  function projectCards(row, city) {
    if (row.directory === undefined) return;
    const { code, name, directory } = row;
    assert.ok(typeof directory === "string" && /^[1-9]\d{8,11}$/.test(directory), "房天下小区编号不符");
    const cards = fangDirectory(readPage(`${code}-xiaoqu-${directory}.html`), code, name, city);
    assert.ok(cards, name + " 的小区目录无法核对");
    return cards;
  }
  function checkProject(row, item, cards) {
    const { name, directory } = row;
    if (directory === undefined) return;
    assert.ok(matchesDirectory(cards, item, directory), name + " 的房天下住宅小区与单套明细不符");
  }
  const agency = [];
  let empty = 0;
  for (const row of rows) {
    const { url, code, name, district, plate, at } = row;
    assert.ok(validCodes.has(code) && typeof url === "string", "未知房源城市或链接");
    observedDate(at);
    const desktop = row.kind === "esf" && /^https:\/\/[a-z]+\.esf\.fang\.com\/chushou\/[38]_\d{8,12}\.htm$/.test(url);
    const reference = desktop ? url + "#ask" : row.kind === "room" && url.includes(".5i5j.com/zufang/subway/") ? url + "#room" : url;
    assert.ok(!seen.has(reference), "重复的页面编号");
    seen.add(reference);
    if (row.kind === "agency-place") {
      const file = "agency-locations/" + code + ".json";
      if (!out.has(file)) out.set(file, { labels: [], details: [] });
      const proof = out.get(file);
      if (url.includes("/sold/")) proof.details.push(soldLocation(row, readPage));
      else {
        const source = listingSource(row);
        proof.labels.push(listingPage(readPage(source.file), source, true));
      }
      continue;
    }
    if (url === "https://www.shenzhenhome.com/zh/listings/" && code === "sz") {
      out.set("celine.json", { at, rows: celineOffers(readPage("celine.html")) });
      continue;
    }
    if (/^https:\/\/[a-z]+\.5i5j\.com\/(?:zufang|ershoufang)\/subway\//.test(url)) {
      const source = stationSource(row);
      const shared = row.kind === "room";
      const info = stationPage(readPage(source.file), { ...source, shared });
      const file = (source.sale ? "agency-station-sales/" : shared ? "agency-station-rooms/" : "agency-stations/") + code + ".json";
      if (!out.has(file)) out.set(file, []);
      out.get(file).push(info);
      continue;
    }
    if (/^https:\/\/[a-z]+\.5i5j\.com\/(?:zufang|ershoufang)\//.test(url)) {
      const source = listingSource(row);
      const info = listingPage(readPage(source.file), source);
      const check = source.sale ? agencyAsks : agencyLeases;
      assert.ok(check([info], code).length, "小区用途不符合挂牌要求");
      const file = (source.sale ? "agency-sales/" : "agency-rentals/") + code + ".json";
      if (!out.has(file)) out.set(file, []);
      out.get(file).push(info);
      continue;
    }
    if (/^https:\/\/[a-z]+\.5i5j\.com\//.test(url)) {
      const source = agencySource(row);
      agency.push(agencyPage(readPage(source.file), source));
      continue;
    }
    assert.ok(field(name) && field(district), "行政区或小区名称无效");
    if (url.startsWith("https://szfang.szfcweb.cn/")) {
      const id = suId(url);
      assert.ok(code === "suzhou" && id && row.date === undefined && observedDate(row.listAt) === observedDate(at) &&
        Date.parse(row.listAt) <= Date.parse(at), "苏州挂牌地址或核对日不符");
      const base = `su-sale-${id}`;
      const unit = suPair(readPage(base + "-list.txt"), readPage(base + ".txt"), url, observedDate(at));
      assert.ok(unit && unit.name === name && unit.district === district, "苏州住宅挂牌信息、用途或其它机构报价不符");
      const file = "suzhou-board/suzhou.json";
      if (!out.has(file)) out.set(file, []);
      out.get(file).push(unit);
      continue;
    }
    if (url.startsWith("https://zfzl.fgj.sh.gov.cn/")) {
      const id = shId(url);
      assert.ok(code === "sh" && id && row.date === undefined && Date.parse(row.listAt) <= Date.parse(at),
        "上海房管局整租链接、核对时间或挂牌日期不符");
      const card = shCard(readPage(`sh-rent-${id}-list.txt`), url);
      const unit = shPair(card, readPage(`sh-rent-${id}.txt`), url, observedDate(row.listAt), observedDate(at));
      assert.ok(shQuote(unit, code) && unit.name === name && unit.district === district, "上海整租卡片、详情或委托期限不符");
      const file = "shanghai-board/sh.json";
      if (!out.has(file)) out.set(file, []);
      out.get(file).push(unit);
      continue;
    }
    if (/^https:\/\/(?:esf|zl)\.cnnbfdc\.com\//.test(url)) {
      const { kind, listAt } = row;
      const id = listingId(url, kind);
      assert.ok(code === "nb" && id && row.date === undefined && observedDate(listAt) === observedDate(at) &&
        Date.parse(listAt) <= Date.parse(at), "宁波房源链接、类型或核对时间不符");
      const base = `nb-${kind}-${id}`;
      const unit = nbPair(readPage(base + "-list.txt"), readPage(base + ".txt"), url, kind, observedDate(at));
      assert.ok(nbQuote(unit, code) && unit.name === name && unit.district === district, "宁波住宅卡片、详情、日期或报价不符");
      const file = "ningbo-board/nb.json";
      if (!out.has(file)) out.set(file, []);
      out.get(file).push(unit);
      continue;
    }
    if (url.startsWith("https://njzl.njfcj.gov.cn/")) {
      const { page, listAt } = row;
      const source = /^https:\/\/njzl\.njfcj\.gov\.cn\/(stock|rent)\/show\/([1-9]\d{5,8})$/.exec(url);
      assert.ok(code === "nanjing" && source && Number.isInteger(page) && page > 0 && page <= 100 &&
        row.date === undefined && Date.parse(listAt) <= Date.parse(at), "南京住宅的链接、页码或观察时间无效");
      const [, kind, id] = source;
      const card = njCards(readPage(`nj-${kind}-list-${page}.html`), kind, page)?.find(t => t.id === id);
      assert.ok(card && card.name === name && card.district === district, "南京挂牌列表与项目不符");
      const unit = njDetail(readPage(`nj-${kind}-${id}.html`), card, observedDate(listAt), observedDate(at));
      assert.ok(unit, "南京挂牌的权属标记、日期、用途、面积或价格不符");
      const file = "nanjing-board/nanjing.json";
      if (!out.has(file)) out.set(file, []);
      out.get(file).push(unit);
      continue;
    }
    if (url.startsWith("https://m.kfang.com/")) {
      const id = /\/([1-9]\d{5,9})\.html$/.exec(url)?.[1];
      const item = { source: "kfang", id };
      if (row.kind === "zf") {
        const { estate, projectAt, listAt } = row;
        assert.ok(id && kfangRentLink(code, item) === url && typeof estate === "string" &&
          /^[1-9]\d{3,10}$/.test(estate) && row.date === undefined, "看房网整租编号不符或误填上架日期");
        observedDate(projectAt);
        observedDate(listAt);
        const times = [at, projectAt, listAt].map(t => Date.parse(t));
        assert.ok(Math.max(...times) - Math.min(...times) <= 72 * 36e5, "看房网三页核对时间相隔超过 72 小时");
        const project = { code, name, district, zone: plate, estate };
        const base = `${code}-kfang-estate-${estate}`;
        assert.ok(kfangRentProject(readPage(base + ".html"), project), name + " 的住宅小区不符");
        const card = kfangRentCards(readPage(base + "-rentals.html"), project)?.find(t => t.unit.id === id);
        assert.ok(card, name + " 的整租列表未核实房源");
        const info = kfangRentDetail(readPage(`${code}-kfang-rent-${id}.html`), card, observedDate(at));
        assert.ok(info && info.rooms === row.rooms && info.area === row.area && info.amount === row.price &&
          Object.entries(card.unit).every(([k, v]) => info[k] === v), name + " 的整租报价、用途或户型不符");
        const file = `kfang-rentals/${code}.json`;
        if (!out.has(file)) out.set(file, []);
        out.get(file).push({ ...info, at });
        continue;
      }
      assert.ok(id && kfangSaleLink(code, item) === url && kfangSaleLink(code, item, true) === row.detail,
        "看房网挂牌与交易信息编号须一致");
      const card = kfangCard(readPage(`${code}-kfang-${id}.html`), code, id);
      const info = kfangDetail(readPage(`${code}-kfang-${id}-info.html`), card, observedDate(at));
      assert.ok(info && info.name === name && info.district === district && info.zone === plate &&
        info.date === row.date && info.rooms === row.rooms && info.amount === row.price &&
        info.area === row.area && info.total === row.total, name + " 的看房网两页数据不符");
      const file = `kfang-sales/${code}.json`;
      if (!out.has(file)) out.set(file, []);
      out.get(file).push({ ...info, at });
      continue;
    }
    const mobile = /^https:\/\/m\.fang\.com\/(esf|zf)\/([a-z]+)\/([38]_\d{8,12})\.html$/.exec(url);
    if (mobile || desktop) {
      const city = [...BUILTIN_CITY_CODES].find(([, k]) => k === code)[0];
      const info = desktop ?
        fangDesktopPage(readPage(`${code}-contracts-${path.basename(url, ".htm")}.html`), row, city) :
        fangMobilePage(readPage(`${code}-${mobile[1]}-${mobile[3]}.html`), row, city);
      assert.ok(field(plate) && info && info.amount === row.price && info.area === row.area &&
        info.rooms === row.rooms && info.date === row.date && fangListing(info, code),
      name + " 的房天下房源、用途、日期或报价不符");
      checkProject(row, info, projectCards(row, city));
      const file = `fang/${code}.json`;
      if (!out.has(file)) out.set(file, []);
      out.get(file).push(info);
      continue;
    }
    const signed = /^https:\/\/m\.fang\.com\/chengjiao\/[a-z]+\/EX_\d{6,12}\.html$/.test(url);
    if (signed || /^https:\/\/[a-z]+\.esf\.fang\.com\/chushou\/(?:3|8|16)_\d{6,12}\.htm$/.test(url)) {
      const id = path.basename(url, signed ? ".html" : ".htm");
      const city = [...BUILTIN_CITY_CODES].find(([, k]) => k === code)[0];
      const cards = projectCards(row, city);
      const info = (signed ? signedPage : contractPage)(readPage(code + "-contracts-" + id + ".html"), row, city, cards);
      if (signed) {
        const q = info?.prices[0];
        assert.ok(q && q.unit === row.price && q.area === row.area && q.date === row.date && q.rooms === row.rooms,
          name + " 的单笔签约明细无法核对");
      }
      assert.ok(field(plate) && info && info.prices.length === row.count &&
        contractBlocks([info], code).size === 1, name + " 的签约页面、房型、日期或笔数不符");
      checkProject(row, info, cards);
      const file = `contracts/${code}.json`;
      if (!out.has(file)) out.set(file, []);
      out.get(file).push(info);
      continue;
    }
    if (url.startsWith("https://mfang.58.com/")) {
      const info = wubaTrend(row, readPage);
      const file = `${info.historyOsm ? "monthly-history" : "monthly"}/${code}.json`;
      if (!out.has(file)) out.set(file, []);
      out.get(file).push(info);
      continue;
    }
    const wb = /^https:\/\/[a-z]+\.58\.com\/zufang\/(\d{13,16})x\.shtml$/.exec(url);
    if (wb) {
      const id = wb[1];
      assert.equal(wubaLink(code, { id }), url, "58 同城城市或编号不符");
      const city = [...BUILTIN_CITY_CODES].find(([, k]) => k === code)[0];
      const page = readPage(code + "-wuba-" + id + ".txt").replace(/\r/g, "").trim();
      const title = page.split("\n", 1)[0];
      const info = wubaOffer({ title, text: page, at, url }, code, city, wubaCity(code));
      assert.ok(info && info.amount === row.price && info.name === name && info.district === district &&
        info.zone === plate && wubaListing(info, code), name + " 的 58 同城整租信息与清单不符");
      const file = `wuba/${code}.json`;
      if (!out.has(file)) out.set(file, []);
      out.get(file).push(info);
      continue;
    }
    if (/^https:\/\/[a-z]+\.zu\.anjuke\.com\/g?fangyuan\/\d+$/.test(url)) {
      const id = url.split("/").pop();
      const city = [...BUILTIN_CITY_CODES].find(([, k]) => k === code)[0];
      const info = anjukeOffer(readPage(code + "-anjuke-" + id + ".html"), row, city);
      const shared = row.kind === "room";
      assert.ok(field(plate) && info && info.amount === row.price &&
        (shared ? info.date === row.date && info.area === row.area && info.rooms === row.rooms &&
          info.room === row.room && portalRoom(info, code) : anjukeListing(info, code)),
      name + " 的安居客房屋编码、位置、更新时间或" + (shared ? "合租" : "整租") + "数据不符");
      const file = (shared ? "colease/" : "anjuke/") + code + ".json";
      if (!out.has(file)) out.set(file, []);
      out.get(file).push(info);
      continue;
    }
    const house = xfl.exec(url), apartment = stay.exec(url);
    if (house) {
      const [, href, prefix, id] = house;
      assert.ok(listingCode(code) === prefix && field(plate), "城市或板块信息与页面不符");
      const record = { url: href, name, d: district, plate };
      if (!records.has(prefix)) records.set(prefix, []);
      records.get(prefix).push(record);
      for (const details of [row.sales, row.leases]) {
        assert.ok(details === undefined || (Array.isArray(details) && !row.directoryOnly), "挂牌清单格式不符");
      }
      // Keep the other entries of the same directory for homonym checks.
      if (row.directoryOnly === true) continue;
      const info = offerPage(readPage(prefix + "-" + id + ".html"), record, prefix);
      assert.ok(!info.review, name + " 房源卡片格式发生变化，请核对");
      if (!info.sale.length && !info.rent.length) empty++;
      for (const [kind, details, cards, readProof] of [
        ["sale", row.sales, info.sale, saleProof], ["lease", row.leases, info.rent, rentProof],
      ]) {
        for (const record of details || []) {
          const t = cards.find(t => t.id === record.id);
          assert.ok(t, name + " 挂牌不在原始小区卡片中");
          const dir = kind === "sale" ? "proof" : "lease";
          const key = `xfl/${prefix}/${dir}/${t.id}.json`;
          assert.ok(!out.has(key), "重复挂牌详情");
          assert.ok(Math.abs(Date.parse(observedDate(record.at)) - Date.parse(observedDate(at))) <= 7 * 86400000,
            "挂牌详情和小区页面复核间隔过长");
          const doc = readProof(readPage(`${prefix}-${kind}-${t.id}.html`), name, t);
          assert.ok(doc, name + " 挂牌日期或房源详情不符");
          out.set(key, { code, community: id, observed: record.at, ...doc });
        }
      }
      out.set(`xfl/${prefix}/audit/${id}.json`, { ...info, observed: at });
    } else {
      assert.ok(apartment && apartment[1] === code, "仅接受匹配城市的公开房源页");
      const id = apartment[2];
      const info = apartmentOffer(readPage(code + "-" + id + ".html"), url);
      assert.ok(info && info.name === name && info.price === row.price, name + " 的房源、名称或月租不符");
      out.set(`stay/${code}-facts/${id}.json`, { ...info, region: district, at, url });
    }
  }
  for (const [code, list] of records) out.set("xfl/" + code + "/review-list.json", { records: list });
  if (agency.length) {
    const { approved, held, areaReview } = reviewAgencySales(agency, prices || listedDistricts());
    if (held.size) out.set("review/agency-held.json", [...held].sort());
    for (const code of new Set(areaReview.map(p => p.code))) {
      const pages = areaReview.filter(p => p.code === code);
      agencyRecords(pages, code, new Set(), new Map(), true);
      out.set("review/agency-area/" + code + ".json", pages);
    }
    for (const code of new Set(approved.map(p => p.code))) {
      const pages = approved.filter(p => p.code === code);
      agencyRecords(pages, code);
      out.set("agency/" + code + ".json", pages);
    }
  }
  return { out, empty };
}

function review(source, destination) {
  const dir = fs.realpathSync(source);
  const local = name => {
    const file = fs.realpathSync(path.join(dir, name));
    const stat = fs.statSync(file);
    assert.ok(path.dirname(file) === dir && stat.isFile() && stat.size <= 32 * 1024 ** 2, "核对文件不在本地目录或过大");
    return fs.readFileSync(file, "utf8");
  };
  const { out, empty } = reviewPages(JSON.parse(local("pages.json")), local);
  const dest = path.resolve(destination);
  if (fs.existsSync(dest)) assert.equal(fs.readdirSync(dest).length, 0, "请在新的隔离目录核对，避免混合多次观察");
  for (const [filename, doc] of out) {
    const file = path.join(dest, filename);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(doc) + "\n", { flag: "wx" });
  }
  console.log(`生成 ${out.size} 个核对文件，${empty} 个小区无可用在售或整租卡片。`);
}

if (require.main === module) {
  const [source, destination] = process.argv.slice(2);
  if (!source || !destination) throw Error("用法 node scripts/review-home-pages.js 页面目录 空的核对目录");
  review(source, destination);
}

module.exports = { reviewPages, review };
