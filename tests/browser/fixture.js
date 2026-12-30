const { test: base, expect } = require("@playwright/test");

const test = base.extend({
  app: async ({ page, baseURL }, use) => {
    const errors = [], unexpected = [];
    page.on("pageerror", err => errors.push(err.message));
    await page.route("**/*", route => {
      const u = route.request().url();
      if (u.startsWith(baseURL + "/") && !u.startsWith(baseURL + "/api/")) return route.continue();
      unexpected.push(new URL(u).origin);
      return route.abort();
    });
    await use(page);
    expect(errors, "页面脚本异常").toEqual([]);
    expect(unexpected, "默认模式不应访问外部数据源或本机 API").toEqual([]);
  },
});

module.exports = { test, expect };
