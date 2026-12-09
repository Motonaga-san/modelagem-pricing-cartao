# Modelagem & Pricing de Cartão

Laboratório interativo para explorar **pricing de anuidade de cartões de crédito** sobre uma base **100% sintética**.
Altere parâmetros econômicos, reajustes por segmento, sensibilidade ao preço e cenários de CLV e veja, ao vivo,
o efeito em **receita, margem de contribuição, TPV e churn** em 12 meses.

> ⚠️ Dados sintéticos. Resultados demonstram metodologia e comportamento do gerador; **não** são recomendação
> comercial para carteira real. Ver "Limitações".

**Site:** https://modelagem-pricing-cartao.vercel.app · **Manual:** https://modelagem-pricing-cartao.vercel.app/manual · **Repo:** https://github.com/Motonaga-san/modelagem-pricing-cartao

## O que a página faz

- **Cockpit com KPIs fixos**: barra sticky com margem de contribuição, receita, TPV retido e churn, com delta vs. sem reajuste e
  atualização ao vivo; botão para copiar o cenário (JSON) e acesso ao manual.
- **Abas temáticas**: *Simulador & Políticas*, *CLV de Longo Prazo* (3–7 anos), *Evidência Estatística* e
  *Parâmetros & Fontes*, com deep links (`#clv`, `#evidence`, `#sources`).
- **Matriz de reajuste** segmento × categoria (Viajante, Revolver, Baixo uso, Transacionador × Gold, Platinum,
  Black), de 0% a 30%, com heatmap de risco (verde/âmbar/rosa), sliders estilizados e presets: sem reajuste,
  uniforme +10/+20/+30%, segmentada ótima e segmentada com guardrail de churn +3 pp. As curvas usam os quatro
  braços do piloto (0/10/20/30%) com interpolação linear. Presets otimizados exibem aviso quando a economia base muda.
- **Parâmetros econômicos e sensibilidade**: intercâmbio, margem líquida do rotativo, opex por cartão, custo de
  recompensas, nível de anuidade e multiplicador de churn (0,5×–2,0×).
- **Gráficos SVG**: lucro por política, curva de lucro × churn com área em gradiente, marcador da política uniforme
  atual, lucro-base tracejado quando as premissas mudam, guardrail +3 pp, tooltips e eixos em pt-BR (`mi`).
- **Evidência estatística**: bootstrap (churn por braço, γ recuperado, lucro por política com IC 95%),
  comparativo observacional × randomizado, piloto estendido, uplift e série mensal.
- **CLV de 3–7 anos** (default 5): retenção da política ou manual, taxa de desconto, cross-sell, custo de
  reposição e horizonte.
- **Parâmetros e fontes**: separação explícita entre fonte pública (BCB, IBGE, Itaú), benchmark e hipótese.

## Stack

- **Next.js 16** (App Router) + **React 19** + TypeScript.
- CSS próprio (sem dependências de UI), gráficos em SVG; **Plus Jakarta Sans** + **JetBrains Mono**
  (`font-variant-numeric: tabular-nums`) no visual "Executive Quant".
- **Deploy:** Vercel. **Repo:** GitHub. **Supabase:** opcional (o app usa `public/lab_data.json` por padrão).
- Node 20+.

## Como o cálculo funciona

Cada célula `(segmento, categoria, reajuste d)` é decomponível em componentes econômicos separados, derivados do
pipeline sintético original (`scripts/source-data/segment_curves.csv`). As curvas usam os quatro braços
autoritativos do piloto — **0/10/20/30%** — e interpolação linear entre eles. Os nós de 5/15/25% dos artefatos
originais eram duplicatas defasadas do nó inferior e foram descartados pelo export.

| Componente | Derivação |
|---|---|
| `retained` | cartões retidos esperados (modelo de churn GBM) |
| `fee_base` | `exp_fee_rev / (1 + d/100)` — anuidade retida sem o reajuste |
| `tpv` | TPV retido |
| `revolve` | `(exp_other_rev − tpv·TIC) / (rotativo_net·12)` — saldo rotativo retido |
| `rewards` | `exp_cost − retained·opex` — custo de recompensas retido |

A fórmula canônica está em `lib/pricingModel.ts`. O cockpit (`components/PricingLab.tsx`) espelha essas mesmas fórmulas
e recebe as curvas completas de cada célula via `lib/labDataset.ts`, que valida `public/lab_data.json` e o converte no formato
do componente.

```
receita  = fee_base·feeMult·(1+d/100) + tpv·intercâmbio + revolve·rotativo_net·12
custo    = rewards·rewardsMult + retained·opex
margem   = receita − custo
churn    = churn_base + sensibilidade·(churn_modelo(d) − churn_base)
```

A validação (`scripts/validate_numbers.py`) reconstrói os números de `scripts/reference_numbers.json`:
base R$ 22,97 mi e segmentada +3 pp R$ 25,61 mi (desvio < 0,0001%). O adaptador injeta as curvas completas, então
KPIs, presets e a curva do cockpit usam exatamente a mesma economia validada.

> "Margem" aqui é **margem de contribuição** de 12 meses: não inclui perdas, funding, tributos, fraude nem custo de capital.

## Estrutura

```
app/                 layout, página (SSG), manual e estilos globais
components/          PricingLab.tsx (orquestrador) + lab/ (abas, KPIs e gráficos)
lib/                 pricingModel (canônico), labDataset (adaptador validado), format
public/lab_data.json dataset validado consumido pelo site
scripts/
  export_lab_data.py gera public/lab_data.json e reference_numbers.json
  validate_numbers.py confere os números e a integridade da grade
  smoke.mjs          sobe o build e valida rotas públicas
  source-data/       insumos congelados do pipeline original
sql/lab_schema.sql   esquema opcional para Supabase (tabela + views + RLS)
docs/                fontes dos parâmetros e recomendação executiva
```

## Rodar localmente

```bash
npm ci
python scripts/export_lab_data.py   # regenera public/lab_data.json (opcional)
npm run dev                          # http://localhost:3000
npm run typecheck                    # tsc --noEmit
npm run lint                         # eslint
npm test                             # vitest
npm run build                        # build de produção
npm run smoke                        # sobe o build e testa rotas
python scripts/validate_numbers.py  # confere dataset e referências
npm run check                        # typecheck + lint + testes + validação
npm audit --audit-level=high         # dependências
```

## Atualizar dados

Os insumos ficam em `scripts/source-data/` (curvas, ground truth, resultados avançados).
Rode o pipeline sintético original, copie os novos artefatos e execute:

```bash
python scripts/export_lab_data.py
python scripts/validate_numbers.py
```

## Deploy (Vercel + Supabase opcional)

Vercel:

```bash
npx vercel@latest --prod --yes
```

Supabase (opcional): execute `sql/lab_schema.sql` no SQL Editor, importe as células e, se quiser ler do banco,
estenda `app/page.tsx`/`lib/labDataset.ts` para montar o `LabDataset` a partir de `lab_cells` (o formato do
componente e as fórmulas permanecem os mesmos).

## Parâmetros e fontes

| Parâmetro | Valor | Natureza |
|---|---:|---|
| Intercâmbio crédito (TIC) | 1,71% do TPV | Fonte BCB (2S2025) |
| MDR crédito | 2,10% | Referência (não é receita do emissor) |
| Anuidade Gold (Itaú) | R$ 207,60–499,20/ano | Benchmark público |
| IPCA 2025 | 4,26% | Referência IBGE |
| Margem líquida do rotativo | 1,00% a.m. | Hipótese |
| Opex por cartão | R$ 180/ano | Hipótese |
| Recompensas | Gold 0,20% · Platinum 0,50% · Black 0,90% do TPV | Hipótese |
| Anuidades base | Gold R$300 · Platinum R$600 · Black R$1.200 | Cenário sintético |

Detalhe e URLs em `docs/fontes_parametros.md`.

## Números de referência (12 meses, 40 mil cartões)

| Política | Margem | Churn |
|---|---:|---:|
| Sem reajuste | R$ 22,97 mi | 6,22% |
| Uniforme +20% | R$ 25,26 mi | 12,26% |
| Segmentada (ótima) | R$ 25,82 mi | 12,40% |
| Segmentada (churn +3 pp máx.) | R$ 25,61 mi | 8,98% |

## Limitações

- Base inteiramente sintética; sem validação empírica em clientes reais.
- Curvas estimadas em quatro braços (0/10/20/30%) com interpolação linear; não há resposta contínua observada.
- Intervalos bootstrap de lucro são paramétricos (churn binomial por célula) e não cobrem incerteza de especificação nem validade externa.
- Uplift é exploratório e in-sample; CLV depende de premissas hipotéticas.
- Reajustes de 40–50% (piloto estendido) extrapolam a função do gerador.
- A contabilidade é estática de 12 meses (sem timing intra-anual do churn) e não inclui concorrência, custo de capital, perdas, tributos, fraude e custo de atendimento reais.

## Licença

MIT — ver `LICENSE`.
