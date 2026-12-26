# ADR-0013 — Classificações combináveis, União e UFs

**Data:** 2026-12-26. Prioridade: produto individual, sem novos serviços, teste de carga ou deploy.

## União

SIOP OFSS: função, subfunção, categoria econômica, grupo de natureza (GND),
órgão, unidade orçamentária, programa e ação pertencem ao mesmo grão oficial.
O motor consulta a versão explícita com SQL parametrizado e identificadores
vindos de uma lista fechada. Retorna montantes exatos nas sete etapas,
facetas condicionadas aos demais filtros, agrupamento escolhido, paginação
e busca por código/descrição. Uma descrição conflitante não é arbitrada;
o código permanece visível. Quando não houver descrição disponível, os
grupos econômicos padronizados têm rótulo conhecido; demais códigos ficam
sem descrição. A busca é limitada a 100 resultados; refine o texto.

Cache LRU/TTL em bytes e single-flight existente, DuckDB em memória limitada,
sem spill, sem rede no caminho do visitante. Não inventar montantes para
combinações vazias. Seleção compartilhável por URL e versão.

## UFs

- Anexo 01: GND pelas identidades exatas das contas excluindo intra e
  refinanciamento, cinco etapas (inicial, atualizada, empenhado, liquidado,
  pago). Ausência e ambiguidade são nulas, sem inferir zero. Não somar
  subtotais, reservas do RPPS, ou categorias econômicas cumulativas.
- Anexo 02: funções pelo nome da taxonomia, apenas o quadro excluindo
  intra-orçamentárias. Quatro etapas; não há pagamento. Para cada coluna,
  exige âncora de total, ordem de funções e conciliação em centavos das
  funções com o total declarado. Subfunções são vinculadas pelo leiaute da
  coluna e expostas somente quando somam exatamente ao pai; sem imputação.
  Prefixo FUxx, quando presente, tem de corresponder à função. Não somar
  pai e filhos. Taxonomia revisada para 2025/2026; outros anos exigem análise.
  Rótulos de subfunção são os publicados no relatório, sem inventar códigos.
- Os perímetros dos anexos são diferentes (por exemplo, refinanciamento);
  nunca juntar seus totais para simular um cruzamento função × GND.
  Para esse cruzamento estadual, é necessário um acervo no mesmo grão
  (p.ex. dados estruturados oficiais de execução da respectiva UF).
- Anexos têm publicações independentes e fontes/versões próprias. Operador
  verifica originais e Parquet antes de aprovar. Nenhuma ativação automática.
- [SIOP dicionário de dados](https://www1.siop.planejamento.gov.br/siopdoc/doku.php/acesso_publico:dados_abertos_loa)
- [SICONFI documentação](https://apidatalake.tesouro.gov.br/docs/siconfi/)
- [Guia RREO 2026](https://www.siconfi.tesouro.gov.br/siconfi/pages/public/arquivo/conteudo/2026_Regras_Gerais_e_Instrucoes_de_preenchimento_RREO_18_08_2026.pdf)

## Evidência e limites

[Recibos oficiais, 2026 b5](../audits/classifications-2026-b5.json): União
79.766 registros, 27 UFs × 2 anexos, 64.917 células estaduais, 27/27 UFs
com as quatro etapas do Anexo 02 conciliadas. Catálogo temporário de
55 versões candidatas: 27.260.830 bytes, incluindo originais e Parquet.
Não concluir que todo o histórico ou todo o orçamento legal foi coletado.
A cobertura de PLOA/LOA estadual por documentos permanece no piloto PR
2026; a extensão a todas as UFs exige validação das fontes legais.
Nenhum dado foi publicado em ambiente de produção.
