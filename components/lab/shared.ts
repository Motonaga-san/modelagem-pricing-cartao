import type { CSSProperties } from "react";
import type { CategoryName, EconParams, PresetKey, SegmentName } from "@/lib/pricingModel";

export type PresetSelection = PresetKey | "custom";
export type EconPresetKey = "base" | "conservative" | "stress";
export type EconPresetSelection = EconPresetKey | "custom";
export type ActiveTab = "simulator" | "clv" | "evidence" | "sources";

export const SEGMENTS: SegmentName[] = ["Viajante", "Revolver", "Baixo uso", "Transacionador"];
export const CATEGORIES: CategoryName[] = ["Gold", "Platinum", "Black"];

export const ECON_PRESETS: Record<
  EconPresetKey,
  { label: string; params: Omit<EconParams, "priceSensitivity"> }
> = {
  base: {
    label: "Base (BCB 1,71%)",
    params: { interchange: 1.71, revolvingMargin: 1.0, opexPerCard: 180, rewardsMultiplier: 100, feeLevel: 100 },
  },
  conservative: {
    label: "Conservador",
    params: { interchange: 1.4, revolvingMargin: 0.6, opexPerCard: 220, rewardsMultiplier: 110, feeLevel: 100 },
  },
  stress: {
    label: "Estresse",
    params: { interchange: 1.2, revolvingMargin: 0.5, opexPerCard: 240, rewardsMultiplier: 125, feeLevel: 95 },
  },
};

export const POLICY_PRESET_LABELS: Record<PresetKey, string> = {
  none: "Sem reajuste",
  unif10: "Unif. +10%",
  unif20: "Unif. +20%",
  unif30: "Unif. +30%",
  seg_opt: "Seg. ótima",
  seg_guardrail: "Seg. +3pp",
};

export const PRESET_KEYS: PresetKey[] = ["none", "unif10", "unif20", "unif30", "seg_opt", "seg_guardrail"];

export const TABS: Array<{ key: ActiveTab; label: string }> = [
  { key: "simulator", label: "Simulador & Políticas" },
  { key: "clv", label: "CLV de Longo Prazo" },
  { key: "evidence", label: "Evidência Estatística" },
  { key: "sources", label: "Parâmetros & Fontes" },
];

export function sliderTrackStyle(val: number, min: number, max: number): CSSProperties {
  const pct = Math.max(0, Math.min(100, ((val - min) / (max - min || 1)) * 100));
  return {
    background: `linear-gradient(to right, #cc092f 0%, #cc092f ${pct}%, #e5e6e8 ${pct}%, #e5e6e8 100%)`,
  };
}

export function cellHeatBg(d: number): string {
  if (d === 0) return "#f8fafc";
  if (d <= 12) return "#ecfdf5";
  if (d <= 22) return "#fffbeb";
  return "#fff1f2";
}
