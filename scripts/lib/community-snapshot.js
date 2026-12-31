// Refresh public market pages one at a time. A successful fetch timestamps that
// page only. An empty or unrelated response never replaces a valid local list.
const path = require("node:path");
const fs = require("node:fs");
const { cleanHtml, fetchText, writeJson } = require("./sources");
const { refreshPlan } = require("./refresh-plan");
const { conflictingReference } = require("./price-view");
const { normalizeArea, normalizeCity } = require("../../src/china_map_shared");
const { parsePlateCommunitiesHtml, resaleSection } = require("../../src/xiaoqu_parser");
const { BUILTIN_CITY_CODES, PREWARM_CITIES } = require("./cities");

const FOLDER = path.resolve(__dirname, "../../data/communities");
const key = s => s.replace(/\s+/g, "").replace(/[·（）()]/g, "");
const districtSlug = /^[a-z0-9]+_list_\d+$/;
const safeSlug = /^[a-z0-9]+_list_\d+_\d+$/;
const currentMonth = date => new Date(Date.parse(date) + 8 * 3600000).toISOString().slice(0, 7);

function districtReview(city, district, result) {
  if (!result?.reference) return false;
  const key = "dist:" + normalizeCity(city) + "|" + normalizeArea(district);
  const other = require("../../data/china_city_trends.json").trends[key]?.quote;
  return conflictingReference(other, result.reference);
}

function parseDistrictPage(html, task, date) {
  const { city, code, slug, district } = task;
  if (!districtSlug.test(slug) || !slug.startsWith(code + "_list_") || !city || !district) return null;
  const title = cleanHtml(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]);
  const selected = cleanHtml(html.match(/<div\b[^>]*class=["']select["'][^>]*>\s*<span[^>]*>([^<]+)<\/span>/i)?.[1]);
  const normalized = v => normalizeArea(key(v));
  if (!selected || selected.includes("/") || normalized(selected) !== normalized(district) ||
      !key(title).includes(key(city) + key(selected) + "房价") || !title.includes("二手房")) return null;
  const esf = resaleSection(html);
  if (!/class=["']cfj-nav-conbox esf["']/.test(esf) || !esf.includes("<h3>二手房房价走势</h3>")) return null;
  const result = parseRankings(esf, task, date);
  // A ranking is not a sample count. If the only displayed resale listing
  // also matches the headline to rounding, use it for comparison only.
  if (result?.reference && result.items.length === 1 &&
      Math.abs(result.items[0].p - result.reference.p) <= 1) result.reference.singleMatch = true;
  return result;
}

function parseBoardPage(html, task, date) {
  const title = cleanHtml(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]);
  const scope = cleanHtml(html.match(/<div\b[^>]*class=["']select["'][^>]*>\s*<span[^>]*>([^<]+)<\/span>/i)?.[1]);
  const [district, area] = scope.split("/");
  const normDist = s => normalizeArea(key(s));
  const haikou = task.city === "海口" && task.code === "hn" && district === "海口" && task.district === "海口";
  if (scope.split("/").length !== 2 || !area || normDist(district) !== normDist(task.district) || key(area) !== key(task.name) ||
      !key(title).includes(haikou ? "海南" : key(task.city)) || !title.includes("房价")) return null;
  return parseRankings(resaleSection(html), task, date);
}

function parseRankings(html, task, date) {
  if (!Number.isFinite(Date.parse(date))) return null;
  const block = html.match(/<section\b[^>]*>(?:(?!<\/section>)[\s\S]){0,500}?本周小区排行榜[\s\S]*?<\/section>/i);
  const items = block ? parsePlateCommunitiesHtml(block[0], 1).filter(it =>
    it.c === task.code && it.n.length <= 150 && /^\d{1,22}$/.test(it.id)) : [];
  const match = html.match(/class=["']data-num price["'][^>]*>\s*<i[^>]*>([\d,]+)<\/i>\s*元\/平\s*<\/div>\s*<p>\s*(\d{1,2})月参考均价\s*(?:<span\b[^>]*>[^<>]*<\/span>\s*)?<\/p>/);
  const price = Number(match?.[1].replaceAll(",", ""));
  let reference;
  if (match && price >= 800 && price <= 450000) {
    const [y, m] = currentMonth(date).split("-").map(Number);
    const month = Number(match[2]);
    if (month === m || month === (m === 1 ? 12 : m - 1)) {
      reference = { p: price, period: (month > m ? y - 1 : y) + "-" + String(month).padStart(2, "0") };
    }
  }
  return { items, reference };
}

function applyBoardPage(shard, slug, result, date) {
  if (!result || !(safeSlug.test(slug) || districtSlug.test(slug)) || !slug.startsWith(shard.code + "_list_")) return false;
  const before = shard.plates[slug];
  const oldTime = shard.dates?.[slug] || (before && shard.updatedAt);
  if (!Number.isFinite(Date.parse(date))) return false;
  if (oldTime && Date.parse(oldTime) > Date.parse(date)) return false;
  const enough = result.items.length >= Math.max(1, Math.ceil((before?.length || 0) * .4));
  const prior = shard.references?.[slug];
  const ref = result.reference;
  if (prior && Date.parse(prior.at) > Date.parse(date)) return false;
  const usable = ref && (!prior || (ref.period >= prior.period && ref.p >= prior.p * .55 && ref.p <= prior.p * 1.8));
  if (!enough && !usable) return false;
  if (!shard.dates) {
    shard.dates = Object.fromEntries(Object.keys(shard.plates).map(k => [k, shard.updatedAt]));
    if (Object.keys(shard.details || {}).length && shard.updatedAt) shard.detailsAt = shard.updatedAt;
  }
  if (enough) {
    // Large changes on the same platform ID need independent verification.
    const byId = new Map((before || []).map(it => [it.id, it.p]));
    shard.plates[slug] = result.items.map(it => {
      const priorPrice = byId.get(it.id);
      return priorPrice && (it.p > priorPrice * 2 || it.p * 2 < priorPrice) ? { ...it, review: true } : it;
    });
    if (shard.held) delete shard.held[slug];
    shard.dates[slug] = date;
  }
  if (usable) {
    shard.references ??= {};
    shard.references[slug] = { ...ref, at: date };
  }
  if (!shard.updatedAt || Date.parse(shard.updatedAt) < Date.parse(date)) shard.updatedAt = date;
  return true;
}

function planBoards(data, folder, options) {
  const shards = new Map(), tasks = [], seen = new Set();
  const ready = options.expand ? BUILTIN_CITY_CODES.keys() : PREWARM_CITIES;
  let rank = 0;
  for (const city of ready) {
    const code = BUILTIN_CITY_CODES.get(city);
    if (!code || (options.codes && !options.codes.includes(code))) continue;
    const file = path.join(folder, code + ".json");
    const prior = fs.existsSync(file) ? file : path.join(FOLDER, code + ".json");
    const shard = fs.existsSync(prior) ? JSON.parse(fs.readFileSync(prior, "utf8")) :
      { city, code, plates: {}, details: {} };
    if (shard.code !== code || shard.city !== city) throw new Error("小区分片城市不一致 " + file);
    shards.set(code, shard);
    const dists = Object.values(data.platesByDistrict).filter(d => d.city === city && d.code === code);
    let seq = 0;
    // Round-robin across districts so a short refresh still reaches different neighbourhoods.
    for (let i = -1; i < Math.max(0, ...dists.map(d => d.plates.length)); i++) {
      for (const d of dists) {
        const district = i === -1;
        const pl = d.plates[i], slug = district ? d.du : pl?.u;
        if (district ? !d.ranking || d.cityScope || !districtSlug.test(slug) :
          !pl?.n || !safeSlug.test(slug) || !slug.startsWith(d.du + "_")) continue;
        if (!slug.startsWith(code + "_list_") || seen.has(slug)) continue;
        seen.add(slug);
        // An empty ranking with a valid monthly price still counts as a visit.
        const prev = Math.max(Date.parse(shard.dates?.[slug] || (shard.plates[slug] && shard.updatedAt)) || 0,
          Date.parse(shard.references?.[slug]?.at) || 0);
        if (!options.force && prev && Date.now() - prev < 6 * 86400000) continue;
        tasks.push({ code, city, district: d.district, name: pl?.n, slug, prev, districtPage: district,
          base: district ? d.reference?.p : pl.rp || pl.p, seq: seq++, rank });
      }
    }
    rank++;
  }
  const tie = (a, b) => a.seq - b.seq || a.rank - b.rank;
  const limit = options.limit || 420;
  const batch = options.expand ? tasks.sort(tie).slice(0, limit) :
    refreshPlan(tasks, { limit, previous: t => t.prev, key: t => t.slug, tie });
  return { shards, tasks: batch, due: tasks.length };
}

async function refreshBoards(data, options = {}) {
  const folder = options.folder || FOLDER;
  fs.mkdirSync(folder, { recursive: true });
  const { tasks, shards, due } = planBoards(data, folder, options);
  const summary = { due, planned: tasks.length, attempted: 0, updated: 0, lists: 0, references: 0, skipped: 0, errors: 0 };
  let unexpected = 0;
  const request = options.request || (url => fetchText(url, {
    retries: 1, jitterMs: 680, timeoutMs: 15000,
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148",
  }));
  console.log("本轮板块与区县页面", tasks.length, " / 到期", due);
  const deadline = Date.now() + (options.maxMs || Infinity);
  for (const task of tasks) {
    if (Date.now() > deadline) break;
    try {
      const { slug, code } = task;
      summary.attempted++;
      const html = await request("https://m.fang.com/fangjia/" + slug + "/");
      const date = new Date().toISOString();
      const result = (task.districtPage ? parseDistrictPage : parseBoardPage)(html, task, date);
      if (!result && ++unexpected >= 10) {
        summary.skipped++;
        console.warn("::warning::连续 10 个页面无法确认城市与板块，保留已有样本");
        break;
      }
      if (result) unexpected = 0;
      if (task.districtPage && districtReview(task.city, task.district, result)) {
        console.warn("::warning::区县参考价与其他来源相差过大，等待复核 " + slug);
        summary.skipped++;
        continue;
      }
      if (task.base && result?.reference && (result.reference.p < task.base * .55 || result.reference.p > task.base * 1.8)) {
        console.warn("::warning::板块参考价突变，保留原值 " + slug);
        summary.skipped++;
        continue;
      }
      const shard = shards.get(code);
      if (applyBoardPage(shard, slug, result, date)) {
        if (options.folder) writeJson(path.join(folder, code + ".json"), shard);
        summary.updated++;
        if (shard.dates[slug] === date) summary.lists++;
        if (shard.references?.[slug]?.at === date) summary.references++;
      } else {
        if (summary.skipped < 6) console.log("保留原样", slug, task.city, task.name, result ? "样本不足" : "范围未确认");
        summary.skipped++;
      }
    } catch (err) {
      if (err.code && /^(EACCES|EPERM|ENOSPC|ENOENT|EROFS|EIO)$/.test(err.code)) throw err;
      if (summary.errors++ < 5) console.warn(task.slug, err.message);
      if (err.blocked || summary.errors >= 24) break;
    }
    if (summary.attempted % 100 === 0) console.log(new Date().toISOString(), JSON.stringify(summary));
  }
  if (summary.planned && summary.updated < summary.planned * .5) {
    console.warn("::warning::区县与板块刷新未过半，未通过核对的页面保留原日期和数据");
  }
  console.log("板块参考价与小区榜单", JSON.stringify(summary));
  return { summary, shards };
}

module.exports = { districtReview, parseBoardPage, parseDistrictPage, applyBoardPage, refreshBoards, planBoards };
