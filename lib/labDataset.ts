import fs from "node:fs";
import path from "node:path";
import type { CategoryName, CellData, PresetKey, SegmentName } from "./pricingModel";

type PresetKeySafe = PresetKey;
type Nature = "fonte" | "referência" | "benchmark" | "hipótese";

export interface LabDataset {
  total_cards: number;
  auc: number;
  cells: CellData[];
  elasticity: Array<{
    profile: SegmentName;
    churn_base: number;
    churn_20: number;
    elasticity: number;
    gamma_true: number;
  }>;
  causal_vs_obs: {
    naive_coef: number;
    rct_coef: number;
  };
  arm_churn: Array<{
    arm: string;
    n: number;
    churn: number;
    ci_low: number;
    ci_high: number;
  }>;
  gamma_recovery: Array<{
    segment: SegmentName;
    gamma_true: number;
    gamma_est: number;
    ci_low: number;
    ci_high: number;
    ok: boolean;
  }>;
  policy_ci: Array<{
    policy: string;
    profit_m: number;
    ci_low_m: number;
    ci_high_m: number;
  }>;
  extended_pilot: Array<{
    segment: SegmentName;
    arm: string;
    n: number;
    churn: number;
  }>;
  monthly_panel_summary: {
    cards: number;
    months: number;
    rows: number;
    auc: number;
  };
  uplift_summary: {
    clients: number;
    mean_effect: number;
    p10: number;
    p90: number;
  };
  sources: Array<{
    param: string;
    value: string;
    source: string;
    nature: "fonte" | "referência" | "benchmark" | "hipótese";
  }>;
}

type RawPoint = {
  d: number;
  retained: number;
  tpv: number;
  fee_base: number;
  revolve: number;
  rewards: number;
};

const PRESET_PATTERNS: Record<PresetKeySafe, { patterns: RegExp[]; fallback: number }> = {
  none: { patterns: [/sem\s*reajuste/i], fallback: 0 },
  unif10: { patterns: [/uniforme.*10/i], fallback: 1 },
  unif20: { patterns: [/uniforme.*20/i], fallback: 2 },
  unif30: { patterns: [/uniforme.*30/i], fallback: 3 },
  seg_opt: { patterns: [/[óo]tima/i], fallback: 4 },
  seg_guardrail: { patterns: [/3\s*pp/i, /guardrail/i, /churn\s*\+?3/i], fallback: 5 },
};

function armLabel(value: number | string): string {
  if (typeof value === "string") return value;
  return value === 0 ? "0%" : `+${value}%`;
}

function mapNature(kind: unknown): Nature {
  const k = String(kind ?? "").toLowerCase();
  if (k.startsWith("fonte")) return "fonte";
  if (k.startsWith("bench")) return "benchmark";
  if (k.startsWith("hip")) return "hipótese";
  return "referência";
}

function pickPolicy(policies: any[], key: PresetKeySafe) {
  const { patterns, fallback } = PRESET_PATTERNS[key];
  for (const pattern of patterns) {
    const found = policies.find((policy) => pattern.test(String(policy?.name ?? "")));
    if (found) return found;
  }
  return policies[fallback] ?? null;
}

function policyValue(def: any, segment: string, category: string): number {
  const value = def?.by_segment?.[`${segment}|${category}`];
  return typeof value === "number" ? value : 0;
}

export function buildLabDataset(raw: any): LabDataset {
  const policies: any[] = Array.isArray(raw?.policies) ? raw.policies : [];
  const presetDefs = {
    none: pickPolicy(policies, "none"),
    unif10: pickPolicy(policies, "unif10"),
    unif20: pickPolicy(policies, "unif20"),
    unif30: pickPolicy(policies, "unif30"),
    seg_opt: pickPolicy(policies, "seg_opt"),
    seg_guardrail: pickPolicy(policies, "seg_guardrail"),
  } satisfies Record<PresetKeySafe, any>;

  const cells: CellData[] = (Array.isArray(raw?.cells) ? raw.cells : []).map((cell: any) => {
    const n = Number(cell?.n_cards) || 0;
    const points: RawPoint[] = Array.isArray(cell?.points) ? cell.points : [];
    const p0 = points[0];
    const churnOf = (retained: number) => (n > 0 ? 1 - retained / n : 0);

    const preset_d = {} as CellData["preset_d"];
    (Object.keys(presetDefs) as PresetKeySafe[]).forEach((key) => {
      preset_d[key] = policyValue(presetDefs[key], cell?.segment, cell?.category);
    });

    return {
      segment: cell?.segment as SegmentName,
      category: cell?.category as CategoryName,
      n_cards: n,
      fee_base: p0?.fee_base ?? 0,
      tpv_base: p0?.tpv ?? 0,
      revolving_balance_base: p0?.revolve ?? 0,
      rewards_base: p0?.rewards ?? 0,
      churn_base: p0 ? churnOf(p0.retained) : 0,
      curve_d: points.map((point) => point.d),
      curve_churn: points.map((point) => churnOf(point.retained)),
      curve_fee: points.map((point) => point.fee_base),
      curve_tpv: points.map((point) => point.tpv),
      curve_revolve: points.map((point) => point.revolve),
      curve_rewards: points.map((point) => point.rewards),
      preset_d,
    };
  });

  const gammaRows: any[] = raw?.advanced?.bootstrap?.gamma_recovery ?? [];
  const gammaBySegment = new Map<string, number>();
  for (const row of gammaRows) gammaBySegment.set(String(row?.segment), Number(row?.gamma_true));

  const elasticity = (Array.isArray(raw?.elasticity) ? raw.elasticity : []).map((row: any) => ({
    profile: row?.behavior_segment as SegmentName,
    churn_base: Number(row?.churn_base) || 0,
    churn_20: Number(row?.churn_20pct) || 0,
    elasticity: Number(row?.elasticity_retention) || 0,
    gamma_true:
      gammaBySegment.get(String(row?.behavior_segment)) ??
      Number(row?.gamma_true_per_10pp_Platinum) ??
      0,
  }));

  const arm_churn = (raw?.advanced?.bootstrap?.churn_by_arm ?? []).map((arm: any) => ({
    arm: armLabel(arm?.arm),
    n: Number(arm?.n) || 0,
    churn: Number(arm?.churn) || 0,
    ci_low: Number(arm?.ci_low) || 0,
    ci_high: Number(arm?.ci_high) || 0,
  }));

  const gamma_recovery = gammaRows.map((row: any) => ({
    segment: row?.segment as SegmentName,
    gamma_true: Number(row?.gamma_true) || 0,
    gamma_est: Number(row?.gamma_est) || 0,
    ci_low: Number(row?.ci_low) || 0,
    ci_high: Number(row?.ci_high) || 0,
    ok: Boolean(row?.recovered),
  }));

  const policy_ci = (raw?.advanced?.bootstrap?.policy_profit ?? []).map((row: any) => ({
    policy: String(row?.policy ?? ""),
    profit_m: (Number(row?.profit) || 0) / 1_000_000,
    ci_low_m: (Number(row?.ci_low) || 0) / 1_000_000,
    ci_high_m: (Number(row?.ci_high) || 0) / 1_000_000,
  }));

  const extended_pilot = (raw?.advanced?.extended_pilot?.results ?? []).map((row: any) => ({
    segment: row?.behavior_segment as SegmentName,
    arm: armLabel(row?.extended_arm),
    n: Number(row?.n) || 0,
    churn: Number(row?.churn_rate) || 0,
  }));

  const monthly = raw?.advanced?.monthly ?? {};
  const uplift = raw?.advanced?.uplift ?? {};

  const sources = (Array.isArray(raw?.sources) ? raw.sources : []).map((row: any) => ({
    param: String(row?.param ?? ""),
    value: String(row?.value ?? ""),
    source: String(row?.source ?? ""),
    nature: mapNature(row?.kind),
  }));

  return {
    total_cards: Number(raw?.meta?.n_cards) || 0,
    auc: Number(raw?.meta?.auc) || 0,
    cells,
    elasticity,
    causal_vs_obs: {
      naive_coef: Number(raw?.advanced?.observational?.naive_logit_per_10pp) || 0,
      rct_coef: Number(raw?.advanced?.observational?.randomized_adjusted_logit_per_10pp) || 0,
    },
    arm_churn,
    gamma_recovery,
    policy_ci,
    extended_pilot,
    monthly_panel_summary: {
      cards: Number(monthly?.n_cards) || 0,
      months: Number(monthly?.months) || 0,
      rows: Number(monthly?.rows) || 0,
      auc: Number(monthly?.monthly_churn_model_auc) || 0,
    },
    uplift_summary: {
      clients: Number(uplift?.n) || 0,
      mean_effect: Number(uplift?.mean_uplift_10pp) || 0,
      p10: Number(uplift?.p10) || 0,
      p90: Number(uplift?.p90) || 0,
    },
    sources,
  };
}

export function getLabDataset(): LabDataset {
  const raw = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), "public", "lab_data.json"), "utf8"),
  );
  return buildLabDataset(raw);
}
