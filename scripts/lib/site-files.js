const fs = require("node:fs");
const path = require("node:path");
const { PREWARM_CITIES, BUILTIN_CITY_CODES } = require("./cities");
const { PROVINCES } = require("../../src/china_map_shared");

const ROOT = path.resolve(__dirname, "../..");
const redirects = new Map([
  ["gba", "大湾区"], ["jingjinji", "京津冀"], ["yangtze-delta", "长三角"],
  ["chengyu", "成渝地区"], ["middle-yangtze", "长江中游"], ["west-coast", "海峡西岸"],
  ["shandong-peninsula", "山东半岛"],
]);

// Shared allowlist for local HTTP and GitHub Pages. Never publish personal caches or the checkout.
function siteFiles() {
  const osm = [];
  const manifest = path.join(ROOT, "data/osm/index.json");
  if (!fs.existsSync(manifest)) throw new Error("缺少地块索引 data/osm/index.json");
  const index = JSON.parse(fs.readFileSync(manifest, "utf8"));
  if (index.schema !== 1 || !Array.isArray(index.tiles) || !Number.isSafeInteger(index.nameGroups)
      || index.nameGroups <= 0 || index.nameGroups > 256) throw new Error("OSM 索引不兼容");
  osm.push("data/osm/index.json", "data/osm/places.json", "data/osm/LICENSE.md");
  for (let i = 0; i < index.tiles.length; ++i) osm.push("data/osm/tile-" + i + ".json");
  for (let i = 0; i < index.nameGroups; ++i) osm.push("data/osm/names-" + i + ".json");
  const shards = [...PREWARM_CITIES].map(name => "data/communities/" + BUILTIN_CITY_CODES.get(name) + ".json").sort();
  return new Set([
    ".nojekyll", "index.html", "china.html", ...[...redirects.keys()].map(k => k + ".html"),
    ...["html", "svg", "png"].map(ext => "gba_house_price_map_2026_04." + ext),
    "data/china_house_prices.json", "data/gba_house_prices.json", "data/jjj_house_prices.json",
    "data/china_city_trends.json", "data/china_street_plates.json", "data/china_metro.json",
    ...PROVINCES.map(([, code]) => "data/layers/province-" + code + ".json"),
    ...shards, ...osm,
  ]);
}

module.exports = { ROOT, siteFiles, redirects };
