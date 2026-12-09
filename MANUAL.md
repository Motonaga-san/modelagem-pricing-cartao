# Manual — Modelagem & Pricing de Cartão

Este manual explica **cada variável** do laboratório e **como um(a) data scientist** usaria a página para modelar uma decisão de anuidade. O documento é a fonte única: o site renderiza este mesmo arquivo em `/manual`.

> **Aviso permanente.** Todos os dados são **sintéticos**. O site é um laboratório de método e de cenários. Ele **não** é uma recomendação comercial para carteira real. Antes de decidir, recalibre economia interna, valide o uplift fora da amostra e rode um piloto controlado.

---

## 1. O problema de decisão em 30 segundos

O objetivo é escolher **quanto reajustar a anuidade** de cada grupo de clientes, equilibrando dois efeitos opostos:

- **Reajustar aumenta a receita de anuidade** por cartão que permanece.
- **Reajustar aumenta o churn** — e o churn destrói receita de intercâmbio, de rotativo e a própria anuidade futura.

O lucro não é "prever churn"; é uma **decisão econômica**:

```
margem(política) = Σ_células [ receita_anuidade + intercâmbio + rotativo − recompensas − opex ] × retenção
```

> Neste manual, "lucro" e "margem" significam **margem de contribuição de 12 meses**: não inclui perdas, funding, tributos, fraude nem custo de capital.

A página permite mexer nas duas partes dessa equação: **(a) a resposta comportamental ao preço** (curvas de churn por segmento e sensibilidade) e **(b) a economia unitária** (intercâmbio, rotativo, opex, recompensas, anuidade).

---

## 2. Mapa da página (o que cada aba responde)

A página é um **cockpit com barra fixa de KPIs** e quatro abas, com deep links (`#clv`, `#evidence`, `#sources`).
O botão **Copiar cenário JSON** exporta a política e a economia vigentes.

**Barra fixa (presente em todas as abas)**

| Elemento | Pergunta que responde |
|---|---|
| KPIs sticky | Qual o lucro/receita/TPV/churn da minha política *agora* e quanto muda vs. sem reajuste? |
| Ações do topo | Como copiar o cenário para análise externa ou abrir o manual? |

**Aba Simulador & Políticas**

| Elemento | Pergunta que responde |
|---|---|
| Matriz de reajuste (heatmap) | Quanto estou reajustando em cada segmento × categoria e qual o risco de churn? |
| Presets | Como minha simulação se compara às referências? Presets otimizados avisam quando a economia base muda. |
| Lucro por política | Qual o lucro e o churn de cada preset vs. a minha política? |
| Curva de lucro e churn | O que aconteceria com um reajuste **uniforme** de 0% a 30%? Onde está meu ponto uniforme, o guardrail e a curva base quando mudo a economia? |
| Parâmetros econômicos e sensibilidade | Quanto do lucro vem de intercâmbio, rotativo, recompensas, opex e anuidade? Como o ranking muda se eu errar a premissa? |

**Aba CLV de Longo Prazo (3–7 anos)**

| Elemento | Pergunta que responde |
|---|---|
| CLV por política | Qual o valor de longo prazo e o ranking muda com retenção, desconto, cross-sell e horizonte? |

**Aba Evidência Estatística**

| Elemento | Pergunta que responde |
|---|---|
| Elasticidade por perfil | Quais perfis suportam mais reajuste antes de perder retenção? |
| Causalidade × observacional | Por que uma base observacional "ingênua" distorce a leitura da elasticidade? |
| Churn por braço (IC 95%) | Qual a incerteza amostral do churn em cada braço do piloto? |
| Recuperação do γ | O modelo estrutural recupera o γ verdadeiro dentro do IC? |
| Lucro por política (bootstrap) | Qual a incerteza do lucro de cada política? |
| Piloto estendido (40–50%) | Quais os limites da extrapolação para braços fora do suporte? |
| Uplift e série mensal | O que o modelo individual e a base temporal ilustram — e o que **não** provam? |

**Aba Parâmetros & Fontes**

| Elemento | Pergunta que responde |
|---|---|
| Tabela de parâmetros | O que é fonte pública, benchmark ou hipótese? |

---

## 3. Os dados por trás do site

- **40.000 cartões** sintéticos, com clientes, cartões, métricas de 12 meses e um **piloto randomizado** de reajuste (braços 0, 10, 20, 30%).
- **4 segmentos comportamentais** (como o cliente usa o cartão): `Viajante`, `Revolver`, `Baixo uso`, `Transacionador`.
- **3 categorias** (nível do produto): `Gold`, `Platinum`, `Black`.
- Cruzando segmento × categoria, há **12 células**; cada célula tem uma curva de churn e uma decomposição econômica.
- O modelo de churn usado nas curvas é um **gradient boosting** (AUC ≈ 0,78) com restrição de monotonicidade: mais reajuste → não menos churn.

O **gerador** (verdade do processo) usa este logit de churn, por cartão:

```
logit0 = −2,6 − 0,15·(tenure_meses/12) + intercepto_segmento
         − 0,2·z(renda) + 0,5·reclamações − 0,4·engajamento_digital

γ_cartão = γ_segmento × multiplicador_categoria

p_churn(reajuste) = sigmoide( logit0 + γ_cartão × (reajuste/10)^1,15 )
```

Parâmetros verdadeiros:

| Segmento | γ por +10 pp | Intercepto |
|---|---:|---:|
| Baixo uso | 0,50 | +0,8 |
| Transacionador | 0,30 | 0,0 |
| Revolver | 0,18 | −0,2 |
| Viajante | 0,10 | −0,3 |

| Categoria | Multiplicador do γ |
|---|---:|
| Gold | 1,2 |
| Platinum | 1,0 |
| Black | 0,7 |

O **expoente 1,15** torna o efeito do preço **convexo**: os primeiros pontos percentuais de reajuste doem menos que os últimos. Isso é central: a elasticidade não é constante, e uma regressão linear simples subestima o efeito nas pontas.

> Por que sintético? Porque os parâmetros "verdadeiros" são conhecidos. Isso permite validar a metodologia (o modelo recupera o que foi gerado?) sem confundir essa validação interna com evidência empírica sobre clientes reais.

---

## 4. As variáveis, uma a uma

### 4.1 Variável de política — reajuste `d`

- **O que é:** aumento percentual da anuidade, por célula `(segmento, categoria)`.
- **Unidade:** % sobre a anuidade atual.
- **Faixa na UI:** 0% a 30%, passo 1%. **0–30% é o suporte do piloto** — fora disso não há evidência, só extrapolação.
- **Efeitos simultâneos:**
  1. **Receita de anuidade:** `fee_base × (1 + d/100)`.
  2. **Churn:** sobe ao longo da curva da célula.
- **Como é usado no cálculo:** o site interpola linearmente a curva da célula, que foi estimada nos braços autoritativos `d ∈ {0, 10, 20, 30}`. Os nós intermediários de 5/15/25% dos artefatos antigos eram duplicatas do nó inferior e foram descartados.

**Controles de política:**

| Controle | Comportamento |
|---|---|
| Slider "aplicar a todos" | Define o mesmo `d` em todas as 12 células (reajuste uniforme). |
| Sliders por célula | Ajuste fino por segmento e categoria. |
| Preset **Sem reajuste** | Todas as células em 0%. É o **baseline** dos deltas. |
| Preset **Uniforme +10/+20/+30%** | Mesmo reajuste em todas as células. |
| Preset **Segmentada (ótima)** | Para cada célula, o `d` que **maximiza o lucro** (sem limite de churn), calculado na economia base. |
| Preset **Segmentada (churn +3pp máx.)** | Para cada célula, o `d` que maximiza o lucro **sujeito a** churn(célula) − churn_base ≤ 3 pp. É o **guardrail**. |

> **Cuidado importante:** os presets "ótima"/"+3pp" foram otimizados com a **economia base** (intercâmbio 1,71%, rotativo 1,00% a.m., anuidades 300/600/1.200). Se você mudar os parâmetros econômicos, o lucro de cada preset é recalculado, mas **a escolha de `d` não é re-otimizada**. Ou seja, "ótima" deixa de ser ótima sob outra economia. Reaplique um preset e refine manualmente depois de mudar a economia.

### 4.2 Parâmetros econômicos

Todos entram apenas no **lucro**; **não alteram o churn** (exceto pela sensibilidade, seção 4.3). Isso é intencional: a resposta ao preço é estimada separadamente da economia unitária.

| Variável (UI) | Unidade / faixa | Base | Como entra no cálculo | Significado de negócio |
|---|---|---|---|---|
| **Intercâmbio (TIC crédito)** | % do TPV · 0–4% | **1,71%** | `interchange_rev = TPV × intercâmbio` | Receita que o emissor recebe do arranjo por transação. Proxy; varia por MCC, canal e parcelamento. |
| **Margem líquida do rotativo** | % a.m. · 0–5% | **1,00%** | `interest_rev = saldo_rotativo × margem × 12` | Margem **após** funding e perdas. **Não** é a taxa cobrada do cliente. |
| **Opex por cartão** | R$/ano · 0–600 | **180** | `opex_cost = retidos × opex` | Custo fixo anual por cartão ativo (serviço, fraude, atendimento etc.). |
| **Custo de recompensas** | % do custo base · 0–200% | **100%** | `rewards_cost = recompensas_base × multiplicador` | Multiplicador sobre o custo de pontos. Base: Gold 0,20% · Platinum 0,50% · Black 0,90% do TPV. |
| **Nível de anuidade** | % da anuidade base · 50–150% | **100%** | `fee_rev = fee_base × nível × (1 + d/100)` | Multiplicador do patamar de anuidade (Gold R$300 · Platinum R$600 · Black R$1.200). |

**Presets econômicos** (atalhos):

- **Base (BCB 1,71%)** — intercâmbio 1,71%; rotativo 1,00% a.m.; opex 180; recompensas 100%; anuidade 100%.
- **Conservador** — intercâmbio 1,40%; rotativo 0,60% a.m.; opex 220; recompensas 110%.
- **Estresse** — intercâmbio 1,20%; rotativo 0,50% a.m.; opex 240; recompensas 125%; anuidade 95%.

**Armadilhas conceituais:**

- **TIC ≠ MDR.** O MDR (≈2,10%) é o lado do credenciador, **não** receita do emissor. Não somar.
- **Taxa do rotativo ≠ margem líquida.** A taxa cobrada do cliente não é o que sobra para o banco após funding, inadimplência e tributos.
- **Anuidade cheia ≠ anuidade efetiva.** Descontos e isenções reduzem a receita; o `fee_base` já reflete o desconto médio por cartão.
- **Recompensas:** o custo relevante é o **efetivamente resgatado**, não o acumulado nominal (breakage, subsídios, parceiros).

> **Leitura da curva uniforme.** O card "Curva de Lucro e Churn" é um cenário em que **todas** as células recebem o mesmo `d`; ele **não** responde aos sliders da matriz. O marcador vertical mostra o ponto da política atual quando ela é uniforme. Ao mudar a economia ou a sensibilidade, a curva é recalculada; a linha **tracejada cinza** mantém o lucro com as premissas iniciais, para comparar o deslocamento.

### 4.3 Sensibilidade ao preço (multiplicador de churn)

- **O que é:** multiplicador `s` aplicado ao **churn incremental** de cada reajuste.
- **Faixa:** 0,5× a 2,0×. **1,0× = modelo de churn do piloto.**
- **Fórmula:** `churn_ajustado(d) = churn_base + s × (churn_modelo(d) − churn_base)`.

Interpretação:

- `s > 1` → clientes **mais** sensíveis; reajustes agressivos custam mais retenção; o guardrail de churn ganha valor.
- `s < 1` → clientes **mais** tolerantes; reajustes maiores ficam mais atrativos.
- `s = 1` → comportamento exatamente igual ao modelo estimado.

> **Isto não re-estima o γ.** É um teste de robustez: "e se a elasticidade real for 30% maior ou menor que a minha?". Formalmente, o gerador usa `γ·(d/10)^1,15`; o multiplicador escala o **efeito incremental em churn**, não o γ por unidade de dose. Use para estresse, não como estimativa.

### 4.4 Variáveis de CLV (valor do cliente no tempo)

| Variável | Faixa | Default | Como entra |
|---|---|---|---|
| **Retenção anual** | modo política ou manual 60–99% | retenção da política | `retenção = retidos / cartões` (ou override manual) |
| **Taxa de desconto** | 6–18% a.a. | 12% | desconto dos fluxos futuros |
| **Margem de cross-sell** | R$0–120/ano | R$60/ano | receita adicional anual por cliente retido |
| **Custo de reposição** | R$0–300 | R$150 | custo de adquirir um cliente novo (subtraído do CLV) |
| **Horizonte** | 3–7 anos | 5 anos | número de anos do fluxo |

Fórmula implementada:

```
margem_anual_por_cartão = lucro_da_política / n_cartões

CLV = Σ_{ano=1..H} [ retenção^(ano−1) × (margem + cross_sell) / (1+desconto)^ano ] − reposição
```

Leitura: o CLV **não** é o lucro de 12 meses; ele capitaliza a margem recorrente e penaliza o churn ano após ano. Por isso políticas com **mais lucro no ano 1** podem perder para políticas com **mais retenção** quando a retenção, o cross-sell e o desconto favorecem o longo prazo.

### 4.5 Grandezas derivadas (o que os números significam)

Para cada célula, no reajuste `d`, com parâmetros econômicos vigentes:

```
retained           = n_cards × (1 − churn_ajustado(d))
fee_rev             = fee_base × nível_anuidade × (1 + d/100) × escala
interchange_rev     = TPV_retido × intercâmbio
interest_rev        = saldo_rotativo_retido × margem_rotativo × 12
rewards_cost        = recompensas_base × multiplicador_recompensas × escala
opex_cost           = retained × opex
revenue             = fee_rev + interchange_rev + interest_rev
cost                = rewards_cost + opex_cost
profit              = revenue − cost
```

Onde `escala = retained_ajustado / retained_modelo` propaga a retenção a todos os componentes mantidos. No total da política, `churn = 1 − Σretained / Σn_cards`.

**Deltas dos KPIs:** sempre comparam a **sua política** contra **sem reajuste**, com **os mesmos** parâmetros econômicos. Isso isola o efeito da política do efeito de mudar premissas. Para comparar cenários econômicos, observe os valores absolutos, não o delta.

**TPV retido** cai com o churn porque você perde o volume dos clientes que saem; ele não responde ao preço diretamente (não modelamos redução de gasto por causa da anuidade).

### 4.6 Evidência estatística (o que cada painel valida)

- **Churn por braço (IC 95%)** — bootstrap percentil do churn em cada braço do piloto. Mostra a incerteza amostral da resposta.
- **Elasticidade por perfil** — elasticidade-preço da retenção (arco 0→20%): `%Δretenção / %Δpreço`. Valores de menor magnitude = perfil tolerante.
- **Recuperação do γ** — o modelo estrutural (dose não linear + interação por categoria) recupera o γ verdadeiro dentro do IC? "OK" indica validação interna bem-sucedida.
- **Lucro por política (IC 95%)** — bootstrap paramétrico de contagens retidas (Binomial por célula), condicionado ao gerador.
- **Causalidade × observacional** — coeficiente "ingênuo" de uma base observacional (com seleção) vs. o coeficiente ajustado do piloto randomizado. A diferença **demonstra viés de seleção**; não é uma estimativa do viés de um banco real.
- **Piloto estendido (40–50%)** — braços simulados para Viajante/Revolver/Transacionador. **Extrapolação** da função do gerador; serve para testar código e explorar cenários, não como evidência.
- **Uplift** — modelo exploratório de efeito individual (interações tratamento × características). A comparação de política é **in-sample e model-based**; não prova ganho causal generalizável.
- **Série mensal** — 8.000 cartões × 24 meses (192 mil linhas) e AUC exploratória (~0,635) com features de tendência/inatividade. Ilustra engenharia de features temporais.

---

## 5. Como um(a) data scientist usaria o site

O fluxo abaixo é a sequência recomendada. Cada etapa usa uma parte da página e termina com uma **decisão ou uma pergunta de validação**.

### Passo 0 — Enquadrar a decisão
Defina antes de mexer em sliders:
- **Objetivo:** maximizar lucro de 12 meses? maximizar CLV? maximizar receita?
- **Restrição:** teto de churn incremental (guardrail), teto de reajuste por segmento, restrições contratuais/regulatórias.
- **Métrica de decisão:** lucro (12m), churn (pp), CLV/cartão.
- **Cenário-base econômico:** qual conjunto de premissas você considera crível (Base/Conservador/Estresse).

### Passo 1 — Estabelecer o baseline e ler a decomposição
1. Deixe **Sem reajuste** e a economia **Base**.
2. Anote os quatro KPIs e os chips de decomposição (intercâmbio / rotativo / recompensas / opex / anuidade).
3. Pergunte: **quanto do lucro vem de anuidade vs. intercâmbio vs. rotativo?** Isso diz qual alavanca importa. Em carteiras transacionais, intercâmbio domina; em carteiras com rotativo alto, a margem financeira domina.

### Passo 2 — Sensibilidade econômica (qual premissa manda?)
Teste **uma variável por vez** e observe a variação do lucro:
1. Intercâmbio: 1,71% → 1,40% → 1,20%. Note a queda ≈ `TPV × Δtaxa`.
2. Rotativo: 1,00% → 0,60% → 0,50% a.m.
3. Recompensas: 100% → 125%.
4. Opex: 180 → 240.
5. Compare **Base vs Conservador vs Estresse** e veja se o **ranking das políticas muda**.

Objetivo: identificar a premissa **dominante** e a que mais precisa de dado interno. Se o ranking de políticas é sensível a uma premissa, essa premissa é uma **prioridade de validação** antes de decidir.

### Passo 3 — Robustez do churn
1. Volte à economia Base.
2. Leve a **sensibilidade ao preço** a 1,5× e 2,0×.
3. Observe: o lucro dos reajustes agressivos (uniforme +30%, segmentada ótima) cai mais que o do guardrail (+3pp).
4. Cruze com o painel de **elasticidade** e **recuperação do γ**: perfis como "Baixo uso" têm γ alto (mais sensíveis); "Viajante" tolera mais.

Objetivo: escolher uma política **robusta**, não a que só vence no ponto estimado. Se o guardrail vence em 1,0× e continua competitivo em 2,0×, é um bom candidato.

### Passo 4 — Otimizar a política sob guardrail
1. Aplique **Segmentada (churn +3pp máx.)**.
2. Refine célula a célula: onde o lucro marginal de +5 pp ainda supera o custo do churn incremental? Onde já não compensa?
3. Compare com **Segmentada (ótima)** para ver **quanto lucro você abre mão** em troca de menos churn.
4. Observe o gráfico **Lucro por política** e a curva de **lucro vs. churn**: procure o "joelho" da curva (onde ganhos de lucro ficam pequenos e o churn dispara).

Regra prática: prefira o ponto onde o **lucro marginal por pp adicional de churn** começa a cair. O guardrail formaliza isso.

### Passo 5 — Valor de longo prazo (CLV)
1. Na aba **CLV de Longo Prazo (3–7 anos)**, fixe um cenário realista (ex.: desconto 12%, cross-sell R$60, reposição R$150, horizonte 5).
2. Compare o **CLV/cartão** entre políticas.
3. Teste retenção manual (ex.: 88%, 92%, 96%) e veja se o **ranking inverte**.
4. Pergunte: a política que maximiza lucro de 12 meses continua vencendo em CLV? Se não, o guardrail tende a ganhar relevância.

### Passo 6 — Checar validade antes de confiar
- Os **ICs de bootstrap** são largos? Políticas muito próximas em lucro podem ser estatisticamente indistinguíveis.
- O **γ foi recuperado** nos quatro segmentos? Se não, a especificação do modelo precisa de ajuste.
- A **comparação observacional × randomizado** lembra que elasticidade de base observacional é enviesada por seleção.
- O **uplift** é in-sample: trate como hipótese, não como ganho garantido.
- Reajustes **> 30%** são extrapolação — não use como evidência.

### Passo 7 — Traduzir para um experimento real
O site não substitui um piloto. Para levar a decisão ao mundo real:
1. **Desenho:** randomize clientes elegíveis em braços (ex.: 0%, +10%, +20%) e/ou um braço "política segmentada".
2. **Guardrail:** monitore churn incremental, reclamações e NPS; defina critério de parada.
3. **Métricas:** lucro por cliente, churn, TPV, ativação, cancelamentos.
4. **Tamanho/inferência:** dimensione para detectar a diferença de churn que importa; use os ICs como ponto de partida de variabilidade.
5. **Validação econômica:** substitua as hipóteses (funding, perdas, tributos, fraude, atendimento) por dados internos.
6. **Uplift:** valide out-of-time e com overlap antes de qualquer personalização individual.

### Passo 8 — Documentar a decisão
Registre: premissas usadas (e fontes), política escolhida, métricas, sensibilidade (o que mudaria a decisão), riscos e o plano de experimento. O site já separa **fonte / benchmark / hipótese** na seção de parâmetros — use isso na documentação.

---

## 6. Exemplos guiados

### Exemplo A — Baseline vs. guardrail (economia base)
- **Sem reajuste:** margem ≈ **R$ 22,97 mi**, churn ≈ **6,22%**.
- **Segmentada +3pp:** margem ≈ **R$ 25,61 mi** (+11,5%), churn ≈ **8,98%** (+≈2,8 pp).
- Leitura: captura-se a maior parte do ganho de margem com um aumento de churn controlado.

### Exemplo B — Errar o intercâmbio derruba o lucro
- Base TPV retido ≈ R$ 1,16 bi. A receita de intercâmbio é ≈ `1,16 bi × 1,71% ≈ R$ 19,8 mi`.
- Se o intercâmbio real fosse 1,40%, a receita cairia ≈ `1,16 bi × 0,31% ≈ R$ 3,6 mi`, levando o lucro-base para ≈ **R$ 19,4 mi**.
- Leitura: **uma premissa de 0,31 pp muda o lucro mais que muitos reajustes.** Valide a TIC com dados do arranjo antes de otimizar.

### Exemplo C — Sensibilidade 1,5×
- Aumente a sensibilidade para 1,5×. O churn incremental de cada reajuste cresce 50%.
- O lucro das políticas agressivas cai mais; o guardrail +3pp se torna relativamente mais atrativo.
- Leitura: a **robustez** é mais importante que o ótimo pontual.

### Exemplo D — CLV inverte o ranking
- Com desconto 12%, cross-sell R$60/ano e reposição R$150, a política **segmentada com limite de +3 pp** tende a superar a **segmentada irrestrita** em CLV/cartão (≈ R$ 2.004/cartão no cenário base; a irrestrita ≈ R$ 1.896).
- Leitura: menos churn no ano 1 compõe ao longo do horizonte (5 anos no default). O ranking depende do cenário — teste.

---

## 7. Erros comuns e como evitá-los

1. **Tratar o ótimo sintético como recomendação comercial.** O ótimo é interno ao gerador. Use como hipótese para um piloto.
2. **Ler a elasticidade de uma base observacional como causal.** A seleção (quem recebeu o reajuste) distorce. O piloto randomizado é o padrão-ouro.
3. **Extrapolar além de 30%.** Acima do suporte do piloto, você está fora da evidência.
4. **Confundir TIC com MDR.** São lados diferentes da transação.
5. **Usar a taxa do rotativo como margem.** Margem líquida exige funding, perdas, tributos.
6. **Ignorar o custo de recompensas efetivo.** Breakage, resgate e subsídios mudam tudo.
7. **Achar que bootstrap cobre tudo.** Ele mede incerteza **amostral** condicionada ao gerador, não incerteza de especificação nem validade externa.
8. **Otimizar no ano 1 e ignorar CLV.** A decisão de preço tem consequência intertemporal.
9. **Esquecer que mudar a economia não re-otimiza os presets.** Refaça a política após recalibrar.
10. **Confundir "delta vs. sem reajuste" com "efeito econômico".** Deltas isolam a política; cenários econômicos mudam o nível.

---

## 8. Glossário

| Termo | Definição |
|---|---|
| **TPV** | Volume total de pagamentos (valor transacionado no cartão). |
| **TIC / intercâmbio** | Receita que o emissor recebe do arranjo por transação. |
| **MDR** | Taxa do credenciador (lado do lojista). Não é receita do emissor. |
| **Churn incremental** | Aumento de churn causado pelo reajuste, acima do churn base. |
| **γ (gamma)** | Coeficiente de sensibilidade ao preço no logit de churn, por +10 pp de reajuste. |
| **Elasticidade da retenção** | `%Δretenção / %Δpreço` (arco 0→20%). |
| **Guardrail** | Restrição de churn incremental máximo aceitável. |
| **Bootstrap (IC 95%)** | Reamostragem para estimar incerteza amostral; aqui, condicionada ao gerador. |
| **Uplift** | Efeito heterogêneo do tratamento (aqui, do reajuste) por cliente. |
| **CLV** | Valor do cliente ao longo do tempo (fluxo de margem descontado, líquido de reposição). |
| **Segmento comportamental** | Como o cliente usa o cartão (Viajante, Revolver, Baixo uso, Transacionador). |
| **Categoria** | Nível do produto (Gold, Platinum, Black). |
| **Revolve / rotativo** | Saldo que o cliente carrega e paga juros. |
| **Breakage** | Pontos não resgatados (reduzem o custo efetivo de recompensas). |
| **Opex** | Custo operacional fixo por cartão. |

---

## 9. Onde olhar no código e nos dados

- `lib/pricingModel.ts` — referência canônica das fórmulas (interpolação, células, política, CLV); o cockpit espelha.
- `lib/labDataset.ts` — adaptador validado de `public/lab_data.json` para as props do cockpit (curvas, presets, evidência).
- `components/PricingLab.tsx` — orquestrador do cockpit: barra sticky, abas, estado de política/economia e export JSON.
- `components/lab/` — abas (`SimulatorTab`, `ClvTab`, `EvidenceTab`, `SourcesTab`), KPI bar e helpers compartilhados.
- `public/lab_data.json` — dataset que o site carrega (células decompostas, políticas, evidência, fontes).
- `scripts/export_lab_data.py` — como o dataset é derivado das curvas do pipeline e como os presets são reotimizados.
- `scripts/validate_numbers.py` — reconstrução dos números de referência (base R$ 22,97 mi; +3pp R$ 25,61 mi).
- `sql/lab_schema.sql` — esquema opcional para Supabase (tabela `lab_cells` + views + RLS).
- `docs/fontes_parametros.md` — fontes, datas e separação entre dado público e hipótese.
- `docs/recomendacao_executiva.md` — leitura executiva e limitações.

---

## 10. Checklist rápido de uso

- [ ] Defini objetivo, restrição (guardrail) e métrica de decisão.
- [ ] Estabeleci o baseline e li a decomposição do lucro.
- [ ] Testei sensibilidade econômica (intercâmbio, rotativo, recompensas, opex) e achei a premissa dominante.
- [ ] Testei robustez do churn (0,5×–2,0×).
- [ ] Escolhi/refinei a política sob guardrail e comparei com o ótimo irrestrito.
- [ ] Avaliei CLV e verifiquei se o ranking inverte.
- [ ] Chequei ICs, recuperação do γ, viés observacional e limites do uplift/extensão.
- [ ] Traduzi a decisão para um desenho experimental com métricas e guardrails.
- [ ] Documentei premissas, riscos e o que mudaria a decisão.

> Se você só puder fazer três coisas: **(1)** valide a economia interna, **(2)** teste a robustez do churn e **(3)** rode um piloto controlado antes de qualquer decisão real.
