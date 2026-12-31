// Preserves phases, directions, punctuation and numbers. Never use prefix matches.
function estateName(s) {
  return String(s || "").normalize("NFKC").replace(/\s+/g, "")
    .replace(/啓/g, "啟").replace(/滙/g, "匯").replace(/疊/g, "叠").toLowerCase();
}

function matchEstates(stats, centers, macao) {
  const all = [];
  const official = new Map(macao.points.map(([zone, name, x, y, blocks]) =>
    [zone + "|" + name, { x, y, blocks }]));
  for (const key of ["hk", "mo"]) {
    const byName = new Map();
    for (const rec of stats[key].records) {
      const row = { ...rec, key };
      for (const name of new Set([row.n, row.alias].map(estateName))) {
        const id = row.zone + "|" + name;
        byName.set(id, byName.has(id) ? null : row);
      }
      if (key === "mo") {
        row.official = official.get(row.zone + "|" + row.n);
        row.doc = stats.mo.tables[row.table];
      }
      all.push(row);
    }
    for (const [x, y, name, id, zone] of centers[key]) {
      const rec = byName.get(zone + "|" + estateName(name));
      if (rec) {
        rec.osm ||= { x, y, id };
        (rec.osmIds ||= []).push(id);
      }
    }
  }
  return all;
}

if (typeof module !== "undefined" && module.exports) module.exports = { estateName, matchEstates };
