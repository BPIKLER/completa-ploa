# ADR-0007 — Diretório federativo e inventário estadual

**Status:** aceito · 25/12/2026

## Contexto e decisão

A navegação estadual deve seguir a lógica territorial de seleção rápida do aplicativo Resultados do TSE (referência funcional, não cópia de identidade visual, marcas ou interface). Estados e DF é uma tela nacional de escolha, contendo as 27 UFs em cinco regiões, busca local por sigla/nome (insensível a acentos e caixa), exercício e bimestre. Cada estado tem um painel independente, URL reproduzível e link para voltar ao diretório; os dados não são misturados ou somados entre entes. O foco inicial continua em RREO Anexo 01; um relatório de execução não equivale à proposta ou à lei orçamentária estadual completa. A expansão para PLOA/LOA, outras classificações e anexos requer contratos e fontes específicos.

- [TSE — aplicativos da Justiça Eleitoral](https://www.tse.jus.br/eleicoes/aplicativos-justica-eleitoral)
- [Tesouro Nacional — API SICONFI](https://apidatalake.tesouro.gov.br/docs/siconfi/)

## Contratos de cobertura

`GET /api/v1/states/{year}/rreo/{period}/coverage` consulta um snapshot do registro local; valida manifestos de versões ativas deste recorte. A resposta contém 27 UFs, contagem de disponíveis, versão, quantidade de células e data de publicação para as disponíveis. Candidatas, apenas revisadas, históricas não ativas, sintéticas em produção e demais exercícios/bimestres não compõem cobertura. Ausência não é zero nem significa que o ente deixou de publicar na origem. Catálogo indisponível/corrompido falha fechado com 503; o diretório conserva os links, mas não afirma ausência de publicação. Sem consulta externa, DuckDB ou 27 requisições HTTP por tela; ETag e TTL de cache compartilhado 300 s, modo sintético no-store. A informação de disponibilidade é indicativa, sujeita ao cache e à validação completa no momento da consulta do painel. A UI valida completude, unicidade, escopo e natureza do payload, nunca utiliza versão de outro ente. O painel usa cobertura para identificar versão ativa sem depender da primeira página do catálogo.

## Inventário candidato de fontes reais

O workflow de fontes reais na main amplia o smoke SICONFI de Paraná para todas as 27 UFs no 6º bimestre de 2025 (recorte histórico fixo). Captura serial, intervalo 1,1 s entre estados e páginas, limite 10 páginas ou 5.000 células/página, 8 MiB por página, sem requisição iniciada pelo visitante. Cota padrão do catálogo 512 MiB. Cada versão candidata valida escopo do ente, ano, período, anexo, unicidade e valores; verifica arquivos e compara cada célula DuckDB paginada com o JSON original retido. Logs por UF distinguem candidato, resposta vazia válida (com recibos) e falha de fonte/contrato; falhas não são substituídas por zero. A execução tenta todas as UFs e falha se qualquer captura/reconciliação falhar. Não transforma candidatos em publicações ativas e não testa independentemente a correção contábil das declarações. O runner descarta o acervo ao terminar; os logs documentam recibos, não constituem retenção durável das fontes. Aprovação editorial e retenção original continuam pendentes.

## Homologação e impacto

A CI sintética verifica cobertura: 27 UFs completas, versões ativas, escopo e isolamento de históricos, candidatos e sintéticos, erro de catálogo/validação/ETag; reconciliação e ausência/falha de fontes injetadas; UX desde o diretório até UF e filtros, volta, ausência, erro e build público. Testes de acessibilidade automatizados e reflow mobile. O gerador de escala inclui 10% de cobertura (antes era 20% catálogo, agora 10%), verifica a versão esperada por UF; classifica exceções de transporte sem mensagens/dados sensíveis, sem reenvio, para investigar a issue #7. Os resultados de carga não são diretamente comparáveis ao mix anterior. Limites públicos preservados. Nenhuma alteração no Adão, contratação ou deploy.
