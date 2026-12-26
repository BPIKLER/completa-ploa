import {defineConfig,devices} from "@playwright/test";
export default defineConfig({
  testDir:"./e2e",
  testMatch:"**/dashboard.spec.ts",
  fullyParallel:false,
  workers:1,
  timeout:45000,
  reporter:"list",
  use:{
    ...devices["Desktop Chrome"],
    baseURL:process.env.PLOA_WEB_URL??"http://127.0.0.1:4173/ploa/",
    launchOptions:process.env.PLOA_CHROMIUM?{executablePath:process.env.PLOA_CHROMIUM}:undefined,
    screenshot:"only-on-failure",
    trace:"retain-on-failure",
  },
});
