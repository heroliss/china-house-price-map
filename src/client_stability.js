// Stability controls how far the map can travel before changing its seven cut points.
// Locking is explicit and travels with a public link. Moving the map never changes it.
const stabilityInput = document.getElementById("scaleStability");
const lockScale = document.getElementById("lockScale");
let scaleAnchor = null, unlockedMode = "auto";

function scaleView(vb = visibleContentBounds()) {
  return { cx: (vb.minX + vb.maxX) / 2, cy: (vb.minY + vb.maxY) / 2,
    w: vb.maxX - vb.minX, h: vb.maxY - vb.minY };
}
function withStops(cfg, base, stops) {
  return { ...cfg, _baseRef: base, isDynamic: true, rangeLow: stops[0], rangeHigh: stops[6],
    breaks: [Math.min(base.breaks[0], stops[0] - 1), ...stops, Math.max(base.breaks[8], stops[6] + 1)],
    labels: rangeLabels(stops) };
}

function syncStabilityControls() {
  const locked = colorScaleMode === "locked";
  const auto = colorScaleMode === "auto";
  const fixed = isDivergingMetric() || colorScaleMode === "global";
  const pct = layerPrefs.stability;
  document.getElementById("scaleStabilityControls").hidden = fixed;
  document.getElementById("scaleStabilityRow").hidden = !auto;
  const value = document.getElementById("scaleStabilityValue");
  value.textContent = pct + "%";
  const label = value.closest("label");
  label.hidden = !auto;
  stabilityInput.disabled = !auto || fixed || activeBin >= 0;
  stabilityInput.value = String(pct);
  stabilityInput.setAttribute("aria-valuetext", pct + "%");
  updateSliderTrack(stabilityInput);
  lockScale.disabled = fixed || (!locked && !activeColorConfig().isDynamic);
  lockScale.textContent = locked ? "解锁色阶" : "锁定当前色阶";
  lockScale.setAttribute("aria-pressed", String(locked));
  const distance = Math.round(100 * AtlasMath.stabilityRadius(pct));
  document.getElementById("stabilityHint").textContent =
    locked ? "已固定 7 条分界线。平移、缩放和分享链接时保持一致，切换指标或月份时解锁。" :
    !auto ? (colorScaleMode === "custom" ? "手动色阶保持不变。切回智能可调整稳定度。" :
      "局部模式随视野重新分档。切回智能可调整稳定度。") :
    (state.scale < 5.2 ? "放大后生效。" : "") +
      (pct ? `同层级平移约 ${distance}% 屏宽内沿用分档，再逐渐变化。设为 0% 可即时调整。` :
        "无缓冲。小区按当前视野重新分档，同一价格可能随平移变色。");
}

function lockCurrentScale(stops, silent = false) {
  if (isDivergingMetric()) return;
  const base = baseColorConfig();
  unlockedMode = colorScaleMode === "viewport" ? "viewport" : "auto";
  dynamicColorCfg = withStops(base, base, stops);
  colorScaleMode = "locked";
  lastAutoScaleRange = scaleAnchor = null;
  lastViewportRangeKey = "";
  legendFilterTipEl.textContent = "已锁定 · 相同数值使用同一颜色";
  refreshLegendUI();
  fastRecolorVisibleMap();
  scheduleTransform({ forceLabels: true });
  if (!silent) showToast("已锁定当前分档，可跨片区比较颜色");
}

function initScaleStability() {
  lockScale.onclick = () => {
    if (colorScaleMode === "locked") {
      setColorScaleMode(unlockedMode, true);
      showToast("色阶已解锁");
    } else if (activeColorConfig().isDynamic) lockCurrentScale(activeColorConfig().breaks.slice(1, 8));
  };
  // Reset the anchor once at the new position, on commit. While sliding,
  // just update the distance readout. There is no need to repaint thousands of paths.
  stabilityInput.oninput = () => {
    layerPrefs.stability = stabilityInput.valueAsNumber;
    syncStabilityControls();
  };
  stabilityInput.onchange = () => {
    layerPrefs.stability = stabilityInput.valueAsNumber;
    saveLayerPrefs();
    scaleAnchor = lastAutoScaleRange = null;
    updateViewportAdaptiveScale(true);
    syncStabilityControls();
  };
  syncStabilityControls();
}
