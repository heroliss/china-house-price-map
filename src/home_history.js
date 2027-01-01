// Closed official editions. These rows have no map identifiers, no
// coordinates and no path back into the estimation or comparison models.
const HomeHistory = ((market, zones) => {
  const sz = "深圳", publisher = "深圳市住建局";
  const szRent = "https://zjj.sz.gov.cn/fwzljgcx/vue/main";
  const szNotice = "https://zjj.sz.gov.cn/xxgk/tzgg/content/post_10199761.html";
  const rentUnit = "元/㎡·月";
  const guide = (code, city, count) => {
    const { source, year } = market.rentPublication(code);
    return { code, city, count, source, year, publisher: city + "市住建局", pdf: true,
      title: "住宅参考租金", columns: [code === "jm" ? "步梯楼" : "楼梯楼", "电梯楼", "集体住宅"], unit: rentUnit };
  };
  const editions = Object.freeze({
    "sz-rent-2022": { code: "sz", city: sz, year: 2022, count: 4089, title: "小区参考租金", publisher,
      columns: ["多层", "高层", "低密度"], unit: rentUnit, source: szRent + "?page=2", notice: szNotice },
    "sz-village-2022": { code: "sz", city: sz, year: 2022, count: 2042, title: "城中村参考月租", publisher,
      columns: ["单间", "一房一厅", "两房", "三房及以上"], unit: "元/月", source: szRent + "/village?page=2",
      notice: szNotice, village: true },
    "sz-sale-2021": { code: "sz", city: sz, year: 2021, count: 3595, title: "二手住房参考价", publisher,
      columns: ["二手住房"], unit: "元/㎡", source: market.saleEdition.source, notice: market.saleEdition.notice,
      pdf: true, sale: true },
    "gz-rent-2025": guide("gz", "广州", 2413),
    "jm-rent-2025": guide("jm", "江门", 731),
    "zs-rent-2024": guide("zs", "中山", 1232),
  });
  const edition = key => Object.hasOwn(editions, key) ? editions[key] : null;
  const nameOk = s => typeof s === "string" && !!s && s.trim() === s && s.length <= 64 &&
    !/[\p{C}<>|;：￥]|^\s*[=+\-@]|[0-9]{8,}/u.test(s);
  function validate(data, key) {
    const spec = edition(key);
    if (!spec || data?.key !== key || data.schema !== 1 || Object.keys(data).length !== 3 ||
        !Array.isArray(data.rows) || data.rows.length !== spec.count) return false;
    const seen = new Set();
    let prior = 0;
    return data.rows.every((row, i) => {
      if (!Array.isArray(row) || row.length !== 5 + spec.columns.length) return false;
      // number is the printed serial for the sale guide only.
      const [district, street, name, page, number, ...values] = row;
      if (![district, street, name].every(nameOk) || !Number.isSafeInteger(page) || page <= 0 || page < prior ||
          !values.some(Boolean) || !values.every(v => v === null || Number.isSafeInteger(v) && v > 0)) return false;
      prior = page;
      const label = [district, street, name, ...values].join("|");
      if (seen.has(label)) return false;
      seen.add(label);
      if (spec.sale) return number === i + 1 &&
        market.validSaleGuide({ street, page, number, value: values[0] }, spec.code, district);
      if (number !== null) return false;
      if (spec.code === "sz") {
        const area = district === "大鹏新区" ? "大鹏区" : district + "区";
        if (!Object.hasOwn(zones, area) || !street.endsWith("街道") ||
            !zones[area].split(" ").includes(street.slice(0, -2))) return false;
        if (spec.village) return page <= 205 && values.every(v => v > 0 && v <= 50000);
      }
      return market.validGuide({ page, street, values }, spec.code, district);
    });
  }
  return { editions, edition, validate };
})(typeof module !== "undefined" && module.exports ? module.require("./market_math") : HomeMarket,
  typeof module !== "undefined" && module.exports ? module.require("./municipal_math").szRentalZones : szRentalZones);

if (typeof module !== "undefined" && module.exports) module.exports = HomeHistory;
