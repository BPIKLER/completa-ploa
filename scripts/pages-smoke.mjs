// Executed from apps/web; resolve the installed Playwright dependency there.
import {createRequire} from "node:module";
const require=createRequire(process.cwd()+"/package.json");
const {chromium}=require("@playwright/test");
const browser=await chromium.launch({headless:true});
try{
  for(const viewport of [{width:1440,height:900},{width:390,height:844}]){
    const page=await browser.newPage({viewport});
    const errors=[];page.on("pageerror",e=>errors.push(e.message));page.on("console",m=>{if(m.type()==="error")console.error(m.text());});
    try{
    const base="http://127.0.0.1:4173/completa-ploa/";
    await page.goto(base);
    await page.getByText("Orçamento federal",{exact:true}).first().waitFor();
    await page.getByText("R$ 6.344.324.749.874,00",{exact:false}).first().waitFor({timeout:60000});
    await page.goto(base+"?view=federal&year=2026&function=10&group=subfunction");
    await page.getByText("R$ 251",{exact:false}).first().waitFor({timeout:60000});
    await page.goto(base+"?view=states&year=2026&period=5");
    await page.getByText("UFs com publicação disponível",{exact:false}).first().waitFor({timeout:60000});
    await page.goto(base+"?view=state&uf=PR&year=2026&period=5");
    await page.getByRole("heading",{name:"Paraná",exact:true}).waitFor();
    await page.getByText("R$ 80.032",{exact:false}).first().waitFor({timeout:60000});
    await page.goto(base+"?view=federal-compare&year=2026");
    await page.getByText("+R$ 1.574.619.706.102,71",{exact:true}).waitFor({timeout:60000});
    await page.getByRole("button",{name:"PLOA 2026 × PLOA 2027",exact:true}).click();
    await page.getByText("+R$ 640.092.556.257,63",{exact:true}).waitFor({timeout:60000});
    await page.getByRole("button",{name:"Valores nominais",exact:true}).click();
    await page.getByText("+R$ 907.309.537.614,00",{exact:true}).waitFor({timeout:60000});
    await page.getByRole("button",{name:"Valores reais · IPCA",exact:true}).click();
    await page.getByText("+R$ 640.092.556.257,63",{exact:true}).waitFor({timeout:60000});
    await page.getByLabel("Função / área",{exact:true}).selectOption("10");
    await page.getByRole("heading",{name:"Detalhamento por função / área"}).waitFor({timeout:60000});
    await page.getByLabel("Agrupar por",{exact:true}).selectOption("subfunction");
    await page.getByRole("heading",{name:"Detalhamento por subfunção"}).waitFor({timeout:60000});
    if(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+1))throw Error("Overflow horizontal na comparação");
    if(errors.length)throw Error(errors.join("; "));
    }catch(error){console.error("Screen at failure:",(await page.locator("body").innerText()).slice(0,3000));throw error;}
    await page.close();
  }
} finally {await browser.close();}
