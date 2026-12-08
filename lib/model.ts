import type { Cell, LabData, Point, PolicyDef } from "./types";

export type Econ = {
  interchange: number;
  revolveNet: number;
  opexYear: number;
  rewardsMult: number;
  feeMult: number;
};

export type Policy = Record<string, number>;

export const keyOf = (segment: string, category: string) => `${segment}|${category}`;

export const parseKey = (key: string) => {
  const i = key.indexOf("|");
  return { segment: key.slice(0, i), category: key.slice(i + 1) };
};

export const defaultEcon = (data: LabData): Econ => ({
  interchange: data.meta.assumptions.interchange,
  revolveNet: data.meta.assumptions.revolve_net_monthly,
  opexYear: data.meta.assumptions.opex_year,
  rewardsMult: 1,
  feeMult: 1,
});

export function zeroPolicy(data: LabData): Policy {
  const p: Policy = {};
  for (const c of data.cells) p[keyOf(c.segment, c.category)] = 0;
  return p;
}

export function policyFromDef(def: PolicyDef): Policy {
  return { ...def.by_segment };
}

export function interp(points: Point[], d: number): Point {
  const d0 = points[0].d;
  const dN = points[points.length - 1].d;
  const dd = Math.min(Math.max(d, d0), dN);
  if (dd <= d0) return { ...points[0] };
  if (dd >= dN) return { ...points[points.length - 1] };
  let i = 0;
  while (i < points.length - 1 && points[i + 1].d < dd) i++;
  const a = points[i];
  const b = points[i + 1];
  const w = (dd - a.d) / (b.d - a.d);
  const lerp = (x: number, y: number) => x + (y - x) * w;
  return {
    d: dd,
    retained: lerp(a.retained, b.retained),
    tpv: lerp(a.tpv, b.tpv),
    fee_base: lerp(a.fee_base, b.fee_base),
    revolve: lerp(a.revolve, b.revolve),
    rewards: lerp(a.rewards, b.rewards),
  };
}

export type CellEval = {
  segment: string;
  category: string;
  d: number;
  n_cards: number;
  retained: number;
  churn: number;
  fee_rev: number;
  interchange_rev: number;
  interest_rev: number;
  rewards_cost: number;
  opex_cost: number;
  revenue: number;
  cost: number;
  profit: number;
  tpv: number;
};

export function evalCell(cell: Cell, d: number, econ: Econ, sensitivity: number): CellEval {
  const n = cell.n_cards;
  const p = interp(cell.points, d);
  const p0 = interp(cell.points, 0);
  const churnBase = 1 - p0.retained / n;
  const churnGbm = 1 - p.retained / n;
  const churn = Math.min(1, Math.max(0, churnBase + sensitivity * (churnGbm - churnBase)));
  const retained = n * (1 - churn);
  const scale = p.retained > 1e-9 ? retained / p.retained : 0;

  const feeRev = p.fee_base * econ.feeMult * (1 + d / 100) * scale;
  const tpv = p.tpv * scale;
  const revolve = p.revolve * scale;
  const interchangeRev = tpv * econ.interchange;
  const interestRev = revolve * econ.revolveNet * 12;
  const rewardsCost = p.rewards * econ.rewardsMult * scale;
  const opexCost = retained * econ.opexYear;
  const revenue = feeRev + interchangeRev + interestRev;
  const cost = rewardsCost + opexCost;

  return {
    segment: cell.segment,
    category: cell.category,
    d,
    n_cards: n,
    retained,
    churn,
    fee_rev: feeRev,
    interchange_rev: interchangeRev,
    interest_rev: interestRev,
    rewards_cost: rewardsCost,
    opex_cost: opexCost,
    revenue,
    cost,
    profit: revenue - cost,
    tpv,
  };
}

export type Totals = {
  n_cards: number;
  retained: number;
  churn: number;
  fee_rev: number;
  interchange_rev: number;
  interest_rev: number;
  rewards_cost: number;
  opex_cost: number;
  revenue: number;
  cost: number;
  profit: number;
  tpv: number;
};

const emptyTotals = (): Totals => ({
  n_cards: 0,
  retained: 0,
  churn: 0,
  fee_rev: 0,
  interchange_rev: 0,
  interest_rev: 0,
  rewards_cost: 0,
  opex_cost: 0,
  revenue: 0,
  cost: 0,
  profit: 0,
  tpv: 0,
});

export function evalPolicy(data: LabData, policy: Policy, econ: Econ, sensitivity: number): Totals {
  const t = emptyTotals();
  for (const cell of data.cells) {
    const d = policy[keyOf(cell.segment, cell.category)] ?? 0;
    const e = evalCell(cell, d, econ, sensitivity);
    t.n_cards += e.n_cards;
    t.retained += e.retained;
    t.fee_rev += e.fee_rev;
    t.interchange_rev += e.interchange_rev;
    t.interest_rev += e.interest_rev;
    t.rewards_cost += e.rewards_cost;
    t.opex_cost += e.opex_cost;
    t.revenue += e.revenue;
    t.cost += e.cost;
    t.profit += e.profit;
    t.tpv += e.tpv;
  }
  t.churn = t.n_cards > 0 ? 1 - t.retained / t.n_cards : 0;
  return t;
}

export function cellEvals(data: LabData, policy: Policy, econ: Econ, sensitivity: number): CellEval[] {
  return data.cells.map((cell) =>
    evalCell(cell, policy[keyOf(cell.segment, cell.category)] ?? 0, econ, sensitivity),
  );
}

export function clv(
  marginPerCard: number,
  annualRetention: number,
  discount: number,
  crossSell: number,
  replacement: number,
  horizon = 5,
): number {
  let pv = 0;
  for (let yr = 1; yr <= horizon; yr++) {
    pv += (Math.pow(annualRetention, yr - 1) * (marginPerCard + crossSell)) / Math.pow(1 + discount, yr);
  }
  return pv - replacement;
}

export function uniformDeviation(policy: Policy, data: LabData): number {
  let sum = 0;
  let n = 0;
  for (const c of data.cells) {
    sum += policy[keyOf(c.segment, c.category)] ?? 0;
    n++;
  }
  const mean = n ? sum / n : 0;
  let dev = 0;
  for (const c of data.cells) {
    dev += Math.abs((policy[keyOf(c.segment, c.category)] ?? 0) - mean);
  }
  return dev / n;
}
