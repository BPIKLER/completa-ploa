/* AGPL-3.0: visual captures only, no load or interaction suite. */
import { chromium } from "../apps/web/node_modules/@playwright/test/index.mjs";
import { mkdir, readFile } from "node:fs/promises";
const out=process.env.SCREENSHOT_DIR||"/tmp/ploa-interface";
await mkdir(out,{recursive:true});
const synthetic="http://127.0.0.1:4173/ploa/";
const real="http://127.0.0.1:4174/ploa/";
const browser=await chromium.launch({headless:true});
async function capture(page,name){
  const path=out+"/"+name+".jpg";
  await page.screenshot({path,type:"jpeg",quality:83,animations:"disabled"});
  // Preserve an artifact and log chunks so captures can be retrieved by the
  // GitHub connector, without external hosting.
  const b64=(await readFile(path)).toString("base64");
  for(let i=0;i<b64.length;i+=3500) console.log("PLOA_SCREEN "+name+" "+(i/3500)+" "+b64.slice(i,i+3500));
}
try{
  const desktop=await browser.newPage({viewport:{width:1440,height:1060},deviceScaleFactor:1});
  desktop.on("pageerror",e=>console.error("Browser:",e.message));
  await desktop.goto(real+"?view=legal&year=2026");
  await desktop.getByRole("heading",{name:"Composição da lei aprovada"}).waitFor();
  await capture(desktop,"01-Parana-desktop-real");
  await desktop.goto(synthetic+"?view=federal&year=2026");
  await desktop.getByTestId("amount-paid").waitFor({timeout:30000});
  await capture(desktop,"02-Uniao-desktop-dados-ilustrativos");
  await desktop.getByRole("heading",{name:"Despesas por função"}).scrollIntoViewIfNeeded();
  await desktop.evaluate(()=>window.scrollTo(0,document.querySelector(".functions").getBoundingClientRect().top+window.scrollY-25));
  await capture(desktop,"03-Uniao-categorias-dados-ilustrativos");
  const phone=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true});
  await phone.goto(synthetic+"?view=state&year=2025&uf=PR&period=5");
  await phone.getByTestId("state-expense_paid").waitFor({timeout:30000});
  await phone.getByRole("button",{name:"Filtros da consulta",exact:true}).click();
  await capture(phone,"04-Celular-filtros-estaduais");
  await phone.goto(real+"?view=legal&year=2026");
  await phone.getByRole("heading",{name:"Proposta e lei",exact:true}).waitFor();
  await capture(phone,"05-Celular-Parana-real");
} finally {await browser.close();}
