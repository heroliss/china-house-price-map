// Screen ↔ map transforms and optional background tiles.
function viewMetrics() {
  if (viewMetricCache) return viewMetricCache;
  const rect = svg.getBoundingClientRect(), box = svg.viewBox.baseVal;
  const scale = Math.min(rect.width / box.width, rect.height / box.height) || 1;
  const drawnW = box.width * scale, drawnH = box.height * scale;
  return (viewMetricCache = { rect, box, scale, offsetX: rect.left + (rect.width - drawnW) / 2, offsetY: rect.top + (rect.height - drawnH) / 2 });
}
function clientToSvg(clientX, clientY) { const m = viewMetrics(); return { x: m.box.x + (clientX - m.offsetX) / m.scale, y: m.box.y + (clientY - m.offsetY) / m.scale }; }
function clientDeltaToSvg(dx, dy) { const m = viewMetrics(); return { x: dx / m.scale, y: dy / m.scale }; }
function svgToContent(point) { return { x: (point.x - state.x) / state.scale, y: (point.y - state.y) / state.scale }; }
function svgVisibleBox() {
  const m = viewMetrics();
  if (!m.rect || m.rect.width <= 0 || m.rect.height <= 0) {
    return { minX: m.box.x, minY: m.box.y, maxX: m.box.x + m.box.width, maxY: m.box.y + m.box.height };
  }
  const tl = clientToSvg(m.rect.left, m.rect.top);
  const br = clientToSvg(m.rect.right, m.rect.bottom);
  return {
    minX: Math.min(tl.x, br.x),
    minY: Math.min(tl.y, br.y),
    maxX: Math.max(tl.x, br.x),
    maxY: Math.max(tl.y, br.y),
  };
}
function svgCenterPoint() { const box = svg.viewBox.baseVal; return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; }
function invalidateViewMetrics() { viewMetricCache = null; }

function clampValue(v, min, max) { return Math.max(min, Math.min(max, v)); }
function clampPan() {
  const view = svgVisibleBox(), viewW = view.maxX - view.minX, viewH = view.maxY - view.minY;
  const padX = Math.min(90, viewW * 0.16), padY = Math.min(90, viewH * 0.16);
  // Keep some territory reachable without forcing a narrow phone into a desktop crop.
  state.x = clampValue(state.x, view.minX + padX - mapBounds.maxX * state.scale,
    view.maxX - padX - mapBounds.minX * state.scale);
  state.y = clampValue(state.y, view.minY + padY - mapBounds.maxY * state.scale,
    view.maxY - padY - mapBounds.minY * state.scale);
}

function mercatorToLat(y) { return ((Math.atan(Math.exp((y * Math.PI) / 180)) * 2 - Math.PI / 2) * 180) / Math.PI; }
function svgToLonLat(x, y) {
  const lon = (x - projection.ox) / projection.scale + projection.minX;
  const mercY = projection.minY + (projection.oy - y) / projection.scale;
  return [lon, mercatorToLat(mercY)];
}
function projectLonLat(lon, lat) {
  const rad = (lat * Math.PI) / 180;
  const mercY = (Math.log(Math.tan(Math.PI / 4 + rad / 2)) * 180) / Math.PI;
  return { x: projection.ox + (lon - projection.minX) * projection.scale, y: projection.oy - (mercY - projection.minY) * projection.scale };
}
function lonToTileX(lon, z) { return Math.floor(((lon + 180) / 360) * Math.pow(2, z)); }
function latToTileY(lat, z) { const rad = (lat * Math.PI) / 180; return Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * Math.pow(2, z)); }
function tileXToLon(x, z) { return (x / Math.pow(2, z)) * 360 - 180; }
function tileYToLat(y, z) { const n = Math.PI - (2 * Math.PI * y) / Math.pow(2, z); return (Math.atan(Math.sinh(n)) * 180) / Math.PI; }
function tileUrl(x, y, z) {
  if (baseTileStyle === "clean") {
    const sub = (x + y) & 3;
    const invY = Math.pow(2, z) - 1 - y;
    const sid = document.documentElement.dataset.theme === "dark" ? 4 : 8;
    return "https://rt" + sub + ".map.gtimg.com/tile?z=" + z + "&x=" + x + "&y=" + invY + "&type=vector&styleid=" + sid;
  }
  const sub = ((x + y) % 4) + 1;
  return "https://webrd0" + sub + ".is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x=" + x + "&y=" + y + "&z=" + z;
}

function syncTileStyleUI() {
  if (mapShell) mapShell.classList.toggle("amapTiles", baseTileStyle === "amap");
  if (tileStyleCleanBtn) tileStyleCleanBtn.classList.toggle("active", baseTileStyle === "clean");
  if (tileStyleAmapBtn) tileStyleAmapBtn.classList.toggle("active", baseTileStyle === "amap");
  if (tileAttributionEl) tileAttributionEl.textContent = baseTileStyle === "clean" ? "底图 © 腾讯地图" : "底图 © 高德地图";
}

function setBaseTileStyle(nextStyle, silent = false) {
  if (nextStyle !== "clean" && nextStyle !== "amap") return;
  baseTileStyle = nextStyle;
  try { localStorage.setItem("atlas-tile-style", baseTileStyle); } catch (_) {}
  syncTileStyleUI();
  if (tilesVisible) {
    lastTileKey = "";
    pendingTileKey = "";
    requestTileUpdate(true);
  }
  if (!silent) {
    showToast(baseTileStyle === "clean" ? "底图风格：清爽素雅（中性配色，无偏红干扰）" : "底图风格：经典高德标准底图");
  }
}

function clearTiles() {
  tileLoadToken += 1; lastTileKey = ""; pendingTileKey = "";
  tileBuffers.forEach((b, i) => { b.innerHTML = ""; b.classList.toggle("active", i === activeTileBuffer); });
}
function swapTileBuffer(nextIndex, tileKey, markup) {
  const next = tileBuffers[nextIndex], prev = tileBuffers[activeTileBuffer];
  next.innerHTML = markup; next.classList.add("active"); prev.classList.remove("active");
  activeTileBuffer = nextIndex; lastTileKey = tileKey; pendingTileKey = "";
  setTimeout(() => { if (tileBuffers[activeTileBuffer] !== prev) prev.innerHTML = ""; }, 180);
}
function preloadTileUrls(urls, token, onReady) {
  if (!urls.length) { onReady(); return; }
  let done = false, loaded = 0;
  const finish = () => { if (done || token !== tileLoadToken) return; loaded += 1; if (loaded >= urls.length) { done = true; onReady(); } };
  urls.forEach(url => { const image = new Image(); image.decoding = "async"; image.onload = finish; image.onerror = finish; image.src = url; });
  setTimeout(() => { if (done || token !== tileLoadToken) return; done = true; onReady(); }, 1800);
}

function visibleContentBounds() {
  const view = svgVisibleBox();
  const corners = [{ x: view.minX, y: view.minY }, { x: view.maxX, y: view.minY }, { x: view.maxX, y: view.maxY }, { x: view.minX, y: view.maxY }].map(svgToContent);
  return { minX: Math.min(...corners.map(p => p.x)), maxX: Math.max(...corners.map(p => p.x)), minY: Math.min(...corners.map(p => p.y)), maxY: Math.max(...corners.map(p => p.y)) };
}
function intersects(a, b) { return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY; }

function updateTiles() {
  if (!tilesVisible) { if (lastTileKey || pendingTileKey) clearTiles(); return; }
  const b = visibleContentBounds(), nw = svgToLonLat(b.minX, b.minY), se = svgToLonLat(b.maxX, b.maxY);
  const west = Math.max(-180, Math.min(nw[0], se[0])), east = Math.min(180, Math.max(nw[0], se[0]));
  const north = Math.max(-85, Math.min(85, Math.max(nw[1], se[1]))), south = Math.max(-85, Math.min(85, Math.min(nw[1], se[1])));
  let z = Math.max(4, Math.min(18, Math.round(5.1 + Math.log2(state.scale))));
  let x0 = lonToTileX(west, z), x1 = lonToTileX(east, z), y0 = latToTileY(north, z), y1 = latToTileY(south, z);
  const padTiles = 1;
  while ((x1 - x0 + 1 + padTiles * 2) * (y1 - y0 + 1 + padTiles * 2) > 144 && z > 4) { z -= 1; x0 = lonToTileX(west, z); x1 = lonToTileX(east, z); y0 = latToTileY(north, z); y1 = latToTileY(south, z); }
  const n = Math.pow(2, z);
  const xStart = Math.max(0, x0 - padTiles), xEnd = Math.min(n - 1, x1 + padTiles), yStart = Math.max(0, y0 - padTiles), yEnd = Math.min(n - 1, y1 + padTiles);
  const styleTag = baseTileStyle === "clean" ? ("clean-" + (document.documentElement.dataset.theme || "light")) : "amap";
  const tileKey = [styleTag, z, xStart, xEnd, yStart, yEnd].join(":");
  if (tileKey === lastTileKey || tileKey === pendingTileKey) return;
  pendingTileKey = tileKey;
  const token = ++tileLoadToken, tiles = [], urls = [];
  for (let x = xStart; x <= xEnd; x++) {
    for (let y = yStart; y <= yEnd; y++) {
      const p1 = projectLonLat(tileXToLon(x, z), tileYToLat(y, z)), p2 = projectLonLat(tileXToLon(x + 1, z), tileYToLat(y + 1, z)), url = tileUrl(x, y, z);
      const tw = p2.x - p1.x, th = p2.y - p1.y;
      const seamPad = Math.min(tw * 0.0025, 0.4 / Math.max(1, state.scale));
      urls.push(url);
      tiles.push('<image class="tileImage" href="' + url + '" x="' + p1.x.toFixed(6) + '" y="' + p1.y.toFixed(6) + '" width="' + (tw + seamPad).toFixed(6) + '" height="' + (th + seamPad).toFixed(6) + '" preserveAspectRatio="none"></image>');
    }
  }
  const markup = tiles.join(""), nextIndex = activeTileBuffer ? 0 : 1;
  preloadTileUrls(urls, token, () => {
    if (token !== tileLoadToken || pendingTileKey !== tileKey || !tilesVisible) return;
    requestAnimationFrame(() => swapTileBuffer(nextIndex, tileKey, markup));
  });
}
function requestTileUpdate(immediate = false) {
  if (tileUpdateTimer) { clearTimeout(tileUpdateTimer); tileUpdateTimer = 0; }
  if (!tilesVisible || immediate) { updateTiles(); return; }
  tileUpdateTimer = setTimeout(() => { tileUpdateTimer = 0; updateTiles(); }, 90);
}
