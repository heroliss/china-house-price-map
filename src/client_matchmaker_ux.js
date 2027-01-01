// Rental assumptions, navigation and budget matching.
const RENT_LAYOUTS = {
  room: {
    key: "room",
    label: "合租单间",
    short: "单间",
    desc: "单间挂牌优先，估算按 23㎡",
    eqSqm: 23,
    breaks: [0, 450, 700, 1000, 1400, 2000, 2800, 4000, 25000],
    labels: ["<450", "450-700", "700-1k", "1k-1.4k", "1.4k-2k", "2k-2.8k", "2.8k-4k", "4k+"],
  },
  one: {
    key: "one",
    label: "整租一居",
    short: "一居",
    desc: "约40㎡整租一室",
    eqSqm: HomeMarket.leaseSizes.one,
    breaks: [0, 750, 1100, 1600, 2300, 3300, 4800, 6800, 40000],
    labels: ["<750", "750-1.1k", "1.1k-1.6k", "1.6k-2.3k", "2.3k-3.3k", "3.3k-4.8k", "4.8k-6.8k", "6.8k+"],
  },
  two: {
    key: "two",
    label: "整租两居",
    short: "两居",
    desc: "约65㎡主流两室",
    eqSqm: HomeMarket.leaseSizes.two,
    breaks: [0, 1100, 1600, 2300, 3200, 4500, 6800, 10000, 60000],
    labels: ["<1.1k", "1.1k-1.6k", "1.6k-2.3k", "2.3k-3.2k", "3.2k-4.5k", "4.5k-6.8k", "6.8k-1万", "1万+"],
  },
  three: {
    key: "three",
    label: "整租三居",
    short: "三居",
    desc: "约95㎡舒适三室",
    eqSqm: HomeMarket.leaseSizes.three,
    breaks: [0, 1500, 2200, 3200, 4500, 6500, 9500, 14000, 90000],
    labels: ["<1.5k", "1.5k-2.2k", "2.2k-3.2k", "3.2k-4.5k", "4.5k-6.5k", "6.5k-9.5k", "9.5k-1.4万", "1.4万+"],
  },
  four: {
    key: "four",
    label: "整租四居",
    short: "四居",
    desc: "约120㎡整租四室",
    eqSqm: HomeMarket.leaseSizes.four,
    breaks: [0, 2000, 3000, 4000, 6000, 8500, 12000, 18000, 120000],
    labels: ["<2k", "2k-3k", "3k-4k", "4k-6k", "6k-8.5k", "8.5k-1.2万", "1.2万-1.8万", "1.8万+"],
  },
};

const METRIC_BEGINNER_TIPS = {
  resale: "色阶从左到右，二手参考单价递增。放大可看区县和小区，≈ 表示估算。",
  estRent: "综合模式优先有日期的整租报价，再优先同室数月租。带“≈”的数值按面积折算或根据周边、租售比估算。合租单间优先按每间挂牌月租，缺报价时按 23㎡ 等效面积估算。",
  newPrice: "新建住宅均价或按比例推算的参考值。各地供应结构和统计周期可能不同。",
  yoy: "与去年同一时期的价格比较。负值表示下降，正值表示上涨，灰色表示缺少样本。",
  rentYield: "年租金除以房价。未扣除空置、物业、税费和维护成本。",
  priceToIncome: "90㎡ 住宅总价与家庭年收入之比，用于比较不同区域的价格负担。",
  drawdown: "当前参考价与已有历史峰值的差距。各地历史样本的起止月份不同。",
  spread: "仅比较最近有同月样本的一二手均价。负数表示新房均价较低，地段、户型等差异未调整。",
};

const CROSS_PROVINCE_METRO_NEIGHBORS = {
  "北京": ["河北", "天津"],
  "天津": ["河北", "北京"],
  "上海": ["江苏", "浙江"],
  "广东": ["香港", "澳门"],
  "江苏": ["上海", "安徽", "浙江"],
  "浙江": ["上海", "江苏"],
  "陕西": ["山西"],
  "重庆": ["四川"],
};

let userIntent = "buy"; // "buy" | "rent"
let rentLayout = "two";
let matchmakerOpen = false;
let mmWorkQuery = "";
let mmCommuteKm = 30;
let mmBuyBudgetWan = 220;
let mmBuyArea = 95;
let mmBuyPref = "commute"; // "commute" | "afford" | "hold" | "value"
let mmRentBudgetYuan = 2600;
let mmRentPref = "commute"; // "commute" | "save" | "comfort"
let mmResults = null;

try {
  const savedIntent = localStorage.getItem("atlas-user-intent");
  if (savedIntent === "rent" || savedIntent === "buy") userIntent = savedIntent;
  const savedLayout = localStorage.getItem("atlas-rent-layout");
  if (savedLayout && Object.hasOwn(RENT_LAYOUTS, savedLayout)) rentLayout = savedLayout;
} catch (_) {}

const medianCityYield = AtlasMath.median(regions.map(r => r.rentYield).filter(v => v > 0));
function effectiveRentYield(r) {
  if (!r) return null;
  // Express a direct regional rent in the units expected by the shared
  // budget calculator. This coefficient is never saved as a reported yield.
  const lease = r.stat?.lease;
  if (lease?.raw && lease.rate && r.price > 0) return lease.raw * lease.rate * 1200 / r.price;
  if (Number.isFinite(r.rentYield) && r.rentYield > 0) return r.rentYield;
  const cy = cityOf(r)?.rentYield;
  return Number.isFinite(cy) && cy > 0 ? cy : medianCityYield;
}

function estimatedAreaRent(unitPrice, yld, area) {
  if (!(Number.isFinite(unitPrice) && unitPrice > 0 && Number.isFinite(yld) && yld > 0 &&
      Number.isFinite(area) && area > 0)) return null;
  const rentPerSqm = (unitPrice * (yld / 100)) / 12;
  return Math.round(rentPerSqm * area / 10) * 10;
}

function estMonthlyRentFromUnit(unitPrice, yld, layoutKey = rentLayout) {
  const cfg = RENT_LAYOUTS[layoutKey] || RENT_LAYOUTS.two;
  return estimatedAreaRent(unitPrice, yld, cfg.eqSqm);
}

function homeBudgetArea() {
  return userIntent === "rent" ? RENT_LAYOUTS[rentLayout].eqSqm : calcArea;
}

function estPlaceMonthlyRent(r, layoutKey = rentLayout) {
  if (!r || !r.price) return null;
  return estMonthlyRentFromUnit(r.price, effectiveRentYield(r), layoutKey);
}

function fmtRentShort(yuan) {
  if (!yuan) return "--";
  if (yuan >= 10000) return "¥" + (yuan / 10000).toFixed(2).replace(/\.?0+$/, "") + "万/月";
  return "¥" + fmt(yuan) + "/月";
}

function syncEstRentMetricConfig() {
  if (typeof METRIC_CONFIGS === "undefined" || !METRIC_CONFIGS.estRent) return;
  const cfg = RENT_LAYOUTS[rentLayout] || RENT_LAYOUTS.two;
  METRIC_CONFIGS.estRent.title = listedRent() ? `${rentCaption()} · 小区月租中位数（元/月）` :
    activeSampleScope() === "auto" && cfg.key !== "room" ? `${cfg.short}月租参考 · 同室数挂牌或折算估租（元/月）` :
      `月租参考 · ${cfg.label}（${cfg.desc}，元/月）`;
  METRIC_CONFIGS.estRent.short = listedRent() ? rentCaption() : `月租(${cfg.short})`;
  METRIC_CONFIGS.estRent.breaks = cfg.breaks;
  METRIC_CONFIGS.estRent.labels = cfg.labels;
}

function setIntentMode(nextMode, silent = false) {
  if (nextMode !== "buy" && nextMode !== "rent") return;
  userIntent = nextMode;
  if (comparisonVisible()) renderHomeComparison();
  try { localStorage.setItem("atlas-user-intent", userIntent); } catch (_) {}

  document.querySelectorAll(".intentBtn[data-intent]").forEach(btn => {
    const on = btn.dataset.intent === userIntent;
    btn.classList.toggle("active", on);
    btn.setAttribute("aria-pressed", String(on));
  });

  if (timelineActive && userIntent === "rent") toggleTimelineButton.click();
  syncEstRentMetricConfig();
  resetMetricScale();

  if (userIntent === "rent" && metricMode !== "estRent") {
    metricMode = "estRent";
  } else if (userIntent === "buy" && metricMode === "estRent") {
    metricMode = "resale";
  }

  document.querySelectorAll(".metricTab").forEach(t => {
    const on = t.dataset.metric === metricMode;
    t.classList.toggle("active", on);
    t.setAttribute("aria-selected", on ? "true" : "false");
  });

  syncMetricPicker();
  activeBin = -1;
  refreshLegendUI();
  recolorAndFilterAll();
  if (activeId && placeById.get(activeId)) {
    renderDossier(placeById.get(activeId));
  } else {
    renderEmptyDossier();
  }
  if (matchmakerOpen) renderMatchmakerPanel();
  if (!silent) {
    showToast(userIntent === "rent" ? "已切换至「租房安居」视角 · 地图与列表同步显示月租参考" : "已切换至「买房置业」视角 · 显示参考价、首付与月供测算");
  }
}

function setRentLayout(nextLayout) {
  if (!Object.hasOwn(RENT_LAYOUTS, nextLayout)) return;
  rentLayout = nextLayout;
  if (comparisonVisible()) renderHomeComparison();
  if (metricMode === "estRent") resetMetricScale();
  try { localStorage.setItem("atlas-rent-layout", rentLayout); } catch (_) {}
  syncEstRentMetricConfig();
  if (metricMode === "estRent") {
    activeBin = -1;
    refreshLegendUI();
    recolorAndFilterAll();
  } else {
    scheduleTransform({ forceLabels: true });
  }
  if (marketLimits.basis === "estRent" && metricMode !== "estRent" && marketFilterCount) renderRows(search.value);
  if (activeId && placeById.get(activeId)) renderDossier(placeById.get(activeId));
  if (matchmakerOpen && userIntent === "rent") renderMatchmakerPanel();
}


function updateNavBreadcrumb() {
  const el = document.getElementById("navBreadcrumb");
  if (!el) return;
  const selected = activeId ? placeById.get(activeId) : null;
  // Only infer from a containing polygon. A nearby city may be across a
  // boundary or across water. Panning does not change the user's selection.
  const p = svgToContent(svgCenterPoint());
  const r = selected || (fineModeEnabled && state.scale >= MAP_ZOOM.streets ? containingRegion(p.x, p.y) : null);
  const sp = selected && selectedPlateInfo?.distId === r.id ? selectedPlateInfo : null;

  const crumbs = [{ label: "全国总览", action: "country" }];
  if (r) {
    const city = cityNameFor(r);
    if (selected && r.province && r.province !== city.replace(/市$/, "")) {
      crumbs.push({ label: r.province, action: "prov", prov: r.province });
    }
    if (city) crumbs.push({ label: city, action: cityOf(r) ? "city" : "prov", prov: r.province });
    if (r.isDetail && r.dataLevel !== "city" && r.name !== city) {
      crumbs.push({ label: r.name, action: "dist", id: r.id });
    }
    if (sp) {
      crumbs.push({ label: sp.n, action: "plate" });
    }
    if (!selected) {
      crumbs.push({ label: state.scale >= osmThreshold() ? "小区与周边" : "板块示意", action: "none" });
    } else if (selectedCommunityDetail?.name) {
      const cn = typeof formatSmartBadgeName === "function" ? formatSmartBadgeName(selectedCommunityDetail.name, 24) : selectedCommunityDetail.name;
      crumbs.push({ label: cn, action: "xq" });
    } else if (typeof selectedMicroCompound !== "undefined" && selectedMicroCompound?.name) {
      const cn = typeof formatSmartBadgeName === "function" ? formatSmartBadgeName(selectedMicroCompound.name, 24) : selectedMicroCompound.name;
      crumbs.push({ label: cn, action: "xq" });
    }
  } else if (fineModeEnabled && state.scale >= osmThreshold()) {
    crumbs.push({ label: "小区与周边", action: "none" });
  } else if (fineModeEnabled && state.scale >= MAP_ZOOM.streets) {
    crumbs.push({ label: "板块示意", action: "none" });
  } else if (fineModeEnabled && state.scale >= MAP_ZOOM.districts) {
    crumbs.push({ label: "区县视野", action: "none" });
  }

  const signature = JSON.stringify([r?.id, sp?.pIdx, crumbs]);
  if (el._location === signature) return;
  el._location = signature;
  el.title = selected ? "当前选择" : r ? "地图中心所在区域，点击可查看详情" : "";
  el.innerHTML = crumbs.map((c, idx) => {
    const isLast = idx === crumbs.length - 1;
    if (isLast || c.action === "none") {
      return '<span class="crumbCur">' + escapeHtml(c.label) + "</span>";
    }
    return '<button type="button" class="crumbBtn" data-cidx="' + idx + '">' + escapeHtml(c.label) + '</button><span class="crumbSep">›</span>';
  }).join("");

  el.querySelectorAll(".crumbBtn").forEach(btn => {
    btn.onclick = () => {
      const item = crumbs[Number(btn.dataset.cidx)];
      if (!item) return;
      if (item.action === "country") {
        returnToList(false);
        resetButton.click();
      } else if (item.action === "prov") {
        const bounds = detailSources.find(s => s.prov === item.prov)?.bounds;
        if (bounds) {
          returnToList(false);
          fitAreaBounds(bounds);
        }
      } else if (item.action === "city") {
        const city = cityOf(r);
        if (city) selectRegion(city.id, true);
      } else if (item.action === "dist" && item.id) {
        selectRegion(item.id, true);
      } else if (item.action === "plate" && sp) {
        selectStreetPlate(r.id, sp.pIdx, true);
      }
    };
  });
}


const POPULAR_WORK_SPOTS = [
  { label: "深圳·南山", city: "深圳", area: "南山区" },
  { label: "北京·海淀", city: "北京", area: "海淀区" },
  { label: "上海·浦东", city: "上海", area: "浦东新区" },
  { label: "广州·天河", city: "广州", area: "天河区" },
  { label: "杭州·滨江", city: "杭州", area: "滨江区" },
  { label: "成都·武侯", city: "成都", area: "武侯区" },
  { label: "石家庄·裕华", city: "石家庄", area: "裕华区" },
  { label: "全国不限(找宜居城)", city: "", area: "" },
];

async function loadWorkArea(province) {
  const target = [province, ...(CROSS_PROVINCE_METRO_NEIGHBORS[province] || [])];
  await Promise.all(detailSources.filter(s => target.includes(s.prov)).map(loadDetailSource));
}

const cleanWorkName = text => String(text || "").replace(/[·\s,，-]/g, "").replace(/市/g, "").replace(/[区县]$/, "");

async function resolveWorkAnchorAndLoadNeighbors(queryText) {
  const q = cleanWorkName(queryText);
  if (!q) return null;
  const city = regions.find(c => cleanWorkName(c.name) === q);
  if (city) { await loadWorkArea(city.province); return city; }
  const possible = detailSources.filter(s => s.names?.includes(q));
  if (possible.length <= 6) await Promise.all(possible.map(loadDetailSource));
  const matches = places.filter(p => p.isDetail && p.dataLevel !== "city" &&
    [p.name, p.city + p.name, p.province + p.city + p.name].some(n => cleanWorkName(n) === q));
  if (matches.length === 1) {
    await loadWorkArea(matches[0].province);
    return matches[0];
  }
  if (matches.length > 1 || possible.length > 6) return null;

  const hits = await searchCommutePoiCandidates(queryText, false);
  if (hits.length !== 1) return null;
  const item = hits[0], pt = projectLonLat(item.lon, item.lat);
  const base = containingRegion(pt.x, pt.y, true);
  if (!base) return null;
  await loadWorkArea(base.province);
  return {
    id: base.id, cx: pt.x, cy: pt.y, lon: item.lon, lat: item.lat, city: base.name,
    name: item.name, province: base.province, price: base.price, isExactPoi: true,
  };
}

function matchmakerSettings() {
  return JSON.stringify([userIntent, mmWorkQuery, mmBuyArea, mmBuyBudgetWan, mmRentBudgetYuan,
    rentLayout, mmCommuteKm, mmBuyPref, mmRentPref, calcDown, calcRate]);
}

function invalidateMatches() {
  mmResults = null;
  document.querySelectorAll(".mmResList,.mmResHead,.mmEmpty").forEach(el => el.remove());
}

async function runPersonalMatchmaker() {
  const btn = document.getElementById("mmRunBtn");
  if (btn) { btn.disabled = true; btn.textContent = "正在分析全国匹配片区..."; }

  try {
    const settings = matchmakerSettings();
    const anchor = await resolveWorkAnchorAndLoadNeighbors(mmWorkQuery);
    if (settings !== matchmakerSettings() || !matchmakerOpen) return;
    if (!anchor && mmWorkQuery.trim()) {
      invalidateMatches();
      showToast("未能唯一定位，请输入城市和区县全名，或使用下方快捷地点");
      document.getElementById("mmWorkInput")?.focus();
      return;
    }
    let anchorLon = null, anchorLat = null;
    if (anchor) {
      [anchorLon, anchorLat] = anchor.isExactPoi ? [anchor.lon, anchor.lat] : svgToLonLat(anchor.cx, anchor.cy);
      commuteActive = true;
      if (toggleRadiusButton) toggleRadiusButton.classList.add("active");
      if (anchor.isExactPoi) {
        setCommuteAnchorFreeContentPt(anchor.cx, anchor.cy, anchor.name, null, true);
      } else {
        setCommuteAnchorFromRegion(anchor);
      }
    } else {
      commuteActive = false;
      if (toggleRadiusButton) toggleRadiusButton.classList.remove("active");
      renderCommuteOverlay(null);
    }

    const candidates = [];
    // Membership depends on the selected location, not the last viewport.
    const loaded = new Set(detailSources.filter(s => loadedDetailSources.has(s.id)).map(s => s.prov));

    for (let i = 0; i < places.length; i += 1) {
      const p = places[i];
      if (!p.price || isInherited(p)) continue;
      if (anchor ? (loaded.has(p.province) !== Boolean(p.isDetail)) : p.isDetail) continue;

      let dKm = null;
      if (anchorLon !== null) {
        const [pLon, pLat] = svgToLonLat(p.cx, p.cy);
        dKm = haversineKm(anchorLon, anchorLat, pLon, pLat);
        if (dKm > mmCommuteKm) continue;
      }

      if (userIntent === "buy") {
        const totalWan = (p.price * mmBuyArea) / 10000;
        if (totalWan > mmBuyBudgetWan) continue;
        const budgetRatio = totalWan / Math.max(1, mmBuyBudgetWan);
        const downWan = totalWan * calcDown;
        const mPay = Math.round(calcMonthlyPayment(p.price * mmBuyArea * (1 - calcDown), calcRate, 30));
        const yoy = Number.parseFloat(p.yoy);
        const dd = p.drawdownPct;
        let rank = mmBuyPref === "commute" && dKm !== null ? dKm : totalWan;
        let reason = `比预算低 ${Math.max(0, Math.round((1 - budgetRatio) * 100))}%`;
        if (mmBuyPref === "hold") {
          if (!Number.isFinite(yoy)) continue;
          rank = Math.abs(yoy);
          reason = `同比 ${yoy.toFixed(1)}% · 按涨跌幅绝对值从小到大`;
        } else if (mmBuyPref === "value") {
          if (!Number.isFinite(dd)) continue;
          rank = dd;
          reason = `距历史峰值 ${dd.toFixed(1)}%`;
        } else if (mmBuyPref === "commute") {
          reason = dKm === null ? "未指定起点，按总价排序" : "按区域中心直线距离排序";
        }
        candidates.push({
          place: p, rank, ratio: budgetRatio,
          dKm,
          costMain: `${mmBuyArea}㎡约 ${totalWan.toFixed(0)}万`,
          costSub: `首付${downWan.toFixed(0)}万 · 月供¥${fmt(mPay)}`,
          reason,
        });
      } else {
        const mRent = estPlaceMonthlyRent(p, rentLayout);
        if (!mRent || mRent > mmRentBudgetYuan) continue;
        const rentRatio = mRent / Math.max(1, mmRentBudgetYuan);
        const byDistance = mmRentPref === "commute" && dKm !== null;
        const nearby = mmRentPref === "comfort" && dKm !== null;
        const rank = byDistance ? dKm : nearby ? 0.5 * rentRatio + 0.5 * dKm / mmCommuteKm : mRent;
        const reason = byDistance ? "按区域中心直线距离排序" : nearby ? "租金、距离占各自上限的比例各占一半" :
          (mmRentPref === "save" ? "按估算月租从低到高排序" : "未指定起点，按月租排序");
        candidates.push({
          place: p, rank, ratio: rentRatio,
          dKm,
          costMain: `约 ¥${fmt(mRent)}/月`,
          costSub: `${RENT_LAYOUTS[rentLayout].label} · 押一付三 ¥${fmt(mRent * 4)}`,
          reason,
        });
      }
    }

    candidates.sort((a, b) => a.rank - b.rank || (a.dKm ?? 999) - (b.dKm ?? 999) || a.ratio - b.ratio);
    mmResults = {
      settings,
      anchorName: anchor ? (anchor.city === anchor.name ? anchor.name : `${anchor.city.replace(/市$/, "")}·${anchor.name}`) : "全国范围",
      items: candidates.slice(0, 6),
    };

    // Highlight on map using budget filter if buying, and focus viewport smoothly
    if (anchor) {
      const targetScale = mmCommuteKm <= 16 ? 13.5 : mmCommuteKm <= 32 ? 8.8 : 6.2;
      animateFocusContentPoint(anchor.cx, anchor.cy, targetScale);
    } else if (mmResults.items[0]) {
      const topP = mmResults.items[0].place;
      animateFocusContentPoint(topP.cx, topP.cy, 4.5);
    }

    renderMatchmakerPanel();
    if (mmResults.items.length) {
      showToast(`已为您筛选出 ${mmResults.items.length} 个符合条件的区域，点击即可查看街道与小区`);
    } else {
      showToast("当前预算或通勤半径内暂无匹配片区，建议适当放宽预算或通勤距离");
    }
  } finally {
    const btnAfter = document.getElementById("mmRunBtn");
    if (btnAfter) { btnAfter.disabled = false; btnAfter.textContent = "为我匹配合适片区"; }
  }
}

function renderMatchmakerPanel() {
  const mount = document.getElementById("matchmakerMount");
  if (!mount) return;
  if (!matchmakerOpen) {
    mount.innerHTML = "";
    return;
  }

  const downPreview = (mmBuyBudgetWan * calcDown).toFixed(0);
  const payPreview = Math.round(calcMonthlyPayment(mmBuyBudgetWan * 10000 * (1 - calcDown), calcRate, 30));
  const salaryPreview = Math.round((mmRentBudgetYuan / 0.3) / 100) * 100;

  const spotsHtml = POPULAR_WORK_SPOTS.map(s => {
    const val = s.city ? `${s.city} ${s.area}`.trim() : "";
    const act = mmWorkQuery === val;
    return '<button type="button" class="mmSpotChip' + (act ? " active" : "") + '" data-q="' + escapeHtml(val) + '">' + escapeHtml(s.label) + "</button>";
  }).join("");

  const step2Html = userIntent === "buy"
    ? '<div class="mmStep">' +
        '<div class="mmStepLabel"><span>2. 购房总预算与户型</span><b class="num">' + mmBuyBudgetWan + ' 万（首付约' + downPreview + '万 · 月供¥' + fmt(payPreview) + '）</b></div>' +
        '<input id="mmBuySlider" aria-label="购房总预算，万元" class="mmRange" type="range" min="40" max="1200" step="10" value="' + mmBuyBudgetWan + '">' +
        '<div class="mmPillRow">' +
          [[70, "70㎡ 刚需两房"], [95, "95㎡ 主流三房"], [125, "125㎡ 舒适四房"]].map(([a, lbl]) =>
            '<button type="button" class="mmOptBtn' + (mmBuyArea === a ? " active" : "") + '" data-barea="' + a + '">' + lbl + "</button>"
          ).join("") +
        "</div>" +
        '<div class="mmPillRow">' +
          [["commute", "离上班更近"], ["afford", "总价低月供轻"], ["hold", "同比波动小"], ["value", "距峰值较远"]].map(([k, lbl]) =>
            '<button type="button" class="mmOptBtn' + (mmBuyPref === k ? " active" : "") + '" data-bpref="' + k + '">' + lbl + "</button>"
          ).join("") +
        "</div>" +
      "</div>"
    : '<div class="mmStep">' +
        '<div class="mmStepLabel"><span>2. 每月房租预算与户型</span><b class="num">¥' + fmt(mmRentBudgetYuan) + '/月（占月收入 30% 时约 ¥' + fmt(salaryPreview) + '）</b></div>' +
        '<input id="mmRentSlider" aria-label="月租预算，元" class="mmRange" type="range" min="500" max="15000" step="100" value="' + mmRentBudgetYuan + '">' +
        '<div class="mmPillRow">' +
          Object.values(RENT_LAYOUTS).map(l =>
            '<button type="button" class="mmOptBtn' + (rentLayout === l.key ? " active" : "") + '" data-rlayout="' + l.key + '">' + l.label + "</button>"
          ).join("") +
        "</div>" +
        '<div class="mmPillRow">' +
          [["commute", "直线距离近"], ["save", "月租低"], ["comfort", "兼顾租金和距离"]].map(([k, lbl]) =>
            '<button type="button" class="mmOptBtn' + (mmRentPref === k ? " active" : "") + '" data-rpref="' + k + '">' + lbl + "</button>"
          ).join("") +
        "</div>" +
      "</div>";

  let resHtml = "";
  if (mmResults?.settings === matchmakerSettings()) {
    if (!mmResults.items.length) {
      resHtml = '<div class="mmEmpty">当前条件下暂未筛出合适片区，可调整预算或通勤距离。</div>';
    } else {
      resHtml =
        '<div class="mmResHead"><span>围绕「' + escapeHtml(mmResults.anchorName) + '」选出 ' + mmResults.items.length + ' 个符合条件的区域</span><small>点击看街道与小区</small></div>' +
        '<div class="mmResList">' +
        mmResults.items.map(it => {
          const p = it.place;
          const title = p.city === p.name ? p.name : `${p.city.replace(/市$/, "")} · ${p.name}`;
          const distTag = it.dKm !== null ? `直线 ${it.dKm.toFixed(1)} km` : (p.province || "");
          return '<div class="mmResCard" data-id="' + p.id + '">' +
            '<div class="mmResTop">' +
              '<div><strong>' + escapeHtml(title) + '</strong> <small>' + escapeHtml(distTag) + '</small></div>' +
              '<span class="mmScoreBadge">预算占用 ' + Math.ceil(it.ratio * 100) + '%</span>' +
            '</div>' +
            '<div class="mmResMid"><b class="num">' + escapeHtml(it.costMain) + '</b><span>' + escapeHtml(it.costSub) + '</span></div>' +
            '<div class="mmResFoot"><span>' + escapeHtml(it.reason) + '</span><span class="mmGoTxt">看小区 ›</span></div>' +
          '</div>';
        }).join("") +
        "</div>";
    }
  }

  mount.innerHTML =
    '<div class="mmBox">' +
      '<div class="mmHead">' +
        '<div><strong>3步帮我找合适片区</strong><span class="mmSub">依据所选条件排序。距离按区域中心直线计算，未考虑实际路网。</span></div>' +
        '<button type="button" class="linkBtn" id="mmCloseBtn">收起</button>' +
      '</div>' +
      '<div class="mmStep">' +
        '<div class="mmStepLabel"><span>1. 您想在哪里买房/租房？（可填上班区域）</span></div>' +
        '<div class="mmWorkRow">' +
          '<input id="mmWorkInput" aria-label="上班地点或意向区域" class="aiInput" type="text" placeholder="城市、区县或地铁站，如 深圳 南山区" value="' + escapeHtml(mmWorkQuery) + '">' +
          '<select id="mmCommuteSel" class="mmSelect" aria-label="最大通勤距离">' +
            [[8, "8km内 骑行近距"], [15, "15km内 近距"], [30, "30km内 主流"], [48, "48km内 跨城"]].map(([km, t]) => '<option value="' + km + '"' + (mmCommuteKm === km ? " selected" : "") + '>' + t + "</option>").join("") +
          "</select>" +
        "</div>" +
        '<div class="mmSpotRow">' + spotsHtml + "</div>" +
      "</div>" +
      step2Html +
      '<button type="button" class="mmSubmitBtn" id="mmRunBtn">为我匹配合适片区</button>' +
      resHtml +
    "</div>";

  document.getElementById("mmCloseBtn").onclick = () => {
    toggleMatchmaker(false);
  };
  mount.oninput = invalidateMatches;
  const wInput = document.getElementById("mmWorkInput");
  wInput.oninput = e => { mmWorkQuery = e.target.value; };
  wInput.onkeydown = e => { if (e.key === "Enter" && !e.isComposing) runPersonalMatchmaker(); };
  document.getElementById("mmCommuteSel").onchange = e => { mmCommuteKm = Number(e.target.value); };

  mount.querySelectorAll(".mmSpotChip").forEach(btn => {
    btn.onclick = () => {
      mmWorkQuery = btn.dataset.q;
      renderMatchmakerPanel();
    };
  });

  const buySlider = document.getElementById("mmBuySlider");
  if (buySlider) {
    buySlider.oninput = e => {
      mmBuyBudgetWan = Number(e.target.value);
      const dp = (mmBuyBudgetWan * calcDown).toFixed(0);
      const mp = Math.round(calcMonthlyPayment(mmBuyBudgetWan * 10000 * (1 - calcDown), calcRate, 30));
      buySlider.previousElementSibling.querySelector("b").textContent = `${mmBuyBudgetWan} 万（首付约${dp}万 · 月供¥${fmt(mp)}）`;
    };
  }
  const rentSlider = document.getElementById("mmRentSlider");
  if (rentSlider) {
    rentSlider.oninput = e => {
      mmRentBudgetYuan = Number(e.target.value);
      const sal = Math.round((mmRentBudgetYuan / 0.3) / 100) * 100;
      rentSlider.previousElementSibling.querySelector("b").textContent = `¥${fmt(mmRentBudgetYuan)}/月（占月收入 30% 时约 ¥${fmt(sal)}）`;
    };
  }

  mount.querySelectorAll("[data-barea]").forEach(b => { b.onclick = () => { mmBuyArea = Number(b.dataset.barea); renderMatchmakerPanel(); }; });
  mount.querySelectorAll("[data-bpref]").forEach(b => { b.onclick = () => { mmBuyPref = b.dataset.bpref; renderMatchmakerPanel(); }; });
  mount.querySelectorAll("[data-rlayout]").forEach(b => { b.onclick = () => { setRentLayout(b.dataset.rlayout); }; });
  mount.querySelectorAll("[data-rpref]").forEach(b => { b.onclick = () => { mmRentPref = b.dataset.rpref; renderMatchmakerPanel(); }; });

  document.getElementById("mmRunBtn").onclick = runPersonalMatchmaker;

  mount.querySelectorAll(".mmResCard").forEach(card => {
    card.onclick = () => {
      const id = card.dataset.id;
      toggleMatchmaker(false);
      locateRegion(id);
    };
  });
}

function toggleMatchmaker(forceState) {
  matchmakerOpen = typeof forceState === "boolean" ? forceState : !matchmakerOpen;
  document.getElementById("openMatchmakerBtn")?.classList.toggle("active", matchmakerOpen);
  document.getElementById("openMatchmakerBtn")?.setAttribute("aria-expanded", String(matchmakerOpen));
  renderMatchmakerPanel();
  if (matchmakerOpen) {
    document.querySelector(".sideScroll").classList.add("inspecting");
    document.querySelector(".sideScroll")?.scrollTo({ top: 0, behavior: "smooth" });
  }
}
