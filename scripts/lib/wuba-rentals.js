// Read the visible title, date and labelled fields from one detailed
// rental ad. Never retain the description, address or contact information.
function wubaOffer({ title, text, url, at }, code, city, host) {
  if (typeof text !== "string" || typeof title !== "string" || text.length > 160000) return null;
  const link = /^https:\/\/([a-z]+)\.58\.com\/zufang\/(\d{13,16})x\.shtml$/.exec(url);
  if (!link || link[1] !== host || !title.endsWith("整租房房源-" + city + "58同城租房网")) return null;
  if (/合租|分租|主卧|次卧|找室友|单间出租|床位|短租|民宿|日租|月租起|商住|办公|写字楼|酒店|商铺|工业|厂房|车位|仓库|宿舍|别墅|独栋|联排|叠拼|隔断|转让|租金面议/.test(title) ||
      /房源.{0,5}(?:已过期|已出租|已租出|已下架|已失效|不存在)|信息已删除|租赁方式[：:]\s*(?!整租)\S|商水商电|房屋用途[：:]\s*(?!住宅)\S/.test(text)) return null;

  // A date under the ad title is not the indexer's crawl date. Repeated
  // fields in the same detail page must all identify the same offer.
  const one = re => {
    const matches = [...text.matchAll(re)].map(m => m.slice(1));
    if (!matches.length || matches.some(m => m.some((v, k) => v !== matches[0][k]))) return [];
    return matches[0];
  };
  const [date] = one(/^[ \t]*(20\d\d-\d\d-\d\d)(?=\s*(?:\n|\.\.\.|$))/gm);
  if (!date || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date ||
      !Number.isFinite(Date.parse(at))) return null;
  const day = new Date(Date.parse(at) + 8 * 3600000).toISOString().slice(0, 10);
  if (date > day || Date.parse(day) - Date.parse(date) > 183 * 86400000) return null;
  const [price] = one(/(?:^|\s)(\d{3,6})\s*元\/月(?=\s|$)/g);
  const [count, size] = one(/房屋类型[：:]\s*([1-8])室\d厅\d卫\s*(\d{2,3}(?:\.\d{1,2})?)\s*平(?:米)?(?=\s|$)/g);
  const [name] = one(/所在小区[：:]\s*([\u3400-\u9fffA-Za-z\d()（）·.-]{3,32})\s*(?=\(在租|（在租|\n)/g);
  const [district, zone] = one(/所属区域[：:]\s*([\u3400-\u9fff]{1,10})[ \t\u00a0]+([\u3400-\u9fff\dA-Za-z·-]{1,17})(?=\s|$)/g);
  if (!name || !district || !zone || !title.endsWith("_" + district + zone + "整租房房源-" + city + "58同城租房网") ||
      !/租赁方式[：:]\s*整租(?=\s|$)/.test(text) || /办公|商住|酒店|厂房|仓库|写字楼|商铺|商场|宿舍|别墅|商用|商办/.test(name)) return null;
  const rooms = Number(count), area = Number(size), amount = Number(price);
  const layout = title.match(/([1-9])室\d厅/), sqm = title.match(/(\d+(?:\.\d+)?)\s*平(?:米|方)/);
  if ((layout && +layout[1] !== rooms) || (sqm && Math.abs(+sqm[1] - area) >= 1) ||
      !(rooms && area >= 15 && area <= 600 && amount >= 300 && amount <= 200000 &&
      amount / area >= 5 && amount / area <= 500) || (rooms === 1 && area >= 150)) return null;
  return { code, district, zone, name, id: link[2], date, at, rooms, area, amount, detail: true, whole: true };
}

module.exports = { wubaOffer };
