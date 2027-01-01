#!/usr/bin/env node
// Leave out each priced home, including its contribution to board coordinates.
// This tests agreement with the platform's own weekly rankings, not accuracy
// against sold properties or out-of-period forecasts.
const fs = require("node:fs");
const path = require("node:path");
const { PROVINCES, loadChinaFeatures } = require("../src/china_map_shared");
const { buildProjection } = require("../src/simple_map_core");
const { locateHomeCenters } = require("./lib/home-anchors");
const { parseSvgPathRings, pointInRings2D, placeKey, uniquePlace } = require("../src/map_geometry");
const { wgs84ToGcj02Coord } = require("../src/xiaoqu_parser");
const { homeAnchor } = require("../src/community_math");
const { estimatePrice, quantile } = require("../src/atlas_math");
const ROOT = path.resolve(__dirname, "..");
const read = file => JSON.parse(fs.readFileSync(path.join(ROOT, "data", file + ".json"), "utf8"));
const round = v => Math.round(v * 1000) / 10;

function prepareEstimates({ projection, market, located } = {}) {
  projection ||= buildProjection(loadChinaFeatures(ROOT), require("../generate_china_map").MAP_BOX);
  const project = coord => {
    const [x, y] = projection.project(coord);
    return { x, y };
  };
  const layers = PROVINCES.map(([, code]) => ({ file: "province-" + code + ".json" }));
  market ||= read("china_street_plates");
  const { groups } = located || locateHomeCenters(ROOT, projection, market, layers);
  const districts = new Map(), places = new Map();
  const metro = new Map(read("china_metro").cities.map(c => [c.c.replace(/市$/, ""), c.stations]));
  for (const [lon, lat, name] of read("osm/places").places) {
    const k = placeKey(name);
    if (!places.has(k)) places.set(k, []);
    places.get(k).push({ name, ...project(wgs84ToGcj02Coord(lon / 1e5, lat / 1e5)) });
  }
  const boardMap = new Map();
  for (const d of Object.values(market.platesByDistrict)) {
    if (d.ranking) boardMap.set(d.du, d.reference);
    for (const p of d.plates) boardMap.set(p.u, p);
  }
  for (const group of groups) {
    const { sk, entries, points, name } = group;
    if (entries.length !== 1) continue;
    const { slug, it, at } = entries[0];
    const anchor = homeAnchor(points, projection.scale);
    // The holdout compares contemporary rankings. Keep undated references
    // and legacy home details out of both training and validation samples.
    const ref = boardMap.get(slug);
    if (!anchor || !ref?.period || !at || at !== ref.at) continue;
    if (!districts.has(sk)) districts.set(sk, []);
    districts.get(sk).push({ ...anchor, norm: name, slug, p: it.p });
  }
  const makeBoards = r => {
    const geo = parseSvgPathRings(r.d);
    const inside = pt => pointInRings2D(pt.x, pt.y, geo.rings);
    const d = market.platesByDistrict[r.sk];
    if (!d) return () => [];
    const stations = metro.get(d.city) || [];
    const fixed = d.plates.map(p => {
      const name = placeKey(p.n);
      const group = places.get(name);
      if (name.length < 2) return null;
      return uniquePlace(group?.filter(t => t.name === p.n), inside) || uniquePlace(group, inside) ||
        uniquePlace(stations.filter(t => t.n.replace(/地铁站$/, "") === name).map(t => project(t.p)), inside);
    });
    return peers => {
      const boards = [];
      for (const [idx, board] of d.plates.entries()) {
        if (!board.period) continue;
        const point = fixed[idx] || homeAnchor(peers.filter(c => c.slug === board.u), projection.scale, true);
        if (point) boards.push({ x: point.x, y: point.y, p: board.p, slug: board.u });
      }
      return boards;
    };
  };
  const regions = PROVINCES.flatMap(([, code]) => read("layers/province-" + code).regions);
  return { projection, districts, market, makeBoards, regions };
}

function evaluateEstimates(options) {
  const { projection, districts, market, makeBoards, regions } = options?.context || prepareEstimates(options);
  const districtOnly = [], local = [], withSamples = [], withinGroup = [];
  const strictBase = [], strictLocal = [], strictAreas = new Set();
  const errors = (r, pred) => Math.abs(pred / r.p - 1);
  const stats = a => {
    if (!a.length) return null;
    a.sort((a, b) => a - b);
    return { count: a.length, medianAbsolutePct: round(quantile(a, .5)), p90AbsolutePct: round(quantile(a, .9)) };
  };
  for (const r of regions) {
    const homes = districts.get(r.sk);
    if (r.underlaySeal || !homes?.length || !r.price) continue;
    const d = market.platesByDistrict[r.sk];
    const boardsFor = makeBoards(r);
    for (const target of homes) {
      const peers = homes.filter(c => c !== target);
      const km = 111.32 * Math.cos(target.lat * Math.PI / 180) / projection.scale;
      const boards = boardsFor(peers);
      const ev = {};
      const estimate = estimatePrice(r.price, target, peers, km, boards, ev);
      const p = ev.samples || ev.boards ? estimate : r.price;
      // Stronger sensitivity check: remove all listings AND the price of
      // the target board. Price prior must come from another publisher.
      // A district-wide ranking may duplicate homes on board pages so has
      // no held-out board identity. Keep those targets in the first test.
      if (target.slug !== d.du && !r.inherited && !r.oldPeriod && r.source === "聚汇数据") {
        const outside = peers.filter(c => c.slug !== target.slug && c.slug !== d.du);
        const others = boards.filter(b => b.slug !== target.slug);
        const proof = {};
        const value = estimatePrice(r.price, target, outside, km, others, proof);
        strictAreas.add(target.slug);
        strictBase.push(errors(target, r.price));
        strictLocal.push(errors(target, proof.samples || proof.boards ? value : r.price));
      }
      districtOnly.push(errors(target, r.price));
      local.push(errors(target, p));
      if (ev.samples) {
        withSamples.push(errors(target, p));
        withinGroup.push(errors(target, r.price));
      }
    }
  }
  return { districts: districts.size, districtOnly: stats(districtOnly), local: stats(local),
    withoutTargetBoard: { boards: strictAreas.size, districtOnly: stats(strictBase), local: stats(strictLocal) },
    hasPeersWithin2km: { districtOnly: stats(withinGroup), local: stats(withSamples) } };
}

function estimateReport(report, marketHtml = "") {
  if (!report.local?.count || !report.withoutTargetBoard.local?.count) return "";
  const row = (label, data) => `<tr><th scope="row">${label}<small>${data.local.count.toLocaleString("zh-CN")} 个</small></th>
    <td>${data.districtOnly.medianAbsolutePct}%</td><td>${data.local.medianAbsolutePct}%</td></tr>`;
  return `<details id="estimateReport">
    <summary>小区估算有多准</summary>
    <p>逐一隐藏已知价格，再用其余样本估算。下表显示绝对百分比误差的中位数，越低越接近原值。</p>
    ${marketHtml}
    <p><b>原有榜单基准</b> 只用房天下小区榜单、板块价和区县参考价，单独检查原有估算方法。</p>
    <table><thead><tr><th scope="col">隐藏范围</th><th scope="col">只用区县价</th><th scope="col">结合周边</th></tr></thead>
      <tbody>${row("单个小区", report)}${row("整个板块", report.withoutTargetBoard)}</tbody></table>
    <p>第一组保留已发布的板块均价。第二组同时去掉本板块的均价、同板块小区和区县榜单样本，只选有其他平台近期区县价的区域。</p>
    <p>即使只隐藏单个小区，误差最大的一成也达到约 ${report.local.p90AbsolutePct}% 或更高。只核验了能定位且有报价的样本，无法据此判断缺数据区域或真实成交的误差。</p>
  </details>`;
}

if (require.main === module) console.log(JSON.stringify(evaluateEstimates(), null, 2));
module.exports = { prepareEstimates, evaluateEstimates, estimateReport };
