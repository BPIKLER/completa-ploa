# ADR-0003 — Catálogo analítico versionado, DuckDB e cache

**Estado:** motor local/runner de candidatos. Não é publicação aprovada nem serviço público.

## Fluxo e armazenamento

1. O operador inicia a captura por CLI ou job de fontes.
2. Adaptadores verificam o contrato; o catálogo mantém, por versão de origem e versão de esquema analítico (`-a1`), as evidências exatas e manifesto JSON persistente. Não se recebe um caminho de arquivo do visitante.
3. Para SIOP, o próprio Parquet anual oficial verificado serve à análise: não há segunda cópia de fatos. O manifesto de checksum também é preservado. Para RREO, páginas JSON originais + Parquet Zstandard de células, em que valores são strings decimais exatas; não se presume que todas as células sejam BRL.
4. A versão é gravada em staging local, sincronizada e renomeada atomicamente. Reingestão da mesma versão verifica os arquivos e não duplica ocupação. Lock cooperativo Linux impede gravações concorrentes. Orçamento padrão de 512 MiB de bytes lógicos; se insuficiente, rejeitar nova captura sem remover evidência. Não é limite do uso total do sistema de arquivos (overhead de blocos/metadados, staging em memória e outras aplicações).
5. Identificação e hash por arquivo, URI, data de captura e metadados persistidos; o catálogo verifica tamanho e presença, e SHA-256 no miss/consulta de verificação. Versões ficam em diretórios imutáveis por convenção e devem ter permissões controladas. Não é armazenamento inviolável, assinatura digital, backup externo ou catálogo multi-host; a aprovação e política de retenção dos dados publicados ainda terão contrato próprio. Jobs CI criam e removem catálogo temporário, sem preservar o acervo no runner.

## Consultas

DuckDB 2.0.1 com leitura direta e parametrizada da única partição identificada; sem SQL livre, sem caminhos de usuário e sem acesso externo (allowlist do arquivo local e configuração travada). Uma thread, buffer padrão 128 MiB, spill desabilitado e um slot concorrente. O limite do buffer não é o limite RSS do processo; Docker valida execução isolada.

SIOP: group by função, filtro por código textual, sete valores DECIMAL, ausência para partição sem linhas/autógrafo histórico, e conciliação integral com os totais independentes da ingestão. Sem filtro de elemento de despesa para comparar dotação/execução. RREO: paginação até 200 células, filtro exato opcional por conta, ordenação estável; sem somar subtotais. Escopo e status candidato sempre presentes.

## Cache

Resultados serializados imutáveis: TTL 300 s, LRU até 256 entradas e 8 MiB de payload (overhead de objetos Python fora da cota). Chave: versão do código de consulta, ID da publicação analítica, fingerprint do manifesto + estatísticas de arquivos, operação e parâmetros. Hash completo no miss; versões novas ou alterações observáveis nos arquivos não reutilizam o resultado anterior. Consultas iguais em trânsito compartilham cálculo (single-flight); até 16 chaves em trânsito, sem cache de exceções ou itens acima do orçamento. Não é cache distribuído nem substitui licença de publicação.

O cache é descartável, não se descarta a única cópia da evidência. Deve ser possível migrar catálogo para PostgreSQL e armazenamento de objetos antes de múltiplos hosts. A aplicação HTTP permanece sintética até definir seleção de publicação aprovada e política de atualização atômica.

## Medição e verificação

- CI de PR/main: fixtures, testes unitários e integração DuckDB, API sintética e contêiner de benchmark sintético de 80.000 linhas com 1 vCPU, 768 MiB, sem rede.
- Runner de fontes reais: SIOP 2025 e RREO PR 2025, 6º bimestre Anexo 01; staging, leitura, conciliação e cache. Sem cron, nenhum visitante consulta fonte externa.
- Medir p50/p95 em 8 consultas com cache de resultados vazio e 40 com cache aquecido, com possíveis caches do SO aquecidos. RSS de pico do processo inclui geração/captura e validação. Não inferir de amostra pequena capacidade de operação a 1 milhão de acessos/mês ou latência HTTP do Adão.
- Referências: [Parquet](https://duckdb.org/docs/data/parquet), [segurança](https://duckdb.org/docs/stable/operations_manual/securing_duckdb/overview), [limites](https://duckdb.org/docs/current/operations_manual/limits). Consultadas em 25/12/2026.
