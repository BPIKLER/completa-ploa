// Executed from apps/web; resolve the installed Playwright dependency there.
import {createRequire} from "node:module";
const require=createRequire(process.cwd()+"/package.json");
const {chromium}=require("@playwright/test");
const browser=await chromium.launch({headless:true});
try{
  for(const viewport of [{width:1440,height:900},{width:390,height:844},{width:320,height:750},{width:768,height:1024}]){
    const page=await browser.newPage({viewport});
    const errors=[];page.on("pageerror",e=>errors.push(e.message));page.on("console",m=>{if(m.type()==="error")console.error(m.text());});
    try{
    const base="http://127.0.0.1:4173/completa-ploa/";
    const topics=page.getByRole("navigation",{name:"Navegação principal"}).getByRole("link");
    const states=page.getByRole("navigation",{name:"Esfera de governo"}).getByRole("link",{name:"Estados e DF",exact:true});
    const checkWidth=async()=>{if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1))throw Error("Rolagem horizontal em "+page.url())};
    await page.goto(base);
    await page.getByText("Orçamento federal",{exact:true}).first().waitFor();
    await page.getByText("R$ 6.344.324.749.874,00",{exact:false}).first().waitFor({timeout:60000});
    if((await topics.allTextContents()).join("|")!=="Receitas|Despesas|PIB|Reservas|Dívida")throw Error("Menu por assunto incorreto");
    await page.getByRole("button",{name:"Saúde",exact:true}).click();
    await page.getByRole("link",{name:"Comparar 2026 e 2027"}).click();
    await page.getByLabel("Função / área",{exact:true}).waitFor();
    if(await page.getByLabel("Função / área",{exact:true}).inputValue()!=="10")throw Error("Área perdida ao comparar");
    await checkWidth();
    await page.goto(base+"?view=federal&year=2026&function=10&group=subfunction");
    await page.getByText("R$ 251",{exact:false}).first().waitFor({timeout:60000});
    await page.goto(base+"?view=states&year=2026&period=5");
    await page.getByText("UFs com publicação disponível",{exact:false}).first().waitFor({timeout:60000});
    await page.goto(base+"?view=state&uf=PR&year=2026&period=5");
    await page.getByRole("heading",{name:"Paraná",exact:true}).waitFor();
    await page.getByText("R$ 80.032",{exact:false}).first().waitFor({timeout:60000});
    await page.goto(base+"?view=federal-compare&year=2026");
    await page.getByText("+R$ 640.092.556.257,63",{exact:true}).waitFor({timeout:60000});
    await page.getByRole("button",{name:"Realizado 2026 × PLOA 2027",exact:true}).click();
    await page.getByText("+R$ 1.574.619.706.102,71",{exact:true}).waitFor({timeout:60000});
    await page.getByText("Etapas ou períodos distintos; não é crescimento anual",{exact:true}).first().waitFor();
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
    await page.reload();
    await page.getByRole("heading",{name:"Detalhamento por subfunção"}).waitFor({timeout:60000});
    if(await page.getByLabel("Função / área",{exact:true}).inputValue()!=="10")throw Error("Filtro não preservado no link");
    if(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+1))throw Error("Overflow horizontal na comparação");
    for(const [view,heading,amount] of [
      ["revenues","Receitas","R$ 7.239.465.493.926,00"],
      ["fiscal-result","Resultado fiscal","R$ 18.622.300.000,00"],
      ["debt","Dívida pública","R$ 9.500.571.377.413,45"]]){
      await page.goto(base+"?view="+view+"&year=2026");
      await page.getByRole("heading",{name:heading,exact:true}).waitFor();
      await page.getByText(amount,{exact:true}).first().waitFor();
      await states.click();
      await page.getByLabel("Unidade federativa",{exact:true}).selectOption("PR");
      await page.getByText(view==="revenues"?"R$ 35.689.895.592,00":view==="debt"?"-R$ 15.579.823,75":"Resultado primário sem RPPS",{exact:true}).first().waitFor();
      await page.getByLabel("Unidade federativa",{exact:true}).selectOption("SP");
      if(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+1))throw Error("Overflow horizontal em "+view);
    }
    await page.goto(base+"?view=fiscal-result&year=2026&scope=state&uf=AP");
    await page.getByText(/Os sinais se invertem/).waitFor();
    await page.getByRole("link",{name:"Dívida",exact:true}).click();
    await page.getByLabel("Posição do RGF").selectOption("2026-04");
    await page.getByLabel("Unidade federativa",{exact:true}).selectOption("RR");
    await page.reload();
    if(await page.getByLabel("Posição do RGF").inputValue()!=="2026-04")throw Error("Competência perdida");
    if(await page.getByLabel("Unidade federativa",{exact:true}).inputValue()!=="RR")throw Error("UF perdida");
    await page.goto(base+"?view=reserves");
    await page.getByText("R$ 101.123.955.112,00",{exact:true}).first().waitFor();
    await page.getByRole("button",{name:"Por natureza · GND 9"}).click();
    await page.getByText("R$ 55.399.939.344,00",{exact:true}).first().waitFor();
    await checkWidth();
    await states.click();
    await page.getByText("R$ 328.677.109,00",{exact:true}).first().waitFor();
    await checkWidth();
    for(const [params,amount] of [
      ["state&uf=PR","R$ 79.270.833.472,50"],
      ["compare&measure=expense_updated","R$ 79.270.833.472,50"],
      ["revenues&scope=state&uf=PR","R$ 71.319.234.628,44"],
      ["legal&uf=PR","R$ 84.099.303.032,90"],
      ["debt","R$ 9.410.134.242.928,93"],
      ["debt&scope=state&uf=PR&state_debt_month=2025-12","-R$ 3.603.796.610,16"],
      ["revenues&fiscal_mode=actual&fiscal_month=01","R$ 331.000.381.098,42"],
      ["federal-compare&base_stage=approved","R$ 6.519.859.392.987,45"]]){
      await page.goto(base+"?view="+params+"&prices=nominal");
      await page.getByRole("button",{name:"Valores reais · IPCA",exact:true}).click();
      await page.getByText(amount,{exact:true}).first().waitFor();
      await page.reload();
      await page.getByText(amount,{exact:true}).first().waitFor();
      await checkWidth();
    }
    await page.goto(base+"?view=debt&scope=federal");
    await page.getByRole("heading",{name:"Dívida pública",exact:true}).waitFor();
    const select=page.getByRole("combobox",{name:"Consulta",exact:true});
    if(await select.isVisible())await select.selectOption({label:"Histórico"});
    else await page.getByRole("link",{name:"Histórico",exact:true}).click();
    await page.getByRole("heading",{name:"Evolução da DPF",exact:true}).waitFor();
    await checkWidth();
    await page.getByRole("link",{name:"PIB",exact:true}).click();
    await page.getByText("R$ 3.453.734 milhões",{exact:true}).waitFor();
    const query=async label=>{
      if(await select.isVisible())await select.selectOption({label});
      else await page.getByRole("link",{name:label,exact:true}).click();
    };
    await page.getByRole("button",{name:"Indústria",exact:true}).click();
    await page.getByText("Indústrias de transformação",{exact:true}).waitFor();
    await page.getByRole("button",{name:"Serviços",exact:true}).click();
    await page.getByText("Comércio",{exact:true}).waitFor();
    await checkWidth();
    await query("Despesa");
    await page.getByText("Importações (dedução)",{exact:true}).waitFor();
    await page.getByLabel("Período do PIB",{exact:true}).selectOption("2026-YTD");
    await page.reload();
    await page.getByText("R$ 10.176.150 milhões",{exact:true}).waitFor();
    await checkWidth();
    await query("Renda · 2021");
    await page.getByText("R$ 9.012.142 milhões",{exact:true}).waitFor();
    await page.getByRole("link",{name:"Estados e DF",exact:true}).click();
    await page.getByLabel("Unidade federativa",{exact:true}).selectOption("PR");
    await page.getByText("R$ 549.973 milhões",{exact:true}).waitFor();
    await query("Produção");
    await page.getByText("R$ 726.629 milhões",{exact:true}).waitFor();
    await query("Comparar UFs");
    await page.getByLabel("Indicador",{exact:true}).selectOption("industry");
    if(await page.getByRole("table",{name:"PIB das 27 UFs"}).locator("tbody tr").count()!==27)throw Error("Cobertura de PIB incompleta");
    await checkWidth();
    await page.getByRole("button",{name:"Bahia",exact:true}).click();
    await page.reload();
    await page.getByText("PIB · Bahia",{exact:true}).waitFor();
    await page.getByRole("link",{name:"Reservas",exact:true}).click();
    if(await page.getByLabel("Unidade federativa",{exact:true}).inputValue()!=="BA")throw Error("UF perdida ao sair do PIB");
    if(errors.length)throw Error(errors.join("; "));
    }catch(error){console.error("Screen at failure:",(await page.locator("body").innerText()).slice(0,3000));throw error;}
    await page.close();
  }
} finally {await browser.close();}
