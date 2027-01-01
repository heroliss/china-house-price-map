// 在解码前保存当前视野、主题和图例。解码期间仍允许用户平移和切换指标。
function pngCoverageKey(w) {
  const entries = [...document.querySelectorAll("#coverageLegend .coverageGrid > :is(button, span):not([hidden])")];
  const items = entries.map(el => {
    const swatch = getComputedStyle(el, "::before");
    const label = (el.querySelector("span")?.textContent || el.firstChild.textContent).trim();
    const count = el.querySelector("b").textContent;
    return { label, count, active: el.getAttribute("aria-pressed") === "true",
      fill: swatch.backgroundColor, stroke: swatch.borderTopColor, border: swatch.borderTopStyle };
  });
  const columns = Math.max(1, Math.min(items.length, Math.floor((w - 20) / 111)));
  const rows = Math.ceil(items.length / columns);
  const title = coveragePairs ? "买租覆盖" : "地图取值";
  const lead = coverageFocus ? "突出 " + scoutNode("coverageRatio").textContent : scoutNode("coverageTitle").textContent;
  const summary = lead + " " + scoutNode("coverageSample").textContent;
  const criteria = scoutNode("coverageCriteria").textContent;
  const lines = [criteria, coveragePairs ? coveragePairNote : "", coverageProblem(true)].filter(Boolean);
  if (!lines.length) lines.push("按视野内地块代表点统计，空白处可能漏标");
  return { items, columns, rows, title, summary, lines };
}

function drawPngCoverage(ctx, w, top, key, palette) {
  const width = (w - 20) / key.columns;
  ctx.save();
  ctx.textBaseline = "middle";
  for (const [i, item] of key.items.entries()) {
    const x = 10 + i % key.columns * width, y = top + Math.floor(i / key.columns) * 27;
    if (item.active) {
      ctx.fillStyle = palette.soft;
      ctx.fillRect(x, y, width - 2, 24);
      ctx.strokeStyle = palette.brand;
      ctx.strokeRect(x + .5, y + .5, width - 3, 23);
    }
    ctx.fillStyle = item.fill;
    ctx.fillRect(x + 5, y + 6, 14, 12);
    ctx.strokeStyle = item.stroke;
    ctx.setLineDash(item.border === "dashed" ? [3, 2] : item.border === "dotted" ? [1, 2] : []);
    ctx.strokeRect(x + 5, y + 6, 14, 12);
    ctx.setLineDash([]);
    ctx.fillStyle = item.active ? palette.brandInk : palette.ink;
    ctx.font = '600 12px "Microsoft YaHei", sans-serif';
    ctx.textAlign = "right";
    const countWidth = Math.min(36, ctx.measureText(item.count).width);
    ctx.fillText(item.count, x + width - 9, y + 13, 36);
    ctx.textAlign = "left";
    ctx.font = '12px "Microsoft YaHei", sans-serif';
    ctx.fillText(item.label, x + 24, y + 13, Math.max(15, width - countWidth - 37));
  }
  ctx.restore();
}

// 只给主动选看的类型附符号表。由实际绘制的设施生成图标，避免把未显示的设施写进图例。
function pngScoutKey(w, clone) {
  const nearby = sharedScout();
  if (!nearby || scoutGroup === "none" || lineKind(scoutKind)) return null;
  const present = new Set([...clone.querySelectorAll(".microPoiNode")].map(node => node.dataset.kind));
  const types = Object.entries(osmCatalog).filter(([k, st]) => present.has(k) && st.group === scoutGroup);
  if (!types.length) return null;
  const columns = Math.min(types.length, Math.max(1, Math.floor((w - 20) / 93)));
  return { items: types.map(([, st]) => st), columns, rows: Math.ceil(types.length / columns) };
}

async function drawPngScoutKey(ctx, w, top, key) {
  const width = (w - 20) / key.columns;
  const sprites = key.items.map((st, i) =>
    `<g transform="translate(${i * 24 + 12} 12)">${scoutSymbol(st, 11, false)}</g>`).join("");
  const xml = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${key.items.length * 24} 24" width="${key.items.length * 72}" height="72">${sprites}</svg>`;
  const url = URL.createObjectURL(new Blob([xml], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    ctx.textAlign = "left";
    for (const [i, st] of key.items.entries()) {
      const x = 11 + i % key.columns * width, y = top + Math.floor(i / key.columns) * 27;
      ctx.drawImage(img, i * 72, 0, 72, 72, x, y, 22, 22);
      const name = ctx.measureText(st.label).width <= width - 30 ? st.label : st.short;
      ctx.fillText(name, x + 26, y + 15, width - 29);
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function exportMapPng() {
  const button = document.getElementById("exportPng");
  if (button.disabled) return;
  button.disabled = true;
  let url;
  try {
    const clone = svg.cloneNode(true);
    const bounds = svg.getBoundingClientRect();
    const w = Math.round(bounds.width), h = Math.round(bounds.height);
    const date = document.querySelector(".brandMeta").textContent.trim();
    const coverage = coverageOn();
    const key = coverage && pngCoverageKey(w);
    const symbols = pngScoutKey(w, clone);
    const nearby = sharedScout();
    const cfg = activeColorConfig();
    const ticks = key ? [] : cfg.breaks.slice(1, 8).map(v => metricTick(v));
    const title = key ? key.title + " · " + key.summary : legendTitleEl.textContent;
    const middle = svgToContent(svgCenterPoint());
    const area = containingRegion(middle.x, middle.y);
    const place = area ? [...new Set([cityNameFor(area), area.name].filter(Boolean))].join(" · ") : "";
    const skipCommute = commuteActive && commuteAnchor?.custom;
    const omissions = [tilesVisible && "道路底图", skipCommute && "自选通勤圈"].filter(Boolean);
    const lines = key ? key.lines : [estateMarkers.childElementCount ? "紫色为当地公开记录，单独计价" : "市场参考与推算仅供比较"];
    if (!key && !marketBusy() && !marketOffline()) lines.push(...listingDateLines(directoryItems));
    if (nearby && scoutGroup !== "none") lines.push(nearby.label + "，设施位置仅供实地核对");
    if (omissions.length) lines.push("未包含" + omissions.join("、"));
    const root = document.documentElement;
    const css = getComputedStyle(root);
    const color = name => css.getPropertyValue("--" + name).trim();
    const palette = { ink: color("ink"), secondary: color("ink-secondary"), panel: color("bg-panel"), ocean: color("bg-ocean"),
      soft: color("brand-soft"), brand: color("brand"), brandInk: color("brand-ink") };
    clone.setAttribute("width", w);
    clone.setAttribute("height", h);
    clone.setAttribute("data-theme", root.dataset.theme);
    clone.setAttribute("class", mapShell.className);
    if (key && coverageFocus) clone.dataset.coverageFocus = coverageFocus;
    clone.style.cssText = root.style.cssText;
    Object.assign(clone.style, { display: "block", height: h + "px", width: w + "px", fontFamily: getComputedStyle(svg).fontFamily });
    clone.querySelectorAll("image, .detailDataset.hidden, #siteMarkerLayer, #hoverHighlight, #hoverSubHighlightGroup").forEach(el => el.remove());
    if (skipCommute) clone.querySelectorAll("#commuteRingLayer, #commuteOriginLayer").forEach(el => el.remove());
    const style = document.createElementNS("http://www.w3.org/2000/svg", "style");
    style.textContent = document.querySelector("head style").textContent + "\n* { transition:none !important; animation:none !important }";
    clone.prepend(style);
    const xml = new XMLSerializer().serializeToString(clone);
    url = URL.createObjectURL(new Blob([xml], { type: "image/svg+xml;charset=utf-8" }));
    const img = new Image();
    img.src = url;
    await img.decode();
    const header = 60, top = header + h + 10;
    const symbolsY = top + 42;
    const infoY = top + (key ? key.rows * 27 + 13 : 49 + (symbols?.rows || 0) * 27);
    const height = infoY + lines.length * 17 + 13;
    const canvas = document.createElement("canvas");
    const scale = Math.min(2.5, 8192 / Math.max(w, height), Math.sqrt(18000000 / (w * height)));
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext("2d");
    ctx.scale(scale, scale);
    ctx.fillStyle = palette.panel;
    ctx.fillRect(0, 0, w, height);
    ctx.fillStyle = palette.ocean;
    ctx.fillRect(0, header, w, h);
    ctx.drawImage(img, 0, header, w, h);
    ctx.fillStyle = palette.ink;
    ctx.font = '600 15px "Microsoft YaHei", sans-serif';
    ctx.fillText("中国房价地图", 15, 23);
    ctx.font = '12px "Microsoft YaHei", sans-serif';
    ctx.fillStyle = palette.secondary;
    ctx.textAlign = "right";
    ctx.fillText(date, w - 15, 23, w - 140);
    ctx.textAlign = "left";
    ctx.fillStyle = palette.ink;
    ctx.font = '600 13px "Microsoft YaHei", sans-serif';
    ctx.fillText([place, title].filter(Boolean).join("   "), 15, 45, w - 30);
    if (key) {
      drawPngCoverage(ctx, w, top, key, palette);
    } else {
      const bw = (w - 30) / 8;
      for (let i = 0; i < 8; i++) {
        ctx.fillStyle = cfg.colors[i];
        ctx.fillRect(15 + i * bw, top + 2, bw - 1, 11);
      }
      ctx.fillStyle = palette.secondary;
      ctx.textAlign = "center";
      ctx.font = '12px "Microsoft YaHei", sans-serif';
      ticks.forEach((label, i) => ctx.fillText(label, 15 + (i + 1) * bw, top + 31, bw - 2));
      if (symbols) {
        ctx.fillStyle = palette.ink;
        await drawPngScoutKey(ctx, w, symbolsY, symbols);
      }
    }
    ctx.textAlign = "left";
    ctx.fillStyle = palette.secondary;
    ctx.font = '11px "Microsoft YaHei", sans-serif';
    lines.push("© OpenStreetMap contributors · openstreetmap.org/copyright");
    lines.forEach((line, i) => ctx.fillText(line, 15, infoY + i * 17, w - 30));
    const result = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
    if (!result) throw new Error("PNG");
    downloadFile(result, "中国房价地图-" + (key ? key.title : cfg.short) + ".png");
    showToast(omissions.length ? "已导出 PNG，未包含" + omissions.join("、") : "已导出高清地图 PNG");
  } catch (err) {
    console.warn("PNG 导出失败", err);
    showToast("导出失败，请缩小窗口或减少显示的图层后重试");
  } finally {
    if (url) URL.revokeObjectURL(url);
    button.disabled = false;
  }
}
