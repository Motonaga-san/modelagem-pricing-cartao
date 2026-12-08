# Recomendação executiva — otimização de anuidade
> **Ambiente inteiramente sintético.** Resultados demonstram metodologia e comportamento do gerador; não são recomendação para aplicar em carteira real.

## Resumo
Após recalibrar intercâmbio para 1,71% e margem líquida mensal do rotativo para 1,00% (hipótese conservadora), a política segmentada com limite de +3 pp de churn apresenta lucro de R$ 25.83 mi, contra R$ 22.97 mi sem reajuste (12.5%). A política segmentada irrestrita gera R$ 26.13 mi, porém com churn estimado maior.

## Comparação de políticas (12 meses)
| Política | Lucro (R$ mi) | Δ lucro vs. base | Churn |
|---|---:|---:|---:|
| Sem reajuste | 22.97 | +0.0% | 6.22% |
| Uniforme +10% | 24.27 | +5.7% | 8.32% |
| Uniforme +20% | 25.26 | +10.0% | 12.26% |
| Uniforme +30% | 25.63 | +11.6% | 18.50% |
| Segmentada (ótima) | 26.13 | +13.8% | 12.25% |
| Segmentada (churn +3pp máx.) | 25.83 | +12.5% | 7.21% |

## Parâmetros e fontes
Intercâmbio foi ajustado para 1,71%, conforme TIC média de crédito publicada pelo BCB para o 2º semestre de 2025. Margem líquida do rotativo de 1,00% a.m., opex de R$ 180/ano e custos de recompensas continuam hipóteses. A tarifa Itaú Gold publicada em 19/01/2026 é apenas benchmark de um produto público. Ver `docs/fontes_parametros.md`.

## Evidências de validação e extensões
- Bootstrap de churn por braço: ICs em `docs/advanced_results.json`; ex. controle 5.50% (5.06%–5.91%).
- Recuperação do gamma: modelo estrutural com dose não linear e interação por categoria recupera o parâmetro verdadeiro dentro do IC de 95% nos quatro segmentos. A regressão linear original não é adequada para validar um efeito convexo.
- Série mensal: 8,000 cartões × 24 meses = 192,000 linhas; AUC exploratória com features mensais = 0.635.
- Comparação causal × ingênua: coeficiente observacional 0.166 versus coeficiente ajustado no piloto 0.523. A simulação cria seleção e não representa dados reais.
- Extensão 40–50%: braços simulados apenas para Viajante, Revolver e Transacionador. Os resultados extrapolam a função conhecida do gerador; um piloto real é indispensável.
- Uplift: score individual de efeito de 10 pp gerado para 40,000 cartões. A política individual é exploratória e precisa de validação fora da amostra.
- CLV: cenários de retenção, taxa de desconto, margem de venda cruzada e custo de reposição; todos os parâmetros adicionais são hipóteses.

## Recomendação
Não usar o ótimo irrestrito como recomendação comercial. Manter o limite de churn como guardrail e usar a segmentação como hipótese para um experimento controlado. Antes de decisão real, recalibrar receita líquida de intercâmbio, funding, perdas, custo de recompensas, atendimento, fraude, impostos e custo de capital com dados internos.

## Limitações diretas
- Não há base real nem validação externa.
- Os ICs não capturam incerteza estrutural nem erro de premissas.
- A série mensal foi gerada artificialmente e cobre amostra de 8 mil cartões.
- O viés observacional e o piloto estendido são simulados.
- O modelo de uplift não demonstra ganho causal individual; o efeito individual não é identificável com precisão sem volume e desenho experimental adequados.
- O CLV não inclui concorrência, mudanças de comportamento, saldo/relacionamento completo ou churn recorrente real.

## Uplift e CLV — leituras adicionais

A política individual baseada no modelo exploratório de uplift seleciona +30% para 55.6% dos cartões e produz lucro esperado de R$ 25.72 mi, contra R$ 25.16 mi da política segmentada sob o mesmo modelo de uplift. Essa comparação é **in-sample e model-based**; não demonstra ganho causal ou generalização.

No cenário ilustrativo de retenção anual, desconto de 12%, margem adicional de cross-sell de R$ 60/ano e custo de reposição de R$ 150, a política segmentada com limite de churn +3 pp apresenta CLV aproximado de R$ 2029 por cartão e fica acima da política segmentada irrestrita. A ordenação muda com os parâmetros; ver a tabela completa em `docs/advanced_results.json`.
