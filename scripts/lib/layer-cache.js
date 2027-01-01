// Prices, guide records and geography all live inside layer JSON. A UI-only
// build can reuse these artifacts only when their inputs AND outputs match.
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { BUILTIN_CITY_CODES } = require("./cities");
const { PROVINCES } = require("../../src/china_map_shared");

function digest(root, files) {
  const sum = createHash("sha256");
  for (const file of [...files].sort()) {
    const data = fs.readFileSync(path.join(root, file));
    sum.update(JSON.stringify([file, data.length])).update(data);
  }
  return sum.digest("hex");
}

function layerCache(root, requested) {
  const files = (dir, accept, recursive = false) => fs.readdirSync(path.join(root, dir), {
    recursive, withFileTypes: true,
  }).filter(f => f.isFile() && accept.test(f.name))
    .map(f => path.relative(root, path.join(f.parentPath, f.name)));
  const stamp = path.join(root, ".atlas-cache", "layers");
  const outputs = ["data/osm/places.json", "data/osm/home-centers.json",
    ...PROVINCES.map(([, code]) => "data/layers/province-" + code + ".json")];
  const inputs = [
    "scripts/lib/shenzhen-aliases.json",
    "generate_china_map.js", "osm_dongguan_boundaries.json", "osm_zhongshan_boundaries.json",
    ...files("src", /^(?!client_).*\.js$/), ...files("scripts/lib", /\.js$/),
    ...files("data", /\.json$/), ...files("data/geo", /\.json$/, true),
    ...files("data/osm", /^(?:index|tile-\d+|land-\d+|names-\d+)\.json$/),
    ...[...BUILTIN_CITY_CODES.values()].map(code => "data/communities/" + code + ".json"),
  ];
  const before = digest(root, inputs);
  const signature = () => before + "\n" + digest(root, outputs) + "\n";
  if (requested && fs.existsSync(stamp) && outputs.every(f => fs.existsSync(path.join(root, f))) &&
      fs.readFileSync(stamp, "utf8") === signature()) {
    return { reuse: true, save() {} };
  }
  if (requested) console.log("数据、生成代码或输出已变化，重新构建区县图层与位置索引");
  return {
    reuse: false,
    save() {
      fs.mkdirSync(path.dirname(stamp), { recursive: true });
      fs.writeFileSync(stamp, signature());
    },
  };
}

module.exports = { layerCache, digest };
