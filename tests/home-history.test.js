const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const History = require("../src/home_history");
const { checkEdition, verifyHomeHistory } = require("../scripts/lib/verify-home-history");
const folder = path.join(__dirname, "..", "data", "home-history");
const edition = key => JSON.parse(fs.readFileSync(path.join(folder, key + ".json"), "utf8"));

test("官方历史表按版本独立封存，检查全表、发布机构和原文地址", () => {
  const keys = Object.keys(History.editions);
  assert.deepEqual(fs.readdirSync(folder).sort(), keys.map(k => k + ".json").sort());
  verifyHomeHistory(file => JSON.parse(fs.readFileSync(path.join(__dirname, "..", file), "utf8")));
  let total = 0;
  for (const key of keys) {
    const spec = History.edition(key);
    assert.match(spec.publisher, /市住建局$/);
    assert.match(spec.source, /^https:\/\/[^/]+\.gov\.cn\//);
    assert.equal(spec.columns.length + 5, edition(key).rows[0].length);
    total += spec.count;
  }
  assert.equal(total, 14102);
  for (const key of ["constructor", "__proto__", "../sz-rent-2022"]) assert.equal(History.edition(key), null);
});

test("街道、原序号与不同报价不折叠，保留发布时的行政分区及空值", () => {
  const sale = edition("sz-sale-2021").rows;
  assert.deepEqual(sale.filter(r => r[2] === "中南大院"), [
    ["罗湖", "桂园", "中南大院", 5, 200, 55000], ["罗湖", "翠竹", "中南大院", 12, 502, 50000],
  ]);
  const village = edition("sz-village-2022").rows;
  assert.deepEqual(village.filter(r => r[2] === "黄埔村").map(r => [r[3], r[5]]), [[63, 503], [63, 482]]);
  assert.ok(village.some(r => r[0] === "大鹏新区"));
  assert.ok(edition("zs-rent-2024").rows.some(r => r[0] === "翠亨新区"));
  const rent = edition("sz-rent-2022").rows;
  assert.deepEqual(rent[0].slice(5), [null, 57, null]);
  assert.deepEqual([sale, rent, village].map(rows => rows.filter(r => r[0] === "南山").length), [699, 748, 49]);
});

test("拒绝混入当前报价、错版、非法地址、缺列、重复、错误页码和数值漂移", () => {
  const key = "sz-rent-2022";
  const doc = edition(key);
  assert.equal(History.validate(doc, "sz-sale-2021"), false);
  assert.equal(History.validate({ ...doc, ask: {} }, key), false);
  for (const [i, value] of [[0, "罗湖"], [1, "未列街道"], [2, "=1+2"], [3, 0], [4, 1], [6, null], [6, 0], [6, "57"]]) {
    const row = doc.rows[0].slice();
    row[i] = value;
    assert.equal(History.validate({ ...doc, rows: [row, ...doc.rows.slice(1)] }, key), false);
  }
  for (const r of [doc.rows[1], doc.rows[0].slice(0, -1), null]) {
    assert.equal(History.validate({ ...doc, rows: [r, ...doc.rows.slice(1)] }, key), false);
  }
  doc.rows[0][6]++;
  assert.throws(() => checkEdition(doc, key), /历史原表转写/);
});
