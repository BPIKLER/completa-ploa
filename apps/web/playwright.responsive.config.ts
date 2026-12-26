import {defineConfig,devices} from "@playwright/test";
export default defineConfig({
  testDir:"./e2e",
  testMatch:"**/responsive.spec.ts",
  fullyParallel:false,
  workers:1,
  timeout:45000,
  reporter:"list",
  use:{
    baseURL:process.env.PLOA_WEB_URL??"http://127.0.0.1:4173/ploa/",
    screenshot:"only-on-failure",
    trace:"retain-on-failure",
  },
  projects:[
    {name:"android-320-chromium",use:{...devices["Pixel 7"],browserName:"chromium",viewport:{width:320,height:720},screen:{width:320,height:720}}},
    {name:"android-360-chromium",use:{...devices["Pixel 7"],browserName:"chromium",viewport:{width:360,height:800},screen:{width:360,height:800}}},
    {name:"iphone-390-webkit",use:{...devices["iPhone 13"],browserName:"webkit",viewport:{width:390,height:844},screen:{width:390,height:844}}},
    {name:"phone-landscape-667-webkit",use:{...devices["iPhone 13"],browserName:"webkit",viewport:{width:667,height:375},screen:{width:667,height:375}}},
    {name:"tablet-768-webkit",use:{...devices["iPad Mini"],browserName:"webkit",viewport:{width:768,height:1024},screen:{width:768,height:1024}}},
    {name:"desktop-1280-firefox",use:{...devices["Desktop Firefox"],browserName:"firefox",viewport:{width:1280,height:800}}},
    {name:"desktop-1440-chromium",use:{...devices["Desktop Chrome"],browserName:"chromium",viewport:{width:1440,height:900}}},
  ],
});
