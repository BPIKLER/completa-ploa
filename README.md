# Completa/PLOA

Plataforma aberta para entender e acompanhar o orçamento público federal e estadual brasileiro. Gratuita, sem cadastro, com dados rastreáveis e metodologia auditável.

**Estado: fundação técnica (pré-MVP).** Nada nesta versão é dado fiscal oficial. A única rota de dados usa fixtures declaradamente sintéticas. Não há deploy de produção, acesso a servidor real nem integração de fontes nesta etapa.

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

## Arquitetura

DDD e Clean Architecture: `backend/ploa/domain` possui regras e value objects; `application` possui casos de uso e portas; `adapters` possui implementações de leitura, cache e HTTP. Testes independentes do domínio e de contrato moram em `tests`. CI valida os testes e o Compose em runners efêmeros; não possui credenciais de produção.

A proposta inicial de evolução é React/TypeScript, FastAPI, DuckDB/Parquet e catálogo persistente, com cache-first e processamento de ingestão remoto. Leia [ADR-0001](docs/adr/0001-foundation.md).

## Contribuição

Abra issue descrevendo comportamento esperado, fonte oficial aplicável e critério de aceite. Trabalhe em branch, escreva testes antes de alterar regras de domínio e abra pull request. Não use dados pessoais, chaves, logs privados ou arquivos sensíveis como fixtures. Dados de terceiros mantêm suas próprias condições de uso e redistribuição.

## Licença

GNU Affero General Public License v3.0, conforme [LICENSE](LICENSE). A licença cobre o código do projeto; materiais e dados externos exigem verificação dos seus próprios termos.
