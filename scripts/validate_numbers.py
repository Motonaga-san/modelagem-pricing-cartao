"""Reconstrói lucro/churn das políticas a partir de public/lab_data.json.

Reproduz a mesma matemática do dashboard (interpolação linear + decomposição
econômica) e compara com os números de referência do relatório. Serve como
teste de fumaça do dataset exportado.

Uso: python scripts/validate_numbers.py
"""
from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
d = json.loads((ROOT / "public" / "lab_data.json").read_text(encoding="utf-8"))
econ = d["meta"]["assumptions"]
tic = econ["interchange"]
rn = econ["revolve_net_monthly"]
ox = econ["opex_year"]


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
        retained += cell["n_cards"] * (1 - (1 - interp(cell["points"], dd)["retained"] / cell["n_cards"]))
    return profit, 1 - retained / n_total


zero = {c["segment"] + "|" + c["category"]: 0 for c in d["cells"]}
base_profit, base_churn = eval_policy(zero)
print(f"base profit = {base_profit:,.0f}  churn = {base_churn:.4f}")

expected = {
    "Sem reajuste": 22_970_927,
    "Uniforme +20%": 25_260_000,
    "Segmentada (ótima)": 26_130_000,
    "Segmentada (churn +3pp máx.)": 25_830_000,
}
worst = 0.0
for p in d["policies"]:
    profit, churn = eval_policy(p["by_segment"])
    ref = expected.get(p["name"])
    tag = ""
    if ref:
        err = abs(profit - ref) / ref
        worst = max(worst, err)
        tag = f"  ref={ref:,.0f}  err={err*100:.2f}%"
    print(f"{p['name']:<32} profit={profit:,.0f}  churn={churn:.4f}{tag}")

assert worst < 0.01, f"divergência acima de 1%: {worst*100:.2f}%"
print(f"\nOK — maior desvio vs. referência: {worst*100:.2f}%")
