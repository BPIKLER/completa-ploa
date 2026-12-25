# ADR-0002 — Captura de candidatos SIOP e SICONFI

**Estado:** primeira implementação de ingestão; não ativa dados públicos.

## SIOP: OFSS, partição anual

Fonte: [catálogo](https://orcamento.dados.gov.br/siopdoc/doku.php/acesso_publico:dados_abertos/) e [dicionário oficial](https://orcamento.dados.gov.br/siopdoc/doku.php/acesso_publico:dados_abertos_loa), consultados em 25/12/2026.

- Buscar manifesto de checksum e arquivo Parquet da mesma partição; comparar SHA-256 antes de abrir.
- Ler campos necessários em lotes; exigir tipos previstos, exercício, chaves disjuntas, códigos como strings e valores decimais. Limites: 16 MiB por arquivo, 1 milhão de linhas e 64 KiB por manifesto. Reavaliar os limites com o crescimento real.
- Somar em centavos as sete medidas distintas; comparar total das funções ao total de linhas. Função é dimensão de agregação, não filtro pelo elemento de despesa. O autógrafo fica separado da LOA sancionada; nos anos anteriores a 2010 permanece ausente. A fonte publica zero em valores sem ocorrência; respeitar a semântica da fonte.
- Escopo OFSS, sem consolidar orçamento de investimento de estatais. Não confundir pagamento do exercício e pagamento de restos a pagar.
- Captura contém URI, tamanho, timestamp e hash. Identidade da versão contém hash verificado.

## SICONFI: RREO estadual, Anexo 01

Fonte: [API SICONFI](https://apidatalake.tesouro.gov.br/docs/siconfi/) (consultada em 25/12/2026).

- Consultar explicitamente o ente estadual ou DF (27 códigos IBGE), exercício, período bimestral e Anexo 01. Não extrapolar para a LOA de cada estado ou para todos os anexos.
- Paginar limites de 5.000 itens; no máximo 10 páginas por captura, intervalo de 1,1 s entre requisições consecutivas, tamanho máximo de página 8 MiB. Rejeitar fim ambíguo, paginação incompleta, mistura entre entes e células repetidas.
- Preservar valores exatos e nulos. O JSON pode conter valores numéricos ou textuais; não usar ponto flutuante binário.
- Preservar anexo, rótulo, coluna, código e conta por célula. O demonstrativo tem subtotais e colunas de natureza distinta; **não somá-las automaticamente** ou chamar a coleção de valores de despesas totais. Ainda não há mapeamento homologado de indicador fiscal/célula.
- Hash individual de página e identificação da versão pelo conjunto ordenado dos hashes. Não é checksum assinado pela fonte; representa os bytes recebidos.

## Operação e evidências

O CLI é executado fora do serviço HTTP. O visitante não consegue disparar downloads governamentais. Não há rotina agendada nesta etapa; o smoke real dispara em mudanças de contratos na main ou manualmente, separado da CI determinística de PRs. Não consome Adão nem usa segredos. Nenhuma carga oficial é publicada automaticamente, e os logs guardam apenas resumo, hash e evidência da captura.

O resultado de validação é candidato, não publicação fiscal aprovada. O manifesto e os dados derivados podem ser exportados explicitamente pelo CLI, mas a captura em memória não é um arquivo histórico durável. Antes de publicação, implementar retenção da evidência original ou reprodução garantida, catálogo persistente, controle de versões, armazenamento/cache limitado e revisão de qualidade. Para o SICONFI, avaliar a consistência de versões durante paginação; o endpoint não oferece snapshot transacional nesta implementação.
