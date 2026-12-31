// Route order and map badges are different projections of the same feed.
// City snapshots may both include a cross-boundary service.
const AtlasRail = (() => {
  function validRouteOrder(city) {
    if (!Array.isArray(city?.stations) || !city.stations.length ||
        !Array.isArray(city.lines) || !city.lines.length || !Array.isArray(city.excluded) ||
        !city.excluded.every(r => Array.isArray(r) && typeof r[0] === "string" && Number.isFinite(r[1]) &&
          Number.isFinite(r[2]) && (r[3] === "0" || r[3] === "3"))) return false;
    const seen = new Set();
    for (const line of city.lines) {
      if (!Array.isArray(line?.stops) || line.stops.length < 2 || line.stops.length !== line.pts?.length ||
          typeof line.n !== "string" || typeof line.b !== "string" || !/^#[0-9a-f]{6}$/i.test(line.cl)) return false;
      for (const [i, index] of line.stops.entries()) {
        const st = city.stations[index], p = line.pts[i];
        if (!Number.isInteger(index) || !st || !st.p || !Array.isArray(st.ls) ||
            !st.ls.some(k => city.lines[k]?.b === line.b && city.lines[k]?.cl === line.cl) ||
            !Array.isArray(p) || !(Math.abs(st.p[0] - p[0]) < .005 && Math.abs(st.p[1] - p[1]) < .005)) return false;
        seen.add(index);
      }
    }
    return seen.size === city.stations.length;
  }

  function build(cities) {
    const points = new Map(), byKey = new Map(), skipped = [];
    for (const [ci, city] of cities.entries()) {
      for (const row of city.excluded || []) skipped.push(row);
      for (const [si, st] of city.stations.entries()) {
        const id = JSON.stringify([st.n, ...st.p]), key = ci + ":" + si;
        let node = points.get(id);
        if (!node) {
          node = { key, name: st.n, lon: st.p[0], lat: st.p[1], cities: [], lines: [], routes: [], hub: false, transfer: false };
          points.set(id, node);
        }
        byKey.set(key, node);
        if (!node.cities.includes(city.c)) node.cities.push(city.c);
        node.hub ||= !!st.hub;
        for (const i of st.ls) {
          const line = city.lines[i];
          if (line && !node.lines.some(l => l.b === line.b && l.cl === line.cl)) node.lines.push(line);
        }
        node.transfer ||= Boolean(st.t || node.lines.length > 1);
      }
    }
    const paths = new Map();
    for (const [ci, city] of cities.entries()) {
      for (const [li, line] of city.lines.entries()) {
        if (!Array.isArray(line.stops)) continue;
        const keys = line.stops.map(i => byKey.get(ci + ":" + i)?.key);
        if (keys.length < 2 || keys.some(k => !k)) continue;
        const a = keys.join(","), b = [...keys].reverse().join(",");
        const sig = line.cl + "|" + (line.lo || 0) + "|" + (a < b ? a : b);
        if (paths.has(sig)) {
          paths.get(sig).traces.push([ci, li]);
          continue;
        }
        const route = { line, keys, traces: [[ci, li]] };
        paths.set(sig, route);
        keys.forEach((k, index) => {
          const row = byKey.get(k);
          if (row.routes.every(e => e.route !== route)) row.routes.push({ route, index });
        });
      }
    }
    return { nodes: [...points.values()], byKey, skipped };
  }

  function adjacent(entry, step) {
    if (!entry) return null;
    const { route: { line, keys }, index } = entry;
    const i = index + step;
    return (line.lo ? keys[(i + keys.length) % keys.length] : keys[i]) || null;
  }
  return { validRouteOrder, build, adjacent };
})();

if (typeof module !== "undefined" && module.exports) module.exports = AtlasRail;
