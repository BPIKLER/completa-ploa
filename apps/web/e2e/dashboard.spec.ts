import {test,expect} from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("versão sintética federal fixada, filtro, história e proveniência",async({page})=>{
  await page.goto("?view=federal&year=2025");
  await expect(page.getByRole("heading",{name:"Orçamento federal"})).toBeVisible();
  await expect(page.getByText("DADOS SINTÉTICOS — apenas homologação")).toBeVisible();
  await expect(page.getByTestId("amount-paid")).toHaveText("R$ 8.008.000,00");
  await expect(page).toHaveURL(/version=siop-/);
  const active=page.url();
  await expect(page.getByRole("heading",{name:"Etapas da despesa"})).toBeVisible();
  await page.getByLabel("Medida da tabela").selectOption("proposed");
  await expect(page).toHaveURL(/stage=proposed/);
  await page.getByRole("button",{name:"Ver evidências da publicação"}).click();
  await expect(page.getByRole("heading",{name:"Evidências da publicação"})).toBeVisible();
  await expect(page.getByText("fixture:synthetic",{exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Fechar evidências"}).click();
  await page.getByLabel("Função / área",{exact:true}).selectOption({index:1});
  await page.getByRole("button",{name:"Aplicar e ver resultados"}).click();
  await expect(page).toHaveURL(/function=\d{2}/);
  await page.goBack();
  await expect(page).not.toHaveURL(/function=/);
  await page.goto(active);
  await expect(page.getByTestId("amount-paid")).toHaveText("R$ 8.008.000,00");
  const results=await new AxeBuilder({page}).withTags(["wcag2a","wcag2aa","wcag21aa"]).analyze();
  expect(results.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)}))).toEqual([]);
});

test("RREO estadual mostra células e preserva ausência sem somar",async({page})=>{
  await page.goto("?view=state&year=2025&uf=PR&period=6");
  await expect(page.getByRole("heading",{name:"Paraná",exact:true})).toBeVisible();
  await expect(page.getByRole("cell",{name:"R$ 0,10"})).toBeVisible();
  await expect(page.getByRole("rowheader",{name:/Conta de teste/})).toBeVisible();
  await expect(page.getByText("Os valores das células não são somados.")).toBeVisible();
  await page.getByLabel("Código da conta").fill("NAOEXISTE");
  await page.getByRole("button",{name:"Filtrar conta"}).click();
  await expect(page.getByText("Nenhuma célula corresponde ao filtro.")).toBeVisible();
  await page.getByLabel("Unidade federativa").selectOption("SP");
  await expect(page.getByRole("heading",{name:"Sem publicação para esta consulta"})).toBeVisible();
  await expect(page.getByRole("cell",{name:"R$ 0,10"})).toHaveCount(0);
});

test("catálogo, versão histórica e consulta sem publicação",async({page})=>{
  await page.goto("?view=sources&year=2025");
  await expect(page.getByRole("heading",{name:"Fontes e publicações"})).toBeVisible();
  await expect(page.getByText("Histórica",{exact:true})).toBeVisible();
  await page.getByRole("link",{name:"Consultar versão histórica"}).click();
  await expect(page.getByRole("heading",{name:"Orçamento federal"})).toBeVisible();
  await expect(page.getByText("40.000 linhas técnicas")).toBeVisible();
  await page.goto("?view=federal&year=2027");
  await expect(page.getByRole("heading",{name:"Sem publicação para esta consulta"})).toBeVisible();
  await expect(page.getByTestId("amount-paid")).toHaveCount(0);
});

test("mobile 320 e 390 px: sem overflow da página, navegação acessível",async({page})=>{
  await page.setViewportSize({width:320,height:800});
  await page.goto("?view=federal&year=2025");
  await expect(page.getByTestId("amount-paid")).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
  await page.getByRole("link",{name:"Estados e DF",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Orçamentos estaduais"})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();
});

test("erro de API e respostas tardias não mostram números sob filtro errado",async({page})=>{
  await page.route("**/api/v1/federal/2025/overview**",async route=>{
    await new Promise(resolve=>setTimeout(resolve,300));
    // Passa pela API real; a consulta deve ser abortada/ignorada ao mudar o ano.
    try {await route.continue();} catch { /* Navegação cancelada. */ }
  });
  await page.goto("?view=federal&year=2025");
  await page.getByLabel("Exercício").selectOption("2027");
  await expect(page.getByRole("heading",{name:"Sem publicação para esta consulta"})).toBeVisible();
  await expect(page.getByTestId("amount-paid")).toHaveCount(0);
  await page.route("**/api/v1/federal/2027/overview**",route=>route.fulfill({status:503,body:"{}"}));
  await page.reload();
  await expect(page.getByText("Dados temporariamente indisponíveis.",{exact:true})).toBeVisible();
  await expect(page.getByRole("button",{name:"Tentar novamente"})).toBeVisible();
});

test("build público recusa dados sintéticos mesmo com API de teste",async({page})=>{
  const url=process.env.PLOA_WEB_PROD_URL;
  test.skip(!url,"URL do build público não configurada");
  await page.goto(url+"?view=federal&year=2025");
  await expect(page.getByRole("heading",{name:"Sem publicação para esta consulta"})).toBeVisible();
  await expect(page.getByText("DADOS SINTÉTICOS — apenas homologação")).toHaveCount(0);
  await expect(page.getByTestId("amount-paid")).toHaveCount(0);
});

test("URL inválida não substitui a versão consultada",async({page})=>{
  const requests:string[]=[];
  page.on("request",request=>{if(request.url().includes("/api/v1/"))requests.push(request.url());});
  await page.goto("?view=federal&year=2025&version=../invalida");
  await expect(page.getByRole("heading",{name:"Link de consulta inválido"})).toBeVisible();
  expect(requests).toEqual([]);
  await expect(page.getByTestId("amount-paid")).toHaveCount(0);
  await page.getByRole("button",{name:"Iniciar nova consulta"}).click();
  await expect(page).toHaveURL(/year=2027/);
  await expect(page.getByRole("heading",{name:"Sem publicação para esta consulta"})).toBeVisible();
});


test("diretório federativo agrupa 27 UFs e abre painel específico, com cobertura por recorte",async({page})=>{
  await page.goto("?view=states&year=2025&period=6");
  await expect(page.getByRole("heading",{name:"Orçamentos estaduais"})).toBeVisible();
  await expect(page.getByRole("region",{name:"Região Sul"})).toBeVisible();
  await expect(page.locator(".state-tile")).toHaveCount(27);
  await expect(page.getByRole("progressbar",{name:"Cobertura de publicações"})).toHaveAttribute("value","1");
  await expect(page.getByText("26 sem publicação neste recorte")).toBeVisible();
  const results=await new AxeBuilder({page}).withTags(["wcag2a","wcag2aa","wcag21aa"]).analyze();
  expect(results.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)}))).toEqual([]);
  await page.getByLabel("Buscar por estado ou sigla").fill("Parana");
  await expect(page.locator(".state-tile")).toHaveCount(1);
  await page.getByRole("link",{name:/PR Paraná Dados de teste disponíveis/}).click();
  await expect(page.getByRole("heading",{name:"Paraná",exact:true})).toBeVisible();
  await expect(page.getByRole("cell",{name:"R$ 0,10"})).toBeVisible();
  await expect(page).toHaveURL(/uf=PR.*version=siconfi-/);
  const breadcrumb=page.getByRole("navigation",{name:"Localização"});
  await breadcrumb.getByRole("link",{name:"Estados e DF"}).click();
  await expect(page).toHaveURL(/view=states&year=2025&period=6$/);
  await page.getByLabel("Buscar por estado ou sigla").fill("SP");
  await page.getByRole("link",{name:/SP São Paulo Sem publicação/}).click();
  await expect(page.getByRole("heading",{name:"São Paulo",exact:true})).toBeVisible();
  await expect(page.getByRole("heading",{name:"Sem publicação para esta consulta"})).toBeVisible();
  await expect(page.getByRole("cell",{name:"R$ 0,10"})).toHaveCount(0);
  await page.goBack();
  await expect(page.getByRole("heading",{name:"Orçamentos estaduais"})).toBeVisible();
  await page.getByLabel("Bimestre").selectOption("4");
  await expect(page.getByRole("progressbar",{name:"Cobertura de publicações"})).toHaveAttribute("value","0");
  await expect(page.getByText("27 sem publicação neste recorte")).toBeVisible();
});

test("falha de cobertura não confunde indisponibilidade técnica com ausência de publicação",async({page})=>{
  await page.route("**/api/v1/states/2025/rreo/6/coverage",route=>route.fulfill({status:503,body:"{}"}));
  await page.goto("?view=states&year=2025&period=6");
  await expect(page.getByText("Não foi possível verificar a cobertura. Você ainda pode selecionar uma UF.")).toBeVisible();
  await expect(page.locator(".state-tile")).toHaveCount(27);
  await expect(page.getByText("Cobertura não verificada",{exact:true})).toHaveCount(27);
  await expect(page.getByText("Sem publicação",{exact:true})).toHaveCount(0);
  await page.unroute("**/api/v1/states/2025/rreo/6/coverage");
  await page.getByRole("button",{name:"Tentar novamente"}).click();
  await expect(page.getByRole("progressbar",{name:"Cobertura de publicações"})).toHaveAttribute("value","1");
});

test("diretório público não divulga cobertura sintética",async({page})=>{
  const url=process.env.PLOA_WEB_PROD_URL;
  test.skip(!url,"URL do build público não configurada");
  await page.goto(url+"?view=states&year=2025&period=6");
  await expect(page.getByText("Não foi possível verificar a cobertura. Você ainda pode selecionar uma UF.")).toBeVisible();
  await expect(page.getByText("Dados de teste disponíveis",{exact:true})).toHaveCount(0);
  await expect(page.getByRole("progressbar")).toHaveCount(0);
});
