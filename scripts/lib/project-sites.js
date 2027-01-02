// A second, similarly named catalogue result in one portal does not prove
// that another portal's uniquely identified property is ambiguous. Keep the
// ambiguous catalogue excluded. Match this short list only by exact site.
const { normalizeCommName } = require("../../src/community_math");
const UnitSites = require("../../src/unit_sites");
const { BUILTIN_CITY_CODES } = require("./cities");

const projects = [
  {
    code: "sz", district: "南山", name: "港湾花园", osm: 1393173552, address: "蛇口新街22号",
    source: "fang", estate: "2810263822", zone: "蛇口",
    directory: "https://m.fang.com/xiaoqu/sz/2810263822.html",
    evidence: "https://www.sznews.com/news/content/mb/2021-08/24/content_24507788.htm",
  },
  {
    code: "sz", district: "南山", name: "龙城花园", osm: 942307434, address: "登良路18号",
    source: "kfang", estate: "114167", zone: "后海",
    directory: "https://m.kfang.com/sz/xiaoqu/114167.html",
    evidence: "https://m.fang.com/xiaoqu/sz-2810259356.html",
  },
  {
    code: "gz", district: "天河", name: "骏景花园", osm: 494324750, address: "中山大道190号",
    source: "fang", estate: "2811007453", zone: "棠下",
    directory: "https://m.fang.com/xiaoqu/gz/2811007453.html",
    evidence: "https://renda.thnet.gov.cn/renda/tianyuan/202601/07bc2a30fb2048a8886b2884994e4aed.shtml",
  },
  {
    code: "sh", district: "闵行", name: "银桥花园", osm: 1455925290, address: "沪闵路3131弄",
    source: "fang", estate: "1210167546", zone: "颛桥",
    directory: "https://m.fang.com/xiaoqu/sh/1210167546.html",
    evidence: "https://zwgk.shmh.gov.cn/mh-xxgk-cms/website/mh_xxgk/xxgk_jyj_ywxx_8_01/content/ffb6edd6-b224-44fc-80fe-fa1ff60cb844.htm",
  },
  {
    code: "bj", district: "朝阳", name: "新源街", mapName: "新源街小区", osm: 1472720412,
    address: "新源街31号新源里校区周边", source: "fang", estate: "1010495683", zone: "三里屯",
    directory: "https://m.fang.com/xiaoqu/bj/1010495683.html",
    evidence: "https://map.beijing.gov.cn/place?categoryId=zx&placeId=684a86aff8f52a79c0ac884c",
  },
];

// The detail links to m.fang.com/xiaoqu/{code}/{estate}.html and
// the residential directory repeats the exact district-qualified name.
// This permits only that literal qualifier, never a phase or subdistrict.
const districtSites = [
  ["cd", "金牛", "茶店子", "锦城苑", "3210255662", 1167491930],
  ["cd", "青羊", "浣花小区", "浣花小区", "3210407666", 552307762],
  ["cd", "成华", "万年场", "锦绣东方", "3210817458", 259711463],
  ["fs", "禅城", "普澜", "鸿业大厦", "2823132146", 1371020390],
  ["gz", "花都", "旧区", "华侨花园", "2811328190", 1463601478],
  ["qd", "市南", "二轻新村", "铁路小区", "2411648643", 558982535],
  ["sh", "普陀", "真光", "香樟苑", "1210616180", 1431067073],
  ["sh", "普陀", "宜川", "延长小区", "1210822066", 1431061936],
  ["sh", "虹口", "凉城", "胜利小区", "1210835028", 1252845338],
  ["sz", "龙岗", "龙岗中心城", "碧湖花园", "2810004514", 854789001],
  ["sz", "龙岗", "龙岗中心城", "花半里", "2810073660", 1417600535],
  ["sz", "南山", "南山中心区", "金田花园", "2810258664", 1442268725],
  ["wf", "潍城", "奥体中心", "文苑小区", "2415720507", 501170521],
  ["wf", "坊子", "坊子新区", "龙泉小区", "2415805745", 421414984],
].map(([code, district, zone, name, estate, osm]) => ({ code, district, zone, name, estate, osm }));
const byDirectory = new Map(districtSites.map(p => [p.code + "|" + p.estate, p]));
const byOutline = new Map(districtSites.map(p => [p.code + "|" + p.district + "|" + normalizeCommName(p.name), p]));

function fangLocalName(code, raw) {
  const site = byDirectory.get(code + "|" + raw.estateId);
  if (!site || raw.desktop || raw.sourceName || site.district !== raw.district || site.zone !== raw.zone) return raw.name;
  const { name, district } = site;
  return raw.name === `${name}(${district})` || raw.name === `${name}（${district}）` ? name : raw.name;
}

const byUnit = new Map([...UnitSites.rows, ...UnitSites.rentals].map(p => ["sz|" + p.district + "|" + normalizeCommName(p.name), p]));
const bySite = new Map(projects.map(p => [p.code + "|" + p.district + "|" + p.name, p]));

function confirmedProject(code, key, source, raw) {
  const site = bySite.get(code + "|" + key);
  if (!site || site.source !== source || site.name !== raw.name || raw.sourceName || raw.zone !== site.zone) return false;
  return site.estate === (source === "fang" ? raw.estateId : raw.estate);
}

function checkProjectOutline(sk, key, name, ids, alias) {
  const code = BUILTIN_CITY_CODES.get(sk.split("|")[0]);
  const find = k => bySite.get(code + "|" + k) || byOutline.get(code + "|" + k) || byUnit.get(code + "|" + k);
  const site = find(key);
  if (alias && find(alias) ||
      site && (alias || name !== (site.mapName || site.name) || ids.length !== 1 || ids[0] !== site.osm)) {
    throw Error(sk + " " + name + " 的项目编号需重新核对地块");
  }
}

module.exports = { confirmedProject, checkProjectOutline, projects, districtSites, fangLocalName };
