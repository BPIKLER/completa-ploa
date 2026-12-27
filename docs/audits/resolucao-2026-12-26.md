# Resolução da auditoria de contas, fontes e interface — 26/12/2026

Baseline: [482e808](https://github.com/BPIKLER/completa-ploa/commit/482e80848a130aa4dd04bfb7514a56b61dcc331c).
Objetivo: corrigir falhas de interpretação sem reescrever dados oficiais por conjectura.
A fotografia original permanece preservada; os complementos de auditoria são separados e versionados. Os valores de consumo, juros e dívida não são intercambiáveis. O foco é uma consulta gratuita sem cadastro e sem custo de infraestrutura adicional.

**Legenda:** C = correção implementada; P = mitigação/parcial; F = depende de fonte/validação externa. Implementação não equivale a homologação visual em aparelho. Os seis P0 ganharam controles de interface e regressão (incluindo smoke no Pages).

| ID | Estado | Alteração e aceite |
|---|---|---|
| A01 | C | URL contém etapa, filtros, agrupamento, preços, ordem, página, fotografia. Recarregar Saúde mantém o recorte. |
| A02 | C | PLOA × PLOA real por padrão; realizado parcial sem taxa de crescimento; diferença absoluta preservada. |
| A03 | C | Alteração de descrição selecionada ou agrupada suprime diferença e taxa interpretáveis; 12101 tem rótulos de ambos exercícios. |
| A04 | P | Comparação conservadora de nomes normalizados; ausência e zero separados. Tabela de equivalências revisada manualmente não concluída. |
| A05 | C | Contagem identificada como linhas técnicas, não programas. |
| A06 | C | Três universos nacionais em quadro de referência explicitamente não filtrável. |
| A07 | C | Três conceitos de Saúde e referências ao Quadro 8B. |
| A08 | P | Reservas e naturezas distinguidas; fonte de recursos e esfera exigem ingestão de dimensões adicionais. |
| A09 | C | Mantida taxa oficial, referência mensal, arredondamento e ressalva retrospectiva. |
| A10 | C | Altas/quedas menores que 0,01% sem zero com sinal. |
| A11 | C | Ausência, base zero, etapa e mudança de classificação explicadas; sem texto "null". |
| B01 | P | Alertas por recorte e grupos com diferença em centavos. Causa na fonte SIOP requer investigação. |
| B02 | C | Excesso detectado em centavos antes do arredondamento, barra de progresso escondida quando há exceção. |
| B03 | P | Alertas em grupos e valores negativos preservados; sem diagnóstico de irregularidade. |
| B04 | C | Escala do total filtrado, independente de página; limite de barra explícito. |
| C01 | C | Complemento FGTS, linha 27, incluído nos dois anos; totais preservados. |
| C02 | P | Gerador lê 22 meses; workflow tenta recuperar a planilha SHA idêntica e ampliar somente se reproduzir os valores anteriores. Se indisponível, sinaliza lacuna. |
| C03 | C | Refinanciamento, demais operações de crédito, tributos e demais receitas explicitados. |
| C04 | C | Conceitos OFSS e RFB e cartões de referência geral; ausência CBS/IS. |
| C05 | C | Linha IX de compensações exibida com primário ajustado e meta distintos. |
| C06 | P | Fórmula impressa inconsistente de 2026 indicada, valor publicado preservado; retificação depende da fonte. |
| C07 | C | Diferença entre BCB e RTN no mês selecionado; método e universo explicitados. |
| C08 | C | Competência, dotação e pagamento distintos; diferença em reais em base negativa. |
| C09 | C | Amortização, refinanciamento e classificação distintos; precisão R$ 100 mil. |
| C10 | P | Duas referências BCB preservadas no texto; causa da discrepância depende do BCB. |
| C11 | P | Precisão do Quadro 10-A indicada; apresentação monetária exata mantida, tolerância por fonte documentada. |
| D01 | C | Dois cartões nominais e duas colunas; diferença explicitada, alerta AP e RR. |
| D02 | P | Alerta de conciliação incompleta em 25 UFs e quatro casos específicos; detalhamento das parcelas ainda requer os originais. |
| D03 | C | Limite publicado separado do dobro da RCL ajustada, diferença explicitada sem parecer jurídico. |
| D04 | C | Ponte dos 32 pares divergentes entre anexos, por etapa, verificada na fotografia. |
| D05 | P | AL: R$ 11.433 expostos em ambas etapas; causa não demonstrada. |
| D06 | C | Ponte numérica PR da LOA consolidada aos Anexos 02 e 01. |
| D07 | C | Contribuição de melhoria retirada diretamente do Anexo 01, nulo se ausente. |
| D08 | P | Ausências não se tornam zero, busca exibe subtotal conhecido e quantidade ausente. Diagnóstico por cada célula ainda parcial. |
| D09 | C | Troca Pago → Liquidado explicada ao lado do seletor; preference restaurada. |
| D10 | P | PE e DF com ressalvas de origem. |
| D11 | C | Volume não mede qualidade; indicador pago/dotação explicitado. |
| E01 | C | Leitor aceita catalog/ e originais/ com SHA obrigatório; reprodução integral depende dos arquivos. |
| E02 | C | Índice adicional de fontes federais, fiscais e legal. |
| E03 | P | Recuperação por SHA, recibo por arquivo e ZIP dos originais idênticos; ausências registradas. Não substitui edição histórica perdida. |
| E04 | P | Data da fotografia parametrizada; recibo identifica data da recuperação e geração, mas datas de publicação/coleta histórica nem sempre conhecidas. |
| E05 | C | Cada UF tem link ao respectivo demonstrativo no comparador fiscal. |
| E06 | P | Rótulo de prévia documental do aplicativo corrigido; normalização do HTML legal ainda depende de captura. |
| F01 | C | Estado e esfera fiscal, período, modalidade e categoria persistidos e reproduzíveis. |
| F02 | C | Um botão aplica o rascunho e fecha os filtros; foco no resumo quando disponível. |
| F03 | C | Controles estaduais, comparadores, legais e fiscais na URL; versão da fotografia explicitada. |
| F04 | P | Atalhos por pergunta e área, filtros avançados recolhíveis. Painel de configuração ainda antecede os resultados. |
| F05 | P | Despesas federais e Proposta e lei PR nomeadas; seletor de governo persistido entre painéis fiscais. Navegação unificada por assunto ainda parcial. |
| F06 | P | Atalhos de área e rótulo de função no resultado; etiquetas individuais removíveis ainda não implementadas. |
| F07 | C | Competência no topo fiscal e cartões de realizado, posição RGF. |
| F08 | C | Limitação de um ponto sinalizada; ausência não prova falta de publicação. |
| F09 | P | Busca por código/descrição no comparador, Enter no federal e dependências pelo rascunho; busca unificada ainda parcial. |
| F10 | C | Subtotal conhecido e ausências na busca estadual, escala fixa; ordenação de reduções no comparador. |
| F11 | P | Números tabulares, legibilidade e rolagem de tabelas; teste visual de 200% e formato compacto acessível ainda pendentes. |
| F12 | P | Navegação móvel horizontal, filtros avançados recolhíveis; teste de 320/390/768/1440 no Pages, toque real ainda pendente. |
| F13 | C | Mensagens de estado, gramática, distinções sem depender apenas de cor. |

### Notas de revisão

- Correção monetária por agregado usando 10422/10000. Base de proposta zero ou desconhecida não produz taxa.
- Despesas da União: discrepâncias de etapas são sinais de investigação, não infração comprovada.
- A ponte entre anexos é coincidência numérica da captura, não explicação causal definitiva.
- Fonte RTN: resolução publicada na planilha e arredondamento ao centavo; resíduo de R$ 0,08 no acumulado revisto. BCB: diferença de R$ 10 mil em sete fechamentos mensais, tolerância de R$ 10 mil. Quadro 10-A: R$ 100 mil.
- A recuperação fiscal aceita apenas tamanho e SHA-256 idênticos. O recibo explicita o que não foi possível recuperar; a edição original jamais é sobrescrita por uma fonte revisada.
- Sem novos serviços, despesas, filas, Docker, testes de carga ou mudanças no VPS Adão.
