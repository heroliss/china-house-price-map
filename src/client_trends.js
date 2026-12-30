// Shared calendar and chart rendering. Market series and the main map's
// multi-source snapshot can have different levels even for the same month.
function trendIsLocal(r) {
  return r.dataLevel === "city" || String(r.trendKey || "").startsWith("dist:");
}

function timelineWindow(trends) {
  // A single unusually new or stale region should not set the clock for China.
  const latest = regions.map(r => trends[r.trendKey]?.series?.at(-1)?.[0]).filter(Boolean).sort();
  return AtlasMath.monthsEndingAt(latest[Math.floor(latest.length / 2)]);
}

function historicalValue(place, series, month, column, cumulative = false) {
  const anchor = trendIsLocal(place) ? null : (column === 2 ? place.newPrice : place.price);
  return AtlasMath.trendValue(series, month, tlMonths[0], column, anchor, cumulative);
}

function timelineValueForPlace(r) {
  if (!r || !tlMonths[tlIndex]) return null;
  return historicalValue(r, trendsCache?.[r.trendKey]?.series, tlMonths[tlIndex],
    metricMode === "newPrice" ? 2 : 1, tlMode === "cumChg");
}

function trendChart(months, lines, title, comparison = false) {
  const numbers = lines.flatMap(line => line.values).filter(Number.isFinite);
  if (numbers.length < 2 || months.length < 2) return "";
  const low = Math.min(...numbers), high = Math.max(...numbers);
  const pad = Math.max((high - low) * .1, comparison ? .5 : high * .013);
  const bottom = low - pad, span = high - low + 2 * pad;
  const w = comparison ? 710 : 340, h = comparison ? 140 : 115;
  const x = i => (42 + i * (w - 64) / (months.length - 1)).toFixed(1);
  const y = value => (10 + (1 - (value - bottom) / span) * (h - 35)).toFixed(1);
  const axis = comparison ? [100] : [low, ...(low < high ? [high] : [])];
  const xticks = months.length > 4 ? [0, Math.floor((months.length - 1) / 2), months.length - 1] : [0, months.length - 1];
  const valueText = value => comparison ? String(value) : fmt(value) + " 元/㎡";
  const xAxis = xticks.map(i => `<text class="axisText" x="${x(i)}" y="${h - 5}" text-anchor="middle">${escapeHtml(months[i].slice(2))}</text>`).join("");
  const yAxis = axis.map(v => `<path d="M42 ${y(v)}H${w - 16}" stroke="var(--line-strong)" stroke-dasharray="3 3"/>
    <text class="axisText" x="37" y="${y(v)}" dominant-baseline="middle" text-anchor="end">${comparison ? v : fmtWan(v)}</text>`).join("");
  const legend = lines.map(line => `<span><i class="legendLine" style="background:${line.color}"></i>${escapeHtml(line.label)}${comparison ? " " + line.values.at(-1) : ""}</span>`).join("");
  const plots = lines.map(line => {
    const paths = [], dots = [];
    for (const [i, v] of line.values.entries()) {
      if (!Number.isFinite(v)) continue;
      paths.push((Number.isFinite(line.values[i - 1]) ? "L" : "M") + x(i) + " " + y(v));
      const tooltip = [months[i], line.label, valueText(v)].join("  ");
      dots.push(`<circle cx="${x(i)}" cy="${y(v)}" r="2.7" fill="${line.color}"><title>${escapeHtml(tooltip)}</title></circle>`);
    }
    return `<path d="${paths.join("")}" fill="none" stroke="${line.color}" stroke-width="2" ${line.dash ? 'stroke-dasharray="4 3"' : ""}/>${dots.join("")}`;
  }).join("");
  const table = `<details class="trendValues"><summary>查看逐月${comparison ? "指数" : "均价（元/㎡）"}</summary>
    <table><thead><tr><th scope="col">月份</th>${lines.map(l => `<th scope="col">${escapeHtml(l.label)}</th>`).join("")}</tr></thead><tbody>
    ${months.map((month, i) => `<tr><th scope="row">${escapeHtml(month)}</th>${lines.map(l => `<td>${Number.isFinite(l.values[i]) ? (comparison ? l.values[i] : fmt(l.values[i])) : "—"}</td>`).join("")}</tr>`).join("")}
    </tbody></table></details>`;
  return `<section class="trendBox"><div class="trendHead"><strong>${escapeHtml(title)}</strong><div class="trendLegend">${legend}</div></div>
    <svg class="trendSvg" role="img" aria-label="${escapeHtml(title)}，下方可查逐月数据" viewBox="0 0 ${w} ${h}">${xAxis}${yAxis}${plots}</svg>
    ${table}</section>`;
}

function renderTrendSvg(trend, place) {
  const series = trend?.series;
  if (!series?.length) return "";
  const months = AtlasMath.monthsEndingAt(series.at(-1)[0]).filter(m => m >= series[0][0]);
  const lines = ["二手", "新房"].map((label, i) => ({
    label, color: i ? "var(--fresh-line)" : "var(--resale-line)", dash: i === 1,
    values: months.map(m => historicalValue(place, series, m, i + 1)),
  })).filter(line => line.values.some(Number.isFinite));
  const direct = trendIsLocal(place);
  const title = direct ? "月度样本均价" : "按所属城市走势折算";
  const chart = trendChart(months, lines, title);
  const note = direct ? "月度样本和当前挂牌快照来源或统计周期可能不同。缺失月份留空。" : "缺少独立月度样本，按本区域现价和上级月度变化推算。";
  return chart ? chart + `<p class="trendNote">${note}</p>` : '<p class="trendNote">月度样本不足。</p>';
}

function renderCompareOverlaySvg(items, trends) {
  if (!trends || items.length < 2) return "";
  const available = items.filter(r => trends[r.trendKey]?.series?.some(row => row[1] > 0));
  const aligned = available.length >= 2 && AtlasMath.alignedTrends(available.map(r => trends[r.trendKey].series));
  if (!aligned) return '<p class="trendNote">共同月份不足，暂不绘制走势对比。</p>';
  const colors = ["var(--resale-line)", "var(--fresh-line)", "var(--brand)", "var(--compare-line)"];
  const lines = available.map((r, i) => ({
    label: (r.city === r.name ? r.name : r.city.replace(/市$/, "") + r.name) + (trendIsLocal(r) ? "" : "（市级）"),
    values: aligned.indices[i], color: colors[i], dash: i % 2,
  }));
  const title = "二手走势对比 · " + aligned.months[0] + " = 100";
  const note = available.length < items.length ? "仅绘制有月度样本的区域。" : "";
  return trendChart(aligned.months, lines, title, true) + `<p class="trendNote">${note}各曲线以共同首月为基准，中间缺失月份留空。</p>`;
}
