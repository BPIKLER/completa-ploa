# ADR-0004 — API pública e publicação controlada

**Status:** implementada em homologação; nenhuma publicação oficial ativada.

## Contexto

Não transformar automaticamente uma captura em uma afirmação oficial. Manter API gratuita, sem conta, somente leitura, com memória e disco limitados. O serviço HTTP não acessa diretamente as fontes durante uma consulta.

## Decisão

1. Catálogo v2 representa explicitamente `data_kind`: `source` ou `synthetic`; a classificação compõe a versão analítica. A versão v1 continua consultável pelo operador, mas exige nova captura v2 antes de publicação. Uma assinatura de integridade não implica qualidade semântica, autorização de redistribuição ou revisão independente.
2. Registry JSON local, atualizado atomicamente sob lock do catálogo, com limite de 2 MiB e sujeito à cota de disco. O operador deve registrar responsável, justificativa e referência pública auditável de uma revisão humana concluída. A aprovação vincula o hash do manifesto e verifica a evidência local. Uma segunda operação ativa a versão e registra o histórico. A API expõe somente versões que foram ativadas, e não os dados internos do revisor. A versão anterior permanece consultável por ID; uma versão apenas aprovada permanece oculta.
3. FastAPI consulta DuckDB sobre partições Parquet já validadas; não recebe SQL livre. Filtros e paginação são limitados. A API é executada como usuário não-root, com sistema de arquivos e catálogo somente leitura no smoke. PyArrow só é necessário para ingestão. O modo sintético de teste exige variável explícita e respostas `no-store`; nunca habilitá-lo na implantação pública. O CLI de revisão não permite aprovar sintéticos.
4. Para respostas oficiais válidas: ETag SHA-256 sobre JSON determinístico, `If-None-Match` e 304; rota ativa e metadados usam max-age 60 s, s-maxage 300 s; resultados por versão explícita, 3600 s. Atrasos de visibilidade após ativação são esperados pelos TTLs. Erros e fixtures usam no-store. Nenhum CDN é contratado ou configurado aqui.
5. Limitador token bucket em memória: 2 requisições/s, burst 60 por cliente, 20/s global, burst 120, até 2048 clientes rastreados, HTTP 429 com Retry-After. Considera o endereço apresentado pelo servidor ASGI, sem interpretar manualmente X-Forwarded-For. Antes da implantação, configurar proxies confiáveis e analisar NAT compartilhado; limites são por processo, não garantem proteção distribuída contra abuso. /healthz é liveness, não prova disponibilidade de dados. Consultas sobre um catálogo ou publicação indisponível não substituem os resultados por fixtures.
6. Smoke HTTP real em CI: contêiner de 0,5 vCPU/384 MiB, 24 requisições com 8 workers, histórico, isolamento de candidato e verificação de volume somente leitura. Trata-se de dados sintéticos, não validação de capacidade mensal ou autorização definitiva.

## Alternativas e consequências

PostgreSQL, Redis e storage remoto adicionariam custo e operação antecipados. Registry local é suficiente para homologação de uma única instância. Backup, restauração, retirada/retificação e verificação adversarial do processo de publicação precisam de política operacional antes de disponibilizar dados reais. A revisão exige evidência humana, não basta clicar no CLI. Validação de todas as UFs e anos permanece futura. Volume de acessos e picos necessitam métricas de uso e teste de carga de maior duração.

## Referências

- https://fastapi.tiangolo.com/tutorial/response-model/
- https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/ETag
- https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/If-None-Match
- [ADR-0003](0003-analytical-catalog.md)
