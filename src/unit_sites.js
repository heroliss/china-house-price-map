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
  return { rows, resolve, example, describe, titleMatches };
})();

if (typeof module !== "undefined" && module.exports) module.exports = UnitSites;
