# Completa/PLOA

Plataforma aberta para entender e acompanhar o orçamento público federal e estadual brasileiro. Gratuita, sem cadastro, com dados rastreáveis e metodologia auditável.

**Estado: pré-MVP, interface cidadã experimental, motor analítico e API pública somente leitura.** O CLI captura, valida, armazena e consulta partições SIOP e RREO. A API só expõe versões explicitamente revisadas e ativadas; nenhum candidato é publicado automaticamente. Não há publicação oficial ativa nem deploy de produção.

## MVP estático (GitHub Pages)

O workflow [Public MVP](.github/workflows/pages.yml) gera e publica uma fotografia revisada do acervo oficial (União 2026, 27 UFs no 5º bimestre de 2026) no GitHub Pages. Fonte no [ADR-0014](docs/adr/0014-github-pages-snapshot.md). O modo estático usa Web Worker e centavos exatos no navegador, sem API externa. A comparação federal inclui o PLOA original 2027 (OFSS), 10.050 linhas reconciliadas por 420 UOs e oito dimensões. PLOA × PLOA permite valores nominais e reais (IPCA IBGE de 4,22% entre ago/2025 e ago/2026, tabela SIDRA 1737), enquanto execução × PLOA permanece nominal. Dados de outros recortes permanecem indisponíveis; uma mudança dos hashes oficiais bloqueia o deploy até nova revisão. A versão no Adão permanece independente. Licenças e evidências estão no download da página.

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

## Interface cidadã (React/TypeScript)

A interface está em `apps/web`, sem login, trackers, fontes externas ou valores fictícios de fallback. Consultas federais preservam as sete fases e o universo OFSS; RREO estadual mostra células do Anexo 01, sem soma automática. O diretório Estados e DF agrupa as 27 UFs por região, permite busca por nome/sigla e indica cobertura por exercício e bimestre com uma consulta compacta (cache local de metadados 15 s, invalidado na alteração do registro). Cada UF abre seu painel próprio; falta de publicação e falha técnica são estados distintos. Veja [ADR-0007](docs/adr/0007-state-directory.md). A URL guarda exercício, ente, versão, filtros e paginação para reproduzir consultas. O catálogo de versões e a evidência consultam a API.

Com Node.js 24, em outro terminal após iniciar o backend em 8080:

```sh
cd apps/web
npm ci
npm test
npm run dev
```

Para gerar estáticos com base futura em `/ploa/` (sem implantação):

```sh
PLOA_WEB_BASE=/ploa/ npm run build
PLOA_WEB_BASE=/ploa/ npm run preview -- --port 4173
```

A API é chamada na mesma origem, sob `/ploa/api/v1/` para esse build. Vite encaminha a API no ambiente de desenvolvimento/preview, com destino selecionável por `PLOA_API_TARGET`. Em produção é necessário configurar um servidor estático/reverse proxy para `/ploa/` e encaminhar `/ploa/api/` para `/api/` no backend, sem redirecionar erros da API ao HTML. Não use o preview Vite em produção. O bundle oficial nunca deve ser compilado com `VITE_TEST_ALLOW_SYNTHETIC=1`; a CI usa uma segunda compilação isolada para homologar fixtures, e verifica que o build público recusa dados sintéticos.

Leia [ADR-0005](docs/adr/0005-citizen-web.md) para decisões e limites.

### Responsividade e compatibilidade

Um único frontend atende celular, tablet e desktop/browser, sem app separado ou download extra por dispositivo. Em telas até 700 px, os filtros podem ser recolhidos (o recorte permanece visível) e as tabelas passam a uma lista de registros com rótulos, valores completos e sem rolagem horizontal. Em telas maiores as mesmas linhas são tabelas. A seleção, versão e filtros são preservados ao redimensionar. A navegação entre painéis leva o foco ao título; o diálogo de evidências mantém o fechamento acessível.

A CI valida os fluxos de União, diretório federativo, painel por UF, catálogo de versões, filtros, valores exatos, teclado, alvos principais de toque de pelo menos 44 px, reflow a 320 px, mudanças de tamanho/orientação e ausência de rolagem horizontal em páginas/tabelas testadas. A matriz Playwright cobre sete configurações entre 320 e 1440 px, em Chromium, Firefox e WebKit, incluindo emulações Android/iPhone/tablet. São testes automatizados de browser, não certificação WCAG ou testes em aparelhos físicos. O servidor E2E exige um catálogo exclusivamente sintético e limite de homologação separado, pois várias jornadas compartilham loopback; cotas públicas e testes de carga permanecem inalterados.

```sh
cd apps/web
npx playwright install --with-deps chromium firefox webkit
npm run test:e2e
npm run test:responsive
```

Os comandos de navegador exigem o ambiente isolado de teste, conforme [CI](.github/workflows/ci.yml). Veja [ADR-0008](docs/adr/0008-responsive-web.md).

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

Para inventariar candidatos reais das 27 UFs em série, sem publicar nem manter acervo no runner:

```sh
PYTHONPATH=backend python -m ploa.state_inventory --year 2025 --period 6
```

O inventário reconcilia cada célula com o JSON capturado, registra cobertura, bytes, hashes e erros por UF nos logs `RREO_STATE` e `RREO_INVENTORY`. O catálogo temporário é descartado depois; uma revisão/publicação real exige preservar a evidência original e validar metodologia e redistribuição.

Para o RREO: `stage-rreo --year 2025 --uf PR --period 6`; depois `query-rreo --version VERSION --limit 50`. Leia [ADR-0003](docs/adr/0003-analytical-catalog.md) para limites, integridade e benchmark.

## API pública e publicação controlada

A API lê o catálogo definido por `PLOA_CATALOG_DIR`. Em produção, monte-o somente leitura e nunca habilite `PLOA_TEST_ALLOW_SYNTHETIC`. Sem catálogo, o status informa indisponibilidade de configuração; consultas de dados não retornam números fictícios. A rota de fixtures é explicitamente sintética e não cacheável.

| GET | Descrição |
|---|---|
| `/api/v1/status` | Estado do catálogo e publicações ativas |
| `/api/v1/publications?limit=50&offset=0` | Lista paginada das versões publicadas |
| `/api/v1/publications/{version_id}` | Proveniência, hash e referência de revisão |
| `/api/v1/federal/{year}/overview?function=10&version=...` | Valores orçamentários agregados, com filtro opcional |
| `/api/v1/states/{year}/rreo/{period}/coverage` | Cobertura das 27 UFs, somente versões ativas e revisadas |
| `/api/v1/states/{year}/rreo/{period}/comparison` | Indicadores e cobertura comparáveis das 27 UFs no mesmo recorte |
| `/api/v1/states/{uf}/{year}/rreo/{period}/history` | Série de seis bimestres e exercícios mapeados no mesmo bimestre |
| `/api/v1/states/{uf}/{year}/rreo/{period}/cells?limit=50&offset=0&account=...&version=...` | Células do RREO com filtros opcionais |

Valores monetários são strings decimais ou nulos, não floats. A versão explícita permite reproduzir consultas históricas. O catálogo não publica fontes candidatas, dados sintéticos nem capturas legadas sem classificação. Respostas oficiais têm ETag e política de cache; erros e fixtures não são cacheados.

A operação abaixo exige revisão humana documentada (incluindo fonte, metodologia, integridade e condições de redistribuição). Os dois comandos são separados e **não devem ser executados automaticamente durante a coleta**; substitua os placeholders somente após revisão real:

```sh
PYTHONPATH=backend python -m ploa.publication_cli --root ./var/ploa approve --version VERSION --reviewer RESPONSAVEL --public-review-reference REFERENCIA_PUBLICA --reason MOTIVO
PYTHONPATH=backend python -m ploa.publication_cli --root ./var/ploa activate --version VERSION
PLOA_CATALOG_DIR=./var/ploa PYTHONPATH=backend uvicorn ploa.adapters.http:app --port 8080
```

Leia [ADR-0004](docs/adr/0004-public-read-api.md) para revisão, migração de candidatos legados, rate limit, cache e limites.

## Homologação de escala (sem implantar no Adão)

O workflow manual [Scale — isolated origin load benchmark](.github/workflows/load-smoke.yml) executa, sob demanda, em runners padrão do GitHub, com rede Docker interna e duas configurações de rate limit (20/s atual e 60/s estritamente experimental). O servidor roda sob 0,5 vCPU e 384 MiB, com catálogo sintético somente leitura e sem porta publicada para internet. A carga testa picos representativos de 100 mil, 500 mil e 1 milhão de visitas mensais, com catálogo de 59 publicações sintéticas e tráfego misto de funções, estados, cobertura federativa, listagem e evidência. A partir da etapa 6, 10% das consultas modelam a cobertura estadual e 10% a listagem de versões. Erros de transporte são classificados por categoria sem dados sensíveis; continuam contando contra o SLO.

Acesse os logs do job e procure `LOAD_CONTEXT`, `LOAD_PHASE` e `LOAD_SUMMARY`. O limite de referência é 99% de sucesso e p95 de 500 ms para respostas bem-sucedidas, incluindo espera no driver; 429, 503, erros ou requisições descartadas não contam como sucesso. O job pode concluir uma medição válida mesmo quando um cenário de estresse **não** cumpre seu SLO. A meta do cenário básico deve passar. O cache de 80% na borda é somente uma hipótese de redução de carga de origem, não integração ou medição de CDN.

Para executar a modelagem sem Docker:

```sh
PYTHONPATH=backend python -c 'import json; from ploa.load_model import scenarios; print(json.dumps(scenarios(), indent=2))'
```

Não aponte o gerador para produção. O executor valida que o destino é loopback ou o nome do serviço efêmero e que respondeu ao handshake sintético. Somente o entrypoint de teste possui métricas internas e perfil elevado; a API pública mantém os limites atuais. Veja [ADR-0006](docs/adr/0006-scale-homologation.md).

## Arquitetura

DDD e Clean Architecture: `backend/ploa/domain` possui regras e value objects; `application` possui casos de uso e portas; `adapters` possui implementações de leitura, cache e HTTP. Testes independentes do domínio e de contrato moram em `tests`. CI valida contratos leves e build automaticamente; Compose e homologação pesada ficam sob demanda em runners efêmeros, sem credenciais de produção.

FastAPI, DuckDB/Parquet, catálogo local e interface React/TypeScript são a base atual; revisão de capturas oficiais, novos indicadores, armazenamento/cache distribuídos conforme demanda permanecem no roadmap. Leia [ADR-0001](docs/adr/0001-foundation.md).

## Contribuição

Abra issue descrevendo comportamento esperado, fonte oficial aplicável e critério de aceite. Trabalhe em branch, escreva testes antes de alterar regras de domínio e abra pull request. Não use dados pessoais, chaves, logs privados ou arquivos sensíveis como fixtures. Dados de terceiros mantêm suas próprias condições de uso e redistribuição.

## Licença

GNU Affero General Public License v3.0, conforme [LICENSE](LICENSE). A licença cobre o código do projeto; materiais e dados externos exigem verificação dos seus próprios termos.

### Indicadores estaduais

O painel de UF combina oito medidas do balanço orçamentário (linhas I/VIII, exceto intra-orçamentárias, sem refinanciamento) e percentuais acumulados, com mapeamento técnico 2025–2026. Não confundir com a PLOA/LOA ou o total geral; ausência não é zero. Os indicadores permanecem estáveis durante filtros/paginação. [Metodologia e auditabilidade](docs/adr/0009-state-indicators.md).

### Comparação e evolução estadual

Compare as 27 UFs pelo mesmo bimestre e exercício, ou acompanhe os seis bimestres e o mesmo bimestre de 2025/2026. Doze indicadores (oito valores nominais e quatro percentuais), sem soma de acumulados, ranking ou zerar ausências. Cada ponto disponível permite abrir sua versão revisada. Cache limitado por revisão/versão, uma consulta por tela, projeção auditada no manifesto e fallback para catálogos antigos. [ADR-0010](docs/adr/0010-state-comparison.md). [Inventário de descoberta das fontes de proposta e lei das 27 UFs](docs/audits/state-loa-source-inventory.md) — ainda sem homologação completa de ingestão.

### Proposta e lei estadual — piloto PR 2026 (operador)

Com Python/requirements-analytics e Poppler `pdftotext` instalados em Linux:

```sh
PYTHONPATH=backend python -m ploa.state_legal_smoke
```

O smoke oficial baixa em catálogo temporário (quota 128 MiB) o anteprojeto,
a Lei 22.952/2025 e o RREO do Paraná (2026, 5º bimestre). Confere os originais
e Parquet, reconcilia os totais legais em centavos e encerra sem publicação.
Para operação em catálogo explícito:

```sh
PYTHONPATH=backend python -m ploa.analytics_cli --root ./var/legal stage-state-legal --stage PLOA
PYTHONPATH=backend python -m ploa.analytics_cli --root ./var/legal stage-state-legal --stage LOA
PYTHONPATH=backend python -m ploa.analytics_cli --root ./var/legal list
# Substitua os identificadores pelas versões listadas:
PYTHONPATH=backend python -m ploa.analytics_cli --root ./var/legal compare-state-legal --proposal ID_PLOA --law ID_LOA
```

`--rreo ID_RREO` acrescenta a execução separadamente, sem percentual sobre
a LOA. O piloto não é exposto na API ou interface pública e não admite
aprovação/ativação. [ADR-0011](docs/adr/0011-state-legal-pilot.md) ·
[Recibos e reconciliação oficial](docs/audits/pr-2026-legal-reconciliation.json).

## Primeira utilização individual — sem Docker

O produto pode ser iniciado em Linux com Python e Node compatíveis com o
projeto. Não há cadastro, fila de requisições ou necessidade de assinatura.
Instale uma vez, na raiz:

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements-analytics.txt
python -m pip install -r requirements.txt
(cd apps/web && npm ci)
bash scripts/start-local.sh
```

Abra **http://127.0.0.1:4173/ploa/**. A [prévia documental PR 2026](http://127.0.0.1:4173/ploa/?view=legal&year=2026)
já mostra os dados exatos do recibo auditado, com filtros e fontes, sem depender
de uma publicação ativa. A tela não ativa candidatos nem simula o restante do
orçamento. As telas federal, estadual, comparação e histórico requerem o
catálogo revisado/ativado conforme ADR-0004. Por padrão o script cria
`var/ploa`; use `PLOA_CATALOG_DIR` para um catálogo existente. O script
não realiza nenhuma captura, aprovação, ativação ou exposição à internet.
Para acesso remoto individual, use um túnel SSH autorizado ou prepare um
proxy depois de homologar; não exponha o servidor Vite de preview.

A homologação de carga, infraestrutura Docker e matriz de navegadores
ficam em execução manual no GitHub Actions nesta fase, preservando os
testes e seus cenários. O CI automático mantém contratos leves e a
compilação. [ADR-0012](docs/adr/0012-single-user-frontend.md).

## Exploração por classificações e primeira coleta oficial

Federal: combine oito dimensões, alterne agrupamento e etapa; busque outras
opções por código ou descrição. Estados: cada UF tem consultas independentes
por função/subfunção (Anexo 02) e natureza/GND (Anexo 01). Não cruzar os
totais desses anexos, nem tratar valores ausentes como zero. Veja
[ADR-0013](docs/adr/0013-combinable-classifications.md) e
[recibos oficiais 2026 b5](docs/audits/classifications-2026-b5.json).

Coleta de operador, serial, limitada e **sem aprovação ou ativação**:

```sh
PYTHONPATH=backend python -m ploa.classification_inventory \
  --root ./var/ploa --year 2026 --period 5 --report ./var/review-2026-b5.json
```

Use `--uf PR` (repetível) para um subconjunto, e `--skip-federal` para
somente anexos estaduais. O relatório contém recibos, contagens, conciliações e
eventuais falhas. A execução não altera uma publicação já ativada.

Depois de revisar os arquivos e os recibos, o **operador responsável** pode
registrar revisão explícita, e só depois ativar o conjunto do relatório
(duas operações separadas; retome a operação se interrompida):

```sh
PYTHONPATH=backend python -m ploa.review_inventory \
  --root ./var/ploa --report ./var/review-2026-b5.json approve \
  --confirm-reviewed --reviewer "NOME DO RESPONSÁVEL" \
  --public-review-reference "REFERÊNCIA DA REVISÃO" --reason "JUSTIFICATIVA"
PYTHONPATH=backend python -m ploa.review_inventory \
  --root ./var/ploa --report ./var/review-2026-b5.json activate --confirm-activation
bash scripts/start-local.sh
```

Não utilize a opção de confirmação para candidatos não revisados. Não há
homologação de escala nesta etapa nem ativação de dados públicos ou implantação
no servidor. A primeira utilização local está configurada para 2026 e o 5º
bimestre, que correspondem ao recorte desta coleta.

**Critério IPCA da comparação de propostas:** [consulta direta SIDRA/IBGE, tabela 1737, variável 2265, Brasil, agosto/2026](https://apisidra.ibge.gov.br/values/t/1737/n1/all/v/2265/p/202608) (4,22%). A proposta de 2026 é multiplicada por 1,0422 antes de calcular a diferença real e a taxa de crescimento, com centavos inteiros e arredondamento no agregado. Correção retrospectiva por competência de agosto, não inflação conhecida em tempo real na data de divulgação. A execução de 2026 não recebe esse fator, pois os pagamentos ocorreram ao longo do exercício.
