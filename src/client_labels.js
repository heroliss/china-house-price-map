// Labels are placed in screen space so all layers respect the same margins, UI and scale.
// Stored geometry stays in map units and is never reprojected when a label slider moves.
function reservedMapBoxes() {
  const v = svgVisibleBox(), m = viewMetrics(), d = 5 / m.scale;
  const boxes = [
    { minX: -Infinity, minY: -Infinity, maxX: v.minX + d, maxY: Infinity },
    { minX: v.maxX - d, minY: -Infinity, maxX: Infinity, maxY: Infinity },
    { minX: v.minX, minY: -Infinity, maxX: v.maxX, maxY: v.minY + d },
    { minX: v.minX, minY: v.maxY - d, maxX: v.maxX, maxY: Infinity },
  ];
  for (const el of document.querySelectorAll(".zoomTools, .legend, #scoutDock, #scoutQuick, #pickToolbar, #estateLauncher, #pickTarget, #poiFocusLayer, #siteMarkerLayer > g, .scoutSheet, #coverageLegend, .hudBottomRight > *, .timelineDock, .compareBar")) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const a = clientToSvg(r.left, r.top), b = clientToSvg(r.right, r.bottom);
    boxes.push({ minX: a.x - d, minY: a.y - d, maxX: b.x + d, maxY: b.y + d });
  }
  return boxes;
}

const overviewAnchors = ("北京 上海 深圳 广州 重庆 成都 武汉 杭州 西安 南京 天津 郑州 哈尔滨 沈阳 长春 乌鲁木齐 拉萨 昆明 兰州 " +
  "西宁 南宁 贵阳 长沙 福州 合肥 南昌 呼和浩特 济南 海口 太原 银川 石家庄 香港 澳门 台北 厦门 青岛 大连 苏州 宁波 珠海 三亚").split(" ");

function labelPriority(item) {
  const r = item.place;
  if (r?.id === activeId) return 1000;
  if (item.isCity) return 12;
  const rank = overviewAnchors.indexOf(r?.label);
  if (!item.isDetail && rank >= 0) return 200 - rank;
  return Math.min(9, Math.log10(r?.price || 1)) + (item.isDetail && !isInherited(r) ? 20 : 0);
}

function labelParts(name, value) {
  const title = labelCfg.content === "values" ? "" : name;
  const amount = labelCfg.content === "names" ? "" : value;
  return { title, amount, text: title && amount ? title + " " + amount : title || amount || "" };
}

function badgeLabel(parts, valueClass) {
  return escapeHtml(parts.title) + (parts.amount ? (parts.title ? " " : "") +
    '<tspan class="' + valueClass + '">' + escapeHtml(parts.amount) + "</tspan>" : "");
}

function updateVisibleLabels(placed = reservedMapBoxes()) {
  toggleFineModeButton.classList.toggle("active", fineModeEnabled);
  toggleFineModeButton.setAttribute("aria-pressed", String(fineModeEnabled));
  const vb = visibleContentBounds(), scale = state.scale;
  const national = scale < 1.82;
  const streetFirst = fineModeEnabled && scale >= 68;
  const regional = isLabelCatVisible("region") && !(fineModeEnabled && scale >= osmThreshold() && visibleParcels().compounds.length > 1);
  mapShell.classList.toggle("streetModeOn", streetFirst);
  mapShell.classList.toggle("overviewScale", national);
  cityLabels.style.display = regional && national ? "" : "none";
  const candidates = [];
  for (const item of labelItems) {
    if (item.el.style.display !== "none") item.el.style.display = "none";
    if (!regional || (item.isCity && (!national || labelCfg.content === "values"))) continue;
    if (item.x < vb.minX || item.x > vb.maxX || item.y < vb.minY || item.y > vb.maxY) continue;
    const r = item.place;
    const detail = fineModeEnabled && scale >= 4.4 && coveredProvinces.has(r?.province);
    const cityMarker = !item.isCity && !item.isDetail && detail && scale < 27 && labelCfg.content !== "values";
    if (!cityMarker && !item.isCity && Boolean(item.isDetail) !== detail) continue;
    const priority = labelPriority(item) + (cityMarker ? 50 : 0);
    if (!item.isCity && priority < 100 && (scale < item.minScale || national)) continue;
    if (item.isCity && !["新疆", "西藏", "内蒙古", "青海", "甘肃", "四川", "黑龙江"].includes(item.el.textContent)) continue;
    if (item.place?.el?.classList.contains("dimmed") && priority < 1000) continue;
    candidates.push({ item, priority, cityMarker });
  }
  if (streetFirst) renderStreetPlateCapsules(vb, 1 / scale, placed);
  candidates.sort((a, b) => b.priority - a.priority);
  const m = viewMetrics(), density = labelCfg.density || 1;
  const pad = (national ? 7 : streetFirst ? 3 : 5) / density / m.scale;
  const max = Math.max(6, Math.round(m.rect.width * m.rect.height / (national ? 20100 : 9500) * density));
  let shown = 0;
  for (const { item, cityMarker } of candidates) {
    if (shown >= max) break;
    const { el, x, y, place: r, isCity: province } = item;
    const sx = state.x + x * scale, sy = state.y + y * scale;
    const mul = getLabelSMul(province ? "city" : "region", { isInherited: isInherited(r), isActive: r?.id === activeId });
    const { title, amount, text: desc } = province ? labelParts(el.textContent, "") : cityMarker ? labelParts(r.label, "") : regionLabelParts(r);
    if (!desc) continue;
    const stacked = national && !province && title && amount;
    const width = stacked ? Math.max(measureSvgTextPx(title, 14, 700), measureSvgTextPx(amount, 12, 620)) :
      measureSvgTextPx(desc, province || cityMarker ? 15 : 12, cityMarker ? 800 : 650);
    const halfW = ((width + 6) * mul) / 2 + pad, halfH = (stacked ? 16 : 9) * mul + pad;
    const box = { minX: sx - halfW, maxX: sx + halfW, minY: sy - halfH, maxY: sy + halfH };
    if (placed.some(b => intersects(box, b))) continue;
    placed.push(box);
    shown++;
    el.classList.toggle("regionalAnchor", !!cityMarker);
    if (stacked) {
      el.innerHTML = '<tspan class="anchorName" x="' + x + '" dy="-6">' + escapeHtml(title) + '</tspan>' +
        '<tspan class="anchorVal" x="' + x + '" dy="15">' + escapeHtml(amount) + '</tspan>';
    } else if (!province && (el.children.length || el.textContent !== desc)) el.textContent = desc;
    el.setAttribute("transform", "translate(" + x + " " + y + ") scale(" + (mul / scale).toFixed(7) + ") translate(" + -x + " " + -y + ")");
    el.style.display = "block";
  }
  if (!streetFirst) renderStreetPlateCapsules(vb, 1 / scale, placed);
  return placed;
}

function nationalFrame() {
  const m = viewMetrics();
  const a = projectLonLat(73.4, 53.6), b = projectLonLat(135.2, 17.9);
  const mobile = m.rect.width < 620;
  const h = Math.max(150, m.rect.height - (mobile ? 89 : 84));
  const w = m.rect.width - (mobile ? 21 : 54);
  const scale = clampValue(Math.min(w / (b.x - a.x), h / (b.y - a.y)) / m.scale, minScale, 1.38);
  const mid = clientToSvg(m.rect.left + m.rect.width / 2, m.rect.top + (h + 16) / 2);
  return { scale, x: mid.x - (a.x + b.x) / 2 * scale, y: mid.y - (a.y + b.y) / 2 * scale };
}

function fitNationalView(animate) {
  const target = nationalFrame();
  if (animate) animateToState(target);
  else { state = target; applyTransform({ forceLabels: true, immediateTiles: true }); }
}
