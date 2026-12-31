// Weekly rotation. Missing observations get a bounded share of each batch,
// even on a slow connection. A broken page must not monopolize every run.
// The queue never writes dates. Only a validated observation may do that.
const DAY = 86400000;

function refreshPlan(jobs, { limit, now = Date.now(), previous, key, tie = () => 0 }) {
  if (!Number.isInteger(limit) || limit < 1) throw Error("刷新数量无效");
  const week = Math.floor(now / (7 * DAY));
  const a = [], b = [];
  for (const job of jobs) {
    const prev = previous(job);
    if (!Number.isFinite(prev) || prev <= 0) b.push(job);
    else a.push(job);
  }
  const compare = (x, y) => tie(x, y) || key(x).localeCompare(key(y), "en");
  // Give each city a turn among equally old observations. Stamp comparisons
  // use whole Beijing calendar days so a few seconds cannot bias a city.
  const day = job => Math.floor((previous(job) + 8 * 3600000) / DAY);
  a.sort((x, y) => day(x) - day(y) || compare(x, y));
  b.sort(compare);
  const count = Math.min(limit, jobs.length);
  const unknown = Math.min(b.length, Math.max(count - a.length, Math.ceil(count / 8)));
  const start = b.length ? (week * unknown) % b.length : 0;
  const out = [];
  let i = 0, n = 0;
  while (out.length < count) {
    if (n < Math.floor((out.length + 1) * unknown / count)) out.push(b[(start + n++) % b.length]);
    else out.push(a[i++]);
  }
  return out;
}

module.exports = { refreshPlan };
