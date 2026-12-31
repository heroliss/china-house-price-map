// Macao's bureau renders the public spreadsheet links after the page loads.
// Keep the allowlist narrow. Only the printed links are passed to the importer.
const { chromium } = require("playwright");

async function catalog(years) {
  const browser = await chromium.launch({ channel: process.env.MAP_TEST_BROWSER === "bundled" ? undefined : "chrome" });
  try {
    const urls = new Set();
    const page = await browser.newPage({ locale: "zh-HK", serviceWorkers: "block" });
    await page.route("**/*", route => {
      const r = route.request(), dest = new URL(r.url());
      if (!/^https:\/\/(nhp|www)\.dsf\.gov\.mo$/.test(dest.origin) ||
          ["image", "font", "media"].includes(r.resourceType())) return route.abort();
      return route.continue();
    });
    for (const year of years) {
      if (!/^20\d\d$/.test(year)) throw Error("年份无效");
      const response = await page.goto("https://nhp.dsf.gov.mo/zh-hant/tax-system/tax-selo/by-building?year=" + year,
        { waitUntil: "domcontentloaded", timeout: 22000 });
      if (!response?.ok()) throw Error("大厦统计目录暂不可用");
      const files = page.locator('a[href$="C_Result.XLS"]');
      await files.first().waitFor({ state: "attached", timeout: 12000 }).catch(() => {});
      for (const href of await files.evaluateAll(nodes => nodes.map(a => a.href))) {
        const path = new URL(href).pathname;
        if (path.includes("/" + year + "/") && /\/PFW(?:HY1H[12]|Y1(?:M0[1-9]|M1[0-2]|Q[1-4]))C_Result\.XLS$/.test(path)) urls.add(href);
      }
    }
    return [...urls];
  } finally {
    await browser.close();
  }
}

catalog(process.argv.slice(2)).then(links => console.log(JSON.stringify(links)))
  .catch(err => { console.error(err.message); process.exitCode = 1; });
