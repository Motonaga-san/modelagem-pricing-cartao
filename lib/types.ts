export type Point = {
  d: number;
  retained: number;
  tpv: number;
  fee_base: number;
  revolve: number;
  rewards: number;
};

export type Cell = {
  segment: string;
  category: string;
  n_cards: number;
  points: Point[];
};

export type Elasticity = {
  behavior_segment: string;
  n_cards: number;
  churn_base: number;
  churn_20pct: number;
  elasticity_retention: number;
  gamma_est_per_10pp: number;
  gamma_true_per_10pp_Platinum: number;
};

export type PolicyDef = {
  name: string;
  by_segment: Record<string, number>;
};

export type ChurnArm = {
  arm: number;
  n: number;
  churn: number;
  ci_low: number;
  ci_high: number;
};

export type ElasticityCI = {
  segment: string;
  elasticity: number;
  ci_low: number;
  ci_high: number;
};

export type GammaRecovery = {
  segment: string;
  gamma_true: number;
  gamma_est: number;
  ci_low: number;
  ci_high: number;
  recovered: boolean;
};

export type PolicyProfitCI = {
  policy: string;
  profit: number;
  ci_low: number;
  ci_high: number;
};

export type ExtendedRow = {
  behavior_segment: string;
  extended_arm: number;
  n: number;
  churn_rate: number;
};

export type Source = {
  param: string;
  value: string;
  source: string;
  kind: string;
};

export type LabData = {
  meta: {
    n_cards: number;
    auc: number;
    grid: number[];
    assumptions: {
      interchange: number;
      revolve_net_monthly: number;
      opex_year: number;
      rewards: Record<string, number>;
      base_fee: Record<string, number>;
    };
    note?: string;
    generated_note?: string;
    nonlinearity_exponent: number;
    category_multiplier: Record<string, number>;
    gamma_per_10pp: Record<string, number>;
  };
  segments: string[];
  categories: string[];
  cells: Cell[];
  elasticity: Elasticity[];
  policies: PolicyDef[];
  advanced: {
    bootstrap: {
      churn_by_arm: ChurnArm[];
      elasticity_by_segment: ElasticityCI[];
      gamma_recovery: GammaRecovery[];
      policy_profit: PolicyProfitCI[];
    };
    observational: {
      naive_logit_per_10pp: number;
      randomized_adjusted_logit_per_10pp: number;
      note: string;
    };
    extended_pilot: {
      target_segments: string[];
      arms: number[];
      n: number;
      results: ExtendedRow[];
    };
    uplift: {
      model: string;
      n: number;
      mean_uplift_10pp: number;
      p10: number;
      p90: number;
      policy_comparison: {
        customer_level_profit: number;
        segment_policy_profit_under_uplift_model: number;
        customer_level_churn: number;
        selected_increase_share: Record<string, number>;
        warning: string;
      };
    };
    monthly: {
      n_cards: number;
      months: number;
      rows: number;
      feature_rows: number;
      declining_spend_share: number;
      monthly_churn_model_auc: number;
    };
  };
  sources: Source[];
};
