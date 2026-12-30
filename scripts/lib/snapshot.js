// Keep the previous observation when a jump within one update cycle conflicts with
// the source's own month-on-month change. Report the candidates for manual review.
function checkChanges(next, previous) {
  if (!previous) return [];
  const flagged = [];
  for (const [key, row] of Object.entries(next.districtRecords)) {
    const old = previous.districtRecords[key];
    if (!old?.price || row.source !== old.source || row.fetchedAt === old.fetchedAt) continue;
    const age = Date.parse(row.fetchedAt) - Date.parse(old.fetchedAt);
    const delta = row.price / old.price - 1;
    const mom = Number.parseFloat(row.mom) / 100;
    if (age >= 0 && age <= 45 * 86400000 && Math.abs(delta) > 0.20 && Math.abs(delta - mom) > 0.20) {
      flagged.push({ key, old: old.price, candidate: row.price, mom: row.mom, source: row.source });
      next.districtRecords[key] = old;
      next.districtData[key] = previous.districtData[key] || [old.price, old.mom];
    }
  }
  if (flagged.length) next.metadata.reviewChanges = flagged;
  return flagged;
}

module.exports = { checkChanges };
