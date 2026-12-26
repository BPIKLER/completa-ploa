# ADR-0012 — Prioridade à experiência individual e interface analítica

**Data:** 2026-12-26. **Status:** aprovado pelo direcionamento do usuário; implementação incremental.

## Decisão

A primeira utilização será individual. Priorizar produto, usabilidade e filtros,
sem aguardar homologação de carga. Manter React/TypeScript/Vite, FastAPI,
DuckDB/Parquet e catálogo existente. Não acrescentar serviços, filas, contêineres
ou assinaturas; não alterar a VPS Adão.

- Navegação lateral desktop, adaptação a tablet/celular, painéis analíticos,
  tabelas responsivas e valores exatos. Filtros de recorte em um painel
  recolhível, com resumo, restauração de refinamentos e link da consulta.
- Diretório de UFs com busca sem acento, região e disponibilidade; comparação
  com região, busca, ordem por valor ou nome e disponibilidade do indicador.
  Ausências nunca são zero. A ordenação não é ranking de desempenho.
- Fonte fixa: tela de prévia documental PR 2026 baseada **somente** no recibo
  auditado versionado no repositório. Identificada como candidata, não publicada,
  sem API e sem alterar o registro de publicação; filtros receita/despesa
  e recorte legal, composição, execução RREO separada e fontes. Quando os
  documentos oficiais forem revisados e os adaptadores expandidos, substituir
  essa prévia por consulta de versões efetivamente publicadas.
- Uso individual em loopback: script inicia FastAPI e Vite preview, sem Docker.
  O catálogo inicial pode estar vazio; não inventar dados e não aprovar
  automaticamente. Não usar Vite preview em produção pública.
- O workflow de carga permanece disponível manualmente. Jobs que constroem
  ou iniciam Docker, benchmark de infraestrutura e matriz de navegadores
  passam a executar apenas por workflow_dispatch. Pequenos contratos e
  compilação continuam automáticos, sem bloquear o desenvolvimento por
  capacidade. Preservar fixtures, testes existentes e limites públicos.

## Limites

Não há deploy público ou ativação de dados. A tela legal fixa cobre só PR 2026;
o restante continua dependente do catálogo revisado, inclusive todos os
indicadores SIOP/SICONFI. Não alegar homologação de carga, navegadores reais
ou estabilidade de produção a partir da prévia ou do build.

## Retomar antes de ampliar tráfego

Homologar em ambiente isolado, carga prolongada e picos, capacidade da VPS
em coexistência, observabilidade, cache, filas se justificadas, backup,
contenção de recursos e matriz de acessibilidade/navegadores. Não remover
o código de teste; reativar gatilhos conforme demanda e critério.
