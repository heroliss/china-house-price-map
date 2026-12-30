#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const { ROOT, siteFiles } = require("./lib/site-files");

const dest = path.join(ROOT, "_site");
const files = siteFiles();
if (fs.existsSync(dest)) {
  if (!fs.lstatSync(dest).isDirectory()) throw new Error("_site 必须是独立目录");
  for (const file of fs.readdirSync(dest, { recursive: true })) {
    const target = path.join(dest, file);
    const stat = fs.lstatSync(target);
    if (!stat.isDirectory() && !files.has(file.replaceAll("\\", "/"))) {
      throw new Error("发布目录含非清单文件 " + file);
    }
  }
}
let bytes = 0;
for (const file of files) {
  const src = path.join(ROOT, file);
  const out = path.join(dest, file);
  if (!fs.lstatSync(src).isFile()) throw new Error("缺少发布文件 " + file);
  if (fs.existsSync(out) && !fs.lstatSync(out).isFile()) throw new Error("发布目标异常 " + file);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.copyFileSync(src, out);
  bytes += fs.statSync(out).size;
}
console.log("Pages 目录已生成，共 " + files.size + " 个文件，" + (bytes / 1048576).toFixed(2) + " MiB");
