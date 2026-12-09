-- Modelagem & Pricing de Cartão — esquema opcional (Postgres / Supabase)
-- Dados 100% sintéticos. O dashboard funciona sem Supabase (usa public/lab_data.json).
-- Execute no SQL Editor do Supabase apenas se quiser servir as curvas pelo banco.
-- Referência apenas: a fonte canônica de fórmulas é lib/pricingModel.ts. As curvas usam
-- os braços autoritativos 0/10/20/30%; 5/15/25% eram duplicatas defasadas e não entram.

-- Células decomponíveis: base do recálculo econômico no navegador.
create table if not exists lab_cells (
  behavior_segment    text not null,
  category            text not null check (category in ('Gold','Platinum','Black')),
  price_increase_pct  int  not null check (price_increase_pct in (0, 10, 20, 30)),
  n_cards             numeric(12,2) not null,
  retained            numeric(12,4) not null,   -- cartões retidos esperados no reajuste
  tpv                 numeric(18,2) not null,   -- TPV retido
  fee_base            numeric(16,2) not null,   -- anuidade retida, sem o reajuste
  revolve             numeric(18,2) not null,   -- saldo rotativo retido
  rewards             numeric(16,2) not null,   -- custo de recompensas retido
  primary key (behavior_segment, category, price_increase_pct)
);

-- Leitura pública (dashboard com anon key). Escrita só via service role/import.
alter table lab_cells enable row level security;
drop policy if exists "leitura publica lab_cells" on lab_cells;
create policy "leitura publica lab_cells" on lab_cells for select using (true);

-- Curvas com lucro padrão, usando as premissas do gerador
-- (intercâmbio 1,71% do TPV; rotativo líquido 1,00% a.m.; opex R$180/ano).
create or replace view v_segment_curves as
select
  behavior_segment,
  category,
  price_increase_pct,
  n_cards,
  retained,
  tpv,
  fee_base * (1 + price_increase_pct / 100.0)                       as fee_rev,
  tpv * 0.0171                                                      as interchange_rev,
  revolve * 0.01 * 12                                               as interest_rev,
  rewards                                                           as rewards_cost,
  retained * 180                                                    as opex_cost,
  (fee_base * (1 + price_increase_pct / 100.0)
    + tpv * 0.0171
    + revolve * 0.01 * 12
    - rewards
    - retained * 180)                                               as profit,
  (1 - retained / nullif(n_cards, 0))                               as churn
from lab_cells;

-- Referência rápida das políticas (reajuste por célula) usadas no dashboard.
-- Números de referência (R$ 22,97 mi base; +3pp = R$ 25,61 mi) em scripts/reference_numbers.json.
-- Política ótima por célula:
create or replace view v_optimal_policy as
select distinct on (behavior_segment, category)
  behavior_segment, category, price_increase_pct as best_increase_pct,
  (fee_base * (1 + price_increase_pct / 100.0)
    + tpv * 0.0171 + revolve * 0.01 * 12
    - rewards - retained * 180) as exp_profit
from lab_cells
order by behavior_segment, category, exp_profit desc;

-- Carga: importe scripts/source-data/segment_curves.csv após transformar em lab_cells,
-- ou use o script scripts/export_lab_data.py como fonte da verdade do front-end.
