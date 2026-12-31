// Official transaction-price indices are an independent city-level series.
// They must never be used as unit prices, property values or district observations.
const { cleanHtml } = require("./sources");
const ROOT = "https://www.stats.gov.cn/sj/zxfb/";
const CITIES = ("北京 天津 石家庄 太原 呼和浩特 沈阳 大连 长春 哈尔滨 上海 南京 杭州 宁波 合肥 福州 厦门 南昌 济南 青岛 郑州 武汉 长沙 广州 深圳 南宁 海口 重庆 成都 贵阳 昆明 西安 兰州 西宁 银川 乌鲁木齐 " +
  "唐山 秦皇岛 包头 丹东 锦州 吉林 牡丹江 无锡 徐州 扬州 温州 金华 蚌埠 安庆 泉州 九江 赣州 烟台 济宁 洛阳 平顶山 宜昌 襄阳 岳阳 常德 韶关 湛江 惠州 桂林 北海 三亚 泸州 南充 遵义 大理").split(" ");
const clean = text => cleanHtml(text).replace(/(?:\s|&#12288;|&emsp;|&ensp;|\u200b)+/g, "");
const month = title => {
  const m = clean(title).match(/(20\d\d)年(1[0-2]|0?[1-9])月份?70个大中城市商品住宅销售价格变动情况/);
  return m ? m[1] + "-" + m[2].padStart(2, "0") : null;
};

function releaseDate(url) {
  const m = /^https:\/\/www\.stats\.gov\.cn\/sj\/zxfb\/(\d{6})\/t(\d{4})(\d\d)(\d\d)_\d+\.html$/.exec(url);
  if (!m || m[1] !== m[2] + m[3]) throw Error("统计局来源地址不符");
  const day = [m[2], m[3], m[4]].join("-");
  if (!Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day) throw Error("发布日期无效");
  return day;
}

function releaseLinks(html) {
  const out = new Map();
  for (const a of html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>[\s\S]{0,640}?<\/a>/gi)) {
    const period = month(a[0].match(/\btitle=["']([^"']+)["']/i)?.[1] || a[0]);
    if (!period) continue;
    let url;
    try { url = new URL(a[1], ROOT).href; releaseDate(url); } catch (_) { continue; }
    out.set(period, url);
  }
  return out;
}

function readIndex(value, kind) {
  const n = Number(value);
  if (!/^\d{2,3}(\.\d+)?$/.test(value) || !(n >= (kind === 0 ? 80 : 50) && n <= (kind === 0 ? 120 : 180))) {
    throw Error("销售价格指数无效 " + value);
  }
  return n;
}

function verifySeries(data) {
  if (data?.schema !== 1 || !data.months?.length || data.months.length > 12) throw Error("统计局快照无效");
  let prev = "";
  for (const rec of data.months) {
    const when = releaseDate(rec.url);
    if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(rec.period) || rec.period <= prev ||
        when.slice(0, 7) <= rec.period || rec.published !== when) throw Error("统计期或发布日期不一致");
    if (!rec.cities || Object.keys(rec.cities).length !== 70) throw Error("统计局样本缺少城市");
    for (const city of CITIES) {
      const row = rec.cities[city];
      if (!row || !["newPrice", "resale"].every(k => Array.isArray(row[k]) && row[k].length === 8 &&
        row[k].every((v, i) => typeof v === "number" && readIndex(String(v), i % 2) === v))) throw Error(city + " 住宅分组不完整");
    }
    prev = rec.period;
  }
  return prev;
}

function parseRelease(html, period, url) {
  if (month(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]) !== period) throw Error("发布标题与预期月份不符");
  const rec = { period, published: releaseDate(url), url,
    cities: Object.fromEntries(CITIES.map(name => [name, { newPrice: [], resale: [] }])) };
  const tables = [...html.matchAll(/<table\b[^>]*>[\s\S]*?<\/table>/ig)];
  const series = ["newPrice", "resale", "newPrice", "newPrice", "resale", "resale"];
  const date = period.slice(0, 4) + "年" + Number(period.slice(5)) + "月";
  for (const [i, prop] of series.entries()) {
    const match = tables[i];
    if (!match) throw Error("缺少分类指数表");
    const caption = clean(html.slice(Math.max(0, match.index - 1900), match.index));
    const kind = prop === "newPrice" ? "新建商品住宅" : "二手住宅";
    const bySize = i >= 2;
    if (!caption.includes(date + "70个大中城市" + kind + "销售价格" + (bySize ? "分类" : "") + "指数")) {
      throw Error("分类或统计期不符 " + i);
    }
    const rows = [...match[0].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(tr =>
      [...tr[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(td => clean(td[1])));
    const head = rows.splice(0, bySize ? 3 : 2).flat().join("").replace(/²/g, "2");
    if (!head.includes("城市") || !head.includes("环比同比") || !head.includes("上月=100上年同月=100") ||
        (bySize && !/90m2及以下90[-—～~]144m2144m2以上/.test(head))) throw Error("统计表列头发生变化 " + head.slice(0, 80));
    const units = bySize ? 3 : 2;
    for (const cells of rows) {
      if (!cells.some(Boolean)) continue;
      const stride = (cells.length - (bySize ? 1 : 0)) / units;
      if (bySize ? ![2, 3].includes(stride) : ![3, 4].includes(stride)) throw Error("统计表列数发生变化");
      for (let j = 0; j < units; j++) {
        const offset = j * stride;
        const name = cells[bySize ? 0 : offset];
        const target = rec.cities[name]?.[prop];
        if (!target || target.length !== (bySize ? 2 + j * 2 : 0)) throw Error("城市重复或缺失 " + name);
        target.push(readIndex(cells[offset + 1], 0), readIndex(cells[offset + 2], 1));
      }
    }
  }
  verifySeries({ schema: 1, months: [rec] });
  return rec;
}
module.exports = { ROOT, CITIES, parseRelease, releaseLinks, verifySeries };
