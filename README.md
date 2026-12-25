# Completa/PLOA

Plataforma aberta para entender e acompanhar o orçamento público federal e estadual brasileiro. Gratuita, sem cadastro, com dados rastreáveis e metodologia auditável.

**Estado: pré-MVP, motor analítico de candidatos.** O CLI captura, valida, armazena e consulta partições SIOP e RREO. A única rota HTTP de dados ainda usa fixtures declaradamente sintéticas; nenhum candidato é publicado automaticamente. Não há deploy de produção.

## Executar

Python 3.12:

```sh
python -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements-dev.txt
PYTHONPATH=backend python -m unittest discover -s tests -v
PYTHONPATH=backend uvicorn ploa.adapters.http:app --port 8080
```

Docker:

```sh
docker compose up --build --wait
curl http://127.0.0.1:18080/healthz
curl http://127.0.0.1:18080/api/v1/fixtures/overview
docker compose down
```

## Validar fontes oficiais (operador, não visitante)

Os adaptadores estão separados do serviço HTTP. Os comandos fazem requisições públicas limitadas e imprimem um resumo de proveniência; use `--output caminho.json` somente se desejar um JSON candidato local. Confira [ADR-0002](docs/adr/0002-source-contracts.md) para escopo e limitações.

```sh
python -m pip install -r requirements-ingest.txt
PYTHONPATH=backend python -m ploa.ingestion siop --year 2025
PYTHONPATH=backend python -m ploa.ingestion rreo --year 2025 --uf PR --period 6
```

O SIOP verifica SHA-256 publicado e concilia as etapas orçamentárias em grão de função. O RREO preserva as células e não soma subtotais automaticamente. A CI de PRs usa dados sintéticos; o workflow de fontes oficiais executa o smoke em alterações de contratos na main ou manualmente, sem deploy.

## Catálogo versionado e motor DuckDB

O catálogo retém originais e manifestos; as consultas usam o Parquet direto, com cache de resultados TTL/LRU, cota de bytes e single-flight. Dados de teste ou candidatos **não são publicação oficial aprovada**. Use diretório local fora do Git e mantenha acesso restrito.

```sh
python -m pip install -r requirements-analytics.txt
PYTHONPATH=backend python -m ploa.analytics_cli --root ./var/ploa stage-siop --year 2025
PYTHONPATH=backend python -m ploa.analytics_cli --root ./var/ploa list
# Substitua VERSION pelo ID retornado:
PYTHONPATH=backend python -m ploa.analytics_cli --root ./var/ploa query-siop --version VERSION
PYTHONPATH=backend python -m ploa.analytics_cli --root ./var/ploa verify --version VERSION
PYTHONPATH=backend python -m ploa.analytics_benchmark --source synthetic --rows 80000
```

Para o RREO: `stage-rreo --year 2025 --uf PR --period 6`; depois `query-rreo --version VERSION --limit 50`. Leia [ADR-0003](docs/adr/0003-analytical-catalog.md) para limites, integridade e benchmark.

## Arquitetura

DDD e Clean Architecture: `backend/ploa/domain` possui regras e value objects; `application` possui casos de uso e portas; `adapters` possui implementações de leitura, cache e HTTP. Testes independentes do domínio e de contrato moram em `tests`. CI valida os testes e o Compose em runners efêmeros; não possui credenciais de produção.

FastAPI, DuckDB/Parquet e catálogo local são a base atual; React/TypeScript, publicação aprovada, armazenamento/cache distribuídos conforme demanda permanecem no roadmap. Leia [ADR-0001](docs/adr/0001-foundation.md).

## Contribuição

Abra issue descrevendo comportamento esperado, fonte oficial aplicável e critério de aceite. Trabalhe em branch, escreva testes antes de alterar regras de domínio e abra pull request. Não use dados pessoais, chaves, logs privados ou arquivos sensíveis como fixtures. Dados de terceiros mantêm suas próprias condições de uso e redistribuição.

## Licença

GNU Affero General Public License v3.0, conforme [LICENSE](LICENSE). A licença cobre o código do projeto; materiais e dados externos exigem verificação dos seus próprios termos.
