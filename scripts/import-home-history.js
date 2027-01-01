#!/usr/bin/env node
// Convert reviewed, local transcriptions into an independent historical
// reading aid. Never publish the input directory or guess a missing street.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const History = require("../src/home_history");
const { checkEdition } = require("./lib/verify-home-history");
const { publicationGuides, historicalSaleGuides, historicGuides } = require("./lib/home-samples");

function rowsFor(folder, id) {
  const read = name => JSON.parse(fs.readFileSync(path.join(folder, name), "utf8"));
  const spec = History.edition(id);
  assert.ok(spec, "未知的官方资料版本");
  if (spec.sale) {
    const doc = read("sz-sale-2021.json");
    historicalSaleGuides(doc);
    // 同区同名但街道不同的条目按原序号分别保留，不能据此匹配地图。
    return doc.rows.map(([page, number, district, street, name, value]) =>
      [district, street, name.replace(/(\d) (?=号)/g, "$1"), page, number, value]);
  }
  if (spec.code !== "sz") {
    const doc = read(spec.code + "-rents-" + spec.year + ".json");
    const entries = publicationGuides(doc, spec.code);
    // Preserve the publication's own boundaries (for example 翠亨新区).
    const districts = new Map(doc.pages.map(p => [p.page, p.district]));
    return [...entries.values()].map(g => [districts.get(g.page), g.street, g.name, g.page, null, ...g.values]);
  }
  const sub = spec.village ? "zjv" : "zjj";
  const pages = fs.readdirSync(path.join(folder, sub)).filter(f => /^p[0-9]+\.json$/.test(f))
    .map(f => read(path.join(sub, f))).sort((a, b) => a.page - b.page);
  historicGuides(pages, !!spec.village);
  const kept = [], seen = new Set();
  for (const { page, rows } of pages) for (const [area, street, name, ...raw] of rows) {
    if (!area || !street || !name) continue;
    const district = area === "大鹏新区" ? area : area.replace(/区$/, "");
    const values = raw.map(s => s === "" || s === "-" ? null : Number(s));
    const label = JSON.stringify([district, street, name, ...values]);
    if (seen.has(label)) continue;
    seen.add(label);
    kept.push([district, street, name, page, null, ...values]);
  }
  return kept;
}

function buildHistory(folder, out) {
  const docs = Object.keys(History.editions).map(key => {
    const doc = { schema: 1, key, rows: rowsFor(folder, key) };
    checkEdition(doc, key);
    return doc;
  });
  fs.mkdirSync(out, { recursive: true });
  for (const doc of docs) {
    fs.writeFileSync(path.join(out, doc.key + ".json"), JSON.stringify(doc) + "\n");
    console.log(doc.key, doc.rows.length);
  }
}
if (require.main === module) {
  const [input, output] = process.argv.slice(2);
  assert.ok(input && output, "用法：node scripts/import-home-history.js 已核对输入目录 输出目录");
  buildHistory(input, output);
}
module.exports = { rowsFor, buildHistory };
