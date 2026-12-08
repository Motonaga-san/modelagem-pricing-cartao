"""Exporta public/lab_data.json a partir dos artefatos do pipeline sintético.

Entrada (scripts/source-data/):
  - segment_curves.csv     curvas por segmento x categoria x reajuste (GBM)
  - ground_truth.json      parâmetros verdadeiros do gerador
  - data.json              meta, elasticidade, políticas
  - advanced_results.json  bootstrap, observacional, piloto estendido, uplift, mensal

O objetivo é decompor cada célula (segmento, categoria, reajuste) em componentes
econômicos separados, de modo que o dashboard no navegador recalcule lucro,
receita, TPV e churn ao vivo quando o usuário altera os parâmetros.

Derivação (a partir das colunas originais, com as premissas do gerador):
  fee_base  = exp_fee_rev / (1 + d/100)          anuidade retida (base, sem reajuste)
  tpv       = exp_tpv                             TPV retido
  revolve   = (exp_other_rev - exp_tpv*TIC) / (REVOLVE_NET*12)   saldo rotativo retido
  rewards   = exp_cost - retained*OPEX            custo de recompensas retido
  retained  = exp_retained                         cartões retidos esperados

Uso: python scripts/export_lab_data.py
"""
from __future__ import annotations

import json
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
SRC = Path(__file__).resolve().parent / "source-data"
OUT = ROOT / "public" / "lab_data.json"

gt = json.loads((SRC / "ground_truth.json").read_text(encoding="utf-8"))
meta = json.loads((SRC / "data.json").read_text(encoding="utf-8"))["meta"]
data = json.loads((SRC / "data.json").read_text(encoding="utf-8"))
adv = json.loads((SRC / "advanced_results.json").read_text(encoding="utf-8"))
curves = pd.read_csv(SRC / "segment_curves.csv")

tic = float(gt["assumptions"]["interchange"])
rev_net = float(gt["assumptions"]["revolve_net_monthly"])
opex_year = float(gt["assumptions"]["opex_year"])

if rev_net <= 0:
    raise SystemExit("revolve_net_monthly deve ser > 0 para a derivação.")

rows = []
for r in curves.itertuples(index=False):
    d = float(r.price_increase_pct)
    retained = float(r.exp_retained)
    fee_base = float(r.exp_fee_rev) / (1 + d / 100.0)
    tpv = float(r.exp_tpv)
    revolve = (float(r.exp_other_rev) - tpv * tic) / (rev_net * 12.0)
    rewards = float(r.exp_cost) - retained * opex_year
    rows.append(
        {
            "segment": r.behavior_segment,
            "category": r.category,
            "d": d,
            "n_cards": float(r.n_cards),
            "retained": round(retained, 4),
            "tpv": round(tpv, 2),
            "fee_base": round(fee_base, 2),
            "revolve": round(max(revolve, 0.0), 2),
            "rewards": round(max(rewards, 0.0), 2),
        }
    )
df = pd.DataFrame(rows)

# Sanidade: recompor o lucro original no ponto d=0 e comparar com data.json.
base_policy = next(p for p in data["policies"] if p["name"] == "Sem reajuste")
recomp = 0.0
for r in df[df.d == 0].itertuples(index=False):
    recomp += r.fee_base + r.tpv * tic + r.revolve * rev_net * 12 - r.rewards - r.retained * opex_year
    recomp -= 0  # custo de recompensas já líquido
assert abs(recomp - base_policy["profit"]) / base_policy["profit"] < 0.005, (
    f"Recomposição divergente: {recomp:.2f} vs {base_policy['profit']:.2f}"
)

cells = []
for (seg, cat), g in df.groupby(["segment", "category"], sort=False):
    g = g.sort_values("d")
    cells.append(
        {
            "segment": seg,
            "category": cat,
            "n_cards": float(g.n_cards.iloc[0]),
            "points": g[["d", "retained", "tpv", "fee_base", "revolve", "rewards"]].to_dict("records"),
        }
    )

segments = ["Viajante", "Revolver", "Baixo uso", "Transacionador"]
categories = ["Gold", "Platinum", "Black"]
present_seg = [s for s in segments if s in df.segment.unique()]
present_seg += [s for s in df.segment.unique() if s not in present_seg]
present_cat = [c for c in categories if c in df.category.unique()]
present_cat += [c for c in df.category.unique() if c not in present_cat]

policies = [
    {"name": p["name"], "by_segment": p["by_segment"]}
    for p in data["policies"]
]

sources = [
    {"param": "Intercâmbio crédito", "value": "1,71% do TPV", "source": "BCB, Estatísticas de Pagamentos, 2S2025", "kind": "fonte"},
    {"param": "MDR crédito", "value": "2,10% (referência)", "source": "BCB, 2S2025", "kind": "referência (não receita do emissor)"},
    {"param": "Anuidade Gold (Itaú)", "value": "R$ 207,60–499,20/ano", "source": "Tarifário Itaú, 19/01/2026", "kind": "benchmark"},
    {"param": "IPCA 2025", "value": "4,26%", "source": "IBGE, 09/01/2026", "kind": "referência"},
    {"param": "Margem líquida rotativo", "value": "1,00% a.m.", "source": "Hipótese do projeto", "kind": "hipótese"},
    {"param": "Opex por cartão", "value": "R$ 180/ano", "source": "Hipótese do projeto", "kind": "hipótese"},
    {"param": "Recompensas", "value": "Gold 0,20% · Platinum 0,50% · Black 0,90% do TPV", "source": "Hipótese do projeto", "kind": "hipótese"},
    {"param": "Anuidades base", "value": "Gold R$300 · Platinum R$600 · Black R$1.200", "source": "Cenário sintético", "kind": "hipótese"},
]

out = {
    "meta": {
        **meta,
        "nonlinearity_exponent": gt["nonlinearity_exponent"],
        "category_multiplier": gt["category_multiplier"],
        "gamma_per_10pp": gt["gamma_per_10pp"],
        "generated_note": "Base sintética. Uso para metodologia e cenários, não para decisão comercial real.",
    },
    "segments": present_seg,
    "categories": present_cat,
    "cells": cells,
    "elasticity": data["elasticity"],
    "policies": policies,
    "advanced": {
        "bootstrap": adv["bootstrap"],
        "observational": adv["observational"],
        "extended_pilot": adv["extended_pilot"],
        "uplift": adv["uplift"],
        "monthly": adv["monthly"],
    },
    "sources": sources,
}

OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print(f"OK -> {OUT}  ({OUT.stat().st_size/1024:.1f} KB)")
print(f"células={len(cells)}  pontos/célula={len(cells[0]['points'])}  lucro_base={base_policy['profit']:,.2f}")
