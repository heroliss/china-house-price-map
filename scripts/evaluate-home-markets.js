#!/usr/bin/env node
// Leave out the entire named home, including all its polygons and any quote
// for it in the original rankings. See docs/DATA.md for the scope of each run.
const fs = require("node:fs");
const path = require("node:path");
const Market = require("../src/market_math");
const { districtRentAnchor } = require("../src/municipal_math");
const rentReports = require("../data/area_rents.json");
const { normalizeCommName } = require("../src/community_math");
const { wgs84ToGcj02Coord } = require("../src/xiaoqu_parser");
const { estimatePrice, quantile } = require("../src/atlas_math");
const { prepareEstimates } = require("./evaluate-estimates");

function summary(values) {
  if (!values.length) return null;
  values.sort((a, b) => a - b);
  const pct = fraction => Math.round(quantile(values, fraction) * 1000) / 10;
  return { count: values.length, medianAbsolutePct: pct(.5), p90AbsolutePct: pct(.9) };
}

function districtSamples(codes, projection, directory = path.join(__dirname, "../data/home-markets")) {
  const districts = new Map();
  for (const code of codes) {
    const file = path.join(directory, code + ".json");
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    for (const home of data.homes) {
      const sample = Market.neighborhoodSample(home);
      if (!home.center || (!sample && !Market.hasDates(home.rent))) continue;
      const [lon, lat] = wgs84ToGcj02Coord(home.center[0] / 1e5, home.center[1] / 1e5);
      const [x, y] = projection.project([lon, lat]);
      const point = { ...sample, code, home, norm: normalizeCommName(home.name), x, y, lat };
      if (!districts.has(home.sk)) districts.set(home.sk, []);
      districts.get(home.sk).push(point);
    }
  }
  return districts;
}

function peersOnly(target, km, gap) {
  return p => p.norm !== target.norm && (!gap ||
    Math.hypot(p.x - target.x, p.y - target.y) * km >= gap);
}

function evaluateMarkets({ context = prepareEstimates(), codes = Market.codes, directory } = {}) {
  const { projection, districts, makeBoards, regions } = context;
  const anchors = districtSamples(codes, projection, directory);
  const groups = [new Map(), new Map()];
  const paired = [];
  function record(table, key, expected, before, after) {
    if (!table.has(key)) table.set(key, { before: [], after: [] });
    const bucket = table.get(key);
    bucket.before.push(Math.abs(before / expected - 1));
    bucket.after.push(Math.abs(after / expected - 1));
  }

  for (const r of regions) {
    const homes = anchors.get(r.sk);
    if (r.underlaySeal || !r.price || !homes) continue;
    const districtRent = districtRentAnchor(rentReports, r);
    const known = districts.get(r.sk) || [];
    const boardsFor = makeBoards(r);
    for (const h of homes) {
      const km = 111.32 * Math.cos(h.lat * Math.PI / 180) / projection.scale;
      // Avoid evaluating a fallback that the map blocks for this kind of parcel.
      if (h.home.program || h.home.village || h.home.usage || Market.noEstimate(h.home.name)) continue;
      const { ask } = h.home;
      const deal = h.home[Market.dealKey(h.home)];
      if (!(deal?.count >= 3 || ask?.count >= 3 || h.rent || Market.hasDates(h.home.rent))) continue;
      if (deal?.count >= 3 && ask?.count >= 3) paired.push(ask.value / deal.value);
      for (const [i, gap] of [0, .75].entries()) {
        const table = groups[i];
        const valid = peersOnly(h, km, gap);
        const old = known.filter(valid);
        const local = homes.filter(valid);
        const boards = boardsFor(old).filter(valid);
        const price = samples => {
          const ev = {};
          const p = estimatePrice(r.price, h, samples, km, boards, ev);
          return ev.samples || ev.boards ? p : r.price;
        };
        const before = price(old);
        const projectedSale = Market.estimateSale(r.price, h, Market.splitEvidence(old, local), km, boards, estimatePrice);
        const after = projectedSale.price;
        if (deal?.count >= 3) record(table, "deal", deal.value, before, after);
        if (ask?.count >= 3) {
          // Compare both the map's default and the separately shown asking estimate.
          record(table, "askPrimary", ask.value, before, after);
          record(table, "ask", ask.value, before, projectedSale.listing?.price || after);
        }
        const dated = Market.hasDates(h.home.rent);
        if (!(h.rent || dated) || !(r.rentYield > 0)) continue;
        // The observed rent of this home is absent in both trials. In one
        // trial its own sale price may be known. In the other it is hidden.
        const platform = known.find(a => a.norm === h.norm)?.p;
        const use = Market.choose(h.home, platform);
        const own = use === "platform" ? platform : h.home[use]?.value;
        for (const [key, basis] of [["rent", own], ["rentWithoutSale", null]]) {
          const prior = (basis || before) * r.rentYield / 1200;
          const anchor = basis || projectedSale.basis !== "district" ? districtRent : null;
          const projected = Market.estimateRent(basis || after, r.rentYield, h, local, km, h.norm, anchor, !basis);
          const current = projected?.value || (basis || after) * r.rentYield / 1200;
          if (h.rent) record(table, key, h.rent, prior, current);
          if (dated) record(table, key + "Dated", h.home.rent.value, prior, current);
        }
      }
    }
  }
  const format = group => Object.fromEntries([...group].map(([key, v]) =>
    [key, { baseline: summary(v.before), current: summary(v.after) }]));
  return { districts: anchors.size, oneHome: format(groups[0]), within750m: format(groups[1]),
    askingToDeal: { count: paired.length, median: paired.length ?
      Math.round(quantile(paired.sort((a, b) => a - b), .5) * 1000) / 1000 : null } };
}

function marketReport(report) {
  const rows = [["deal", "成交或签约"], ["askPrimary", "挂牌 · 地图主价"], ["ask", "挂牌 · 优先挂牌估算"], ["rent", "整租单价"], ["rentWithoutSale", "同时缺租售价"]]
    .flatMap(([key, label]) => {
      const value = report.oneHome[key]?.current;
      if (!value) return [];
      return [`<tr><th scope="row">${label}<small>${value.count.toLocaleString("zh-CN")} 个</small></th>
        <td>${value.medianAbsolutePct}%</td><td>${report.within750m[key].current.medianAbsolutePct}%</td></tr>`];
    });
  if (!rows.length) return "";
  const recent = report.oneHome.rentDated?.current;
  const sample = recent ? `<p>单看房源标有日期的整租（含不足 3 条的小区），${recent.count} 个小区的单价误差中位数为 ${recent.medianAbsolutePct}%，同时隐藏 750 米内样本后为 ${report.within750m.rentDated.current.medianAbsolutePct}%。这部分房源偏向中高端。</p>` : "";
  return `<p><b>有多条样本的小区</b> 按来源分别验证，限同一小区至少 3 条记录。右栏还移除 750 米内其他小区和板块参考点。</p>
    <table><thead><tr><th scope="col">核对目标</th><th scope="col">隐藏本小区</th><th scope="col">隐藏周边</th></tr></thead>
    <tbody>${rows.join("")}</tbody></table>
    <p>均为绝对百分比误差中位数。若成交与挂牌都能独立估算，地图以成交估算为主，详情另列挂牌估算。整租按每平方米挂牌月租验证，含未标发布日期的报价。第一组租金可参考本小区已知售价，第二组同时隐藏售价。保留区县均价和公开板块统计。</p>${sample}`;
}

if (require.main === module) {
  const codes = process.argv.slice(2);
  if (codes.some(c => !Market.codes.includes(c))) throw Error("不支持的城市");
  console.log(JSON.stringify(evaluateMarkets({ codes: codes.length ? codes : Market.codes }), null, 2));
}
module.exports = { evaluateMarkets, marketReport, peersOnly, districtSamples };
