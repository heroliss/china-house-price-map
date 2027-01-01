// Region details, mortgage inputs and side-by-side comparisons.
async function ensureTrendsLoaded() {
  if (trendsCache) return trendsCache;
  if (trendsLoading) return trendsLoading;
  trendsLoading = loadAsset(trendsUrl, j => j?.trends && Object.keys(j.trends).length)
    .then(j => { if (j) trendsCache = j.trends; return trendsCache || {}; })
    .finally(() => { trendsLoading = null; });
  return trendsLoading;
}

async function ensureStreetPlatesLoaded() {
  if (streetPlatesCache) return streetPlatesCache;
  if (streetPlatesLoading) return streetPlatesLoading;
  streetPlatesLoading = loadAsset(streetPlatesUrl, j => j?.platesByDistrict && Object.keys(j.platesByDistrict).length)
    .then(json => {
      if (!json) return null;
      streetPlatesCache = json;
      const idx = [];
      for (const [sk, d] of Object.entries(streetPlatesCache.platesByDistrict || {})) {
        indexDistrictSlugs(sk, d);
        (d.plates || []).forEach((pl, pIdx) => {
          idx.push({
            sk,
            city: d.city,
            district: d.district,
            code: d.code,
            pIdx,
            n: pl.n,
            u: pl.u,
            p: pl.p,
            m: pl.period ? pl.m : undefined,
            period: pl.period,
            searchKey: `${d.city}${d.district}${pl.n}`.toLowerCase(),
          });
        });
      }
      plateSearchIndex = idx;
      for (const [code, shard] of cityShardCache) indexShardCommunities(code, shard);
      return streetPlatesCache;
    })
    .finally(() => { streetPlatesLoading = null; });
  return streetPlatesLoading;
}

function plateValueLabel(pl, isRent, useYld) {
  const value = isRent ? fmtRentShort(estMonthlyRentFromUnit(pl.p, useYld)) : fmtWan(pl.p);
  return '<span class="plateChipVal">' + value +
    (!pl.period ? '<small>目录参考</small>' : '') + '</span>';
}

function mountDistrictPlatesUI(r) {
  ensureStreetPlatesLoaded().then(cache => {
    if (activeId !== r.id) return;
    const mount = document.getElementById("plateMount");
    if (!mount) return;
    if (!cache) { mount.textContent = "板块数据加载失败，稍后重新选择区域可重试"; return; }

    ensureStreetPlaces();
    const isRent = typeof userIntent !== "undefined" && userIntent === "rent" && typeof estMonthlyRentFromUnit === "function";
    const useYld = effectiveRentYield(r);

    if (r.dataLevel === "city") {
      const shortCity = cityNameFor(r).replace(/市$/, "");
      const cityPlates = [];
      for (const [sk, d] of Object.entries(cache.platesByDistrict || {})) {
        if (d.city === shortCity || cityForSearch(d.city) === r) {
          (d.plates || []).forEach((pl, pIdx) => {
            cityPlates.push({ sk, city: d.city, district: d.district, pIdx, ...pl });
          });
        }
      }
      cityPlates.sort((a, b) => b.p - a.p);
      const top = cityPlates.slice(0, 10);
      if (typeof renderBuyingAdviceUI === "function") renderBuyingAdviceUI(r);
      if (!top.length) {
        mount.innerHTML = '<div id="xqMount"></div>';
        if (typeof mountPlateCommunitiesUI === "function") mountPlateCommunitiesUI(r, null);
        return;
      }
      mount.innerHTML =
        '<div class="plateBox">' +
        '<div class="plateHead"><span>全市板块参考单价前 ' + top.length + '</span><small>按单价排序 · 月份可能不同</small></div>' +
        '<div class="plateGrid">' +
        top.map((pl, i) =>
          '<button type="button" class="plateChip" data-hit-idx="' + i + '">' +
          '<span class="plateChipName">' + escapeHtml(pl.district.replace(/[区县市]$/, "") + "·" + pl.n) + '</span>' +
          plateValueLabel(pl, isRent, useYld) + '</button>'
        ).join("") +
        '</div><div id="xqMount"></div></div>';
      mount.querySelectorAll(".plateChip").forEach(btn => {
        btn.onclick = () => flyToPlateHit(top[Number(btn.dataset.hitIdx)]);
      });
      if (typeof mountPlateCommunitiesUI === "function") mountPlateCommunitiesUI(r, null);
      return;
    }

    const sk = r.sk || "";
    const dp = sk ? cache.platesByDistrict?.[sk] : null;
    const offStreets = sk ? cache.officialStreets?.[sk] : null;
    let html = "";

    if (dp?.plates?.length) {
      const calNote = isRent ? `${RENT_LAYOUTS[rentLayout].label}月租参考` : "房天下 · 板块参考价";
      let bannerHtml = "";
      if (selectedPlateInfo && selectedPlateInfo.distId === r.id) {
        const sp = selectedPlateInfo;
        const basis = sp.period ? escapeHtml(sp.period) + " 参考均价" : "目录参考 · 未注明月份";
        const diffPct = sp.period && sp.period === r.period && !r.inherited && r.price ? (((sp.p - r.price) / r.price) * 100) : null;
        if (isRent) {
          const spRent = estMonthlyRentFromUnit(sp.p, useYld);
          const diffTxt = diffPct !== null ? (diffPct >= 0 ? `较全区月租 +${diffPct.toFixed(1)}%` : `较全区月租 ${diffPct.toFixed(1)}%`) : "";
          bannerHtml =
            '<div class="plateSelectedBanner">' +
            '<strong>' + escapeHtml(sp.n) + ' 板块 · ' + RENT_LAYOUTS[rentLayout].label + '约 ¥' + fmt(spRent) + '/月</strong>' +
            '<br><span>' + [diffTxt, `押一付三约 ¥${fmt(spRent * 4)}`, `二手均价 ${fmt(sp.p)} 元/㎡`, basis].filter(Boolean).join(" · ") + '</span>' +
            '</div>';
        } else {
          const diffTxt = diffPct !== null ? (diffPct >= 0 ? `较全区均价 +${diffPct.toFixed(1)}%` : `较全区均价 ${diffPct.toFixed(1)}%`) : "";
          const totWan = ((sp.p * calcArea) / 10000).toFixed(1);
          const mp = Math.round(calcMonthlyPayment(sp.p * calcArea * (1 - calcDown), calcRate, 30));
          bannerHtml =
            '<div class="plateSelectedBanner">' +
            '<strong>' + escapeHtml(sp.n) + ' 街道/板块：' + fmt(sp.p) + ' 元/㎡</strong>' +
            (sp.period && sp.m ? ' <span style="color:var(--ink-secondary)">(' + escapeHtml(sp.m) + ')</span>' : '') +
            '<br><span>' + [diffTxt, `${calcArea}㎡约 ${totWan}万 · 月供 ¥${fmt(mp)}`, basis].filter(Boolean).join(" · ") + '</span>' +
            '</div>';
        }
        const link = boardUrl(sp.period ? sp.u : dp.du);
        if (link) bannerHtml += '<div class="metricBasis"><a href="' + link +
          '" target="_blank" rel="noopener noreferrer">房天下' + (sp.period ? "板块原页" : "区县目录") + ' ↗</a>' +
          (sp.at ? " · 采集于 " + escapeHtml(sampleDay(sp.at)) : "") + '</div>';
      }
      html +=
        '<div class="plateBox">' +
        '<div class="plateHead"><span>核心街道 / 商圈板块' + (isRent ? "月租" : "房价") + ' (' + dp.plates.length + ')</span><small>' + escapeHtml(calNote) + '</small></div>' +
        bannerHtml +
        '<div class="plateGrid">' +
        dp.plates.map((pl, idx) =>
          '<button type="button" class="plateChip' + (selectedPlateInfo && selectedPlateInfo.distId === r.id && selectedPlateInfo.n === pl.n ? " active" : "") + '" data-pidx="' + idx + '">' +
          '<span class="plateChipName">' + escapeHtml(pl.n) + '</span>' +
          plateValueLabel(pl, isRent, useYld) + '</button>'
        ).join("") +
        '</div><div id="xqMount"></div></div>';
    } else {
      html += '<div id="xqMount"></div>';
    }

    if (offStreets?.length) {
      html +=
        '<details class="calcBox"' + (!dp?.plates?.length ? " open" : "") + '>' +
        '<summary><span>下辖行政街道 / 乡镇名录（共 ' + offStreets.length + ' 个）</span><span>展开 ▾</span></summary>' +
        '<div class="streetDirList">' + offStreets.map(s => '<span class="streetTag">' + escapeHtml(s) + '</span>').join("") + '</div>' +
        '</details>';
    }

    mount.innerHTML = html;
    mount.querySelectorAll(".plateChip[data-pidx]").forEach(btn => {
      btn.onclick = () => selectStreetPlate(r.id, Number(btn.dataset.pidx), false);
    });
    if (typeof mountPlateCommunitiesUI === "function") mountPlateCommunitiesUI(r, dp);
  });
}

function calcMonthlyPayment(principal, annualRatePct, years = 30) {
  const r = annualRatePct / 100 / 12;
  const n = years * 12;
  if (!r) return principal / n;
  return (principal * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);
}

function renderEmptyDossier() {
  selected.classList.add("overview");
  const hotNames = ["北京", "上海", "广州", "深圳", "杭州", "成都"];
  const hotChips = hotNames.map(n => {
    const found = places.find(p => p.name.includes(n) || p.city.includes(n));
    return found ? '<button type="button" class="quickChip" data-pick="' + found.id + '">' + escapeHtml(n.replace(/市$/, "")) + "</button>" : "";
  }).join("");
  selected.innerHTML = '<div class="quickTitle"><strong>快速定位</strong>' +
    '<button type="button" id="parcelDemo" class="linkBtn">看深圳小区色块 <span aria-hidden="true">→</span></button></div>' +
    '<div class="quickPick">' + hotChips + '</div>';
  document.getElementById("parcelDemo").onclick = () => {
    fineModeEnabled = true;
    if (!layerPrefs.estimates) showToast("仅显示有样本的小区，可在图层中开启周边估算");
    focusLonLat(113.9238, 22.4937, 1050);
    if (window.innerWidth <= 900) mapShell.scrollIntoView({ block: "start" });
  };
  selected.querySelectorAll(".quickChip").forEach(btn => {
    btn.onclick = () => locateRegion(btn.dataset.pick);
  });
  if (typeof updateNavBreadcrumb === "function") updateNavBreadcrumb();
}

function renderDossier(r) {
  if (!r) { renderEmptyDossier(); return; }
  selected.classList.remove("overview");
  if (typeof updateNavBreadcrumb === "function") updateNavBreadcrumb();
  const isRent = typeof userIntent !== "undefined" && userIntent === "rent" && typeof estPlaceMonthlyRent === "function";
  const inCmp = compareIds.includes(r.id);
  const favOn = isFav(r);
  const momN = pctNum(r.mom);
  const yoyN = pctNum(r.yoy);
  const momCls = momN > 0 ? "pill up" : momN < 0 ? "pill down" : "pill neutral";
  const yoyCls = yoyN > 0 ? "pill up" : yoyN < 0 ? "pill down" : "pill neutral";
  const spreadPct = METRIC_CONFIGS.spread.getValue(r);
  const spreadTxt = spreadPct !== null
    ? `${r.paired[0]} 价差 ${spreadPct > 0 ? "+" : ""}${spreadPct.toFixed(1)}%`
    : "";

  const totalWan = r.price ? ((r.price * calcArea) / 10000) : 0;
  const downWan = totalWan * calcDown;
  const loanYuan = Math.max(0, r.price * calcArea * (1 - calcDown));
  const monthlyPay = r.price ? Math.round(calcMonthlyPayment(loanYuan, calcRate, 30)) : 0;
  const useYld = effectiveRentYield(r);
  const estMonthlyRent = r.price && useYld ? Math.round((r.price * calcArea * (useYld / 100)) / 12) : null;

  let rangeHtml = "";
  if (!isRent && r.peakPrice && r.troughPrice && r.peakPrice > r.troughPrice && r.price) {
    const pos = Math.max(2, Math.min(98, ((r.price - r.troughPrice) / (r.peakPrice - r.troughPrice)) * 100));
    const dd = r.drawdownPct ?? Number((((r.price - r.peakPrice) / r.peakPrice) * 100).toFixed(1));
    rangeHtml =
      '<div class="rangeBox">' +
      '<div class="rangeTop"><span>十年房价水位尺</span><strong class="down">距峰值 ' + (dd <= 0 ? dd : "+" + dd) + '%</strong></div>' +
      '<div class="rangeTrack"><span class="rangePin" style="left:' + pos.toFixed(1) + '%"></span></div>' +
      '<div class="rangeEnds"><span>低点 ' + fmt(r.troughPrice) + (r.troughDate ? " (" + r.troughDate + ")" : "") + '</span><span>峰值 ' + fmt(r.peakPrice) + (r.peakDate ? " (" + r.peakDate + ")" : "") + "</span></div>" +
      "</div>";
  }

  const crumb = [r.province, r.city !== r.province ? r.city : "", r.name !== r.city ? r.name : ""].filter(Boolean).join(" · ");
  const titleLabel = r.city === r.name ? r.name : `${r.city} ${r.name}`;

  // Compare the two monthly amounts for the same home as the headline.
  // The separate mortgage calculator keeps its own editable floor area.
  let comparisonArea = calcArea, payment = monthlyPay, rent = estMonthlyRent;
  let heroAndMetricsHtml = "";
  if (r.price && isRent) {
    const lCfg = RENT_LAYOUTS[rentLayout] || RENT_LAYOUTS.two;
    const layoutRent = estPlaceMonthlyRent(r, rentLayout) || 0;
    const unitRent = useYld ? (r.price * useYld / 1200).toFixed(1) : "—";
    const sameAreaMortgage = Math.round(calcMonthlyPayment(r.price * lCfg.eqSqm * (1 - calcDown), calcRate, 30));
    comparisonArea = lCfg.eqSqm;
    payment = sameAreaMortgage;
    rent = layoutRent;
    const safeSalary = Math.round((layoutRent / 0.3) / 100) * 100;
    const layoutBtns = Object.values(RENT_LAYOUTS).map(l =>
      '<button type="button" class="rentLayoutBtn' + (rentLayout === l.key ? " active" : "") + '" data-dlayout="' + l.key + '">' + l.label + "</button>"
    ).join("");

    heroAndMetricsHtml =
      '<div class="priceHeroRow">' +
        '<div><div class="priceHero">¥' + fmt(layoutRent) + '<small>/月 · ' + escapeHtml(lCfg.label) + '</small></div>' +
        '<div class="rentLayoutBar">' + layoutBtns + '</div></div>' +
        '<div class="deltaGroup">' +
          '<span class="pill neutral">' + escapeHtml(lCfg.desc) + '</span>' +
        "</div>" +
      "</div>" +
      '<div class="metricGrid4">' +
        '<div class="mCell"><span>单平月租参考</span><b>¥' + unitRent + ' / ㎡·月</b><em>' + (r.stat?.lease ?
          escapeHtml(r.stat.lease.area) + " · 租金统计" : "年租售比 " + (useYld ? useYld.toFixed(2) + "%" : "--")) + '</em></div>' +
        '<div class="mCell"><span>押一付三首期</span><b>约 ¥' + fmt(layoutRent * 4) + '</b><em>含1月押金+3月房租</em></div>' +
        '<div class="mCell"><span>收入情景换算</span><b>约 ¥' + fmt(safeSalary) + '/月</b><em>假设房租占月收入 30%</em></div>' +
        '<div class="mCell"><span>等效面积购房月供</span><b>¥' + fmt(sameAreaMortgage) + '/月</b><em>' + (lCfg.eqSqm + "㎡ · 月供含本金") + '</em></div>' +
      "</div>";
  } else if (r.price) {
    const ptiNote = "总价与家庭年收入之比";
    heroAndMetricsHtml =
      '<div class="priceHeroRow">' +
        '<div class="priceHero">' + fmt(r.price) + '<small>元/㎡</small></div>' +
        '<div class="deltaGroup">' +
          '<span class="' + momCls + '">环比 ' + escapeHtml(r.mom || "--%") + '</span>' +
          (r.yoy ? '<span class="' + yoyCls + '">同比 ' + escapeHtml(r.yoy) + '</span>' : '') +
          (spreadTxt ? '<span class="pill neutral">' + spreadTxt + '</span>' : '') +
        "</div>" +
      "</div>" +
      '<div class="metricGrid4">' +
        '<div class="mCell"><span>' + (r.stat ? '住宅参考' : '二手参考') + (r.period ? " · " + escapeHtml(r.period) : r.stat ? "" : "均价") + '</span><b>' + fmt(r.resalePrice || r.price) + ' 元/㎡</b><em>' + calcArea + '㎡总价约 ' + ((r.price * calcArea) / 10000).toFixed(0) + '万</em></div>' +
        '<div class="mCell"><span>新房' + (r.newPriceEstimated ? "估算" : "参考") + (r.newPeriod ? " · " + escapeHtml(r.newPeriod) : "均价") + '</span><b>'  + (r.newPrice ? fmt(r.newPrice) + " 元/㎡" : "暂无") + '</b><em>' + (r.newYoy ? "同比 " + escapeHtml(r.newYoy) : (r.newPriceEstimated ? "同城比例折算" : "在售新盘均价")) + '</em></div>' +
        '<div class="mCell"><span>年租金回报率</span><b>' + (r.rentYield ? r.rentYield.toFixed(2) + "%" : "暂无") + '</b><em>' + (estMonthlyRent ? calcArea + "㎡月租约 ¥" + fmt(estMonthlyRent) : "住宅租售比") + '</em></div>' +
        '<div class="mCell"><span>房价收入比 (90㎡)</span><b>' + (r.priceToIncome ? r.priceToIncome.toFixed(1) + " 年" : "暂无") + '</b><em>' + ptiNote + '</em></div>' +
      "</div>";
  }

  let cashBarHtml = "";
  if (r.price && rent && payment) {
    const maxM = Math.max(payment, rent, 1);
    const payPct = Math.max(12, Math.round((payment / maxM) * 100));
    const rentPct = Math.max(10, Math.round((rent / maxM) * 100));
    const mRatio = (payment / rent).toFixed(2);
    const diffMonth = payment - rent;
    cashBarHtml =
      '<div class="cashCompareBox">' +
        '<div class="cashHead"><span>月供与月租（' + comparisonArea + '㎡）</span><b>月供为月租 ' + mRatio + ' 倍' + (" · 相差 ¥" + fmt(Math.abs(diffMonth))) + '</b></div>' +
        '<div class="cashBarRow"><span>买房月供</span><div class="cashBarTrack"><div class="cashBarFill" style="width:' + payPct + '%;background:linear-gradient(90deg,#0c6e8c,#38bdf8)"></div></div><b>¥' + fmt(payment) + '/月</b></div>' +
        '<div class="cashBarRow"><span>参考月租</span><div class="cashBarTrack"><div class="cashBarFill" style="width:' + rentPct + '%;background:linear-gradient(90deg,#0c7b5e,#34d399)"></div></div><b>¥' + fmt(rent) + '/月</b></div>' +
      '</div>';
  }

  selected.innerHTML =
    '<div class="dossierNav"><button class="linkBtn dossierBack" type="button" id="backToResults">← 返回列表</button>' +
    '<button class="linkBtn" type="button" id="jumpToDetails">查看详情 ↓</button></div>' +
    '<div id="focusedCommunity" aria-live="polite"></div>' +
    '<div class="dossierHead">' +
      '<div><div class="dossierCrumb">' + escapeHtml(crumb || r.city) + '</div>' +
      '<div class="dossierTitle">' + escapeHtml(titleLabel) + ' <span class="' + levelClass(r) + '">' + levelText(r) + "</span></div></div>" +
      '<div class="dossierActions">' +
        '<button type="button" class="miniBtn' + (favOn ? " active" : "") + '" id="dossierFavBtn" title="收藏或取消收藏该区域">' + (favOn ? "已收藏" : "收藏") + "</button>" +
        '<button type="button" class="miniBtn' + (inCmp ? " active" : "") + '" id="dossierCmpBtn">' + (inCmp ? "已加对比" : "＋对比") + "</button>" +
        '<button type="button" class="miniBtn" id="dossierShareBtn" title="复制该区域定位分享链接">分享</button>' +
      "</div>" +
    "</div>" +
    (r.price ? (
      marketSourceHtml(r) + estateDossierLink(r) + heroAndMetricsHtml +
      (isInherited(r) && !r.stat ? '<div class="metricBasis">使用所属城市均价与指标，暂无独立区域样本。</div>' :
        !r.stat?.lease && !r.rentYield && estMonthlyRent ? '<div class="metricBasis">当地租售比缺失，月租按所属城市或全国城市中位数推算。</div>' : "") +
      cashBarHtml +
      rangeHtml +
      rentReportHtml(r) + localRentGuide(r) +
      '<div id="localReportMount"></div><div id="officialIndexMount"></div>' +
      '<div id="plateMount"></div>' +
      '<div id="adviceMount"></div>' +
      '<div id="trendMount"></div>' +
      '<details class="calcBox" id="paymentCalc">' +
        '<summary><span>购房首付 · 月供 · 租买比测算（' + calcArea + '㎡ 总价约 ' + totalWan.toFixed(1) + '万）</span><span>展开 ▾</span></summary>' +
        '<div class="calcControls">' +
          '<label>面积<select id="calcAreaSel">' + [60, 75, 90, 110, 130, 160].map(a => '<option value="' + a + '"' + (a === calcArea ? " selected" : "") + '>' + a + " ㎡</option>").join("") + '</select></label>' +
          '<label>首付比例<select id="calcDownSel">' + [[0.15, "15%"], [0.2, "20%"], [0.3, "30%"], [0.5, "50%"]].map(([v, t]) => '<option value="' + v + '"' + (v === calcDown ? " selected" : "") + '>' + t + "</option>").join("") + '</select></label>' +
          '<label>示例年利率<select id="calcRateSel">' + [[2.6, "2.6%"], [3.0, "3.0%"], [3.2, "3.2%"], [3.5, "3.5%"]].map(([v, t]) => '<option value="' + v + '"' + (v === calcRate ? " selected" : "") + '>' + t + "</option>").join("") + '</select></label>' +
        "</div>" +
        '<div class="calcResult">' +
          '<div class="calcVal"><span>预估首付</span><b>' + downWan.toFixed(1) + ' 万</b></div>' +
          '<div class="calcVal"><span>30年等额本息</span><b>¥' + fmt(monthlyPay) + '/月</b></div>' +
          '<div class="calcVal"><span>月供/月租比</span><b>' + (estMonthlyRent ? (monthlyPay / estMonthlyRent).toFixed(2) + "x" : "--") + '</b></div>' +
        "</div>" +
      "</details>" +
      '<div class="sourceFoot">' + escapeHtml([r.quality, r.source, r.estimateBasis, r.priceDate && "价格采集 " + r.priceDate, r.fundDate && "指标采集 " + r.fundDate].filter(Boolean).join(" · ")) +
        (r.newQuality ? "<br>新房 · " + escapeHtml(r.newQuality) : "") +
        (r.newDate && r.newDate !== r.priceDate ? " · 采集 " + escapeHtml(r.newDate) : "") + "</div>"
    ) : newOnlyHtml(r));

  document.getElementById("dossierFavBtn").onclick = () => toggleFav(r);
  document.getElementById("dossierCmpBtn").onclick = () => toggleCompare(r.id);
  bindRentGuide(r);
  document.getElementById("dossierShareBtn").onclick = () => copyShareLink(r);
  selected.querySelectorAll("[data-dlayout]").forEach(btn => {
    btn.onclick = () => { if (typeof setRentLayout === "function") setRentLayout(btn.dataset.dlayout); };
  });

  const areaSel = document.getElementById("calcAreaSel");
  if (areaSel) {
    function updatePayment(input, apply) {
      input.onchange = () => {
        apply(Number(input.value));
        renderDossier(r);
        document.getElementById("paymentCalc").open = true;
        document.getElementById(input.id)?.focus({ preventScroll: true });
        if (compareOpen) updateCompareUI();
      };
    }
    updatePayment(areaSel, v => { calcArea = v; });
    updatePayment(document.getElementById("calcDownSel"), v => { calcDown = v; });
    updatePayment(document.getElementById("calcRateSel"), v => { calcRate = v; });
  }

  renderFocusedCommunity(r);
  mountOfficialIndex(r);
  mountLocalReport(r);
  mountDistrictPlatesUI(r);
  if (typeof renderBuyingAdviceUI === "function") renderBuyingAdviceUI(r);

  if (r.trendKey) {
    ensureTrendsLoaded().then(trends => {
      if (activeId !== r.id) return;
      const mount = document.getElementById("trendMount");
      if (mount && trends[r.trendKey]) mount.innerHTML = renderTrendSvg(trends[r.trendKey], r);
    });
  }
}

function toggleCompare(id) {
  const idx = compareIds.indexOf(id);
  if (idx >= 0) {
    compareIds.splice(idx, 1);
  } else {
    if (compareIds.length >= 4) {
      showToast("对比篮最多同时对比 4 个区域");
      return;
    }
    compareIds.push(id);
    compareHomes = false;
    showToast("已加入对比篮");
  }
  updateCompareUI();
  if (activeId === id) renderDossier(placeById.get(id));
  renderRows(search.value);
}

function updateCompareUI() {
  syncSiteMarkers(true);
  const both = compareIds.length && homeComparisons.size;
  if (!both) compareHomes = !!homeComparisons.size;
  const count = compareHomes ? homeComparisons.size : compareIds.length;
  if (!count) compareOpen = false;
  const toggle = document.getElementById("toggleCompareSheet");
  const switcher = document.getElementById("compareSwitch");
  const group = compareHomes ? "小区" : "区域";
  switcher.hidden = !both;
  switcher.textContent = compareHomes ? "切到区域 " + compareIds.length : "切到小区 " + homeComparisons.size;
  document.getElementById("clearCompare").setAttribute("aria-label", "清空" + group + "对比");
  toggle.textContent = compareOpen ? "收起对比" : "展开对比";
  compareDock.classList.toggle("hasItems", count > 0);
  toggle.setAttribute("aria-expanded", String(compareOpen));
  compareCountEl.textContent = `${group}对比 ${count}/4`;
  compareSheet.classList.toggle("open", compareOpen);
  compareSheet.classList.toggle("homeMode", compareHomes);
  if (!compareOpen) { compareSheet.replaceChildren(); return; }
  if (compareHomes) { renderHomeComparison(); return; }
  const items = compareIds.map(id => placeById.get(id)).filter(Boolean);
  const overlayChart = trendsCache ? renderCompareOverlaySvg(items, trendsCache) : '<div id="cmpTrendMount"></div>';
  compareSheet.innerHTML =
    overlayChart +
    '<table class="cmpTable">' +
      '<thead><tr><th>对比维度</th>' + items.map(r => '<td class="cmpHeadCell">' + escapeHtml(r.city === r.name ? r.name : r.city + " " + r.name) + ' <button type="button" class="linkBtn cmpRm" data-id="' + r.id + '">移除</button></td>').join("") + '</tr></thead>' +
      '<tbody>' +
        '<tr><th>二手参考均价</th>' + items.map(r => "<td><b>" + (r.price ? fmt(r.price) + " 元/㎡" : "--") + "</b></td>").join("") + "</tr>" +
        '<tr><th>新房参考均价</th>' + items.map(r => "<td>" + (r.newPrice ? fmt(r.newPrice) + " 元/㎡" + (r.newPriceEstimated ? " (估)" : "") : "--") + "</td>").join("") + "</tr>" +
        '<tr><th>环比 / 同比</th>' + items.map(r => "<td>" + escapeHtml(r.mom || "--") + (r.yoy ? " / " + escapeHtml(r.yoy) : "") + "</td>").join("") + "</tr>" +
        '<tr><th>距十年峰值</th>' + items.map(r => "<td>" + (Number.isFinite(r.drawdownPct) ? r.drawdownPct + "%" : "--") + "</td>").join("") + "</tr>" +
        '<tr><th>年租金回报率</th>' + items.map(r => "<td>" + (r.rentYield ? r.rentYield.toFixed(2) + "%" : "--") + "</td>").join("") + "</tr>" +
        '<tr><th>房价收入比</th>' + items.map(r => "<td>" + (r.priceToIncome ? r.priceToIncome.toFixed(1) + " 年" : "--") + "</td>").join("") + "</tr>" +
        '<tr><th>' + calcArea + '㎡总价 / 月供</th>' + items.map(r => {
          if (!r.price) return "<td>--</td>";
          const tot = ((r.price * calcArea) / 10000).toFixed(1);
          const mp = Math.round(calcMonthlyPayment(r.price * calcArea * (1 - calcDown), calcRate, 30));
          return `<td>${tot}万 / ¥${fmt(mp)}</td>`;
        }).join("") + "</tr>" +
      "</tbody></table>" +
      `<p class="trendNote">月供按首付 ${Math.round(calcDown * 100)}%、年利率 ${calcRate}%、30 年等额本息估算。可在区域详情中调整参数。</p>`;
  compareSheet.querySelectorAll(".cmpRm").forEach(b => { b.onclick = () => toggleCompare(b.dataset.id); });
  if (!trendsCache && items.length >= 2) {
    ensureTrendsLoaded().then(tr => {
      const m = document.getElementById("cmpTrendMount");
      if (m && compareOpen) m.outerHTML = renderCompareOverlaySvg(compareIds.map(id => placeById.get(id)).filter(Boolean), tr);
    });
  }
}
