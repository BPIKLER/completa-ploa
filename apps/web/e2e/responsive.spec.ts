import {test,expect,type Page,type Locator} from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const small=(page:Page)=>page.viewportSize()!.width<=700;
async function noPageOverflow(page:Page){
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
}
async function noTableOverflow(region:Locator){
  await expect.poll(()=>region.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
}
async function openFilters(page:Page){
  const button=page.getByRole("button",{name:"Filtros da consulta",exact:true});
  if(small(page)){
    await expect(button).toBeVisible();
    if(await button.getAttribute("aria-expanded")==="false")await button.click();
    await expect(button).toHaveAttribute("aria-expanded","true");
  }else await expect(button).not.toBeVisible();
  await expect(page.getByLabel("Exercício")).toBeVisible();
}
async function touchTargets(page:Page){
  // Primary controls, not inline links/copy inside prose.
  const bad=await page.locator('.budget-header nav a, .subnav-select select, .filter-toggle, .button:not([disabled]), .field select, .field input, .state-tile').evaluateAll(nodes=>nodes.filter(node=>{
    const s=getComputedStyle(node);
    const box=node.getBoundingClientRect();
    return box.width>0&&box.height>0&&s.visibility!=="hidden"&&(box.width<43.5||box.height<43.5);
  }).map(node=>({name:node.textContent?.slice(0,50),box:{w:node.getBoundingClientRect().width,h:node.getBoundingClientRect().height}})));
  expect(bad).toEqual([]);
}
async function accessible(page:Page){
  const results=await new AxeBuilder({page}).withTags(["wcag2a","wcag2aa","wcag21aa","wcag22aa"]).analyze();
  expect(results.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)}))).toEqual([]);
}

test("painel federal: filtros, valores e tabela adaptados",async({page})=>{
  await page.goto("?view=federal&year=2025");
  await expect(page.getByTestId("amount-paid")).toHaveText("R$ 8.008.000,00");
  await expect(page).toHaveURL(/version=siop-/);
  await noPageOverflow(page);
  const table=page.getByRole("region",{name:"Tabela de despesas por função"});
  await expect(table.getByRole("table")).toBeVisible();
  await noTableOverflow(table);
  if(small(page)){
    await expect(page.getByLabel("Exercício")).not.toBeVisible();
    await expect(table.locator(".mobile-label", {hasText:"Registros"}).first()).toBeVisible();
    await expect(page.getByRole("button",{name:"Filtros da consulta",exact:true})).toHaveAttribute("aria-expanded","false");
  }else await expect(table.locator(".mobile-label").first()).not.toBeVisible();
  await openFilters(page);
  await touchTargets(page);
  await page.getByLabel("Exercício").selectOption("2027");
  await expect(page.getByRole("heading",{name:"Sem publicação para esta consulta"})).toBeVisible();
  await page.getByLabel("Exercício").selectOption("2025");
  await expect(page.getByTestId("amount-paid")).toHaveText("R$ 8.008.000,00");
  await page.getByLabel("Medida da tabela").selectOption("authorized");
  await expect(page).toHaveURL(/stage=authorized/);
  await noPageOverflow(page);
  await accessible(page);
});

test("diretório e painel estadual: navegação, busca, conta e ausência",async({page})=>{
  await page.goto("?view=states&year=2025&period=6");
  await expect(page.locator(".state-tile")).toHaveCount(27);
  await expect(page.getByRole("progressbar")).toHaveAttribute("value","1");
  await noPageOverflow(page);
  await touchTargets(page);
  await page.getByLabel("Buscar por estado ou sigla").fill("Parana");
  await page.getByRole("link",{name:/PR Paraná Dados de teste disponíveis/}).click();
  const heading=page.getByRole("heading",{name:"Paraná",exact:true});
  await expect(heading).toBeFocused();
  await expect(page.getByRole("cell",{name:"R$ 0,10",exact:true})).toBeVisible();
  await expect(page.getByTestId("state-expense_paid")).toHaveText("R$ 60,05");
  await expect(page.getByTestId("state-revenue_realized")).toHaveText("R$ 110,10");
  await expect(page.getByRole("cell",{name:"110,10%",exact:true})).toBeVisible();
  const evidence=page.locator(".state-metric").filter({has:page.getByTestId("state-expense_paid")});
  await expect(evidence.getByText("60,1% da dotação atualizada")).toBeVisible();
  await evidence.getByText("Fonte do indicador").click();
  await evidence.getByRole("link",{name:"Consultar conta no demonstrativo"}).click();
  await expect(page).toHaveURL(/account=DespesasExcetoIntraOrcamentarias/);
  await expect(page.getByTestId("state-expense_paid")).toHaveText("R$ 60,05");
  const table=page.getByRole("region",{name:"Células do RREO"});
  await noTableOverflow(table);
  await noPageOverflow(page);
  if(small(page)){
    const labels=table.locator(".mobile-label",{hasText:"Valor informado"});
    await expect(labels).toHaveCount(5);
    for(const label of await labels.all())await expect(label).toBeVisible();
  }
  await openFilters(page);
  await page.getByLabel("Código da conta").fill("NAOEXISTE");
  await page.getByRole("button",{name:"Filtrar conta"}).click();
  await expect(page.getByText("Nenhuma célula corresponde ao filtro.")).toBeVisible();
  await expect(page.getByTestId("state-expense_paid")).toHaveText("R$ 60,05");
  await page.getByLabel("Código da conta").fill("");
  await page.getByRole("button",{name:"Filtrar conta"}).click();
  await expect(page.getByRole("cell",{name:"R$ 0,10",exact:true})).toBeVisible();
  await page.getByLabel("Unidade federativa").selectOption("SP");
  await expect(page.getByRole("heading",{name:"São Paulo",exact:true})).toBeVisible();
  await expect(page.getByRole("heading",{name:"Sem publicação para esta consulta"})).toBeVisible();
  await expect(page.getByRole("cell",{name:"R$ 0,10",exact:true})).toHaveCount(0);
  await page.getByLabel("Unidade federativa").selectOption("PR");
  await expect(page.getByRole("cell",{name:"R$ 0,10",exact:true})).toBeVisible();
  await accessible(page);
  await page.getByRole("navigation",{name:"Localização"}).getByRole("link",{name:"Estados e DF"}).click();
  await expect(page.getByRole("heading",{name:"Orçamentos estaduais"})).toBeFocused();
  await noPageOverflow(page);
});

test("valores longos, versão, redimensionamento, evidências e foco",async({page})=>{
  // Fixture de estresse visual: deliberadamente maior que os valores sintéticos normais.
  // Mesmo contrato real e mesmos resultados; apenas um valor/rótulo é trocado no navegador.
  const huge="987654321098765432109876.54";
  await page.route("**/api/v1/states/PR/2025/rreo/6/cells**",async route=>{
    const response=await route.fetch();
    if(!response.ok()){await route.fulfill({response});return;}
    const data=await response.json();
    if(data.cells.length){data.cells[0].value=huge;data.cells[0].rotulo="Rótulo longo "+ "ABCDE".repeat(24);}
    await route.fulfill({response,json:data});
  });
  await page.goto("?view=state&year=2025&uf=PR&period=6");
  const value=page.getByRole("cell",{name:"R$ 987.654.321.098.765.432.109.876,54",exact:true});
  await expect(value).toBeVisible();
  await expect(page).toHaveURL(/version=siconfi-/);
  const saved=page.url();
  const table=page.getByRole("region",{name:"Células do RREO"});
  await noTableOverflow(table);
  await noPageOverflow(page);
  // Resize is purely presentational: same selection and no loss of value.
  const width=page.viewportSize()!.width;
  await page.setViewportSize(width<=700?{width:1024,height:768}:{width:320,height:720});
  await expect(value).toBeVisible();
  await expect(page).toHaveURL(saved);
  await noPageOverflow(page);
  await noTableOverflow(table);
  if(small(page))await expect(page.getByLabel("Exercício")).not.toBeVisible();
  else await expect(page.getByLabel("Exercício")).toBeVisible();

  const trigger=page.getByRole("button",{name:"Ver evidências da publicação"});
  await trigger.focus();
  await trigger.press("Enter");
  const dialog=page.getByRole("dialog",{name:"Evidências da publicação"});
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("SHA-256 do manifesto")).toBeVisible();
  const close=dialog.getByRole("button",{name:"Fechar evidências"});
  await expect(close).toBeFocused();
  await dialog.evaluate(el=>{el.scrollTop=el.scrollHeight;});
  await expect(close).toBeInViewport();
  await close.click();
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();
  await noPageOverflow(page);
});

test("catálogo de publicações e versão histórica em qualquer dispositivo",async({page})=>{
  await page.goto("?view=sources&year=2025");
  await expect(page.getByRole("heading",{name:"Fontes e publicações"})).toBeVisible();
  await expect(page.getByRole("link",{name:"Consultar versão histórica"})).toBeVisible();
  await noPageOverflow(page);
  await touchTargets(page);
  await page.getByRole("link",{name:"Consultar versão histórica"}).click();
  await expect(page.getByRole("heading",{name:"Orçamento federal"})).toBeFocused();
  await expect(page.getByText("40.000 registros")).toBeVisible();
  await noPageOverflow(page);
  await noTableOverflow(page.getByRole("region",{name:"Tabela de despesas por função"}));
});

test("comparação e evolução: zero, ausência e versão reproduzível",async({page})=>{
  await page.goto("?view=states&year=2025&period=5");
  const submenu=page.getByLabel("Consulta",{exact:true});
  if(await submenu.isVisible())await submenu.selectOption({label:"Comparar UFs"});
  else await page.getByRole("link",{name:"Comparar UFs"}).click();
  await expect(page.getByRole("heading",{name:"Comparar estados"})).toBeFocused();
  const compare=page.getByRole("region",{name:"Comparação por unidade federativa"});
  await expect(compare.getByRole("row")).toHaveCount(28);
  const row=(region:Locator,name:string)=>region.getByRole("row").filter({has:page.getByRole("rowheader",{name,exact:true})});
  const pr=row(compare,"Paraná (PR)"),sp=row(compare,"São Paulo (SP)"),ac=row(compare,"Acre (AC)");
  await expect(pr.getByText("R$ 50,00",{exact:true})).toBeVisible();
  await expect(sp.getByText("R$ 0,00",{exact:true})).toBeVisible();
  await expect(ac.getByText("Sem publicação",{exact:true})).toBeVisible();
  await page.getByLabel("Indicador da comparação").selectOption("pct_expense_paid");
  await expect(page).toHaveURL(/measure=pct_expense_paid/);
  await expect(pr.getByText("50,0%",{exact:true})).toBeVisible();
  await noPageOverflow(page);await noTableOverflow(compare);await touchTargets(page);await accessible(page);
  await pr.getByRole("link",{name:"Evolução · PR"}).click();
  await expect(page.getByRole("heading",{name:"Evolução histórica"})).toBeFocused();
  const periods=page.getByRole("region",{name:"Evolução em 2025"});
  const years=page.getByRole("region",{name:"Mesmo 5º bimestre entre exercícios mapeados"});
  await expect(periods.getByRole("row")).toHaveCount(7);
  await expect(row(periods,"5º bimestre").getByText("50,0%",{exact:true})).toBeVisible();
  await expect(row(periods,"6º bimestre").getByText("60,1%",{exact:true})).toBeVisible();
  await expect(row(periods,"1º bimestre").getByText("Sem publicação",{exact:true})).toBeVisible();
  await expect(row(years,"2026").getByText("72,0%",{exact:true})).toBeVisible();
  await noPageOverflow(page);await noTableOverflow(periods);await noTableOverflow(years);await accessible(page);
  await row(years,"2026").getByRole("link",{name:"Ver versão · PR"}).click();
  await expect(page.getByTestId("state-expense_paid")).toHaveText("R$ 72,00");
  await expect(page).toHaveURL(/version=siconfi-/);
});
