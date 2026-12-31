#!/usr/bin/env node
// Import reviewed numeric facts only. The publisher mixes streets, groups
// of properties and individual residences in the same column.
const fs = require("node:fs");
const path = require("node:path");
const { loadChinaFeatures } = require("../src/china_map_shared");
const { parseSvgPathRings } = require("../src/map_geometry");
const { homeAnchor } = require("../src/community_math");
const { buildProjection } = require("../src/simple_map_core");
const { insideHomes, findCandidateHomes } = require("./lib/home-anchors");
const { writeJson } = require("./lib/sources");
const ROOT = path.resolve(__dirname, "..");
const source = "https://zfcj.gz.gov.cn/attachment/7/7994/7994412/10744919.pdf";
// Printed page 1 is PDF page 7. Verify the page headings when updating editions.
const sections = { 荔湾: 7, 越秀: 13, 海珠: 22, 天河: 30, 白云: 37, 黄埔: 44, 番禺: 50, 花都: 57, 南沙: 62, 增城: 66, 从化: 73 };
function sectionOf(page) {
  if (!Number.isInteger(page) || page > 75) return null;
  return Object.entries(sections).findLast(([, first]) => page >= first)?.[0] || null;
}
function indexRows(rows) {
  const out = new Map();
  for (const row of rows) {
    const [page, name, ...prices] = row;
    const area = sectionOf(page);
    if (!area || typeof name !== "string" || name.length > 64 || prices.length !== 3 ||
        !prices.some(x => x) || !prices.every(n => n === null || (Number.isInteger(n) && n >= 1 && n <= 300))) {
      throw Error("广州租金记录有误 " + row);
    }
    if (name.length < 3 || /居委|路段|区域|社区|村委|综合楼|商业楼|[街路巷道里村镇桥]$|[\s<>]/.test(name)) continue;
    const sk = "广州|" + area;
    if (!out.has(sk)) out.set(sk, new Map());
    const list = out.get(sk);
    // Multiple entries can describe different phases even within one district.
    list.set(name, list.has(name) ? null : row);
  }
  return out;
}

function build(rows, root = ROOT) {
  const table = indexRows(rows);
  const projection = buildProjection(loadChinaFeatures(root), require("../generate_china_map").MAP_BOX);
  const names = new Set([...table.values()].flatMap(list => [...list.keys()]));
  const homes = findCandidateHomes(root, projection, names, name => name);
  const read = file => JSON.parse(fs.readFileSync(path.join(root, "data", file + ".json"), "utf8"));
  const { plates } = read("communities/gz");
  const districts = read("china_street_plates").platesByDistrict;
  const byDistrict = {};
  for (const region of read("layers/province-440000").regions) {
    const sk = region.sk;
    if (!table.has(sk)) continue;
    const geo = parseSvgPathRings(region.d);
    const d = districts[sk], ids = new Map();
    if (d && !d.cityScope && d.code === "gz") {
      for (const slug of [d.du, ...d.plates.map(p => p.u)]) for (const item of plates[slug] || []) {
        if (item.isXf) continue;
        if (!ids.has(item.n)) ids.set(item.n, new Set());
        ids.get(item.n).add(item.id);
      }
    }
    const matches = [];
    for (const [name, row] of table.get(sk)) {
      if (!row || ids.get(name)?.size > 1) continue;
      const pts = insideHomes(homes.get(name), geo);
      if (pts.length ? !homeAnchor(pts, projection.scale) : !ids.has(name)) continue;
      matches.push(row);
    }
    byDistrict[sk] = { first: sections[sk.slice(3)], matches };
  }
  if (Object.keys(byDistrict).length !== 11) throw Error("广州居住用房表未覆盖 11 区");
  return { year: 2025, source, byDistrict };
}

if (require.main === module) {
  const [input, dest] = process.argv.slice(2);
  if (!input || !dest) throw Error("参数为已复核的 NDJSON 和待检查的输出文件");
  const result = build(fs.readFileSync(input, "utf8").trim().split(/\r?\n/).map(row => JSON.parse(row)));
  const hits = Object.values(result.byDistrict).reduce((n, d) => n + d.matches.length, 0);
  if (!hits) throw Error("广州租金表未匹配到楼盘");
  writeJson(dest, result);
  console.log("广州同区同名住宅", hits);
}
module.exports = { indexRows, sectionOf, source, sections };
