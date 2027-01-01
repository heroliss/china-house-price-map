// 只生成同区查价的入口。此模块在地块、成交、租金和估算已经确定后才运行。
// 名称中的分期和方位是查找线索，不能据此把任何一条记录分给另一块地。
function sectionName(name) {
  const raw = name.replace(/[.·・\s]/gu, "");
  const short = raw.replace(/(?:小区)?[（(]?(?:第?[一二三四五六七八九十\d]{1,3}期|[东南西北中]区|[东南西北ABCD]座|[ABCD]区)[）)]?$/iu, "");
  const stem = short.replace(/小区$/u, "");
  if (stem.length < 3 || new Set(stem).size < 3 ||
      /\d{3,}|大道|街道|宿舍|(?:号|街|路|村|社区|新城|中心|保障|[零一二三四五六七八九十\d]期)$/u.test(stem)) return null;
  return { stem, specific: raw !== short };
}

function nameLinks(homes, directory) {
  const groups = new Map();
  for (const row of directory) {
    const part = sectionName(row.name);
    if (!part || row.ids || row.usage || row.program || row.village) continue;
    const key = JSON.stringify([row.sk, part.stem, part.specific]);
    if (!groups.has(key)) groups.set(key, new Set());
    groups.get(key).add(row.name);
  }
  const links = new Map();
  for (const row of homes) {
    const part = sectionName(row.name);
    if (!part) continue;
    const names = groups.get(JSON.stringify([row.sk, part.stem, !part.specific]));
    if (names) links.set(row, [...names].sort());
  }
  // The directory covers offices and apartments under the same development.
  // Keep the apartment block and the overall project one click apart.
  const apartment = homes.find(h => h.sk === "深圳|南山" && h.name === "南园枫叶公寓" &&
    h.ids?.length === 1 && h.ids[0] === 1433492658 && h.usage?.kind === "公寓与商业");
  const parent = "南园枫叶国际广场";
  if (apartment && directory.some(h => h.sk === apartment.sk && h.name === parent && !h.ids)) {
    links.set(apartment, [...new Set([...(links.get(apartment) || []), parent])].sort());
  }
  return links;
}

// Include possible phase names during the existing OSM name scan. Keep
// them out of the exact-match index, including its alias and price checks.
function findRelatedNames(review) {
  if (!review) return;
  const byStem = new Map();
  for (const index of review.values()) {
    index.related = new Set();
    index.groups = [];
    for (const norm of index.names) {
      const part = sectionName(norm);
      if (!part) continue;
      const key = Number(!part.specific) + part.stem;
      if (!byStem.has(key)) byStem.set(key, new Set());
      byStem.get(key).add(index);
    }
  }
  return norm => {
    const part = sectionName(norm);
    const matches = part && byStem.get(Number(part.specific) + part.stem);
    if (!matches) return false;
    for (const index of matches) index.related.add(norm);
    return true;
  };
}

// Only the original, unambiguous outline may show a pointer. This is a
// separate id index, never a home, an origin, a comparable or a search hit.
function outlineLinks(homes, directory, groups) {
  const covered = new Set(homes.flatMap(h => h.ids));
  const candidates = [];
  for (const { sk, points } of groups) {
    if (points.length !== 1) continue;
    const [, , name, id] = points[0].row;
    if (!covered.has(id)) candidates.push({ id, sk, name });
  }
  return Array.from(nameLinks(candidates, directory), ([h, otherNames]) => ({ ...h, otherNames }))
    .sort((a, b) => a.id - b.id);
}

module.exports = { nameLinks, findRelatedNames, outlineLinks };
