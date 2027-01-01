// Read-only public aggregates. No individual transaction is downloaded.
// Validate the denominator before accepting an area. A "plate" filter can
// return other plates, and each page can be truncated to the top 200 groups.
const assert = require("node:assert/strict");
const { normalizeCommName } = require("../../src/community_math");
const { day: validDay, areaBand } = require("../../src/market_math");

const groupsOf = d => d.group_by.join(",");
const total = rows => rows.reduce((n, r) => n + r.deal_count, 0);
const by = (rows, fn) => {
  const map = new Map();
  for (const row of rows) {
    const key = fn(row);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(row);
  }
  return map;
};
const label = (district, name) => district + "|" + normalizeCommName(name);
const bandGroup = "district,community,area_band";
// Normalise punctuation, never infer a band from an average area.
function bandNumber(name) {
  if (typeof name !== "string") return -1;
  const key = name.replace(/\s|㎡|平米|平方米|m²/gi, "").replace(/[—–~～至]/g, "-");
  return ["60以下", "60-90", "90-110", "110-140", "140以上"].indexOf(key);
}

const validString = t => typeof t === "string" && !!t.trim() && t.length <= 100;
function verifyStats(data) {
  assert.ok(data?.dataset === "resale" && data.attribution?.siteUrl === "https://www.openshenzhen.cn", "非公开成交统计");
  const f = data.filters;
  assert.ok(f && validDay(f.date_from) && validDay(f.date_to) && f.date_from <= f.date_to &&
    Object.keys(f).every(k => ["date_from", "date_to", "plate", "district", "q"].includes(k)), "统计范围不符");
  assert.ok(["district", "district,plate", "district,community", "district,plate,community", bandGroup].includes(groupsOf(data)));
  assert.ok(Array.isArray(data.rows) && Number.isSafeInteger(data.total_groups) &&
    data.total_groups >= data.rows.length && data.rows.length <= 200, "分组数异常");
  assert.ok(["district", "plate", "q"].every(k => !Object.hasOwn(f, k) || validString(f[k])), "统计筛选异常");
  assert.ok(!data.rows.length || (validDay(data.latest_date) && data.latest_date >= f.date_from &&
    data.latest_date <= f.date_to), "成交截止日期不在查询区间");
  const seen = new Set();
  for (const r of data.rows) {
    const id = JSON.stringify(data.group_by.map(k => r[k]));
    assert.ok(!seen.has(id) && data.group_by.every(k => validString(r[k])), "分组字段无效或重复");
    seen.add(id);
    if (groupsOf(data) === bandGroup) {
      const band = bandNumber(r.area_band);
      const area = r.total_area / r.deal_count;
      // total_area is rounded by the publisher. Allow at most half a
      // square metre of rounding per row, including a value on a boundary.
      assert.ok(band >= 0 && areaBand(area - .51 / r.deal_count) <= band &&
        areaBand(area + .51 / r.deal_count) >= band, "面积段或成交面积不符");
    }
    assert.ok(Number.isSafeInteger(r.deal_count) && r.deal_count > 0 && r.deal_count === r.sample_n &&
      Number.isInteger(r.source_count) && r.source_count > 0 && r.source_count <= r.deal_count, "样本量不符");
    assert.ok(Number.isFinite(r.median_unit_price) && r.median_unit_price >= 8000 && r.median_unit_price <= 300000 &&
      Number.isFinite(r.total_area) && r.total_area >= 15 * r.deal_count && r.total_area <= 1000 * r.deal_count, "成交均价或面积异常");
  }
  return data;
}

// Recover rows omitted by the top-N limit only if all subperiods form one
// exact partition, and the counts match for every previously known group.
// Never compute a median of medians or sum channel counts.
function restoreGroups(pages, area, start, end) {
  const { district, plate, deal_count: expected } = area;
  const matching = p => p.rows.filter(t => t.district === district && t.plate === plate);
  const main = pages.find(d => d.filters.date_from === start && d.filters.date_to === end);
  const rows = main ? matching(main) : [];
  if (total(rows) === expected) return rows;
  if (total(rows) > expected) throw Error("片区套数超出全市统计");
  const parts = pages.filter(d => d !== main && d.rows.length === d.total_groups)
    .sort((a, b) => a.filters.date_from.localeCompare(b.filters.date_from));
  let next = Date.parse(start);
  for (const part of parts) {
    if (Date.parse(part.filters.date_from) !== next) return [];
    next = Date.parse(part.filters.date_to) + 86400000;
  }
  const all = parts.flatMap(matching);
  if (next !== Date.parse(end) + 86400000 || total(all) !== expected) return [];
  const remaining = by(all, t => t.community);
  for (const t of rows) {
    if (total(remaining.get(t.community) || []) !== t.deal_count) return [];
    remaining.delete(t.community);
  }
  const extra = [...remaining.values()];
  if (extra.some(v => v.length !== 1)) return [];
  return rows.concat(extra.flat());
}

function record(r, name) {
  return { name, value: Math.round(r.median_unit_price), count: r.deal_count,
    channels: r.source_count, meanArea: Math.round(r.total_area / r.deal_count * 10) / 10 };
}

// Never combine pre-computed medians. For a single verified plate we can
// still report one literal spelling of the name, with the omissions visible.
// Permit punctuation variants only if there is a unique largest group.
function spellingSubset(rows, name) {
  if (!rows || rows.length < 2 || !name || rows[0].plate === "未知片区" ||
      !rows.every(t => t.plate === rows[0].plate && t.district === rows[0].district &&
        normalizeCommName(t.community) === normalizeCommName(name)) ||
      new Set(rows.map(t => t.community)).size !== rows.length) return null;
  let row = rows.find(r => r.community === name);
  if (!row) {
    const literal = s => s.replace(/[·・.\-_\s()（）【】[\]]+/g, "");
    if (!rows.every(t => literal(t.community) === literal(name))) return null;
    const best = Math.max(...rows.map(t => t.deal_count));
    const largest = rows.filter(t => t.deal_count === best);
    if (largest.length !== 1) return null;
    row = largest[0];
  }
  return { ...record(row, row.community), partialPlate: row.plate, omitted: total(rows) - row.deal_count };
}

const sameArea = (rows, combined) => Math.abs(rows.reduce((sum, r) => sum + r.total_area, 0) -
  combined.total_area) <= .51 * (rows.length + 1);

// Some trades lack a plate. Use a district-wide, exact-name statistic only
// when a second, complete breakdown reproduces every known cell and explains
// the remainder exclusively with the published unknown-plate category.
function confirmsRemainder(doc, known, combined, limit) {
  if (!doc || !limit || doc.total_groups !== doc.rows.length) return false;
  const { district, community } = combined;
  const rows = doc.rows.filter(t => t.district === district && t.community === community);
  const unknown = rows.find(t => t.plate === "未知片区");
  return !!unknown && unknown.deal_count <= limit && rows.length === known.length + 1 &&
    total(rows) === combined.deal_count && sameArea(rows, combined) &&
    known.every(a => a.plate !== "未知片区" && rows.some(b => a.plate === b.plate &&
      a.deal_count === b.deal_count && a.median_unit_price === b.median_unit_price &&
      a.total_area === b.total_area && a.source_count === b.source_count));
}

function attachBands(exact, accepted) {
  const seen = new Map();
  for (const d of exact) {
    if (groupsOf(d) !== bandGroup || !d.filters.district) continue;
    for (const [name, rows] of by(d.rows.filter(r => r.district === d.filters.district), r => r.community)) {
      const target = accepted.get(label(d.filters.district, name));
      if (!target || !target.original || name !== target.original.community ||
          total(rows) !== target.original.deal_count || !sameArea(rows, target.original)) continue;
      const bands = rows.map(t => ({ band: bandNumber(t.area_band), count: t.deal_count,
        value: Math.round(t.median_unit_price), channels: t.source_count,
        meanArea: Math.round(t.total_area / t.deal_count * 10) / 10 })).sort((a, b) => a.band - b.band);
      if (bands.length === 1 && bands[0].value !== target.item.value) continue;
      assert.equal(new Set(bands.map(b => b.band)).size, bands.length, "面积段重复");
      const key = target.item;
      const previous = seen.get(key);
      if (previous) assert.deepEqual(previous, bands, "面积段成交统计存在冲突");
      seen.set(key, bands);
      key.bands = bands;
    }
  }
}

function buildTransactions(data, period) {
  const { start, end } = period;
  assert.ok(validDay(start) && validDay(end) && start <= end, "成交统计期异常");
  const docs = data.map(verifyStats);
  const signatures = new Set();
  for (const d of docs) {
    const f = d.filters;
    const key = JSON.stringify([d.group_by, f.district, f.plate, f.q, f.date_from, f.date_to]);
    assert.ok(!signatures.has(key) && f.date_from >= start && f.date_to <= end, "查询分组重复或越界");
    signatures.add(key);
  }
  const same = d => d.filters.date_from === start && d.filters.date_to === end;
  const exact = docs.filter(same);
  const summary = type => exact.find(d => groupsOf(d) === type &&
    !d.filters.district && !d.filters.plate && !d.filters.q && d.rows.length === d.total_groups);
  const areas = summary("district,plate"), zones = summary("district");
  assert.ok(areas?.rows.length && zones?.rows.length && total(areas.rows) === total(zones.rows), "缺少完整的区或片区汇总");
  for (const zone of zones.rows) {
    assert.equal(total(areas.rows.filter(a => a.district === zone.district)), zone.deal_count, zone.district + "的套数未对平");
  }
  const periodEnd = areas.latest_date;
  assert.ok(validDay(periodEnd) && start <= periodEnd && periodEnd <= end &&
    periodEnd === zones.latest_date && docs.every(d => !d.rows.length || d.latest_date <= periodEnd), "统计截止日冲突");
  const detail = docs.filter(d => groupsOf(d) === "district,plate,community" && !d.filters.q);
  const complete = [], missing = [];
  for (const area of areas.rows) {
    const pages = detail.filter(d => d.filters.district === area.district && d.filters.plate === area.plate);
    const region = detail.find(d => same(d) && d.filters.district === area.district && !d.filters.plate && d.total_groups === d.rows.length);
    const rows = restoreGroups(region ? [region] : pages, area, start, end);
    if (rows.length) complete.push(...rows);
    else missing.push([area.district, area.plate, area.deal_count]);
  }
  const named = exact.filter(d => groupsOf(d) === "district,community" && d.filters.district && !d.filters.plate);
  const allByName = by(complete, r => label(r.district, r.community));
  const fullName = new Map(), merged = new Map();
  for (const d of named) {
    const f = d.filters;
    const matched = d.rows.filter(r => r.district === f.district);
    for (const r of matched) {
      if (f.q && f.q !== r.community) continue;
      const k = label(r.district, r.community);
      const index = k + "|" + r.community;
      const prev = fullName.get(index);
      if (!prev || !f.q) fullName.set(index, r);
    }
    // Same project, different punctuation. Get a direct aggregate for the
    // combined spellings only after checking the entire set behind that query.
    if (!f.q || d.total_groups !== matched.length || matched.length < 2) continue;
    const key = label(f.district, matched[0].community);
    const sources = allByName.get(key);
    if (!sources || matched.some(r => label(r.district, r.community) !== key) ||
        total(matched) !== total(sources)) continue;
    const single = exact.find(t => groupsOf(t) === "district" && t.filters.q === f.q &&
      t.filters.district === f.district && !t.filters.plate && t.total_groups === 1 &&
      t.rows[0]?.district === f.district && total(t.rows) === total(matched));
    if (single) merged.set(key, single.rows[0]);
  }
  const records = new Map(), skipped = [], spellings = new Map(), accepted = new Map();
  const remainders = new Map(missing.filter(t => t[1] === "未知片区").map(t => [t[0], t[2]]));
  const checks = exact.filter(t => groupsOf(t) === "district,plate,community" &&
    t.filters.q && t.filters.district && !t.filters.plate);
  for (const [key, rows] of allByName) {
    const names = [...new Set(rows.map(t => t.community))];
    const direct = names.length === 1 ? fullName.get(key + "|" + names[0]) : merged.get(key);
    // A larger count can include another location sharing this name, or a
    // backfilled period. Do not silently replace the verified area aggregate.
    let r = direct && direct.deal_count === total(rows) && sameArea(rows, direct) ? direct :
      rows.length === 1 ? rows[0] : null;
    if (direct && names.length === 1 && direct.deal_count > total(rows)) {
      const d = direct.district;
      const check = checks.find(t => t.filters.district === d && t.filters.q === names[0]);
      if (confirmsRemainder(check, rows, direct, remainders.get(d))) {
        remainders.set(d, remainders.get(d) - (direct.deal_count - total(rows)));
        r = direct;
      }
    }
    if (!r) {
      skipped.push(key);
      if (names.length > 1) spellings.set(key, rows);
      continue;
    }
    const item = record(r, names[0]);
    records.set(key, item);
    if (names.length === 1) accepted.set(key, { item, original: r });
  }
  attachBands(exact, accepted);
  return { period: { start, end, last: periodEnd }, records, spellings, missing, skipped, checked: total(complete), total: total(zones.rows) };
}

// The release window must be declared before importing. Never silently
// shrink a city query when a request fails. A named regional edition must
// reproduce every named plate, as well as >=95% of its district totals.
function reviewedQuarter(docs, window, districts) {
  const tx = buildTransactions(docs, window);
  if (districts !== undefined) {
    const all = docs.find(d => groupsOf(d) === "district" && !d.filters.district &&
      !d.filters.plate && !d.filters.q && d.filters.date_from === window.start &&
      d.filters.date_to === window.end && d.total_groups === d.rows.length);
    assert.ok(Array.isArray(districts) && districts.length && districts.every(name =>
      /^[\u3400-\u9fff]{2,4}$/.test(name) && name !== "未分区" && all.rows.some(t => t.district === name)) &&
      new Set(districts).size === districts.length, "季度核对区名无效、重复或没有区级汇总");
    const includes = k => districts.includes(k.split("|")[0]);
    tx.total = total(all.rows.filter(t => districts.includes(t.district)));
    tx.missing = tx.missing.filter(([d]) => districts.includes(d));
    assert.ok(tx.missing.every(([, plate]) => plate === "未知片区"), "所选区仍有片区未核对");
    tx.checked = tx.total - tx.missing.reduce((sum, a) => sum + a[2], 0);
    for (const index of [tx.records, tx.spellings]) {
      for (const key of index.keys()) if (!includes(key)) index.delete(key);
    }
    tx.skipped = tx.skipped.filter(includes);
    tx.period.districts = [...districts];
  }
  assert.ok(tx.checked >= tx.total * .95, "季度成交片区对平不足，保留旧版");
  return tx;
}

module.exports = { reviewedQuarter, bandGroup, bandNumber, buildTransactions, spellingSubset, restoreGroups, verifyStats, validDay };
