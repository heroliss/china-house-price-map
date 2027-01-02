// 苏州工业园区代管五个街道，县级代码分属两个区。平台的「园区」不能直接替换成某一个区。
// 只认完整项目名。缺分期、同名有冲突时，不通过简称或附近小区推断。
const SuzhouPark = (() => {
  const area = "工业园区";
  const codes = "https://www.suzhou.gov.cn/szsrmzf/rdwd/202112/e2183485d0b84e59bb41e83bdeb39eec.shtml";
  const catalog = new Map();
  function add(name, info) {
    if (catalog.has(name)) throw new Error("园区依据重复 " + name);
    catalog.set(name, Object.freeze(info));
  }
  function register(street, names, url) {
    const district = ["娄葑", "斜塘"].includes(street) ? "虎丘" : ["金鸡湖", "胜浦", "唯亭"].includes(street) ? "吴中" : "";
    if (!district) throw new Error("街道代码未经核对");
    for (const name of names.split(" ")) add(name, { district, street, url });
  }
  const gov = "https://www.sipac.gov.cn/";
  const sip2023 = gov + "szghjswyh/tzgg/202404/2fcfa7b127964ba7a76e60de2d8dc91a/files/53e45e6f9a794e1b92b6ee4da891ac73.pdf";
  const sip2022 = gov + "szghjswyh/tzgg/202304/e138a53047fe4852a3e3c486d0143f70/files/36ef732c143e4a388d5314fb5859b659.pdf";
  register("金鸡湖", "东城郡 和乔丽晶 四季新家园 师惠花苑 海尚壹品", sip2023 + "#page=5");
  register("金鸡湖", "和风雅致", gov + "szgyyq/dthg202409/202409/0983d4a9089942ef9fc931dbb7174b8e.shtml");
  register("胜浦", "澜溪苑 钟南花苑", sip2023 + "#page=4");
  register("金鸡湖", "中海花园 依顿花园 华庭苑 双湖湾花园 海悦花园一区 海悦花园五区 海悦花园六区 金湖湾花园", sip2023 + "#page=3");
  register("金鸡湖", "星海人家", gov + "szgyyq/mtjj/202506/0464f4aa07bc468f9aad39a335dcf7a4.shtml");
  register("金鸡湖", "中央景城", sip2023 + "#page=4");
  register("金鸡湖", "城邦花园 怡和花园 新加花园 新馨花园 映象花苑 湖畔天城花园 都市花园 高尔夫花园", sip2023 + "#page=6");
  register("金鸡湖", "天翔花园 澳韵花园 自由水岸花园", sip2022 + "#page=2");
  register("娄葑", "东城世纪广场 新华苑 韶山花园", sip2023 + "#page=6");
  register("金鸡湖", "加城花园 湖左岸 苏都花园 荣域花园", sip2023 + "#page=7");
  register("金鸡湖", "海悦花园七区", gov + "szgyyq/jsdt/202611/b3da37377e5d49108c9e51aa9af449c0.shtml");
  register("金鸡湖", "贵都花园", gov + "szgyyq/mtjj/202604/c12010f95e87444191e8d2cc507a7d0d.shtml");
  register("娄葑", "欧洲花园", sip2023 + "#page=4");
  register("斜塘", "星湖名轩 蝴蝶湾花园", sip2023 + "#page=3");
  register("娄葑", "荷花苑 韵动汇", sip2023 + "#page=5");
  register("斜塘", "金色尚城", sip2023 + "#page=4");
  register("金鸡湖", "馨湖园", sip2022 + "#page=3");
  register("唯亭", "启园新村", sip2023 + "#page=5");
  register("娄葑", "天骄花园 恒润后街", sip2023 + "#page=7");
  register("胜浦", "顺驰凤凰花园", sip2023 + "#page=5");
  register("唯亭", "双友新和城 金锦苑", sip2023 + "#page=2");
  register("金鸡湖", "海悦花园二区 海悦馨园", sip2022 + "#page=5");
  register("金鸡湖", "海悦花园四区", gov + "szgyyq/dthg202402/202402/ddb3885598d241ce964f65d7887f166c.shtml");
  register("娄葑", "金象城", sip2022 + "#page=6");
  register("唯亭", "维纳阳光花园南区", sip2023 + "#page=3");
  register("金鸡湖", "共耀华庭 建屋芳洲", sip2023 + "#page=1");
  register("胜浦", "海和云庭 钟南街118号", sip2023 + "#page=1");
  register("斜塘", "北极星花园", sip2023 + "#page=1");
  register("斜塘", "泊云庭", gov + "szgyyq/jsdt/202609/68d6c886e3af4166a91f2fb561b5fcff.shtml");
  register("金鸡湖", "星公元名邸 海悦花园三区", sip2023 + "#page=2");
  register("斜塘", "尊域雅苑", sip2023 + "#page=2");
  register("金鸡湖", "东湖大郡三期", gov + "szgyyq/dthg202401/202401/c0dc9bf5c80b4ace86b399c06875aa24.shtml");
  register("金鸡湖", "东湖春之韵", gov + "szghjswyh/gzdt/202406/5accd5e4c8eb4c3488a32f983e05d603.shtml");
  register("娄葑", "泾园二村", gov + "szgyyq/dthg202405/202405/4915b422ec3149abaa3ec6730ece887c.shtml");
  register("金鸡湖", "时代上城花园二区", gov + "szgyyq/dthg202406/202406/c84bf4a118c249f59a24f1407ff5a019.shtml");
  register("娄葑", "通园新村 黄天荡新村", gov + "szgyyq/dthg202405/202405/ecd2772b2ddf44f0bf6c2cbef9bb1fac.shtml");
  register("娄葑", "金益一村", gov + "szghjswyh/gzdt/202308/f9f1750152b749d797573eb3f68e7651.shtml");
  register("娄葑", "徐家浜二村", gov + "szgyyq/dthg202607/202607/28d55d9bcb834c0ba3137f72342bb416.shtml");
  register("娄葑", "新苏安新村", gov + "szghjswyh/gzdt/202309/d5fce086482e49728fd492c22680d4b7.shtml");
  register("娄葑", "苏安新村", gov + "yqrdzx/jcdtjcrddt/202505/8e603f259a7a4d78bed5a38b099ab168.shtml");
  register("娄葑", "夏园新村", gov + "szgyyq/jsdt/202610/5d119433b46146ad887ee65ff40fc75d.shtml");
  register("娄葑", "宏葑四村", gov + "szghjswyh/gzdt/202311/78f8697ed3c44513b8ddea09e8ea6cef.shtml");
  register("娄葑", "东港二村", gov + "szgyyq/jsdt/202609/3f69cfe8ef69484bb199b11b0a38290b.shtml");
  register("斜塘", "莲花新村五区", gov + "szgyyq/mtjj/202509/b5697607d9964e6db941909130db1f2f.shtml");
  register("娄葑", "群星苑五区", gov + "szgyyq/dthg202408/202408/042d14f477ed459089e1fdb8e0cfff81.shtml");
  register("娄葑", "金益二村", gov + "yqrdzx/jcdtjcrddt/202606/4698838f730140a0a0aa37943d9e515e.shtml");
  register("娄葑", "金益三村", gov + "szgyyq/dthg202505/202505/4857684d03f6479eae5fa8ed9db27324.shtml");
  register("娄葑", "金益四村", gov + "szgyyq/dthg202502/202502/4c13caf5ef12451e9fa6e81214cd6905.shtml");
  register("斜塘", "莲花新村一区", gov + "szghjswyh/gzdt/202309/975f18f46fdc4e3eaace91f061f283e9.shtml");
  register("斜塘", "莲花新村三区", gov + "szgyyq/xtjd/202609/cf125d7b5ad343c99845c7fd926bb395.shtml");
  register("娄葑", "夏家桥100号 富华苑", gov + "szgyyq/dthg202407/202407/40b4808afc344145aaf1d43acca848f1.shtml");
  register("娄葑", "怡葑庭", gov + "szgyyq/dthg202405/202405/93141f7716e34e92b472264a6fe60ebb.shtml");
  register("娄葑", "徐家浜新村", gov + "yqrdzx/jcdtjcrddt/202603/4f2a736a70474bb2b97e5df378d0f585.shtml");
  register("娄葑", "群星苑三区", gov + "szgyyq/dthg202601/202601/d008e533e7524a99aac694484497a96a.shtml");
  register("金鸡湖", "东湖大郡二期", gov + "szghjswyh/gzdt/202610/fcd53ddd2db94803b59276bb73a49b84.shtml");
  register("金鸡湖", "东湖林语", gov + "szgyyq/dthg202511/202511/dc37207bc8644fefa9c0a872f3bef8b0.shtml");
  register("胜浦", "榭雨苑", gov + "szgyyq/dthg202506/202506/15b0e38ffbcc4c3e9a814c06cc29eeae.shtml");
  register("金鸡湖", "都市花园西区", gov + "szgyyq/mtjj/202405/2f5138ed158343b4ab85006a8857bffa.shtml");
  register("金鸡湖", "枫情水岸", gov + "szgyyq/dthg202605/202605/6da815643d994e46b3b9598fcc5e4937.shtml");
  register("金鸡湖", "第五元素", gov + "szgyyq/dthg202406/202406/9246c9c46440460d90bd6ce1fdad5cc7.shtml");
  register("金鸡湖", "中天湖畔花园", gov + "szgyyq/dthg202604/202604/be4e29f6711f4f7aaee252e682bb04e8.shtml");
  register("金鸡湖", "湖畔天城", gov + "szgyyq/mtjj/202610/47b8a93727334b4ca1c7bae9fe734268.shtml");
  register("斜塘", "莲花新村八区", gov + "szgyyq/dthg202403/202403/95a19f35a1714bc1bf69d15f13f04cd0.shtml");
  register("斜塘", "莲花新村六区", gov + "szgyyq/dthg202512/202512/81f8cfe2beea46c69f9aadb484d221af.shtml");
  register("娄葑", "风华苑", gov + "szgyyq/dthg202503/202503/27b1535410a840d6949ccdce416c9eba.shtml");
  register("斜塘", "荷韵新村北区", gov + "szgyyq/dthg202407/202407/bc72b9405f9a41c28b67cf814e252c06.shtml");
  register("斜塘", "东方文荟苑", gov + "szgyyq/dthg202401/202401/ead6017529b3439ab1337b134700c82f.shtml");
  register("娄葑", "和风熙华雅苑", gov + "szgyyq/dthg202502/202502/7231a787cb5e453c9b03c1c2555c4096.shtml");
  register("胜浦", "滨江苑", gov + "szgyyq/spjiedao/202603/c60923dbd4ff43f2b55facdfbf5bcbe0.shtml");
  register("娄葑", "临芳苑三区 临芳苑四区", gov + "szgyyq/dthg202405/202405/00bac2c7ebc741f3b54321d59d60ab09.shtml");
  register("金鸡湖", "南山巴黎印象", gov + "szgyyq/jjhjd/202605/10bbbf0a001e4515bc08beffc586489d.shtml");
  register("斜塘", "淞泽家园七区", gov + "szgyyq/dthg202412/202412/dab11f7224634539830cbb7b5c85002b.shtml");
  register("斜塘", "淞泽家园八区", gov + "szgyyq/dthg202603/202603/65a744bdfb5c458380c516cd4fcd116d.shtml");
  register("金鸡湖", "东方之门", gov + "szgyyq/jsdt/202611/45ef4c4ffd024efea15a3dcf154031a0.shtml");

  // 这些原名在园区来源和地图上逐一核过。仅按唯一的那块住宅地核对所在区，不据此标注街道。
  for (const [name, district, osm] of [
    ["月亮湾3号美颂花园二期", "虎丘", 1160408319],
    ["天地源橄榄湾", "虎丘", 537935599],
    ["天域东区", "吴中", 509167593],
    ["天域西区", "吴中", 509167597],
    ["太阳星辰花园天邑", "吴中", 756892561],
    ["太阳星辰花园泊朗峰", "吴中", 756892560],
    ["太阳星辰花园湖邑", "吴中", 756892559],
    ["昂内天骄花园", "虎丘", 1189638859],
    ["玲珑湾花园六区", "吴中", 510640699],
    ["东淳苑", "虎丘", 526710239],
    ["东湖大郡一期东区", "吴中", 533135920],
    ["水云居西区", "吴中", 510511648],
    ["水墨三十度", "吴中", 556438014],
    ["荷韵新村东区", "虎丘", 537935590],
    ["荷韵新村南区", "虎丘", 537935587],
    ["葑谊新村", "虎丘", 510511686],
    ["金辉优步花园", "吴中", 954216301],
    ["都市花园东区", "吴中", 509167599],
    ["城邦花园东区", "吴中", 510511645],
    ["左岸香颂", "吴中", 753628354],
    ["敦煌新村三区", "虎丘", 538198307],
    ["敦煌新村四区", "虎丘", 538198306],
    ["泾园二村南区", "虎丘", 865853309],
    ["泾园新村南区", "虎丘", 865853310],
    ["新苏苑一区", "虎丘", 540915940],
    ["越秀·悦见云庭", "吴中", 1419393679],
    ["独墅苑西区", "虎丘", 510511690],
    ["蝴蝶湾南苑", "虎丘", 537935584],
    ["中海御湖熙岸西区", "吴中", 510511666],
    ["保利天汇", "吴中", 1169027729],
    ["兆润云顶汇", "吴中", 533135938],
    ["欧洲城", "吴中", 533927183],
    ["万科·朗拾", "吴中", 805398098],
    ["中海星湖国际", "吴中", 533135935],
  ]) add(name, { district, osm, url: "https://www.openstreetmap.org/way/" + osm });

  // 表内只处理已核过的书写差异，不省略或修改方向和分期。
  const spelling = new Map([
    ["海尚·壹品", "海尚壹品"], ["依顿·花园", "依顿花园"],
    ["万科朗拾", "万科·朗拾"], ["中海·星湖国际", "中海星湖国际"],
    ["南山·巴黎印象", "南山巴黎印象"], ["建屋·芳洲", "建屋芳洲"],
    ["东湖大郡3期", "东湖大郡三期"], ["都市花园(东区)", "都市花园东区"],
    ["淞泽家园（七区）", "淞泽家园七区"], ["淞泽家园（八区）", "淞泽家园八区"]
  ]);
  for (const [name, target] of spelling) {
    if (catalog.has(name) || !catalog.has(target)) throw new Error("园区名称缺少对应依据 " + name);
  }
  const ref = name => catalog.get(spelling.get(name) || name);
  const district = name => ref(name)?.district || area;
  // 管委会列作斜塘街道，当前区界分片却把对应的轮廓放进吴中。
  // 仅保留原名查价，不能给另一行政区内的同名轮廓赋价。
  const conflicts = new Map([["淞泽家园七区", 518848450], ["淞泽家园八区", 518848452]]);
  const conflict = name => conflicts.get(spelling.get(name) || name);
  const routes = new Set(["yuanqu", "hudong", "xietang"]);
  const trade = (code, slug) => code === "suzhou" && routes.has(slug);
  const tradeDistrict = (code, page, name) => trade(code, page.slug) ? district(name) : page.district;

  // 存量的我爱我家小区页把「园区」记作「吴中」。只有导航中属于园区的板块才改用园区归属。
  const zones = new Set("湖西CBD 湖东CBD 湖东 东环 娄葑 斜塘 双湖 东沙湖 青剑湖 车坊 独墅湖高教区 跨塘".split(" "));
  function quoteDistrict(code, record) {
    if (code === "suzhou" && (record.district === area ||
        record.district === "吴中" && zones.has(record.zone))) return district(record.name);
    return record.district;
  }
  function place(h) {
    if (h?.code !== "suzhou") return null;
    if (h.sk === "苏州|" + area) return { district: area };
    const r = ref(h.name);
    if (r && !h.ids && conflict(h.name) && h.sk === "苏州|" + r.district) return { ...r, conflict: conflict(h.name) };
    return r && h.sk === "苏州|" + r.district &&
      (!r.osm || h.ids?.length === 1 && h.ids[0] === r.osm) ? r : null;
  }
  function describe(r) {
    if (r.conflict) return "工业园区 · 斜塘街道使用虎丘区代码，同名轮廓在底图吴中区。分区待核，只保留查价。";
    if (r.district === area) return "平台标注工业园区，具体区县待核。仅供按名查价。";
    return r.street ? "工业园区 · " + r.street + "街道，地图按街道代码列入" + r.district + "区。" :
      "工业园区 · 按同名住宅地块位置列入" + r.district + "区。";
  }
  return { area, codes, ref, district, conflict, trade, tradeDistrict, quoteDistrict, place, describe };
})();
if (typeof module !== "undefined" && module.exports) module.exports = SuzhouPark;
