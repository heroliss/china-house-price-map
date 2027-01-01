// The edition and the page anchors belong together. Never treat an annual
// reference as a current listing or apply a street observation to a home.
const guangzhouRentSource = "https://zfcj.gz.gov.cn/attachment/7/7994/7994412/10744919.pdf";
function localHousingLinks(r) {
  const city = cityNameFor(r).replace(/市$/, "");
  const links = {
    北京: [["市住建委 · 2024 年整租统计说明", "https://zjw.beijing.gov.cn/bjjs/zwgk46/ywtz/qt72/743957363/index.shtml"]],
    上海: [["市住房租赁公共服务平台 · 查小区整租", "https://zfzl.fgj.sh.gov.cn/assess/assess.html"]],
    东莞: [["市住建局 · 莞租一键查（微信小程序指引）", "https://zjj.dg.gov.cn/gkmlpt/content/4/4523/post_4523404.html"]],
    深圳: [["市住建局 · 查具体楼盘（2022 年版）", "https://zjj.sz.gov.cn/fwzljgcx/vue/main?page=2"],
      ["市住建局 · 成交量", "https://zjj.sz.gov.cn/xxgk/ztzl/pubdata/index.html"]],
    广州: [["市住建局 · 2025 年住宅租金表", guangzhouRentSource + "#page=" + (r.rentGuide?.first || 5)],
      ["市住建局 · 房屋交易", "https://zfcj.gz.gov.cn/xysj/fwxx/mindex.html"]],
  };
  const source = Object.hasOwn(links, city) ? links[city] : [];
  const key = Object.keys(HomeHistory.editions).find(k => {
    const spec = HomeHistory.edition(k);
    return spec.city === city && !spec.sale && !spec.village;
  });
  if (!source.length && !key) return "";
  const district = r.name === city || r.name === city + "市" ? "" : r.name;
  const bookButton = key ? `<button type="button" class="linkBtn" aria-haspopup="dialog"
    data-history-local="${key}" data-district="${escapeHtml(district || "")}">查楼盘 · ${HomeHistory.edition(key).year} 年历史表</button>` : "";
  return `<div class="localSources">${bookButton}${source.map(([title, url]) =>
    `<a target="_blank" rel="noopener noreferrer" href="${url}">${title} ↗</a>`).join("")}</div>`;
}

function rentReferenceHtml(row) {
  if (!row) return "";
  const [page, name, ...values] = row;
  if (!Number.isInteger(page) || page < 7 || page > 75 || values.length !== 3) return "";
  const area = userIntent === "rent" ? RENT_LAYOUTS[rentLayout].eqSqm : calcArea;
  const units = ["楼梯楼", "电梯楼", "集体住宅"];
  const rows = values.flatMap((n, i) => n > 0 && n <= 300 ?
    [`<div><span>${units[i]}</span><b>${Number(n)} 元/㎡</b><span>${area}㎡ 约 ¥${fmt(n * area)}/月</span></div>`] : []);
  if (!rows.length) return "";
  return `<section class="rentQuote" aria-label="住建局年度租金参考">
    <div><strong>${escapeHtml(name)} · 2025 年参考月租</strong><a target="_blank" rel="noopener noreferrer"
      href="${guangzhouRentSource}#page=${page}">原表第 ${page - 6} 页 ↗</a></div>${rows.join("")}
    <small>广州同区同名住宅，按建筑面积和普通装修空房折算，不含税、物业及水电。请核对楼栋，表内为历史参考。</small></section>`;
}

function localRentGuide(r) {
  const guide = r.rentGuide;
  const links = localHousingLinks(r);
  if (cityNameFor(r) === "深圳市") return `<details id="szGuide" class="rentLookup">
    <summary>深圳 · 2022 年历史参考租金</summary>
    <div id="szGuideBody" aria-live="polite"></div>
    <small>按当年建筑面积及含税单价折算。未列表示原表缺值。大鹏新区单列，不含深汕合作区。仅供回看，不参与当前估租和筛选。</small>
    <div class="localSources"><a href="https://zjj.sz.gov.cn/fwzljgcx/vue/index" target="_blank" rel="noopener noreferrer">原始分区地图 ↗</a>
      <a href="https://zjj.sz.gov.cn/gkmlpt/content/10/10199/post_10199753.html" target="_blank" rel="noopener noreferrer">2022 年发布通知 ↗</a></div>
  </details>${links}`;
  if (!guide?.matches?.length) return links;
  return `<details class="rentLookup">
    <summary>查${escapeHtml(r.name)}住宅参考租金 · ${guide.matches.length} 个同名楼盘</summary>
    <select id="guideHome" aria-label="本区租金参考楼盘"><option value="">请选择小区 · 2025 年</option>
      ${guide.matches.map(([page, name], i) => ({ page, name, i })).sort((a, b) => a.name.localeCompare(b.name, "zh-CN"))
        .map(t => `<option value="${t.i}">${escapeHtml(t.name)}</option>`).join("")}</select>
    <div id="guideQuote" aria-live="polite"></div>
    <small>仅列出已在地图或平台榜单中核对名称的楼盘。其余可查住建局原表。</small>
  </details>${links}`;
}

let szGuideCache;
async function openSzRentGuide(region, details) {
  if (!details.open || details.querySelector("select")) return;
  const body = details.querySelector("#szGuideBody");
  body.textContent = "正在读取历史表…";
  const data = szGuideCache ||= await loadAsset("data/shenzhen_rents_2022.json", validShenzhenRents);
  if (!body.isConnected || activeId !== region.id) return;
  if (!data) { body.textContent = "历史表暂时无法加载，请查看原始分区地图。"; return; }
  const options = [];
  const groups = Object.entries(data.areas).map(([zone, item]) => {
    const label = zone === "大鹏区" ? "大鹏新区" : zone;
    const add = (name, rates, selected) => {
      const idx = options.push({ name, rates }) - 1;
      return `<option value="${idx}"${selected ? " selected" : ""}>${escapeHtml(name)}</option>`;
    };
    return `<optgroup label="${label}">${add(label + " · 分区参考", item.rates, region.name === zone)}
      ${Object.entries(item.streets).map(([name, v]) => add(label + " · " + name, v, false)).join("")}</optgroup>`;
  });
  body.innerHTML = `<select aria-label="深圳历史租金范围"><option value="">请选择分区或街道</option>${groups.join("")}</select>
    <div class="szQuote"></div>`;
  const select = body.querySelector("select");
  select.onchange = () => {
    const slot = body.querySelector(".szQuote");
    const area = userIntent === "rent" ? RENT_LAYOUTS[rentLayout].eqSqm : calcArea;
    if (!select.value) { slot.replaceChildren(); return; }
    const { name, rates } = options[Number(select.value)];
    const rows = ["商品住房", "商务公寓", "统建楼"].map((type, i) => {
      const n = rates[i];
      return `<div><span>${type}</span>${n ? `<b>${n} 元/㎡</b><span>约 ¥${fmt(n * area)}/月</span>` : "<span>未列</span>"}</div>`;
    });
    slot.innerHTML = `<div class="rentQuote"><div><strong>${escapeHtml(name)}</strong><span>2022 年 · ${area}㎡</span></div>${rows.join("")}</div>`;
  };
  select.onchange();
}

function bindRentGuide(r) {
  const details = document.getElementById("szGuide");
  if (details) details.ontoggle = () => openSzRentGuide(r, details);
  const select = document.getElementById("guideHome");
  if (select) select.onchange = () => {
    if (activeId !== r.id) return;
    const row = select.value === "" ? null : r.rentGuide.matches[Number(select.value)];
    document.getElementById("guideQuote").innerHTML = rentReferenceHtml(row);
  };
}

// A published monthly average is an independent comparison. Keep it outside
// market evidence, price selection, filters, and rent affordability checks.
function rentReportHtml(r, compact = false) {
  const ref = rentReportFor(monthlyRentReports, r);
  if (!ref || (compact && (!rentMap() || rentLayout === "room" || !ref.cityUnit))) return "";
  const area = userIntent === "rent" ? RENT_LAYOUTS[rentLayout].eqSqm : calcArea;
  const head = `<strong>${escapeHtml(ref.label)}住宅均租</strong>`;
  const unit = `<b>¥${ref.value} /㎡·月</b>`;
  const source = `<a target="_blank" rel="noopener noreferrer" href="${ref.url}">${monthlyRentReports.source} · ${ref.period} ↗</a>`;
  if (compact) return `<div class="rentBenchmark"><div>${head}${unit}</div>
    <div>${source}<span>区域均值 · 非小区样本</span></div></div>`;
  const compare = ref.cityUnit ? `<span>全市 ¥${ref.cityUnit} /㎡·月</span>` : "";
  const total = area > 0 && !(userIntent === "rent" && rentLayout === "room")
    ? `${area}㎡ 约 ¥${fmt(Math.round(ref.value * area))}/月。` : "";
  return `<section class="rentQuote" aria-label="区域住宅租金月报">
    <div>${head}${source}</div><div>${unit}${compare}</div>
    <small>${total}月报按住宅面积统计，未区分户型。${districtRentAnchor(monthlyRentReports, r) ? "缺少本小区整租时，可辅助校准估租。" : "仅供区域对照。"}</small></section>`;
}

const reportColumns = ["区域租金对照范围", "住宅平均月租(元/㎡)", "租金对照统计月", "对照来源", "对照月报链接", "对照月报核对日"];
function rentReportFields(r) {
  const ref = rentReportFor(monthlyRentReports, r);
  return ref ? [ref.label, ref.value, ref.period, monthlyRentReports.source, ref.url, ref.checked] :
    Array(reportColumns.length).fill("");
}
