# Auditoria e correção — Modelagem & Pricing de Cartão

Data: 2026-12-08  
Escopo: `1-PROJECTS/modelagem-pricing-cartao`  
Estado: correções aplicadas e verificadas.

## 1. Diagnóstico

### P0 — platôs artificiais e “free lunch”

Os artefatos originais tinham 7 pontos por célula (`0/5/10/15/20/25/30`), mas os nós `5/15/25` repetiam o comportamento do nó inferior:
`churn(5) = churn(0)`, `churn(15) = churn(10)` e `churn(25) = churn(20)`, enquanto a anuidade usava o `d` real.
Isso criava um ganho de receita sem custo de churn — um “free lunch” matemático, não econômico.

**Correção:** o export descarta os nós duplicados e mantém apenas os braços autoritativos do piloto:
`0/10/20/30%`. A interpolação entre braços é linear. Foram descartados 36 pontos (12 células × 3 nós).

### P0 — políticas e referências desatualizadas

As políticas “ótimas” e de guardrail eram calculadas sobre a grade de 7 pontos e ficavam inconsistentes com o artefato publicado.
O bootstrap antigo podia produzir ICs que não continham o próprio ponto estimado.

**Correção:** políticas reotimizadas na grade de 4 braços; bootstrap de churn paramétrico (binomial por célula,
2.000 repetições, seed fixa) e ICs contendo os pontos. `reference_numbers.json` passou a ser a fonte única de verdade.

## 2. Números de referência após a correção

Base: 40 mil cartões, 12 meses, TIC 1,71%, rotativo líquido 1,00% a.m., opex R$180/cartão.

| Política | Margem de contribuição | Churn |
|---|---:|---:|
| Sem reajuste | R$ 22.970.927,46 | 6,2180% |
| Uniforme +10% | R$ 24.274.158,36 | 8,3185% |
| Uniforme +20% | R$ 25.262.357,19 | 12,2554% |
| Uniforme +30% | R$ 25.629.491,02 | 18,5048% |
| Segmentada ótima | R$ 25.824.710,82 | 12,3957% |
| Segmentada com guardrail (+3 pp) | R$ 25.606.388,11 | 8,9797% |

CLV por cartão (12 meses, retenção efetiva): guardrail ≈ R$ 2.004; segmentada irrestrita ≈ R$ 1.896.

## 3. Correções aplicadas

- `scripts/export_lab_data.py`: grade 0/10/20/30, remoção de duplicatas, reotimização de políticas,
  bootstrap paramétrico, `reference_numbers.json`, metadados de integridade e URLs de fontes.
- `scripts/validate_numbers.py`: validação estrita contra `reference_numbers.json` (`TOL=1e-6`),
  grade, contagem de duplicatas, políticas, CIs e ordenação narrativa.
- `lib/labDataset.ts`: validação de schema, rejeição de curvas duplicadas/não monotônicas, presets explícitos,
  CIs de elasticidade e metadados de fonte.
- Remoção de código morto: `lib/model.ts` e `lib/types.ts`; fórmulas canônicas em `lib/pricingModel.ts`.
- Testes: 31 casos cobrindo grade, monotonicidade, ausência de free lunch em 5/15/25, presets, guardrail,
  CLV, dataset inválido e comportamento de abas/preset no componente.
- UI: “lucro” → “margem de contribuição”; nota de contabilidade estática de 12 meses; CIs de elasticidade;
  AUC e células pequenas; abas acessíveis com teclado/hash; preset econômico volta a “custom” ao editar sliders;
  `PricingLab.tsx` reduzido a orquestrador, com abas e gráficos em `components/lab/`.
- Responsividade: barra de KPIs, cards, abas e gráficos ajustados para telas ≤700 px.
- E2E: `scripts/smoke.mjs` sobe o build e valida `/`, `/manual`, `/robots.txt`, `/sitemap.xml` e `/opengraph-image`.
- Docs: números, CLV, definição de margem, caminhos de scripts e limitações alinhados em `README.md`,
  `MANUAL.md`, `docs/recomendacao_executiva.md` e `docs/fontes_parametros.md`.
- Higiene: ESLint 9 + `eslint-config-next`, `npm audit`, CI, `LICENSE`, `requirements.txt`, `.nvmrc`,
  metadata/OG/Twitter, `icon.svg`, `robots.txt`, `sitemap.xml`, headers de segurança e schema SQL atualizado.
- Segurança: Next.js atualizado de 16.2.9 para 16.5.1; `npm audit --audit-level=high` sem vulnerabilidades.
- `advanced.economic_sensitivity` é legado, não é usado e está documentado como tal em `scripts/source-data/README.md`.

## 4. Verificação

```text
npm run check
  typecheck  ok
  lint       ok (0 erros, 0 avisos)
  vitest     31/31
  validate   desvio máximo 0,000000%

npm run build
  rotas: /, /icon.svg, /manual, /opengraph-image, /robots.txt, /sitemap.xml

npm audit --audit-level=high
  0 vulnerabilidades
```

Export idempotente: `public/lab_data.json` e `scripts/reference_numbers.json` mantêm SHA-256 após nova execução.

## 5. Limitações residuais

- Base 100% sintética; não é recomendação comercial para carteira real.
- Quatro braços observados (0/10/20/30%) com interpolação linear; não há resposta contínua observada.
- Contabilidade estática de 12 meses, sem timing intra-anual do churn, funding, perdas, tributos, fraude ou capital.
- Bootstrap paramétrico não cobre incerteza de especificação nem validade externa.
- `components/PricingLab.tsx` foi reduzido a orquestrador; abas, KPIs e gráficos estão em `components/lab/`.
- Cobertura E2E é smoke de rotas (`npm run smoke`), não regressão visual em navegador real.
