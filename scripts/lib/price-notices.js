// Only publish the reason and the date of the check. A rejected price
// must not enter a home record, the colour scale or a nearby estimate.
function noteSpread(checks, key, kind, at) {
  if (!checks) return;
  if (!checks.has(key)) checks.set(key, {});
  const checksForHome = checks.get(key);
  if (!checksForHome[kind] || at > checksForHome[kind]) checksForHome[kind] = at;
}

module.exports = { noteSpread };
