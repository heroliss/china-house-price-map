// This separate series does not feed map fills, mortgage calculations or estimates.
const localAreas = ["东莞市", "莞城", "东城", "万江", "南城", "松山湖", "滨海湾",
  ..."高埗 石碣 石龙 茶山 东坑 黄江 寮步 大岭山 大朗 虎门 长安 沙田 厚街 中堂 望牛墩 麻涌 道滘 洪梅 清溪 樟木头 凤岗 塘厦 谢岗 常平 桥头 横沥 石排 企石".split(" ")];

function localReportArea(name) {
  if (name === "松山湖园区") return "松山湖";
  const key = String(name).replace(/街道$|镇$/, "");
  return localAreas.includes(key) ? key : null;
}

function validLocalReports(doc) {
  const validGroup = data => {
    if (!Array.isArray(data) || data.length !== 3) return false;
    if (data.every(x => x === null)) return true;
    const [n, area, price] = data;
    return Number.isSafeInteger(n) && n >= 0 && n <= 50000 && Number.isFinite(area) && area >= 0 && area <= 1500 &&
      (n || area === 0) && (price === null || (n > 0 && Number.isSafeInteger(price) && price >= 500 && price <= 500000));
  };
  const { dg, zh } = doc || {};
  if (doc?.version !== 1 || !Number.isFinite(Date.parse(dg?.at)) || !Number.isFinite(Date.parse(zh?.at)) ||
      !/^20\d\d$/.test(zh.year) || !/^https:\/\/zjj\.zhuhai\.gov\.cn\/zjj\/hygl\/fdcscgl\/content\/post_\d+\.html$/.test(zh.url) ||
      !["珠海市", "香洲区", "金湾区", "斗门区", "高新区"].every(k =>
        Number.isFinite(zh.rates?.[k]) && zh.rates[k] > 1 && zh.rates[k] < 500) ||
      !Array.isArray(dg.months) || dg.months.length !== 12 || dg.months.at(-1)?.period !== dg.end) return false;
  let prev = null;
  return dg.months.every(m => {
    const post = /^https:\/\/zjj\.dg\.gov\.cn\/zjj\/ztzl\/fdckf\/kcxx\/content\/post_(\d+)\.html$/.exec(m?.url);
    const sheet = /^https:\/\/zjj\.dg\.gov\.cn\/attachment\/(?:\d+\/){3}(\d+)\.xlsx$/.exec(m?.xlsx);
    if (!post || post[1] !== sheet?.[1] || !/^20\d\d-(0[1-9]|1[012])$/.test(m.period) ||
        !Array.isArray(m.special) || !m.special.every(t => localAreas.includes(t)) ||
        !m.rows || Object.keys(m.rows).length !== localAreas.length) return false;
    const month = Number(m.period.slice(0, 4)) * 12 + Number(m.period.slice(5));
    if (prev !== null && month !== prev + 1) return false;
    prev = month;
    if (!localAreas.every(a => Array.isArray(m.rows[a]) && m.rows[a].length === 3 && m.rows[a].every(validGroup))) return false;
    return m.rows.东莞市.every(([count, area, price], i) => {
      const groups = localAreas.slice(1).map(a => m.rows[a][i]);
      return price > 0 && count === groups.reduce((n, r) => n + (r[0] ?? 0), 0) &&
        Math.abs(area - groups.reduce((s, r) => s + (r[1] ?? 0), 0)) < .175001;
    });
  });
}

// The 2022 rental map reports Dapeng separately from Longgang. Keep that
// reporting split independent of both current boundaries and parcel prices.
const szRentalZones = {
  福田区: "南园 园岭 福田 沙头 香蜜湖 梅林 莲花 华富 华强北 福保",
  罗湖区: "桂园 黄贝 东门 翠竹 南湖 笋岗 东湖 莲塘 东晓 清水河",
  南山区: "南头 南山 沙河 蛇口 招商 粤海 桃源 西丽",
  盐田区: "梅沙 盐田 沙头角 海山",
  宝安区: "新安 西乡 福永 沙井 松岗 石岩 航城 福海 新桥 燕罗",
  龙岗区: "横岗 布吉 平湖 坪地 龙岗 龙城 坂田 南湾 吉华 园山 宝龙",
  龙华区: "龙华 大浪 民治 观澜 观湖 福城",
  坪山区: "坪山 坑梓 马峦 碧岭 石井 龙田",
  光明区: "公明 光明 新湖 凤凰 玉塘 马田",
  大鹏区: "葵涌 大鹏 南澳",
};
function validShenzhenRents(doc) {
  const valid = row => Array.isArray(row) && row.length === 3 && row.some(n => n > 0) &&
    row.every(n => n === null || (Number.isInteger(n) && n > 0 && n <= 500));
  return doc?.year === 2022 && doc.source === "https://zjj.sz.gov.cn/fwzljgcx/vue/index" &&
    doc.areas && Object.keys(doc.areas).length === 10 && Object.entries(szRentalZones).every(([district, names]) => {
      const area = doc.areas[district];
      const streets = names.split(" ");
      return valid(area?.rates) && area.streets && Object.keys(area.streets).length === streets.length &&
        streets.every(s => valid(area.streets[s + "街道"]));
    });
}

// Match the published administrative level exactly. A city report cannot
// fill in a missing district or substitute for a listing at a particular home.
function rentReportFor(reports, r) {
  if (!r || !reports?.cities) return null;
  const local = Boolean(r.sk || (r.isDetail && r.dataLevel !== "city"));
  const city = String(local ? r.sk?.split("|")[0] || r.city : r.name).replace(/市$/, "");
  if (!Object.hasOwn(reports.cities, city)) return null;
  const { slug, period, unit, areas } = reports.cities[city];
  const label = local ? r.name : city + "市";
  if (!label) return null;
  const key = local && city === "东莞" ? label.replace(/街道$/, "区") : label;
  const value = local ? areas[key] : unit;
  if (!Number.isFinite(value) || value <= 0) return null;
  return { value, label, key, period, checked: reports.cities[city].checked || reports.checked, cityUnit: local ? unit : null,
    url: `https://www.creprice.cn/report/${slug}/${period}.html` };
}

// Stay within the same district and a recent published quarter. Use the
// snapshot's check date and the displayed price month, even on an offline map.
function districtRentAnchor(reports, r) {
  if (!r?.sk || !(r.price > 0 && r.rentYield > 0) || r.stat?.lease) return null;
  const ref = rentReportFor(reports, r);
  if (!ref || !ref.cityUnit) return null;
  const month = s => /^20\d\d-(?:0[1-9]|1[012])$/.test(s) ? Number(s.slice(0, 4)) * 12 + Number(s.slice(-2)) : NaN;
  const stamp = month(reports.checked?.slice(0, 7));
  const period = month(ref.period);
  const priceMonth = month(r.period);
  if (!(stamp >= period && stamp - period <= 3) || (Number.isFinite(priceMonth) && Math.abs(priceMonth - period) > 3)) return null;
  return ref.value;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { rentReportFor, districtRentAnchor, localReportArea, validLocalReports, validShenzhenRents, szRentalZones };
}
