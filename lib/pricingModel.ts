export type SegmentName = "Viajante" | "Revolver" | "Baixo uso" | "Transacionador";
export type CategoryName = "Gold" | "Platinum" | "Black";
export type PresetKey = "none" | "unif10" | "unif20" | "unif30" | "seg_opt" | "seg_guardrail";
export type ClvScenarioKey = "conservative" | "base" | "optimistic";

export type PolicyMap = Record<string, number>;

export interface CellData {
  segment: SegmentName;
  category: CategoryName;
  n_cards: number;
  fee_base: number;
  tpv_base: number;
  revolving_balance_base: number;
  rewards_base: number;
  churn_base: number;
  curve_d: number[];
  curve_churn: number[];
  curve_fee?: number[];
  curve_tpv?: number[];
  curve_revolve?: number[];
  curve_rewards?: number[];
  preset_d: Record<PresetKey, number>;
}

export interface EconParams {
  interchange: number;
  revolvingMargin: number;
  opexPerCard: number;
  rewardsMultiplier: number;
  feeLevel: number;
  priceSensitivity: number;
}

export interface ClvParams {
  mode: "policy" | "manual";
  manualRetention: number;
  discountRate: number;
  crossSellMargin: number;
  replacementCost: number;
  horizonYears: number;
  retentionStressPp: number;
}

export interface CellEvaluation {
  retained: number;
  tpvRetained: number;
  churn: number;
  feeRev: number;
  interchangeRev: number;
  interestRev: number;
  rewardsCost: number;
  opexCost: number;
  revenue: number;
  cost: number;
  profit: number;
}

export interface PolicyEvaluation {
  totalCards: number;
  retained: number;
  tpvRetained: number;
  churn: number;
  feeRev: number;
  interchangeRev: number;
  interestRev: number;
  rewardsCost: number;
  opexCost: number;
  revenue: number;
  cost: number;
  profit: number;
}

export interface CellGuardrail {
  key: string;
  segment: SegmentName;
  category: CategoryName;
  d: number;
  baseChurn: number;
  churn: number;
  deltaPp: number;
  breached: boolean;
}

export interface GuardrailReport {
  maxPp: number;
  byCell: CellGuardrail[];
  breaches: CellGuardrail[];
  maxCellDeltaPp: number;
  aggregateDeltaPp: number;
  aggregateChurn: number;
  aggregateBreached: boolean;
}

export const MAX_CELL_GUARDRAIL_PP = 3;

export const CLV_SCENARIOS: Record<ClvScenarioKey, { label: string; params: ClvParams }> = {
  conservative: {
    label: "Conservador",
    params: {
      mode: "policy",
      manualRetention: 90,
      discountRate: 15,
      crossSellMargin: 30,
      replacementCost: 225,
      horizonYears: 3,
      retentionStressPp: 2,
    },
  },
  base: {
    label: "Base",
    params: {
      mode: "policy",
      manualRetention: 92,
      discountRate: 12,
      crossSellMargin: 60,
      replacementCost: 150,
      horizonYears: 5,
      retentionStressPp: 0,
    },
  },
  optimistic: {
    label: "Otimista",
    params: {
      mode: "policy",
      manualRetention: 95,
      discountRate: 9,
      crossSellMargin: 90,
      replacementCost: 100,
      horizonYears: 7,
      retentionStressPp: -2,
    },
  },
};

export function cellKey(segment: string, category: string): string {
  return `${segment}__${category}`;
}

export function zeroPolicy(cells: CellData[]): PolicyMap {
  const policy: PolicyMap = {};
  for (const cell of cells) policy[cellKey(cell.segment, cell.category)] = 0;
  return policy;
}

export function interpolateSeries(xs: number[], ys: number[], d: number): number {
  if (xs.length !== ys.length) {
    throw new Error("interpolateSeries: xs e ys com tamanhos diferentes");
  }
  if (xs.length === 0) return 0;
  if (xs.length === 1) return ys[0];
  if (d <= xs[0]) return ys[0];
  if (d >= xs[xs.length - 1]) return ys[ys.length - 1];

  for (let i = 0; i < xs.length - 1; i++) {
    if (d >= xs[i] && d <= xs[i + 1]) {
      const span = xs[i + 1] - xs[i] || 1;
      const t = (d - xs[i]) / span;
      return ys[i] + t * (ys[i + 1] - ys[i]);
    }
  }
  return ys[ys.length - 1];
}

export function interpolateChurn(cell: CellData, d: number): number {
  if (!cell.curve_d.length || !cell.curve_churn.length) {
    return Math.min(1, Math.max(0, cell.churn_base));
  }
  const churn = interpolateSeries(cell.curve_d, cell.curve_churn, d);
  return Math.min(1, Math.max(0, churn));
}

export function evaluateCell(cell: CellData, d: number, econ: EconParams): CellEvaluation {
  const baseChurn = cell.churn_base;
  const modelChurn = interpolateChurn(cell, d);
  const adjustedChurn = Math.min(0.99, Math.max(0, baseChurn + econ.priceSensitivity * (modelChurn - baseChurn)));

  const retainedModel = cell.n_cards * (1 - modelChurn);
  const retained = cell.n_cards * (1 - adjustedChurn);
  const scale = retainedModel > 1e-9 ? retained / retainedModel : 0;

  const feeModel = cell.curve_fee ? interpolateSeries(cell.curve_d, cell.curve_fee, d) : cell.fee_base;
  const tpvModel = cell.curve_tpv ? interpolateSeries(cell.curve_d, cell.curve_tpv, d) : cell.tpv_base;
  const revolveModel = cell.curve_revolve
    ? interpolateSeries(cell.curve_d, cell.curve_revolve, d)
    : cell.revolving_balance_base;
  const rewardsModel = cell.curve_rewards
    ? interpolateSeries(cell.curve_d, cell.curve_rewards, d)
    : cell.rewards_base;

  const feeRev = feeModel * (econ.feeLevel / 100) * (1 + d / 100) * scale;
  const tpvRetained = tpvModel * scale;
  const interchangeRev = tpvRetained * (econ.interchange / 100);
  const revolvingRetained = revolveModel * scale;
  const interestRev = revolvingRetained * (econ.revolvingMargin / 100) * 12;

  const rewardsCost = rewardsModel * (econ.rewardsMultiplier / 100) * scale;
  const opexCost = retained * econ.opexPerCard;

  const revenue = feeRev + interchangeRev + interestRev;
  const cost = rewardsCost + opexCost;

  return {
    retained,
    tpvRetained,
    churn: adjustedChurn,
    feeRev,
    interchangeRev,
    interestRev,
    rewardsCost,
    opexCost,
    revenue,
    cost,
    profit: revenue - cost,
  };
}

export function evaluatePolicyTotals(cells: CellData[], dMap: PolicyMap, econ: EconParams): PolicyEvaluation {
  let totalCards = 0;
  let retained = 0;
  let tpvRetained = 0;
  let feeRev = 0;
  let interchangeRev = 0;
  let interestRev = 0;
  let rewardsCost = 0;
  let opexCost = 0;
  let revenue = 0;
  let cost = 0;
  let profit = 0;

  for (const cell of cells) {
    const d = dMap[cellKey(cell.segment, cell.category)] ?? 0;
    const res = evaluateCell(cell, d, econ);
    totalCards += cell.n_cards;
    retained += res.retained;
    tpvRetained += res.tpvRetained;
    feeRev += res.feeRev;
    interchangeRev += res.interchangeRev;
    interestRev += res.interestRev;
    rewardsCost += res.rewardsCost;
    opexCost += res.opexCost;
    revenue += res.revenue;
    cost += res.cost;
    profit += res.profit;
  }

  return {
    totalCards,
    retained,
    tpvRetained,
    churn: totalCards > 0 ? 1 - retained / totalCards : 0,
    feeRev,
    interchangeRev,
    interestRev,
    rewardsCost,
    opexCost,
    revenue,
    cost,
    profit,
  };
}

export function effectiveClvRetention(policyRetention: number, clv: ClvParams): number {
  const base = clv.mode === "manual" ? clv.manualRetention / 100 : policyRetention;
  const stress = Number.isFinite(clv.retentionStressPp) ? clv.retentionStressPp : 0;
  return Math.min(1, Math.max(0, base - stress / 100));
}

export function computeClvPerCard(
  annualProfit: number,
  totalCards: number,
  policyRetention: number,
  clv: ClvParams,
): number {
  const annualMargin = totalCards > 0 ? annualProfit / totalCards : 0;
  const r = effectiveClvRetention(policyRetention, clv);
  const disc = 1 + clv.discountRate / 100;
  let pv = 0;
  for (let year = 1; year <= clv.horizonYears; year++) {
    const survival = Math.pow(r, year - 1);
    const cashFlow = survival * (annualMargin + clv.crossSellMargin);
    pv += cashFlow / Math.pow(disc, year);
  }
  return pv - clv.replacementCost;
}

export function guardrailReport(
  cells: CellData[],
  dMap: PolicyMap,
  econ: EconParams,
  maxPp = MAX_CELL_GUARDRAIL_PP,
): GuardrailReport {
  const zero = zeroPolicy(cells);
  const baseline = evaluatePolicyTotals(cells, zero, econ);
  const current = evaluatePolicyTotals(cells, dMap, econ);

  let maxCellDeltaPp = 0;
  const byCell: CellGuardrail[] = cells.map((cell) => {
    const key = cellKey(cell.segment, cell.category);
    const d = dMap[key] ?? 0;
    const base = evaluateCell(cell, 0, econ);
    const cur = evaluateCell(cell, d, econ);
    const deltaPp = (cur.churn - base.churn) * 100;
    maxCellDeltaPp = Math.max(maxCellDeltaPp, deltaPp);
    return {
      key,
      segment: cell.segment,
      category: cell.category,
      d,
      baseChurn: base.churn,
      churn: cur.churn,
      deltaPp,
      breached: deltaPp > maxPp + 1e-9,
    };
  });

  const aggregateDeltaPp = (current.churn - baseline.churn) * 100;

  return {
    maxPp,
    byCell,
    breaches: byCell.filter((cell) => cell.breached),
    maxCellDeltaPp,
    aggregateDeltaPp,
    aggregateChurn: current.churn,
    aggregateBreached: aggregateDeltaPp > maxPp + 1e-9,
  };
}
