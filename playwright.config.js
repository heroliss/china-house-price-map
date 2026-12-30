const { defineConfig } = require("@playwright/test");

const port = Number(process.env.MAP_TEST_PORT || "18779");
const baseURL = "http://127.0.0.1:" + port;

module.exports = defineConfig({
  testDir: "./tests/browser",
  timeout: 75000,
  retries: 0,
  workers: 2,
  reporter: "list",
  use: {
    baseURL,
    browserName: "chromium",
    channel: process.env.MAP_TEST_BROWSER === "bundled" ? undefined : (process.env.MAP_TEST_BROWSER || "chrome"),
    locale: "zh-CN",
    colorScheme: "light",
    reducedMotion: "reduce",
    viewport: { width: 1440, height: 900 },
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "node scripts/serve-local.js " + port + " --static",
    url: baseURL,
    reuseExistingServer: false,
    timeout: 15000,
    env: { PORT: String(port) },
  },
});
