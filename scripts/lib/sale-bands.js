// Split only checked, deduplicated transactions. The original area of
// each observation decides its bucket, never the mean of a larger group.
const { areaBand, saleQuarter } = require("../../src/market_math");

function summarize(rows, links) {
  const count = rows.length;
  const units = rows.map(r => r.value ?? r.unit).sort((a, b) => a - b);
  const dates = rows.map(r => r.date).sort();
  const value = Math.round((units[(count - 1) >> 1] + units[count >> 1]) / 2);
  const meanArea = Math.round(rows.reduce((sum, r) => sum + r.area, 0) * 10 / count) / 10;
  return { count, value, meanArea, first: dates[0], last: dates.at(-1), ...links(rows) };
}

function splitAreas(record, rows, links) {
  const groups = new Map();
  for (const row of rows) {
    const band = areaBand(row.area);
    if (band < 0) throw Error("缺少成交建筑面积");
    if (!groups.has(band)) groups.set(band, []);
    groups.get(band).push(row);
  }
  if (groups.size === 1) return { ...record, singleBand: groups.keys().next().value };
  const bands = [...groups].sort(([a], [b]) => a - b)
    .map(([band, values]) => ({ band, ...summarize(values, links) }));
  return { ...record, bands };
}

function withSaleBands(record, rows, links) {
  const full = splitAreas(record, rows, links);
  const { start, end } = saleQuarter;
  // Keep the selected page group and its original observation date. A
  // group wholly inside the quarter is already represented by the parent.
  if (record.last < start || record.first > end || record.first >= start && record.last <= end) return full;
  const part = rows.filter(t => t.date >= start && t.date <= end);
  if (!part.length) return full;
  const q = { name: record.name, at: record.at, ...(record.zone ? { zone: record.zone } : {}), ...summarize(part, links) };
  const prices = part.map(r => r.value ?? r.unit);
  const min = Math.min(...prices), max = Math.max(...prices);
  if (min * 1.8 < q.value || q.value * 1.8 < max || (q.count === 2 && min * 1.8 < max)) return full;
  full.quarter = splitAreas(q, part, links);
  return full;
}

module.exports = { withSaleBands };
