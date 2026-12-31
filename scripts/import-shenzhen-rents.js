#!/usr/bin/env node
// Offline import of the district and street panels from the public 2022
// rental map. The source repeats markers, sometimes across several zooms.
const fs = require("node:fs");
const path = require("node:path");
const { writeJson } = require("./lib/sources");
const { validShenzhenRents, szRentalZones } = require("../src/municipal_math");

function readLabels(raw, expected) {
  const table = new Map();
  const text = raw.replace(/\s+/g, "\n").trim();
  const pattern = /^([\u3400-\u9fff]{2,10}(?:区|街道))\n商品住房：(\d+|-)元\/㎡·月\n商务公寓：(\d+|-)元\/㎡·月\n统建楼：(\d+|-)元\/㎡·月$/gm;
  const rows = [...text.matchAll(pattern)];
  if (rows.length !== (text.match(/商品住房：/g) || []).length) throw Error("未识别的参考价格格式");
  for (const [, name, ...values] of rows) {
    const rates = values.map(t => t === "-" ? null : Number(t));
    if (!expected.includes(name)) throw Error("分区不匹配 " + name);
    if (table.has(name) && String(table.get(name)) !== String(rates)) throw Error("同名区域有多组租金 " + name);
    table.set(name, rates);
  }
  if (table.size !== expected.length) throw Error("缺少原始区域标注");
  return Object.fromEntries(expected.map(n => [n, table.get(n)]));
}

function importGuide(folder) {
  const read = base => fs.readFileSync(path.join(folder, base + ".txt"), "utf8");
  const note = read("guide").replace(/\s/g, "");
  if (!note.includes("《2022年度小区租赁参考价格》使用指引") ||
      !note.includes("单位建筑面积") || !note.includes("含税")) throw Error("请核对租金版本和面积口径");
  const zones = readLabels(read("districts"), Object.keys(szRentalZones));
  const areas = {};
  for (const [name, rates] of Object.entries(zones)) {
    const expected = szRentalZones[name].split(" ").map(n => n + "街道");
    areas[name] = { rates, streets: readLabels(read(name), expected) };
  }
  const doc = { year: 2022, source: "https://zjj.sz.gov.cn/fwzljgcx/vue/index", areas };
  if (!validShenzhenRents(doc)) throw Error("租金记录校验失败");
  return doc;
}

if (require.main === module) {
  const [folder, output] = process.argv.slice(2);
  if (!folder || !output) throw Error("需要标注文本目录和输出文件");
  writeJson(output, importGuide(folder), 2);
}
module.exports = { readLabels, importGuide };
