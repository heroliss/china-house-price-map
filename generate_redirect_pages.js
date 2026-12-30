#!/usr/bin/env node

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname);

const { redirects } = require("./scripts/lib/site-files");

function htmlFor(view, label) {
  const target = `index.html?view=${encodeURIComponent(view)}`;
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="0; url=${target}">
<title>${label}房价地图</title>
<script>location.replace("${target}");</script>
</head>
<body>
<p>正在打开全国房价地图的${label}视角：<a href="${target}">${target}</a></p>
</body>
</html>
`;
}

function writeRedirects(views = redirects.keys()) {
  for (const view of views) {
    const label = redirects.get(view);
    if (!label) throw new Error("未知区域入口 " + view);
    const file = view + ".html";
    fs.writeFileSync(path.join(ROOT, file), htmlFor(view, label), "utf8");
    console.log(`Wrote redirect ${file} -> ${view}`);
  }
}

if (require.main === module) writeRedirects();
module.exports = { writeRedirects };
