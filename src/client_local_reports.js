// Municipal statistics supplement the dossier. A town's transactions are
// deliberately separate from the listing samples and main map colour scale.
let localReportsCache;
const localSourceLink = (href, label) =>
  `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${label} ↗</a>`;

async function mountLocalReport(region) {
  const city = cityNameFor(region);
  if (city !== "东莞市" && city !== "珠海市") return;
  const mount = document.getElementById("localReportMount");
  if (!mount) return;
  const data = localReportsCache ||= await loadAsset("data/china_local_reports.json", validLocalReports);
  if (!mount.isConnected || activeId !== region.id) return;
  if (!data) {
    const url = city === "东莞市" ? "https://zjj.dg.gov.cn/zjj/ztzl/fdckf/kcxx/index.html" :
      "https://zjj.zhuhai.gov.cn/zjj/hygl/fdcscgl/index.html";
    mount.innerHTML = '<div class="localSources">' + localSourceLink(url, "地方统计暂缺，查看住建局原页") + "</div>";
    return;
  }
  if (city === "东莞市") renderSigningReport(mount, region, data.dg);
  else renderLeaseReport(mount, region, data.zh);
}

function renderLeaseReport(mount, region, doc) {
  const area = userIntent === "rent" ? RENT_LAYOUTS[rentLayout].eqSqm : calcArea;
  const focus = Object.hasOwn(doc.rates, region.name) ? region.name : "珠海市";
  const rows = Object.entries(doc.rates).map(([k, rate]) => `<tr ${k === focus ? 'class="reportCurrent"' : ""}>
    <th scope="row">${escapeHtml(k)}</th><td>${rate.toFixed(2)}</td><td>¥${fmt(Math.round(rate * area))}</td></tr>`).join("");
  mount.innerHTML = `<details class="officialIndex localReport">
    <summary><span>珠海住建局 · ${doc.year} 年</span><span data-official-brief>${escapeHtml(focus)} ${doc.rates[focus].toFixed(2)} 元/㎡·月</span></summary>
    <div class="officialBody">
      <p>商品住宅月租 · 各区月末挂牌房源的平均租金。行政区和功能区按原表分别展示。</p>
      <table><thead><tr><th>原表范围</th><th>元/㎡·月</th><th>${area} ㎡折算月租</th></tr></thead>
      <tbody>${rows}</tbody></table>
      <p>这是年度参考，与当前房源的实际签约租金会有差异。</p>
      ${localSourceLink(doc.url, "珠海市住房和城乡建设局原表")}
    </div></details>`;
}

function renderSigningReport(mount, region, doc) {
  const months = doc.months, latest = months.at(-1);
  const name = localReportArea(region.name);
  const area = name || "东莞市";
  const titles = ["二手住宅", "新房 · 超过 4 层", "新房 · 4 层以下"];
  const options = (rows, key) => rows.map(v =>
    `<option value="${escapeHtml(v)}"${v === key ? " selected" : ""}>${escapeHtml(v)}</option>`).join("");
  const recent = [...months].reverse().map(r => r.period);
  mount.innerHTML = `<details class="officialIndex localReport">
    <summary><span>东莞住建局 · 网签</span><span data-official-brief></span></summary>
    <div class="officialBody">
      ${name ? "" : "<p>该区域没有同名网签统计，先展示东莞全市。可按原表切换镇街和园区。</p>"}
      <div class="signingFilters">
        <select aria-label="东莞网签镇街">${options(Object.keys(latest.rows), area)}</select>
        <select aria-label="东莞网签月份">${options(recent, latest.period)}</select>
      </div>
      <div class="signingResult"></div>
    </div>
  </details>`;
  const [district, month] = mount.querySelectorAll("select");
  const result = mount.querySelector(".signingResult");
  const display = value => value === null ? "—" : fmt(value);
  function update() {
    const selected = months.find(m => m.period === month.value);
    const k = district.value;
    const current = selected.rows[k];
    const [n, , price] = current[0];
    const brief = price ? "二手 " + fmt(price) + " 元/㎡" : n === 0 ? "二手 0 套" : "二手均价未公布";
    mount.querySelector("[data-official-brief]").textContent = k + " · " + selected.period + " · " + brief;
    const rows = current.map(([count, size, avg], i) => `<tr${!i ? ' class="reportCurrent"' : ""}>
      <th scope="row">${titles[i]}</th><td>${display(count)}</td><td>${size === null ? "—" : size.toFixed(2)}</td><td>${display(avg)}</td></tr>`).join("");
    const limited = selected.special.length && (selected.special.includes(k) || k === "东莞市")
      ? "当月" + selected.special.map(escapeHtml).join("、") + "含三限房。" : "";
    result.innerHTML = `<table><thead><tr><th>商品住宅</th><th>套数</th><th>万㎡</th><th>均价 元/㎡</th></tr></thead>
      <tbody>${rows}</tbody></table>
      ${signingHistory(months, k, month.value)}
      <p>新房按地面建筑层数分组。套数、面积包含部分非市场化住房，均价已剔除。${limited}合同撤销后数据可能调整。</p>
      <p>按网签月统计，房源构成会影响均价。地图仍按原参考口径着色。</p>
      <div class="reportLinks">${localSourceLink(selected.url, "住建局原页")}${localSourceLink(selected.xlsx, "原表 XLSX")}
      ${localSourceLink("https://zjj.dg.gov.cn/housePricePublic/", "查新房网签")}</div>`;
  }
  district.onchange = month.onchange = update;
  result.onclick = e => {
    const btn = e.target.closest("[data-report-month]");
    if (!btn) return;
    month.value = btn.dataset.reportMonth;
    update();
    result.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
  };
  update();
}


function signingHistory(months, name, focus) {
  const values = months.map(m => m.rows[name][0][2]);
  const max = Math.max(1, ...values);
  const bars = months.map(({ period }, i) => {
    const v = values[i];
    const label = period + (v ? " 二手均价 " + fmt(v) + " 元/㎡" : " 无二手均价");
    const height = v ? Math.max(1, Math.round(v / max * 44)) : 0;
    return `<button type="button" class="signingBar" data-report-month="${period}" aria-pressed="${period === focus}"
      aria-label="${label}" title="${label}"><i style="height:${height}px"></i>${period.slice(5)}</button>`;
  }).join("");
  if (!values.some(Boolean)) return '<p>近 12 个月没有公布二手住宅均价。</p>';
  return `<div class="signingTitle"><b>二手网签均价</b><span>近 12 个月 · 点按切换</span></div>
    <div role="group" aria-label="东莞二手住宅网签均价走势" class="signingHistory">${bars}</div>`;
}
