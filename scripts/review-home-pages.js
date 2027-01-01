#!/usr/bin/env node
// Convert a reviewed local directory to numeric observations. No network,
// hidden API, page source, contact information or photos in the output.
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { BUILTIN_CITY_CODES } = require("./lib/cities");
const { agencySource, agencyPage, reviewAgencySales } = require("./lib/agency-pages");
const { agencyRecords } = require("./lib/agency-records");
const { contractBlocks } = require("./lib/portal-contracts");
const { fangDesktopPage, fangMobilePage, signedPage, contractPage, offerPage, apartmentOffer, anjukeOffer, celineOffers, saleProof } = require("./lib/home-offers");
const { observedDate, fangListing, anjukeListing } = require("./lib/home-samples");
const { listingCode } = require("../src/market_math");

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
  const agency = [];
  let empty = 0;
  for (const row of rows) {
    const { url, code, name, district, plate, at } = row;
    assert.ok(validCodes.has(code) && typeof url === "string", "未知房源城市或链接");
    observedDate(at);
    const desktop = row.kind === "esf" && /^https:\/\/[a-z]+\.esf\.fang\.com\/chushou\/[38]_\d{8,12}\.htm$/.test(url);
    const reference = desktop ? url + "#ask" : url;
    assert.ok(!seen.has(reference), "重复的页面编号");
    seen.add(reference);
    if (url === "https://www.shenzhenhome.com/zh/listings/" && code === "sz") {
      out.set("celine.json", { at, rows: celineOffers(readPage("celine.html")) });
      continue;
    }
    if (/^https:\/\/[a-z]+\.5i5j\.com\//.test(url)) {
      const source = agencySource(row);
      agency.push(agencyPage(readPage(source.file), source));
      continue;
    }
    assert.ok(field(name) && field(district), "行政区或小区名称无效");
    const mobile = /^https:\/\/m\.fang\.com\/(esf|zf)\/([a-z]+)\/([38]_\d{8,12})\.html$/.exec(url);
    if (mobile || desktop) {
      const city = [...BUILTIN_CITY_CODES].find(([, k]) => k === code)[0];
      const info = desktop ?
        fangDesktopPage(readPage(`${code}-contracts-${path.basename(url, ".htm")}.html`), row, city) :
        fangMobilePage(readPage(`${code}-${mobile[1]}-${mobile[3]}.html`), row, city);
      assert.ok(field(plate) && info && info.amount === row.price && info.area === row.area &&
        info.rooms === row.rooms && info.date === row.date && fangListing(info, code),
      name + " 的房天下房源、用途、日期或报价不符");
      const file = `fang/${code}.json`;
      if (!out.has(file)) out.set(file, []);
      out.get(file).push(info);
      continue;
    }
    const signed = /^https:\/\/m\.fang\.com\/chengjiao\/[a-z]+\/EX_\d{6,12}\.html$/.test(url);
    if (signed || /^https:\/\/[a-z]+\.esf\.fang\.com\/chushou\/(?:3|8|16)_\d{6,12}\.htm$/.test(url)) {
      const id = path.basename(url, signed ? ".html" : ".htm");
      const city = [...BUILTIN_CITY_CODES].find(([, k]) => k === code)[0];
      const info = (signed ? signedPage : contractPage)(readPage(code + "-contracts-" + id + ".html"), row, city);
      if (signed) {
        const q = info?.prices[0];
        assert.ok(q && q.unit === row.price && q.area === row.area && q.date === row.date && q.rooms === row.rooms,
          name + " 的单笔签约明细无法核对");
      }
      assert.ok(field(plate) && info && info.prices.length === row.count &&
        contractBlocks([info], code).size === 1, name + " 的签约页面、房型、日期或笔数不符");
      const file = `contracts/${code}.json`;
      if (!out.has(file)) out.set(file, []);
      out.get(file).push(info);
      continue;
    }
    if (/^https:\/\/[a-z]+\.zu\.anjuke\.com\/g?fangyuan\/\d+$/.test(url)) {
      const id = url.split("/").pop();
      const city = [...BUILTIN_CITY_CODES].find(([, k]) => k === code)[0];
      const info = anjukeOffer(readPage(code + "-anjuke-" + id + ".html"), row, city);
      assert.ok(field(plate) && info && info.amount === row.price && anjukeListing(info, code),
        name + " 的安居客房屋编码、位置、更新时间或整租数据不符");
      const file = `anjuke/${code}.json`;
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
      assert.ok(row.sales === undefined || (Array.isArray(row.sales) && !row.directoryOnly), "挂牌清单格式不符");
      // Keep the other entries of the same directory for homonym checks.
      if (row.directoryOnly === true) continue;
      const info = offerPage(readPage(prefix + "-" + id + ".html"), record, prefix);
      assert.ok(!info.review, name + " 房源卡片格式发生变化，请核对");
      if (!info.sale.length && !info.rent.length) empty++;
      for (const record of row.sales || []) {
        const t = info.sale.find(t => t.id === record.id);
        assert.ok(t, name + " 挂牌不在原始小区卡片中");
        const key = `xfl/${prefix}/proof/${t.id}.json`;
        assert.ok(!out.has(key), "重复挂牌详情");
        assert.ok(Math.abs(Date.parse(observedDate(record.at)) - Date.parse(observedDate(at))) <= 7 * 86400000,
          "挂牌详情和小区页面复核间隔过长");
        const doc = saleProof(readPage(prefix + "-sale-" + t.id + ".html"), name, t);
        assert.ok(doc, name + " 挂牌日期或在售详情不符");
        out.set(key, { code, community: id, observed: record.at, ...doc });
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
    const { approved, held } = reviewAgencySales(agency, prices || listedDistricts());
    if (held.size) out.set("review/agency-held.json", [...held].sort());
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
