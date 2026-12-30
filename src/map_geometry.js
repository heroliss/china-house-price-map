// Shared with the offline place index builder. Rings use projected map units.
function parseSvgPathRings(d) {
  const rings = [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const subRe = /M([^MZ]+)Z/gi;
  let m;
  while ((m = subRe.exec(String(d || "")))) {
    const nums = m[1].match(/-?\d+(?:\.\d+)?/g);
    if (!nums || nums.length < 6) continue;
    const ring = [];
    for (let i = 0; i < nums.length - 1; i += 2) {
      const x = Number(nums[i]), y = Number(nums[i + 1]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      ring.push([x, y]);
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
    if (ring.length >= 3) rings.push(ring);
  }
  if (!rings.length || !Number.isFinite(minX)) return null;
  return { rings, bbox: { minX, minY, maxX, maxY }, d: String(d) };
}

function pointInRing2D(px, py, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
    if (((yi > py) !== (yj > py)) && (px < ((xj - xi) * (py - yi)) / ((yj - yi) || 1e-9) + xi)) inside = !inside;
  }
  return inside;
}

function pointInRings2D(px, py, rings) {
  let inside = false;
  for (let i = 0; i < rings.length; i += 1) {
    if (pointInRing2D(px, py, rings[i])) inside = !inside;
  }
  return inside;
}

function clipConvexPolyHalfPlane(poly, mx, my, nx, ny) {
  if (!poly || poly.length < 3) return [];
  const out = [];
  for (let i = 0; i < poly.length; i += 1) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const da = (a[0] - mx) * nx + (a[1] - my) * ny;
    const db = (b[0] - mx) * nx + (b[1] - my) * ny;
    if (da >= 0) {
      out.push(a);
      if (db < 0) {
        const t = da / (da - db);
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
    } else if (db >= 0) {
      const t = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

function placeKey(name) {
  // Keep distinctive suffixes (中心区, 村, 新区…) and reject overly broad matches.
  return String(name || "").trim().replace(/(街道办事处|办事处|街道|镇|乡|社区|片区|板块)$/, "");
}

function uniquePlace(points, inside) {
  let result = null;
  for (const p of points || []) {
    if (!inside(p)) continue;
    if (result) return null;
    result = p;
  }
  return result;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { parseSvgPathRings, pointInRings2D, clipConvexPolyHalfPlane, placeKey, uniquePlace };
}
