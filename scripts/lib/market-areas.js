// 区界重叠时，同一住宅轮廓不能被分给多个城市或镇街。
// 商圈称呼只用于还原来源。核对到门牌和地块编号才允许修正具体项目。
const assert = require("node:assert/strict");
const { pointInRings2D } = require("../../src/map_geometry");

const dongguan = [{
  name: "中集智荟园", osm: 701218779, district: "松山湖", address: "青田路8号",
  xfl: "6782488427712479501", districtOnSite: "大朗", plate: "大朗南",
  reference: {
    location: "https://ssl.dg.gov.cn/gkmlpt/content/4/4534/post_4534561.html",
    kind: "用途核查", source: "东莞市自然资源局 · 标定地价表第 17 页",
    url: "https://nr.dg.gov.cn/attachment/0/131/131717/3897242.pdf#page=17",
    note: "幸福里归在大朗南，按青田路 8 号核对为松山湖。地价表有同名商服用途记录，不能据此判断每套房的用途。看房时请按具体房号核对不动产登记和交易条件。",
  },
}];

function usageRecords(code) {
  if (code === "sz") return require("./shenzhen-uses.json");
  if (code !== "dg") return [];
  return dongguan.map(t => ({ district: t.district, sites: { [t.name]: t.osm }, reference: t.reference }));
}

function areaCorrection(code, id) {
  return code === "dg" && dongguan.find(t => t.xfl === id);
}

function listingDistrict(code, info) {
  const target = areaCorrection(code, info.id);
  if (!target) return info.district;
  assert.ok(info.n === target.name && info.address === target.address &&
    info.district === target.districtOnSite && info.plate === target.plate, target.name + " 地址或所属片区变化，需重新核对");
  return target.district;
}

// 这里的候选集覆盖所有已接入小区样本的区县。单城更新和全量更新
// 必须给出同一归属，不能由哪一城最先取得报价决定。
function districtCheck(areas) {
  const memo = new WeakMap();
  function owner(point) {
    if (memo.has(point)) return memo.get(point);
    const { x, y } = point, hits = new Set();
    for (const { sk, geo } of areas) {
      const b = geo.bbox;
      if (x < b.minX || y < b.minY || x > b.maxX || y > b.maxY || hits.has(sk)) continue;
      if (pointInRings2D(x, y, geo.rings)) hits.add(sk);
    }
    // 松山湖园区叠在旧镇界上，和地图实际显示的园区层一致。
    const park = hits.size === 2 && hits.has("东莞|大朗") && hits.has("东莞|松山湖");
    const result = park ? "东莞|松山湖" : hits.size === 1 ? hits.values().next().value : null;
    memo.set(point, result);
    return result;
  }
  // 无法消解冲突时保留空白，避免删去同名候选后误判原来不唯一的小区。
  return ({ sk, points }) => points.length > 0 && points.every(p => owner(p) === sk);
}

module.exports = { usageRecords, areaCorrection, listingDistrict, districtCheck };
