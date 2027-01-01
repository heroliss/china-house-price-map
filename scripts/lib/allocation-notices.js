// Additional projects or portions of a project named in allocation notices.
// These rates never enter the market importer, comparables or map colours.
const assert = require("node:assert/strict");
const { day } = require("../../src/market_math");
const texts = v => typeof v === "string" && v.trim() === v && v.length > 0 && v.length <= 260;
const money = v => Number.isFinite(v) && v > 0 && v <= 500 && Math.round(v * 100) / 100 === v;
const publishers = new Map([
  ["南山区住建局", "www.szns.gov.cn"],
  ["深圳市前海管理局", "qh.sz.gov.cn"],
  ["深圳市政府 · 宝安区", "www.sz.gov.cn"],
]);

function allocationNotices(input = require("./allocation-notices.json"), homes = require("../../data/home-markets/sz.json").homes) {
  const keys = new Set(homes.filter(h => h.program || h.village || h.usage).map(h => h.sk + "|" + h.name));
  return input.flatMap(({ date, agency, url, kind, terms, rows }) => {
    assert.ok(day(date) && texts(terms) && publishers.has(agency) && ["定向配租", "保障性租赁"].includes(kind), "公告信息不全");
    assert.ok(texts(url) && url.startsWith("https://" + publishers.get(agency) + "/") &&
      /^https:\/\/[a-z.]+\/[\w/]+\/post_\d{6,9}\.html$/.test(url), "公告来源与发布单位不符");
    assert.ok(Array.isArray(rows) && rows.length > 0, "公告没有项目");
    return rows.map(entry => {
      const [district, name, rate, fee, note] = entry;
      const sk = "深圳|" + district, key = sk + "|" + name;
      assert.ok(entry.length === 5 && ["南山", "宝安"].includes(district) && texts(name) &&
        name.length <= 56 && !name.includes("|") && texts(note) && !keys.has(key), "项目名不明或与已核对项目冲突 " + name);
      assert.ok(money(rate) && (fee === null || money(fee)), "配租费用不正确 " + name);
      keys.add(key);
      return { sk, name, program: { date, kind, url, note: terms + note }, allocation: { agency, rate, fee } };
    });
  });
}

module.exports = { allocationNotices };
