# ADR-0008 — Interface web responsiva em celular, tablet e desktop

**Status:** aceito · 25/12/2026

## Contexto e decisão

Bruno explicitou que a interface deve estar adaptada para uso no celular e no desktop/browser. O produto é uma única aplicação web responsiva React/TypeScript no futuro caminho /ploa/; não há necessidade de manter dois frontends, criar apps nativos ou contratar infraestrutura. Preservar navegação geográfica por UF, grátis e sem cadastro, dados monetários exatos, fontes e URLs reproduzíveis. Identidade visual própria.

- Layout adaptativo CSS, com controles principais de pelo menos 44×44 CSS px, navegação de três destinos sempre visível e áreas de interação com toque. Filtros em bloco compacto recolhível até 700 px; ano/UF/bimestre/conta e condição de versão visíveis mesmo quando recolhidos; em desktop os mesmos controles permanecem abertos. O CSS só muda apresentação: redimensionar não muda seleção, dados ou API. Altura reduzida e orientação horizontal também são contempladas.
- Uma única tabela semântica, com cabeçalhos de coluna e de linha e roles explícitos preservados no layout de lista móvel; os rótulos duplicados apenas visualmente são aria-hidden. Exibir todas as colunas e valores exatos, incluindo ausências e textos longos, sem exigir rolagem horizontal nas tabelas testadas. Desktop mantém leitura tabular. Nenhuma imagem monetária, gráfico rasterizado, fonte remota ou dependência frontend adicionada.
- Ao navegar entre vistas, foco vai ao título e a página volta ao topo; filtros e seleção de medida não causam salto. Diálogo de evidências tem cabeçalho fixo durante rolagem interna, fechamento por botão/Escape e restauração de foco. 
- Adotar como referência de engenharia o reflow a 320 CSS px da [WCAG 2.2 SC 1.4.10](https://www.w3.org/WAI/WCAG22/Understanding/reflow) e tamanho de alvos principais superior ao mínimo de [SC 2.5.8](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum). A suíte automática não equivale a homologação WCAG 2.2 AA, leitor de tela manual ou aparelhos reais.

## Testes e limites de infraestrutura

A suíte Playwright original (10 jornadas) continua intacta. Nova matriz de quatro jornadas em sete perfis: Android Chromium 320×720 e 360×800, iPhone WebKit 390×844, telefone horizontal WebKit 667×375, tablet WebKit 768×1024, Firefox desktop 1280×800 e Chromium desktop 1440×900. Redimensiona para 320/1024 px na mesma consulta; valida data/versão, todas as colunas, página e tabela sem overflow, alvos principais, foco, modal, filtros, busca federativa, fonte histórica e axe nos fluxos federal/estadual. Fixture deliberadamente extrema no navegador testa um valor de 24 dígitos inteiros e rótulo sem quebras com contrato monetário idêntico — não é valor real. Playwright utiliza [emulação de dispositivos](https://playwright.dev/docs/emulation) e os [browsers compatíveis com sua versão](https://playwright.dev/docs/browsers); WebKit em Linux não é teste nativo do Safari/iOS nem Firefox/Chromium equivalem a todos os browsers distribuídos.

O backend de E2E é exclusivamente sintético, com trava de entrada por variável explícita e verificação de que todas as versões do catálogo são sintéticas. Em CI, os sete perfis compartilham loopback, portanto o servidor de navegador tem limites de teste de 100 req/s por cliente/global e burst 200, para evitar confundir rate limit com defeito de layout. As rotas de produção, o entrypoint normal, os testes de rate limit HTTP e a homologação de escala permanecem inalterados. Nenhum deploy ou compra. Sem duplicar chamadas por viewport, serviços pagos, PWA ou código nativo. O app público continua bloqueando respostas sintéticas.

## Critérios de aceite

- Testes unitários de resumo e trava do servidor E2E com red/green; build sem novas dependências, JS comprimido <=150 KiB.
- CI de domínio e infraestrutura e todos os 38 testes de navegador (10 originais + 28 responsivos) aprovados antes da integração na main; regressão depois da integração.
- Rever falhas de geometria, acessibilidade, semântica e foco; não ocultar dados para eliminar overflow nem afrouxar asserts para maquiar falhas. Ainda validar em dispositivos reais e com leitores de tela antes de declarar conformidade completa. 
