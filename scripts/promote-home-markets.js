#!/usr/bin/env node
// Check the exact reviewed bytes against every city. A fresh import here
// could include arrivals that were never in the coverage comparison.
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const Market = require("../src/market_math");
const { encodeMarket, guardReplacement } = require("./import-home-markets");
const { verifyHomeMarkets } = require("./lib/verify-home-markets");

const root = path.resolve(__dirname, "..");
const prefix = "data/home-markets/";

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
    guardReplacement(JSON.parse(before), doc);
    files.set(prefix + file, { target, before, doc, text });
  }
  const json = file => files.get(file)?.doc ?? JSON.parse(fs.readFileSync(path.join(base, file), "utf8"));
  verify(base, json, json("data/osm/index.json"));
  return [...files.values()].filter(f => f.before !== f.text);
}

function publishFiles(files) {
  const staged = [], written = [], temporary = new Set();
  function stage(file, text) {
    const out = fs.openSync(file, "wx");
    temporary.add(file);
    try {
      fs.writeFileSync(out, text);
    } finally {
      fs.closeSync(out);
    }
    assert.ok(fs.readFileSync(file, "utf8") === text, "暂存分片写入不完整");
  }
  try {
    // Write both versions before changing a single public path. If space
    // runs out, restoring a previous version only needs an atomic rename.
    for (const t of files) {
      assert.ok(fs.readFileSync(t.target, "utf8") === t.before, "分片在核对期间已修改");
      const prefix = t.target + "." + process.pid;
      const file = prefix + ".candidate", backup = prefix + ".previous";
      stage(file, t.text);
      stage(backup, t.before);
      staged.push({ t, file, backup });
    }
    for (const item of staged) {
      const { t, file } = item;
      assert.ok(fs.readFileSync(t.target, "utf8") === t.before, "分片在暂存期间已修改");
      assert.ok(fs.readFileSync(file, "utf8") === t.text, "待发布文件已变化");
      fs.renameSync(file, t.target);
      temporary.delete(file);
      written.push(item);
    }
  } catch (error) {
    const failures = [];
    for (const { t, backup } of written.reverse()) {
      temporary.delete(backup);
      try {
        assert.ok(fs.readFileSync(t.target, "utf8") === t.text, "回滚前分片已变化 " + t.target);
        fs.renameSync(backup, t.target);
      } catch (restore) {
        failures.push(new Error("保留原分片 " + backup, { cause: restore }));
      }
    }
    if (failures.length) throw new AggregateError(failures, "小区分片回滚未完成，请核查原始备份", { cause: error });
    throw error;
  } finally {
    for (const file of temporary) fs.rmSync(file, { force: true });
  }
}

if (require.main === module) {
  const [folder, ...codes] = process.argv.slice(2);
  const changes = prepareRelease(root, folder, codes.length ? codes : Market.codes);
  publishFiles(changes);
  console.log("已核对全部城市，替换", changes.length, "份小区分片");
}

module.exports = { prepareRelease, publishFiles };
