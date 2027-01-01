#!/usr/bin/env node
// Check the exact reviewed bytes against every city. A fresh import here
// could include arrivals that were never in the coverage comparison.
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const Market = require("../src/market_math");
const { guardReplacement } = require("./import-home-markets");
const { guardLookup } = require("./compare-home-markets");
const { current, encodeMarket, lookupDirectory, publishFiles } = require("./lib/market-files");
const { linkedToken } = require("./lib/home-lookup");
const { verifyHomeMarkets } = require("./lib/verify-home-markets");

const root = path.resolve(__dirname, "..");
const prefix = "data/home-markets/";
const lookupPrefix = "data/home-lookup/";
function prepareRelease(base, folder, codes, verify = verifyHomeMarkets) {
  const output = path.resolve(base, prefix);
  assert.ok(folder && path.resolve(folder) !== output, "请使用独立的候选目录");
  const files = new Map();
  assert.ok(codes.length && codes.every(code => Market.isReviewedCity(code)) &&
    codes.length === new Set(codes).size, "城市代码重复或不在清单");
  for (const code of codes) {
    const file = code + ".json";
    const target = path.join(output, file);
    const before = fs.readFileSync(target, "utf8");
    const bytes = fs.readFileSync(path.join(folder, file));
    const text = bytes.toString("utf8");
    const doc = JSON.parse(text);
    assert.ok(doc.code === code && Market.valid(doc, code, doc.city), "无效的候选分片 " + code);
    assert.ok(bytes.equals(Buffer.from(encodeMarket(doc))), "候选分片包含重复键、编码不符或格式异常 " + code);
    const prior = JSON.parse(before);
    guardReplacement(prior, doc);
    files.set(prefix + file, { target, before, doc, text });
    if (prior.lookup || doc.lookup) {
      const data = fs.readFileSync(path.join(lookupDirectory(folder), file));
      const candidate = JSON.parse(data.toString("utf8"));
      assert.ok(Market.validLookup(candidate, code, doc.city, doc.lookup) && linkedToken(candidate) === doc.lookup &&
        data.equals(Buffer.from(encodeMarket(candidate))), "候选查价目录混用或格式异常 " + code);
      const previous = current(path.join(base, lookupPrefix, file));
      if (prior.lookup) {
        const old = previous && JSON.parse(previous);
        assert.ok(old?.token === prior.lookup && linkedToken(old) === prior.lookup, "原查价目录不一致 " + code);
        guardLookup(old, candidate);
      } else assert.equal(previous, null, "初次创建查价目录时发现同名文件 " + code);
      files.set(lookupPrefix + file, { target: path.join(base, lookupPrefix, file),
        before: previous, doc: candidate, text: data.toString("utf8") });
    }
  }
  const json = file => files.get(file)?.doc ?? JSON.parse(fs.readFileSync(path.join(base, file), "utf8"));
  verify(base, json, json("data/osm/index.json"));
  return [...files.values()].filter(f => f.before !== f.text);
}

if (require.main === module) {
  const [folder, ...codes] = process.argv.slice(2);
  const changes = prepareRelease(root, folder, codes.length ? codes : Market.codes);
  publishFiles(changes);
  console.log("已核对全部城市，替换", changes.length, "份小区分片");
}

module.exports = { prepareRelease, publishFiles };
