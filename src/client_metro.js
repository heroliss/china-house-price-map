// Lazy metro network, labels, search and station interaction.
async function ensureMetroLoaded() {
  if (metroNetworkCache) return metroNetworkCache;
  if (metroNetworkLoading) return metroNetworkLoading;
  const url = typeof metroUrl !== "undefined" ? metroUrl : "data/china_metro.json";
  metroNetworkLoading = loadAsset(url, j => Array.isArray(j?.cities) && j.cities.length &&
    j.cities.every(c => Array.isArray(c?.stations) && Array.isArray(c.lines) &&
      c.lines.every(l => l && typeof l === "object")))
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

function renderMetroNetwork(sharedBoxes = null) {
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

  // 2. Render progressive track station dots + official line-colored station pills (unified collision)
  const placedBoxes = Array.isArray(sharedBoxes) ? sharedBoxes : [];
  const showMetroLabels = typeof isLabelCatVisible !== "function" || isLabelCatVisible("metro");
  const dotSMul = (typeof getCssNormFactor === "function" ? getCssNormFactor() : 1) * Math.pow(typeof getMetroDotUserMul === "function" ? getMetroDotUserMul() : 1, 0.6);
  const dotScale = dotSMul / state.scale * (.52 + .48 * smoothStep01(105, 320, state.scale));
  const dotParts = [];
  const labelParts = [];
  const stCands = [];

  for (let vi = 0; vi < visibleCities.length; vi += 1) {
    const { city, cityIdx } = visibleCities[vi];
    for (let si = 0; si < city.stations.length; si += 1) {
      const st = city.stations[si];
      const pt = st._pt;
      if (!pt || pt.x < vb.minX || pt.x > vb.maxX || pt.y < vb.minY || pt.y > vb.maxY) continue;
      const primaryLn = city.lines[st.ls[0]];
      if (!primaryLn) continue;
      const isTransfer = st.t === 1 || st.ls.length >= 2;

      const hub = st.hub || st.ls.length >= 3;
      if (hub || state.scale >= 170 || (state.scale >= 85 && isTransfer)) {
        const rOut = st.hub ? 5.2 : isTransfer ? 4.4 : 3.1;
        dotParts.push(
          '<g class="metroStDot" transform="translate(' + pt.x.toFixed(4) + " " + pt.y.toFixed(4) + ") scale(" + dotScale.toFixed(6) + ')">' +
          '<circle cx="0" cy="0" r="' + rOut + '" fill="#ffffff" stroke="' + primaryLn.cl + '" stroke-width="' + (isTransfer ? "2.1" : "1.7") + '"></circle>' +
          (isTransfer ? '<circle cx="0" cy="0" r="1.7" fill="' + (city.lines[st.ls[1]]?.cl || primaryLn.cl) + '"></circle>' : "") +
          "</g>"
        );
      }

      if (!showMetroLabels) continue;

      if (state.scale < (hub ? 65 : isTransfer ? 130 : 220)) continue;

      const prio = (st.hub ? 40 : 0) + st.ls.length * 10 + (isTransfer ? 6 : 0);
      stCands.push({ city, cityIdx, st, si, pt, primaryLn, isTransfer, prio });
    }
  }

  stCands.sort((a, b) => b.prio - a.prio);
  const budgetFactor = getEffectiveLabelBudgetFactor();
  const maxStLabels = Math.round((state.scale >= 340 ? 26 : state.scale >= 190 ? 16 : 8) * budgetFactor);
  const metroPad = typeof getLabelCollisionPad === "function" ? getLabelCollisionPad(2) : 2;

  for (let i = 0; i < stCands.length && labelParts.length < maxStLabels; i += 1) {
    const item = stCands[i];
    const { city, cityIdx, st, si, pt } = item;
    const key = `${cityIdx}:${si}`;
    const lineObjs = st.ls.slice(0, 3).map(li => city.lines[li]).filter(Boolean);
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
    const sMul = typeof getLabelSMul === "function" ? getLabelSMul("metro", { hub: !!st.hub, transfer: item.isTransfer }) : 1;
    const nodeScale = sMul / state.scale;
    const sx = state.x + pt.x * state.scale;
    const baseSy = state.y + pt.y * state.scale;
    const box = { minX: sx - (pillW / 2) * sMul - metroPad, maxX: sx + (pillW / 2) * sMul + metroPad, minY: baseSy - 22.5 * sMul - metroPad, maxY: baseSy - 1.5 * sMul + metroPad };

    let hit = false;
    for (let j = 0; j < placedBoxes.length; j += 1) {
      const b = placedBoxes[j];
      if (box.minX < b.maxX && box.maxX > b.minX && box.minY < b.maxY && box.maxY > b.minY) { hit = true; break; }
    }
    if (hit) continue;
    placedBoxes.push(box);

    renderedMetroStationsByKey.set(key, {
      key,
      city: city.c,
      name: st.n,
      lon: st.p[0],
      lat: st.p[1],
      pt,
      hub: !!st.hub,
      transfer: item.isTransfer,
      lines: st.ls.map(li => city.lines[li]).filter(Boolean),
    });

    const leftX = -pillW / 2;
    const badgesMarkup = badgeSpecs.map(bs => {
      const bx = leftX + 3.5 + bs.xOff;
      return '<rect class="metroStShield" x="' + bx.toFixed(1) + '" y="-20.5" width="' + bs.bw + '" height="13" rx="3.5" fill="' + bs.cl + '"></rect>' +
        '<text class="metroBadgeTxt" fill="' + bs.ink + '" x="' + (bx + bs.bw / 2).toFixed(1) + '" y="-11.1" text-anchor="middle">' + escapeHtml(bs.bTxt) + "</text>";
    }).join("");
    const textX = leftX + 3.5 + badgeTotalW + 2.5;

    labelParts.push(
      '<g class="metroStNode" data-mkey="' + key + '" transform="translate(' + pt.x.toFixed(4) + " " + pt.y.toFixed(4) + ") scale(" + nodeScale.toFixed(6) + ')">' +
      '<rect class="metroStBg" x="' + leftX.toFixed(1) + '" y="-22.5" width="' + pillW + '" height="' + pillH + '" rx="5.5"></rect>' +
      badgesMarkup +
      '<text class="metroStTxt" x="' + textX.toFixed(1) + '" y="-10.3">' + escapeHtml(shortName) + "</text></g>"
    );
  }

  metroStationLayer.innerHTML = dotParts.join("") + labelParts.join("");
}

function searchMetroStations(queryLower) {
  if (!queryLower || queryLower.length < 2) return [];
  if (!metroNetworkCache) {
    ensureMetroLoaded().then(j => { if (j && typeof search !== "undefined" && search.value.trim().length >= 2 && typeof renderRows === "function") renderRows(search.value); });
    return [];
  }
  const hits = [];
  for (let ci = 0; ci < metroNetworkCache.cities.length; ci += 1) {
    const city = metroNetworkCache.cities[ci];
    if (!withinSearchProvince(city.c)) continue;
    const cityL = city.c.toLowerCase();
    for (let si = 0; si < city.stations.length; si += 1) {
      const st = city.stations[si];
      const hay = `${cityL}${st.n.toLowerCase()}`;
      if (!hay.includes(queryLower)) continue;
      hits.push({
        city: city.c,
        name: st.n,
        lon: st.p[0],
        lat: st.p[1],
        lines: st.ls.map(li => city.lines[li]).filter(Boolean),
        transfer: st.t === 1 || st.ls.length >= 2,
        hub: st.hub === 1,
      });
      if (hits.length >= 16) break;
    }
    if (hits.length >= 16) break;
  }
  hits.sort((a, b) => (b.hub ? 1 : 0) - (a.hub ? 1 : 0) || b.lines.length - a.lines.length);
  return hits.slice(0, 5);
}

function onTapMetroStation(mKey) {
  const st = renderedMetroStationsByKey.get(mKey);
  if (!st) return;
  const nr = typeof nearestRegionAtContentPt === "function" ? nearestRegionAtContentPt(st.pt.x, st.pt.y) : null;
  if (nr && typeof selectRegion === "function") {
    const zoneHit = typeof resolveStreetZoneAtContentPt === "function" ? resolveStreetZoneAtContentPt(nr, st.pt.x, st.pt.y) : null;
    if (zoneHit && !zoneHit.plate?.isOfficialOnly && typeof selectStreetPlate === "function") {
      selectStreetPlate(nr.id, zoneHit.plateIdx, false);
    } else {
      selectRegion(nr.id, false);
    }
  }
  const lnTxt = st.lines.map(l => l.n).join(" / ");
  showToast(`🚇 ${fmtMetroStationTitle(st.name)}（${lnTxt}）· 已定位周边片区与小区`);
}

if (metroStationLayer) {
  metroStationLayer.addEventListener("mousemove", event => {
    if (dragging || mapShell.classList.contains("isMoving")) return;
    const node = event.target.closest ? event.target.closest(".metroStNode") : null;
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
