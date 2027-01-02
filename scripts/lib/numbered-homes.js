// 先核对目录和轮廓的独立记录。中文编号与阿拉伯数字只负责对上位置，
// 不能让两个来源共用一个中位数、把总名送到分期，或让错区楼盘获得报价。
const { numberedName, sameNumberedName, normalizeCommName } = require("../../src/community_math");
const Market = require("../../src/market_math");

function collectNumbered(review) {
  if (!review) return;
  const targets = new Map();
  for (const index of review.values()) {
    index.digits = new Map();
    index.sites = new Map();
    for (const norm of index.names) {
      const key = numberedName(norm);
      if (!key) continue;
      if (!targets.has(key)) targets.set(key, new Set());
      targets.get(key).add(index);
    }
  }
  return norm => {
    const key = numberedName(norm);
    const hits = key && targets.get(key);
    if (!hits) return false;
    for (const index of hits) index.digits.set(norm, key);
    return true;
  };
}

// 不先过滤重名或骑跨区界的轮廓。移除其中一块会制造假唯一。
function rememberOutlines(index, sk, candidates, inside, shape) {
  for (const [norm, key] of index.digits) {
    const points = inside(candidates.get(norm), shape);
    if (!points.length) continue;
    const loc = sk + "|" + key;
    index.sites.set(loc, points.length === 1 && !index.sites.has(loc) ? { sk, points } : null);
  }
}

function numberedSite(index, sk, name) {
  return index.sites.get(sk + "|" + numberedName(normalizeCommName(name)))?.points[0];
}

function resolveNumbered(homes, directory, index, notices, data) {
  const located = new Map(homes.flatMap(h => h.ids.map(id => [id, h])));
  const unavailable = new Set(notices.map(n => n.id));
  const seen = new Set();
  for (const { sk, name } of directory) {
    const site = numberedSite(index, sk, name);
    if (!site) continue;
    const id = site.row[3];
    if (seen.has(id)) unavailable.add(id);
    seen.add(id);
  }
  const keep = [];
  for (const row of directory) {
    const { sk, name: numberName, ...quotes } = row;
    const p = numberedSite(index, sk, numberName);
    if (!p) { keep.push(row); continue; }
    const [, , name, id] = p.row;
    const h = located.get(id);
    const route = sk.split("|")[1] + "|";
    const source = route + normalizeCommName(numberName);
    const target = route + normalizeCommName(name);
    if (unavailable.has(id) || !sameNumberedName(name, numberName) ||
        !Market.eligibleLookupName(name) || row.held || row.entrusted || row.rent?.shBoard ||
        data.checks.has(source) || data.checks.has(target) ||
        h && [h.deal, h.qDeal, h.ijSale, ...(h.ijRents || [])].some(t => t?.name && normalizeCommName(t.name) !== normalizeCommName(name)) ||
        [data.aliases, data.addresses, data.excluded, data.uses, data.programs, data.villages].some(g => g.has(target)) ||
        h && (h.ids.length !== 1 || h.name !== name || h.sk !== sk || h.offerName || h.usage || h.program ||
          h.village || h.entrusted || h.rent?.shBoard || Object.keys(quotes).some(k => h[k] !== undefined))) {
      keep.push(row);
      continue;
    }
    const result = h || { sk, name, ids: [id] };
    Object.assign(result, { numberName }, quotes);
    if (sk.startsWith("深圳|") && !result.guide && !result.saleGuide && data.guides.get(source)) {
      result.guide = data.guides.get(source);
    }
    if (Market.needsCenter(result)) result.center = p.row.slice(0, 2);
    if (!h) homes.push(result);
  }
  homes.sort((a, b) => a.ids[0] - b.ids[0]);
  return keep;
}

module.exports = { collectNumbered, rememberOutlines, numberedSite, resolveNumbered };
