// Extract a monthly neighbourhood reference only. The undated headline,
// nearby projects and recommendations can have completely different prices.
const assert = require("node:assert/strict");
const { BUILTIN_CITY_CODES } = require("./cities");
const { trendCity } = require("../../src/market_math");
const { trendPrices } = require("./home-samples");

function wubaTrend(row, readPage) {
  const { code, url, at, name, district, plate, price, month } = row;
  const slug = trendCity(code);
  const city = [...BUILTIN_CITY_CODES].find(([, k]) => k === code)?.[0];
  const id = /\/xq(\d{5,12})\/fangjia\/$/.exec(url)?.[1];
  assert.ok(city && id && url === `https://mfang.58.com/${slug}/xinfang/xq${id}/fangjia/` &&
    [name, district, plate].every(v => typeof v === "string" && v.trim() && v === v.trim() &&
      !/暂无|待定|[\p{Cc}|]/u.test(v)), "58 月均价的城市、编号或板块不符");
  const text = readPage(`${code}-wuba-monthly-${id}.txt`);
  const lines = text.trim().split(/\r?\n/).map(s => s.trim().replace(/\s+/g, " ")).filter(Boolean);
  const title = lines.shift();
  assert.ok(title.startsWith(name + "房价走势，" + name) && title.endsWith("房价查询-" + city + "58同城爱房"),
    "58 月均价标题不符");
  const exact = (prefix, value) => {
    const matches = lines.filter(s => s.startsWith(prefix + " "));
    assert.deepEqual(matches, [prefix + " " + value], name + " 的" + prefix + "不符");
    return lines.indexOf(matches[0]);
  };
  const heading = name + "房价走势";
  const index = lines.indexOf(heading);
  const begin = lines.indexOf(name + "近36个月房价均价查询");
  const historical = row.historyOsm !== undefined;
  const endMarker = lines.indexOf(name + "周边小区房价走势");
  // An indexed copy may end immediately after month 36. In this case
  // require the entire series, including the last price and exact address.
  const end = endMarker < 0 && historical ? lines.length : endMarker;
  assert.ok(index > 0 && begin === index + 2 && end > begin && lines.lastIndexOf(heading) === index &&
    lines.lastIndexOf(lines[begin]) === begin && lines.includes(name) &&
    [exact("物业类型", "住宅"), exact("土地使用年限", "70年"), exact("区县", district), exact("街镇", plate)]
      .every(n => n < index), "缺少唯一的住宅月均价表或区位信息");
  const addresses = lines.slice(0, index).filter(s => s.startsWith("地址 "));
  assert.ok(addresses.length === 1 && addresses[0].startsWith(`地址 ${district}-${plate} `), "小区地址与板块不符");
  const summaryLine = lines[index + 1];
  const prefix = name + Number(String(month).slice(-2)) + "月份二手房均价 ";
  const quoted = /^(\d{3,6}(?:\.\d{1,2})?)\s*元\/㎡(?=$|[，, ])/u.exec(summaryLine.slice(prefix.length));
  assert.ok(summaryLine.startsWith(prefix) && quoted && Number(quoted[1]) === price, "月均价摘要与清单不符");

  const history = lines.slice(begin + 1, end);
  const months = [];
  for (let i = 0; i < history.length; i++) {
    const point = /^(20\d\d)年(0?[1-9]|1[0-2])月$/.exec(history[i]);
    if (!point) {
      assert.ok(/^(?:- ?)?(?:持平|暂无数据|[+-]?\d+(?:\.\d+)?%)$/.test(history[i]), "月均价表中有未知字段");
      continue;
    }
    const [, y, m] = point;
    const entry = /^(\d{3,6}(?:\.\d{1,2})?)\s*元\/㎡$/.exec(history[++i]);
    const current = Number(y) * 12 + Number(m);
    assert.ok(entry && (!months.length || months.at(-1).index + 1 === current), "缺少单价、月份重复或顺序不连续");
    months.push({ index: current, month: y + "-" + m.padStart(2, "0"), value: Number(entry[1]) });
  }
  assert.ok(months.length >= 3 && months.length <= 36 && months.at(-1).month === month &&
    months.at(-1).value === price, "月均价末期与摘要不符");
  const points = months.slice(-13).map(point => Math.round(point.value));
  const fact = { code, slug, id, district, zone: plate, name, at, month, points, summary: price, residential: true, tenure: 70 };
  if (historical) {
    assert.ok(months.length === 36 && row.address && addresses[0] === `地址 ${district}-${plate} ${row.address}`,
      "历史对照需要完整的 36 个月和准确地址");
    fact.historyOsm = row.historyOsm;
    fact.address = row.address;
  }
  assert.equal(trendPrices([fact], code, new Set(), historical).size, 1, "该项目不适用住宅参考价");
  return fact;
}

module.exports = { wubaTrend };
