# ADR 0014 — MVP estático no GitHub Pages

Data: 26/12/2026. Bruno autorizou publicação pública no GitHub Pages, paralela ao MVP privado no Adão.

- Manter API, DuckDB, catálogo Parquet e UI React existentes. O modo `VITE_STATIC_SNAPSHOT=1` substitui somente o transporte HTTP por um Web Worker. Nenhuma API do Adão é publicada.
- Capturar / validar os 55 documentos SIOP e SICONFI 2026 b5, comparar identificadores, escopo, quantidade de registros, arquivos, bytes e SHA-256 com a auditoria fixa. Dados divergentes falham antes da aprovação ou da publicação. Não aprovar automaticamente novas versões.
- Usar DuckDB para exportar códigos/descrições com dicionários e centavos como texto; o worker calcula agregações e facetas com BigInt, preserva nulos, ambiguidade e ordenação. Consultas de estados são projeções do mesmo domínio e dados celulares por UF; anexos jamais são cruzados artificialmente.
- A fotografia é explicitamente datada; não promete atualização contínua, histórico completo ou escopo além do recorte. Atualizações requerem nova revisão. Cache de navegador/worker, download sob demanda por UF, federal compactado com gzip.
- Software AGPL-3.0; dados SIOP de reutilização aberta, SICONFI ODbL 1.0; atribuição, licenças e download do acervo original e derivado, sem registro operacional privado. Sem trackers ou cadastro.
- Publicar pela GitHub Actions (base /completa-ploa/), com paridade sobre dados reais e smoke de navegador. O deploy requer Pages configurado para GitHub Actions. Não alterar Adão, DNS, proxy ou contratar infraestrutura. GitHub Pages tem limites próprios de transferência; não é uma homologação de escala.
