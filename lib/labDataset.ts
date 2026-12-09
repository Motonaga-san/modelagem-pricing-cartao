import fs from "node:fs";
import path from "node:path";
import type { CategoryName, CellData, PresetKey, SegmentName } from "./pricingModel";

type Nature = "fonte" | "referência" | "benchmark" | "hipótese";
type Dict = Record<string, unknown>;

export interface LabDataset {
  total_cards: number;
  auc: number;
  grid: number[];
  note?: string;
  generated_note?: string;
  assumptions: {
    interchange: number;
    revolve_net_monthly: number;
    opex_year: number;
    rewards: Record<string, number>;
    base_fee: Record<string, number>;
  };
  integrity: {
    authoritative_arms: number[];
    actual_grid: number[];
    dropped_duplicate_points: number;
  };
  cells: CellData[];
  elasticity: Array<{
    profile: SegmentName;
    churn_base: number;
    churn_20: number;
    elasticity: number;
    gamma_true: number;
    ci_low: number | null;
    ci_high: number | null;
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
    nature: Nature;
    url: string;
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

const PRESET_KEYS: PresetKey[] = ["none", "unif10", "unif20", "unif30", "seg_opt", "seg_guardrail"];
const PRESET_PATTERNS: Record<PresetKey, RegExp[]> = {
  none: [/sem\s*reajuste/i],
  unif10: [/uniforme.*10/i],
  unif20: [/uniforme.*20/i],
  unif30: [/uniforme.*30/i],
  seg_opt: [/[óo]tima/i],
  seg_guardrail: [/3\s*pp/i, /guardrail/i, /churn\s*\+?3/i],
};
const SEGMENTS = ["Viajante", "Revolver", "Baixo uso", "Transacionador"] as const;
const CATEGORIES = ["Gold", "Platinum", "Black"] as const;

function fail(where: string, message: string): never {
  throw new Error(`lab_data.json: ${where}: ${message}`);
}

function record(value: unknown, where: string): Dict {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    fail(where, "objeto esperado");
  }
  return value as Dict;
}

function array(value: unknown, where: string): unknown[] {
  if (!Array.isArray(value)) fail(where, "array esperado");
  return value;
}

function finite(value: unknown, where: string, min = -Infinity, max = Infinity): number {
  if (typeof value !== "number" || !Number.isFinite(value)) fail(where, "número finito esperado");
  if (value < min || value > max) fail(where, `fora do intervalo [${min}, ${max}] (${value})`);
  return value;
}

function text(value: unknown, where: string): string {
  if (typeof value !== "string") fail(where, "string esperada");
  return value;
}

function armLabel(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value === 0 ? "0%" : `+${value}%`;
  fail("arm", "rótulo de braço inválido");
}

function mapNature(kind: unknown): Nature {
  const k = String(kind ?? "").toLowerCase();
  if (k.startsWith("fonte")) return "fonte";
  if (k.startsWith("bench")) return "benchmark";
  if (k.startsWith("hip")) return "hipótese";
  return "referência";
}

function parsePoint(value: unknown, where: string): RawPoint {
  const p = record(value, where);
  return {
    d: finite(p.d, `${where}.d`, 0, 100),
    retained: finite(p.retained, `${where}.retained`, 0),
    tpv: finite(p.tpv, `${where}.tpv`, 0),
    fee_base: finite(p.fee_base, `${where}.fee_base`, 0),
    revolve: finite(p.revolve, `${where}.revolve`, 0),
    rewards: finite(p.rewards, `${where}.rewards`, 0),
  };
}

function parsePresets(root: Dict): Record<PresetKey, { name: string; by_segment: Dict }> {
  const presetsRaw = root.presets;
  const policies = Array.isArray(root.policies) ? (root.policies as unknown[]) : [];
  const parsed = {} as Record<PresetKey, { name: string; by_segment: Dict }>;

  for (const key of PRESET_KEYS) {
    const explicit = presetsRaw && typeof presetsRaw === "object" && !Array.isArray(presetsRaw)
      ? (presetsRaw as Dict)[key]
      : undefined;
    let candidate: unknown = explicit;

    if (candidate === undefined) {
      candidate = policies.find((policy) => {
        const name = String(record(policy, "policies[]").name ?? "");
        return PRESET_PATTERNS[key].some((pattern) => pattern.test(name));
      });
    }
    if (candidate === undefined) fail(`presets.${key}`, "preset ausente (nem explícito nem por nome)");

    const def = record(candidate, `presets.${key}`);
    parsed[key] = {
      name: text(def.name, `presets.${key}.name`),
      by_segment: record(def.by_segment, `presets.${key}.by_segment`),
    };
  }
  return parsed;
}

export function buildLabDataset(raw: unknown): LabDataset {
  const root = record(raw, "raiz");
  const meta = record(root.meta, "meta");
  const assumptions = record(meta.assumptions, "meta.assumptions");
  const integrity = record(meta.integrity, "meta.integrity");
  const presetDefs = parsePresets(root);

  const segmentsRaw = array(root.segments, "segments").map((s, i) => text(s, `segments[${i}]`));
  const categoriesRaw = array(root.categories, "categories").map((c, i) => text(c, `categories[${i}]`));
  for (const s of SEGMENTS) if (!segmentsRaw.includes(s)) fail("segments", `segmento ausente: ${s}`);
  for (const c of CATEGORIES) if (!categoriesRaw.includes(c)) fail("categories", `categoria ausente: ${c}`);

  const grid = array(meta.grid, "meta.grid").map((g, i) => finite(g, `meta.grid[${i}]`, 0, 100));
  if (grid.length < 2) fail("meta.grid", "grade precisa de ao menos dois nós");
  for (let i = 1; i < grid.length; i++) {
    if (grid[i] <= grid[i - 1]) fail("meta.grid", "grade deve ser estritamente crescente");
  }
  if (grid[0] !== 0) fail("meta.grid", "grade precisa começar em 0");
  if (grid[grid.length - 1] < 30) fail("meta.grid", "grade precisa cobrir 30%");

  const cells: CellData[] = array(root.cells, "cells").map((value, index) => {
    const cell = record(value, `cells[${index}]`);
    const segment = text(cell.segment, `cells[${index}].segment`) as SegmentName;
    const category = text(cell.category, `cells[${index}].category`) as CategoryName;
    if (!SEGMENTS.includes(segment)) fail(`cells[${index}].segment`, `segmento desconhecido: ${segment}`);
    if (!CATEGORIES.includes(category)) fail(`cells[${index}].category`, `categoria desconhecida: ${category}`);

    const n = finite(cell.n_cards, `cells[${index}].n_cards`, 1);
    const points = array(cell.points, `cells[${index}].points`).map((p, j) =>
      parsePoint(p, `cells[${index}].points[${j}]`),
    );
    if (points.length < 2) fail(`cells[${index}].points`, "curva precisa de ao menos dois nós");
    if (points[0].d !== 0) fail(`cells[${index}].points`, "curva precisa começar em d=0");

    for (let j = 0; j < points.length; j++) {
      if (!grid.some((g) => Math.abs(g - points[j].d) < 1e-9)) {
        fail(`cells[${index}].points[${j}].d`, `nó ${points[j].d} fora de meta.grid`);
      }
      if (points[j].retained > n + 1e-6) {
        fail(`cells[${index}].points[${j}].retained`, "retained maior que n_cards");
      }
      if (j > 0) {
        const prev = points[j - 1];
        if (points[j].d <= prev.d) fail(`cells[${index}].points`, "d não crescente");
        if (points[j].retained >= prev.retained - 1e-9) {
          fail(
            `cells[${index}].points[${j}].retained`,
            `retained não estritamente decrescente (${prev.retained} -> ${points[j].retained}); ` +
              "provável nó duplicado/artefato",
          );
        }
      }
    }

    const churnOf = (retained: number) => 1 - retained / n;
    const preset_d = {} as CellData["preset_d"];
    for (const key of PRESET_KEYS) {
      const bySegment = presetDefs[key].by_segment;
      const rawD = bySegment[`${segment}|${category}`];
      if (rawD === undefined) fail(`presets.${key}`, `célula ausente: ${segment}|${category}`);
      preset_d[key] = finite(rawD, `presets.${key}[${segment}|${category}]`, 0, grid[grid.length - 1]);
    }

    return {
      segment,
      category,
      n_cards: n,
      fee_base: points[0].fee_base,
      tpv_base: points[0].tpv,
      revolving_balance_base: points[0].revolve,
      rewards_base: points[0].rewards,
      churn_base: churnOf(points[0].retained),
      curve_d: points.map((p) => p.d),
      curve_churn: points.map((p) => churnOf(p.retained)),
      curve_fee: points.map((p) => p.fee_base),
      curve_tpv: points.map((p) => p.tpv),
      curve_revolve: points.map((p) => p.revolve),
      curve_rewards: points.map((p) => p.rewards),
      preset_d,
    };
  });

  if (cells.length !== SEGMENTS.length * CATEGORIES.length) {
    fail("cells", `esperava ${SEGMENTS.length * CATEGORIES.length} células, recebeu ${cells.length}`);
  }
  const seen = new Set<string>();
  for (const cell of cells) {
    const key = `${cell.segment}|${cell.category}`;
    if (seen.has(key)) fail("cells", `célula duplicada: ${key}`);
    seen.add(key);
  }

  const total_cards = finite(meta.n_cards, "meta.n_cards", 1);
  const sumCards = cells.reduce((acc, cell) => acc + cell.n_cards, 0);
  if (Math.abs(sumCards - total_cards) > 1e-6 * total_cards) {
    fail("meta.n_cards", `soma das células (${sumCards}) difere do total (${total_cards})`);
  }

  const advanced = record(root.advanced, "advanced");
  const bootstrap = record(advanced.bootstrap, "advanced.bootstrap");
  const gammaRows = array(bootstrap.gamma_recovery, "advanced.bootstrap.gamma_recovery");
  const gammaBySegment = new Map<string, number>();
  for (const row of gammaRows) {
    const r = record(row, "gamma_recovery[]");
    gammaBySegment.set(text(r.segment, "gamma_recovery.segment"), finite(r.gamma_true, "gamma_recovery.gamma_true"));
  }

  const elasticityCIRows = array(
    bootstrap.elasticity_by_segment,
    "advanced.bootstrap.elasticity_by_segment",
  );
  const elasticityCI = new Map<string, { low: number; high: number }>();
  for (const row of elasticityCIRows) {
    const r = record(row, "elasticity_by_segment[]");
    elasticityCI.set(text(r.segment, "elasticity_by_segment.segment"), {
      low: finite(r.ci_low, "elasticity_by_segment.ci_low"),
      high: finite(r.ci_high, "elasticity_by_segment.ci_high"),
    });
  }

  const elasticity = array(root.elasticity, "elasticity").map((value, i) => {
    const row = record(value, `elasticity[${i}]`);
    const profile = text(row.behavior_segment, `elasticity[${i}].behavior_segment`) as SegmentName;
    const ci = elasticityCI.get(profile);
    return {
      profile,
      churn_base: finite(row.churn_base, `elasticity[${i}].churn_base`),
      churn_20: finite(row.churn_20pct, `elasticity[${i}].churn_20pct`),
      elasticity: finite(row.elasticity_retention, `elasticity[${i}].elasticity_retention`),
      gamma_true:
        gammaBySegment.get(profile) ??
        finite(row.gamma_true_per_10pp_Platinum, `elasticity[${i}].gamma_true_per_10pp_Platinum`),
      ci_low: ci ? ci.low : null,
      ci_high: ci ? ci.high : null,
    };
  });

  const observational = record(advanced.observational, "advanced.observational");
  const monthly = record(advanced.monthly, "advanced.monthly");
  const uplift = record(advanced.uplift, "advanced.uplift");
  const extended = record(advanced.extended_pilot, "advanced.extended_pilot");

  const arm_churn = array(bootstrap.churn_by_arm, "advanced.bootstrap.churn_by_arm").map((value, i) => {
    const r = record(value, `churn_by_arm[${i}]`);
    return {
      arm: armLabel(r.arm),
      n: finite(r.n, `churn_by_arm[${i}].n`, 0),
      churn: finite(r.churn, `churn_by_arm[${i}].churn`, 0, 1),
      ci_low: finite(r.ci_low, `churn_by_arm[${i}].ci_low`, 0, 1),
      ci_high: finite(r.ci_high, `churn_by_arm[${i}].ci_high`, 0, 1),
    };
  });

  const gamma_recovery = gammaRows.map((value, i) => {
    const r = record(value, `gamma_recovery[${i}]`);
    const low = finite(r.ci_low, `gamma_recovery[${i}].ci_low`);
    const high = finite(r.ci_high, `gamma_recovery[${i}].ci_high`);
    const est = finite(r.gamma_est, `gamma_recovery[${i}].gamma_est`);
    return {
      segment: text(r.segment, `gamma_recovery[${i}].segment`) as SegmentName,
      gamma_true: finite(r.gamma_true, `gamma_recovery[${i}].gamma_true`),
      gamma_est: est,
      ci_low: low,
      ci_high: high,
      ok: low <= est && est <= high,
    };
  });

  const policy_ci = array(bootstrap.policy_profit, "advanced.bootstrap.policy_profit").map((value, i) => {
    const r = record(value, `policy_profit[${i}]`);
    return {
      policy: text(r.policy, `policy_profit[${i}].policy`),
      profit_m: finite(r.profit, `policy_profit[${i}].profit`) / 1_000_000,
      ci_low_m: finite(r.ci_low, `policy_profit[${i}].ci_low`) / 1_000_000,
      ci_high_m: finite(r.ci_high, `policy_profit[${i}].ci_high`) / 1_000_000,
    };
  });

  const extended_pilot = array(extended.results, "advanced.extended_pilot.results").map((value, i) => {
    const r = record(value, `extended_pilot.results[${i}]`);
    return {
      segment: text(r.behavior_segment, `extended_pilot.results[${i}].behavior_segment`) as SegmentName,
      arm: armLabel(r.extended_arm),
      n: finite(r.n, `extended_pilot.results[${i}].n`, 0),
      churn: finite(r.churn_rate, `extended_pilot.results[${i}].churn_rate`, 0, 1),
    };
  });

  const sources = array(root.sources, "sources").map((value, i) => {
    const r = record(value, `sources[${i}]`);
    return {
      param: text(r.param, `sources[${i}].param`),
      value: text(r.value, `sources[${i}].value`),
      source: text(r.source, `sources[${i}].source`),
      nature: mapNature(r.kind),
      url: typeof r.url === "string" ? r.url : "",
    };
  });

  const rewards = record(assumptions.rewards, "meta.assumptions.rewards");
  const base_fee = record(assumptions.base_fee, "meta.assumptions.base_fee");
  const parsedRewards: Record<string, number> = {};
  for (const category of CATEGORIES) {
    parsedRewards[category] = finite(rewards[category], `meta.assumptions.rewards.${category}`, 0, 1);
  }
  const parsedFees: Record<string, number> = {};
  for (const category of CATEGORIES) {
    parsedFees[category] = finite(base_fee[category], `meta.assumptions.base_fee.${category}`, 0);
  }

  const dropped = array(integrity.dropped_duplicate_points, "meta.integrity.dropped_duplicate_points");

  return {
    total_cards,
    auc: finite(meta.auc, "meta.auc", 0, 1),
    grid,
    note: typeof meta.note === "string" ? meta.note : undefined,
    generated_note: typeof meta.generated_note === "string" ? meta.generated_note : undefined,
    assumptions: {
      interchange: finite(assumptions.interchange, "meta.assumptions.interchange", 0, 1),
      revolve_net_monthly: finite(assumptions.revolve_net_monthly, "meta.assumptions.revolve_net_monthly", 0, 1),
      opex_year: finite(assumptions.opex_year, "meta.assumptions.opex_year", 0),
      rewards: parsedRewards,
      base_fee: parsedFees,
    },
    integrity: {
      authoritative_arms: array(integrity.authoritative_arms, "meta.integrity.authoritative_arms").map((v, i) =>
        finite(v, `meta.integrity.authoritative_arms[${i}]`),
      ),
      actual_grid: array(integrity.actual_grid, "meta.integrity.actual_grid").map((v, i) =>
        finite(v, `meta.integrity.actual_grid[${i}]`),
      ),
      dropped_duplicate_points: dropped.length,
    },
    cells,
    elasticity,
    causal_vs_obs: {
      naive_coef: finite(observational.naive_logit_per_10pp, "advanced.observational.naive_logit_per_10pp"),
      rct_coef: finite(
        observational.randomized_adjusted_logit_per_10pp,
        "advanced.observational.randomized_adjusted_logit_per_10pp",
      ),
    },
    arm_churn,
    gamma_recovery,
    policy_ci,
    extended_pilot,
    monthly_panel_summary: {
      cards: finite(monthly.n_cards, "advanced.monthly.n_cards", 0),
      months: finite(monthly.months, "advanced.monthly.months", 0),
      rows: finite(monthly.rows, "advanced.monthly.rows", 0),
      auc: finite(monthly.monthly_churn_model_auc, "advanced.monthly.monthly_churn_model_auc", 0, 1),
    },
    uplift_summary: {
      clients: finite(uplift.n, "advanced.uplift.n", 0),
      mean_effect: finite(uplift.mean_uplift_10pp, "advanced.uplift.mean_uplift_10pp", 0, 1),
      p10: finite(uplift.p10, "advanced.uplift.p10", 0, 1),
      p90: finite(uplift.p90, "advanced.uplift.p90", 0, 1),
    },
    sources,
  };
}

export function getLabDataset(): LabDataset {
  const raw: unknown = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), "public", "lab_data.json"), "utf8"),
  );
  return buildLabDataset(raw);
}
