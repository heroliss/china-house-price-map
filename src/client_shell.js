// Shell interactions operate independently of the SVG pointer gesture state.
function clearAllFilters() {
  clearTimeout(searchDebounce);
  search.value = "";
  provFilter.value = "";
  activeBin = -1;
  scopeMode = "all";
  rangeFilterDim = false;
  if (distanceRules.size) {
    distanceRules.clear();
    changeDistanceRules();
  }
  resetMarketFilters();
  document.querySelectorAll(".scopePill").forEach(b => b.classList.toggle("active", b.dataset.scope === scopeMode));
  refreshLegendUI();
  renderRows("");
  scheduleLabelRefreshOnly();
}

function returnToList(focusSearch = true) {
  navigationRequest++;
  invalidateCommunityRequest();
  activeId = null;
  selectedPlateInfo = selectedCommunityDetail = selectedMicroCompound = null;
  activePlateCommunities = [];
  activePlateSlug = "";
  setSelectedHighlight(null);
  document.querySelector(".sideScroll").classList.remove("inspecting");
  renderEmptyDossier();
  renderRows(search.value, true);
  scheduleTransform({ forceLabels: true });
  if (focusSearch) search.focus({ preventScroll: true });
}

function setSidebarOpen(open) {
  document.body.classList.toggle("sidebarCollapsed", !open);
  document.getElementById("toggleSidebar").setAttribute("aria-expanded", String(open));
  document.getElementById("sidebar").inert = !open;
  invalidateViewMetrics();
  scheduleTransform({ forceLabels: true });
}

function inspectorToTop() {
  const scroll = document.querySelector(".sideScroll");
  scroll.classList.add("inspecting");
  scroll.scrollTop = 0;
  if (document.body.classList.contains("sidebarCollapsed")) setSidebarOpen(true);
  if (window.innerWidth <= 900 && mapShell.getBoundingClientRect().bottom < 0) {
    requestAnimationFrame(() => {
      if (scroll.classList.contains("inspecting") && mapShell.getBoundingClientRect().bottom < 0) {
        selected.scrollIntoView({ block: "start" });
      }
    });
  }
}

function handleShellKeys(e) {
  if (document.querySelector("dialog[open]")) return;
  if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === "Escape") {
    const opener = document.querySelector('.toolbar [aria-expanded="true"][aria-controls$="Popover"]');
    if (opener) {
      closeAllPopovers();
      opener.focus();
    } else if (handleScoutEscape()) return;
    else if (e.target === search && search.value) {
      e.preventDefault();
      searchClear.click();
    } else if (compareOpen) {
      compareOpen = false;
      updateCompareUI();
      document.getElementById("toggleCompareSheet").focus({ preventScroll: true });
    } else if (document.querySelector(".legend.expanded")) {
      document.getElementById("legendToggle").click();
    } else if (e.target.matches("input, select, textarea")) e.target.blur();
    else if (document.querySelector(".toolbar.expanded")) document.getElementById("moreTools").click();
    else if (activeId) returnToList();
    hideTip();
    return;
  }
  if (e.target.matches("input, select, textarea") || e.target.isContentEditable) return;
  if (e.key === "/") {
    e.preventDefault();
    setSidebarOpen(true);
    search.focus();
    search.select();
  } else if (e.key === "+" || e.key === "=") {
    cancelMoveAnimation();
    zoom(1.25);
  } else if (e.key === "-") {
    cancelMoveAnimation();
    zoom(.8);
  } else if (e.key.toLowerCase() === "r") resetButton.click();
  else if (e.target === svg && e.key.startsWith("Arrow")) {
    e.preventDefault();
    cancelMoveAnimation();
    const speed = (e.shiftKey ? 180 : 58) / viewMetrics().scale;
    if (e.key === "ArrowLeft") state.x += speed;
    if (e.key === "ArrowRight") state.x -= speed;
    if (e.key === "ArrowUp") state.y += speed;
    if (e.key === "ArrowDown") state.y -= speed;
    document.getElementById("presetSelect").value = "";
    scheduleTransform({ forceLabels: true });
  }
}

// Only one table is active. Retain sorted rows in their own time window
// while the reader checks another one, without requesting any city shards.
function initMarketIndex(index) {
  if (!index) return;
  const periods = index.querySelector(".indexPeriods");
  const body = index.querySelector(".indexResults");
  if (!periods || !body) return;
  const windows = new Map([["0", body]]);
  for (const t of index.querySelectorAll("template[data-index-window]")) {
    const block = document.createElement("div");
    block.className = body.className;
    block.append(t.content);
    windows.set(t.dataset.indexWindow, block);
    t.remove();
  }
  const originalRows = new WeakMap();
  let current = body;
  periods.onclick = event => {
    const selected = event.target.closest("[data-index-days]");
    const next = windows.get(selected?.dataset.indexDays);
    if (!next || next === current) return;
    for (const b of periods.children) b.setAttribute("aria-pressed", String(b === selected));
    current.replaceWith(next);
    current = next;
  };
  index.addEventListener("click", event => {
    const heading = event.target.closest("thead button")?.closest("th");
    if (!heading) return;
    const table = heading.closest("table"), column = heading.cellIndex;
    const tbody = table.tBodies[0];
    if (!originalRows.has(table)) originalRows.set(table, Array.from(tbody.rows));
    const rows = originalRows.get(table).slice();
    const reverse = heading.getAttribute("aria-sort") === "descending";
    for (const h of table.tHead.rows[0].cells) h.removeAttribute("aria-sort");
    if (column) {
      const count = row => Number(row.cells[column].textContent.replaceAll(",", ""));
      rows.sort((a, b) => (reverse ? 1 : -1) * (count(a) - count(b)));
      heading.setAttribute("aria-sort", reverse ? "ascending" : "descending");
    }
    tbody.replaceChildren(...rows);
    const scroller = index.closest(".guideBody");
    // Sorting from a sticky header should reveal the first result.
    if (scroller && table.getBoundingClientRect().top < scroller.getBoundingClientRect().top) {
      table.scrollIntoView({ block: "start", behavior: "instant" });
    }
  });
}

function initShell() {
  initMarketIndex(document.getElementById("marketIndex"));
  initHomeLookup();
  initHistoryBook();
  const guide = document.getElementById("mapGuide");
  for (const trigger of document.querySelectorAll("[data-guide]")) {
    trigger.onclick = () => {
      closeAllPopovers();
      guide.showModal();
      guide.querySelector(".guideBody").scrollTop = 0;
    };
  }
  document.addEventListener("click", e => {
    const index = e.target.closest("[data-market-index]");
    if (!index && !e.target.closest("[data-estimate-report]")) return;
    const report = document.getElementById(index ? "marketIndex" : "estimateReport");
    if (!report) return;
    closeAllPopovers();
    guide.showModal();
    report.open = true;
    report.querySelector("summary").focus({ preventScroll: true });
    report.scrollIntoView({ block: "start" });
  });
  guide.addEventListener("click", e => { if (e.target === guide) guide.close(); });
  document.getElementById("closeGuide").onclick = () => guide.close();
  document.getElementById("guideDemo").onclick = () => {
    guide.close();
    returnToList(false);
    document.getElementById("parcelDemo").click();
  };
  const legendToggle = document.getElementById("legendToggle");
  const legend = legendToggle.closest(".legend");
  legendToggle.onclick = () => {
    if (activeBin >= 0) { clearBinFilterBtn.click(); return; }
    const expanded = legend.classList.toggle("expanded");
    legendToggle.setAttribute("aria-expanded", String(expanded));
    legendToggle.setAttribute("title", (expanded ? "收起" : "展开") + "色阶设置");
    scheduleLabelRefreshOnly();
  };

  const more = document.getElementById("moreTools");
  more.onclick = () => {
    closeAllPopovers();
    const show = more.closest(".toolbar").classList.toggle("expanded");
    more.setAttribute("aria-expanded", String(show));
    invalidateViewMetrics();
    if (state.scale < 1.5) fitNationalView(false);
    else scheduleTransform({ forceLabels: true });
  };

  const toggles = [
    ["toggleDisplay", displayPopover], ["toggleLabelPanel", labelPopover],
    ["toggleBudget", budgetPopover], ["toggleRadius", radiusPopover],
  ];
  for (const [id, panel] of toggles) {
    const btn = document.getElementById(id);
    btn.setAttribute("aria-controls", panel.id);
    const sync = () => btn.setAttribute("aria-expanded", String(panel.classList.contains("open")));
    new MutationObserver(sync).observe(panel, { attributes: true, attributeFilter: ["class"] });
    sync();
  }
  document.addEventListener("pointerdown", e => {
    if (!e.target.closest(".hudTopRight")) closeAllPopovers();
  }, { capture: true });
  document.addEventListener("keydown", handleShellKeys);
  const showMap = document.getElementById("jumpToMap");
  showMap.onclick = () => {
    mapShell.scrollIntoView({ block: "start" });
    svg.focus({ preventScroll: true });
  };
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(([entry]) => {
      document.body.classList.toggle("mapOffscreen", !entry.isIntersecting && entry.boundingClientRect.bottom <= 1);
    }, { rootMargin: "-1px 0px 0px 0px" }).observe(mapShell);
  }
  selected.addEventListener("click", e => {
    if (e.target.closest("#jumpToDetails")) {
      selected.scrollIntoView({ block: "start" });
      document.getElementById("backToResults")?.focus({ preventScroll: true });
    }
    if (e.target.closest("#backToResults")) {
      returnToList(window.innerWidth > 900);
      if (window.innerWidth <= 900 && document.body.classList.contains("mapOffscreen")) {
        document.getElementById("sidebar").scrollIntoView({ block: "start" });
      }
    }
  });
  search.addEventListener("input", () => {
    navigationRequest++;
    const side = search.closest(".sideScroll");
    side.classList.remove("inspecting");
    side.scrollTop = 0;
    if (window.innerWidth <= 900 && mapShell.getBoundingClientRect().bottom < 0) {
      document.getElementById("sidebar").scrollIntoView({ block: "start" });
    }
  });
  search.addEventListener("keydown", event => {
    if (event.key !== "Enter" || event.isComposing || !search.value.trim()) return;
    clearTimeout(searchDebounce);
    renderRows(search.value);
    const q = search.value.trim().toLowerCase();
    const exact = lastRowFiltered.find(r => r.label?.toLowerCase() === q || r.name.toLowerCase() === q);
    if (exact) locateRegion(exact.id);
    else rows.querySelector(".row button:last-child")?.click();
  });
  const sideButton = document.getElementById("toggleSidebar");
  sideButton.setAttribute("aria-controls", "sidebar");
  sideButton.setAttribute("aria-expanded", "true");
  sideButton.onclick = () => setSidebarOpen(document.body.classList.contains("sidebarCollapsed"));
  const tabs = [...document.querySelectorAll(".metricTab")];
  const picker = document.getElementById("moreMetrics");
  const moreOption = new Option("更多", "");
  moreOption.disabled = true;
  picker.add(moreOption);
  for (const tab of tabs) {
    picker.add(new Option(tab.textContent, tab.dataset.metric));
    tab.addEventListener("click", () => queueMicrotask(syncMetricPicker));
  }
  picker.onchange = () => tabs.find(t => t.dataset.metric === picker.value)?.click();
  new ResizeObserver(syncMetricPicker).observe(document.querySelector(".hudSubStack"));
  syncMetricPicker();
  tabs.forEach((tab, i) => tab.addEventListener("keydown", event => {
    const offset = { ArrowLeft: -1, ArrowRight: 1, Home: -i, End: tabs.length - 1 - i }[event.key];
    if (offset == null) return;
    event.preventDefault();
    const visible = tabs.filter(t => t.offsetWidth);
    const next = event.key === "End" ? visible.at(-1) : visible[(i + offset + visible.length) % visible.length];
    next.focus();
    next.click();
  }));
  for (const el of document.querySelectorAll(".scopePill, #toggleMetro, #toggleTiles, #toggleTimeline, [data-fill-mode], .bgSegBtns button, .scaleModeBar button")) {
    const sync = () => el.setAttribute("aria-pressed", String(el.classList.contains("active")));
    new MutationObserver(sync).observe(el, { attributes: true, attributeFilter: ["class"] });
    sync();
  }
}

function syncMetricPicker() {
  const el = document.getElementById("moreMetrics");
  const selectedTab = document.querySelector(".metricTab.active");
  el.value = selectedTab?.offsetWidth ? "" : metricMode;
  el.classList.toggle("active", !!el.value);
}
