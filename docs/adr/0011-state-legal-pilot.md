# ADR-0011 — Reconciliação documental estadual: piloto Paraná 2026

**Data:** 2026-12-26. **Status:** implementação piloto (candidatos de operador).

## Contexto e decisão

O RREO Anexo 01 oferece uma base nacional de execução, mas não substitui a
proposta ou a lei orçamentária. A soma legal dos orçamentos fiscal, RPPS e de
investimento das estatais tem outro perímetro. Não usar o total legal como
denominador de execução nem calcular LOA menos RREO como alteração de dotação.

Começar com dois documentos primários do Paraná de 2026:

- [Anteprojeto original, Assembleia Legislativa do PR](https://storage2.assembleia.pr.leg.br/file/public-media/ordem_dia/pu3hbEoJmSPVg4cte3czybg0IIGiSI8F.pdf), páginas PDF 22–24, artigos 1–3.
- [Lei 22.952, 17/12/2025, portal oficial de legislação do PR](https://www.legislacao.pr.gov.br/legislacao/listarAtosAno.do?action=exibir&codAto=380707&codItemAto=2413568), artigos 1–3.

O objeto de domínio mantém valores em centavos inteiros e cinco escopos
explicitamente sobrepostos: fiscal, RPPS, investimento, fiscal+RPPS e
consolidado. Verifica os subtotais contra artigos 2/3 e o consolidado contra
o artigo 1. Não somar os cinco escopos. A comparação exige mesma UF,
exercício e metodologia. Diferença significa LOA **menos** PLOA, não execução.
A execução pode ser anexada à comparação apenas como recorte separado.

O adaptador aceita somente URLs e documentos homologados para a tentativa.
PDF: 64 MiB, Poppler pdftotext (Linux, páginas fixas, sem OCR, timeout 25 s,
CPU 20 s, limite de endereço 512 MiB e saída 512 KiB). HTML: 2 MiB,
codificação controlada e sem interpretar scripts. Falhas de âncoras ou
reconciliação interrompem a captura. A partição Parquet usa DECIMAL(24,2).
O catálogo limita armazenamento, preserva o original e SHA-256 e revalida
documento, manifesto e partição em comparação de operador. Não executar
extração de PDF em processos HTTP ou por solicitação de visitante.

## Evidência

[Amostra oficial capturada e reconciliada em 26/12/2026](../audits/pr-2026-legal-reconciliation.json).
Os três candidatos (incluindo RREO PR 2026, 5º bimestre) ocuparam 22.345.925
bytes de catálogo. PLOA e LOA: despesa consolidada de R$ 81.565.933.314,00;
os três componentes e seus totais conciliam. Igualdade nos totais não prova
igualdade de dotações individuais. O RREO continua sendo outro recorte.
O JSON preserva recibos, fontes, locadores e valores, não os arquivos brutos.
No CI os originais ficam em catálogo temporário e são removidos no término;
num catálogo operacional a retenção continua sujeita à política e quota local.

## Consequências e limites

- Workflow independente repete captura serial, valida os valores revisados e
  encerra sem ativar publicações; alteração oficial da origem exige revisão.
- Candidatos STATE_LEGAL não podem ser aprovados nesta fase. Não existem
  endpoints nem telas legais novas; o painel RREO permanece inalterado.
- Próximo passo: adaptadores para formatos estruturados e outras UFs,
  identificação do PLOA original, revisão por documento, taxonomia/escopo
  explícitos e tela/API revisadas. Nenhuma analogia numérica entre estados
  antes de validar perímetros.
- Sem custo contratado ou alteração na VPS Adão. Não guardar PDFs no Git.
