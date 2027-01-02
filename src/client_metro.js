// Lazy metro network, labels, search and station interaction.
async function ensureMetroLoaded() {
  if (metroNetworkCache) return metroNetworkCache;
  if (metroNetworkLoading) return metroNetworkLoading;
  const url = typeof metroUrl !== "undefined" ? metroUrl : "data/china_metro.json";
  metroNetworkLoading = loadAsset(url, j => Array.isArray(j?.cities) && j.cities.length &&
    j.cities.every(c => (j.version !== 2 || AtlasRail.validRouteOrder(c)) && Array.isArray(c?.stations) && Array.isArray(c.lines) &&
      c.lines.every(l => l && typeof l === "object") &&
      c.stations.every(st => typeof st?.n === "string" && Array.isArray(st.p) && AtlasGeo.validPoint(st.p[0], st.p[1]) &&
        Array.isArray(st.ls) && st.ls.every(i => Number.isInteger(i) && c.lines[i]))))
    .then(json => {
      if (json) {
        for (const city of json.cities) {
          for (const line of city.lines) Object.assign(line, AtlasMath.badgeColors(line.cl));
        }
        metroNetworkCache = json;
        microDataVersion += 1;
        invalidateStreetSeedsForVisible();
        refreshOpenTooltipIfAny();
      }
      return metroNetworkCache;
    })
    .finally(() => { metroNetworkLoading = null; });
  return metroNetworkLoading;
}

// Use the network station once across the map, directory, distance filters
// and home panels. Keep OSM-only stations and distinguish individual exits.
let networkFacilities = null;
const stationKey = name => String(name).replace(/(?:地铁)?站$/, "").replace(/\s+/g, "");
function stationFacilities() {
  if (!metroNetworkCache) return null;
  if (networkFacilities?.source === metroNetworkCache) return networkFacilities;
  const graph = AtlasRail.build(metroNetworkCache.cities);
  const byName = new Map(), pois = [];
  for (const st of graph.nodes) {
    const lines = st.lines;
    const route = lines.slice(0, 2).map(line => line.b).filter(Boolean).join("/");
    const suffix = /^[0-9/]+$/.test(route) ? "号线" : "";
    const item = { kind: "subway", network: true, name: st.name, lon: st.lon, lat: st.lat, mKey: st.key,
      color: lines[0]?.cl || "#0284c7", shortName: route ? st.name + "(" + route + suffix + ")" : st.name };
    pois.push(item);
    st.place = item;
    const name = stationKey(st.name);
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push(item);
  }
  return networkFacilities = { source: metroNetworkCache, ...graph, byName, pois, suppressed: new WeakMap() };
}
function duplicateStation(p) {
  if ((p.kind !== "subway" && p.kind !== "exit") || p.network || !metroNetworkCache) return false;
  const index = stationFacilities();
  if (index.suppressed.has(p)) return index.suppressed.get(p);
  // Don't put a closed/reserved stop back into the distance filter via an
  // independent OSM point. Only suppress entrances right at that station.
  const skipped = index.skipped.some(([, x, y]) => Math.abs(p.lon - x) < .004 &&
    Math.abs(p.lat - y) < .003 && haversineKm(x, y, p.lon, p.lat) <= (p.kind === "exit" ? .25 : .3));
  const duplicates = p.kind === "subway" && index.byName.get(stationKey(p.name))
    ?.some(st => haversineKm(p.lon, p.lat, st.lon, st.lat) <= .35);
  index.suppressed.set(p, skipped || !!duplicates);
  return skipped || !!duplicates;
}
function* facilityCells() {
  const stations = stationFacilities();
  if (stations) yield stations;
  yield* microCellCache.values();
}

// An OSM entrance code alone does not establish a station link. Give the
// nearest station as a location hint only when the runner-up is well separated.
let entranceStationIndex = null;
function entranceHint(p) {
  if (p?.kind !== "exit" || !metroNetworkCache || !AtlasGeo.validPoint(p.lon, p.lat)) return "";
  if (entranceStationIndex?.data !== metroNetworkCache) {
    const grid = new Map();
    for (const city of metroNetworkCache.cities) for (const st of city.stations) {
      const key = Math.floor(st.p[0] * 100) * 20000 + Math.floor(st.p[1] * 100);
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push(st);
    }
    entranceStationIndex = { data: metroNetworkCache, grid };
  }
  const col = Math.floor(p.lon * 100), row = Math.floor(p.lat * 100);
  let best = Infinity, second = Infinity, name = "";
  for (let x = col - 1; x <= col + 1; x++) {
    for (let y = row - 1; y <= row + 1; y++) {
      const candidates = entranceStationIndex.grid.get(x * 20000 + y);
      if (!candidates) continue;
      for (const st of candidates) {
        const m = 1000 * haversineKm(p.lon, p.lat, ...st.p);
        if (m < best) {
          if (name !== st.n) second = best;
          best = m;
          name = st.n;
        } else if (m < second && name !== st.n) second = m;
      }
    }
  }
  if (!name || best > 250 || second - best < 90 || p.name?.includes(name)) return "";
  return "近" + name + (name.endsWith("站") ? "" : "站");
}
function facilityName(p) {
  if (p.network) return fmtMetroStationTitle(p.name);
  const hint = entranceHint(p);
  return hint ? (p.anonymous ? "地铁口" : p.name) + " · " + hint : p.name;
}

function metroLineChip(line, label) {
  const { cl, ink } = line || AtlasMath.badgeColors(null);
  return `<span class="metroLineChip" style="background:${cl};color:${ink}">${escapeHtml(label || line?.n || "地铁")}</span>`;
}

function buildSmoothMetroPath(rawPts, isLoop) {
  if (!Array.isArray(rawPts) || rawPts.length < 2) return "";
  const pts = rawPts.map(ll => projectLonLat(ll[0], ll[1]));
  if (pts.length === 2) {
    return `M${pts[0].x.toFixed(4)} ${pts[0].y.toFixed(4)}L${pts[1].x.toFixed(4)} ${pts[1].y.toFixed(4)}`;
  }
  const seg = isLoop ? [...pts, pts[0]] : pts;
  let d = `M${seg[0].x.toFixed(4)} ${seg[0].y.toFixed(4)}`;
  for (let i = 1; i < seg.length - 1; i += 1) {
    const p0 = seg[i - 1], p1 = seg[i], p2 = seg[i + 1];
    const d1 = Math.hypot(p1.x - p0.x, p1.y - p0.y);
    const d2 = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const r = Math.min(d1, d2) * 0.22;
    if (r < 1e-4) {
      d += `L${p1.x.toFixed(4)} ${p1.y.toFixed(4)}`;
      continue;
    }
    const ax = p1.x - ((p1.x - p0.x) / d1) * r;
    const ay = p1.y - ((p1.y - p0.y) / d1) * r;
    const bx = p1.x + ((p2.x - p1.x) / d2) * r;
    const by = p1.y + ((p2.y - p1.y) / d2) * r;
    d += `L${ax.toFixed(4)} ${ay.toFixed(4)}Q${p1.x.toFixed(4)} ${p1.y.toFixed(4)} ${bx.toFixed(4)} ${by.toFixed(4)}`;
  }
  const last = seg[seg.length - 1];
  d += `L${last.x.toFixed(4)} ${last.y.toFixed(4)}`;
  if (isLoop) d += "Z";
  return d;
}

function prepareMetroCityGeometry(city) {
  if (city._prepared) return;
  const nw = projectLonLat(city.bbox[0], city.bbox[3]);
  const se = projectLonLat(city.bbox[2], city.bbox[1]);
  city._projBbox = {
    minX: Math.min(nw.x, se.x),
    maxX: Math.max(nw.x, se.x),
    minY: Math.min(nw.y, se.y),
    maxY: Math.max(nw.y, se.y),
  };
  for (let i = 0; i < city.lines.length; i += 1) {
    const ln = city.lines[i];
    ln._d = buildSmoothMetroPath(ln.pts, !!ln.lo);
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let p = 0; p < (ln.pts?.length || 0); p += 1) {
      const pt = projectLonLat(ln.pts[p][0], ln.pts[p][1]);
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }
    if (Number.isFinite(minX)) ln._bbox = { minX, maxX, minY, maxY };
  }
  for (let i = 0; i < city.stations.length; i += 1) {
    const st = city.stations[i];
    st._pt = projectLonLat(st.p[0], st.p[1]);
  }
  city._prepared = true;
}

// Keep line colours on the outer ring. In the neighbourhood overview use
// the same M as the transport key, leaving the base circle as the hit area.
function stationPoint(node, r, badge) {
  const cl = node.lines[0].cl, second = node.lines[1]?.cl || cl;
  const dot = `<circle r="${r}" fill="#fff" stroke="${cl}" stroke-width="${node.transfer ? 2.1 : 1.7}"/>`;
  if (!badge) return dot + (node.transfer ? `<circle r="1.7" fill="${second}"/>` : "");
  const arc = node.transfer ?
    `<path d="M0 -${r}A${r} ${r} 0 0 0 0 ${r}" fill="none" pointer-events="none" stroke="${second}" stroke-width="2.1"/>` : "";
  return dot + arc + scoutSymbol(osmCatalog.subway, r - 1.65, false);
}

function prepareMetroNetwork(placedBoxes) {
  if (!metroLineLayer || !metroStationLayer) return;
  renderedMetroStationsByKey.clear();

  mapShell.classList.toggle("railOverview", state.scale < 180);
  if (!metroVisible || state.scale < MAP_ZOOM.metro) {
    if (metroLineLayer.innerHTML) metroLineLayer.innerHTML = "";
    if (metroStationLayer.innerHTML) metroStationLayer.innerHTML = "";
    lastMetroLineKey = "";
    return;
  }
  if (!metroNetworkCache) {
    ensureMetroLoaded().then(j => {
      if (j && metroVisible && state.scale >= MAP_ZOOM.metro && typeof scheduleTransform === "function") {
        scheduleTransform({ forceLabels: true });
      }
    });
    return;
  }

  const vb = visibleContentBounds();
  const visibleCities = [];
  for (let i = 0; i < metroNetworkCache.cities.length; i += 1) {
    const city = metroNetworkCache.cities[i];
    if (!city._prepared) prepareMetroCityGeometry(city);
    if (intersects(vb, city._projBbox)) visibleCities.push({ city, cityIdx: i });
  }

  if (!visibleCities.length) {
    if (metroLineLayer.innerHTML) metroLineLayer.innerHTML = "";
    if (metroStationLayer.innerHTML) metroStationLayer.innerHTML = "";
    lastMetroLineKey = "";
    return;
  }

  // 1. Render smooth official-color metro polylines (cached until visible cities change)
  const lineKey = visibleCities.map(v => v.city.ad).join(",");
  if (lineKey !== lastMetroLineKey) {
    lastMetroLineKey = lineKey;
    highlightStationRoute();
    const casings = [];
    const strokes = [];
    for (let vi = 0; vi < visibleCities.length; vi += 1) {
      const { city, cityIdx } = visibleCities[vi];
      for (let li = 0; li < city.lines.length; li += 1) {
        const ln = city.lines[li];
        if (!ln._d) continue;
        casings.push('<path class="metroLineCasing" d="' + ln._d + '"></path>');
        strokes.push('<path class="metroLinePath" data-mcity="' + cityIdx + '" data-mline="' + li + '" d="' + ln._d + '" stroke="' + ln.cl + '"></path>');
      }
    }
    metroLineLayer.innerHTML = casings.join("") + strokes.join("");
  }

  // Reserve physical dots first. Candidate labels can wait until we know
  // which homes and which nearby transport badges actually fit this frame.
  const showMetroLabels = typeof isLabelCatVisible !== "function" || isLabelCatVisible("metro");
  const dotSMul = (typeof getCssNormFactor === "function" ? getCssNormFactor() : 1) * Math.pow(typeof getMetroDotUserMul === "function" ? getMetroDotUserMul() : 1, 0.6);
  const dotScale = dotSMul / state.scale * (.52 + .48 * smoothStep01(105, 320, state.scale));
  // In short split-screen maps even a handful of M symbols can leave no
  // space for a price. Keep line rings until the stations spread out.
  const compact = getViewportLabelFactor() < .42 && isLabelCatVisible("comm");
  const badgeMode = state.scale >= 400 && showMetroLabels && isLabelCatVisible("poi") &&
    scoutGroup === "all" && !scoutKind && !coverageOn();
  const dots = new Map();
  const stCands = [], rail = stationFacilities();

  for (let vi = 0; vi < visibleCities.length; vi += 1) {
    const { city, cityIdx } = visibleCities[vi];
    for (let si = 0; si < city.stations.length; si += 1) {
      const st = city.stations[si];
      const pt = st._pt;
      if (!pt || pt.x < vb.minX || pt.x > vb.maxX || pt.y < vb.minY || pt.y > vb.maxY) continue;
      const node = rail.byKey.get(cityIdx + ":" + si);
      if (!node || node.key !== cityIdx + ":" + si) continue;
      const primaryLn = node.lines[0];
      if (!primaryLn) continue;
      const isTransfer = node.transfer;
      const hub = node.hub || node.lines.length >= 3;
      renderedMetroStationsByKey.set(node.key, {
        key: node.key, city: node.cities.join("/"), name: st.n, lon: st.p[0], lat: st.p[1],
        pt, hub: node.hub, transfer: isTransfer, lines: node.lines,
      });
      let radius = 0;
      if (hub || state.scale >= 170 || (state.scale >= 85 && isTransfer)) {
        const showBadge = badgeMode && (!compact || hub || state.scale >= 1450);
        const rOut = showBadge ? (hub ? 10.8 : isTransfer ? 10 : 8.9) * labelCfg.poiIcon :
          (hub ? 5.2 : isTransfer ? 4.4 : 3.1);
        radius = (rOut + (isTransfer ? 1.05 : .85)) * dotScale * state.scale;
        const x = state.x + pt.x * state.scale, y = state.y + pt.y * state.scale;
        placedBoxes.push({ minX: x - radius, maxX: x + radius, minY: y - radius, maxY: y + radius, metroDot: node.key });
        const transform = `translate(${pt.x.toFixed(4)} ${pt.y.toFixed(4)}) scale(${dotScale.toFixed(6)})`;
        const aria = escapeHtml(st.n + (isTransfer ? " · 地铁换乘站" : " · 地铁站"));
        dots.set(node.key,
          `<g class="metroStDot${showBadge ? " metroBadge" : ""}" aria-label="${aria}" data-mkey="${node.key}" transform="${transform}">` +
          stationPoint(node, rOut, showBadge) + "</g>");
      }

      if (!showMetroLabels) continue;
      // 只有周边可见的街区视野才省略站名。关闭周边、打开覆盖图、
      // 拉远查线路时，仍按独立的地铁标注设置显示名称。
      if (labelCfg.poiSymbolsOnly && state.scale >= 400 && isLabelCatVisible("poi") &&
          scoutGroup !== "none" && !coverageOn()) continue;

      if (state.scale < (hub ? 65 : isTransfer ? 130 : 220)) continue;

      const prio = (node.hub ? 40 : 0) + node.lines.length * 10 + (isTransfer ? 6 : 0);
      stCands.push({ city, cityIdx, st, si, pt, hub, isTransfer, prio, node, radius });
    }
  }

  return { placedBoxes, dots, stCands };
}

function renderMetroNetwork(frame) {
  if (!frame) return;
  const { placedBoxes, dots, stCands } = frame;
  const labelParts = [];
  const covered = new Set();
  for (const b of placedBoxes) {
    if (!b.metroDot || !b.covered) continue;
    covered.add(b.metroDot);
    dots.delete(b.metroDot);
  }
  stCands.sort((a, b) => b.prio - a.prio);
  const budgetFactor = getEffectiveLabelBudgetFactor();
  const maxStLabels = Math.round((state.scale >= 340 ? 26 : state.scale >= 190 ? 16 : 8) * budgetFactor);
  const metroPad = typeof getLabelCollisionPad === "function" ? getLabelCollisionPad(2) : 2;

  for (let i = 0; i < stCands.length && labelParts.length < maxStLabels; i += 1) {
    const item = stCands[i];
    const { city, cityIdx, st, si, pt } = item;
    const key = `${cityIdx}:${si}`;
    if (covered.has(key)) continue;
    const lineObjs = item.node.lines.slice(0, 3);
    const shortName = formatSmartBadgeName(st.n, 22, city.c);

    // Account for all visible line badges when checking collisions.
    let badgeTotalW = 0;
    const badgeSpecs = lineObjs.map(ln => {
      const bTxt = ln.b.slice(0, 3);
      const bw = Math.max(13, Math.ceil(measureSvgTextPx(bTxt, 8.6, 850) + 6));
      const spec = { bTxt, bw, cl: ln.cl, ink: ln.ink, xOff: badgeTotalW };
      badgeTotalW += bw + 2.5;
      return spec;
    });
    const namePx = measureSvgTextPx(shortName, 10.4, 800);
    const pillW = Math.ceil(3.5 + badgeTotalW + 2.5 + namePx + 5);
    const pillH = 17;
    const sMul = typeof getLabelSMul === "function" ? getLabelSMul("metro", { hub: item.hub, transfer: item.isTransfer }) : 1;
    const nodeScale = sMul / state.scale;
    const sx = state.x + pt.x * state.scale;
    const lift = Math.max(0, item.radius + metroPad - 5.5 * sMul);
    const baseSy = state.y + pt.y * state.scale - lift;
    const box = { minX: sx - (pillW / 2) * sMul - metroPad, maxX: sx + (pillW / 2) * sMul + metroPad, minY: baseSy - 22.5 * sMul - metroPad, maxY: baseSy - 5.5 * sMul + metroPad };

    let hit = false;
    for (let j = 0; j < placedBoxes.length; j += 1) {
      const b = placedBoxes[j];
      if (b.metroDot === key) continue;
      if (box.minX < b.maxX && box.maxX > b.minX && box.minY < b.maxY && box.maxY > b.minY) { hit = true; break; }
    }
    if (hit) continue;
    placedBoxes.push(box);

    const leftX = -pillW / 2;
    const badgesMarkup = badgeSpecs.map(bs => {
      const bx = leftX + 3.5 + bs.xOff;
      return '<rect class="metroStShield" x="' + bx.toFixed(1) + '" y="-20.5" width="' + bs.bw + '" height="13" rx="3.5" fill="' + bs.cl + '"></rect>' +
        '<text class="metroBadgeTxt" fill="' + bs.ink + '" x="' + (bx + bs.bw / 2).toFixed(1) + '" y="-11.1" text-anchor="middle">' + escapeHtml(bs.bTxt) + "</text>";
    }).join("");
    const textX = leftX + 3.5 + badgeTotalW + 2.5;

    labelParts.push(
      '<g class="metroStNode" data-mkey="' + key + '" transform="translate(' + pt.x.toFixed(4) + " " + (pt.y - lift / state.scale).toFixed(5) + ") scale(" + nodeScale.toFixed(6) + ')">' +
      '<rect class="metroStBg" x="' + leftX.toFixed(1) + '" y="-22.5" width="' + pillW + '" height="' + pillH + '" rx="5.5"></rect>' +
      badgesMarkup +
      '<text class="metroStTxt" x="' + textX.toFixed(1) + '" y="-10.3">' + escapeHtml(shortName) + "</text></g>"
    );
  }

  metroStationLayer.innerHTML = [...dots.values()].join("") + labelParts.join("");
}

function searchMetroStations(queryLower) {
  if (!queryLower || queryLower.length < 2) return [];
  if (!metroNetworkCache) {
    ensureMetroLoaded().then(j => { if (j && typeof search !== "undefined" && search.value.trim().length >= 2 && typeof renderRows === "function") renderRows(search.value); });
    return [];
  }
  const hits = [];
  const cities = new Set(metroNetworkCache.cities.map(c => c.c).filter(withinSearchProvince));
  const query = queryLower.replace(/\s+/g, "");
  for (const node of stationFacilities().nodes) {
    const name = node.name.toLowerCase();
    const possible = node.cities.find(c => cities.has(c) &&
      [name, fmtMetroStationTitle(name)].some(v => (c + v).includes(query) || (c + "市" + v).includes(query)));
    if (!possible) continue;
    const exact = [name, fmtMetroStationTitle(name)].some(n => [n, possible + n, possible + "市" + n].includes(query));
    hits.push({ ...node.place, exact, city: possible, lines: node.lines, transfer: node.transfer, hub: node.hub });
  }
  hits.sort((a, b) => Number(b.exact) - Number(a.exact) || Number(b.hub) - Number(a.hub) || b.lines.length - a.lines.length);
  return hits.slice(0, 5);
}

function onTapMetroStation(mKey) {
  const st = stationFacilities()?.byKey.get(mKey);
  if (!st) return;
  visitStation(st.key, null, false);
}

if (metroStationLayer) {
  metroStationLayer.addEventListener("mousemove", event => {
    if (dragging || mapShell.classList.contains("isMoving")) return;
    const node = event.target.closest ? event.target.closest(".metroStNode, .metroStDot") : null;
    if (!node) return;
    const st = renderedMetroStationsByKey.get(node.dataset.mkey);
    if (st && typeof scheduleHoverRender === "function" && typeof showRichMetroTooltip === "function") {
      scheduleHoverRender(event, () => {
        if (typeof setHoverHighlight === "function") setHoverHighlight(null);
        if (typeof setSubHoverHighlight === "function") setSubHoverHighlight("", "");
        showRichMetroTooltip(event, st);
      });
    }
  });
  metroStationLayer.addEventListener("mouseleave", () => hideTip());
}

if (metroLineLayer) {
  metroLineLayer.addEventListener("mousemove", event => {
    if (dragging || mapShell.classList.contains("isMoving") || !metroNetworkCache) return;
    const pathEl = event.target.closest ? event.target.closest(".metroLinePath") : null;
    if (!pathEl) return;
    const city = metroNetworkCache.cities[Number(pathEl.dataset.mcity)];
    const line = city?.lines?.[Number(pathEl.dataset.mline)];
    if (city && line && typeof scheduleHoverRender === "function" && typeof showRichMetroLineTooltip === "function") {
      scheduleHoverRender(event, () => {
        if (typeof setHoverHighlight === "function") setHoverHighlight(null);
        if (typeof setSubHoverHighlight === "function") setSubHoverHighlight("", "");
        showRichMetroLineTooltip(event, city, line);
      });
    }
  });
  metroLineLayer.addEventListener("mouseleave", () => hideTip());
}
