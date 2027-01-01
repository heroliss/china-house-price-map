// Combined filters use explicit values. No substitute scores for missing observations.
const marketLimits = { basis: "resale", budget: null, income: null, yield: null, drawdown: null };
let marketFilterCount = 0;
const marketButton = document.getElementById("toggleBudget");
const byFilterId = id => document.getElementById(id);

function passesMarketFilters(region, unitPrice, yieldHint = null, market = null) {
  if (!marketFilterCount) return true;
  if (!region) return false;
  const atRegion = unitPrice === undefined;
  if (atRegion) unitPrice = region.price;
  const { basis, budget } = marketLimits;
  if (budget != null) {
    let amount = unitPrice;
    if (basis === "estRent") amount = monthlyForHome(unitPrice, region, yieldHint, market);
    if (basis === "newPrice") amount = atRegion ? region.newPrice : estimatedParcelNew(unitPrice, region);
    if (!(amount > 0 && amount <= budget + 1e-7)) return false;
  }
  return AtlasMath.withinLimits(region, marketLimits);
}

function describeMarketFilters() {
  const { basis, budget } = marketLimits;
  const summary = byFilterId("budgetSummary");
  if (basis === "estRent") {
    const layout = RENT_LAYOUTS[rentLayout] || RENT_LAYOUTS.two;
    summary.textContent = roomMap() ? "按单间月租中位数筛选。主次卧可能不同，需核对水电、管理费和押金。" +
      (listedRent() ? "" : "未标价处按 23㎡ 估租。") :
      listedRent() ? "小区按" + rentCaption() + "月租中位数筛选，单套报价可能超出预算。区域仍按面积折算。" :
      rentMap() && activeSampleScope() === "auto" && rentLayout !== "room" ?
        "优先有日期的报价，再优先" + layout.short + "整租月租。折算或估算按 " + layout.eqSqm + "㎡ 计算。单套报价可能超出预算。" :
      "按" + layout.label + "（约 " + layout.eqSqm + "㎡）折算或估算，可在租房模式切换户型。";
  } else {
    const max = budget ?? byFilterId("budgetTotal").valueAsNumber * 10000 / byFilterId("budgetArea").valueAsNumber;
    summary.textContent = "折合" + (basis === "newPrice" ? "新房" : "二手") + "单价上限 " + fmt(Math.floor(max)) + " 元/㎡。";
  }
  byFilterId("filterResult").textContent = marketFilterCount
    ? `已开启 ${marketFilterCount} 项 · 当前列表匹配 ${fmt(lastRowFiltered.length)} 个区域`
    : "未开启筛选，可勾选任意条件";
}

function syncMarketFilters(refresh = true) {
  const renting = marketLimits.basis === "estRent";
  const units = { budgetTotal: "万", budgetArea: "㎡", budgetRent: "元", limitIncome: " 年", limitYield: "%", limitDrawdown: "%" };
  for (const [id, unit] of Object.entries(units)) {
    const input = byFilterId(id);
    const text = input.value + unit;
    byFilterId(id + "Val").textContent = text;
    input.setAttribute("aria-valuetext", text);
    updateSliderTrack(input);
    if (id.startsWith("budget")) input.closest(".popRow").hidden = (id === "budgetRent") !== renting;
  }
  for (const btn of budgetPopover.querySelectorAll("[data-basis]")) {
    const on = btn.dataset.basis === marketLimits.basis;
    btn.classList.toggle("active", on);
    btn.setAttribute("aria-pressed", String(on));
  }
  byFilterId("budgetBasisLabel").textContent = renting ? "限制月租" : "限制购房总价";
  marketLimits.budget = byFilterId("useBudget").checked
    ? (renting ? byFilterId("budgetRent").valueAsNumber : byFilterId("budgetTotal").valueAsNumber * 10000 / byFilterId("budgetArea").valueAsNumber)
    : null;
  marketFilterCount = marketLimits.budget == null ? 0 : 1;
  for (const key of ["Income", "Yield", "Drawdown"]) {
    const on = byFilterId("use" + key).checked;
    marketLimits[key.toLowerCase()] = on ? byFilterId("limit" + key).valueAsNumber : null;
    if (on) marketFilterCount++;
  }
  marketButton.classList.toggle("active", marketFilterCount > 0);
  marketButton.querySelector(".btnTxt").textContent = marketFilterCount ? "筛选 " + marketFilterCount : "筛选";
  marketButton.setAttribute("aria-label", "预算与指标筛选" + (marketFilterCount ? " " + marketFilterCount + " 项已启用" : ""));
  if (refresh) {
    renderRows(search.value);
    scheduleLabelRefreshOnly();
  }
  describeMarketFilters();
}

function preferredBudgetBasis() {
  return metricMode === "newPrice" ? "newPrice" : metricMode === "estRent" ? "estRent" : "resale";
}

function resetMarketFilters() {
  for (const input of budgetPopover.querySelectorAll("input")) {
    if (input.type === "checkbox") input.checked = false;
    else input.value = input.defaultValue;
  }
  marketLimits.basis = preferredBudgetBasis();
  syncMarketFilters(false);
}

function initMarketFilters() {
  marketButton.onclick = () => {
    closeAllPopovers(budgetPopover);
    const open = budgetPopover.classList.toggle("open");
    if (!open) return;
    if (marketLimits.budget == null) marketLimits.basis = preferredBudgetBasis();
    syncMarketFilters(false);
  };
  for (const btn of budgetPopover.querySelectorAll("[data-basis]")) {
    btn.onclick = () => {
      marketLimits.basis = btn.dataset.basis;
      syncMarketFilters();
    };
  }
  byFilterId("clearBudget").onclick = () => {
    resetMarketFilters();
    renderRows(search.value);
    scheduleLabelRefreshOnly();
  };
  for (const input of budgetPopover.querySelectorAll("input")) {
    input.oninput = () => {
      if (input.type === "range") input.closest(".criterion").querySelector('input[type="checkbox"]').checked = true;
      syncMarketFilters();
    };
  }
  resetMarketFilters();
}
