#!/usr/bin/env node
/* global document, DOMParser */
// Render the same SVG that visitors can download. No independent price table.
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("@playwright/test");
const { ROOT } = require("./lib/site-files");
const { runCli } = require("./lib/sources");

runCli(async () => {
  const file = path.join(ROOT, "gba_house_price_map_2026_04");
  const svg = fs.readFileSync(file + ".svg", "utf8");
  const channel = process.env.MAP_TEST_BROWSER || "chrome";
  const browser = await chromium.launch({ channel: channel === "bundled" ? undefined : channel });
  try {
    const page = await browser.newPage({ viewport: { width: 1800, height: 1320 }, deviceScaleFactor: 2 });
    await page.route("**/*", route => route.abort());
    await page.setContent('<style>body{margin:0}svg{display:block}</style>' + svg.slice(svg.indexOf("<svg")));
    const issues = await page.evaluate(async text => {
      const errors = [];
      if (new DOMParser().parseFromString(text, "image/svg+xml").querySelector("parsererror")) errors.push("SVG 解析失败");
      await document.fonts.ready;
      if (document.querySelectorAll("text.city").length !== 11) errors.push("缺少城市标签");
      const boxes = [];
      for (const el of document.querySelectorAll("svg text")) {
        const r = el.getBoundingClientRect();
        if (r.right > 1800 || r.bottom > 1320 || r.left < 0 || r.top < 0) errors.push("超出画布 " + el.textContent);
        for (const b of boxes) {
          if (r.left < b.right - 1 && b.left < r.right - 1 && r.top < b.bottom - 1 && b.top < r.bottom - 1) {
            errors.push("文字重叠 " + el.textContent + " / " + b.label);
          }
        }
        boxes.push({ ...r.toJSON(), label: el.textContent });
      }
      return errors;
    }, svg);
    if (issues.length) throw new Error(issues.join("\n"));
    const png = await page.screenshot({ type: "png" });
    fs.writeFileSync(file + ".png", png);
    console.log("大湾区 PNG 已生成，文字位置已核对");
  } finally {
    await browser.close();
  }
});
