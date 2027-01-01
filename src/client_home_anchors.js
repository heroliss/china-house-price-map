// Price-free OSM centres are checked against the complete district geometry.
// The result is independent of viewport clipping and the visibility of labels.
let homeCenters = null, homeCentersLoading = null;
function ensureHomeCenters() {
  if (homeCenters) return Promise.resolve(homeCenters);
  if (homeCentersLoading) return homeCentersLoading;
  homeCentersLoading = loadAsset("data/osm/home-centers.json", data =>
    Array.isArray(data?.homes) && data.homes.length && (!osmIndex?.timestamp || osmIndex.timestamp === data.timestamp) &&
    data.homes.every(row => Array.isArray(row) && row.length === 4 && AtlasOsm.e5(row[0], row[1]) &&
      typeof row[2] === "string" && Number.isSafeInteger(row[3]) && row[3]))
    .then(data => {
      if (!data) return null;
      const map = new Map();
      for (const [x, y, original, id] of data.homes) {
        const name = reviewedHomeName(homeSections, original, id);
        const norm = normalizeCommName(name);
        if (!map.has(norm)) map.set(norm, []);
        const [lon, lat] = wgs84ToGcj02Coord(x / 1e5, y / 1e5);
        map.get(norm).push({ ...projectLonLat(lon, lat), lon, lat, name, id });
      }
      homeCenters = map;
      fangNormVersion++;
      invalidateStreetSeedsForVisible();
      scheduleMicroLayerRefresh(45);
      return map;
    }).finally(() => { homeCentersLoading = null; });
  return homeCentersLoading;
}

function inDistrict(geo, pt) {
  const { minX, maxX, minY, maxY } = geo.bbox;
  return pt.x >= minX && pt.x <= maxX && pt.y >= minY && pt.y <= maxY && pointInRings2D(pt.x, pt.y, geo.rings);
}

// undefined: no indexed geometry (live addition, old offline bundle, etc.)
// null: the same name resolves to incompatible locations, reject the match.
function districtHome(r, norm) {
  const list = homeCenters?.get(norm);
  if (!list?.length || !r?.sk) return undefined;
  const geo = getDistrictGeoCache(r);
  if (!geo) return undefined;
  const memo = r._homePoints ||= new Map();
  if (!memo.has(norm)) {
    const points = list.filter(p => inDistrict(geo, p));
    memo.set(norm, points.length ? homeAnchor(points, projection.scale) : undefined);
  }
  return memo.get(norm);
}

function districtAnchors(r) {
  const cached = r._sampleAnchors;
  if (cached?.version === fangNormVersion) return cached;
  const result = { version: fangNormVersion, samples: [], plates: new Map() };
  const dp = streetPlatesCache?.platesByDistrict?.[r.sk];
  const geo = getDistrictGeoCache(r);
  if (!geo || !dp || dp.cityScope) return result;
  const names = fangNormByCity.get(dp.code);
  const seen = new Set();
  for (const slug of [dp.du, ...dp.plates.map(p => p.u)]) {
    const items = plateCommunitiesMemory.get(slug)?.items || [];
    for (const item of items) {
      if (item.isXf || seen.has(item.id) || HomeMarket.villaName(item.n)) continue;
      const norm = item._norm || normalizeCommName(item.n);
      const match = verifiedNameMatch(names?.get(norm), r.sk);
      if (!match || match.item.id !== item.id || match.sk !== r.sk) continue;
      const d = knownDetail(item);
      let point = districtHome(r, norm);
      if (point && specialHomeIds.has(point.id)) continue;
      if (d?.lng && d?.lat) {
        const actual = { ...projectLonLat(d.lng, d.lat), lon: d.lng, lat: d.lat };
        if (!inDistrict(geo, actual)) continue;
        point = actual;
      }
      if (!point) continue;
      const anchor = { ...point, norm, p: item.p };
      seen.add(item.id);
      result.samples.push(anchor);
      if (!result.plates.has(slug)) result.plates.set(slug, []);
      result.plates.get(slug).push(anchor);
    }
  }
  r._sampleAnchors = result;
  return result;
}

// Keep the original plate geometry, replacing duplicate price anchors only
// for interpolation. The complete district, not the current viewport, is
// used so a pan cannot change the set of peers for a given home.
function districtPriceEvidence(r, estimates) {
  if (estimates.has(r)) return estimates.get(r);
  const boards = [];
  const info = getDistrictSubItems(r);
  if (info && !info.isOfficialOnly) {
    const cells = computeStreetSeedsForDistrict(r, info);
    cells?.forEach((cell, idx) => {
      if (cell?.isReal && info.items[idx]?.period) boards.push({ x: cell.x, y: cell.y, p: info.items[idx].p });
    });
  }
  const extras = comparableByDistrict.get(r.sk) || [];
  const known = districtAnchors(r).samples;
  const result = { boards, ...HomeMarket.splitEvidence(known, extras) };
  estimates.set(r, result);
  return result;
}

function estimateMicroCompoundPrice(cPt, r, latitude, estimates, name) {
  if (!r?.price) return null;
  const peers = districtPriceEvidence(r, estimates);
  const km = 111.32 * Math.cos(latitude * Math.PI / 180) / projection.scale;
  return HomeMarket.estimateSale(r.price, { x: cPt.x, y: cPt.y, norm: normalizeCommName(name) }, peers, km, peers.boards, AtlasMath.estimatePrice);
}

const rentAnchorByDistrict = new WeakMap();
function withRentEstimate(comp, market, r, price, hint, regional, estimatedSale) {
  if (market?.usage || !price) return market;
  if (HomeMarket.villaHome(market, comp.name) || specialHomeIds.has(comp.osmId)) {
    return { ...market, noRentEstimate: true };
  }
  if (!r?.sk || market?.rent) return market;
  const peers = comparableByDistrict.get(r.sk);
  if (!rentAnchorByDistrict.has(r)) rentAnchorByDistrict.set(r, districtRentAnchor(monthlyRentReports, r));
  const districtRent = !hint && !regional && !market?.program && !market?.village &&
    !HomeMarket.noEstimate(comp.name) ? rentAnchorByDistrict.get(r) : null;
  if (!peers?.length && !districtRent) return market;
  const rate = hint || effectiveRentYield(r);
  const prev = comp._leaseModel;
  if (prev && prev.peers === peers && prev.price === price && prev.rate === rate && prev.districtRent === districtRent &&
      prev.estimatedSale === estimatedSale && prev.market === market) return prev.result;
  const km = 111.32 * Math.cos(comp.center[1] * Math.PI / 180) / projection.scale;
  const rentEstimate = HomeMarket.estimateRent(price, rate, comp._cPt, peers, km, normalizeCommName(comp.name), districtRent, estimatedSale);
  // This derived figure must never live in the market cache, count as a
  // listing or participate in estimating another home.
  const result = rentEstimate ? { ...market, rentEstimate } : market;
  comp._leaseModel = { market, peers, price, rate, districtRent, estimatedSale, result };
  return result;
}

function parcelBasis(c) {
  if (HomeMarket.isDeal(c?.priceSource) && c.market?.quarterKey === HomeMarket.saleQuarter.key) {
    return [HomeMarket.saleQuarter.label, HomeMarket.saleAreas[c.market.saleBand], "成交样本"].filter(Boolean).join(" ");
  }
  if (c?.priceSource === "ask" && HomeMarket.saleAreas[c.market?.saleBand]) {
    return HomeMarket.saleAreas[c.market.saleBand] + " 在售挂牌";
  }
  if (HomeMarket.isDeal(c?.priceSource) && HomeMarket.saleAreas[c.market?.saleBand]) {
    return HomeMarket.saleAreas[c.market.saleBand] + " 成交样本";
  }
  if (c?.priceSource === "deal") return "成交样本";
  if (c?.priceSource === "contract") return "平台签约样本";
  if (c?.priceSource === "ijSale") return "我爱我家成交样本";
  if (c?.priceSource === "centanet") return "中原成交样本";
  if (c?.priceSource === "ask") return "在售挂牌";
  if (c?.priceSource === "trend") return "平台月均参考";
  if (c?.priceSource === "board") return "平台榜单参考";
  if (c?.isMatched) return "平台样本";
  if (!c?.evidence?.price) return c?.market?.usage?.kind || c?.market?.program?.kind || (c?.market?.village ? "城中村私宅" : "无独立价格");
  return c.evidence.samples || c.evidence.boards ? "周边估算" : "区域参考";
}

function localBasis(ev) {
  if (ev?.radius === 3) return ev.basis === "deal" ? "3 公里成交估算" : "3 公里挂牌估算";
  if (ev?.basis === "deal") return "周边成交估算";
  if (ev?.basis === "ask") return "周边挂牌估算";
  if (ev?.basis === "platform") return "周边报价与区域均价估算";
  return ev?.basis === "district" ? "区域参考" : "";
}

function estimateBasis(ev) {
  if (ev?.basis === "deal" || ev?.basis === "ask") {
    const kind = ev.basis === "deal" ? "成交或签约" : "挂牌";
    const other = ev.listing;
    const detail = other ? ` 另按${other.radius === 3 ? " 3 公里内" : ""} ${other.samples} 个小区挂牌估算约 ${other.price.toLocaleString("zh-CN")} 元/㎡。` : "";
    if (ev.radius === 3) {
      return `近处多笔样本不足。参考同区 3 公里内 ${ev.samples} 个小区的 ${ev.observations} 条${kind}记录，最近${lineDistance(ev.nearest)}。按距离和各小区样本数加权，仅作估算。` + detail;
    }
    return `同区 2 公里内 ${ev.samples} 个小区各有至少 3 条${kind}记录，最近${lineDistance(ev.nearest)}。按距离加权估算，本小区暂无独立售价。` + detail;
  }
  if (!ev?.samples && !ev?.boards) return "附近缺少可定位样本，仅参考所属区域均价。";
  const sources = [];
  if (ev.samples) sources.push(`${ev.samples} 个同区小区样本（最近${lineDistance(ev.nearest)}）`);
  if (ev.boards) sources.push(`${ev.boards} 个板块参考点`);
  return "结合所属区域均价和 2 公里内的" + sources.join("、") + "估算。";
}
