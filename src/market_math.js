// Only map snapshots are tied to reviewed OSM polygons. Name-only files
// have their own schema checks and can never supply a map record.
// Price, period, sample size and source identity travel together.
const HomeMarket = (() => {
  const leaseSizes = Object.freeze({ one: 40, two: 65, three: 95, four: 120 });
  const layoutKeys = Object.keys(leaseSizes);
  const listingCode = code => ({
    huizhou: "hui", wuhan: "wh", nanjing: "nj", suzhou: "su", xian: "xa", wuxi: "wx", taiyuan: "ty", zhaoqing: "zq",
  })[code] || code;
  // Left-closed ranges, in square metres, as reported by the source.
  const saleAreas = ["60㎡以下", "60–90㎡", "90–110㎡", "110–140㎡", "140㎡起"];
  const areaBand = sqm => Number.isFinite(sqm) && sqm > 0 ?
    [60, 90, 110, 140, Infinity].findIndex(n => sqm < n) : -1;
  // A shard can reuse the same few observation dates tens of thousands
  // of times. Cache only validated calendar days, with a fixed upper bound.
  const dates = new Map();
  function epoch(value) {
    const saved = dates.get(value);
    if (saved !== undefined) return saved;
    if (typeof value !== "string" || !/^\d{4}-\d\d-\d\d$/.test(value)) return NaN;
    const stamp = Date.parse(value);
    if (!Number.isFinite(stamp) || new Date(stamp).toISOString().slice(0, 10) !== value) return NaN;
    if (dates.size < 2048) dates.set(value, stamp);
    return stamp;
  }
  const day = value => Number.isFinite(epoch(value));
  const text = value => typeof value === "string" && !!value.trim() && value.length <= 120;
  const within = (v, lo, hi) => Number.isFinite(v) && v >= lo && v <= hi;
  const positive = n => Number.isSafeInteger(n) && n > 0;
  const id = v => typeof v === "string" && /^\d{12,21}$/.test(v);
  const fangId = v => typeof v === "string" && /^[38]_\d{8,12}$/.test(v);
  const apartment = v => typeof v === "string" && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(v);
  const sale = t => positive(t?.count) && positive(t.value) && within(t.value, 1000, 400000);
  const period = p => day(p?.start) && day(p.last) && day(p.end) && p.start <= p.last && p.last <= p.end;
  const observed = r => day(r.at) && (r.since === undefined ||
    (day(r.since) && r.since < r.at && epoch(r.at) - epoch(r.since) <= 7 * 86400000));
  const range = r => within(r.min, 1, r.value) && within(r.max, r.value, 400000);

  const dateRange = (r, days) => day(r.first) && day(r.last) && r.first <= r.last && r.last <= r.at &&
    (r.count !== 1 || r.first === r.last) && epoch(r.at) - epoch(r.first) <= days * 86400000;
  const updatedCount = q => (q.fang || 0) + (q.anjuke || 0);
  const rentChannels = Object.freeze(["istay", "celine", "fang", "anjuke", "agency", "wuba", "kfang", "njBoard", "nbBoard", "shBoard"]);
  const datedCount = q => q.kind === "room" ? q.anjuke + q.agency : q.istay + (q.celine || 0) + (q.agency || 0) + (q.wuba || 0) + (q.njBoard || 0) + (q.nbBoard || 0) + updatedCount(q);
  const dateBasis = x => !x?.date ? "" : x.source === "njBoard" ? "挂牌" : x.source === "wuba" ? "页面标注" :
    ["fang", "anjuke"].includes(x.source) ? "更新" : "发布";
  const reviewedCities = new Set("sz sh bj gz dg huizhou fs hz cd zh zs nanjing wuhan cq suzhou xian hf xm tj wuxi taiyuan jm zhaoqing qd nb cs jn nc cz ts wf".split(" "));
  const isReviewedCity = code => reviewedCities.has(code);
  const anjukeId = v => typeof v === "string" && /^\d{14,18}$/.test(v);
  // 看房网 uses hz for Huizhou and ha for Hangzhou.
  const kfangCities = new Map(Object.entries({
    sz: "sz", gz: "gz", fs: "fs", dg: "dg", huizhou: "hz", zs: "zs", zh: "zh", jm: "jm",
    nanjing: "nj", sh: "sh", hz: "ha",
  }));
  const kfangId = v => typeof v === "string" && /^[1-9]\d{5,9}$/.test(v);
  function kfangSaleLink(code, ask, detail = false) {
    const city = kfangCities.get(code);
    if (!city || ask?.source !== "kfang" || !kfangId(ask.id)) return "";
    const root = "https://m.kfang.com/" + city + "/ershoufang/";
    return root + (detail ? "info/" + ask.id : ask.id + ".html");
  }
  const otherSaleSources = ["fang", "kfang", "agency", "njBoard", "nbBoard", "suBoard"];
  const xflSaleCount = q => q ? otherSaleSources.reduce((n, key) => n - (q[key] || 0), q.count) : 0;

  const suBoardId = id => typeof id === "string" && /^[a-f0-9]{24}$/.test(id);
  function suBoardLink(code, q) {
    return code === "suzhou" && q?.source === "suBoard" && suBoardId(q.id) ?
      "https://szfang.szfcweb.cn/resourcesDetail?uniqueName=" + q.id : "";
  }
  function suBoardPrice(id, area, total) {
    return suBoardId(id) && within(area, 15, 600) && +area.toFixed(2) === area &&
      within(total, 5, 99999) && +total.toFixed(4) === total && within(total * 10000 / area, 1500, 180000);
  }

  const nbBoardId = (id, rental = false) => typeof id === "string" && (!rental || id.startsWith("b-")) && /^[bp]-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id);
  function nbBoardLink(code, q, rental = false) {
    if (code !== "nb" || q?.source !== "nbBoard" || !nbBoardId(q.id, rental)) return "";
    const host = rental ? "zl" : "esf";
    const page = q.id[0] === "p" ? "personlisting" : rental ? "rentallisting" : "houselist";
    const arg = rental ? "rentalListingGUID" : "housingSaleListingGUID";
    return `https://${host}.cnnbfdc.com/${page}/details?${arg}=${q.id.slice(2)}`;
  }
  // 宁波按约数公布房屋面积，出售单价直接读挂牌详情。
  // 只检查总价和单价能否对应这一约数，不把倒算的面积写回样本。
  function nbSaleAmount(area, total, unit) {
    return positive(area) && within(area, 15, 600) && Number.isFinite(total) &&
      positive(unit) && within(unit, 1000, 300000) && Math.abs(total * 10000 / unit - area) <= 1;
  }
  function nbBoardPrice(id, rooms, area, amount, total, rental) {
    if (!nbBoardId(id, rental) || !positive(rooms) || rooms > 8 || !positive(amount)) return false;
    if (area !== null && (!positive(area) || !within(area, 15, 600) || area / rooms < 9 || area / rooms >= 150)) return false;
    if (!rental) return nbSaleAmount(area, total, amount);
    return within(amount, 300, 100000) && (area === null ? rooms <= 4 : within(amount / area, 5, 350));
  }

  const njBoardId = id => typeof id === "string" && /^[1-9]\d{5,8}$/.test(id);
  // 南京公示出售总价为万元，整租为元/月。采集和读回分片共用同一组边界。
  function njBoardPrice(id, rooms, area, quote, rental) {
    if (!njBoardId(id) || !positive(rooms) || rooms > 8 || !within(area, 15, 600) ||
        area / rooms < 9 || area / rooms >= 150 || !Number.isFinite(quote)) return false;
    return rental ? Number.isInteger(quote) && within(quote, 300, 100000) && within(quote / area, 5, 350) :
      within(quote * 10000 / area, 2000, 250000);
  }
  function njBoardLink(code, q, rental = false) {
    return code === "nanjing" && q?.source === "njBoard" && njBoardId(q.id) ?
      "https://njzl.njfcj.gov.cn/" + (rental ? "rent" : "stock") + "/show/" + q.id : "";
  }

  function fangSaleLink(code, ask) {
    if (!isReviewedCity(code) || ask?.source !== "fang" || !fangId(ask.id)) return "";
    return ask.desktop ? `https://${code}.esf.fang.com/chushou/${ask.id}.htm` :
      `https://m.fang.com/esf/${code}/${ask.id}.html`;
  }

  function anjukeLink(code, offer) {
    if (!isReviewedCity(code) || !anjukeId(offer?.id)) return "";
    return `https://${listingCode(code)}.zu.anjuke.com/${offer.gPage ? "gfangyuan" : "fangyuan"}/${offer.id}`;
  }

  const wubaId = v => typeof v === "string" && /^\d{13,16}$/.test(v);
  const wubaCity = code => code === "huizhou" ? code : listingCode(code);
  function wubaLink(code, offer) {
    if (!isReviewedCity(code) || !wubaId(offer?.id)) return "";
    return `https://${wubaCity(code)}.58.com/zufang/${offer.id}x.shtml`;
  }

  const kfangRentId = x => x?.source === "kfang" && typeof x.id === "string" && /^[1-9]\d{5,9}$/.test(x.id);
  function kfangRentLink(code, x) {
    return ["sz", "gz", "fs"].includes(code) && kfangRentId(x) ?
      `https://m.kfang.com/${code}/zufang/${x.id}.html` : "";
  }

  // 上海的委托期只说明核对当天的委托状态。它不提供挂牌日，
  // 不得计入有日期挂牌、近期窗口、成交或周边估算。
  const shDistrict = district => typeof district === "string" &&
    /^(?:浦东|黄浦|徐汇|长宁|普陀|静安|虹口|杨浦|宝山|闵行|嘉定|松江|金山|奉贤|青浦|崇明)$/u.test(district);
  const shBoardId = id => typeof id === "string" && /^[1-9]\d{0,14}$/.test(id);
  const shBoardLink = (code, x) => code === "sh" && x?.source === "shBoard" && shBoardId(x.id) ?
    "https://zfzl.fgj.sh.gov.cn/information/housePropertyInfo.html?flag=0&houseid=" + x.id : "";
  const entrustedGroup = h => h?.rent?.shBoard ? h : h?.entrusted;
  function validMandate(r, x) {
    const m = x.mandate;
    return r.shBoard === r.count && x.source === "shBoard" && shBoardId(x.id) && day(m?.start) && day(m?.end) &&
      Object.keys(m).every(k => ["start", "end", "type"].includes(k)) &&
      within(x.amount / x.area, 5, 500) && ["经纪机构", "代理经租", "个人"].includes(m.type) && m.start <= r.at && r.at <= m.end &&
      datedCount(r) === 0 && !r.kfang && x.date === undefined && r.first === undefined && r.last === undefined;
  }

  const hasDates = q => !!q && positive(q.count) && datedCount(q) === q.count;

  function validExample(r, allowUnknown = false, x = r?.example) {
    if (r?.kind === "room" || x?.room !== undefined) return false;
    if (!positive(r?.count) || !observed(r) || !Number.isInteger(r.istay) || !within(r.istay, 0, r.count) ||
        rentChannels.some(k => k !== "istay" && r[k] !== undefined && (!positive(r[k]) || r[k] > r.count)) ||
        (r.byStation !== undefined && (!Number.isInteger(r.byStation) || !r.agency || !within(r.byStation, 0, r.agency))) ||
        (datedCount(r) !== 0 && !hasDates(r)) ||
        !(allowUnknown && ["istay", "celine", "nbBoard"].includes(x?.source) && x.area === null || within(x?.area, 15, 600)) || !positive(x.amount) || !within(x.amount, 300, 200000) ||
        !positive(x.rooms) || x.rooms > 8 || (x.rooms === 1 && x.area >= 150)) return false;
    if (x.detailAt !== undefined && (x.source !== "xfl" || !day(x.detailAt) ||
        x.detailAt < (r.since || r.at) || x.detailAt > r.at)) return false;
    if (x.gPage !== undefined && (x.source !== "anjuke" || x.gPage !== true)) return false;
    if (r.shBoard || x.source === "shBoard" || x.mandate !== undefined) return validMandate(r, x);
    if (r.kfang || x.source === "kfang") {
      return r.kfang === r.count && kfangRentId(x) && datedCount(r) === 0 && x.date === undefined &&
        r.first === undefined && r.last === undefined && x.area <= 300 && x.area / x.rooms >= 9 &&
        x.area / x.rooms < 150 && within(x.amount / x.area, 5, 500);
    }
    if (x.source === "xfl") return id(x.id) && !hasDates(r) && x.date == null && r.first === undefined && r.last === undefined;
    if (!day(x.date) || !dateRange(r, 183) || x.date < r.first || x.date > r.last) return false;
    if (x.source === "agency") return r.agency > 0 && agencyRentalQuote(x) &&
      (r.byStation === undefined || (x.id.startsWith("subway/") ? r.byStation > 0 : r.byStation < r.agency));
    if (x.source === "nbBoard") return r.nbBoard > 0 && nbBoardPrice(x.id, x.rooms, x.area, x.amount, null, true);
    if (x.source === "njBoard") return r.njBoard > 0 && njBoardPrice(x.id, x.rooms, x.area, x.amount, true);
    if (x.source === "wuba") return r.wuba > 0 && wubaId(x.id);
    if (x.source === "anjuke") return r.anjuke > 0 && anjukeId(x.id);
    if (x.source === "fang") return r.fang > 0 && fangId(x.id);
    return x.source === "istay" ? r.istay > 0 && apartment(x.id)
      : x.source === "celine" && r.celine > 0 && typeof x.id === "string" && /^\d{1,8}$/.test(x.id);
  }
  function validRent(r) {
    if (!validExample(r) || r.high !== undefined || !within(r.min, 5, r.value) || !within(r.max, r.value, 500) ||
        !within(r.value, 5, 500) || (r.count === 1 && r.min !== r.max)) return false;
    // Older saved releases have only one example, even for several offers.
    // Accept them without inferring a range from that example.
    if (r.areas !== undefined && (!validAreas(r) || r.areas.count !== r.count)) return false;
    if (r.largeOnly !== undefined && (r.largeOnly !== true || r.example.rooms <= layoutKeys.length)) return false;
    return within(r.example.amount / r.example.area, r.min - .06, r.max + .06);
  }

  // The standalone example already gives the full area range for a single
  // listing. With more listings never infer other areas from the example.
  function layoutAreas(group) {
    if (group?.count !== 1) return group?.areas || null;
    const a = group.example?.area;
    return a == null ? null : { count: 1, min: a, median: a, max: a };
  }

  // Extrapolating past twice the largest area (or under half the smallest)
  // says little about rents for the selected size. An example alone cannot
  // establish this for a multi-offer group.
  function remoteLeaseArea(group, area) {
    const a = layoutAreas(group);
    return a && area > 0 && (area > 2 * a.max || 2 * area < a.min) ? a : null;
  }

  function validAreas(group) {
    if (group.count === 1) return group.areas === undefined;
    const a = group.areas, x = group.example.area;
    if (a === undefined) return x === null && hasDates(group);
    if (!a || !positive(a.count) || a.count > group.count ||
        !within(a.min, 15, a.median) || !within(a.median, a.min, a.max) || !within(a.max, a.median, 600) ||
        (a.count === 1 && a.min !== a.max) ||
        (a.count === 2 && a.median !== (a.min + a.max) / 2) ||
        (!hasDates(group) && a.count !== group.count)) return false;
    return x === null ? a.count < group.count : within(x, a.min, a.max);
  }

  // Bounds are inclusive on the left. Unknown areas never enter a band.
  // A group entirely inside one band needs no duplicate rows on disk.
  function layoutBand(g, band = -1) {
    if (!g || band === -1) return g || null;
    if (!Number.isInteger(band) || band < 0 || band >= saleAreas.length) return null;
    if (g.bands) return g.bands.find(t => t.band === band) || null;
    const a = layoutAreas(g);
    return a?.count === g.count && areaBand(a.min) === band && areaBand(a.max) === band ? g : null;
  }

  // The community letting page can show several distinct flats. After
  // deduplication, a room/area/price combination can occur only once.
  const exampleKey = x => x.source === "agency"
    ? ["agency", x.rooms, x.area, x.amount].join("|") : x.id;

  function validRentBands(g, key, rent) {
    if (g.bands === undefined) return true;
    const a = layoutAreas(g);
    if (!a || !Array.isArray(g.bands) || !g.bands.length || g.bands.length > saleAreas.length ||
        (a.count === g.count && areaBand(a.min) === areaBand(a.max))) return false;
    let last = -1, total = 0;
    const sources = Object.fromEntries(rentChannels.map(k => [k, 0]));
    let byStation = 0;
    const ids = new Set();
    for (const b of g.bands) {
      if (!b || b.bands !== undefined || !Number.isInteger(b.band) || b.band <= last ||
          b.band >= saleAreas.length || !validLayouts({ layouts: { [key]: b }, rent }, true)) return false;
      const m = layoutAreas(b);
      if (!m || m.count !== b.count || areaBand(m.min) !== b.band || areaBand(m.max) !== b.band ||
          m.min < a.min || m.max > a.max || b.min < g.min || b.max > g.max ||
          hasDates(b) !== hasDates(g) || b.at > g.at || (b.since || b.at) < (g.since || g.at) ||
          (hasDates(b) && (b.first < g.first || b.last > g.last))) return false;
      for (const x of [b.example, b.low, b.high]) {
        if (!x) continue;
        if (ids.has(exampleKey(x))) return false;
        ids.add(exampleKey(x));
      }
      for (const src of rentChannels) {
        sources[src] += b[src] || 0;
        if (sources[src] > (g[src] || 0)) return false;
      }
      byStation += b.byStation || 0;
      total += b.count;
      last = b.band;
    }
    // Agency cards require areas. Every station card belongs to exactly one band.
    if (byStation !== (g.byStation || 0) || sources.agency !== (g.agency || 0)) return false;
    if (total !== a.count || layoutAreas(g.bands[0]).min !== a.min || layoutAreas(g.bands.at(-1)).max !== a.max) return false;
    for (const t of [g.example, g.low, g.high]) {
      if (!t?.area) continue;
      const b = layoutBand(g, areaBand(t.area));
      if (!b || t.amount < b.min || t.amount > b.max || t.area < layoutAreas(b).min || t.area > layoutAreas(b).max) return false;
    }
    return true;
  }

  function validLayouts(h, child = false) {
    const layouts = h.layouts;
    if (!layouts || Array.isArray(layouts) || typeof layouts !== "object" || !Object.keys(layouts).length) return false;
    let sized = 0, shares = 0;
    const exampleIds = new Set();
    for (const [key, item] of Object.entries(layouts)) {
      const rooms = layoutKeys.indexOf(key) + 1;
      if (!rooms || !validExample(item, true) || !validAreas(item) || item.example.rooms !== rooms ||
          ![item.min, item.value, item.max].every(positive) || !within(item.min, 300, item.value) ||
          !within(item.max, item.value, 200000) || !within(item.example.amount, item.min, item.value) ||
          (item.count === 1 && item.min !== item.max) ||
          (item.count === 2 && item.value !== Math.round((item.min + item.max) / 2))) return false;
      if (!child && (item.band !== undefined || !validRentBands(item, key, h.rent))) return false;
      const areas = layoutAreas(item);
      const sameBasis = h.rent && hasDates(item) === hasDates(h.rent);
      if (areas && !h.rent) return false;
      if (item.low !== undefined && (!validExample(item, true, item.low) || item.low.rooms !== rooms ||
          item.count < 3 || item.low.amount !== item.min || item.low.amount >= item.example.amount)) return false;
      // 历史分片允许只有示例。高端样本必须来自本组的另一套真实挂牌。
      if (item.high !== undefined && (!validExample(item, true, item.high) || item.high.rooms !== rooms ||
          item.count < 2 || item.high.amount !== item.max ||
          (item.count === 2 ? item.example.amount !== item.min : item.high.amount <= item.example.amount))) return false;
      let known = 0, unknown = 0;
      const examples = [item.example, item.low, item.high].filter(Boolean);
      for (const x of examples) {
        if (exampleIds.has(exampleKey(x))) return false;
        exampleIds.add(exampleKey(x));
        if (x.area === null) { unknown++; continue; }
        if (!areas || !within(x.area, areas.min, areas.max) ||
            (sameBasis && !within(x.amount / x.area, h.rent.min - .06, h.rent.max + .06))) return false;
        known++;
      }
      const areaCount = areas?.count || 0;
      if (known > areaCount || unknown > item.count - areaCount) return false;
      if (item.high) {
        for (const x of examples) {
          if (x.source !== "xfl" && examples.filter(t => t.source === x.source).length > item[x.source]) return false;
        }
        if (item.byStation !== undefined) {
          const routes = examples.filter(t => t.source === "agency");
          const stations = routes.filter(t => t.id.startsWith("subway/")).length;
          if (stations > item.byStation || routes.length - stations > item.agency - item.byStation) return false;
        }
      }
      if (sameBasis) {
        sized += areas?.count || 0;
        if (!hasDates(item)) shares += item.count;
      }
    }
    return sized <= (h.rent?.count || 0) && shares <= (h.rent?.count || 0);
  }

  // Public residential ranking prices have a release day, but no count
  // of underlying listings. They can never qualify as verified offers.
  function validBoard(b, code) {
    return reviewedCities.has(code) && positive(b?.value) && within(b.value, code === "sz" ? 8000 : 1500, 300000) &&
      typeof b.slug === "string" && /^(?:d\d{1,6}(?:c\d{1,7})?)?p1r[56]$/.test(b.slug) &&
      positive(b.rank) && b.rank <= 50 && day(b.at) && day(b.date) && b.date <= b.at &&
      epoch(b.at) - epoch(b.date) <= 90 * 86400000;
  }

  function signedId(id) {
    return typeof id === "string" && /^EX_\d{6,12}$/.test(id);
  }

  function validContract(t, code) {
    if (!t || typeof t.id !== "string") return false;
    if (signedId(t.id)) {
      if (t.count === 1 ? t.more !== undefined : !Array.isArray(t.more) || t.more.length !== t.count - 1 ||
          t.more.length > 3 || !t.more.every(signedId) || new Set([t.id, ...t.more]).size !== t.count) return false;
    } else if (t.more !== undefined || !/^(?:3|8|16)_\d{6,12}$/.test(t.id)) return false;
    return sale(t) && reviewedCities.has(code) && t.count <= 4 && text(t.name) &&
      within(t.value, code === "sz" ? 8000 : 1000, code === "sz" ? 300000 : 400000) &&
      within(t.meanArea, 15, 600) && day(t.at) && dateRange(t, 365);
  }

  function centanetOption(option) {
    // Public combinations of one price range, bedroom group, up to two
    // directions and a sort order. No path, query or duplicate component.
    if (typeof option !== "string" || !option || option.length > 12) return false;
    const m = /^(?:p[1-6])?(?:h[1-3])?(?:c(10|[1-9]))?(?:c(10|[1-9]))?(?:u[1-4])?$/.exec(option);
    return !!m && (!m[2] || m[1] !== m[2]);
  }

  const trendCity = code => code === "huizhou" ? "huizhou" : listingCode(code);

  // These are published neighbourhood reference prices, not individual
  // offers or transactions. The last period must be explicit on the page.
  function validMonthly(t, code, history) {
    if (!reviewedCities.has(code) || !text(t?.name) || !text(t.zone) ||
        typeof t.id !== "string" || !/^\d{5,12}$/.test(t.id) || !day(t.at) ||
        typeof t.month !== "string" || !day(t.month + "-01") || !Array.isArray(t.points) ||
        t.points.length < 3 || t.points.length > 13 || t.value !== t.points.at(-1)) return false;
    const gap = (Number(t.at.slice(0, 4)) - Number(t.month.slice(0, 4))) * 12 +
      Number(t.at.slice(5, 7)) - Number(t.month.slice(5));
    if (new Set(t.points).size < 2) return false;
    if (history ? gap < 2 || gap > 4 || t.points.length !== 13 || !text(t.address) : gap < 0 || gap > 1) return false;
    const prices = t.points;
    return prices.every((n, i) => positive(n) && within(n, code === "sz" ? 8000 : 1000, code === "sz" ? 300000 : 400000) &&
      (!i || (n <= prices[i - 1] * 1.6 && prices[i - 1] <= n * 1.6))) &&
      Math.max(...prices) <= Math.min(...prices) * 2.5;
  }

  // An older series is for comparison only. Do not widen the window for
  // current quotes or promote an archived row to the active price.
  const validTrend = (t, code) => validMonthly(t, code, false);
  const validPastTrend = (t, code) => validMonthly(t, code, true);

  // Anchor labels to the published last month. A client in another time
  // zone or reopening an old snapshot should see exactly the same dates.
  function trendSeries(t) {
    const [year, month] = t.month.split("-").map(Number);
    const start = year * 12 + month - t.points.length;
    return t.points.map((value, i) => {
      const n = start + i;
      const date = Math.floor(n / 12) + "-" + String(n % 12 + 1).padStart(2, "0");
      return { date, value };
    });
  }

  function trendUrl(t, code) {
    return validTrend(t, code) || validPastTrend(t, code) ? `https://mfang.58.com/${trendCity(code)}/xinfang/xq${t.id}/fangjia/` : "";
  }

  function validCentanet(t, code) {
    return code === "sz" && sale(t) && t.count <= 1000 && text(t.name) && text(t.zone) &&
      typeof t.slug === "string" && /^[a-z][a-z0-9]{1,44}$/.test(t.slug) && positive(t.page) && t.page <= 999 &&
      (t.option === undefined || t.page === 1 && centanetOption(t.option)) &&
      within(t.value, 8000, 300000) && within(t.meanArea, 15, 600) && day(t.at) && dateRange(t, 365);
  }

  // The portal uses sz for Suzhou. Never infer a city from our own code.
  const agencyHosts = { bj: "bj", sh: "sh", hz: "hz", nanjing: "nj", suzhou: "sz", tj: "tj", wuxi: "wx", taiyuan: "ty", nc: "nc" };
  const agencyDistricts = {
    bj: "朝阳chaoyang 海淀haidian 东城dongcheng 西城xicheng 丰台fengtai 昌平changping 石景山shijingshan 大兴daxing 通州tongzhou 顺义shunyi 房山fangshan 门头沟mentougou 怀柔huairou 密云miyun 平谷pinggu 延庆yanqing",
    sh: "浦东新pudongxin 徐汇xuhui 杨浦yangpu 闵行minxing 黄浦huangpu 静安jingan 虹口hongkou 嘉定jiading 普陀putuo 宝山baoshan 长宁changning 青浦qingpu 松江songjiang 奉贤fengxian 金山jinshan 崇明chongming",
    hz: "上城shangcheng 拱墅gongshu 西湖xihu 滨江binjiang 余杭yuhang 萧山xiaoshan 钱塘qiantang 临平linping 富阳fuyang 临安linan",
    nanjing: "鼓楼gulou 秦淮qinhuai 玄武xuanwu 建邺jianye 江宁jiangning 浦口pukou 栖霞qixia 雨花台yuhuatai 六合liuhe 溧水lishui 高淳gaochun",
    tj: "和平heping 河北hebei 河西hexi 南开nankai 河东hedong 红桥hongqiao 西青xiqing 北辰beichen 东丽dongli 津南jinnan 武清wuqing 滨海新binhaixin 宝坻baodi",
    wuxi: "梁溪liangxi 滨湖binhu 新吴xinwu 锡山xishan 惠山huishan",
    taiyuan: "小店xiaodian 迎泽yingze 万柏林区wanbailin 杏花岭xinghualing 尖草坪jiancaoping 晋源jinyuan",
    suzhou: "姑苏gusu 吴江wujiang 相城xiangcheng 吴中wuzhong 昆山kunshan 吴中yuan 虎丘xin",
  };
  const park = typeof module !== "undefined" && module.exports ? module.require("./suzhou_park") : SuzhouPark;
  const agencyAreas = new Map(Object.entries(agencyDistricts).map(([code, list]) => [code, new Set(list.split(" "))]));
  const agencyRentalId = v => typeof v === "string" &&
    (/^[1-9]\d{2,17}(?:\/(?:[anopr][1-9]\d{0,2}){1,8})?$/.test(v) ||
      /^subway\/ss[1-9]\d{0,6}(?:\/(?:[acdfgnoprstuvwyz][1-9]\d{0,3}){1,8})?$/.test(v));
  // A community breadcrumb validates a district, not the URL
  // of a district transaction feed. Keep those two allowlists separate.
  const rentalDistricts = new Map([...agencyAreas].map(([code, routes]) =>
    [code, new Set([...routes].map(v => v.replace(/[a-z]+$/, "")))]));
  rentalDistricts.get("suzhou").add(park.area);
  rentalDistricts.set("nc", new Set(["东湖", "西湖", "青山湖", "青云谱", "红谷滩", "新建", "南昌"]));
  const agencyRentalZone = (code, district) => rentalDistricts.get(code)?.has(district) || false;

  function agencyRentalLink(code, offer) {
    if (!rentalDistricts.has(code) || !agencyRentalId(offer?.id) ||
        (offer.id.startsWith("subway/") && !agencyAreas.has(code))) return "";
    return "https://" + agencyHosts[code] + ".5i5j.com/zufang/" + offer.id + "/";
  }

  // Rental and resale searches share a path suffix. Keep separate internal
  // namespaces so a rental URL can never double as proof of a sale.
  const stationSaleId = v => typeof v === "string" &&
    /^station\/ss[1-9]\d{0,6}(?:\/(?:[acdfgnopqrstuvwyz][1-9]\d{0,3}){1,8})?$/.test(v);
  const agencySaleId = v => typeof v === "string" && (stationSaleId(v) ||
    /^[1-9]\d{2,17}(?:\/(?:[acfgnoprstuvwyz][1-9]\d{0,3}){1,8})?$/.test(v));
  function agencySaleLink(code, q) {
    if (!rentalDistricts.has(code) || q?.source !== "agency" || !agencySaleId(q.id) ||
        (stationSaleId(q.id) && !agencyAreas.has(code))) return "";
    return "https://" + agencyHosts[code] + ".5i5j.com/ershoufang/" + q.id.replace(/^station\//, "subway/") + "/";
  }
  function agencySaleQuote({ id, rooms, area, amount, total, date }) {
    if (!agencySaleId(id)) return false;
    const filters = Array.from(id.matchAll(/r(\d+)/g), m => Number(m[1]));
    if (filters.length && !filters.includes(rooms)) return false;
    return day(date) && positive(rooms) && rooms <= 8 && positive(amount) &&
      within(amount, 1000, 300000) && within(area, 15, 300) && within(area / rooms, 10, 96) &&
      within(total, 5, 99999) && Math.abs(total * 10000 / area - amount) <= 1.05;
  }

  function agencyRentalQuote({ id, rooms, area, amount, date }) {
    if (!agencyRentalId(id) || !day(date) || !positive(rooms) || rooms > 8 ||
        !positive(amount) || !within(amount, 500, 50000) || !within(area, 15, 480) ||
        !within(area / rooms, 10, 120) || !within(amount / area, 5, 450)) return false;
    const filters = Array.from(id.matchAll(/r(\d+)/g), m => Number(m[1]));
    return !filters.length || filters.includes(rooms) || rooms >= 4 && filters.includes(10);
  }

  // A room quote is a price for one room. The floor area may describe a
  // room or include shared space. It is never a per-m² observation.
  function roomQuote(x, code) {
    if (!x || !day(x.date) || !positive(x.rooms) || x.rooms < 2 || x.rooms > 8 ||
        !positive(x.amount) || !within(x.amount, 300, 20000) || !within(x.area, 5, 60) ||
        !within(x.amount / x.area, 10, 625) || !text(x.room)) return false;
    if (x.source === "anjuke") return !!anjukeLink(code, x) && (x.gPage === undefined || x.gPage === true) &&
      (x.room === "主卧" || x.room === "次卧");
    if (code !== "bj" || x.source !== "agency" || x.gPage !== undefined || !agencyRentalLink(code, x) ||
        !x.id.startsWith("subway/") || !/^房间[A-H]?$/.test(x.room) ||
        (x.room.length === 3 && x.room.charCodeAt(2) - 64 > x.rooms)) return false;
    const filters = Array.from(x.id.matchAll(/r(\d+)/g), m => Number(m[1]));
    return !filters.length || filters.includes(x.rooms) || x.rooms >= 4 && filters.includes(10);
  }

  function validRoom(g, code, top = true) {
    if (g?.kind !== "room" || !positive(g.count) || !observed(g) || !dateRange(g, 183) ||
        ![g.value, g.min, g.max].every(positive) || !range(g) || g.min < 300 || g.max > 20000 ||
        g.max > g.min * 2.5 || (g.count === 1 && g.min !== g.max) ||
        (g.count === 2 && g.value !== Math.round((g.min + g.max) / 2)) ||
        ![g.anjuke, g.agency, g.main, g.secondary].every(n => Number.isSafeInteger(n) && n >= 0) ||
        g.anjuke + g.agency !== g.count || g.main + g.secondary !== g.anjuke ||
        (g.agency && code !== "bj") || !isReviewedCity(code) ||
        Object.keys(g).some(k => !["kind", "count", "value", "min", "max", "since", "at", "first", "last",
          "anjuke", "agency", "main", "secondary", "example", "low", ...(top ? ["recent"] : [])].includes(k))) return false;
    const mid = g.example;
    if (!roomQuote(mid, code) || mid.amount > g.value ||
        (g.count % 2 && mid.amount !== g.value) || (g.count === 2 && mid.amount !== g.min) ||
        (mid.amount > g.min ? !roomQuote(g.low, code) || g.low.amount !== g.min : g.low !== undefined)) return false;
    const left = { "主卧": g.main, "次卧": g.secondary, room: g.agency };
    for (const x of [mid, ...(g.low ? [g.low] : [])]) {
      if (x.amount < g.min || x.date < g.first || x.date > g.last ||
          --left[x.source === "agency" ? "room" : x.room] < 0 ||
          Object.keys(x).some(k => !["id", "source", "gPage", "date", "room", "area", "rooms", "amount"].includes(k))) return false;
    }
    if (top) {
      const parts = g.recent;
      if (parts !== undefined && (!parts || typeof parts !== "object" || Array.isArray(parts) ||
          !Object.keys(parts).length || Object.keys(parts).some(k => !offerWindows.map(String).includes(k)))) return false;
      let longer = g;
      for (const days of [90, 30]) {
        const slice = parts?.[days];
        const crosses = inWindow(g.last, g.at, days) && !inWindow(g.first, g.at, days);
        if (!crosses) {
          if (slice !== undefined) return false;
          continue;
        }
        if (!validRoom(slice, code, false) || slice.count >= g.count || !inWindow(slice.first, g.at, days) ||
            !withinGroup(slice, longer) || slice.main > longer.main || slice.secondary > longer.secondary) return false;
        longer = slice;
      }
    }
    return !g.low || mid.source !== "anjuke" || g.low.source !== "anjuke" || mid.id !== g.low.id;
  }

  // A board is admitted only after its parent district and slug have
  // been checked against the site's visible navigation. The route alone
  // must never be enough to move a sale into a different district.
  const siteRules = typeof module !== "undefined" && module.exports ? module.require("./unit_sites") : UnitSites;
  const areaRows = typeof module !== "undefined" && module.exports ? module.require("./agency_submarkets") : AgencySaleAreas;
  const saleAreasByRoute = new Map(areaRows.map(([code, district, parent, zone, slug, extra]) =>
    [code + "/" + slug, { district, parent, zone, leases: extra === "leaseds" }]));
  function agencyArea(code, district, slug) {
    const row = saleAreasByRoute.get(code + "/" + slug);
    if (code === "suzhou" && row?.parent === "yuanqu" && (district === "虎丘" || district === park.area)) return row;
    return row && row.district === district ? row : null;
  }
  function agencyRoute(code, district, slug, option, rent = false) {
    if (typeof slug !== "string" || !/^[a-z]{3,24}$/.test(slug) || typeof option !== "string" ||
        !/^(?:[opran][1-9]\d{0,2}){0,6}$/.test(option)) return false;
    const area = agencyArea(code, district, slug);
    // A sale board does not imply a signed-lease page exists there.
    if (rent && area && !area.leases) return false;
    const parent = area?.parent || slug;
    if (code === "suzhou" && parent === "yuanqu") return ["吴中", "虎丘", park.area].includes(district);
    return agencyAreas.get(code)?.has(district + parent.replace(/qu$/, "")) || false;
  }
  function agencyLink(h, t) {
    if (!t || typeof h?.sk !== "string" || !agencyRoute(h.code, h.sk.split("|")[1], t.slug, t.option, !!t.rooms)) return "";
    return "https://" + agencyHosts[h.code] + ".5i5j.com/" + (t.rooms ? "leaseds/" : "solds/") +
      t.slug + "/" + (t.option ? t.option + "/" : "");
  }
  function agencyPlaceLink(code, x) {
    if (x?.section === "ershoufang" && !stationSaleId(x.id)) return agencySaleLink(code, { source: "agency", id: x.id });
    if (x?.section === "zufang" && typeof x.id === "string" && !x.id.startsWith("subway/")) {
      return agencyRentalLink(code, x);
    }
    return "";
  }
  function agencySoldLink(code, sold) {
    return agencyAreas.has(code) && typeof sold === "string" && /^[1-9]\d{5,11}$/.test(sold) ?
      "https://" + agencyHosts[code] + ".5i5j.com/sold/" + sold + ".html" : "";
  }
  function validAgencyPlace(x, code, district, t) {
    if (!x || !day(x.at) || !agencyPlaceLink(code, x) || typeof x.zone !== "string" ||
        !/^[\u3400-\u9fffa-zA-Z0-9·.-]{1,19}$/.test(x.zone)) return false;
    const board = agencyArea(code, district, t.slug);
    if (board && board.zone !== x.zone) return false;
    if (x.sold === undefined) return x.date === undefined;
    return !!agencySoldLink(code, x.sold) && day(x.date) && x.date >= t.first &&
      x.date <= t.last && x.date <= x.at;
  }
  function validAgency(t, code, district, rent = false) {
    if (park.trade(code, t?.slug) && district !== "吴中" && park.district(t.name) !== district) return false;
    return positive(t?.count) && t.count <= 1000 && text(t.name) && agencyRoute(code, district, t.slug, t.option, rent) &&
      positive(t.value) && within(t.meanArea, 15, 500) && day(t.at) && dateRange(t, rent ? 183 : 365) &&
      (t.place === undefined || !rent && validAgencyPlace(t.place, code, district, t)) &&
      (rent ? positive(t.rooms) && t.rooms <= 6 && within(t.value, 650, 40000) :
        t.rooms === undefined && within(t.value, 3500, 290000));
  }

  function bandFits(index, mean, tolerance) {
    return Number.isInteger(index) && index >= 0 && index < saleAreas.length &&
      areaBand(mean - tolerance) <= index && areaBand(mean + tolerance) >= index;
  }

  function sliceSale(group, channel, band) {
    if (!group || band < 0) return group;
    if (group.singleBand === band) return group;
    const row = group.bands?.find(t => t.band === band);
    if (!row) return undefined;
    const record = { name: group.name, ...row };
    if (channel !== "deal") record.at = group.at;
    if (channel === "centanet") record.zone = group.zone;
    if (channel === "deal") record.bands = group.bands;
    return record;
  }

  // Only the selected range competes for the primary price. In particular a
  // different channel's all-size median cannot satisfy the three-sale gate.
  function forSaleBand(h, band) {
    if (!h || band < 0) return h;
    const result = { ...h, saleBand: band };
    for (const source of saleChannels) {
      const g = sliceSale(h[source], source, band);
      if (g) result[source] = g;
      else delete result[source];
    }
    if (result.deal) result.overallDeal = h.deal;
    if (h.ask) result.ask = askBand(h.ask, band);
    return result;
  }

  // A fixed edition keeps published links independent of the viewer's
  // clock. Update the edition only with a freshly verified set of shards.
  const saleQuarter = Object.freeze({
    key: "2026Q4", label: "2026 年四季度", start: "2026-10-01", end: "2026-12-31",
  });
  const insideQuarter = row => row.first >= saleQuarter.start && row.last <= saleQuarter.end;

  function forSaleQuarter(home) {
    if (!home || home.quarterKey === saleQuarter.key) return home;
    const copy = { ...home, quarterKey: saleQuarter.key };
    // The broker source supplies independent summaries, never individual
    // dates. A last reporting date alone cannot place a deal in a quarter.
    delete copy.deal;
    delete copy.overallDeal;
    if (home.qDeal && home.qPeriod) {
      copy.period = home.qPeriod;
      copy.deal = home.qDeal;
    }
    for (const key of ["contract", "centanet", "ijSale"]) {
      const g = home[key];
      if (!g || insideQuarter(g)) continue;
      if (g.quarter && insideQuarter(g.quarter)) copy[key] = g.quarter;
      else delete copy[key];
    }
    return copy;
  }

  function validQuarter(group, source, code, district) {
    if (!group || group.quarter === undefined) return true;
    const q = group.quarter;
    if (!q || (!q.bands && q.singleBand === undefined) || q.quarter !== undefined || source === "deal" || insideQuarter(group) || !insideQuarter(q) ||
        q.count >= group.count || q.at !== group.at || q.name !== group.name ||
        q.first < group.first || q.last > group.last ||
        (group.first >= saleQuarter.start && q.first !== group.first) ||
        (group.last <= saleQuarter.end && q.last !== group.last) || !validBands(q, source, code, district)) return false;
    if (source === "contract") {
      if (!validContract(q, code)) return false;
      const ids = new Set([group.id, ...(group.more || [])]);
      if (![q.id, ...(q.more || [])].every(id => ids.has(id))) return false;
    } else if (source === "centanet") {
      if (!validCentanet(q, code) || q.zone !== group.zone) return false;
    } else {
      if (!validAgency(q, code, district)) return false;
      const full = agencyArea(code, district, group.slug), local = agencyArea(code, district, q.slug);
      if ((local?.parent || q.slug) !== (full?.parent || group.slug) || full && local && group.slug !== q.slug) return false;
    }
    const bands = q.bands || [{ ...q, band: q.singleBand }];
    return bands.every(b => {
      const all = sliceSale(group, source, b.band);
      return all && b.count <= all.count && b.first >= all.first && b.last <= all.last &&
        (b.count < all.count || b.value === all.value && b.meanArea === all.meanArea &&
          b.first === all.first && b.last === all.last);
    });
  }

  function validBands(group, source, code, district) {
    if (!group) return true;
    const rows = group.bands;
    if (group.singleBand !== undefined) {
      return source !== "deal" && rows === undefined && bandFits(group.singleBand, group.meanArea, .051);
    }
    if (rows === undefined) return true;
    if (!Array.isArray(rows) || rows.length < (source === "deal" ? 1 : 2) ||
        rows.length > saleAreas.length || group.partialPlate) return false;
    let previous = -1, count = 0, area = 0;
    const ids = [];
    // The overall median and an area band's newest observation can
    // originate from the district and its one reviewed submarket.
    const local = source === "ijSale" && agencyArea(code, district, group.slug);
    let board = local ? group.slug : "";
    for (const b of rows) {
      if (!sale(b) || b.band <= previous || !bandFits(b.band, b.meanArea,
          .051 + (source === "deal" ? .51 / b.count : 0))) return false;
      const t = sliceSale(group, source, b.band);
      if (source === "deal") {
        if (!validDeal(t) || t.channels > group.channels) return false;
      } else {
        if (t.first < group.first || t.last > group.last) return false;
        if (source === "contract") {
          if (!validContract(t, code)) return false;
          if (signedId(group.id)) ids.push(t.id, ...t.more || []);
          else if (t.id !== group.id) return false;
        } else if (source === "centanet") {
          if (!validCentanet(t, code)) return false;
        } else {
          if (!validAgency(t, code, district)) return false;
          const area = agencyArea(code, district, t.slug);
          if ((area?.parent || t.slug) !== (local?.parent || group.slug)) return false;
          if (area && board && board !== t.slug) return false;
          if (area) board = t.slug;
        }
      }
      previous = b.band;
      count += b.count;
      area += b.meanArea * b.count;
    }
    if (count !== group.count || Math.abs(area - group.meanArea * count) >
        count * .101 + (source === "deal" ? .51 * (rows.length + 1) : 0)) return false;
    if (source !== "deal" && (!rows.some(b => b.first === group.first) || !rows.some(b => b.last === group.last))) return false;
    if (ids.length && (new Set(ids).size !== count || ![group.id, ...group.more || []].every(id => ids.includes(id)))) return false;
    const prices = rows.map(t => t.value);
    return within(group.value, Math.min(...prices) - 1, Math.max(...prices) + 1);
  }

  // An operating report discloses rents for qualifying units. It is not
  // an open-market listing or an offer for every building on the parcel.
  function validProgram(p) {
    if (!["人才配售", "公共租赁", "保障性租赁", "定向配租", "安居房项目", "保障房计划"].includes(p?.kind) ||
        !text(p.note) || !day(p.date) || typeof p.url !== "string") return false;
    const op = p.operation;
    if (op === undefined) {
      return /^https:\/\/(?:(?:www|zjj)\.sz|www\.(?:szns|szlhq|szgm|szft|lg))\.gov\.cn\/[a-z0-9_./-]+(?:\.html|\.pdf(?:#page=\d+)?)$/.test(p.url);
    }
    if (!["公共租赁", "保障性租赁"].includes(p.kind) || !["期内签约", "期末在租"].includes(op?.basis) ||
        !within(op.rate, 1, 500) || Math.round(op.rate * 100) / 100 !== op.rate ||
        typeof op.period !== "string" || !/^20\d{2}Q[1-4]$/.test(op.period)) return false;
    const end = Date.UTC(Number(op.period.slice(0, 4)), Number(op.period.at(-1)) * 3, 0);
    const lag = (epoch(p.date) - end) / 86400000;
    const pdf = /^https:\/\/(?:disc\.static\.szse\.cn\/disc\/disk03\/finalpage\/(\d{4}-\d\d-\d\d)\/[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}|static\.cninfo\.com\.cn\/finalpage\/(\d{4}-\d\d-\d\d)\/\d{10})\.PDF#page=[1-9]\d{0,2}$/.exec(p.url);
    return lag > 0 && lag <= 120 && !!pdf && (pdf[1] || pdf[2]) === p.date;
  }

  function operationText(op) {
    return op ? `${op.period.slice(0, 4)} 年第 ${op.period.at(-1)} 季度 · ${op.basis}均价 ${op.rate.toFixed(2)} 元/㎡·月` : "";
  }

  // A usage note describes the project. It is never a transaction or a
  // licence to apply a particular rent, tenure or mortgage to every unit.
  // Published in 2021. Never include these figures in the live price
  // selection, nearby observations or sample counts.
  const saleEdition = Object.freeze({
    published: "2021-02-08",
    notice: "https://zjj.sz.gov.cn/xxgk/tzgg/content/post_10193067.html",
    source: "https://zjj.sz.gov.cn/attachment/0/749/749839/10193067.pdf",
  });

  // Final serial number in each district in the original attachment.
  const saleSections = [[710, "罗湖"], [1429, "福田"], [2128, "南山"], [2294, "盐田"], [2723, "宝安"],
    [3280, "龙岗"], [3498, "龙华"], [3536, "坪山"], [3566, "光明"], [3594, "大鹏"], [3595, "前海"]];

  function validSaleGuide(g, code, district) {
    if (!positive(g?.number) || code !== "sz" || !district ||
        saleSections.find(([end]) => end >= g.number)?.[1] !== district) return false;
    return g.page === 1 + Math.floor((g.number + 9) / 43) && typeof g.street === "string" &&
      /^[\u4e00-\u9fff]{1,3}$/.test(g.street) && within(g.value, 16100, 132000) && g.value % 100 === 0;
  }

  const gzRentPdf = "https://zfcj.gz.gov.cn/attachment/7/7994/7994412/10744919.pdf";
  const zsRentPdf = "https://jsj.zs.gov.cn/attachment/0/575/575092/2476771.pdf";
  const jmRentPdf = "https://www.jiangmen.gov.cn/attachment/0/366/366103/3439399.pdf";
  const rentPublications = {
    gz: { year: 2025, source: gzRentPdf, pages: 69, rows: 5344, sections: 222, max: 200 },
    zs: { year: 2024, source: zsRentPdf, pages: 69, rows: 1442, sections: 69, max: 60 },
    jm: { year: 2025, source: jmRentPdf, pages: 35, rows: 1140, sections: 35, max: 30 },
  };

  function rentPublication(code) {
    return Object.hasOwn(rentPublications, code) ? rentPublications[code] : null;
  }

  function guideYear(code) {
    return code === "sz" ? 2022 : rentPublication(code)?.year ?? null;
  }

  // PDF 页码包括封面和目录。只纳入住宅表，后续的公寓、商业等不套给住宅。
  const jmPages = [
    [26, 33, "蓬江", "白沙街道"], [34, 38, "蓬江", "环市街道"], [39, 39, "蓬江", "潮连街道"],
    [40, 41, "蓬江", "棠下镇"], [42, 42, "蓬江", "杜阮镇"], [43, 45, "蓬江", "荷塘镇"],
    [46, 49, "江海", "江南街道"], [50, 52, "江海", "外海街道"], [53, 54, "江海", "礼乐街道"],
    [55, 60, "新会", "会城街道"],
  ];

  const gzPages = { 荔湾: [7, 12], 越秀: [13, 21], 海珠: [22, 29], 天河: [30, 36],
    白云: [37, 43], 黄埔: [44, 49], 番禺: [50, 56], 花都: [57, 61],
    南沙: [62, 65], 增城: [66, 72], 从化: [73, 75] };

  const zsPages = { 石岐: [13, 18], 东区: [21, 25], 南区: [30, 32], 西区: [35, 39],
    板芙: [43, 44], 大涌: [46, 48], 东凤: [51, 53], 阜沙: [55, 56], 港口: [58, 59],
    古镇: [61, 62], 横栏: [64, 65], 黄圃: [67, 68], 民众: [70, 71], 南朗: [73, 75],
    南头: [77, 78], 三角: [81, 82], 三乡: [85, 88], 沙溪: [92, 94], 神湾: [98, 98],
    坦洲: [100, 102], 五桂山: [108, 109], 小榄: [111, 116], 火炬开发区: [120, 124], 翠亨新区: [130, 130] };

  function validGuide(g, code, district) {
    if (!text(g?.street) || !positive(g.page) || !Array.isArray(g.values) ||
        g.values.length !== 3 || !g.values.some(positive) ||
        !g.values.every(v => v === null || (positive(v) && v <= (rentPublication(code)?.max ?? 600)))) return false;
    if (code === "sz") return g.page <= 432;
    if (code === "jm") return jmPages.some(([first, last, area, street]) =>
      district === area && g.street === street && within(g.page, first, last));
    if (code !== "gz" && code !== "zs") return false;
    const ranges = code === "gz" ? gzPages : zsPages;
    const range = Object.hasOwn(ranges, district) && ranges[district];
    if (!range || !within(g.page, range[0], range[1])) return false;
    if (code === "zs") {
      const key = g.street.split("-")[0].replace(/(?:街道|镇)$/, "").replace(/^石岐区$/, "石岐");
      return key === district && /(?:镇|街道|区|小榄镇-东升片)$/.test(g.street);
    }
    return /(?:街|镇|园区|园|街道|区)$/.test(g.street);
  }

  const detachedUse = t => t?.kind === "独栋住宅" || t?.kind === "别墅地块";
  function validUsage(t, code, osmId) {
    if (code === "dg") return t?.kind === "用途核查" && text(t.source) && text(t.note) &&
      t.location === "https://ssl.dg.gov.cn/gkmlpt/content/4/4534/post_4534561.html" &&
      t.url === "https://nr.dg.gov.cn/attachment/0/131/131717/3897242.pdf#page=17";
    if (code !== "sz" || t?.location !== undefined) return false;
    if (osmId === 1393173554) return t?.kind === "别墅地块" && text(t.note) && text(t.source) &&
      t.url === "https://bol.szhome.com/house/4165.htm";
    if (osmId === 1289612315) return t?.kind === "用途核查" && text(t.note) && text(t.source) &&
      t.url === "https://m.fang.com/xiaoqu/strategy/sz/2810212792.html";
    if (detachedUse(t)) {
      if (!text(t.note) || !text(t.source)) return false;
      if (t.kind === "别墅地块") return Number.isSafeInteger(osmId) && osmId > 0 &&
        t.url === "https://www.openstreetmap.org/way/" + osmId;
      return osmId === 1300923822 && t.url === "https://shenzhen.leyoujia.com/xq/detail/8844.html";
    }
    if (osmId === 1382226461) return t?.kind === "集中租赁" && text(t.note) && text(t.source) &&
      t.url === "https://static.cmfchina.com/fundarticle/20250926/20018640492623.pdf#page=350";
    if (osmId === 1382226872) return t?.kind === "集中租赁" && text(t.note) && text(t.source) &&
      t.url === "https://reportdocs.static.szse.cn/UpFiles/GsptFiles/mjsms/84ED82F1D651449D990A874544601FE5.pdf#page=95";
    return ["企业租约", "集中租赁", "用途核查", "公寓与商业", "分期成交", "城市更新", "城中村核对", "服务公寓", "新房备案"].includes(t?.kind) && text(t.note) && text(t.source) &&
      typeof t.url === "string" && t.url.length <= 220 &&
      /^https:\/\/(?:www\.hkexnews\.hk|disc\.static\.szse\.cn|static\.cninfo\.com\.cn|(?:zjj|www|qh|swj|wtl)\.sz\.gov\.cn|(?:www|sz\.newhouse)\.fang\.com|bol\.szhome\.com|cm\.aden1872\.com|haofangwang\.com|sz\.dushiquan\.net|www\.szns\.gov\.cn|www\.sznews\.com)\/[a-z0-9_./-]+(?:#page=[1-9]\d{0,3})?$/i.test(t.url);
  }

  function validDeal(d) {
    return !!d && sale(d) && positive(d.channels) && d.channels <= d.count &&
      text(d.name) && within(d.meanArea, 15, 1000) && within(d.value, 8000, 300000);
  }

  function askBand(q, band) {
    if (band < 0 || q?.singleBand === band) return q;
    return q?.bands?.find(b => b.band === band);
  }

  function validAskExample(q, sample) {
    // 苏找房未公开室数，仅此来源可缺该字段，禁止补写成零室或猜测户型。
    if (!sample || (q.source === "suBoard" ? sample.rooms !== undefined : !positive(sample.rooms) || sample.rooms > 8) ||
        !positive(sample.amount) || !within(sample.amount, q.min, q.max) ||
        !within(sample.area, 15, 1000) || !day(sample.date) || sample.date < q.first || sample.date > q.last ||
        (q.count === 1 && Math.abs(sample.area - q.medianArea) > .051)) return false;
    const band = q.singleBand ?? q.band;
    if (band !== undefined && areaBand(sample.area) !== band) return false;
    // Older 幸福里 exports did not retain the total. Never invent one by
    // multiplying a rounded price by the size of the listing.
    if (sample.comparable !== undefined) {
      const ref = sample.comparable;
      if (q.source !== "nbBoard" || !ref || !nbSaleAmount(ref.area, ref.total, ref.unit)) return false;
    }
    if (sample.total === undefined) return q.source === undefined;
    if (q.source === "suBoard") return suBoardPrice(q.id, sample.area, sample.total) &&
      Math.round(sample.total * 10000 / sample.area) === sample.amount &&
      Date.parse(q.at) - Date.parse(sample.date) <= 90 * 86400000;
    if (q.source === "nbBoard") return nbBoardPrice(q.id, sample.rooms, sample.area, sample.amount, sample.total, false);
    if (!(sample.total > 0 && Number.isFinite(sample.total))) return false;
    const delta = Math.abs(sample.total * 10000 / sample.area - sample.amount);
    if (q.source === "agency") return agencySaleQuote({ ...sample, id: q.id });
    if (q.source === "njBoard") return njBoardPrice(q.id, sample.rooms, sample.area, sample.total, false) &&
      Math.round(sample.total * 10000 / sample.area) === sample.amount;
    if (q.source === "fang") return delta < 3;
    if (q.source === "kfang") return delta <= (sample.amount % 100 === 0 ? 51 : 2);
    return delta * sample.area <= Math.max(5000, sample.total * 50) + .001;
  }

  function validAskSource(q) {
    switch (q.source) {
      case "fang": return !!q.fang && fangId(q.id);
      case "suBoard": return !!q.suBoard && suBoardId(q.id);
      case "njBoard": return !!q.njBoard && njBoardId(q.id);
      case "nbBoard": return !!q.nbBoard && nbBoardId(q.id);
      case "kfang": return !!q.kfang && kfangId(q.id);
      case "agency": return !!q.agency && agencySaleId(q.id);
      case undefined: return id(q.id) && xflSaleCount(q) > 0;
      default: return false;
    }
  }

  // 逐套引用与所属组共用校验。禁止把整组示例的来源、时段或室数
  // 套在另一套房上。地铁和小区列表可共用页面，其他平台一套一个编号。
  function fitsAsk(q, x) {
    if (!x || typeof x !== "object" || Array.isArray(x) ||
        x.desktop !== undefined && (x.desktop !== true || x.source !== "fang")) return false;
    const meta = { ...q, source: x.source, id: x.id };
    return validAskSource(meta) && validAskExample(meta, x.example) &&
      (x.source !== "agency" || (stationSaleId(x.id) ? q.byStation > 0 : q.agency > (q.byStation || 0)));
  }

  function validAskEdges(q) {
    // 旧分片只保留一套示例。
    if (q.low === undefined && q.high === undefined) return true;
    if (!q.example || q.count < 2 || (q.low !== undefined) !== (q.example.amount > q.min) ||
        (q.high !== undefined) !== (q.count === 2 || q.example.amount < q.max)) return false;
    if (q.low !== undefined && (!fitsAsk(q, q.low) || q.low.example.amount !== q.min || q.count < 3)) return false;
    if (q.high !== undefined && (!fitsAsk(q, q.high) || q.high.example.amount !== q.max)) return false;
    const units = [q, q.low, q.high].filter(Boolean);
    const refs = new Set();
    let agency = 0, station = 0;
    for (const x of units) {
      const k = x.source;
      if (k === "agency") {
        if (stationSaleId(x.id)) station++;
        else agency++;
      } else {
        const ref = k + "/" + x.id;
        if (refs.has(ref)) return false;
        refs.add(ref);
        if (units.filter(t => t.source === k).length > (k ? q[k] : xflSaleCount(q))) return false;
      }
    }
    if (station > (q.byStation || 0) || agency > (q.agency || 0) - (q.byStation || 0)) return false;
    if (q.count === 2) {
      const a = q.example, b = q.high.example;
      return a.amount === q.min && q.value === Math.round((q.min + q.max) / 2) &&
        Math.abs((a.area + b.area) / 2 - q.medianArea) <= .051 &&
        [a.date, b.date].includes(q.first) && [a.date, b.date].includes(q.last) &&
        (a.amount !== b.amount || a.area !== b.area || a.rooms !== b.rooms);
    }
    return true;
  }

  function validSaleSites(h) {
    const detached = h.usage?.kind === "独栋住宅";
    const valid = q => {
      if (!q?.fang) return true;
      return [q, q.low, q.high].every(x => {
        if (!x) return true;
        if (siteRules.example(h, x) === null) return false;
        if (!detached) return true;
        const t = x.example;
        return x.source === "fang" && !x.desktop && t && t.rooms >= 3 && within(t.area, 120, 800) &&
          Math.round(10000 * t.total / t.area) === t.amount;
      });
    };
    const matching = q => !q || valid(q) && (!q.bands || q.bands.every(valid));
    return matching(h.ask) && Object.values(h.recent || {}).every(g => matching(g.ask));
  }

  function validAsk(q, code, nested = false) {
    if (!sale(q) || !range(q) || !observed(q) ||
        (q.fang !== undefined && (!isReviewedCity(code) || !positive(q.fang) || q.fang > q.count)) ||
        (q.suBoard !== undefined && (code !== "suzhou" || !positive(q.suBoard))) ||
        (q.nbBoard !== undefined && (code !== "nb" || !positive(q.nbBoard))) ||
        (q.njBoard !== undefined && (code !== "nanjing" || !positive(q.njBoard))) ||
        (q.kfang !== undefined && (!kfangCities.has(code) || !positive(q.kfang))) ||
        (q.agency !== undefined && (!rentalDistricts.has(code) || !positive(q.agency))) || xflSaleCount(q) < 0 ||
        (q.byStation !== undefined && (!positive(q.byStation) || !q.agency || q.byStation > q.agency || !agencyAreas.has(code))) ||
        (stationSaleId(q.id) && !q.byStation) ||
        (q.agency && q.byStation === q.agency && q.source === "agency" && !stationSaleId(q.id)) ||
        (q.desktop !== undefined && (q.desktop !== true || q.source !== "fang")) ||
        !validAskSource(q) || !validAskEdges(q) ||
        !dateRange(q, 365) || !within(q.medianArea, 15, 1000) ||
        ((q.example !== undefined || q.kfang || q.agency || q.njBoard || q.nbBoard || q.suBoard) && !validAskExample(q, q.example)) ||
        q.min < (code === "sz" ? 8000 : 1000) || q.max > (code === "sz" ? 300000 : 400000) ||
        !positive(q.min) || !positive(q.max) || (q.count === 1 && q.min !== q.max)) return false;
    if (nested) return q.bands === undefined && q.singleBand === undefined && bandFits(q.band, q.medianArea, .051);
    if (q.singleBand !== undefined) return q.bands === undefined && bandFits(q.singleBand, q.medianArea, .051);
    const groups = q.bands;
    if (groups === undefined) return true;
    if (!Array.isArray(groups) || groups.length < 2 || groups.length > saleAreas.length ||
        !groups.every((b, i) => validAsk(b, code, true) && (!i || b.band > groups[i - 1].band) &&
          b.at <= q.at && (b.since || b.at) >= (q.since || q.at))) return false;
    for (const x of [q, q.low, q.high]) {
      if (!x?.example) continue;
      const own = groups.find(b => b.band === areaBand(x.example.area));
      if (!own || !fitsAsk(own, x)) return false;
    }
    const extremes = (key, sort) => groups.map(b => b[key]).sort(sort);
    const price = extremes("value", (a, b) => a - b);
    return groups.reduce((n, b) => n + b.count, 0) === q.count &&
      groups.reduce((n, b) => n + (b.byStation || 0), 0) === (q.byStation || 0) &&
      otherSaleSources.every(key => groups.reduce((n, b) => n + (b[key] || 0), 0) === (q[key] || 0)) &&
      Math.min(...groups.map(b => b.min)) === q.min && Math.max(...groups.map(b => b.max)) === q.max &&
      extremes("first")[0] === q.first && extremes("last").at(-1) === q.last &&
      groups.some(b => b.at === q.at) && within(q.value, price[0] - 1, price.at(-1) + 1);
  }

  // Ages refer to the last local review day of the respective series.
  // Changing clocks, time zones or reopening a snapshot cannot move the
  // cutoff. Use the same day for the rent per m² and all bedroom groups.
  const offerWindows = [30, 90];
  const leaseAnchor = h => [h.rent, ...Object.values(h.layouts || {})]
    .reduce((d, g) => hasDates(g) && g.at > d ? g.at : d, "");
  const inWindow = (date, end, days) => within(epoch(end) - epoch(date), 0, days * 86400000);

  function windowGroup(q, subset, end, days) {
    if (!q?.last || !inWindow(q.last, end, days)) return undefined;
    return inWindow(q.first, end, days) ? q : subset;
  }

  function forWindow(h, days, kind) {
    if (!h || !offerWindows.includes(days)) return h;
    const part = h.recent?.[days], result = { ...h };
    if (kind !== "rent" && kind !== "room") result.ask = windowGroup(h.ask, part?.ask, h.ask?.at, days);
    if (!kind || kind === "room") result.shared = windowGroup(h.shared, h.shared?.recent?.[days], h.shared?.at, days);
    if (kind !== "ask" && kind !== "room") {
      delete result.entrusted;
      const end = leaseAnchor(h), groups = {};
      result.rent = windowGroup(h.rent, part?.rent, end, days);
      for (const [key, q] of Object.entries(h.layouts || {})) {
        const g = windowGroup(q, part?.[key], end, days);
        if (g) groups[key] = g;
      }
      result.layouts = Object.keys(groups).length ? groups : undefined;
    }
    return result;
  }

  // Only a group crossing a cutoff needs another aggregate. Do not allow
  // a shortcut to change the full cohort, inject older offers or move a
  // quote between size / bedroom groups.
  function withinAgencySources(sub, base) {
    const a = sub.byStation || 0, b = base.byStation || 0;
    return a <= b && (sub.agency || 0) - a <= (base.agency || 0) - b;
  }

  function withinSaleSources(sub, base) {
    return withinAgencySources(sub, base) && otherSaleSources.every(key => (sub[key] || 0) <= (base[key] || 0)) &&
      xflSaleCount(sub) <= xflSaleCount(base);
  }

  function withinGroup(sub, base, ask = false) {
    if (!sub) return true;
    if (!base?.first || sub.count > base.count || sub.min < base.min || sub.max > base.max ||
        sub.first < base.first || sub.last !== base.last || sub.at > base.at ||
        (sub.since || sub.at) < (base.since || base.at)) return false;
    if (ask) {
      if (!withinSaleSources(sub, base)) return false;
      if (sub.singleBand !== undefined || sub.bands) {
        for (let band = 0; band < saleAreas.length; band++) {
          const a = askBand(sub, band), b = askBand(base, band);
          if (a && (!b || a.first < b.first || a.last !== b.last || a.count > b.count ||
              a.min < b.min || a.max > b.max || !withinSaleSources(a, b))) return false;
        }
      }
      return true;
    }
    const part = layoutAreas(sub), full = layoutAreas(base);
    if (part && full && (part.count > full.count || part.min < full.min || part.max > full.max)) return false;
    return hasDates(sub) && withinAgencySources(sub, base) && rentChannels.every(k => (sub[k] || 0) <= (base[k] || 0));
  }

  function validRecent(h, code) {
    if (h.recent === undefined) return true;
    if (!h.recent || Array.isArray(h.recent) || typeof h.recent !== "object" ||
        !Object.keys(h.recent).length || !Object.keys(h.recent).every(k => offerWindows.map(String).includes(k))) return false;
    let longer = h;
    const rentEnd = leaseAnchor(h);
    for (const days of [90, 30]) {
      const part = h.recent[days];
      if (part !== undefined && (!part || Array.isArray(part) || typeof part !== "object" ||
          !Object.keys(part).length || !Object.keys(part).every(k => ["ask", "rent", ...layoutKeys].includes(k)))) return false;
      for (const key of ["ask", "rent", ...layoutKeys]) {
        const base = key === "ask" || key === "rent" ? h[key] : h.layouts?.[key];
        const anchor = key === "ask" ? base?.at : rentEnd;
        const crosses = !!base?.last && inWindow(base.last, anchor, days) && !inWindow(base.first, anchor, days);
        const group = part?.[key];
        if (crosses ? !group || group.count >= base.count || !inWindow(group.first, anchor, days) : group !== undefined) return false;
      }
      const selected = forWindow(h, days);
      if ((selected.ask && !validAsk(selected.ask, code)) || !withinGroup(selected.ask, longer.ask, true) ||
          (selected.rent && !validRent(selected.rent)) || !withinGroup(selected.rent, longer.rent) ||
          (selected.layouts && !validLayouts(selected))) return false;
      for (const [key, group] of Object.entries(selected.layouts || {})) {
        const parent = longer.layouts?.[key];
        if (!withinGroup(group, parent)) return false;
        for (let i = 0; i < saleAreas.length; i++) {
          if (!withinGroup(layoutBand(group, i), layoutBand(parent, i))) return false;
        }
      }
      longer = selected;
    }
    return true;
  }

  // Warnings are deliberately outside the set of priced homes. Even if a
  // notice is the only record for a parcel, it can never supply a price.
  function validPriceNotices(rows, code, city) {
    if (rows === undefined) return true;
    if (!Array.isArray(rows) || !rows.length || rows.length > 4000) return false;
    const seen = new Set();
    for (const row of rows) {
      if (!row || !Number.isSafeInteger(row.id) || !row.id || seen.has(row.id) || !text(row.name) ||
          !text(row.sk) || !row.sk.startsWith(city + "|") || row.sk.split("|").length !== 2 || !row.sk.split("|")[1] ||
          !row.issues || typeof row.issues !== "object" || Array.isArray(row.issues) ||
          Object.keys(row).length !== 4 || !Object.keys(row.issues).length) return false;
      seen.add(row.id);
      for (const [kind, at] of Object.entries(row.issues)) {
        if (!day(at) || !(kind === "ask" || kind === "rent" || kind === "datedRent" || kind === "noProject" || kind === "contract" ||
            (["centanet", "tenure", "salePlace", "saleName", "phaseMix"].includes(kind) && code === "sz") ||
            (["ijSale", "ijArea", "ijRent", "ijPlace"].includes(kind) && agencyAreas.has(code)))) return false;
      }
    }
    return true;
  }

  function quarterScope(p) {
    return p?.districts ? "深圳经纪统计仅含" + p.districts.join("、") + "，其他区只列可核日期的逐笔成交。" : "";
  }

  function validLinks(names, original) {
    return Array.isArray(names) && names.length > 0 && names.length <= 80 &&
      names.every((n, j) => eligibleLookupName(n) && n !== original && (!j || names[j - 1] < n));
  }

  function validHints(rows, city) {
    if (rows === undefined) return true;
    return Array.isArray(rows) && rows.length > 0 && rows.length <= 4000 && rows.every((row, i) =>
      Number.isSafeInteger(row?.id) && row.id !== 0 && (!i || rows[i - 1].id < row.id) &&
      text(row.sk) && row.sk.startsWith(city + "|") && row.sk.split("|").length === 2 && row.sk.split("|")[1] &&
      text(row.name) && validLinks(row.otherNames, row.name) && Object.keys(row).length === 4);
  }

  function validHeader(data, code, city, lookupToken) {
    const directory = lookupToken !== undefined;
    if (directory) {
      if (typeof lookupToken !== "string" || !data || data.token !== lookupToken || !/^[a-f0-9]{24}$/.test(lookupToken) ||
          data.notices !== undefined || data.nameHints !== undefined || data.lookup !== undefined || !isReviewedCity(code)) return false;
    } else if (data?.token !== undefined ||
        data?.lookup !== undefined && (typeof data.lookup !== "string" || !/^[a-f0-9]{24}$/.test(data.lookup))) return false;
    if (!data || data.schema !== 1 || data.code !== code || !/^[a-z]+$/.test(code) ||
        data.city !== city || !text(city) || !day(data.osm) ||
        !Array.isArray(data.homes) || !directory && !data.homes.length || data.homes.length > 40000) return false;
    if (data.period && (city !== "深圳" || !period(data.period))) return false;
    if (data.qPeriod !== undefined && (code !== "sz" || !period(data.qPeriod) ||
        data.qPeriod.start !== saleQuarter.start || data.qPeriod.end !== saleQuarter.end)) return false;
    const zones = data.qPeriod?.districts;
    if (zones !== undefined && (!Array.isArray(zones) || !zones.length || zones.length > 10 ||
        zones.some(s => typeof s !== "string" || !/^[\u3400-\u9fff]{2,4}$/.test(s) || s === "未分区") ||
        new Set(zones).size !== zones.length)) return false;
    if (data.nameHints !== undefined && !data.lookup) return false;
    return validPriceNotices(data.notices, code, city) && validHints(data.nameHints, city);
  }

  // Older releases omitted the station count. Allow those homes for
  // comparisons, but reject partially upgraded groups and area bands.
  function validStationCounts(h, code) {
    let legacy;
    const supported = agencyAreas.has(code);
    const check = q => {
      if (!q?.agency) return true;
      const missing = q.byStation === undefined;
      if (legacy !== undefined && missing !== legacy) return false;
      legacy = missing;
      if (!supported && (q.byStation || [q.example, q.low, q.high].some(x =>
        x?.source === "agency" && x.id.startsWith("subway/")))) return false;
      return !q.bands || q.bands.every(check);
    };
    return check(h.rent) && Object.values(h.layouts || {}).every(check) &&
      Object.values(h.recent || {}).every(slice => check(slice.rent) && layoutKeys.every(k => check(slice[k])));
  }

  // Only price-dispersion notices are scoped to a single channel.
  // Conflicting uses, places or names still disqualify the whole record.
  const holdCategories = Object.freeze({ ask: "出售挂牌", rent: "整租挂牌", contract: "房天下签约", centanet: "中原成交",
    ijSale: "我爱我家买卖成交", ijRent: "我爱我家租赁签约" });
  function priceHolds(value) {
    return !!value && typeof value === "object" && !Array.isArray(value) &&
      Object.keys(value).length > 0 && Object.entries(value).every(([k, date]) => Object.hasOwn(holdCategories, k) && day(date));
  }
  const directoryKeys = new Set("sk name deal qDeal contract centanet ijSale ijRents xfl ask rent layouts entrusted recent held".split(" "));
  const directoryNorm = typeof module !== "undefined" && module.exports ?
    module.require("./community_math").normalizeCommName : normalizeCommName;

  const numericMatch = typeof module !== "undefined" && module.exports ?
    module.require("./community_math").sameNumberedName : sameNumberedName;

  function eligibleLookupName(name) {
    if (typeof name !== "string" || name !== name.trim() || name.length < 3 || name.length > 42 ||
        (name.match(/[\u3400-\u9fff]/gu) || []).length < 2 || noEstimate(name) ||
        directoryNorm(name).length < 3) return false;
    // Truncation, free text, individual units and non-residential names
    // cannot be resolved by a verified polygon in this directory.
    if (/[\p{C}<>@|;；：:￥/\\…]|\d{7,}|\.{2,}|^其他|未知|未分区|暂无|待定|待售|公寓出租|精装|直租|房东|单元/u.test(name) ||
        /(?:栋|幢|房源|租金|楼栋|市场|写字间|路口|公寓房|车场|隔断|实业公司|\d+号楼|\d+室|医疗科技楼)$|^第?\d+号楼/u.test(name) ||
        /宿舍|公租房|保障房|人才房|厂房|写字楼|办公|商用|商业|商住|商铺|铺面|商务公寓|商贸城|大市场|市场配套|产业园|酒店|别墅|车位|车库|工业区|自建房|宅基地|回迁房|城中村/u.test(name)) return false;
    let depth = 0;
    for (const c of name) {
      if (c === "(" || c === "（") depth++;
      if ((c === ")" || c === "）") && --depth < 0) return false;
    }
    return depth === 0;
  }

  function validNameOnly(h, seen) {
    if (h.sk.split("|").length !== 2 || !/^[\u3400-\u9fff]{1,14}$/u.test(h.sk.split("|")[1]) ||
        !eligibleLookupName(h.name) || Object.keys(h).some(k => !directoryKeys.has(k) || !h[k])) return false;
    const held = h.held;
    if (held && (!priceHolds(held) || held.ask && (h.ask || h.xfl) || held.rent && (h.rent || h.layouts) ||
        held.contract && h.contract || held.centanet && h.centanet || held.ijSale && h.ijSale || held.ijRent && h.ijRents)) return false;
    const key = directoryNorm(h.name);
    if (seen.has(key)) return false;
    seen.add(key);
    if (h.ijRents && !Array.isArray(h.ijRents)) return false;
    for (const g of [h.deal, h.qDeal, h.contract, h.centanet, h.ijSale, ...h.ijRents || []]) {
      if (g && (g.name !== h.name || g.partialPlate || g.omitted)) return false;
    }
    const eligible = g => hasDates(g) || !!g?.shBoard;
    if (h.layouts && !Object.values(h.layouts).every(eligible)) return false;
    return !h.rent || eligible(h.rent);
  }

  function validPublicRental(h, code, basic) {
    if (h.entrusted === undefined && !basic.some(g => g.shBoard)) return true;
    if (code !== "sh" || h.ids && h.ids.length !== 1 || h.usage || h.village || h.program ||
        h.held?.rent || h.sk === "上海|浦东" || !shDistrict(h.sk.slice(3).replace(/^浦东新$/, "浦东"))) return false;
    const extra = h.entrusted;
    if (extra !== undefined && (!extra || Array.isArray(extra) || !basic.length || basic.some(g => g.shBoard) ||
        Object.keys(extra).some(k => !["rent", "layouts"].includes(k)) ||
        !validRent(extra.rent) || extra.layouts !== undefined && !validLayouts(extra))) return false;
    const view = entrustedGroup(h);
    if (!view?.rent?.shBoard) return false;
    const groups = [view.rent, ...Object.values(view.layouts || {}).flatMap(g => [g, ...g.bands || []])];
    const samples = new Map();
    for (const g of groups) {
      if (g.shBoard !== g.count || g.at > view.rent.at || (g.since || g.at) < (view.rent.since || view.rent.at)) return false;
      for (const x of [g.example, g.low, g.high]) {
        if (!x) continue;
        if (!validMandate(g, x) || x.mandate.end < view.rent.at) return false;
        const value = [x.rooms, x.area, x.amount, x.mandate.start, x.mandate.end, x.mandate.type].join("|");
        if (samples.has(x.id) && samples.get(x.id) !== value) return false;
        samples.set(x.id, value);
      }
    }
    return samples.size <= view.rent.count;
  }

  const validPoint = p => Array.isArray(p) && p.length === 2 && p.every(Number.isSafeInteger) &&
    within(p[0], 7200000, 13600000) && within(p[1], 1500000, 5500000);

  function validRows(data, seen, from, end, directory = false) {
    const { code, city } = data;
    for (let i = from; i < end; i++) {
      const h = data.homes[i];
      if (!text(h?.name) || !text(h.sk) || !h.sk.startsWith(city + "|") || !h.sk.split("|")[1] ||
          (directory ? !validNameOnly(h, seen) : !Array.isArray(h.ids) || !h.ids.length || h.ids.length > 120) ||
          !(h.deal || h.qDeal || h.contract || h.centanet || h.ijSale || h.ijRents || h.ask || h.rent || h.layouts || h.shared || h.guide || h.saleGuide || h.board || h.trend || h.pastTrend || h.village || h.program || h.usage)) return false;
      // 仅有园区标签、无地块依据的项目只能留在按名查询里。
      if (h.sk === "苏州|" + park.area && (code !== "suzhou" || !directory || park.ref(h.name) ||
          h.deal || h.centanet || h.qDeal || h.xfl || h.offerName)) return false;
      if (h.otherNames !== undefined && (directory || !validLinks(h.otherNames, h.name))) return false;
      for (const osm of h.ids || []) {
        if (!Number.isSafeInteger(osm) || !osm || seen.has(osm)) return false;
        seen.add(osm);
      }
      if (h.board !== undefined && !validBoard(h.board, code)) return false;
      if (h.trend !== undefined && (h.usage || h.program || h.village || noEstimate(h.name) || !validTrend(h.trend, code))) return false;
      if (h.pastTrend !== undefined && (directory || h.ids.length !== 1 || h.usage || h.program || h.village || h.trend ||
        noEstimate(h.name) || !validPastTrend(h.pastTrend, code) ||
        h.name.replace(/[ ·]/g, "") !== h.pastTrend.name.replace(/[ ·]/g, ""))) return false;
      if (h.centanet !== undefined && !validCentanet(h.centanet, code)) return false;
      if (h.ijSale !== undefined && !validAgency(h.ijSale, code, h.sk.split("|")[1])) return false;
      if (h.ijRents !== undefined && (!Array.isArray(h.ijRents) || !h.ijRents.length || h.ijRents.length > 6 ||
          !h.ijRents.every((g, j) => validAgency(g, code, h.sk.split("|")[1], true) &&
          (!j || h.ijRents[j - 1].rooms < g.rooms)))) return false;
      if (h.contract !== undefined && !validContract(h.contract, code)) return false;
      if (h.deal && (!data.period || !validDeal(h.deal))) return false;
      if (h.qDeal !== undefined && (!data.qPeriod || !validDeal(h.qDeal) || h.qDeal.quarter !== undefined ||
          data.qPeriod.districts && !data.qPeriod.districts.includes(h.sk.split("|")[1]) ||
          !validBands(h.qDeal, "deal", code, h.sk.split("|")[1]))) return false;
      if (h.partSales !== undefined || h.usage?.kind === "分期成交") {
        const parts = h.partSales;
        if (h.usage?.kind !== "分期成交" || !data.period || !Array.isArray(parts) ||
            h.ask || h.deal || h.qDeal || h.contract || h.centanet || h.ijSale || h.board || h.trend ||
            parts.length < 2 || parts.length > 8 || !parts.every(d => validDeal(d) && d.name !== h.name) ||
            new Set(parts.map(d => d.name)).size !== parts.length) return false;
      }
      if (h.unphased !== undefined) {
        const a = h.unphased;
        if (!h.partSales || !Array.isArray(a) || !a.length || a.length > 5 ||
            !a.every((q, j) => validAsk(q, code) && q.count === 1 && q.example && q.first === q.last &&
              q.min === q.max && q.value === q.example.amount && (!j || q.last <= a[j - 1].last)) ||
            new Set(a.map(q => (q.source || "xfl") + "/" + q.id)).size !== a.length) return false;
      }
      for (const g of [h.deal, h.qDeal]) {
        if (g && (g.omitted !== undefined || g.partialPlate !== undefined) &&
            (!positive(g.omitted) || !text(g.partialPlate) || g.partialPlate === "未知片区")) return false;
      }
      const district = h.sk.split("|")[1];
      for (const source of saleChannels) {
        if (!validBands(h[source], source, code, district) || !validQuarter(h[source], source, code, district)) return false;
      }
      if (h.numberName !== undefined && (directory || h.ids.length !== 1 || h.offerName || h.program || h.usage ||
          h.village || h.entrusted || h.rent?.shBoard || !eligibleLookupName(h.numberName) ||
          !eligibleLookupName(h.name) || !numericMatch(h.name, h.numberName))) return false;
      if (h.offerName !== undefined && (code !== "sz" || !text(h.offerName) || h.ids.length !== 1 ||
          !(h.ask || h.rent || h.layouts))) return false;
      if (h.usage?.kind === "独栋住宅" && h.ask && h.ask.fang !== h.ask.count) return false;
      if (!directory && h.held !== undefined) return false;
      if (h.ask && (!validAsk(h.ask, code) || h.ask.agency && !agencyRentalZone(code, h.sk.split("|")[1]))) return false;
      if (h.shared !== undefined && (!validRoom(h.shared, code) || h.ids.length !== 1 || h.program || h.usage ||
          noEstimate(h.name) || (h.shared.agency && !agencyRentalZone(code, h.sk.split("|")[1])))) return false;
      if (h.rent && !validRent(h.rent)) return false;
      if (h.layouts && !validLayouts(h)) return false;
      if (!validRecent(h, code) || !directory && code === "sz" && !validSaleSites(h)) return false;
      const rentalGroups = [h.rent, ...Object.values(h.layouts || {})].filter(Boolean);
      if (!validPublicRental(h, code, rentalGroups)) return false;
      if (code === "sz" && !siteRules.validLeases(h, rentalGroups)) return false;
      if (rentalGroups.some(q => q.kfang) && (!h.rent || !rentalGroups.every(q =>
          q.kfang === q.count && kfangRentLink(code, q.example)))) return false;
      if (rentalGroups.some(q => q.agency) && !validStationCounts(h, code)) return false;
      if (rentalGroups.some(q => q.nbBoard && code !== "nb" || q.njBoard && code !== "nanjing" || q.celine && code !== "sz" ||
          q.agency && !agencyRentalZone(code, h.sk.split("|")[1]) ||
          (q.anjuke || q.fang || q.wuba) && !isReviewedCity(code) || q.istay && !["sz", "bj", "sh"].includes(code))) return false;
      if (xflSaleCount(h.ask) || h.unphased?.some(xflSaleCount) || rentalGroups.some(q => !q.kfang && !q.shBoard && !hasDates(q))) {
        if (!id(h.xfl)) return false;
      } else if (h.xfl !== undefined) return false;
      if (h.center !== undefined && !validPoint(h.center)) return false;
      // A project notice can point back to one public outline without
      // populating the nearby price index or enabling price comparisons.
      if (h.reviewPoint !== undefined && (directory || h.center || h.ids.length !== 1 ||
          !(h.program || h.usage || h.village) || !validPoint(h.reviewPoint))) return false;
      if (h.usage !== undefined && (h.program || h.village || h.ids.length !== 1 || !validUsage(h.usage, code, h.ids[0]))) return false;
      if (h.program !== undefined && (code !== "sz" || !validProgram(h.program))) return false;
      if (h.village !== undefined) {
        const v = h.village;
        if (code !== "sz" || h.guide || h.ids.length !== 1 || !text(v?.street) ||
            !positive(v.page) || v.page > 205 || !Array.isArray(v.values) || v.values.length !== 4 ||
            !v.values.some(positive) || !v.values.every(n => n === null || (positive(n) && n <= 50000))) return false;
      }
      if (h.saleGuide !== undefined && (h.ids.length !== 1 || (h.usage && !detachedUse(h.usage)) || h.program || h.village || noEstimate(h.name) ||
          !validSaleGuide(h.saleGuide, code, h.sk.split("|")[1]) ||
          (h.guide && h.guide.street !== h.saleGuide.street + "街道"))) return false;
      if (code === "sz" && h.name.endsWith("商住楼") && h.rent?.anjuke &&
          (!h.guide || !h.saleGuide || h.offerName)) return false;
      if (h.guide !== undefined && !validGuide(h.guide, code, h.sk.split("|")[1])) return false;
    }
    return true;
  }

  function valid(data, code, city) {
    return validHeader(data, code, city) && validRows(data, new Set(data.nameHints?.map(h => h.id)), 0, data.homes.length);
  }

  // A name-only file has no location fields. Never let it satisfy the map
  // validator, or let a cached older file share an index with new geometry.
  function validLookup(data, code, city, token) {
    return !!token && validHeader(data, code, city, token) &&
      validRows(data, new Set(), 0, data.homes.length, true);
  }

  // Keep offline validation synchronous. In the browser, let input and
  // painting run between batches. Do not publish a partial or invalid city.
  async function validAsync(data, code, city, token) {
    if (!validHeader(data, code, city, token)) return false;
    const seen = new Set(data.nameHints?.map(h => h.id));
    let since = performance.now();
    for (let i = 0; i < data.homes.length; i += 96) {
      if (i && performance.now() - since >= 6) {
        if (globalThis.scheduler?.yield) await globalThis.scheduler.yield();
        else await new Promise(resolve => setTimeout(resolve, 0));
        since = performance.now();
      }
      if (!validRows(data, seen, i, Math.min(i + 96, data.homes.length), token !== undefined)) return false;
    }
    return true;
  }

  // A land polygon can represent a numbered building or special-purpose
  // housing. Its name alone should never turn neighbours' prices into a quote.
  function noEstimate(name) {
    const title = String(name || "").trim().replace(/\s+/g, "");
    if (/^(?:[A-Za-z]?\d{1,4}|[A-Za-z])(?:号楼|栋|幢|座|单元)$/.test(title)) return "单栋编号";
    if (/(?:宿舍(?:区|楼)?|员工公寓)$/.test(title)) return "宿舍标记";
    if (/(?:人才公寓|公共租赁住房|保障性租赁住房|公租房)(?:[一二三四五1-5]期|[东西南北]区|·.+)?$/.test(title)) return "专项住房标记";
    if (/(?:派出所|公安局|检验检疫局)$/.test(title)) return "机构标记";
    return "";
  }

  // A sale may appear on multiple portals or already be in an aggregate.
  // Prefer the broader broker sample once it is large enough. For the
  // remaining homes choose one set by count, preserving source priority on ties.
  const saleChannels = ["deal", "contract", "centanet", "ijSale"];
  const isDeal = source => saleChannels.includes(source);
  function dealKey(h) {
    if (!h) return null;
    if (h.deal?.count >= 3) return "deal";
    let best = null;
    for (const key of saleChannels) {
      if (h[key] && (!best || h[key].count > h[best].count)) best = key;
    }
    return best;
  }

  const pairedScope = mode => mode === "paired" || mode === "paired3";
  function pairedEvidence(h, min = 1) {
    if (h?.usage || !hasDates(h?.rent) || h.rent.count < min) return null;
    return choose(h, null, "observed", min);
  }

  // Keep sources mutually exclusive. Never average an asking price, a
  // transaction median and a neighbourhood estimate together.
  function choose(h, platform, mode = "auto", min = 1) {
    const key = dealKey(h), d = key && h[key], a = h?.ask;
    if (pairedScope(mode)) return pairedEvidence(h, Math.max(mode === "paired3" ? 3 : 1, min));
    if (["deals3", "verified3", "observed3"].includes(mode)) min = Math.max(3, min);
    if (mode === "deals" || mode === "deals3") return d?.count >= min ? key : null;
    if (mode === "verified" || mode === "verified3") return a?.count >= min ? "ask" : null;
    const recorded = mode === "observed" || mode === "observed3";
    if (mode !== "asking" && d?.count >= Math.max(3, min)) return key;
    if (a?.count >= Math.max(3, min)) return "ask";
    if (!recorded && platform > 0 && min === 1) return "platform";
    if (mode !== "asking" && d?.count >= min) return key;
    if (a?.count >= min) return "ask";
    if (recorded || min !== 1) return null;
    if (h?.board) return "board";
    return h?.trend ? "trend" : null;
  }

  // Diagnostic only. A large spread may reflect the mix of building
  // types, floor areas or listing dates and is not a measure of discount.
  function spread(h, platform) {
    if (!h) return null;
    const source = [
      ["公开成交", h?.deal?.value], ["平台签约", h?.contract?.value], ["中原成交", h?.centanet?.value], ["我爱我家成交", h?.ijSale?.value],
      ["在售挂牌", h?.ask?.value],
      ["平台参考", platform], ["住宅榜单", h?.board?.value], ["58 月均", h?.trend?.value],
    ];
    let low, high, min = Infinity, max = 0, n = 0;
    for (const [label, value] of source) {
      if (!Number.isFinite(value) || value <= 0) continue;
      if (value < min) { min = value; low = label; }
      if (value >= max) { max = value; high = label; }
      n++;
    }
    if (n < 2) return null;
    return { low, high, min, max, multiple: max / min };
  }
  function quoteSpread(g, kind) {
    if (!g || g.count < 2 || !(g.min > 0) || !(g.max >= g.min * 1.5)) return null;
    const label = g.kind === "room" ? "单间月租" : kind === "ask" ? "挂牌单价" : kind === "rent" ? "整租单价" : "同室数月租";
    return { high: "最高" + label, low: "最低" + label, min: g.min, max: g.max, multiple: g.max / g.min, kind };
  }
  function wideSpread(h, platform) {
    const gap = spread(h, platform);
    return gap?.multiple >= 1.5 ? gap : quoteSpread(h?.ask, "ask");
  }
  function priceGap(h) {
    return !!h?.ask && [h.deal, h.contract, h.centanet, h.ijSale].some(t => t &&
      Math.max(t.value, h.ask.value) >= 1.5 * Math.min(t.value, h.ask.value));
  }

  // Keep the units explicit. Prefer an observed total for the selected
  // number of rooms. A dated rate wins over a total of unknown age.
  function leaseFor(h, layout, scope = "auto", band = -1) {
    if (layout === "room") return h?.shared || null;
    if (!h || !layoutKeys.includes(layout)) return null;
    const total = h.layouts?.[layout];
    if (scope === "layout" || scope === "layout3") return layoutBand(total, band);
    if (scope === "auto") {
      if (total && (hasDates(total) || !hasDates(h.rent))) return total;
      // An explicit unit-price conversion is still available. The default
      // view should neither project this far nor substitute an estimate.
      if (remoteLeaseArea(h.rent, leaseSizes[layout])) return null;
    }
    return h.rent || null;
  }

  // Count each result once for the map. A sale and an asking price for the
  // same home are separate evidence, never two separate homes.
  function coverage(items, layout, scope, band = -1) {
    const c = { total: items.length, direct: 0, small: 0, wide: 0, paintedDeals: 0, paintedOffers: 0, regional: 0,
      observed: 0, robust: 0, paired: 0, paired3: 0, deals: 0, robustDeals: 0, broker: 0, contracts: 0, centanet: 0, ijSales: 0, ijRents: 0, asks: 0, both: 0, verified: 0, fang: 0, trends: 0,
      sized: 0, robustSized: 0, layout: 0, robustLayout: 0, rental: 0,
      monthly: 0, converted: 0, datedMonthly: 0, datedLayout: 0, datedSized: 0, quoted: 0, undated: 0, unmarked: 0 };
    for (const s of items) {
      const h = s.market, q = layout === "room" ? h?.shared : layoutBand(h?.layouts?.[layout], band);
      const fang = !!(s.hasFang || s.pin || h?.board);
      if (s.estimated) {
        if (s.regional) c.regional++;
      } else {
        c.direct++;
        if (s.wide) c.wide++;
        if (s.priceSource === "ask") c.paintedOffers++;
        if (isDeal(s.priceSource)) c.paintedDeals++;
        const sample = layout ? leaseFor(h, layout, scope, band) : h?.[s.priceSource];
        if (layout && sample) {
          c.quoted += sample.count;
          if (!hasDates(sample)) {
            c.undated++;
            c.unmarked += sample.count;
          } else if (sample === q) c.datedMonthly++;
          if (sample === q) c.monthly++;
          else c.converted++;
        }
        if (sample?.count < 3) c.small++;
      }
      const key = dealKey(h);
      if (key || h?.ask) {
        c.observed++;
        if (pairedEvidence(h)) c.paired++;
        if (pairedEvidence(h, 3)) c.paired3++;
      }
      if (key && h[key].count >= 3 || h?.ask?.count >= 3) c.robust++;
      if (key) c.deals++;
      if (h?.deal) c.broker++;
      if (h?.contract) c.contracts++;
      if (h?.centanet) c.centanet++;
      if (h?.ijSale) c.ijSales++;
      if (h?.ijRents) c.ijRents++;
      if (key && h[key].count >= 3) c.robustDeals++;
      if (h?.ask) c.verified++;
      if (fang) c.fang++;
      if (h?.trend) c.trends++;
      if (h?.ask || fang || h?.trend) {
        c.asks++;
        if (key) c.both++;
      }
      if (h?.rent || h?.layouts) c.rental++;
      if (h?.rent) c.sized++;
      if (h?.rent?.count >= 3) c.robustSized++;
      if (q) c.layout++;
      if (hasDates(q)) c.datedLayout++;
      if (hasDates(h?.rent)) c.datedSized++;
      if (q?.count >= 3) c.robustLayout++;
    }
    return c;
  }

  // A map link needs a single, unambiguous footprint. A nearby example
  // is independent of the stricter pool used to calculate estimates.
  function canLocate(h, source = "market") {
    if (h?.ids?.length !== 1 || h.village || h.program || h.usage || noEstimate(h.name)) return false;
    // Signed leases have their own entry point. They are never nearby
    // whole-home examples or price/rent comparables.
    if (source === "room") return !!h.shared;
    if (source === "signed") return !!h.ijRents?.length;
    return !!(dealKey(h) || h.ask || Object.values(h.layouts || {}).some(hasDates));
  }

  function needsCenter(h) {
    return !h.usage && !!(h.qDeal || comparable(h) || hasDates(h.rent) || h.rent?.shBoard || canLocate(h) || canLocate(h, "signed") || canLocate(h, "room"));
  }

  function nearbyQuote(h, layout, scope, band = -1) {
    if (layout) {
      const group = layout === "room" ? h.shared : layoutBand(h.layouts?.[layout], band);
      return hasDates(group) && group.count >= (scope === "layout3" || scope === "multi" ? 3 : 1) ?
        { source: "layout", group } : null;
    }
    if (pairedScope(scope)) {
      const source = choose(h, null, scope);
      return source ? { source, group: h[source] } : null;
    }
    const d = dealKey(h);
    const deal = d && { source: d, group: h[d] };
    if (scope === "deals3") return deal?.group.count >= 3 ? deal : null;
    if (scope === "deals") return deal;
    const offer = h.ask ? { source: "ask", group: h.ask } : null;
    if (scope === "verified3") return offer?.group.count >= 3 ? offer : null;
    if (scope === "verified" || scope === "asking") return offer;
    if (deal?.group.count >= 3) return deal;
    if (offer?.group.count >= 3) return offer;
    return scope === "observed3" ? null : deal || offer;
  }

  function nearHomes(candidates, selected, distance, layout, scope, band = -1, limit = 3) {
    const rows = [];
    for (const point of candidates) {
      const h = point.home;
      if (!canLocate(h, layout) || excludePeer(h) || h.sk !== selected.sk || h.ids[0] === selected.id || h.norm === selected.norm) continue;
      const km = distance(point);
      if (!within(km, 0, 2)) continue;
      const sample = nearbyQuote(h, layout, scope, band);
      if (sample) rows.push({ ...point, ...sample, km });
    }
    // Prefer repeated evidence, then transactions, then a shorter distance.
    const priority = t => (t.group.count >= 3 ? 2 : 0) + Number(isDeal(t.source));
    return rows.sort((a, b) => priority(b) - priority(a) || a.km - b.km ||
      a.home.ids[0] - b.home.ids[0]).slice(0, limit);
  }

  // Comparison tabs can show both records for the same home, but never
  // mix asking and sold prices in a distribution or count a home twice.
  function nearHomeSeries(rows, scope) {
    const series = { all: rows };
    if (!rows.length || rows[0].source === "layout" ||
        !["auto", "direct", "observed", "observed3"].includes(scope)) return series;
    const threshold = scope === "observed3" ? 3 : 1;
    const choices = (key) => {
      const list = [];
      for (const r of rows) {
        const source = key === "deal" ? dealKey(r.home) : "ask";
        const group = r.home[source];
        if (group?.count >= threshold) list.push({ ...r, source, group });
      }
      return list.sort((a, b) => Number(b.group.count >= 3) - Number(a.group.count >= 3) ||
        a.km - b.km || a.home.ids[0] - b.home.ids[0]);
    };
    const deals = choices("deal"), offers = choices("ask");
    return deals.length && offers.length ? { ...series, deals, offers } : series;
  }

  // Quartile boundaries use actual per-home values (nearest rank). A
  // quoted median is a cross-check, never an estimate for the selected home.
  function nearPriceRange(rows, current) {
    const kind = t => isDeal(t.source) ? "deal" : t.source;
    if (rows.length < 5) return null;
    const type = kind(rows[0]);
    if (!["deal", "ask", "layout"].includes(type)) return null;
    const ids = new Set(), values = [];
    for (const t of rows) {
      const id = t.home.ids[0];
      if (kind(t) !== type || ids.has(id) || !(t.group?.value > 0) || !Number.isFinite(t.group.value)) return null;
      ids.add(id);
      values.push(t.group.value);
    }
    const median = middle(values);
    const quartile = portion => values[Math.ceil(values.length * portion) - 1];
    const local = current && kind(current) === type && current.group?.value;
    const comparison = local > 0 && Number.isFinite(local) ? {
      local, lower: values.filter(v => v < local).length, equal: values.filter(v => v === local).length,
    } : null;
    return { type, count: values.length, low: quartile(.25), median, high: quartile(.75), comparison };
  }

  // Neighbourhood estimates use one anchor per home and only groups that
  // passed the per-listing checks and the three-observation threshold.
  // A low-rise name is a reason to keep a record out of the ordinary
  // apartment estimates. It does not establish the use of any one unit.
  const villaName = name => /[别別]墅|独栋住宅|联排住宅/.test(name || "");
  const villaHome = (h, name) => villaName(name || h?.name) || villaName(h?.deal?.name);
  const excludePeer = h => h.program || h.village || h.usage || noEstimate(h.name) || villaHome(h);
  function comparable(h) {
    if (excludePeer(h)) return null;
    const source = choose(h, null, "auto", 3);
    const rent = h.rent?.count >= 3 && !h.rent.largeOnly && !h.rent.shBoard ? h.rent.value : null;
    if (!source && !rent) return null;
    const deals = h[dealKey(h)];
    return { p: source ? h[source].value : null, source, rent, rentDated: !!rent && hasDates(h.rent),
      dealPrice: deals?.count >= 3 ? deals.value : null, askPrice: h.ask?.count >= 3 ? h.ask.value : null };
  }

  function salesWithEvidence(known, additions) {
    const direct = additions.filter(t => t.p > 0);
    if (!direct.length) return known;
    const names = new Set(direct.map(t => t.norm));
    return direct.concat(known.filter(t => !names.has(t.norm)));
  }

  function middle(values) {
    values.sort((a, b) => a - b);
    const i = Math.floor(values.length / 2);
    return values.length % 2 ? values[i] : (values[i - 1] + values[i]) / 2;
  }

  // Keep small samples out of the strict model. A wider estimate may
  // use them collectively, never as standalone anchors for interpolation.
  function neighborhoodSample(h) {
    if (excludePeer(h)) return null;
    const sample = comparable(h);
    const sale = h[dealKey(h)];
    const lease = hasDates(h.rent) && !h.rent.largeOnly ? h.rent : null;
    if (!sample && !sale && !h.ask && !lease) return null;
    return { ...sample, sales: sale, offers: h.ask, leases: lease };
  }

  // Fallback only. Require six different named homes, 12 observations
  // with at most three credited per home, and a neighbour within 1.5 km.
  // Never pool channels, apartments of unknown use or derived prices.
  function widerEstimate(point, peers, km, channel, norm) {
    if (!peers || peers.length < 6 || !(km > 0)) return null;
    const seen = new Set(), values = [];
    let weight = 0, nearest = Infinity, credited = 0, observations = 0;
    for (const item of peers) {
      const group = item[channel];
      if (!group || !item.norm || item.norm === norm || !(group.value > 0) || !(group.count > 0)) continue;
      const d2 = ((point.x - item.x) ** 2 + (point.y - item.y) ** 2) * km * km;
      if (!(d2 < 9) || seen.has(item.norm)) continue;
      seen.add(item.norm);
      const d = Math.sqrt(d2), count = Math.min(3, group.count);
      const w = Math.exp(-d / .7) * Math.min(1, (3 - d) / .4) * Math.sqrt(count / 3);
      observations += group.count;
      credited += count;
      nearest = Math.min(nearest, d);
      weight += w;
      values.push({ w, value: group.value });
    }
    if (values.length < 6 || credited < 12 || nearest >= 1.5 || weight < (channel === "leases" ? .6 : .5)) return null;
    const median = middle(values.map(t => t.value));
    let total = 0;
    for (const { w, value } of values) total += w * Math.log(Math.max(median / 1.8, Math.min(median * 1.8, value)));
    return { local: Math.exp(total / weight), radius: 3, observations, samples: values.length,
      nearest: Math.round(nearest * 1000) };
  }

  function widerSale(point, peers, km, basis) {
    const wider = widerEstimate(point, peers, km, basis === "deal" ? "sales" : "offers", point.norm);
    if (!wider) return null;
    const { local, ...stats } = wider;
    return { price: Math.round(local / 100) * 100, basis, boards: 0, ...stats };
  }

  // Prepare once per district. A home with both prices can take part in
  // each independent series, once only. Neither series contains estimates.
  function splitEvidence(known, additions) {
    const deals = [], asks = [], seen = new Set();
    for (const { norm, x, y, dealPrice, askPrice } of additions) {
      if (!norm || seen.has(norm) || !(dealPrice || askPrice)) continue;
      seen.add(norm);
      if (dealPrice > 0) deals.push({ norm, x, y, p: dealPrice });
      if (askPrice > 0) asks.push({ norm, x, y, p: askPrice });
    }
    return { deals, asks, extended: additions, quotes: salesWithEvidence(known, asks) };
  }

  // A local price is defensible only when several independent neighbours
  // contribute. Fade out at 2 km and cap extremes around the local median.
  function nearbyPrice(point, peers, km, basis) {
    if (peers.length < 3 || !(km > 0)) return null;
    const near = [];
    let weight = 0, nearest = Infinity;
    for (const item of peers) {
      if (point.norm && item.norm === point.norm) continue;
      const d2 = (point.x - item.x) ** 2 + (point.y - item.y) ** 2;
      if (!(d2 * km * km < 4)) continue;
      const d = Math.sqrt(d2) * km;
      const w = Math.exp(-d / .55) * Math.min(1, (2 - d) / .4);
      near.push({ w, p: item.p });
      weight += w;
      nearest = Math.min(nearest, d);
    }
    if (near.length < 3 || weight < .4) return null;
    const median = middle(near.map(item => item.p));
    let total = 0;
    for (const { w, p } of near) total += w * Math.log(Math.max(median / 1.8, Math.min(median * 1.8, p)));
    const price = Math.round(Math.exp(total / weight) / 100) * 100;
    return { price, basis, samples: near.length, boards: 0, nearest: Math.round(nearest * 1000) };
  }

  function estimateSale(base, point, peers, km, boards, fallback) {
    let sale = nearbyPrice(point, peers.deals, km, "deal");
    let ask = nearbyPrice(point, peers.asks, km, "ask");
    if (!sale && !ask) sale = widerSale(point, peers.extended, km, "deal");
    if (!ask) ask = widerSale(point, peers.extended, km, "ask");
    if (sale) return ask ? { ...sale, listing: ask } : sale;
    if (ask) return ask;
    const ev = {};
    const price = fallback(base, point, peers.quotes, km, boards, ev);
    const local = ev.samples || ev.boards;
    return { ...ev, price: local ? price : base, basis: local ? "platform" : "district" };
  }

  // For missing whole-home rents only. Each peer is a different development
  // in the same district. No propagation of estimated prices between peers.
  function estimateRent(price, annualYield, point, peers, kmPerUnit, norm, districtRent, estimatedSale = false) {
    if (!(price > 0 && kmPerUnit > 0) || !Number.isFinite(price)) return null;
    const fromSale = price * annualYield / 1200;
    // A district rent is another prior, never a peer. Temper the sensitivity
    // to one sale price using their midpoint in log space. Four paired peers
    // take precedence over both priors.
    const adjust = Number.isFinite(districtRent) && districtRent > 0 &&
      Number.isFinite(fromSale) && fromSale > 0;
    const anchor = adjust ? Math.sqrt(districtRent * fromSale) : fromSale;
    const round = value => Math.round(value * 10) / 10;
    const fallback = () => adjust ? { value: round(anchor), samples: 0, districtRent } : null;
    if (!peers || peers.length < 4) return fallback();
    const close = [], pairs = [];
    let weight = 0, nearest = Infinity, undated = 0;
    for (const p of peers) {
      if (!(p.rent > 0) || p.norm === norm) continue;
      const d = Math.hypot(p.x - point.x, p.y - point.y) * kmPerUnit;
      if (!(d < 2)) continue;
      const w = Math.exp(-d / .65) * Math.min(1, (2 - d) / .4);
      close.push({ w, rent: p.rent });
      if (!p.rentDated) undated++;
      nearest = Math.min(nearest, d);
      weight += w;
      if (p.p > 0) pairs.push(p.rent / p.p);
    }
    // A sale estimate is a weaker prior than this home's own sale series.
    // When it is the only basis for the yield, give direct rents twice its weight.
    const mix = (local, prior) => {
      if (!(prior > 0)) return local;
      const limited = Math.min(local * 1.8, Math.max(local / 1.8, prior));
      return estimatedSale ? Math.cbrt(local * local * limited) : Math.sqrt(local * limited);
    };
    if (close.length < 4 || weight < .6) {
      const wider = widerEstimate(point, peers, kmPerUnit, "leases", norm);
      if (!wider) return fallback();
      const { local, ...stats } = wider;
      return { value: round(mix(local, anchor)), ...stats, paired: 0, undated: 0,
        ...(adjust ? { districtRent } : {}) };
    }
    const median = middle(close.map(p => p.rent));
    const limit = (v, ref) => Math.min(ref * 1.8, Math.max(ref / 1.8, v));
    let total = 0;
    for (const p of close) total += Math.log(limit(p.rent, median)) * p.w;
    const local = Math.exp(total / weight);
    const paired = pairs.length >= 4 ? pairs.length : 0;
    const prior = paired ? price * middle(pairs) : anchor;
    const rate = mix(local, prior);
    return { value: round(rate), samples: close.length, paired, undated, nearest: Math.round(nearest * 1000),
      ...(adjust && !paired ? { districtRent } : {}) };
  }

  function monthly(rent, area) {
    return rent?.kind !== "room" && rent?.value > 0 && area > 0 && Number.isFinite(area) ?
      Math.round(rent.value * area / 10) * 10 : null;
  }

  return { suBoardLink, suBoardPrice, shDistrict, shBoardLink, entrustedGroup, nbBoardLink, nbBoardPrice, nbSaleAmount, codes: [...reviewedCities], holdCategories, priceHolds, roomQuote, validRoom, isReviewedCity, layoutKeys, saleAreas, areaBand, forSaleBand, saleQuarter, quarterScope, forSaleQuarter, offerWindows, inWindow, leaseAnchor, forWindow, listingCode, njBoardPrice, njBoardLink, kfangSaleLink, kfangRentLink, xflSaleCount, agencySaleLink, agencySaleQuote, fangSaleLink, anjukeLink, wubaCity, wubaLink, wubaId, rentChannels, day, hasDates, updatedCount, dateBasis, anjukeId, gzRentPdf, zsRentPdf, jmRentPdf, rentPublication, guideYear, validGuide, saleEdition, validSaleGuide, trendCity, trendUrl, trendSeries, validTrend, validPastTrend, validBoard, validContract, centanetOption, validCentanet, agencyRentalZone, agencyRentalQuote, agencyRentalLink, agencyArea, agencyRoute, agencyLink, agencyPlaceLink, agencySoldLink, validAgency, operationText, valid, validLookup, eligibleLookupName, validAsync, noEstimate, villaName, villaHome, excludePeer, saleChannels, isDeal, dealKey, pairedScope, choose, leaseSizes, layoutAreas, remoteLeaseArea, layoutBand, spread, quoteSpread, wideSpread, priceGap, leaseFor, coverage, monthly, canLocate, needsCenter, nearHomes, nearHomeSeries, nearPriceRange, comparable, neighborhoodSample, salesWithEvidence, splitEvidence, estimateSale, estimateRent };
})();
if (typeof module !== "undefined" && module.exports) module.exports = HomeMarket;
