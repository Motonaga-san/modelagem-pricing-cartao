# Modelagem & Pricing de Cartão

Laboratório interativo para explorar **pricing de anuidade de cartões de crédito** sobre uma base **100% sintética**.
Altere parâmetros econômicos, reajustes por segmento, sensibilidade ao preço e cenários de CLV e veja, ao vivo,
o efeito em **receita, lucro, TPV e churn** em 12 meses.

> ⚠️ Dados sintéticos. Resultados demonstram metodologia e comportamento do gerador; **não** são recomendação
> comercial para carteira real. Ver "Limitações".

**Site:** https://modelagem-pricing-cartao.vercel.app · **Manual:** https://modelagem-pricing-cartao.vercel.app/manual · **Repo:** https://github.com/Motonaga-san/modelagem-pricing-cartao

## O que a página faz

- **Política de reajuste** por segmento × categoria (Viajante, Revolver, Baixo uso, Transacionador × Gold,
  Platinum, Black), de 0% a 30% (suporte do piloto). Presets: sem reajuste, uniforme +10/+20/+30%, segmentada ótima
  e segmentada com guardrail de churn +3 pp.
- **Parâmetros econômicos** ajustáveis: intercâmbio, margem líquida do rotativo, opex por cartão, custo de
  recompensas e nível de anuidade. O lucro de todas as políticas é recalculado no navegador.
- **Sensibilidade ao preço**: multiplicador do churn incremental (0,5×–2,0×) sobre o modelo de churn do piloto.
- **KPIs e gráficos**: lucro/receita/TPV/churn com delta vs. sem reajuste; lucro por política; curvas de
  lucro e churn vs. reajuste uniforme; elasticidade por perfil de uso.
- **Evidência estatística**: intervalos bootstrap (churn por braço, γ recuperado, lucro por política),
  comparativo observacional × randomizado, piloto estendido, uplift e série mensal.
- **CLV de 5 anos**: retenção da política (ou manual), taxa de desconto, cross-sell, custo de reposição e horizonte.
- **Parâmetros e fontes**: separação explícita entre fonte pública (BCB, IBGE, Itaú), benchmark e hipótese.

## Stack

- **Next.js 16** (App Router) + **React 19** + TypeScript.
- CSS próprio (sem dependências de UI), gráficos em SVG.
- **Deploy:** Vercel. **Repo:** GitHub. **Supabase:** opcional (o app usa `public/lab_data.json` por padrão).
- Node 20+.

## Como o cálculo funciona

Cada célula `(segmento, categoria, reajuste d)` é decomponível em componentes econômicos separados, derivados do
pipeline sintético original (`scripts/source-data/segment_curves.csv`):

| Componente | Derivação |
|---|---|
| `retained` | cartões retidos esperados (modelo de churn GBM) |
| `fee_base` | `exp_fee_rev / (1 + d/100)` — anuidade retida sem o reajuste |
| `tpv` | TPV retido |
| `revolve` | `(exp_other_rev − tpv·TIC) / (rotativo_net·12)` — saldo rotativo retido |
| `rewards` | `exp_cost − retained·opex` — custo de recompensas retido |

No navegador (`lib/model.ts`), para a política escolhida:

```
receita = fee_base·feeMult·(1+d/100) + tpv·intercâmbio + revolve·rotativo_net·12
custo   = rewards·rewardsMult + retained·opex
lucro   = receita − custo
churn   = churn_base + sensibilidade·(churn_modelo(d) − churn_base)
```

A validação de fumaça (`scripts/validate_numbers.py`) reconstrói os números de referência do relatório:
base R$ 22,97 mi e segmentada +3 pp R$ 25,83 mi (desvio < 0,05%).

## Estrutura

```
app/                 layout, página e estilos globais
components/          PricingLab (interativo), charts (SVG), ui (primitivos)
lib/                 types, model (recálculo), format
public/lab_data.json dataset pronto para o front-end
scripts/
  export_lab_data.py gera public/lab_data.json a partir de source-data/
  validate_numbers.py confere os números contra o relatório
  source-data/       insumos congelados do pipeline original
sql/lab_schema.sql   esquema opcional para Supabase (tabela + views + RLS)
docs/                fontes dos parâmetros e recomendação executiva
```

## Rodar localmente

```bash
npm install
python scripts/export_lab_data.py   # regenera public/lab_data.json (opcional)
npm run dev                          # http://localhost:3000
npm run typecheck                    # tsc --noEmit
npm run build                        # build de produção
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
estenda `components/PricingLab.tsx` para buscar `lab_cells` em vez de `public/lab_data.json` (a estrutura e as
fórmulas são as mesmas).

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

| Política | Lucro | Churn |
|---|---:|---:|
| Sem reajuste | R$ 22,97 mi | 6,22% |
| Uniforme +20% | R$ 25,26 mi | 12,26% |
| Segmentada (ótima) | R$ 26,13 mi | 12,25% |
| Segmentada (churn +3 pp máx.) | R$ 25,83 mi | 7,21% |

## Limitações

- Base inteiramente sintética; sem validação empírica em clientes reais.
- Intervalos bootstrap não cobrem incerteza de especificação nem validade externa.
- Uplift é exploratório e in-sample; CLV depende de premissas hipotéticas.
- Reajustes de 40–50% (piloto estendido) extrapolam a função do gerador.
- Não inclui concorrência, custo de capital, perdas, tributos, fraude e custo de atendimento reais.

## Licença / uso

Projeto de estudo metodológico (portfólio). Uso comercial exige recalibração com dados internos do emissor e
um piloto controlado.
