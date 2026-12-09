"""Reconstrói lucro/churn das políticas a partir de public/lab_data.json.

Reproduz a mesma matemática do dashboard (interpolação linear + decomposição
econômica) e compara com scripts/reference_numbers.json, gerado pelo export.
Serve como teste de fumaça do dataset exportado e da integridade da grade.

Uso: python scripts/validate_numbers.py
"""
from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
d = json.loads((ROOT / "public" / "lab_data.json").read_text(encoding="utf-8"))
ref = json.loads((ROOT / "scripts" / "reference_numbers.json").read_text(encoding="utf-8"))
econ = d["meta"]["assumptions"]
tic = econ["interchange"]
rn = econ["revolve_net_monthly"]
ox = econ["opex_year"]

EXPECTED_GRID = [0.0, 10.0, 20.0, 30.0]
TOL = 1e-6


def interp(points, dd):
    d0 = points[0]["d"]
    dN = points[-1]["d"]
    dd = min(max(dd, d0), dN)
    if dd <= d0:
        return points[0]
    if dd >= dN:
        return points[-1]
    i = 0
    while i < len(points) - 1 and points[i + 1]["d"] < dd:
        i += 1
    a = points[i]
    b = points[i + 1]
    w = (dd - a["d"]) / (b["d"] - a["d"])
    return {k: a[k] + (b[k] - a[k]) * w for k in ("retained", "tpv", "fee_base", "revolve", "rewards")}


def eval_cell(cell, dd):
    n = cell["n_cards"]
    p = interp(cell["points"], dd)
    churn = 1 - p["retained"] / n
    ret = n * (1 - churn)
    scale = ret / p["retained"] if p["retained"] > 1e-9 else 0
    fee = p["fee_base"] * (1 + dd / 100) * scale
    tpv = p["tpv"] * scale
    revolve = p["revolve"] * scale
    revenue = fee + tpv * tic + revolve * rn * 12
    cost = p["rewards"] * scale + ret * ox
    return revenue - cost


def eval_policy(pol):
    profit = 0.0
    n_total = 0.0
    retained = 0.0
    for cell in d["cells"]:
        key = cell["segment"] + "|" + cell["category"]
        dd = pol.get(key, 0)
        profit += eval_cell(cell, dd)
        n_total += cell["n_cards"]
        retained += interp(cell["points"], dd)["retained"]
    return profit, 1 - retained / n_total


# --- integridade da grade ---------------------------------------------------
assert d["meta"]["grid"] == EXPECTED_GRID, f"grade inesperada: {d['meta']['grid']}"
for cell in d["cells"]:
    ds = [p["d"] for p in cell["points"]]
    assert ds == EXPECTED_GRID, f"grade de {cell['segment']}/{cell['category']} = {ds}"
    retained = [p["retained"] for p in cell["points"]]
    assert all(b < a for a, b in zip(retained, retained[1:])), (
        f"retained não decrescente em {cell['segment']}/{cell['category']}"
    )

integrity = d["meta"]["integrity"]
assert integrity["actual_grid"] == EXPECTED_GRID
assert len(integrity["dropped_duplicate_points"]) == 36, "esperava 36 pontos duplicados descartados"

# --- políticas --------------------------------------------------------------
zero = {c["segment"] + "|" + c["category"]: 0 for c in d["cells"]}
base_profit, base_churn = eval_policy(zero)
print(f"base profit = {base_profit:,.2f}  churn = {base_churn*100:.4f}%")

ref_by_name = {p["name"]: p for p in ref["policies"]}
assert set(ref_by_name) == {p["name"] for p in d["policies"]}, "nomes de políticas divergem"

worst = 0.0
for p in d["policies"]:
    profit, churn = eval_policy(p["by_segment"])
    r = ref_by_name[p["name"]]
    assert abs(churn - r["churn"]) < 1e-6, f"churn divergente em {p['name']}"
    err = abs(profit - r["profit"]) / r["profit"]
    worst = max(worst, err)
    print(f"{p['name']:<34} profit={profit:,.2f}  churn={churn*100:.4f}%  err={err*100:.6f}%")

assert worst < TOL, f"divergência acima de {TOL}: {worst*100:.6f}%"

# --- bootstrap --------------------------------------------------------------
assert "economic_sensitivity" not in d["advanced"], "bloco legado economic_sensitivity não deve ser exposto"
boot = {r["policy"]: r for r in d["advanced"]["bootstrap"]["policy_profit"]}
for p in d["policies"]:
    b = boot[p["name"]]
    point = ref_by_name[p["name"]]["profit"]
    assert b["ci_low"] <= point <= b["ci_high"], f"IC não contém o ponto em {p['name']}"
    assert 0.9 * point < b["profit"] < 1.1 * point, f"média bootstrap implausível em {p['name']}"

# --- narrativa --------------------------------------------------------------
u10 = ref_by_name["Uniforme +10%"]
u20 = ref_by_name["Uniforme +20%"]
u30 = ref_by_name["Uniforme +30%"]
opt = ref_by_name["Segmentada (ótima)"]
guard = ref_by_name["Segmentada (churn +3pp máx.)"]
assert u10["churn"] < u20["churn"] < u30["churn"]
assert u10["profit"] < u20["profit"] < u30["profit"]
assert opt["profit"] > max(u10["profit"], u20["profit"], u30["profit"])
assert guard["profit"] > u20["profit"]
assert opt["churn"] > guard["churn"], "ótima deve aceitar mais churn que a guardrail"

print(f"\nOK — maior desvio vs. referência: {worst*100:.6f}%")
print(f"OK — segmentada ótima: {opt['profit']:,.2f} ({opt['churn']*100:.2f}% churn)")
print(f"OK — guardrail:        {guard['profit']:,.2f} ({guard['churn']*100:.2f}% churn)")
