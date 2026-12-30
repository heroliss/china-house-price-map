// Iterative Douglas–Peucker. Use segment distances so a reversal on a narrow
// headland cannot disappear merely because it lies on the same infinite line.
function dpSimplify(points, tolerance) {
  if (points.length <= 2 || tolerance <= 0) return points;
  const keep = new Uint8Array(points.length);
  const last = points.length - 1;
  keep[0] = keep[last] = 1;
  const stack = [0, last];
  while (stack.length) {
    const to = stack.pop(), from = stack.pop();
    const [x, y] = points[from];
    const dx = points[to][0] - x, dy = points[to][1] - y;
    const denom = dx * dx + dy * dy;
    let maxSq = tolerance * tolerance, split = -1;
    for (let i = from + 1; i < to; i++) {
      const rx = points[i][0] - x, ry = points[i][1] - y;
      const t = denom ? Math.max(0, Math.min(1, (rx * dx + ry * dy) / denom)) : 0;
      const d = (rx - t * dx) ** 2 + (ry - t * dy) ** 2;
      if (d > maxSq) { maxSq = d; split = i; }
    }
    if (split < 0) continue;
    keep[split] = 1;
    stack.push(from, split, split, to);
  }
  return points.filter((_, i) => keep[i]);
}

// Check the exported coordinates after rounding. A valid source ring can
// otherwise turn into a zero-area stroke at overview precision.
function ringToSvgPath(points, decimals, precise) {
  if (!points || points.length < 3) return "";
  const vertices = [];
  let area = 0;
  for (const point of points) {
    const digits = precise?.has(point) ? 3 : decimals;
    const x = Math.round(Number(point[0].toFixed(digits)) * 1000);
    const y = Math.round(Number(point[1].toFixed(digits)) * 1000);
    const prev = vertices.at(-1);
    if (prev && prev[0] === x && prev[1] === y) continue;
    if (prev) area += prev[0] * y - x * prev[1];
    vertices.push([x, y]);
  }
  const first = vertices[0], last = vertices.at(-1);
  area += last[0] * first[1] - first[0] * last[1];
  if (!area) return "";
  if (first[0] === last[0] && first[1] === last[1]) vertices.pop();
  return vertices.map(([x, y], i) => `${i ? "L" : "M"}${x / 1000}${y < 0 ? "" : " "}${y / 1000}`).join("") + "Z";
}

/**
 * Shared-arc topological simplifier for a collection of polygon features and optional outline features.
 * Adjacent polygons use the same rounded coordinates on matching shared arcs.
 */
function buildTopologicalLayerPaths(features, outlines, project, tolerance = 0.15) {
  const decimals = tolerance >= 0.08 ? 1 : 2;
  const quantScale = 1000; // Snap once, before matching shared vertices.
  const coordsByKey = new Map();
  const neighborsByKey = new Map();

  const registerPoint = rawCoord => {
    const [px, py] = project(rawCoord);
    if (![px, py].every(Number.isFinite)) throw new Error("边界包含无效坐标");
    const qx = Math.round(px * quantScale);
    const qy = Math.round(py * quantScale);
    const key = `${qx},${qy}`;
    if (!coordsByKey.has(key)) coordsByKey.set(key, [qx / quantScale, qy / quantScale]);
    return key;
  };

  const addNeighbor = (a, b) => {
    let setA = neighborsByKey.get(a);
    if (!setA) { setA = new Set(); neighborsByKey.set(a, setA); }
    setA.add(b);
    let setB = neighborsByKey.get(b);
    if (!setB) { setB = new Set(); neighborsByKey.set(b, setB); }
    setB.add(a);
  };

  const extractRings = geom => {
    if (!geom?.coordinates || !["Polygon", "MultiPolygon"].includes(geom.type)) return [];
    const polys = geom.type === "Polygon" ? [geom.coordinates] : geom.coordinates;
    const rings = [];
    for (const poly of polys) {
      for (const rawRing of poly) {
        if (!rawRing || rawRing.length < 3) continue;
        const keys = [];
        for (let i = 0; i < rawRing.length; i += 1) {
          const k = registerPoint(rawRing[i]);
          if (!keys.length || keys[keys.length - 1] !== k) keys.push(k);
        }
        if (keys.length > 1 && keys[0] === keys[keys.length - 1]) keys.pop();
        if (keys.length < 3) continue;
        for (let i = 0; i < keys.length; i += 1) {
          addNeighbor(keys[i], keys[(i + 1) % keys.length]);
        }
        rings.push(keys);
      }
    }
    return rings;
  };

  const featureRingSets = features.map(f => extractRings(f.geometry));
  const outlineRingSets = (outlines || []).map(f => extractRings(f.geometry));

  // Identify topological junction nodes (degree != 2)
  const junctions = new Set();
  for (const [k, nb] of neighborsByKey.entries()) {
    if (nb.size !== 2) junctions.add(k);
  }

  // Pin two distinct endpoints on isolated closed loops.
  const ensureLoopAnchors = ring => {
    let count = 0;
    for (let i = 0; i < ring.length; i += 1) {
      if (junctions.has(ring[i])) {
        count += 1;
        if (count >= 2) return;
      }
    }
    let minIdx = 0;
    for (let i = 1; i < ring.length; i += 1) {
      if (ring[i] < ring[minIdx]) minIdx = i;
    }
    junctions.add(ring[minIdx]);
    const p0 = coordsByKey.get(ring[minIdx]);
    let farIdx = (minIdx + Math.floor(ring.length / 2)) % ring.length;
    let maxD = -1;
    for (let i = 0; i < ring.length; i += 1) {
      if (i === minIdx) continue;
      const p = coordsByKey.get(ring[i]);
      const d = Math.hypot(p[0] - p0[0], p[1] - p0[1]);
      if (d > maxD) { maxD = d; farIdx = i; }
    }
    junctions.add(ring[farIdx]);
  };

  for (const rSet of featureRingSets) rSet.forEach(ensureLoopAnchors);
  for (const rSet of outlineRingSets) rSet.forEach(ensureLoopAnchors);

  // Decompose rings into shared canonical arcs and simplify each canonical arc ONCE
  const simplifiedArcCache = new Map();

  const simplifyChain = chainKeys => {
    const fwdId = chainKeys.join("|");
    const revKeys = [...chainKeys].reverse();
    const revId = revKeys.join("|");
    const isRev = revId < fwdId;
    const canonId = isRev ? revId : fwdId;
    let arc = simplifiedArcCache.get(canonId);
    if (!arc) {
      const raw = (isRev ? revKeys : chainKeys).map(k => coordsByKey.get(k));
      arc = { raw, points: dpSimplify(raw, tolerance) };
      simplifiedArcCache.set(canonId, arc);
    }
    return { arc, reverse: isRev };
  };

  const decompose = ring => {
    const start = ring.findIndex(k => junctions.has(k));
    const arcs = [];
    let chain = [ring[start]];
    for (let i = 1; i <= ring.length; i++) {
      const k = ring[(start + i) % ring.length];
      chain.push(k);
      if (junctions.has(k)) {
        arcs.push(simplifyChain(chain));
        chain = [k];
      }
    }
    return arcs;
  };

  const assemble = (arcs, raw = false) => {
    const result = [];
    for (const { arc, reverse } of arcs) {
      const pts = raw ? arc.raw : arc.points;
      for (let i = 0; i < pts.length - 1; i++) result.push(pts[reverse ? pts.length - 1 - i : i]);
    }
    return result;
  };

  // Restore collapsed rings from the source before writing *either* side of
  // the border. This also restores matching outlines and shared endpoints.
  const sets = [...featureRingSets, ...outlineRingSets].map(rings => {
    // Sub-pixel sea stacks can dominate the national payload. Preserve the
    // largest ring and the component islands visible at this layer's scale.
    if (rings.length <= 4 || !tolerance) return rings.map(decompose);
    let max = -1, main;
    const visible = [];
    for (const ring of rings) {
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const key of ring) {
        const [x, y] = coordsByKey.get(key);
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      }
      const span = Math.hypot(maxX - minX, maxY - minY);
      if (span > max) { max = span; main = ring; }
      if (span >= tolerance * .65) visible.push(ring);
    }
    return (visible.length ? visible : [main]).map(decompose);
  });
  const precise = new Set();
  for (const rings of sets) {
    for (const arcs of rings) {
      if (ringToSvgPath(assemble(arcs), decimals, precise)) continue;
      const raw = assemble(arcs, true);
      if (!ringToSvgPath(raw, 3)) continue;
      for (const { arc } of arcs) {
        if (arc.points !== arc.raw) arc.points = dpSimplify(arc.raw, tolerance / 6);
      }
      if (ringToSvgPath(assemble(arcs), decimals, precise)) continue;
      for (const point of raw) precise.add(point);
      if (!ringToSvgPath(assemble(arcs), 3)) {
        for (const { arc } of arcs) arc.points = arc.raw;
      }
    }
  }
  const paths = sets.map(rings => rings.map(arcs => ringToSvgPath(assemble(arcs), decimals, precise)).join(""));
  return {
    featurePaths: paths.slice(0, features.length),
    outlinePaths: paths.slice(features.length),
  };
}

module.exports = {
  buildTopologicalLayerPaths,
  dpSimplify,
  ringToSvgPath,
};
