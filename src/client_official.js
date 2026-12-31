// NBS indices are published for city districts as a whole. Never substitute
// them for a neighbourhood's price or fill a missing month by interpolation.
let salesIndexHistory = null;
async function mountOfficialIndex(region) {
  const mount = document.getElementById("officialIndexMount");
  if (!mount) return;
  const name = cityNameFor(region).replace(/市$/, "").replace(/^大理白族自治州$/, "大理");
  if (!salesIndexHistory) {
    const data = await loadAsset("data/china_nbs.json", j => j?.schema === 1 && j.months?.length > 0 &&
      j.months.every(m => /^20\d\d-(0[1-9]|1[0-2])$/.test(m.period) &&
        /^https:\/\/www\.stats\.gov\.cn\/sj\/zxfb\/\d{6}\/t\d{8}_\d+\.html$/.test(m.url) && m.cities));
    if (data) salesIndexHistory = data.months;
  }
  if (!mount.isConnected || region.id !== activeId || !salesIndexHistory) return;
  const months = salesIndexHistory.filter(m => ["newPrice", "resale"].every(k => {
    const v = m.cities[name]?.[k];
    return Array.isArray(v) && v.length === 8 && v.every(Number.isFinite);
  }));
  if (!months.length) return;
  const delta = value => {
    const pct = Math.round((value - 100) * 10) / 10;
    const label = pct === 0 ? "持平" : (pct > 0 ? "+" : "") + pct.toFixed(1) + "%";
    return `<b class="${pct === 0 ? "" : pct > 0 ? "up" : "down"}">${label}</b>`;
  };
  const city = escapeHtml(name);
  mount.innerHTML = `<details class="officialIndex">
    <summary><span>国家统计局 · ${city}</span><span data-official-brief></span></summary>
    <div class="officialBody">
      <label>住宅销售价格指数<select aria-label="国家统计局统计月份">${months.map((m, i) =>
        `<option value="${i}" ${i === months.length-1 ? "selected" : ""}>${m.period}</option>`).join("")}</select></label>
      <div data-official-table></div>
      <p>${city}市辖区整体变化，不含县。新房采用网签数据，二手房综合调查与采价。百分比由指数减 100 得出。</p>
      <a target="_blank" rel="noopener noreferrer">国家统计局原表 ↗</a>
    </div>
  </details>`;
  const select = mount.querySelector("select");
  function render() {
    const rec = months[Number(select.value)] || months.at(-1);
    const row = rec.cities[name];
    mount.querySelector("[data-official-brief]").innerHTML = `${rec.period} 二手环比 ${delta(row.resale[0])}`;
    mount.querySelector("[data-official-table]").innerHTML = `<table aria-label="${city} ${rec.period} 住宅售价变化">
      <thead><tr><th scope="col" rowspan="2">面积</th><th scope="colgroup" colspan="2">二手住宅</th><th scope="colgroup" colspan="2">新建商品住宅</th></tr>
        <tr>${["环比","同比","环比","同比"].map(t => `<th scope="col">${t}</th>`).join("")}</tr></thead>
      <tbody>${["总体","≤90㎡","90–144㎡",">144㎡"].map((label, i) => `<tr><th scope="row">${label}</th>${
        [row.resale, row.newPrice].flatMap(v => v.slice(i*2,i*2+2)).map(v => `<td>${delta(v)}</td>`).join("")
      }</tr>`).join("")}</tbody></table>`;
    mount.querySelector("a").href = rec.url;
  }
  select.onchange = render;
  render();
}


// Link only to the fixed, validated pricing hosts. The official index below
// is a separate metric and cannot be compared directly to a price in CNY/m².
function priceReview(flag, type, period) {
  if (!flag) return "";
  if (flag.reason === "history") return type + "历史表已更新到 " + period + "，采用较新的表内数值。";
  if (flag.reason === "gap") return type + "相邻月份缺数据，价格变幅较大，暂不展示涨跌幅。";
  const reason = { rate: "公布环比与两月价格不符", jump: "月内价格变幅达到 25%", conflict: "同月报价与历史表不符" }[flag.reason];
  if (!reason) return "";
  const action = flag.period === period && flag.reason === "rate" ? "保留历史均价，暂不展示涨跌幅" :
    "采用 " + period + " 历史表数值";
  return type + " " + flag.period + " 待核实 · " + reason + "，" + action + "。";
}

function publicPriceSummary(s) {
  const unit = { hk: "港元", mo: "澳门元", tw: "新台币" }[s.key];
  const statPeriod = s.key === "mo" ? s.period.slice(0, 4) + " 年第 " + Number(s.period.slice(5)) / 3 + " 季度" :
    (s.start ? s.start + " 至 " : "") + s.period;
  const statType = s.key === "tw" ? "成交样本中位数" : s.key === "hk" && s.area === "香港三区中位数" ? "B 类价格" : "住宅均价";
  return { unit, statPeriod, statType };
}

// Keep the B-class baseline comparable between areas. Let a visitor compare
// like-sized homes in the same zone without repricing the entire map.
function hkSizeTable(s) {
  if (!s.bySize) return "";
  const size = userIntent === "rent" ? RENT_LAYOUTS[rentLayout].eqSqm : calcArea;
  const chosen = [0, 40, 70, 100, 160].findLastIndex(n => size >= n);
  const sizes = ["A · <40", "B · 40–69.9", "C · 70–99.9", "D · 100–159.9", "E · ≥160"];
  const amount = value => value == null ? "—" : fmt(Math.round(value * s.rate));
  const value = s.bySize[chosen]?.[userIntent === "rent" ? 1 : 0];
  const summary = value ? " · " + size + "㎡ 约 " +
    (userIntent === "rent" ? "¥" + fmt(Math.round(value * size * s.rate / 10) * 10) + "/月" :
      fmtWan(value * size * s.rate, 1)) : "";
  return `<details class="hkSize"><summary>按实用面积看租售${summary}</summary>
    <table aria-label="香港私人住宅分面积参考"><thead><tr><th scope="col">实用面积（㎡）</th><th scope="col">单价</th><th scope="col">月租</th></tr></thead>
    <tbody>${s.bySize.map(([cost, rent], i) => `<tr class="${i === chosen ? "sizeCurrent" : ""}">
      <th scope="row">${escapeHtml(sizes[i])}</th><td>${amount(cost)}</td><td>${amount(rent)}</td></tr>`).join("")}</tbody></table>
    <div>人民币元/㎡。高亮行按当前面积匹配，缺值或小样本留空。地图和通用预算统一按 B 类单价折算。</div>
    </details>`;
}

function leaseSourceUrl(s) {
  if (s.key === "hk") return "https://www.rvd.gov.hk/tc/publications/property_market_statistics.html";
  if (s.key === "tw") return "https://plvr.land.moi.gov.tw/DownloadOpenData";
  return /^https:\/\/www\.gov\.mo\/zh-hant\/news\/\d+\/$/.test(s.lease?.url) ? s.lease.url : "";
}

function leaseReferenceHtml(s, unit) {
  const lease = s.lease;
  if (!lease) return "";
  const desc = s.key === "tw" ? "整租单价中位数" : s.key === "hk" ? "B 类平均月租" : "住宅平均月租";
  const dates = s.key === "mo" ? lease.period.slice(0, 4) + " 年第 " + Number(lease.period.slice(5)) / 3 + " 季度" :
    (lease.start ? lease.start + " 至 " : "") + lease.period;
  const note = s.key === "tw" ? "普通住宅整套出租，不含社会住宅、车位及特殊备注。至少 12 笔才展示乡镇或县市数据。登记样本仅反映已披露的合同。" :
    s.key === "hk" ? "按 40 至不足 70 ㎡ 私人住宅的实用面积计算。" :
      "使用全澳仍生效的整套住宅租约统计，按实用面积计。各堂区共用全澳平均值。";
  const href = leaseSourceUrl(s);
  return `<details class="leaseSource"${userIntent === "rent" ? " open" : ""}>
    <summary>${escapeHtml(lease.area)} · ${desc} <b>¥${(lease.raw * lease.rate).toFixed(1)}/㎡</b></summary>
    <div>${escapeHtml(dates)} · ${lease.raw} ${unit}/㎡·月${lease.count ? " · " + fmt(lease.count) + " 笔" : ""}
      ${href ? `<a target="_blank" rel="noopener noreferrer" href="${href}">租金原页 ↗</a>` : ""}</div>
    <div>${note}按 ${lease.period} 汇率折算。分租和具体房源月租仅供估算。${lease.at ? "采集于 " + sampleDay(lease.at) + "。" : ""}</div></details>`;
}

// A local-currency series separates changes in prices from changes in rates.
// Consecutive observations only. Unknown quarters and missing months break the line.
function publishedHistory(s, unit) {
  const rows = s.history;
  if (!Array.isArray(rows) || rows.length < 2) return "";
  const hk = s.key === "hk";
  const periodName = key => hk ? key : key.slice(0, 4) + " Q" + Number(key.slice(5)) / 3;
  const when = m => Number(m.slice(0, 4)) * 12 + Number(m.slice(5));
  const from = when(rows[0][0]), to = when(rows.at(-1)[0]);
  const scope = hk ? s.area + " · B 类" : "澳门整体";
  const heading = hk ? "月度租售" : "季度租售";
  const marks = rows.some(row => row[3]);
  const place = (n, url) => {
    if (!Number.isFinite(n)) return "—";
    return !hk && /^https:\/\/www\.gov\.mo\/zh-hant\/news\/\d+\/$/.test(url) ?
      `<a href="${url}" target="_blank" rel="noopener noreferrer">${fmt(n)} ↗</a>` : fmt(n);
  };
  function mini(label, column) {
    const values = rows.filter(r => Number.isFinite(r[column]));
    if (values.length < 2 || !(to > from)) return "";
    const amounts = values.map(r => r[column]);
    const lo = Math.min(...amounts), hi = Math.max(...amounts);
    let last = -Infinity, dots = "", line = "";
    for (const row of values) {
      const time = when(row[0]);
      const x = 3 + 114 * (time - from) / (to - from);
      const y = hi === lo ? 14 : 24 - 20 * (row[column] - lo) / (hi - lo);
      line += (time - last === (hk ? 1 : 3) ? "L" : "M") + x.toFixed(1) + "," + y.toFixed(1);
      last = time;
      dots += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="1.9"${row[3] ? ' class="provisional"' : ""}/>`;
    }
    return `<div><span>${label} · ${escapeHtml(periodName(values.at(-1)[0]))}</span><b>${fmt(amounts.at(-1))}</b>
      <svg viewBox="0 0 120 28" aria-hidden="true"><path d="${line}"/>${dots}</svg>
      <small>${fmt(lo)} – ${fmt(hi)}</small></div>`;
  }
  return `<details class="publishedHistory">
    <summary>${escapeHtml(scope)} · ${heading}（${rows.length} 期）</summary>
    <div class="historyMini">${mini("售价", 1)}${mini("月租", 2)}</div>
    <div>${unit}/㎡ · 实用面积 · 两图各用本列最低和最高值。${marks ? "空心点和 * 表示临时值。" : ""}</div>
    <table aria-label="${escapeHtml(scope)}历史租售原币单价"><thead><tr><th scope="col">时期</th><th scope="col">售价</th><th scope="col">月租</th></tr></thead>
      <tbody>${rows.slice().reverse().map(([m, p, r, pending, saleUrl, rentUrl]) =>
      `<tr><th scope="row">${escapeHtml(periodName(m))}${pending ? " *" : ""}</th><td>${place(p, saleUrl)}</td><td>${place(r, rentUrl)}</td></tr>`).join("")}</tbody></table>
    <div>${hk ? "每月均按 B 类计算，暂缺月份不连线。" : "此表为全澳单季统计。点数值可打开该季公告，缺项留空。"}均价会受当期房源构成影响。</div>
  </details>`;
}

function publicSourceHtml(r) {
  const s = r.stat;
  const { unit, statPeriod, statType } = publicPriceSummary(s);
  const amt = Number(s.raw).toLocaleString("zh-CN");
  const rateUrl = "https://apidocs.hkma.gov.hk/documentation/market-data-and-statistics/monthly-statistical-bulletin/er-ir/er-eeri-periodaverage/";
  const source = s.key === "hk" ? "https://www.rvd.gov.hk/tc/publications/property_market_statistics.html" :
    s.key === "tw" ? "https://plvr.land.moi.gov.tw/DownloadOpenData" :
      /^https:\/\/www\.gov\.mo\/zh-hant\/news\/\d+\/$/.test(s.url) ? s.url : null;
  const note = s.key === "hk" ?
    "B 类私人住宅，实用面积 40–69.9㎡。月租 " + s.rent + " 港元/㎡，按同类租售均价计算毛回报。" +
      (isInherited(r) ? "该区沿用所在大片区数据。" : "香港总览取三区均价的中位数，未按成交量加权。") :
    s.key === "mo" ? "按实用面积统计，包括现货及楼花。使用所属片区或澳门整体数据，未分新房和二手房。" :
    "成交时楼龄已满一年的普通住宅，按登记表单价取中位数。仅单栋、住家用、无备注，排除单独土地或车位。" +
      (isInherited(r) ? "当地不足 " + s.minTown + " 笔或缺细分地址，沿用上级样本。" : "") +
      "汇总至 " + s.registeredThrough + " 登记的记录，最近一批于 " + s.release + " 发布。近期成交可能尚未披露。";
  const scope = s.key === "tw" ? " · " + fmt(s.count) + " 笔" : " · 实用面积";
  return `<div class="marketSource"><div><span>${escapeHtml(s.area)} · ${escapeHtml(statPeriod)}${s.provisional ? " 临时值" : ""}</span>
    ${source ? `<a href="${source}" target="_blank" rel="noopener noreferrer">原始资料 ↗</a>` : ""}</div>
    <div>${statType} <b>${amt} ${unit}/㎡</b>${scope}</div>
    ${leaseReferenceHtml(s, unit)}
    ${s.key === "hk" ? hkSizeTable(s) : ""}
    ${publishedHistory(s, unit)}
    <details><summary>统计范围与汇率</summary><div>${escapeHtml(note)}</div>
      <div>${escapeHtml(s.period)} 月均汇率折算，1 ${unit}约合 ${Number(s.rate).toFixed(5)} 元人民币。${s.key === "mo" ? "按 1 港元兑 1.03 澳门元换算。" : ""}
      <a target="_blank" rel="noopener noreferrer" href="${rateUrl}">香港金管局 ↗</a></div>
      <div>面积、币种及交易口径不同，跨地区比较需留意差异。${s.key === "mo" ?
        '<a href="https://www.dsf.gov.mo/zh-hant/tax-system/tax-selo/by-table?category=1&amp;slug=tax_selo&amp;type=month" target="_blank" rel="noopener noreferrer">另查财政局印花税申报 ↗</a>' : ""}</div></details></div>`;
}

function newOnlyHtml(r) {
  const line = '<div class="sourceFoot">该区域暂无可核实的二手房均价。</div>';
  if (!r.newPrice || !/^https:\/\/m\.fang\.com\/fangjia\/[a-z0-9]+\/$/.test(r.newUrl)) return line;
  return line + `<div class="marketSource"><div><span>${isInherited(r) ? "所属城市 · " : ""}${escapeHtml(r.newPeriod)} 新房参考</span>
    <a target="_blank" rel="noopener noreferrer" href="${r.newUrl}">房天下 ↗</a></div>
    <div class="priceHero">${fmt(r.newPrice)}<small>元/㎡</small></div><div>采集于 ${escapeHtml(r.newDate)}，仅供了解在售新盘。</div></div>`;
}

function marketSourceHtml(r) {
  if (r.stat) return publicSourceHtml(r);
  const publisher = url => /^https:\/\/fangjia\.gotohui\.com\/fjdata-\d+$/.test(url) ? "聚汇" :
    /^https:\/\/m\.fang\.com\/fangjia\/[a-z0-9]+(?:_list_\d+)?\/$/.test(url) ? "房天下" : "";
  const primary = publisher(r.marketUrl);
  const other = r.alternate;
  const altName = publisher(other?.url);
  const level = other?.city ? "全市" : "区县";
  const match = other?.matched;
  const gap = match && 100 * (other.p / match - 1);
  const comparison = match ? `<div class="matchedPrice">同月聚汇 ${fmt(match)} 元/㎡ · ${altName}${Math.abs(gap) < .05 ? "持平" : (gap > 0 ? "高 " : "低 ") + Math.abs(gap).toFixed(1) + "%"}</div>` : "";
  const single = other?.singleMatch ? '<small class="matchedPrice">参考价与当时榜单唯一的小区报价接近，均价样本量未知。仅供对照。</small>' : "";
  const extra = altName && other.p > 0 ? `<div class="otherPrice">
    <div><span>${altName} · ${escapeHtml(other.period)}</span><b>${fmt(other.p)} 元/㎡</b></div>
    <a href="${other.url}" target="_blank" rel="noopener noreferrer">对照原页 ↗</a>${comparison}${single}</div>` : "";
  if (!r.period || !primary) return extra;
  const pair = r.paired;
  const early = r.oldPeriod ? "二手数据停在 " + r.period + "，采集日不代表报价月份。" : "";
  const difference = extra && match && Math.max(other.p, match) > Math.min(other.p, match) * 1.25 ?
    "同月两家参考价相差较大，建议对照具体房源的面积、楼龄和位置。" : "";
  const review = [early, difference, priceReview(r.review, "二手", r.period), priceReview(r.newReview, "新房", r.newPeriod)]
    .filter(Boolean).map(text => `<p class="marketReview">${escapeHtml(text)}</p>`).join("");
  const alt = r.fallbackPrice ? `<div>挂牌对照 <b>${fmt(r.fallbackPrice)} 元/㎡</b> · 中国房价行情${r.fallbackDate ? " · 采集于 " + escapeHtml(r.fallbackDate) : ""}</div>` : "";
  const compare = pair ? `<div>${escapeHtml(pair[0])} 同月比较 · 二手 ${fmt(pair[1])} / 新房 ${fmt(pair[2])} 元/㎡</div>` : "";
  const open = r.priceDate?.slice(0, 7) === r.period;
  return `<div class="marketSource"><div><span>${isInherited(r) ? "所属城市" : "二手房"} · ${escapeHtml(r.period)}${open ? " 月内快照" : primary === "房天下" ? " 参考价" : " 月均价"}</span>
    <a href="${r.marketUrl}" target="_blank" rel="noopener noreferrer">${primary}原页 ↗</a></div>${extra}
    ${review}${extra || alt || compare ? `<details><summary>价格口径与来源</summary>${extra ? `<div>${altName}${level}二手参考价，采集于 ${escapeHtml(other.date)}。${match ? "差异以聚汇同月价格为基准。" : "缺少同月值，不计算差异。"}</div>` : ""}${compare}${alt}<div>各平台的样本、统计周期和更新日期不同。价格为市场参考，未核验单套成交。</div></details>` : ""}</div>`;
}
