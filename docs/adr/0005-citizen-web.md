# ADR-0005 — Primeira interface cidadã

**Status:** implementação experimental e homologação automatizada; não publicada na internet.

## Decisão

- React, TypeScript e Vite em `apps/web` (Node 24, versões exatas e lockfile npm). Código AGPL-3.0. Sem dependência de conta, cookie de aplicativo, telemetria, imagens/fonts externas ou analytics. CSS e elementos nativos acessíveis; gráficos de barras CSS com valores e tabela textual. Evita antecipar bibliotecas adicionais de rotas, cache de cliente e visualização até surgir necessidade comprovada.
- Visões realmente suportadas pelo contrato: federal OFSS (PLOA, autógrafo, LOA, dotação autorizada, empenhado, liquidado e pago), funções e filtro pela função, estados/DF e RREO Anexo 01 por exercício/bimestre, conta exata e paginação, catálogo de versões e evidências. Valores ausentes permanecem "Não disponível", nunca zero. Nenhuma soma do RREO, extrapolação de UFs, associação de transferências, comparativo temporal incompatível ou inferência de pisos legais. Percentual pago/autorizado calculado apenas com numerador não negativo e denominador positivo na mesma consulta.
- Monetário decimal validado na fronteira HTTP, parse em BigInt de centavos, formatação BRL sem aproximação binária. Barras são relativas ao maior valor positivo exibido. A interface não confia em HTML vindo da API, não injeta marcação e só abre links HTTPS.
- Navegação com parâmetros de consulta, History API e links normais, suportando voltar/avançar e compartilhamento. Exercício inicial 2027 por objetivo do projeto, não afirma disponibilidade de dados. Consulta ativa fixa versão ao receber a resposta, preservada nos próximos filtros; troca de escopo solta a versão; catálogo leva a consultas históricas. Sinalização de versão ativa mais recente quando presente na primeira página consultada do catálogo (catálogo paginado, sem polling). O frontend invalida estado por chave semântica e aborta/ignora respostas antigas, sem exibir valores de outro recorte sob título novo. Sem dados aprovados, estado vazio ou erro explícito; sem fallback da rota de fixtures. O build público recusa respostas sintéticas inclusive se uma API de teste for configurada incorretamente. Build experimental de homologação habilita sintéticos com aviso persistente.
- Origem única, URL base configurável `PLOA_WEB_BASE` (por exemplo /ploa/). Build estático, sem runtime Node em produção. Vite preview/transporte somente homologação; servidor/reverse proxy de produção, segurança de headers, cache/CDN e política de correções ficam para etapa de implantação. Rota de API deve permanecer distinta de HTML. API conserva limites e cache HTTP.

## Critérios de teste

Unitários de formatação, porcentagem, URL, validação do contrato; typecheck e build reproduzível. E2E Playwright e axe com API FastAPI/DuckDB real e catálogo sintético efêmero, incl. consulta, versão, funções, proveniência, revisão histórica, ausência, filtro de conta, isolamento de resposta tardia, erros, viewport 320/390 px, e build público sem modo sintético. Orçamento de JavaScript comprimido: 150 KiB gzip. Axe é verificação parcial, não certificação WCAG 2.2 AA; testes manuais adicionais antes de produção.

## Limitações e próximas etapas

Não são ainda um extrator de PLOA 2027, catálogo jurídico, painel de receitas, drilldown de ação, cálculo de execução OI/RAP ou consolidador estadual. A API carrega somente o que estiver aprovado e ativado. Não há publicação oficial ativa. Precisamos validar a cobertura, detalhamento, paginação extensa de catálogo, usabilidade manual/reflow em outros tamanhos, teclados/leitores de tela reais, política de retirada e carga de longa duração. Não foi criada hospedagem, compra ou alteração da VPS.

## Referências

- [ADR-0004](0004-public-read-api.md)
- https://www.w3.org/TR/WCAG22/
- https://vite.dev/guide/build.html
- https://playwright.dev/docs/accessibility-testing
