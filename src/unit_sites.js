// These adverts name a specific phase or building in the headline but
// use a broader development in the portal's directory. Each exception is
// restricted to one published unit. A new ID always needs a new review.
const UnitSites = (() => {
  // 房天下的同一个目录同时列出柏宁花园和柏瑞花园。保留标题的
  // 分期原文和当时逐套字段，未标分期的签约只能按总盘名查。
  const bay = (phase, id, headline, area, rooms, total, amount, date) => ({
    id, area, rooms, total, amount, date, headline, district: "南山", zone: "后海",
    parent: "华润深圳湾·悦府", name: phase === 1 ? "华润深圳湾·悦府一期" : "华润深圳湾·悦府2期",
    osm: phase === 1 ? 663078275 : 663078274,
    url: "https://bol.szhome.com/housedetail/" + (phase === 1 ? "5130" : "6048") + ".html",
    label: "深圳房地产信息网 · 分期",
    note: "标题标明" + (phase === 1 ? "一期，对应柏宁花园" : "二期，对应柏瑞花园") + "。未标分期的记录未计入。",
  });
  const rows = [
    bay(1, "8_1021246641", "南山华润悦府一期7室", 364, 7, 10000, 274725, "2026-05-21"),
    bay(2, "8_1024603936", "悦府二期经典大两房", 168.31, 2, 3300, 196067, "2026-09-11"),
    bay(2, "8_1025498852", "华润深圳湾悦府二期", 166.11, 3, 2538, 152791, "2026-10-29"),
    bay(2, "8_1024000930", "华润深圳湾悦府二期", 105.94, 1, 1499, 141495, "2026-09-03"),
    bay(2, "3_512797598", "南山华润悦府二期166平", 166, 3, 2530, 152410, "2026-11-11"),
    bay(2, "8_1018747118", "悦府二期高层", 166, 3, 2538, 152892, "2026-05-21"),
    bay(2, "3_512797606", "深圳湾华润悦府二期", 107.15, 2, 1450, 135324, "2026-11-10"),
    {
      id: "8_1026672941", area: 73.66, rooms: 2, total: 480, amount: 65164, date: "2026-12-07",
      district: "南山", zone: "蛇口", parent: "榆园小区", name: "榆园二期", headline: "榆园二期地铁", osm: -18735179,
      url: "https://zjj.sz.gov.cn/attachment/0/749/749839/10193067.pdf#page=46",
      label: "市住建局 · 分期名称", note: "房源标题明确写二期，市住建局原表第 1930 项单列榆园二期。未标分期的挂牌和成交不并入。",
    },
    {
      id: "8_1026411244", area: 37.87, rooms: 1, total: 175, amount: 46211, date: "2026-11-27",
      district: "南山", zone: "后海", parent: "南油B区", name: "南油馨寓", headline: "南油馨寓南向", osm: 942307436,
      url: "https://m.fang.com/fangjia/xiaoqu/sz/2810134708.html",
      label: "房天下 · 项目名称", note: "该套标题为南油馨寓，标注 38㎡，详情为 37.87㎡。仅按标题核对这一套，未合并 B 区其他房源。",
    },
  ];
  const byId = new Map(rows.map(r => [r.id, r]));
  const fields = ["rooms", "area", "amount", "total", "date"];
  const same = (r, item) => fields.every(k => r[k] === item?.[k]);
  // Return null for a known listing with changed terms. Do not silently
  // move it back into the parent project's price group.
  function resolve(code, raw) {
    if (code !== "sz" || raw.kind !== "esf" || !byId.has(raw.id)) return;
    const r = byId.get(raw.id);
    if (raw.code !== code || raw.desktop || raw.sourceName || raw.building || raw.estateId ||
        raw.name !== r.parent || raw.zone !== r.zone || raw.district !== r.district ||
        raw.dateBasis !== "发布" || raw.use !== "二手住宅" || !raw.reviewed || !same(r, raw)) return null;
    return r;
  }
  function titleMatches(code, id, title) {
    const r = code === "sz" && byId.get(id);
    return !r || title.replace(/^[:：]\s*/, "").startsWith(r.headline);
  }
  function example(h, ask = h?.ask) {
    if (ask?.source !== "fang") return;
    const r = byId.get(ask.id);
    if (!r) return;
    if (h.name !== r.name || h.sk !== "深圳|" + r.district || h.ids?.length !== 1 ||
        h.ids[0] !== r.osm || !same(r, ask.example)) return null;
    return r;
  }
  const describe = r => "房天下小区栏为「" + r.parent + "」。" + r.note;
  // 同一小区栏下可能有多期或不同住宅类型。只关联完整核对过的整租，
  // 目录里的其他房源仍用原名。楼层数仅用于区分多层与别墅，不能反推分期。
  const apartment = (id, area, amount, date) => ({
    id, area, amount, date, rooms: 2, district: "南山", zone: "蛇口", floors: 6,
    parent: "蛇口碧涛苑", name: "碧涛苑公寓", osm: 1169319902,
    url: "https://mfang.58.com/sz/xinfang/xq100476752/xiangqing/",
    label: "58 同城 · 多层住宅",
    note: "详情标明普通住宅、全楼 6 层。按多层住宅地块核对，未并入旁边的别墅。",
  });
  const rentals = [
    apartment("4872387493945347", 72, 6500, "2026-12-09"),
    apartment("4883710761085953", 69, 7300, "2026-12-17"),
    {
      id: "4883978318949381", area: 81.41, amount: 8500, date: "2026-12-17", rooms: 2,
      district: "南山", zone: "南山中心区", floors: 22, headline: "海印长城一期",
      parent: "海印长城", name: "海印长城一期", osm: 489130774,
      url: "https://wjw.sz.gov.cn/attachment/1/1709/1709416/12756246.pdf#page=34",
      label: "市卫健委 · 一期地址",
      note: "标题标明一期，对应海德一道 200 号地块。未标分期的房源仍按总名查。",
    },
  ];
  const byRent = new Map(rentals.map(r => [r.id, r]));
  const sameRent = (r, item) => ["date", "amount", "area", "rooms"].every(k => item?.[k] === r[k]);
  function leasePageMatches(code, id, title, fields) {
    const r = code === "sz" && byRent.get(id);
    if (!r) return true;
    const floors = /楼层：\s*(?:低|中|高)层\(共(\d+)层\)/u.exec(fields);
    return Number(floors?.[1]) === r.floors && /类型：\s*普通住宅(?: |$)/u.test(fields) &&
      !/别墅|独栋|合租|多户型|海德三道|二期|三期/u.test(title + " " + fields) &&
      (!r.headline || title.startsWith(r.parent + "，" + r.zone + "租房，" + r.headline + " "));
  }
  function resolveLease(code, raw) {
    const r = code === "sz" && byRent.get(raw.id);
    if (!r) return;
    if (raw.code !== code || raw.name !== r.parent || raw.district !== r.district || raw.zone !== r.zone ||
        raw.whole !== true || raw.detail !== true || raw.shared || raw.gPage ||
        (raw.housingUse !== undefined && raw.housingUse !== "普通住宅") || !sameRent(r, raw)) return null;
    return r;
  }
  function leaseExample(h, x) {
    const r = x?.source === "anjuke" && byRent.get(x.id);
    if (!r) return;
    if (x.gPage || !sameRent(r, x) || h.sk !== "深圳|" + r.district) return null;
    // 旧快照仍可在原名目录读回，用来比较增减。它不能作为已定位的例子。
    if (!h.ids && h.name === r.parent) return;
    if (h.name !== r.name || h.ids?.length !== 1 || h.ids[0] !== r.osm) return null;
    return r;
  }
  function leaseOrigins(h, g) {
    if (!g?.anjuke) return [];
    const sources = new Map();
    for (const x of [g.example, g.low, g.high]) {
      const r = leaseExample(h, x);
      if (r) sources.set(r.url, r);
    }
    return [...sources.values()];
  }
  function validLeases(h, groups) {
    const valid = g => g && leaseExample(h, g.example) !== null && leaseExample(h, g.low) !== null && leaseExample(h, g.high) !== null;
    const validGroup = g => !g.anjuke || valid(g) && (g.bands === undefined || Array.isArray(g.bands) && g.bands.every(valid));
    if (!groups.every(validGroup)) return false;
    return !h.recent || Object.values(h.recent).every(window =>
      Object.entries(window).every(([key, g]) => key === "ask" || validGroup(g)));
  }
  const describeLease = r => "安居客小区栏为「" + r.parent + "」。" + r.note;

  return { rows, resolve, example, describe, titleMatches,
    rentals, leasePageMatches, resolveLease, leaseExample, leaseOrigins, validLeases, describeLease };
})();

if (typeof module !== "undefined" && module.exports) module.exports = UnitSites;
