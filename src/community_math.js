// Keep the original OSM feature and name for attribution. Only append
// a reviewed phase or section while both the id and source name match.
// Prefix-preserving names stay in the same search-index bucket.
function reviewedHomeName(sections, name, id) {
  const row = sections.get(id);
  return row && row.base === name && row.name.startsWith(name) ? row.name : name;
}

// Matching is deliberately conservative. Preserve phases, numbers and directions.
function normalizeCommName(name) {
  let s = String(name || "")
    .replace(/[·・.\-_\s()（）【】[\]]+/g, "")
    .replace(/Ⅲ|III/g, "3")
    .replace(/Ⅳ|IV/g, "4")
    .replace(/Ⅱ|II/g, "2")
    .replace(/Ⅰ/g, "1")
    .replace(/[壹一](?=[期区号栋])/g, "1")
    .replace(/[贰二两](?=[期区号栋])/g, "2")
    .replace(/[叁三](?=[期区号栋])/g, "3")
    .replace(/[肆四](?=[期区号栋])/g, "4")
    .replace(/[伍五](?=[期区号栋])/g, "5")
    .toLowerCase()
    .trim();
  // Preserve phases, directions and distinctive suffixes. A different development
  // in the same city must never inherit a price just because its prefix matches.
  return s.length > 4 ? s.replace(/小区$/, "") : s;
}

function verifiedNameMatch(entries, district) {
  if (!entries?.size) return null;
  let closest = null, general = null, ambiguous = false;
  for (const record of entries.values()) {
    if (district && record.sk === district) {
      if (closest && closest.item.id !== record.item.id) return null;
      if (!closest || record.pIdx >= 0) closest = record;
    } else if (record.sk) ambiguous = true;
    else {
      if (general && general.item.id !== record.item.id) ambiguous = true;
      general = record;
    }
  }
  return closest || (ambiguous ? null : general);
}

function sampleDay(raw) {
  if (typeof raw !== "string" || !Number.isFinite(Date.parse(raw))) return "";
  return new Date(Date.parse(raw) + 8 * 3600000).toISOString().slice(0, 10);
}

// Use one real point nearest to the centre of a compact group. A scattered
// homonym must not be used as a price location. For board anchors we require
// two distinct homes and a strict local majority.
function homeAnchor(points, scale, board = false) {
  const count = points?.length;
  if (!count || (board && count < 2) || !(scale > 0) || count > 120) return null;
  let best = null, support = 0, bestSum = Infinity;
  for (const point of points) {
    const radius = (board ? 1.5 : .8) * scale / (111.32 * Math.cos(point.lat * Math.PI / 180));
    let near = 0, sum = 0;
    for (const other of points) {
      const d2 = (point.x - other.x) ** 2 + (point.y - other.y) ** 2;
      if (d2 > radius * radius) {
        if (!board) return null;
        continue;
      }
      near++;
      sum += d2;
    }
    if (near > support || (near === support && sum < bestSum)) {
      best = point; support = near; bestSum = sum;
    }
  }
  return support > count / 2 ? best : null;
}

if (typeof module !== "undefined" && module.exports) module.exports = { reviewedHomeName, normalizeCommName, verifiedNameMatch, sampleDay, homeAnchor };
