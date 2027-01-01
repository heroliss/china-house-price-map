// Split only the source's already checked, deduplicated sales. The
// unrounded area of each observation decides the bucket, never a group mean.
const { areaBand } = require("../../src/market_math");

function withSaleBands(record, rows, links) {
  const groups = new Map();
  for (const row of rows) {
    const band = areaBand(row.area);
    if (band < 0) throw Error("缺少成交建筑面积");
    if (!groups.has(band)) groups.set(band, []);
    groups.get(band).push(row);
  }
  if (groups.size === 1) return { ...record, singleBand: groups.keys().next().value };
  const bands = [];
  for (const [band, values] of [...groups].sort(([a], [b]) => a - b)) {
    const count = values.length;
    const units = values.map(r => r.value ?? r.unit).sort((a, b) => a - b);
    const dates = values.map(r => r.date).sort();
    const value = Math.round((units[(count - 1) >> 1] + units[count >> 1]) / 2);
    const meanArea = Math.round(values.reduce((sum, r) => sum + r.area, 0) * 10 / count) / 10;
    bands.push({ band, count, value, meanArea, first: dates[0], last: dates.at(-1), ...links(values) });
  }
  return { ...record, bands };
}

module.exports = { withSaleBands };
