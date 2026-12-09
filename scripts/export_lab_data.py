"""Exporta public/lab_data.json e scripts/reference_numbers.json.

Entradas (scripts/source-data/):
  - segment_curves.csv     curvas por segmento x categoria x reajuste (GBM)
  - ground_truth.json      parâmetros verdadeiros do gerador
  - data.json              meta, elasticidade, políticas originais
  - advanced_results.json  bootstrap, observacional, piloto estendido, uplift, mensal

Correção de integridade (2026-12):
  Os artefatos congelados tinham nós em 5/15/25% cujo COMPORTAMENTO era idêntico ao
  nó imediatamente inferior (0/10/20%), mas cuja anuidade usava o d real. Isso criava
  um "almoço grátis" (fee +5 pp sem churn) e contaminava os presets ótimos. O export
  descarta automaticamente esses pontos duplicados e mantém apenas os braços
  autoritativos do piloto (0/10/20/30). O site interpola linearmente entre eles.

Derivação (a partir das colunas originais, com as premissas do gerador):
  fee_base  = exp_fee_rev / (1 + d/100)          anuidade retida (base, sem reajuste)
  tpv       = exp_tpv                             TPV retido
  revolve   = (exp_other_rev - exp_tpv*TIC) / (REVOLVE_NET*12)   saldo rotativo retido
  rewards   = exp_cost - retained*OPEX            custo de recompensas retido
  retained  = exp_retained                         cartões retidos esperados

As políticas (uniforme, ótima e guardrail) são REOTIMIZADAS neste script sobre a
grade limpa, com d inteiro de 0 a 30. O bootstrap de lucro por política é
paramétrico (Binomial por célula), centrado no ponto estimado do simulador.

Uso: python scripts/export_lab_data.py
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
SRC = Path(__file__).resolve().parent / "source-data"
OUT = ROOT / "public" / "lab_data.json"
REF = ROOT / "scripts" / "reference_numbers.json"

AUTHORITATIVE_ARMS = (0, 10, 20, 30)
BEHAVIOR_COLUMNS = ("exp_retained", "exp_tpv", "exp_other_rev", "exp_cost")
INTEGER_GRID = tuple(range(0, 31))
MAX_GUARDRAIL_PP = 3.0
BOOTSTRAP_REPS = 2000
SEED = 20261208

gt = json.loads((SRC / "ground_truth.json").read_text(encoding="utf-8"))
data = json.loads((SRC / "data.json").read_text(encoding="utf-8"))
adv = json.loads((SRC / "advanced_results.json").read_text(encoding="utf-8"))
curves = pd.read_csv(SRC / "segment_curves.csv")

tic = float(gt["assumptions"]["interchange"])
rev_net = float(gt["assumptions"]["revolve_net_monthly"])
opex_year = float(gt["assumptions"]["opex_year"])

if rev_net <= 0:
    raise SystemExit("revolve_net_monthly deve ser > 0 para a derivação.")


def same_behavior(a: pd.Series, b: pd.Series) -> bool:
    return all(abs(float(a[c]) - float(b[c])) <= 1e-9 for c in BEHAVIOR_COLUMNS)


rows: list[dict] = []
dropped: list[dict] = []
for (seg, cat), g in curves.groupby(["behavior_segment", "category"], sort=False):
    g = g.sort_values("price_increase_pct")
    kept: list[pd.Series] = []
    for _, r in g.iterrows():
        d = float(r.price_increase_pct)
        if kept and same_behavior(r, kept[-1]) and d > 0:
            dropped.append(
                {
                    "segment": seg,
                    "category": cat,
                    "d": d,
                    "duplicate_of": float(kept[-1].price_increase_pct),
                    "reason": "comportamento idêntico ao nó inferior; fee com d real",
                }
            )
            continue
        kept.append(r)

    if not kept:
        raise SystemExit(f"Sem pontos para {seg}/{cat}.")
    if float(kept[0].price_increase_pct) != 0.0:
        raise SystemExit(f"Curva de {seg}/{cat} não começa em d=0.")

    retained_seq = [float(r.exp_retained) for r in kept]
    for i in range(1, len(retained_seq)):
        if retained_seq[i] >= retained_seq[i - 1] - 1e-9:
            raise SystemExit(
                f"Retained não estritamente decrescente em {seg}/{cat}: "
                f"{retained_seq[i - 1]:.4f} -> {retained_seq[i]:.4f}"
            )

    for r in kept:
        d = float(r.price_increase_pct)
        retained = float(r.exp_retained)
        tpv = float(r.exp_tpv)
        raw_rev = (float(r.exp_other_rev) - tpv * tic) / (rev_net * 12.0)
        raw_rew = float(r.exp_cost) - retained * opex_year
        if raw_rev < -1e-6 or raw_rew < -1e-6:
            raise SystemExit(
                f"Decomposição negativa em {seg}/{cat} d={d}: revolve={raw_rev:.2f}, rewards={raw_rew:.2f}"
            )
        if retained < 0 or retained > float(r.n_cards) + 1e-6:
            raise SystemExit(f"Retained fora de [0, n_cards] em {seg}/{cat} d={d}.")
        fee_base = float(r.exp_fee_rev) / (1 + d / 100.0)
        rows.append(
            {
                "segment": seg,
                "category": cat,
                "d": d,
                "n_cards": float(r.n_cards),
                "retained": round(retained, 4),
                "tpv": round(tpv, 2),
                "fee_base": round(fee_base, 2),
                "revolve": round(max(raw_rev, 0.0), 2),
                "rewards": round(max(raw_rew, 0.0), 2),
            }
        )

df = pd.DataFrame(rows)

# Sanidade: recompor o lucro original no ponto d=0 e comparar com data.json.
base_policy = next(p for p in data["policies"] if p["name"] == "Sem reajuste")
recomp = 0.0
for r in df[df.d == 0].itertuples(index=False):
    recomp += r.fee_base + r.tpv * tic + r.revolve * rev_net * 12 - r.rewards - r.retained * opex_year
assert abs(recomp - base_policy["profit"]) / base_policy["profit"] < 0.005, (
    f"Recomposição divergente: {recomp:.2f} vs {base_policy['profit']:.2f}"
)

cells: list[dict] = []
for (seg, cat), g in df.groupby(["segment", "category"], sort=False):
    g = g.sort_values("d")
    cells.append(
        {
            "segment": seg,
            "category": cat,
            "n_cards": float(g.n_cards.iloc[0]),
            "points": g[
                ["d", "retained", "tpv", "fee_base", "revolve", "rewards"]
            ].to_dict("records"),
        }
    )

segments = ["Viajante", "Revolver", "Baixo uso", "Transacionador"]
categories = ["Gold", "Platinum", "Black"]
present_seg = [s for s in segments if s in df.segment.unique()]
present_seg += [s for s in df.segment.unique() if s not in present_seg]
present_cat = [c for c in categories if c in df.category.unique()]
present_cat += [c for c in df.category.unique() if c not in present_cat]

actual_grid = sorted({float(p["d"]) for c in cells for p in c["points"]})


def interp(points: list[dict], d: float) -> dict:
    d0 = points[0]["d"]
    dN = points[-1]["d"]
    dd = min(max(d, d0), dN)
    if dd <= d0:
        return dict(points[0])
    if dd >= dN:
        return dict(points[-1])
    i = 0
    while i < len(points) - 1 and points[i + 1]["d"] < dd:
        i += 1
    a, b = points[i], points[i + 1]
    w = (dd - a["d"]) / (b["d"] - a["d"])
    return {
        k: a[k] + (b[k] - a[k]) * w
        for k in ("retained", "tpv", "fee_base", "revolve", "rewards")
    }


def eval_cell(cell: dict, d: float) -> dict:
    n = cell["n_cards"]
    p = interp(cell["points"], d)
    churn = 1 - p["retained"] / n
    retained = n * (1 - churn)
    scale = retained / p["retained"] if p["retained"] > 1e-9 else 0.0
    fee_rev = p["fee_base"] * (1 + d / 100.0) * scale
    tpv = p["tpv"] * scale
    revolve = p["revolve"] * scale
    interchange_rev = tpv * tic
    interest_rev = revolve * rev_net * 12
    rewards_cost = p["rewards"] * scale
    opex_cost = retained * opex_year
    revenue = fee_rev + interchange_rev + interest_rev
    cost = rewards_cost + opex_cost
    return {
        "retained": retained,
        "tpv": tpv,
        "churn": churn,
        "fee_rev": fee_rev,
        "interchange_rev": interchange_rev,
        "interest_rev": interest_rev,
        "rewards_cost": rewards_cost,
        "opex_cost": opex_cost,
        "revenue": revenue,
        "cost": cost,
        "profit": revenue - cost,
    }


def policy_totals(policy: dict[str, float]) -> dict:
    total_cards = 0.0
    retained = 0.0
    tpv = 0.0
    fee_rev = 0.0
    interchange_rev = 0.0
    interest_rev = 0.0
    rewards_cost = 0.0
    opex_cost = 0.0
    revenue = 0.0
    cost = 0.0
    profit = 0.0
    for cell in cells:
        d = policy[f"{cell['segment']}|{cell['category']}"]
        e = eval_cell(cell, d)
        total_cards += cell["n_cards"]
        retained += e["retained"]
        tpv += e["tpv"]
        fee_rev += e["fee_rev"]
        interchange_rev += e["interchange_rev"]
        interest_rev += e["interest_rev"]
        rewards_cost += e["rewards_cost"]
        opex_cost += e["opex_cost"]
        revenue += e["revenue"]
        cost += e["cost"]
        profit += e["profit"]
    return {
        "n_cards": total_cards,
        "retained": retained,
        "churn": 1 - retained / total_cards if total_cards > 0 else 0.0,
        "tpv": tpv,
        "fee_rev": fee_rev,
        "interchange_rev": interchange_rev,
        "interest_rev": interest_rev,
        "rewards_cost": rewards_cost,
        "opex_cost": opex_cost,
        "revenue": revenue,
        "cost": cost,
        "profit": profit,
    }


def select_d(cell: dict, guardrail: bool = False) -> int:
    base_churn = eval_cell(cell, 0)["churn"]
    best_d = 0
    best_key: tuple[float, float, float] | None = None
    for d in INTEGER_GRID:
        e = eval_cell(cell, d)
        if guardrail and (e["churn"] - base_churn) * 100 > MAX_GUARDRAIL_PP + 1e-9:
            continue
        key = (e["profit"], -e["churn"], -d)
        if best_key is None or key > best_key:
            best_key = key
            best_d = d
    return best_d


def policy_map(fn) -> dict[str, float]:
    return {f"{c['segment']}|{c['category']}": float(fn(c)) for c in cells}


all_zero = policy_map(lambda c: 0)
optimal = policy_map(lambda c: select_d(c, guardrail=False))
guardrail = policy_map(lambda c: select_d(c, guardrail=True))

PRESET_KEYS = ("none", "unif10", "unif20", "unif30", "seg_opt", "seg_guardrail")
policy_defs = [
    ("Sem reajuste", all_zero),
    ("Uniforme +10%", policy_map(lambda c: 10)),
    ("Uniforme +20%", policy_map(lambda c: 20)),
    ("Uniforme +30%", policy_map(lambda c: 30)),
    ("Segmentada (ótima)", optimal),
    ("Segmentada (churn +3pp máx.)", guardrail),
]

policies: list[dict] = []
reference_policies: list[dict] = []
for name, by_segment in policy_defs:
    totals = policy_totals(by_segment)
    policies.append({"name": name, "by_segment": by_segment})
    reference_policies.append(
        {
            "name": name,
            "profit": round(totals["profit"], 2),
            "churn": round(totals["churn"], 8),
            "by_segment": by_segment,
        }
    )


def bootstrap_policy(by_segment: dict[str, float], rng: np.random.Generator) -> dict:
    profits = np.empty(BOOTSTRAP_REPS, dtype=float)
    for b in range(BOOTSTRAP_REPS):
        total = 0.0
        for cell in cells:
            d = by_segment[f"{cell['segment']}|{cell['category']}"]
            p = interp(cell["points"], d)
            n = cell["n_cards"]
            prob = p["retained"] / n
            retained_draw = float(rng.binomial(int(round(n)), prob))
            scale = retained_draw / p["retained"] if p["retained"] > 1e-9 else 0.0
            total += (
                p["fee_base"] * (1 + d / 100.0) * scale
                + p["tpv"] * scale * tic
                + p["revolve"] * scale * rev_net * 12
                - p["rewards"] * scale
                - retained_draw * opex_year
            )
        profits[b] = total
    return {
        "profit": float(profits.mean()),
        "ci_low": float(np.percentile(profits, 2.5)),
        "ci_high": float(np.percentile(profits, 97.5)),
    }


rng = np.random.default_rng(SEED)
policy_profit = []
for name, by_segment in policy_defs:
    boot = bootstrap_policy(by_segment, rng)
    policy_profit.append({"policy": name, **boot})

sources = [
    {
        "param": "Intercâmbio crédito",
        "value": "1,71% do TPV",
        "source": "BCB, Estatísticas de Pagamentos, 2S2025",
        "kind": "fonte",
        "url": "https://www.bcb.gov.br/detalhenoticia/21079/nota",
    },
    {
        "param": "MDR crédito",
        "value": "2,10% (referência)",
        "source": "BCB, 2S2025",
        "kind": "referência (não receita do emissor)",
        "url": "https://dadosabertos.bcb.gov.br/dataset/estatisticas-meios-pagamentos",
    },
    {
        "param": "Anuidade Gold (Itaú)",
        "value": "R$ 207,60–499,20/ano",
        "source": "Tarifário Itaú, 19/01/2026",
        "kind": "benchmark",
        "url": "https://www.itau.com.br/media/dam/m/1cf0bfc6fbfb676c/original/extra_tarifario_pdf.pdf",
    },
    {
        "param": "IPCA 2025",
        "value": "4,26%",
        "source": "IBGE, 09/01/2026",
        "kind": "referência",
        "url": "https://agenciadenoticias.ibge.gov.br/agencia-sala-de-imprensa/2013-agencia-de-noticias/releases/45612-ipca-vai-a-0-33-em-dezembro-e-fecha-o-ano-em-4-26",
    },
    {
        "param": "Margem líquida rotativo",
        "value": "1,00% a.m.",
        "source": "Hipótese do projeto",
        "kind": "hipótese",
        "url": "",
    },
    {
        "param": "Opex por cartão",
        "value": "R$ 180/ano",
        "source": "Hipótese do projeto",
        "kind": "hipótese",
        "url": "",
    },
    {
        "param": "Recompensas",
        "value": "Gold 0,20% · Platinum 0,50% · Black 0,90% do TPV",
        "source": "Hipótese do projeto",
        "kind": "hipótese",
        "url": "",
    },
    {
        "param": "Anuidades base",
        "value": "Gold R$300 · Platinum R$600 · Black R$1.200",
        "source": "Cenário sintético",
        "kind": "hipótese",
        "url": "",
    },
]

meta = {
    **data["meta"],
    "grid": actual_grid,
    "note": (
        "Dados sintéticos. Comportamento estimado nos braços 0/10/20/30% e interpolado "
        "linearmente. Reajustes fora de 0–30% extrapolam o suporte."
    ),
    "generated_note": (
        "Base sintética para metodologia e cenários, não para decisão comercial real. "
        "Pontos 5/15/25% com comportamento duplicado foram descartados."
    ),
    "integrity": {
        "authoritative_arms": list(AUTHORITATIVE_ARMS),
        "actual_grid": actual_grid,
        "dropped_duplicate_points": dropped,
        "policy_grid": "inteiro 0..30 sobre curvas interpoladas",
        "note": "O export falha se as curvas deixarem de ser estritamente decrescentes.",
    },
}

advanced = {
    "bootstrap": {
        **adv["bootstrap"],
        "policy_profit": policy_profit,
        "policy_profit_note": (
            "Bootstrap paramétrico de contagens retidas (Binomial por célula, "
            f"{BOOTSTRAP_REPS} reamostragens). Captura incerteza amostral de churn "
            "sob o gerador; não cobre incerteza de especificação."
        ),
    },
    "observational": adv["observational"],
    "extended_pilot": adv["extended_pilot"],
    "uplift": adv["uplift"],
    "monthly": adv["monthly"],
}

out = {
    "meta": meta,
    "segments": present_seg,
    "categories": present_cat,
    "cells": cells,
    "policies": policies,
    "presets": {
        key: {"name": name, "by_segment": by_segment}
        for key, (name, by_segment) in zip(PRESET_KEYS, policy_defs)
    },
    "elasticity": data["elasticity"],
    "advanced": advanced,
    "sources": sources,
}

reference = {
    "generated_by": "scripts/export_lab_data.py",
    "grid": actual_grid,
    "n_cards": sum(c["n_cards"] for c in cells),
    "assumptions": gt["assumptions"],
    "policies": reference_policies,
}

OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
REF.write_text(json.dumps(reference, ensure_ascii=False, indent=2), encoding="utf-8")

print(f"OK -> {OUT}  ({OUT.stat().st_size/1024:.1f} KB)")
print(f"OK -> {REF}  ({REF.stat().st_size/1024:.1f} KB)")
print(f"células={len(cells)}  grade={actual_grid}  pontos/célula={len(cells[0]['points'])}")
print(f"pontos duplicados descartados={len(dropped)}")
print(f"lucro_base={base_policy['profit']:,.2f}")
for row in reference_policies:
    print(f"  {row['name']:<34} profit={row['profit']:,.2f}  churn={row['churn']*100:.4f}%")
