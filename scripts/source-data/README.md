# source-data

Artefatos congelados do pipeline sintético original. **Não editar à mão**; regenere pelo pipeline ou documente a mudança.

| Arquivo | Papel |
|---|---|
| `segment_curves.csv` | Curvas por segmento × categoria × reajuste (0–30%). Contém nós de 5/15/25% cujo comportamento é idêntico ao nó inferior; o export os descarta. |
| `ground_truth.json` | Parâmetros verdadeiros do gerador (intercâmbio, rotativo, opex, γ, expoente, multiplicadores). |
| `data.json` | Meta, elasticidade e políticas originais. As políticas atuais são **reotimizadas** por `scripts/export_lab_data.py`. |
| `advanced_results.json` | Bootstrap, observacional, piloto estendido, uplift e série mensal. O bloco `bootstrap.policy_profit` é substituído no export por um bootstrap paramétrico de churn. O bloco `economic_sensitivity` é legado e **não é usado** (base/normalização antiga). |

## Regra de grade

Só os braços **0/10/20/30%** são autoritativos. O export remove qualquer ponto cujo vetor de comportamento
(`exp_retained`, `exp_tpv`, `exp_other_rev`, `exp_cost`) seja idêntico ao do nó anterior. Isso elimina o
"almoço grátis" (anuidade +5 pp sem churn adicional) e mantém a interpolação linear honesta.
