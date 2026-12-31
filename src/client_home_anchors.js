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
      for (const [x, y, name, id] of data.homes) {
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
      if (item.isXf || seen.has(item.id)) continue;
      const norm = item._norm || normalizeCommName(item.n);
      const match = verifiedNameMatch(names?.get(norm), r.sk);
      if (!match || match.item.id !== item.id || match.sk !== r.sk) continue;
      const d = knownDetail(item);
      let point = districtHome(r, norm);
      if (d?.lng && d?.lat) {
        const actual = { ...projectLonLat(d.lng, d.lat), lon: d.lng, lat: d.lat };
        if (!inDistrict(geo, actual)) continue;
        point = actual;
      }
      if (!point) continue;
      const anchor = { ...point, p: item.p };
      seen.add(item.id);
      result.samples.push(anchor);
      if (!result.plates.has(slug)) result.plates.set(slug, []);
      result.plates.get(slug).push(anchor);
    }
  }
  r._sampleAnchors = result;
  return result;
}

function estimateMicroCompoundPrice(cPt, r, latitude, estimates) {
  if (!r?.price) return null;
  if (!estimates.has(r)) {
    const boards = [];
    const info = getDistrictSubItems(r);
    if (info && !info.isOfficialOnly) {
      const cells = computeStreetSeedsForDistrict(r, info);
      cells?.forEach((cell, idx) => {
        if (cell?.isReal && info.items[idx]?.period) boards.push({ x: cell.x, y: cell.y, p: info.items[idx].p });
      });
    }
    estimates.set(r, { boards, samples: districtAnchors(r).samples });
  }
  const { boards, samples } = estimates.get(r);
  const km = 111.32 * Math.cos(latitude * Math.PI / 180) / projection.scale;
  const evidence = {};
  evidence.price = AtlasMath.estimatePrice(r.price, cPt, samples, km, boards, evidence);
  if (!evidence.samples && !evidence.boards) evidence.price = r.price;
  return evidence;
}

function parcelBasis(c) {
  if (c?.isMatched) return "平台样本";
  if (!c?.evidence?.price) return "无独立价格";
  return c.evidence.samples || c.evidence.boards ? "周边估算" : "区域参考";
}

function estimateBasis(ev) {
  if (!ev?.samples && !ev?.boards) return "附近缺少可定位样本，仅参考所属区域均价。";
  const sources = [];
  if (ev.samples) sources.push(`${ev.samples} 个同区小区样本（最近${lineDistance(ev.nearest)}）`);
  if (ev.boards) sources.push(`${ev.boards} 个板块参考点`);
  return "结合所属区域均价和 2 公里内的" + sources.join("、") + "估算。";
}
