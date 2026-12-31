// The raw prices in this file are from separate statistical series. Keep the
// parent geography, unit, time window and conversion inputs with every figure.
const assert = require("node:assert/strict");
const data = require("../../data/china_public_markets.json");
const hkNames = {
  港岛: ["中西区", "湾仔区", "东区", "南区"],
  九龙: ["油尖旺区", "深水埗区", "九龙城区", "黄大仙区", "观塘区"],
  新界: ["荃湾区", "屯门区", "元朗区", "北区", "大埔区", "西贡区", "沙田区", "葵青区", "离岛区"],
};
const moNames = {
  澳门半岛: ["花地玛堂区", "花王堂区", "望德堂区", "大堂区", "风顺堂区"],
  氹仔: ["嘉模堂区"], 路环: ["圣方济各堂区"],
};
const price = n => Number.isFinite(n) && n >= 2000 && n <= 3000000;
const period = /^20\d{2}-(?:0[1-9]|1[0-2])$/;

function validatePublicMarkets(snapshot) {
  assert.equal(snapshot.version, 1);
  const { hk, mo, tw } = snapshot;
  validateHistory(hk, mo);
  for (const src of [hk, mo, tw]) {
    assert.ok(period.test(src.period) && Number.isFinite(Date.parse(src.at)) && src.period <= src.at.slice(0, 7));
    assert.ok(src.fx.hkdPerCny > .5 && src.fx.hkdPerCny < 2 && src.fx.hkdPerTwd > .08 && src.fx.hkdPerTwd < .6);
  }
  for (const area of Object.keys(hkNames)) {
    const [cost, rent] = hk.zones[area];
    assert.ok(price(cost) && rent >= 50 && rent <= 1500);
    assert.equal(hk.bySize[area].length, 5);
    assert.deepEqual(hk.bySize[area][1], hk.zones[area]);
    for (const [sale, lease] of hk.bySize[area]) {
      assert.ok(sale === null || (price(sale) && Number.isSafeInteger(sale)));
      assert.ok(lease === null || (Number.isSafeInteger(lease) && lease >= 50 && lease <= 2000));
    }
  }
  assert.ok(/^https:\/\/www\.gov\.mo\/zh-hant\/news\/\d+\/$/.test(mo.url));
  assert.ok(price(mo.price) && (Object.keys(moNames).every(k => price(mo.zones[k])) ||
    (mo.period.endsWith("-12") && !Object.keys(mo.zones).length)));
  for (const q of [mo.lease, tw.leases]) {
    assert.ok(Number.isFinite(Date.parse(q.at)) && q.period <= q.at.slice(0, 7), "租金采集时间无效");
    assert.ok(period.test(q.period) && q.fx.hkdPerCny > .5 && q.fx.hkdPerCny < 2 &&
      q.fx.hkdPerTwd > .08 && q.fx.hkdPerTwd < .6, "租金资料期间或折算率异常");
  }
  const lease = tw.leases;
  assert.ok(mo.lease.raw >= 30 && mo.lease.raw <= 1000 && mo.lease.period <= mo.lease.at.slice(0, 7) &&
    /^https:\/\/www\.gov\.mo\/zh-hant\/news\/\d+\/$/.test(mo.lease.url));
  assert.ok(period.test(lease.start) && lease.start < lease.period && lease.period < lease.release.slice(0, 7) &&
    lease.release <= tw.release && lease.minTown >= 12 && lease.all[1] >= 500 && Object.keys(lease.cities).length >= 6);
  for (const [p, n] of [lease.all, ...Object.values(lease.towns), ...Object.values(lease.cities)]) {
    assert.ok(p >= 20 && p <= 3000 && Number.isSafeInteger(n) && n >= lease.minTown);
  }
  assert.ok(period.test(tw.start) && tw.start < tw.period && tw.release.slice(0, 7) > tw.period);
  assert.ok(tw.minTown >= 10 && Object.keys(tw.towns).length >= 80 && Object.keys(tw.cities).length >= 17);
  assert.equal(new Set(tw.batches).size, tw.batches.length);
  assert.ok(tw.batches.length >= 2 && tw.batches.length <= 12 &&
    tw.batches.every(name => /^(?:\d{2,3}S[1-4]|20\d{4}(?:01|11|21))$/.test(name)));
  assert.ok(tw.registeredFrom <= tw.start + "-01" && tw.registeredThrough < tw.release &&
    tw.registeredThrough.slice(0, 7) >= tw.period);
  assert.equal(tw.batches.at(-1), tw.release.replace(/-/g, ""));
  assert.ok(!tw.unmatched.length, "台湾乡镇匹配需要人工复核");
  for (const [p, n] of [tw.all, ...Object.values(tw.cities), ...Object.values(tw.towns)]) {
    assert.ok(price(p) && Number.isSafeInteger(n) && n >= tw.minTown);
  }
  assert.ok(Object.values(tw.cities).reduce((n, v) => n + v[1], 0) <= tw.all[1]);
}

function validateHistory(hk, mo) {
  const validPrice = p => Number.isSafeInteger(p) && p >= 10000 && p <= 1000000;
  const validRent = r => Number.isSafeInteger(r) && r >= 30 && r <= 2000;
  const validUrl = url => /^https:\/\/www\.gov\.mo\/zh-hant\/news\/\d+\/$/.test(url);
  assert.ok(hk.history?.length >= 12 && hk.history.length <= 13, "香港月度记录不足");
  let last = "";
  for (const row of hk.history) {
    assert.ok(period.test(row.period) && row.period > last && typeof row.provisional === "boolean", "香港月份异常");
    assert.equal(Object.keys(row.zones).length, 3);
    for (const area of Object.keys(hkNames)) {
      const [sale, rent] = row.zones[area];
      assert.ok(validPrice(sale) && validRent(rent), "香港价格或月租异常");
    }
    last = row.period;
  }
  assert.equal(last, hk.period);
  assert.deepEqual(hk.history.at(-1).zones, hk.zones);
  assert.ok(mo.history?.length >= 4 && mo.history.length <= 8, "澳门季度记录不足");
  last = "";
  for (const row of mo.history) {
    assert.ok(/^20\d\d-(03|06|09|12)$/.test(row.period) && row.period > last && (row.rent || row.price), "澳门统计季度异常");
    if (row.price != null || row.url) assert.ok(row.period <= mo.period && validPrice(row.price) && validUrl(row.url));
    if (row.rent != null || row.rentUrl) assert.ok(row.period <= mo.lease.period && validRent(row.rent) && validUrl(row.rentUrl));
    last = row.period;
  }
  const sale = mo.history.find(r => r.period === mo.period);
  const lease = mo.history.find(r => r.period === mo.lease.period);
  assert.deepEqual([sale?.price, sale?.url, lease?.rent, lease?.rentUrl], [mo.price, mo.url, mo.lease.raw, mo.lease.url]);
}

function getZone(zones, district) {
  return Object.keys(zones).find(key => zones[key].includes(district));
}

function publicRecord(province, city, district = "") {
  const key = { 香港: "hk", 澳门: "mo", 台湾: "tw" }[province];
  if (!key) return null;
  const s = data[key], { hkdPerCny, hkdPerTwd } = s.fx;
  let area, raw, source, quality, rentYield;
  let inherited = Boolean(district);
  const stat = { key, period: s.period };
  if (key === "hk") {
    const zone = getZone(hkNames, district);
    if (district && !zone) throw Error("香港分区未核实 " + district);
    const pair = zones => zone ? zones[zone] : [0, 1].map(i =>
      Object.values(zones).map(r => r[i]).sort((a, b) => a - b)[1]);
    const [value, rent] = pair(s.zones);
    stat.history = s.history.map(m => [m.period, ...pair(m.zones), m.provisional]);
    raw = value;
    area = zone || "香港三区中位数";
    source = "香港差饷物业估价署";
    quality = area + " · B 类私人住宅实用面积单价折算";
    rentYield = Number((rent * 1200 / raw).toFixed(2));
    const bySize = zone ? s.bySize[zone] : s.bySize.港岛.map((_, i) =>
      [0, 1].map(col => {
        const values = Object.values(s.bySize).map(group => group[i][col]);
        return values.every(Number.isFinite) ? values.sort((a, b) => a - b)[1] : null;
      }));
    Object.assign(stat, { rent, provisional: s.provisional, bySize });
  } else if (key === "mo") {
    const zone = Object.keys(s.zones).length ? getZone(moNames, district) : null;
    raw = zone ? s.zones[zone] : s.price;
    stat.lease = { at: s.lease.at, raw: s.lease.raw, area: "澳门整体", period: s.lease.period, url: s.lease.url,
      rate: Number((1 / 1.03 / s.lease.fx.hkdPerCny).toFixed(9)) };
    area = zone || "澳门整体";
    source = "澳门统计暨普查局";
    quality = area + " · 住宅实用面积平均成交单价折算";
    stat.url = s.url;
    stat.history = s.history.map(m => [m.period, m.price ?? null, m.rent ?? null, false, m.url ?? null, m.rentUrl ?? null]);
  } else {
    const lease = s.leases;
    const local = lease.towns[city + "|" + district];
    const countyLease = district && lease.cities[city];
    const [monthly, n] = local || countyLease || lease.all;
    stat.lease = { at: lease.at, raw: monthly, area: local ? city + district : countyLease ? city : "台湾整体样本",
      period: lease.period, start: lease.start, count: n, release: lease.release,
      rate: Number((lease.fx.hkdPerTwd / lease.fx.hkdPerCny).toFixed(9)) };
    const town = s.towns[city + "|" + district];
    const county = district && s.cities[city];
    const [value, count] = town || county || s.all;
    inherited = !!district && !town;
    area = town ? city + district : county ? city : "台湾 20 县市";
    raw = value;
    source = "台湾不动产实价登记公开数据";
    quality = area + " · 普通住宅样本单价中位数折算";
    Object.assign(stat, { count, start: s.start, release: s.release, registeredThrough: s.registeredThrough, minTown: s.minTown });
  }
  const rate = (key === "tw" ? hkdPerTwd : key === "mo" ? 1 / 1.03 : 1) / hkdPerCny;
  const amount = Math.round(raw * rate);
  Object.assign(stat, { raw, area, rate: Number(rate.toFixed(9)) });
  if (key === "hk") stat.lease = { at: s.at, area, raw: stat.rent, period: stat.period, rate: stat.rate };
  return {
    province, city, price: amount, resalePrice: amount, priceType: "resale", source, quality, stat,
    fetchedAt: s.at, rentYield, mom: "--%", hasEstimateRatio: false,
    dataLevel: !district ? "city" : inherited ? "city-inherited" : "district",
    inheritedCityAverage: inherited,
  };
}

function publicCities() {
  return [["香港", "香港"], ["澳门", "澳门"], ["台湾", "台湾省"]].map(k => publicRecord(...k));
}

function synchronizeMarkets(base) {
  for (const record of publicCities()) {
    const { province, city, price: p, source, quality, mom } = record;
    const old = base.cityData.find(c => c.province === province && c.city === city);
    const row = { slug: "", city, provinceSlug: "", province, price: p, mom, source, quality };
    if (old) base.cityData[base.cityData.indexOf(old)] = row;
    else base.cityData.push(row);
    base.cityRecords[province + "|" + city] = base.cityRecords[city] = record;
  }
  base.cityData.sort((a, b) => b.price - a.price);
  base.cityStats = base.cityData.map(r => [r.city, r.price, r.mom, r.province]);
  return base;
}

validatePublicMarkets(data);
module.exports = { validatePublicMarkets, publicRecord, publicCities, synchronizeMarkets };
