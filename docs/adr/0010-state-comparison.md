# ADR-0010 — Comparação federativa e série histórica leve

**Status:** aceito para implementação técnica em 26/12/2026; sem ativação de dados oficiais.

## Decisão

- `GET /api/v1/states/{year}/rreo/{period}/comparison`: sempre 27 UFs, mesmo exercício, bimestre, anexo e metodologia. Ordem alfabética na interface. Valores nominais (não ranking, per capita, qualidade de gasto ou total geral). Sem publicação e indicador não disponível preservam nulo, nunca zero; zero informado permanece zero.
- `GET /api/v1/states/{uf}/{year}/rreo/{period}/history`: seis bimestres no exercício selecionado, e 2025/2026 no mesmo bimestre. Pontos acumulados, não somáveis. Exercícios não homologados não geram estimativas.
- Cada ponto disponível referencia versão ativa revisada; link individual permite reproduzir a versão específica. A visão agregada acompanha a revisão corrente, não é um identificador imutável de todo o conjunto. Candidatos e dados sintéticos ficam fora da API pública.
- Novo manifesto SICONFI guarda projeção compacta dos indicadores calculada a partir das células normalizadas. A aprovação recalcula contra os originais, exige correspondência e trava o hash do manifesto. O motor verifica arquivos e manifesto; no caminho frio de projeção nova não abre DuckDB para indicadores. Manifestos antigos continuam válidos, com fallback DuckDB e cache; não são reescritos. As células paginadas mantêm consulta DuckDB por versão.
- Cache de indicadores por versão e fingerprint: 512 KiB, 128 itens, TTL 300 s, quatro cargas simultâneas. Cache de comparação/histórico por revisão do registro e parâmetros: 512 KiB, 32 itens, TTL 15 s, duas cargas simultâneas. Revisão conferida antes/depois; versão ativada nova invalida a chave. A exclusão/corrupção de arquivos sem revisão pode ser notada somente no próximo miss/expiração (HTTP pode durar até o TTL já informado); preservar montagem somente leitura e publicação atômica.
- Uma requisição HTTP por tela, escolha de indicador local sem nova consulta, seleção compartilhável via URL, valores em centavos e percentuais exatos, barra relativa apenas a positivos. Interface responsiva com tabela sem rolagem horizontal nos tamanhos testados. Casos sintéticos separados e sem armazenamento em clientes.
- Sem banco adicional, fila externa, CDN paga ou alteração na VPS. A modelagem de carga continua hipótese (5 chamadas/visita, pico 20 vezes média), não telemetria de tráfego. Mix inclui 5% de comparações e 5% de históricos; acrescentada fase de 120 s a 20 req/s no perfil default, além dos picos anteriores. CI mede 0,5 vCPU e 384 MiB, não o Adão; fases acima do SLO não qualificam escala.

## Evidência e limites

Testes unitários de catálogo, revisão, comparação, histórico, API e decoder. Contrato E2E sintético multi-UF/multi-exercício, zero e ausência; matriz de 7 perfis de navegação. Inventário de descoberta [PLOA/LOA 27 UFs](../audits/state-loa-source-inventory.md): ainda sem validação de ingestão de todos os documentos. Não encerra a issue #9 nem publica dados reais; não prova consistência de todos os bimestres oficiais.
