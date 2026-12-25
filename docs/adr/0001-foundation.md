# ADR-0001 — Fundação e limites da primeira entrega

**Estado:** aceito para o bootstrap; arquitetura de dados detalhada pendente de validação com fontes.

## Contexto

Aplicação pública gratuita e sem cadastro, código aberto AGPL-3.0. Os principais riscos são interpretação orçamentária incorreta, duplicidade, custo de armazenamento e indisponibilidade de fontes governamentais.

## Decisão

- Domínio Python isolado da infraestrutura; contrato HTTP FastAPI.
- A granularidade da linha depende do contrato homologado da fonte. A chave deve identificar linhas disjuntas, não totais e detalhes sobrepostos.
- PLOA/proposta, LOA/dotação inicial, autorizado, empenhado, liquidado e pago são campos próprios. Valores em centavos; não usar floats binários.
- Publicação inclui versão, ente, exercício e origem. Não combinar publicações sem regra explícita. Ausência não equivale a zero; totais incompletos ficam ausentes.
- Não presumir monotonicidade entre estágios: ajustes e restos a pagar demandam contratos específicos; não consolidar transferências intergovernamentais neste MVP.
- Leituras sintéticas isoladas em /api/v1/fixtures/overview, marcadas como sintéticas. Não expor como dados oficiais.
- Cache local inicial em memória, limitado por quantidade de entradas e tempo, com chaves versionadas. Não implementa persistência, limite em bytes, single-flight ou stale-if-error ainda.
- Objetivo de produção: CDN para estáticos; consultas agregadas cacheadas; partições históricas reutilizáveis em Parquet; preservar manifestos, evidência e versão. Arquivos volumosos sob demanda e descarte com política de retenção. Não descartar única evidência de publicação.
- Docker Compose isolado para homologação, 0,5 vCPU e 384 MiB RAM para o serviço API; CI sem acesso a produção. O limite não é um benchmark do servidor real.
- Não usar segredos em workflows públicos. Deploy futuro exige aprovação, configuração privada, monitoramento e rollback. Sem runner self-hosted de produção em PR público.

## Roadmap

1. Bootstrap: domínio, caso de uso, adaptador sintético, cache e teste isolado de contêiner.
2. Contratos reais SIOP e SICONFI, fixtures autorizadas, verificação de hashes/proveniência, reconciliação monetária e teste de cobertura.
3. Armazenamento DuckDB/Parquet e catálogo persistente; cache por publicação e limite de bytes.
4. Frontend React/TypeScript, testes E2E, documentação da metodologia e acessibilidade.
5. Testes de carga, segurança, observabilidade e homologação antes de qualquer implantação.

## Fontes oficiais iniciais

- SIOP: https://orcamento.dados.gov.br/siopdoc/doku.php/acesso_publico:dados_abertos/
- SICONFI: https://apidatalake.tesouro.gov.br/docs/siconfi/
- Portal da Transparência: https://portaldatransparencia.gov.br/download-de-dados

Esses links identificam fontes candidatas. A integração e conferência ainda não foram implementadas.
