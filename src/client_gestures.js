// Pointer & Zoom Gestures
function pointerDistance(a, b) { return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); }
function pointerMidpoint(a, b) { return { clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2 }; }
function beginPinch() {
  const points = [...activePointers.values()];
  if (points.length < 2) { pinch = null; return; }
  tapCandidate = null;
  const center = pointerMidpoint(points[0], points[1]), anchor = clientToSvg(center.clientX, center.clientY);
  pinch = { distance: Math.max(1, pointerDistance(points[0], points[1])), scale: state.scale, content: svgToContent(anchor) };
}
function endPointer(event) {
  if (!activePointers.has(event.pointerId)) return;
  if (event.type !== "pointerup") tapCandidate = null;
  if (typeof draggingCommutePin !== "undefined" && draggingCommutePin) {
    draggingCommutePin = false;
    svg.classList.remove("draggingPin");
    if (activePointers.has(event.pointerId)) {
      activePointers.delete(event.pointerId);
      try { svg.releasePointerCapture(event.pointerId); } catch (_) {}
    }
    updateCommutePanel();
    return;
  }
  const candidate = tapCandidate && tapCandidate.pointerId === event.pointerId ? tapCandidate : null;
  const isTap = !!(candidate && activePointers.size === 1 && !candidate.moved && Math.hypot(event.clientX - candidate.clientX, event.clientY - candidate.clientY) <= 7);
  if (activePointers.has(event.pointerId)) {
    activePointers.delete(event.pointerId);
    try { svg.releasePointerCapture(event.pointerId); } catch (_) {}
  }
  if (activePointers.size === 1) {
    const [remaining] = activePointers.values();
    last = { clientX: remaining.clientX, clientY: remaining.clientY };
    dragging = true; pinch = null;
  } else {
    dragging = false; pinch = null; svg.classList.remove("dragging"); finishViewportMove();
  }
  if (candidate) {
    tapCandidate = null;
    if (isTap) {
      if (pickingSite) return chooseSiteAt(svgToContent(clientToSvg(event.clientX, event.clientY)));
      if (commuteActive && typeof commuteFreeClick !== "undefined" && commuteFreeClick && typeof setCommuteAnchorFreeContentPt === "function") {
        const cpt = svgToContent(clientToSvg(event.clientX, event.clientY));
        const hitR = candidate.id ? placeById.get(candidate.id) : (candidate.plateDistId ? placeById.get(candidate.plateDistId) : null);
        let customLbl = "";
        if (candidate.mKey && typeof renderedMetroStationsByKey !== "undefined") {
          const mst = renderedMetroStationsByKey.get(candidate.mKey);
          if (mst) customLbl = typeof fmtMetroStationTitle === "function" ? fmtMetroStationTitle(mst.name) : `${mst.name}站`;
        } else if (candidate.compKey && typeof renderedCompoundsByKey !== "undefined") {
          const cmp = renderedCompoundsByKey.get(candidate.compKey);
          if (cmp) customLbl = cmp.name;
        } else if (candidate.plateDistId && streetPlatesCache) {
          const sub = getDistrictSubItems(hitR);
          const pl = sub?.items?.[candidate.plateIdx];
          if (pl) customLbl = `${hitR.name.replace(/[区县市]$/, "")}·${pl.n}`;
        } else if (candidate.xqId && typeof renderedCommPinsByKey !== "undefined") {
          const pin = renderedCommPinsByKey.get(`${candidate.xqC || ""}:${candidate.xqId}`);
          if (pin) customLbl = pin.name;
        }
        setCommuteAnchorFreeContentPt(cpt.x, cpt.y, customLbl, hitR, true);
      }
      if (inspectedFeature && !candidate.poiKey && !candidate.shapeKey) {
        closeFeature();
        scheduleLabelRefreshOnly();
      }
      if (candidate.estate != null) showEstateByIndex(candidate.estate);
      else if (candidate.mKey && typeof onTapMetroStation === "function") onTapMetroStation(candidate.mKey);
      else if (candidate.xqId && typeof onTapCommunityPin === "function") onTapCommunityPin(candidate.xqId, candidate.xqC || "");
      else if (candidate.compKey && typeof onTapResidentialCompound === "function") onTapResidentialCompound(candidate.compKey);
      else if (candidate.poiKey) inspectMapFeature(renderedPoisByKey.get(candidate.poiKey));
      else if (candidate.shapeKey) inspectMapFeature(visibleContext.get(candidate.shapeKey));
      else if (candidate.plateDistId) {
        if (candidate.isOfficial) selectRegion(candidate.plateDistId, false);
        else selectStreetPlate(candidate.plateDistId, candidate.plateIdx, false);
      } else if (candidate.id) selectRegion(candidate.id, false);
    }
  }
}

regionEls.forEach(bindRegionElement);
if (streetZoneLayer) {
  streetZoneLayer.addEventListener("mousemove", event => {
    if (isMicroInteractionActive()) return;
    const zone = event.target.closest ? event.target.closest(".streetZone") : null;
    if (!zone) return;
    const r = placeById.get(zone.dataset.distId);
    if (!r) return;
    const pIdx = Number(zone.dataset.plateIdx);
    const zD = zone.getAttribute("d") || "";
    scheduleHoverRender(event, () => {
      if (isMicroInteractionActive()) return;
      if (state.scale < 36) setHoverHighlight(r);
      else setHoverHighlight(null);
      setSubHoverHighlight(zD, `dclip-${r.id}`, "zone");
      showRichStreetTooltip(event, r, pIdx, svgToContent(clientToSvg(event.clientX, event.clientY)), false);
    });
  });
  streetZoneLayer.addEventListener("mouseleave", () => {
    setHoverHighlight(null);
    setSubHoverHighlight("", "");
    hideTip();
  });
}
if (streetPlateLayer) {
  streetPlateLayer.addEventListener("mousemove", event => {
    const node = event.target.closest ? event.target.closest(".plateNode") : null;
    if (!node || !streetPlatesCache) return;
    const r = placeById.get(node.dataset.distId);
    const pIdx = Number(node.dataset.plateIdx);
    if (!r) return;
    scheduleHoverRender(event, () => {
      setHoverHighlight(null);
      const subInfo = getDistrictSubItems(r);
      const cells = subInfo ? computeStreetSeedsForDistrict(r, subInfo) : null;
      if (state.scale < 68 && !isMicroInteractionActive() && cells?.[pIdx]?.d) {
        setSubHoverHighlight(cells[pIdx].d, `dclip-${r.id}`, "zone");
      } else {
        setSubHoverHighlight("", "");
      }
      showRichStreetTooltip(event, r, pIdx, cells?.[pIdx] ? { x: cells[pIdx].lx, y: cells[pIdx].ly } : null, true);
    });
  });
  streetPlateLayer.addEventListener("mouseleave", () => {
    setSubHoverHighlight("", "");
    hideTip();
  });
}
svg.addEventListener("mousemove", event => {
  if (commuteActive && commuteAnchor && !dragging) {
    renderCommuteOverlay(svgToContent(clientToSvg(event.clientX, event.clientY)));
  }
});
svg.addEventListener("mouseleave", () => { if (commuteActive) renderCommuteOverlay(null); });
svg.addEventListener("wheel", event => {
  navigationRequest++;
  if (!event.deltaY) return;
  event.preventDefault();
  cancelMoveAnimation();
  invalidateViewMetrics();
  hideTip();
  setHoverHighlight(null);
  const delta = event.deltaY * (event.deltaMode === 1 ? 24 : event.deltaMode === 2 ? 160 : 1);
  const exp = Math.max(-.48, Math.min(.48, -delta * (event.ctrlKey ? .008 : .0021)));
  zoom(Math.exp(exp), event.clientX, event.clientY);
}, { passive: false });
svg.addEventListener("dblclick", event => { event.preventDefault(); cancelMoveAnimation(); invalidateViewMetrics(); hideTip(); setHoverHighlight(null); zoom(1.65, event.clientX, event.clientY); });
svg.addEventListener("pointerdown", event => {
  navigationRequest++;
  lastPointerType = event.pointerType || "mouse";
  if (event.pointerType === "mouse" && event.button !== 0) return;
  event.preventDefault(); cancelMoveAnimation(); invalidateViewMetrics(); hideTip();
  try { svg.setPointerCapture(event.pointerId); } catch (_) { /* Synthetic pointers have no capture. */ }
  const originPin = event.target.closest ? event.target.closest(".commuteOriginPin") : null;
  if (!pickingSite && originPin && commuteActive && commuteAnchor) {
    draggingCommutePin = true;
    dragging = false;
    tapCandidate = null;
    activePointers.set(event.pointerId, { clientX: event.clientX, clientY: event.clientY });
    svg.classList.add("draggingPin");
    return;
  }
  setMoving(true);
  const metroNode = event.target.closest ? event.target.closest(".metroStNode, .metroStDot") : null;
  const xqPin = !metroNode && event.target.closest ? event.target.closest(".xqPinNode") : null;
  const poiNode = !metroNode && !xqPin && event.target.closest ? event.target.closest(".microPoiNode") : null;
  const plateNode = !metroNode && !xqPin && !poiNode && event.target.closest ? event.target.closest(".plateNode") : null;
  const resComp = !metroNode && !xqPin && !poiNode && !plateNode && event.target.closest ? event.target.closest(".resCompound, .compLabelNode") : null;
  const stZone = !metroNode && !xqPin && !poiNode && !plateNode && !resComp && event.target.closest ? event.target.closest(".streetZone") : null;
  const target = !metroNode && !xqPin && !poiNode && !plateNode && !resComp && !stZone && event.target.closest ? event.target.closest(".region") : null;
  const shape = event.target.closest?.(".referenceShape");
  const estate = event.target.closest?.(".estateMarker");
  tapCandidate = estate ? { estate: estate.dataset.estate, pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, moved: false }
    : shape
    ? { shapeKey: shape.dataset.shape, pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, moved: false }
    : metroNode
    ? { mKey: metroNode.dataset.mkey, pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, moved: false }
    : xqPin
    ? { xqId: xqPin.dataset.xqid, xqC: xqPin.dataset.xqc || "", pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, moved: false }
    : poiNode
      ? { poiKey: poiNode.dataset.poikey, pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, moved: false }
      : plateNode
        ? { plateDistId: plateNode.dataset.distId, plateIdx: Number(plateNode.dataset.plateIdx), isOfficial: plateNode.dataset.official === "1", pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, moved: false }
        : resComp
          ? { compKey: resComp.dataset.compkey, pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, moved: false }
          : stZone
            ? { plateDistId: stZone.dataset.distId, plateIdx: Number(stZone.dataset.plateIdx), isOfficial: stZone.dataset.official === "1", pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, moved: false }
            : target
              ? { id: target.id, pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, moved: false }
              : (pickingSite || commuteActive && typeof commuteFreeClick !== "undefined" && commuteFreeClick
                  ? { freeClickOnly: true, pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, moved: false }
                  : null);
  activePointers.set(event.pointerId, { clientX: event.clientX, clientY: event.clientY });
  if (activePointers.size >= 2) { dragging = false; beginPinch(); }
  else { dragging = true; last = { clientX: event.clientX, clientY: event.clientY }; }
  svg.classList.add("dragging");
});
window.addEventListener("pointermove", event => {
  if (event.pointerType) lastPointerType = event.pointerType;
  if (!activePointers.has(event.pointerId)) return;
  activePointers.set(event.pointerId, { clientX: event.clientX, clientY: event.clientY });
  if (typeof draggingCommutePin !== "undefined" && draggingCommutePin && commuteActive) {
    event.preventDefault();
    const cpt = svgToContent(clientToSvg(event.clientX, event.clientY));
    setCommuteAnchorFreeContentPt(cpt.x, cpt.y, "", null, false);
    return;
  }
  if (tapCandidate && tapCandidate.pointerId === event.pointerId && Math.hypot(event.clientX - tapCandidate.clientX, event.clientY - tapCandidate.clientY) > 7) tapCandidate.moved = true;
  if (activePointers.size >= 2) {
    document.getElementById("presetSelect").value = "";
    event.preventDefault(); tapCandidate = null;
    const points = [...activePointers.values()], center = pointerMidpoint(points[0], points[1]), anchor = clientToSvg(center.clientX, center.clientY);
    if (!pinch) beginPinch();
    const nextScale = Math.max(minScale, Math.min(maxScale, (pinch.scale * pointerDistance(points[0], points[1])) / pinch.distance));
    state.x = anchor.x - pinch.content.x * nextScale; state.y = anchor.y - pinch.content.y * nextScale; state.scale = nextScale;
    scheduleTransform({ deferHeavy: true }); queueViewportSettle(115);
    return;
  }
  if (!dragging) return;
  event.preventDefault();
  if (tapCandidate && !tapCandidate.moved) return;
  document.getElementById("presetSelect").value = "";
  const delta = clientDeltaToSvg(event.clientX - last.clientX, event.clientY - last.clientY);
  state.x += delta.x; state.y += delta.y;
  last = { clientX: event.clientX, clientY: event.clientY };
  scheduleTransform({ deferHeavy: true }); queueViewportSettle();
});
window.addEventListener("pointerup", endPointer);
window.addEventListener("pointercancel", endPointer);
svg.addEventListener("lostpointercapture", endPointer);
window.addEventListener("blur", () => {
  if (!activePointers.size) return;
  activePointers.clear();
  dragging = draggingCommutePin = false;
  tapCandidate = pinch = null;
  svg.classList.remove("dragging", "draggingPin");
  finishViewportMove();
});
window.addEventListener("scroll", invalidateViewMetrics, { passive: true });
window.addEventListener("resize", () => { invalidateViewMetrics(); scheduleTransform({ forceLabels: true, immediateTiles: true }); });
if (typeof ResizeObserver !== "undefined" && mapShell) {
  let roTimer = 0;
  new ResizeObserver(() => {
    invalidateViewMetrics();
    if (roTimer) clearTimeout(roTimer);
    roTimer = setTimeout(() => {
      roTimer = 0;
      invalidateViewMetrics();
      if (document.getElementById("presetSelect").value === "national" && state.scale <= 1.5) fitNationalView(false);
      else scheduleTransform({ forceLabels: true, immediateTiles: true });
    }, 60);
  }).observe(svg);
}
