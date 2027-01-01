// Review by outline, not by deduplicated price. Opening a group never changes
// the current sample filter, sale/rental mode, budgets, exports or bins.
const reviewToggles = {
  unpricedList: document.getElementById("unpricedToggle"),
  estimatedList: document.getElementById("parcelEstimated"),
  restList: document.getElementById("parcelRest"),
};
let reviewGroup = "";
const unpricedPanel = document.getElementById("unpricedPanel");
const unpricedList = document.getElementById("unpricedList");

function outlineEntry(c, group) {
  const h = c.market;
  const other = [];
  if (h?.partSales) other.push("分期成交 " + h.partSales.length + " 组");
  else if (h?.program || h?.usage) other.push(h?.program?.kind || h.usage.kind);
  if (heldRentalArea(h)) other.push("面积差大 · 看原价");
  else if (h?.rent || h?.layouts) other.push("有整租");
  if (h?.shared) other.push("有合租");
  if (h?.ijRents) other.push("有签约");
  if (rentMap() && c.isMatched) other.push("有售价");
  if (h?.pastTrend) other.push(h.pastTrend.month + " 历史月均");
  if (!other.length && (h?.otherNames?.length || c.directoryHint)) other.push("查相关项目");
  if (!other.length && h?.saleGuide) other.push("2021 年参考价");
  if (!other.length && (h?.guide || h?.village)) other.push(HomeMarket.guideYear(h.code) + " 年租金");
  const rank = h?.partSales ? 0 : h?.program || h?.usage ? 1 : other.length ? 2 : 3;
  const fallback = group === "estimatedList" ? (homeIsRegional(c) ? "区域参考" : "查看估算依据") :
    group === "restList" ? (rentMap() ? "未标日期" : sampleTag(c)) :
    c.noEstimate || (c.publicRef ? "独立统计" : "暂无样本");
  const detail = other.length ? other.join(" · ") : fallback;
  return { c, rank, detail };
}

function renderReviewGroup(view) {
  const list = view[reviewGroup].map(c => outlineEntry(c, reviewGroup));
  list.sort((a, b) => a.rank - b.rank || a.c.name.localeCompare(b.c.name, "zh-CN"));
  const html = list.map(({ c, detail }, i) =>
    `<button type="button" data-reference="${i}"><span>${escapeHtml(c.name)}</span><small>${escapeHtml(detail)}</small></button>`).join("");
  unpricedList.setAttribute("aria-labelledby", reviewToggles[reviewGroup].id);
  unpricedList._view = view;
  unpricedList._rows = list;
  if (unpricedList._html !== html) {
    unpricedList._html = html;
    unpricedList.innerHTML = html;
    unpricedList.scrollTop = 0;
  }
  document.getElementById("unpricedNote").textContent = {
    estimatedList: "仅有估算或上级区域价。点选地块可核对依据及其他价格记录。",
    restList: rentMap() ? "所用挂牌未标日期，不计入有日期的样本。" :
      "只有平台参考价，未收录本小区成交或逐套出售挂牌。",
    unpricedList: (rentMap() ? "暂无适用月租" : "暂无统一单价") + "。可查看分期资料、其他报价或地块信息。",
  }[reviewGroup];
}

function setReviewGroup(key) {
  reviewGroup = key;
  unpricedPanel.hidden = !key;
  for (const [group, button] of Object.entries(reviewToggles)) {
    button.setAttribute("aria-expanded", String(key === group));
  }
  if (key) renderReviewGroup(visibleParcels());
  else { unpricedList._rows = []; unpricedList._view = null; }
}
for (const [key, button] of Object.entries(reviewToggles)) {
  button.onclick = () => setReviewGroup(key === reviewGroup ? "" : key);
  button.onkeydown = event => {
    if (event.key === "Escape" && reviewGroup === key) {
      event.stopPropagation();
      setReviewGroup("");
    }
  };
}
// Resolve the current footprint by key, including after a pan or late redraw.
function bindReferenceList(node) {
  function target(e) {
    const c = node._rows?.[e.target.closest("[data-reference]")?.dataset.reference]?.c;
    return c && renderedCompoundsByKey.get(c.key);
  }
  for (const type of ["pointerover", "focusin"]) node.addEventListener(type, e => {
    setSubHoverHighlight(target(e)?.d || "", "", "parcel");
  });
  for (const type of ["pointerleave", "focusout"]) node.addEventListener(type, () => setSubHoverHighlight("", ""));
  node.onclick = e => {
    const c = target(e);
    if (!c) return;
    setSubHoverHighlight("", "");
    onTapResidentialCompound(c.key, { signed: node.id === "signedList", history: node.id === "guideList" });
  };
}
bindReferenceList(unpricedList);
unpricedPanel.addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  e.stopPropagation();
  const button = reviewToggles[reviewGroup];
  setReviewGroup("");
  button?.focus();
});

function fullSampleView() {
  return sampleMetric() && marketVisible.size && !marketOffline() && !marketFilterCount && !distanceRules.size &&
    !sampleFilterOn() && activeBin < 0 && !provFilter.value && layerPrefs.estimates && layerPrefs.regional;
}

// The price list and the footprint layer do not have the same denominator.
const parcelCheck = document.getElementById("parcelCheck");
parcelCheck.onclick = event => {
  if (!fullSampleView() || roomMap()) return;
  const lease = rentMap();
  if (lease) datedLeasesOnly = true;
  setSampleScope(lease ? "auto" : "observed", true);
  if (event.detail === 0) {
    document.querySelector(lease ? "#datedOnly" : '#sampleChoices [data-home-scope="direct"]').focus();
  }
};

function showParcelTally(view) {
  const node = document.getElementById("parcelTally");
  showGuideDirectory(view?.guideList);
  showSignedDirectory(view && rentMap() && !roomMap() ? view.signed : null);
  node.hidden = !view?.outlines;
  const evidence = document.getElementById("parcelEvidence");
  evidence.hidden = node.hidden || !view.sampledOutlines || roomMap();
  if (reviewGroup && (!view?.[reviewGroup]?.length || (reviewGroup === "restList" && evidence.hidden))) {
    setReviewGroup("");
  }
  if (node.hidden) { unpricedList._view = null; return; }
  const { outlines, sampledOutlines, checkedOutlines, unpriced } = view;
  const rate = Math.round(100 * sampledOutlines / outlines);
  const estimated = outlines - sampledOutlines - unpriced;
  const id = [sampleMetric(), outlines, sampledOutlines, checkedOutlines, unpriced].join("/");
  if (node._last !== id) {
    document.getElementById("parcelSampled").textContent = `地块样本 ${sampledOutlines}/${outlines}（${rate}%）`;
    reviewToggles.estimatedList.textContent = `估算 ${estimated}`;
    reviewToggles.unpricedList.textContent = `待核对 ${unpriced}`;
    for (const [key, button] of Object.entries(reviewToggles)) button.disabled = !view[key].length;
    if (!evidence.hidden) {
      const label = rentMap() ? "有日期的挂牌" : "成交或逐套挂牌";
      parcelCheck.textContent = `${label} ${checkedOutlines}`;
      parcelCheck.disabled = !checkedOutlines;
      parcelCheck.title = checkedOutlines ? "只看" + label + "，按小区去重显示" : "此处暂无" + label;
      parcelCheck.setAttribute("aria-label", `${parcelCheck.title}。共 ${checkedOutlines} 个地块`);
      reviewToggles.restList.textContent = (rentMap() ? "* 未标日期 " : "仅平台参考 ") + (sampledOutlines - checkedOutlines);
    }
    node._last = id;
  }
  if (!unpricedPanel.hidden && unpricedList._view !== view) renderReviewGroup(view);
}

// Official reference values are dated by publication, never mixed into
// listing statistics, estimates, rental budgets or the current map scale.
const publishedRentNotes = {
  gz: ["广州市住建局", "依据 2025 年成交情况评定，按建筑面积。"],
  zs: ["中山市住建局", "2024 年 7 月 1 日基准，按普通装修和建筑面积评估。"],
  jm: ["江门市住建局", "基准日为 2025 年 7 月 1 日。按普通装修、配有家私电器的住宅建筑面积计，含增值税及附加，不含物业管理费及其他税费。"],
};

function resaleGuideUrl(h) {
  return h?.saleGuide ? HomeMarket.saleEdition.source + "#page=" + h.saleGuide.page : "";
}

function rentalGuide(h) {
  if (!h?.guide) return null;
  const edition = HomeMarket.rentPublication(h.code);
  const labels = edition ? [h.code === "jm" ? "步梯楼" : "楼梯楼", "电梯楼", "集体住宅"] : ["多层", "高层", "低密度"];
  const rates = h.guide.values.flatMap((value, i) => value ? [{ label: labels[i], value }] : []);
  const [publisher, note] = publishedRentNotes[h.code] || ["深圳市住建局", ""];
  return {
    year: HomeMarket.guideYear(h.code), rates, summary: rates.map(t => t.label + " " + t.value).join(" · "),
    url: edition ? edition.source + "#page=" + h.guide.page : szHomeRentLink,
    publisher, note: edition ? note + "页码为 PDF 页码。" : "",
  };
}

const guideDirectory = document.getElementById("guideDirectory");
const guideSearch = document.getElementById("guideSearch");
const guideList = document.getElementById("guideList");
bindReferenceList(guideList);

function renderGuideList() {
  const entries = guideDirectory._entries;
  if (guideDirectory.hidden || !guideDirectory.open || !entries?.length) return;
  const term = guideSearch.value.trim().toLowerCase();
  const items = entries.flatMap(c => {
    const sale = guideDirectory._sale && c.market.saleGuide;
    const street = (sale || c.market.guide).street;
    if (term && !c.name.toLowerCase().includes(term) && !street.includes(term)) return [];
    if (sale) return [{ c, street, year: "2021", line: fmt(sale.value) + " 元/㎡" }];
    const g = rentalGuide(c.market);
    return [{ c, street, year: g.year, line: g.summary }];
  });
  const html = items.map(({ c, street, year, line }, i) =>
    `<button type="button" data-reference="${i}"><span>${escapeHtml(c.name)}<small>${year} · ${escapeHtml(street)}</small></span><span>${line}</span></button>`
  ).join("") || '<p>本视野内未找到匹配的历史参考。</p>';
  guideList._rows = items;
  if (guideList._html !== html) {
    guideList._html = html;
    guideList.innerHTML = html;
    guideList.scrollTop = 0;
  }
}

function showGuideDirectory(entries) {
  if (guideDirectory._entries === entries) return;
  guideDirectory._entries = entries;
  guideDirectory.hidden = !entries?.length;
  if (guideDirectory.hidden) {
    guideDirectory.open = false;
    guideSearch.value = "";
    guideList._rows = [];
    return;
  }
  const sale = sampleMetric() === "resale";
  if (guideDirectory._sale !== sale) guideSearch.value = "";
  guideDirectory._sale = sale;
  const year = sale ? "2021" : rentalGuide(entries[0].market).year;
  const label = entries.every(c => c.market.code === entries[0].market.code) ? year + " 年" : "历史";
  document.getElementById("guideHeading").textContent = label + (sale ? "二手住房参考价" : "官方参考租金") + " · " + entries.length + " 个小区";
  document.getElementById("guideHelp").textContent = sale ?
    "深圳市住建局 2021 年公布的历史参考价。按同区同名匹配，不是实际成交，未用于当前定价或估算。" :
    "每平方米月租，按住宅类型分列。仅作历史对照，不计入当前挂牌、估租或预算。";
  renderGuideList();
}
guideDirectory.ontoggle = () => {
  if (guideDirectory.open) renderGuideList();
  else guideList._rows = [];
};
guideSearch.oninput = renderGuideList;
guideDirectory.addEventListener("keydown", e => {
  if (e.key !== "Escape" || !guideDirectory.open) return;
  e.stopPropagation();
  if (guideSearch.value) {
    guideSearch.value = "";
    renderGuideList();
    guideSearch.focus();
    return;
  }
  guideDirectory.open = false;
  document.getElementById("guideHeading").focus();
});

// The agency gives a dwelling layout, but not whether a room or the whole
// unit was rented. Keep these signatures out of the map and budget math.
const signedDirectory = document.getElementById("signedDirectory");
const signedSearch = document.getElementById("signedSearch");
const signedRooms = document.getElementById("signedRooms");
const signedList = document.getElementById("signedList");
const exportSigned = document.getElementById("exportSigned");
let signedRequest = null;
bindReferenceList(signedList);

// A link may arrive before both the map and the city market file. Stop
// following it as soon as the reader starts navigating on their own.
function requestSignedList(rooms) {
  signedRequest?.cancel();
  const ctl = new AbortController();
  const cancel = () => {
    ctl.abort();
    signedRequest = null;
  };
  signedRequest = { cancel, rooms: /^[1-6]$/.test(rooms) ? rooms : "", token: navigationRequest };
  for (const type of ["pointerdown", "touchstart", "keydown", "wheel"]) {
    window.addEventListener(type, cancel, { signal: ctl.signal, capture: true, passive: true });
  }
}

function renderSignedList() {
  if (signedDirectory.hidden || !signedDirectory.open) return;
  const term = signedSearch.value.trim().toLowerCase(), rooms = Number(signedRooms.value);
  const items = [];
  for (const c of signedDirectory._entries || []) {
    if (term && !c.name.toLowerCase().includes(term) && !c.market.ijRents.some(g => g.name.toLowerCase().includes(term))) continue;
    for (const g of c.market.ijRents) {
      if (!rooms || g.rooms === rooms) items.push({ c, g });
    }
  }
  items.sort((a, b) => b.g.last.localeCompare(a.g.last) || b.g.count - a.g.count || a.g.rooms - b.g.rooms);
  const html = items.map(({ c, g }, i) =>
    `<button type="button" data-reference="${i}"><span>${escapeHtml(c.name)}<small>${g.rooms} 室 · 平均 ${g.meanArea}㎡</small></span>` +
    `<span>¥${fmt(g.value)} /月<small>${g.count} 笔 · ${g.last}</small></span></button>`
  ).join("") || "<p>视野内没有符合条件的租赁签约。</p>";
  exportSigned.disabled = !items.length;
  signedList._rows = items;
  if (signedList._html === html) return;
  signedList._html = html;
  signedList.innerHTML = html;
  signedList.scrollTop = 0;
}

function showSignedDirectory(entries) {
  if (signedRequest && (signedRequest.token !== navigationRequest || !rentMap())) signedRequest.cancel();
  if (signedDirectory._entries === entries && !signedRequest) return;
  signedDirectory._entries = entries;
  signedDirectory.hidden = !entries?.length;
  if (signedDirectory.hidden) {
    signedDirectory.open = false;
    signedSearch.value = signedRooms.value = "";
    signedList._rows = [];
    return;
  }
  document.getElementById("signedHeading").textContent = `租赁签约 · ${entries.length} 个小区 · 租法未标`;
  if (signedRequest) {
    const request = signedRequest;
    signedRooms.value = request.rooms;
    signedDirectory.open = true;
    requestAnimationFrame(() => {
      if (signedRequest !== request) return;
      if (!signedDirectory.hidden && signedDirectory.open && request.token === navigationRequest &&
          window.innerWidth <= 900 && signedDirectory.getBoundingClientRect().top > window.innerHeight * .5) {
        signedDirectory.scrollIntoView({ block: "center", behavior: "instant" });
      }
      request.cancel();
    });
  }
  renderSignedList();
}

signedSearch.oninput = signedRooms.onchange = renderSignedList;
signedDirectory.ontoggle = () => {
  if (signedDirectory.open) renderSignedList();
  else signedList._rows = [];
};
signedDirectory.addEventListener("keydown", e => {
  if (e.key !== "Escape" || !signedDirectory.open) return;
  e.stopPropagation();
  if (signedSearch.value) {
    signedSearch.value = "";
    renderSignedList();
    signedSearch.focus();
  } else {
    signedDirectory.open = false;
    document.getElementById("signedHeading").focus();
  }
});
exportSigned.onclick = () => {
  if (!signedDirectory.open || !signedList._rows?.length || marketBusy()) return;
  const header = ["城市和区县", "小区", "签约原名", "住房室数", "平均面积(㎡)", "签约月租中位数(元)", "笔数",
    "最早签约日期", "最近签约日期", "核对日", "租法", "来源", "来源列表", "住宅地块", "轮廓来源"];
  downloadCsv([header, ...signedList._rows.map(({ c, g }) => [
    c.market.sk, c.name, g.name, g.rooms, g.meanArea, g.value, g.count, g.first, g.last, g.at,
    "未区分整租与合租", "我爱我家", HomeMarket.agencyLink(c.market, g), AtlasOsm.sourceUrl(c.osmId), "© OpenStreetMap 贡献者 · ODbL 1.0",
  ])], "租赁签约-租法未标");
};
