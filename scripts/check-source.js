#!/usr/bin/env node

// The browser sources intentionally share one scope. Check the same order as
// the page generator and map diagnostics back to individual files.
const fs = require("node:fs");
const path = require("node:path");
const { Linter } = require("eslint");
const globals = require("globals");
const js = require("@eslint/js");
const { ROOT } = require("./lib/site-files");
const { CLIENT_FILES } = require("../src/simple_map_core");

const lint = new Linter();
const bootstrap = [
  "regions", "communityCities", "viewPresets", "detailSources", "trendsUrl", "streetPlatesUrl",
  "metroUrl", "osmCatalog", "monthlyRentReports", "allocationRefs", "homeSections", "specialHomeIds", "projection", "mapBounds", "minScale", "maxScale", "maxDetailLoadsPerPass",
];
const read = file => fs.readFileSync(path.join(ROOT, file), "utf8").replace(/\r\n/g, "\n");
const rules = {
  ...js.configs.recommended.rules,
  "no-empty": ["error", { allowEmptyCatch: true }],
  "no-unused-vars": ["error", { args: "none", caughtErrors: "none" }],
};
let count = 0;
function check(files, sourceType, globals) {
  let line = 1;
  const parts = files.map(name => {
    const text = read(name);
    const start = line;
    line += text.split("\n").length;
    return { text, name, start };
  });
  const findings = lint.verify(parts.map(p => p.text).join("\n"), {
    languageOptions: { sourceType, globals, ecmaVersion: "latest" }, rules,
  });
  for (const problem of findings) {
    const part = parts.findLast(p => p.start <= problem.line) || parts[0];
    console.error(`${part.name}:${problem.line - part.start + 1}:${problem.column} ${problem.message} ${problem.ruleId || ""}`);
  }
  count += files.length;
  if (findings.length) process.exitCode = 1;
}

const browserFiles = CLIENT_FILES.map(name => "src/" + name);
check(browserFiles, "script", {
  ...globals.browser, module: "readonly",
  ...Object.fromEntries(bootstrap.map(key => [key, "readonly"])),
});
for (const dir of ["", "scripts", "src", "tests"]) {
  const files = fs.readdirSync(path.join(ROOT, dir), { recursive: !!dir });
  for (const name of files) {
    const file = path.posix.join(dir, name.replaceAll("\\", "/"));
    if (!file.endsWith(".js") || browserFiles.includes(file)) continue;
    if (file.startsWith("src/client_")) throw new Error("未引入客户端模块 " + file);
    if (file === "scripts/cloudflare-xiaoqu-worker.js") check([file], "module", globals.worker);
    else check([file], "commonjs", globals.node);
  }
}
if (!process.exitCode) console.log("已检查 " + count + " 个 JavaScript 文件");
