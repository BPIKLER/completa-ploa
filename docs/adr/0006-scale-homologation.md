# ADR-0006 — Homologação de escala e dimensionamento de tráfego

**Status:** benchmark isolado. Não representa implantação ou certificação de capacidade mensal.

## Hipóteses explícitas

- "Acesso" interpretado como visita/sessão, não request nem pessoa única. 30 dias, 5 requisições API/visita, multiplicador de pico 20x, inicialmente sem CDN. São hipóteses sem telemetria de visitantes. A primeira visualização da tela utiliza listagem, consulta ativa e consulta fixada; filtros adicionais, estado, evidência e sessões que abandonam cedo alteram a média. Sensibilidade de 3–10 requisições/visita e 10x–50x da média é apropriada.
- Fórmula de pico de origem: visitas × requests/visita ÷ (30 × 86400) × fator de pico × (1 − fração de hits na borda). Arredondamento para cima apenas no alvo de teste. 100k / 500k / 1M: 4 / 20 / 39 RPS. Hipótese 80% de hits CDN para 1M: 8 RPS de origem. O cache de resultados DuckDB não elimina requisições HTTP e não é equivalente a CDN.
- SLO inicial de engenharia: ≥99% de respostas 200 válidas e p95 bem-sucedido ≤500 ms na origem isolada (inclui fila do driver; não inclui internet real ou renderização no navegador). 429, 503, erro de transporte/contrato ou drop do gerador não contam como sucesso. A meta não é contrato de nível de serviço de produção.

## Benchmark reproduzível

O catálogo é criado exclusivamente com material sintético, em diretório novo: 4 exercícios federais ×80k + histórico 40k = 360k linhas; 27 UFs ×2 bimestres ×690 células = 37.260 células, 59 versões publicadas de teste, 58 ativas. Não copiar fontes reais para execução de carga. Nenhuma partição é aprovada para produção pelo teste. Dados repetitivos sintéticos são mais compressíveis, menos heterogêneos e podem exigir menos I/O do que dados reais; o número de versões e recortes é maior que no smoke anterior, mas não é inventário integral.

O workflow com dois perfis usa imagem real da API, rede interna Docker (sem porta publicada), catálogo read-only e usuário não-root, 0,5 vCPU/384 MiB para API e driver separado de 1 vCPU/256 MiB. O entrypoint padrão não é alterado. Entry point de teste exige sinalizador, marcador de catálogo e checagem de natureza sintética em todas as versões; métricas internas somente nesse servidor. A configuração experimental de 60/s não altera defaults públicos (20/s, burst 120, 2/s por cliente, burst 60). O cliente de CI tem IP de rede conhecido e é o único proxy confiável explícito; endereços RFC 5737 simulam clientes distintos. Não copiar essa configuração de confiança para produção.

- 24 consultas distintas a 12/s, cache de resultado inicialmente vazio; repetir exatamente as mesmas chaves. Verificar misses/hits, sem presumir cache frio do sistema operacional. A fase fria concorrente mede também fila do slot analítico.
- Perfil atual: 4 RPS por 30s, 20 RPS por 45s, 39 RPS por 45s e 8 RPS por 30s. Intervalo de 7s entre fases, cache de resultado preservado. Mix com seed fixa: 20% catálogo paginado, 40% visões iniciais (federal e estadual), 25% filtros/páginas, 10% proveniência, 5% histórico. Ao final verificar 429 por IP e outro cliente ainda atendido.
- Perfil elevado: mesmas provas frio/quente, 39 RPS por 45s. Medição de alternativa de proteção, não recomendação para elevar o limite sem avaliação. Cache e seletor de tráfego podem estar em estado diferente do último perfil atual; não tratar como experimento A/B controlado de hardware.
- Driver de chegada aberta, agenda independente da conclusão. Fila/threads limitadas; quedas por saturação do driver explicitadas. Requisições repetidas usam conexão HTTP por worker, sem retry automático. Latência p50/p95/p99 pelo método nearest-rank; reportar latência de sucesso separada de toda tentativa. Validação de resultado e contrato sintético. Atribuir cache hits/misses somente a consultas analíticas, não a todos os endpoints. O relatório usa bytes de corpo JSON sem compressão nem TLS.
- Métricas cgroup v2 amostradas a cada segundo: memória atual, pico cumulativo, CPU média/pico amostrado, throttling e I/O quando disponível; ausência é null, não zero. O RSS de processo é pico cumulativo Linux; cgroup inclui page cache. Validar CPU quota e memória limite reais, integridade dos contratos, ausência de OOM, prova cache frio/quente e cenário básico dentro do SLO. Cenários de estresse podem ser válidos e não qualificados; registrar explicitamente. Não usar CI verde como sinônimo de capacidade.
- 80% edge é modelo, testado como volume equivalente de origem, sem CDN implantada, sem resposta sintética cacheável, sem medir hit de CDN ou compressão. A política HTTP para dados oficiais e a distribuição de visitas determinarão os hits reais. Filas, rede, TLS, CDN edge, purge, redirects e outros serviços do Adão não estão no benchmark. Duração curta não garante estabilidade mensal; próximos passos: teste prolongado, catálogo representativo em tamanho/grão, correções de segurança, backup/restauração e validação do host, com autorização antes de deploy.

Execução em runners padrão de repositório público mediante PR/push nos caminhos pertinentes ou manual. Sem agendamento, sem custo adicional contratado, sem acesso a adao. Logs contêm somente dados sintéticos e métricas; o catálogo temporário é descartado ao final. `LOAD_CONTEXT`, `LOAD_PHASE` e `LOAD_SUMMARY` são JSON auditáveis.

## Referências técnicas

- [ADR-0003](0003-analytical-catalog.md), [ADR-0004](0004-public-read-api.md) e [ADR-0005](0005-citizen-web.md).
- https://docs.docker.com/engine/containers/resource_constraints/
- https://docs.kernel.org/admin-guide/cgroup-v2.html
- https://www.uvicorn.org/settings/ (proxy headers, allowlist).
