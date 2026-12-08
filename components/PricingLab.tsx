'use client';

import React, { useEffect, useMemo, useState } from 'react';
import type { LabDataset } from '@/lib/labDataset';
import {
  CLV_SCENARIOS,
  MAX_CELL_GUARDRAIL_PP,
  cellKey,
  computeClvPerCard,
  effectiveClvRetention,
  evaluateCell,
  evaluatePolicyTotals,
  guardrailReport,
  interpolateSeries,
  zeroPolicy,
  type CategoryName,
  type CellData,
  type ClvParams,
  type ClvScenarioKey,
  type EconParams,
  type PresetKey,
  type SegmentName,
} from '@/lib/pricingModel';

export type PresetSelection = PresetKey | 'custom';
export type EconPresetKey = 'base' | 'conservative' | 'stress';
export type ActiveTab = 'simulator' | 'clv' | 'evidence' | 'sources';

const SEGMENTS: SegmentName[] = ['Viajante', 'Revolver', 'Baixo uso', 'Transacionador'];
const CATEGORIES: CategoryName[] = ['Gold', 'Platinum', 'Black'];

const ECON_PRESETS: Record<EconPresetKey, { label: string; params: Omit<EconParams, 'priceSensitivity'> }> = {
  base: {
    label: 'Base (BCB 1,71%)',
    params: { interchange: 1.71, revolvingMargin: 1.0, opexPerCard: 180, rewardsMultiplier: 100, feeLevel: 100 },
  },
  conservative: {
    label: 'Conservador',
    params: { interchange: 1.4, revolvingMargin: 0.6, opexPerCard: 220, rewardsMultiplier: 110, feeLevel: 100 },
  },
  stress: {
    label: 'Estresse',
    params: { interchange: 1.2, revolvingMargin: 0.5, opexPerCard: 240, rewardsMultiplier: 125, feeLevel: 95 },
  },
};

const POLICY_PRESET_LABELS: Record<PresetKey, string> = {
  none: 'Sem reajuste',
  unif10: 'Unif. +10%',
  unif20: 'Unif. +20%',
  unif30: 'Unif. +30%',
  seg_opt: 'Seg. ótima',
  seg_guardrail: 'Seg. +3pp',
};

const PRESET_KEYS: PresetKey[] = ['none', 'unif10', 'unif20', 'unif30', 'seg_opt', 'seg_guardrail'];

function formatInt(value: number): string {
  return Math.round(value).toLocaleString('pt-BR');
}

function formatBRLMillions(valueInReais: number, decimals = 2): string {
  const millions = valueInReais / 1_000_000;
  return `R$ ${millions.toLocaleString('pt-BR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })} mi`;
}

function formatBRLUnit(value: number): string {
  return `R$ ${Math.round(value).toLocaleString('pt-BR')}`;
}

function formatPct(value: number, decimals = 2): string {
  return `${value.toLocaleString('pt-BR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}%`;
}

function sliderTrackStyle(val: number, min: number, max: number): React.CSSProperties {
  const pct = Math.max(0, Math.min(100, ((val - min) / (max - min || 1)) * 100));
  return {
    background: `linear-gradient(to right, #0f172a 0%, #0f172a ${pct}%, #cbd5e1 ${pct}%, #cbd5e1 100%)`,
  };
}

function cellHeatBg(d: number): string {
  if (d === 0) return '#f8fafc';
  if (d <= 12) return '#ecfdf5';
  if (d <= 22) return '#fffbeb';
  return '#fff1f2';
}

export default function PricingLab({ data }: { data: LabDataset }) {
  const [activeTab, setActiveTab] = useState<ActiveTab>('simulator');
  const [activePreset, setActivePreset] = useState<PresetSelection>('none');
  const [econPreset, setEconPreset] = useState<EconPresetKey>('base');
  const [globalSlider, setGlobalSlider] = useState<number>(0);

  const [dMap, setDMap] = useState<Record<string, number>>(() => zeroPolicy(data.cells));

  const [econ, setEcon] = useState<EconParams>({
    ...ECON_PRESETS.base.params,
    priceSensitivity: 1.0,
  });

  const [clv, setClv] = useState<ClvParams>(CLV_SCENARIOS.base.params);

  const [hoveredBar, setHoveredBar] = useState<{ label: string; profitM: number; churnPct: number } | null>(null);
  const [hoveredCurve, setHoveredCurve] = useState<{ d: number; profitM: number; churnPct: number } | null>(null);
  const [copiedJson, setCopiedJson] = useState(false);

  useEffect(() => {
    const tab = window.location.hash.replace('#', '');
    if (tab === 'simulator' || tab === 'clv' || tab === 'evidence' || tab === 'sources') {
      setActiveTab(tab);
    }
  }, []);

  const isEconModifiedFromBase =
    Math.abs(econ.interchange - ECON_PRESETS.base.params.interchange) > 0.001 ||
    Math.abs(econ.revolvingMargin - ECON_PRESETS.base.params.revolvingMargin) > 0.001 ||
    econ.opexPerCard !== ECON_PRESETS.base.params.opexPerCard ||
    econ.rewardsMultiplier !== ECON_PRESETS.base.params.rewardsMultiplier ||
    econ.feeLevel !== ECON_PRESETS.base.params.feeLevel;

  const baselineTotals = useMemo(
    () => evaluatePolicyTotals(data.cells, zeroPolicy(data.cells), econ),
    [data.cells, econ]
  );

  const currentTotals = useMemo(
    () => evaluatePolicyTotals(data.cells, dMap, econ),
    [data.cells, dMap, econ]
  );

  const guardrail = useMemo(
    () => guardrailReport(data.cells, dMap, econ),
    [data.cells, dMap, econ]
  );

  const segmentRows = useMemo(() => {
    return SEGMENTS.map((seg) => {
      const segCells = data.cells.filter((c) => c.segment === seg);
      let cards = 0;
      let baseProfit = 0;
      let polProfit = 0;
      let retained = 0;

      const byCat: Record<CategoryName, number> = { Gold: 0, Platinum: 0, Black: 0 };
      for (const cat of CATEGORIES) {
        const key = `${seg}__${cat}`;
        byCat[cat] = dMap[key] ?? 0;
      }

      for (const cell of segCells) {
        const d = dMap[`${cell.segment}__${cell.category}`] ?? 0;
        const baseRes = evaluateCell(cell, 0, econ);
        const polRes = evaluateCell(cell, d, econ);
        cards += cell.n_cards;
        baseProfit += baseRes.profit;
        polProfit += polRes.profit;
        retained += polRes.retained;
      }

      const churn = cards > 0 ? 1 - retained / cards : 0;
      const deltaProfit = polProfit - baseProfit;
      return { seg, cards, byCat, churn, deltaProfit };
    });
  }, [data.cells, dMap, econ]);

  const policyComparisonBars = useMemo(() => {
    const keys = PRESET_KEYS;

    const bars = keys.map((k) => {
      const map: Record<string, number> = {};
      for (const cell of data.cells) {
        map[`${cell.segment}__${cell.category}`] = cell.preset_d[k] ?? 0;
      }
      const tot = evaluatePolicyTotals(data.cells, map, econ);
      return {
        key: k,
        label: POLICY_PRESET_LABELS[k],
        profitM: tot.profit / 1_000_000,
        churnPct: tot.churn * 100,
        isUser: false,
      };
    });

    bars.push({
      key: 'none',
      label: 'Sua política',
      profitM: currentTotals.profit / 1_000_000,
      churnPct: currentTotals.churn * 100,
      isUser: true,
    });

    return bars;
  }, [data.cells, econ, currentTotals]);

  const uniformCurvePoints = useMemo(() => {
    const pts: Array<{ d: number; profitM: number; churnPct: number }> = [];
    for (let d = 0; d <= 30; d += 2.5) {
      const map: Record<string, number> = {};
      for (const cell of data.cells) {
        map[`${cell.segment}__${cell.category}`] = d;
      }
      const tot = evaluatePolicyTotals(data.cells, map, econ);
      pts.push({
        d,
        profitM: tot.profit / 1_000_000,
        churnPct: tot.churn * 100,
      });
    }
    return pts;
  }, [data.cells, econ]);

  const baseUniformCurvePoints = useMemo(() => {
    const baseEcon: EconParams = { ...ECON_PRESETS.base.params, priceSensitivity: 1 };
    const pts: Array<{ d: number; profitM: number }> = [];
    for (let d = 0; d <= 30; d += 2.5) {
      const map: Record<string, number> = {};
      for (const cell of data.cells) {
        map[`${cell.segment}__${cell.category}`] = d;
      }
      const tot = evaluatePolicyTotals(data.cells, map, baseEcon);
      pts.push({ d, profitM: tot.profit / 1_000_000 });
    }
    return pts;
  }, [data.cells]);

  const showBaseCurve =
    isEconModifiedFromBase || Math.abs(econ.priceSensitivity - 1) > 0.001;

  const uniformD = useMemo(() => {
    const vals = data.cells.map((c) => dMap[`${c.segment}__${c.category}`] ?? 0);
    if (!vals.length) return null;
    const first = vals[0];
    return vals.every((v) => Math.abs(v - first) < 1e-6) ? first : null;
  }, [data.cells, dMap]);

  const uniformMarker = useMemo(() => {
    if (uniformD === null) return null;
    const map: Record<string, number> = {};
    for (const cell of data.cells) map[`${cell.segment}__${cell.category}`] = uniformD;
    const tot = evaluatePolicyTotals(data.cells, map, econ);
    return { d: uniformD, profitM: tot.profit / 1_000_000, churnPct: tot.churn * 100 };
  }, [data.cells, econ, uniformD]);

  const clvComparison = useMemo(() => {
    const keys = PRESET_KEYS;

    const items = keys.map((k) => {
      const map: Record<string, number> = {};
      for (const cell of data.cells) {
        map[`${cell.segment}__${cell.category}`] = cell.preset_d[k] ?? 0;
      }
      const tot = evaluatePolicyTotals(data.cells, map, econ);
      const clvCard = computeClvPerCard(tot.profit, tot.totalCards, 1 - tot.churn, clv);
      return {
        label: POLICY_PRESET_LABELS[k],
        clvCard,
        retentionPct: (1 - tot.churn) * 100,
        annualMargin: tot.profit / (tot.totalCards || 1),
        isUser: false,
      };
    });

    const userClvCard = computeClvPerCard(
      currentTotals.profit,
      currentTotals.totalCards,
      1 - currentTotals.churn,
      clv
    );

    items.push({
      label: 'Sua política',
      clvCard: userClvCard,
      retentionPct: (1 - currentTotals.churn) * 100,
      annualMargin: currentTotals.profit / (currentTotals.totalCards || 1),
      isUser: true,
    });

    const effectiveRetention = effectiveClvRetention(1 - currentTotals.churn, clv) * 100;

    return {
      items,
      userClvCard,
      userTotalClv: userClvCard * currentTotals.totalCards,
      userAnnualMargin: currentTotals.profit / (currentTotals.totalCards || 1),
      retainedCards: currentTotals.retained,
      effectiveRetention,
    };
  }, [data.cells, econ, currentTotals, clv]);

  const clvScenarioComparison = useMemo(() => {
    const rows = (Object.keys(CLV_SCENARIOS) as ClvScenarioKey[]).map((key) => {
      const params = CLV_SCENARIOS[key].params;
      const items = PRESET_KEYS.map((preset) => {
        const map: Record<string, number> = {};
        for (const cell of data.cells) {
          map[`${cell.segment}__${cell.category}`] = cell.preset_d[preset] ?? 0;
        }
        const tot = evaluatePolicyTotals(data.cells, map, econ);
        return {
          key: preset,
          label: POLICY_PRESET_LABELS[preset],
          clvCard: computeClvPerCard(tot.profit, tot.totalCards, 1 - tot.churn, params),
        };
      });

      const winner = items.reduce((best, item) => (item.clvCard > best.clvCard ? item : best), items[0]);
      const userClv = computeClvPerCard(
        currentTotals.profit,
        currentTotals.totalCards,
        1 - currentTotals.churn,
        params
      );
      const userRank = 1 + items.filter((item) => item.clvCard > userClv + 1e-6).length;

      return {
        key,
        label: CLV_SCENARIOS[key].label,
        winnerKey: winner.key,
        winnerLabel: winner.label,
        winnerClv: winner.clvCard,
        userClv,
        userRank,
      };
    });

    const winnerKeys = new Set(rows.map((row) => row.winnerKey));
    return {
      rows,
      stable: winnerKeys.size === 1,
      winnerLabel: rows[0]?.winnerLabel ?? '—',
    };
  }, [data.cells, econ, currentTotals]);

  function applyPreset(preset: PresetKey) {
    const next: Record<string, number> = {};
    for (const cell of data.cells) {
      next[`${cell.segment}__${cell.category}`] = cell.preset_d[preset] ?? 0;
    }
    setDMap(next);
    setActivePreset(preset);
    const vals = Object.values(next);
    const first = vals[0] ?? 0;
    setGlobalSlider(vals.every((v) => v === first) ? first : 0);
  }

  function applyGlobalUniform(d: number) {
    const next: Record<string, number> = {};
    for (const cell of data.cells) {
      next[`${cell.segment}__${cell.category}`] = d;
    }
    setDMap(next);
    setGlobalSlider(d);
    if (d === 0) setActivePreset('none');
    else if (d === 10) setActivePreset('unif10');
    else if (d === 20) setActivePreset('unif20');
    else if (d === 30) setActivePreset('unif30');
    else setActivePreset('custom');
  }

  function updateCellD(seg: SegmentName, cat: CategoryName, d: number) {
    setDMap((prev) => ({
      ...prev,
      [`${seg}__${cat}`]: d,
    }));
    setActivePreset('custom');
  }

  function applyEconPreset(key: EconPresetKey) {
    setEconPreset(key);
    setEcon((prev) => ({
      ...prev,
      ...ECON_PRESETS[key].params,
    }));
  }

  function applyClvScenario(key: ClvScenarioKey) {
    setClv(CLV_SCENARIOS[key].params);
  }

  function isClvScenarioActive(key: ClvScenarioKey): boolean {
    return (Object.keys(CLV_SCENARIOS[key].params) as Array<keyof ClvParams>).every(
      (prop) => clv[prop] === CLV_SCENARIOS[key].params[prop]
    );
  }

  async function handleCopyScenario() {
    const payload = {
      preset: activePreset,
      econ_preset: econPreset,
      econ,
      clv,
      reajustes_por_celula: dMap,
      kpis_12m: {
        lucro_brl: Math.round(currentTotals.profit),
        delta_lucro_brl: Math.round(currentTotals.profit - baselineTotals.profit),
        receita_brl: Math.round(currentTotals.revenue),
        tpv_retido_brl: Math.round(currentTotals.tpvRetained),
        churn_12m_pct: Number((currentTotals.churn * 100).toFixed(2)),
      },
    };
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 2000);
    } catch {
      setCopiedJson(false);
    }
  }

  const deltaProfitM = (currentTotals.profit - baselineTotals.profit) / 1_000_000;
  const deltaRevenueM = (currentTotals.revenue - baselineTotals.revenue) / 1_000_000;
  const deltaTpvM = (currentTotals.tpvRetained - baselineTotals.tpvRetained) / 1_000_000;
  const deltaChurnPp = (currentTotals.churn - baselineTotals.churn) * 100;

  // SVG dimensions for Policy Bars
  const barW = 640;
  const barH = 250;
  const maxBarVal = Math.max(26.5, ...policyComparisonBars.map((b) => b.profitM)) * 1.08;

  // SVG dimensions for Uniform Curve
  const cvW = 640;
  const cvH = 240;
  const curveX = (idx: number, total: number) => 60 + (idx / (total - 1 || 1)) * 520;
  const profitValues = [
    ...uniformCurvePoints.map((p) => p.profitM),
    ...(showBaseCurve ? baseUniformCurvePoints.map((p) => p.profitM) : []),
  ];
  const pMin = Math.min(22.5, ...profitValues) * 0.98;
  const pMax = Math.max(26.5, ...profitValues) * 1.02;
  const cMin = 0;
  const cMax = Math.max(22, ...uniformCurvePoints.map((p) => p.churnPct)) * 1.08;

  const curveCoords = uniformCurvePoints.map((pt, idx) => {
    const x = curveX(idx, uniformCurvePoints.length);
    const yProfit = 200 - ((pt.profitM - pMin) / (pMax - pMin || 1)) * 180;
    const yChurn = 200 - ((pt.churnPct - cMin) / (cMax - cMin || 1)) * 180;
    return { ...pt, x, yProfit, yChurn };
  });

  const baseCurveCoords = baseUniformCurvePoints.map((pt, idx) => {
    const x = curveX(idx, baseUniformCurvePoints.length);
    const yProfit = 200 - ((pt.profitM - pMin) / (pMax - pMin || 1)) * 180;
    return { ...pt, x, yProfit };
  });

  const markerCoords = uniformMarker
    ? {
        x: 60 + (uniformMarker.d / 30) * 520,
        yProfit: 200 - ((uniformMarker.profitM - pMin) / (pMax - pMin || 1)) * 180,
        yChurn: 200 - ((uniformMarker.churnPct - cMin) / (cMax - cMin || 1)) * 180,
      }
    : null;

  const profitPolyline = curveCoords.map((c) => `${c.x},${c.yProfit}`).join(' ');
  const churnPolyline = curveCoords.map((c) => `${c.x},${c.yChurn}`).join(' ');
  const baseProfitPolyline = baseCurveCoords.map((c) => `${c.x},${c.yProfit}`).join(' ');
  const profitAreaPath =
    curveCoords.length > 0
      ? `M ${curveCoords[0].x},200 L ${curveCoords
          .map((c) => `${c.x},${c.yProfit}`)
          .join(' L ')} L ${curveCoords[curveCoords.length - 1].x},200 Z`
      : '';

  // SVG dimensions for CLV Bars
  const clvMax = Math.max(2200, ...clvComparison.items.map((i) => i.clvCard)) * 1.1;

  return (
    <>
      <div className="sticky-kpi-bar" role="region" aria-label="Indicadores principais em tempo real">
        <div className="sticky-kpi-inner">
          <div className="sticky-kpis-grid">
            <div className="mini-kpi is-accent">
              <span className="mini-kpi-label">Lucro esperado (12m)</span>
              <div className="mini-kpi-main">
                <span className="mini-kpi-value">{formatBRLMillions(currentTotals.profit)}</span>
                <span
                  className={`delta-pill ${
                    deltaProfitM > 0.005 ? 'delta-pos' : deltaProfitM < -0.005 ? 'delta-neg' : 'delta-neutral'
                  }`}
                >
                  {deltaProfitM >= 0 ? '+' : ''}
                  {deltaProfitM.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} mi
                </span>
              </div>
            </div>

            <div className="mini-kpi">
              <span className="mini-kpi-label">Receita esperada</span>
              <div className="mini-kpi-main">
                <span className="mini-kpi-value">{formatBRLMillions(currentTotals.revenue)}</span>
                <span
                  className={`delta-pill ${
                    deltaRevenueM > 0.005 ? 'delta-pos' : deltaRevenueM < -0.005 ? 'delta-neg' : 'delta-neutral'
                  }`}
                >
                  {deltaRevenueM >= 0 ? '+' : ''}
                  {deltaRevenueM.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} mi
                </span>
              </div>
            </div>

            <div className="mini-kpi">
              <span className="mini-kpi-label">TPV retido</span>
              <div className="mini-kpi-main">
                <span className="mini-kpi-value">{formatBRLMillions(currentTotals.tpvRetained)}</span>
                <span
                  className={`delta-pill ${
                    deltaTpvM > 0.005 ? 'delta-pos' : deltaTpvM < -0.005 ? 'delta-neg' : 'delta-neutral'
                  }`}
                >
                  {deltaTpvM >= 0 ? '+' : ''}
                  {deltaTpvM.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} mi
                </span>
              </div>
            </div>

            <div className="mini-kpi">
              <span className="mini-kpi-label">Churn 12 meses</span>
              <div className="mini-kpi-main">
                <span className="mini-kpi-value">{formatPct(currentTotals.churn * 100)}</span>
                <span
                  className={`delta-pill ${
                    deltaChurnPp > 3.005 ? 'delta-neg' : deltaChurnPp > 0.005 ? 'delta-neutral' : 'delta-pos'
                  }`}
                >
                  {deltaChurnPp >= 0 ? '+' : ''}
                  {deltaChurnPp.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} pp
                </span>
              </div>
            </div>
          </div>

          <div className="btn-group">
            <button type="button" className="btn" onClick={handleCopyScenario}>
              {copiedJson ? '✓ Cenário copiado' : 'Copiar cenário JSON'}
            </button>
            <a className="btn" href="/manual">
              Manual →
            </a>
          </div>
        </div>
      </div>

      <main className="workspace">
        <header className="hero-header">
          <div className="hero-top-row">
            <div className="badge-group">
              <span className="badge badge-warn">Base 100% sintética</span>
              <span className="badge badge-mut tabular-nums">AUC {data.auc.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
              <span className="badge badge-mut tabular-nums">{formatInt(data.total_cards)} cartões</span>
              <span className={`badge ${guardrail.breaches.length ? 'badge-rose' : 'badge-pos'}`}>
                Guardrail +3 pp/célula
              </span>
            </div>
            <span className="hint-text tabular-nums">
              Política ativa: <b>{activePreset === 'custom' ? 'Personalizada' : POLICY_PRESET_LABELS[activePreset]}</b>
            </span>
          </div>

          <h1 className="hero-title">Modelagem & Pricing de Cartão</h1>
          <p className="hero-sub">
            Laboratório interativo de decisão de anuidade sobre base sintética: avalie o trade-off entre receita de
            anuidade, churn incremental, economia unitária (intercâmbio, rotativo, recompensas e opex) e CLV de longo
            prazo.
          </p>

          <div className="callout-banner">
            <div>
              <b>Nota metodológica:</b> A política <b>Segmentada (churn +3pp máx.)</b> limita cada célula a +3 pp de
              churn incremental. Na matriz, o painel de guardrail conta violações <b>por célula</b>; na curva uniforme, a
              linha tracejada representa um teto <b>agregado</b> de +3 pp da carteira — são critérios distintos. Todos os
              números são sintéticos e servem para validação de método e cenários antes de dados internos e piloto
              controlado.
            </div>
          </div>
        </header>

        <nav className="tabs-bar" aria-label="Seções do laboratório">
          <div className="tabs-list" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'simulator'}
              className={`tab-btn ${activeTab === 'simulator' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('simulator')}
            >
              Simulador & Políticas
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'clv'}
              className={`tab-btn ${activeTab === 'clv' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('clv')}
            >
              CLV de Longo Prazo
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'evidence'}
              className={`tab-btn ${activeTab === 'evidence' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('evidence')}
            >
              Evidência Estatística
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'sources'}
              className={`tab-btn ${activeTab === 'sources' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('sources')}
            >
              Parâmetros & Fontes
            </button>
          </div>
        </nav>

        {activeTab === 'simulator' && (
          <>
            <section className="card">
              <header className="card-head">
                <div>
                  <h2>Matriz de Reajuste por Segmento × Categoria</h2>
                  <p>Faixa de 0% a 30% (suporte do piloto randomizado). As linhas calculam o efeito em tempo real.</p>
                </div>
                <div className="btn-group">
                  {(Object.keys(POLICY_PRESET_LABELS) as PresetKey[]).map((key) => (
                    <button
                      key={key}
                      type="button"
                      className={`btn ${activePreset === key ? 'is-active' : ''}`}
                      onClick={() => applyPreset(key)}
                    >
                      {POLICY_PRESET_LABELS[key]}
                    </button>
                  ))}
                </div>
              </header>

              {isEconModifiedFromBase && (activePreset === 'seg_opt' || activePreset === 'seg_guardrail') && (
                <div className="callout-banner" style={{ background: '#fffbeb', borderColor: '#fde68a', color: '#92400e' }}>
                  <span>
                    <b>Atenção:</b> Os presets otimizados foram calculados sob a economia base. Reaplique ou ajuste
                    célula a célula para refletir as premissas econômicas atuais.
                  </span>
                </div>
              )}

              <div className="range-wrap">
                <div className="range-top">
                  <span>Aplicar reajuste uniforme a todos os cartões</span>
                  <span className="range-val">{formatPct(globalSlider, 0)}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={30}
                  step={1}
                  value={globalSlider}
                  aria-label="Aplicar reajuste uniforme a todos os segmentos"
                  className="quant-slider"
                  style={sliderTrackStyle(globalSlider, 0, 30)}
                  onChange={(e) => applyGlobalUniform(Number(e.target.value))}
                />
              </div>

              <div className="table-scroll">
                <table className="quant-table">
                  <thead>
                    <tr>
                      <th>Segmento</th>
                      <th>Cartões</th>
                      <th>Gold (Base R$ 300)</th>
                      <th>Platinum (Base R$ 600)</th>
                      <th>Black (Base R$ 1.200)</th>
                      <th>Churn</th>
                      <th>Δ Lucro</th>
                    </tr>
                  </thead>
                  <tbody>
                    {segmentRows.map((row) => (
                      <tr key={row.seg}>
                        <td className="align-left">{row.seg}</td>
                        <td>{formatInt(row.cards)}</td>
                        {CATEGORIES.map((cat) => {
                          const dVal = row.byCat[cat];
                          return (
                            <td key={cat} style={{ padding: '6px 8px' }}>
                              <div
                                className="cell-heatmap"
                                style={{ backgroundColor: cellHeatBg(dVal), border: '1px solid #e2e8f0' }}
                              >
                                <div className="cell-heatmap-row">
                                  <span>{cat}</span>
                                  <span>+{dVal}%</span>
                                </div>
                                <input
                                  type="range"
                                  min={0}
                                  max={30}
                                  step={1}
                                  value={dVal}
                                  aria-label={`Reajuste ${row.seg} ${cat}`}
                                  className="quant-slider"
                                  style={sliderTrackStyle(dVal, 0, 30)}
                                  onChange={(e) => updateCellD(row.seg, cat, Number(e.target.value))}
                                />
                              </div>
                            </td>
                          );
                        })}
                        <td>{formatPct(row.churn * 100)}</td>
                        <td>
                          <span
                            className={`delta-pill ${
                              row.deltaProfit > 5000
                                ? 'delta-pos'
                                : row.deltaProfit < -5000
                                  ? 'delta-neg'
                                  : 'delta-neutral'
                            }`}
                          >
                            {row.deltaProfit >= 0 ? '+' : ''}
                            {(row.deltaProfit / 1_000_000).toLocaleString('pt-BR', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}{' '}
                            mi
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="guardrail-panel">
                <span
                  className={`badge ${guardrail.breaches.length ? 'badge-rose' : 'badge-pos'}`}
                >
                  Guardrail por célula (≤ +3 pp):{' '}
                  {guardrail.breaches.length === 0 ? 'sem violações' : `${guardrail.breaches.length} de ${guardrail.byCell.length} acima`}
                </span>
                <span
                  className={`badge ${guardrail.aggregateBreached ? 'badge-rose' : 'badge-pos'}`}
                >
                  Guardrail agregado (≤ +3 pp):{' '}
                  {guardrail.aggregateDeltaPp >= 0 ? '+' : ''}{guardrail.aggregateDeltaPp.toFixed(2)} pp · máx célula{' '}
                  {guardrail.maxCellDeltaPp.toFixed(2)} pp
                </span>
              </div>
            </section>

            <div className="grid-2">
              <section className="card">
                <header className="card-head">
                  <div>
                    <h2>Lucro Esperado por Política (12m)</h2>
                    <p>Comparação em R$ milhões com churn 12m estimado na base de cada barra.</p>
                  </div>
                </header>

                <div className="chart-box">
                  {hoveredBar && (
                    <div className="chart-tooltip">
                      <div className="chart-tooltip-title">{hoveredBar.label}</div>
                      <div className="chart-tooltip-row">
                        <span>Lucro 12m:</span>
                        <b>R$ {hoveredBar.profitM.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} mi</b>
                      </div>
                      <div className="chart-tooltip-row">
                        <span>Churn est.:</span>
                        <b>{formatPct(hoveredBar.churnPct)}</b>
                      </div>
                    </div>
                  )}

                  <svg viewBox={`0 0 ${barW} ${barH}`} role="img" aria-label="Lucro esperado por política">
                    {[0, 0.5, 1].map((frac) => {
                      const y = 204 - frac * 176;
                      const tickVal = maxBarVal * frac;
                      return (
                        <g key={frac}>
                          <line x1={58} x2={624} y1={y} y2={y} stroke="#e2e8f0" strokeDasharray="3 3" />
                          <text
                            x={52}
                            y={y + 4}
                            textAnchor="end"
                            fontSize="10.5"
                            fill="#64748b"
                            fontFamily="JetBrains Mono, monospace"
                          >
                            {tickVal.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mi
                          </text>
                        </g>
                      );
                    })}

                    {policyComparisonBars.map((bar, idx) => {
                      const slotW = 560 / policyComparisonBars.length;
                      const rectW = Math.min(48, slotW * 0.62);
                      const x = 62 + idx * slotW + (slotW - rectW) / 2;
                      const h = Math.max(2, (bar.profitM / maxBarVal) * 176);
                      const y = 204 - h;
                      const fill = bar.isUser ? '#059669' : '#0f172a';

                      return (
                        <g
                          key={bar.label}
                          onMouseEnter={() => setHoveredBar({ label: bar.label, profitM: bar.profitM, churnPct: bar.churnPct })}
                          onMouseLeave={() => setHoveredBar(null)}
                          style={{ cursor: 'pointer' }}
                        >
                          <rect x={x} y={y} width={rectW} height={h} rx={4} fill={fill} opacity={bar.isUser ? 1 : 0.88} />
                          <text
                            x={x + rectW / 2}
                            y={y - 6}
                            textAnchor="middle"
                            fontSize="10.5"
                            fontWeight="700"
                            fill={bar.isUser ? '#059669' : '#0f172a'}
                            fontFamily="JetBrains Mono, monospace"
                          >
                            {bar.profitM.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </text>
                          <text x={x + rectW / 2} y={220} textAnchor="middle" fontSize="10" fill="#334155">
                            {bar.label}
                          </text>
                          <text
                            x={x + rectW / 2}
                            y={234}
                            textAnchor="middle"
                            fontSize="9.5"
                            fill="#64748b"
                            fontFamily="JetBrains Mono, monospace"
                          >
                            {formatPct(bar.churnPct, 1)}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </div>

                <div className="chart-legend">
                  <span className="legend-item">
                    <span className="legend-swatch" style={{ background: '#0f172a' }} /> Presets de referência
                  </span>
                  <span className="legend-item">
                    <span className="legend-swatch" style={{ background: '#059669' }} /> Sua política simulada
                  </span>
                </div>
              </section>

              <section className="card">
                <header className="card-head">
                  <div>
                    <h2>Curva de Lucro e Churn (Reajuste Uniforme)</h2>
                    <p>
                      Eixo X: reajuste uniforme de 0% a 30% (independe dos sliders da matriz). Recalculado com as
                      premissas atuais;{' '}
                      {showBaseCurve
                        ? 'o tracejado cinza mostra o lucro na base inicial.'
                        : 'altere a economia ou a sensibilidade para comparar com a base inicial.'}
                    </p>
                  </div>
                </header>

                {uniformMarker ? (
                  <p className="hint-text curve-status">
                    Ponto da política atual (uniforme +
                    {uniformMarker.d.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%):{' '}
                    <b style={{ color: '#059669' }}>{formatBRLMillions(uniformMarker.profitM * 1_000_000)}</b> · churn{' '}
                    <b style={{ color: '#e11d48' }}>{formatPct(uniformMarker.churnPct)}</b>
                  </p>
                ) : (
                  <p className="hint-text curve-status">
                    Política atual não é uniforme — a curva mostra o cenário uniforme e não responde aos sliders da
                    matriz.
                  </p>
                )}

                <div className="chart-box">
                  {hoveredCurve && (
                    <div className="chart-tooltip">
                      <div className="chart-tooltip-title">Reajuste uniforme: +{hoveredCurve.d}%</div>
                      <div className="chart-tooltip-row">
                        <span>Lucro:</span>
                        <b>R$ {hoveredCurve.profitM.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} mi</b>
                      </div>
                      <div className="chart-tooltip-row">
                        <span>Churn 12m:</span>
                        <b>{formatPct(hoveredCurve.churnPct)}</b>
                      </div>
                    </div>
                  )}

                  <svg viewBox={`0 0 ${cvW} ${cvH}`} role="img" aria-label="Curva de lucro e churn por reajuste uniforme">
                    <defs>
                      <linearGradient id="profitAreaGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#059669" stopOpacity="0.22" />
                        <stop offset="100%" stopColor="#059669" stopOpacity="0.01" />
                      </linearGradient>
                    </defs>

                    {[0, 0.5, 1].map((frac) => {
                      const y = 200 - frac * 180;
                      const pTick = pMin + frac * (pMax - pMin);
                      const cTick = cMin + frac * (cMax - cMin);
                      return (
                        <g key={frac}>
                          <line x1={60} x2={580} y1={y} y2={y} stroke="#e2e8f0" strokeDasharray="3 3" />
                          <text
                            x={54}
                            y={y + 3.5}
                            textAnchor="end"
                            fontSize="10"
                            fill="#059669"
                            fontFamily="JetBrains Mono, monospace"
                          >
                            {pTick.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mi
                          </text>
                          <text
                            x={586}
                            y={y + 3.5}
                            textAnchor="start"
                            fontSize="10"
                            fill="#e11d48"
                            fontFamily="JetBrains Mono, monospace"
                          >
                            {Math.round(cTick)}%
                          </text>
                        </g>
                      );
                    })}

                    {/* Guardrail agregado: +3 pp acima do churn base da carteira */}
                    {(() => {
                      const guardChurnPct = baselineTotals.churn * 100 + 3;
                      const yGuard = 200 - ((guardChurnPct - cMin) / (cMax - cMin || 1)) * 180;
                      if (yGuard >= 20 && yGuard <= 200) {
                        return (
                          <g>
                            <line
                              x1={60}
                              x2={580}
                              y1={yGuard}
                              y2={yGuard}
                              stroke="#d97706"
                              strokeWidth="1.2"
                              strokeDasharray="4 3"
                            />
                            <text x={578} y={yGuard - 4} textAnchor="end" fontSize="9.5" fontWeight="600" fill="#d97706">
                              Teto agregado +3 pp ({formatPct(guardChurnPct, 1)})
                            </text>
                          </g>
                        );
                      }
                      return null;
                    })()}

                    {profitAreaPath && <path d={profitAreaPath} fill="url(#profitAreaGrad)" />}
                    {showBaseCurve && baseProfitPolyline && (
                      <polyline
                        fill="none"
                        stroke="#94a3b8"
                        strokeWidth="1.6"
                        strokeDasharray="4 4"
                        strokeLinejoin="round"
                        points={baseProfitPolyline}
                      />
                    )}
                    <polyline
                      fill="none"
                      stroke="#059669"
                      strokeWidth="2.4"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      points={profitPolyline}
                    />
                    <polyline
                      fill="none"
                      stroke="#e11d48"
                      strokeWidth="2.2"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      points={churnPolyline}
                    />

                    {curveCoords.map((pt) => (
                      <g
                        key={pt.d}
                        onMouseEnter={() => setHoveredCurve({ d: pt.d, profitM: pt.profitM, churnPct: pt.churnPct })}
                        onMouseLeave={() => setHoveredCurve(null)}
                        style={{ cursor: 'pointer' }}
                      >
                        {pt.d % 5 === 0 && (
                          <text
                            x={pt.x}
                            y={224}
                            textAnchor="middle"
                            fontSize="10"
                            fill="#475569"
                            fontFamily="JetBrains Mono, monospace"
                          >
                            {pt.d}%
                          </text>
                        )}
                        <circle cx={pt.x} cy={pt.yProfit} r="3.5" fill="#059669" stroke="#ffffff" strokeWidth="1.2" />
                        <circle cx={pt.x} cy={pt.yChurn} r="3.2" fill="#e11d48" stroke="#ffffff" strokeWidth="1.2" />
                      </g>
                    ))}

                    {uniformMarker && markerCoords && (
                      <g pointerEvents="none">
                        <line
                          x1={markerCoords.x}
                          x2={markerCoords.x}
                          y1={20}
                          y2={200}
                          stroke="#94a3b8"
                          strokeWidth="1"
                          strokeDasharray="3 3"
                        />
                        <text
                          x={markerCoords.x}
                          y={14}
                          textAnchor="middle"
                          fontSize="10"
                          fontWeight="700"
                          fill="#475569"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          +{uniformMarker.d.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%
                        </text>
                        <circle
                          cx={markerCoords.x}
                          cy={markerCoords.yProfit}
                          r="4.5"
                          fill="#059669"
                          stroke="#ffffff"
                          strokeWidth="1.5"
                        />
                        <circle
                          cx={markerCoords.x}
                          cy={markerCoords.yChurn}
                          r="4.5"
                          fill="#e11d48"
                          stroke="#ffffff"
                          strokeWidth="1.5"
                        />
                      </g>
                    )}
                  </svg>
                </div>

                <div className="chart-legend">
                  <span className="legend-item">
                    <span className="legend-swatch" style={{ background: '#059669' }} /> Lucro (eixo esquerdo)
                  </span>
                  <span className="legend-item">
                    <span className="legend-swatch" style={{ background: '#e11d48' }} /> Churn 12m (eixo direito)
                  </span>
                  {showBaseCurve && (
                    <span className="legend-item">
                      <span
                        className="legend-swatch"
                        style={{ background: 'transparent', border: '1.5px dashed #94a3b8', boxSizing: 'border-box' }}
                      />{' '}
                      Lucro base (premissas iniciais)
                    </span>
                  )}
                  <span className="legend-item">
                    <span className="legend-swatch" style={{ background: '#d97706' }} /> Teto agregado +3 pp
                  </span>
                </div>
              </section>
            </div>

            <section className="card">
              <header className="card-head">
                <div>
                  <h2>Parâmetros Econômicos e Sensibilidade</h2>
                  <p>Ajuste premissas de receita/custo ou a sensibilidade ao preço para testar robustez.</p>
                </div>
                <div className="btn-group">
                  {(Object.keys(ECON_PRESETS) as EconPresetKey[]).map((key) => (
                    <button
                      key={key}
                      type="button"
                      className={`btn ${econPreset === key ? 'is-active' : ''}`}
                      onClick={() => applyEconPreset(key)}
                    >
                      {ECON_PRESETS[key].label}
                    </button>
                  ))}
                </div>
              </header>

              <div className="econ-grid">
                <label className="econ-field">
                  <span className="range-top">
                    <span>Intercâmbio (TIC crédito)</span>
                  </span>
                  <div className="econ-input-box">
                    <input
                      type="number"
                      min={0}
                      max={4}
                      step={0.01}
                      value={econ.interchange}
                      onChange={(e) => setEcon((p) => ({ ...p, interchange: Number(e.target.value) }))}
                    />
                    <span className="econ-unit">% do TPV</span>
                  </div>
                </label>

                <label className="econ-field">
                  <span className="range-top">
                    <span>Margem líquida do rotativo</span>
                  </span>
                  <div className="econ-input-box">
                    <input
                      type="number"
                      min={0}
                      max={5}
                      step={0.05}
                      value={econ.revolvingMargin}
                      onChange={(e) => setEcon((p) => ({ ...p, revolvingMargin: Number(e.target.value) }))}
                    />
                    <span className="econ-unit">% a.m.</span>
                  </div>
                </label>

                <label className="econ-field">
                  <span className="range-top">
                    <span>Opex por cartão</span>
                  </span>
                  <div className="econ-input-box">
                    <input
                      type="number"
                      min={0}
                      max={600}
                      step={10}
                      value={econ.opexPerCard}
                      onChange={(e) => setEcon((p) => ({ ...p, opexPerCard: Number(e.target.value) }))}
                    />
                    <span className="econ-unit">R$/ano</span>
                  </div>
                </label>

                <label className="econ-field">
                  <span className="range-top">
                    <span>Custo de recompensas</span>
                  </span>
                  <div className="econ-input-box">
                    <input
                      type="number"
                      min={0}
                      max={200}
                      step={5}
                      value={econ.rewardsMultiplier}
                      onChange={(e) => setEcon((p) => ({ ...p, rewardsMultiplier: Number(e.target.value) }))}
                    />
                    <span className="econ-unit">% base</span>
                  </div>
                </label>

                <label className="econ-field">
                  <span className="range-top">
                    <span>Nível de anuidade</span>
                  </span>
                  <div className="econ-input-box">
                    <input
                      type="number"
                      min={50}
                      max={150}
                      step={5}
                      value={econ.feeLevel}
                      onChange={(e) => setEcon((p) => ({ ...p, feeLevel: Number(e.target.value) }))}
                    />
                    <span className="econ-unit">% base</span>
                  </div>
                </label>

                <div className="econ-field">
                  <div className="range-top">
                    <span>Sensibilidade ao preço</span>
                    <span className="range-val">{econ.priceSensitivity.toLocaleString('pt-BR', { minimumFractionDigits: 1 })}×</span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={2.0}
                    step={0.1}
                    value={econ.priceSensitivity}
                    aria-label="Sensibilidade ao preço"
                    className="quant-slider"
                    style={sliderTrackStyle(econ.priceSensitivity, 0.5, 2.0)}
                    onChange={(e) => setEcon((p) => ({ ...p, priceSensitivity: Number(e.target.value) }))}
                  />
                </div>
              </div>

              <div className="decomp-strip">
                <span className="decomp-chip">
                  <span className="badge badge-pos" style={{ padding: '2px 8px' }}>Intercâmbio</span>
                  <b>{formatBRLMillions(currentTotals.interchangeRev)}</b>
                </span>
                <span className="decomp-chip">
                  <span className="badge badge-mut" style={{ padding: '2px 8px' }}>Rotativo</span>
                  <b>{formatBRLMillions(currentTotals.interestRev)}</b>
                </span>
                <span className="decomp-chip">
                  <span className="badge badge-pos" style={{ padding: '2px 8px' }}>Anuidade</span>
                  <b>{formatBRLMillions(currentTotals.feeRev)}</b>
                </span>
                <span className="decomp-chip">
                  <span className="badge badge-warn" style={{ padding: '2px 8px' }}>Recompensas</span>
                  <b>-{formatBRLMillions(currentTotals.rewardsCost)}</b>
                </span>
                <span className="decomp-chip">
                  <span className="badge badge-rose" style={{ padding: '2px 8px' }}>Opex</span>
                  <b>-{formatBRLMillions(currentTotals.opexCost)}</b>
                </span>
              </div>
            </section>
          </>
        )}

        {activeTab === 'clv' && (
          <section className="card">
            <header className="card-head">
              <div>
                <h2>CLV de Longo Prazo (Cenário Intertemporal)</h2>
                <p>Capitaliza margem recorrente, cross-sell e taxa de desconto, subtraindo custo de reposição.</p>
              </div>
              <div className="btn-group">
                <button
                  type="button"
                  className={`btn ${clv.mode === 'policy' ? 'is-active' : ''}`}
                  onClick={() => setClv((p) => ({ ...p, mode: 'policy' }))}
                >
                  Retenção da política
                </button>
                <button
                  type="button"
                  className={`btn ${clv.mode === 'manual' ? 'is-active' : ''}`}
                  onClick={() => setClv((p) => ({ ...p, mode: 'manual' }))}
                >
                  Retenção manual
                </button>
              </div>
            </header>

            <div className="scenario-bar">
              <div>
                <span className="scenario-label">Cenários de robustez (CLV)</span>
                <p className="hint-text">
                  Conservador / Base / Otimista: desconto, cross-sell, reposição e stress de retenção — usado para
                  verificar se a política recomendada continua vencedora.
                </p>
              </div>
              <div className="btn-group">
                {(Object.keys(CLV_SCENARIOS) as ClvScenarioKey[]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    className={`btn ${isClvScenarioActive(key) ? 'is-active' : ''}`}
                    onClick={() => applyClvScenario(key)}
                  >
                    {CLV_SCENARIOS[key].label}
                  </button>
                ))}
              </div>
            </div>

            <div className="econ-grid">
              <div className="econ-field">
                <div className="range-top">
                  <span>Taxa de desconto</span>
                  <span className="range-val">{formatPct(clv.discountRate, 0)} a.a.</span>
                </div>
                <input
                  type="range"
                  min={6}
                  max={18}
                  step={1}
                  value={clv.discountRate}
                  className="quant-slider"
                  style={sliderTrackStyle(clv.discountRate, 6, 18)}
                  onChange={(e) => setClv((p) => ({ ...p, discountRate: Number(e.target.value) }))}
                />
              </div>

              <div className="econ-field">
                <div className="range-top">
                  <span>Margem de cross-sell</span>
                  <span className="range-val">{formatBRLUnit(clv.crossSellMargin)}/ano</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={120}
                  step={10}
                  value={clv.crossSellMargin}
                  className="quant-slider"
                  style={sliderTrackStyle(clv.crossSellMargin, 0, 120)}
                  onChange={(e) => setClv((p) => ({ ...p, crossSellMargin: Number(e.target.value) }))}
                />
              </div>

              <div className="econ-field">
                <div className="range-top">
                  <span>Custo de reposição</span>
                  <span className="range-val">{formatBRLUnit(clv.replacementCost)}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={300}
                  step={25}
                  value={clv.replacementCost}
                  className="quant-slider"
                  style={sliderTrackStyle(clv.replacementCost, 0, 300)}
                  onChange={(e) => setClv((p) => ({ ...p, replacementCost: Number(e.target.value) }))}
                />
              </div>

              <div className="econ-field">
                <div className="range-top">
                  <span>Horizonte de projeção</span>
                  <span className="range-val">{clv.horizonYears} anos</span>
                </div>
                <input
                  type="range"
                  min={3}
                  max={7}
                  step={1}
                  value={clv.horizonYears}
                  className="quant-slider"
                  style={sliderTrackStyle(clv.horizonYears, 3, 7)}
                  onChange={(e) => setClv((p) => ({ ...p, horizonYears: Number(e.target.value) }))}
                />
              </div>

              {clv.mode === 'manual' && (
                <div className="econ-field">
                  <div className="range-top">
                    <span>Retenção anual manual</span>
                    <span className="range-val">{formatPct(clv.manualRetention, 0)}</span>
                  </div>
                  <input
                    type="range"
                    min={60}
                    max={99}
                    step={1}
                    value={clv.manualRetention}
                    className="quant-slider"
                    style={sliderTrackStyle(clv.manualRetention, 60, 99)}
                    onChange={(e) => setClv((p) => ({ ...p, manualRetention: Number(e.target.value) }))}
                  />
                </div>
              )}
            </div>

            <div className="sticky-kpis-grid">
              <div className="mini-kpi is-accent">
                <span className="mini-kpi-label">CLV por cartão</span>
                <span className="mini-kpi-value">{formatBRLUnit(clvComparison.userClvCard)}</span>
                <span className="hint-text">Retenção {formatPct(clvComparison.effectiveRetention)}</span>
              </div>
              <div className="mini-kpi">
                <span className="mini-kpi-label">CLV total da carteira</span>
                <span className="mini-kpi-value">{formatBRLMillions(clvComparison.userTotalClv)}</span>
                <span className="hint-text">{formatInt(currentTotals.totalCards)} cartões</span>
              </div>
              <div className="mini-kpi">
                <span className="mini-kpi-label">Margem anual / cartão</span>
                <span className="mini-kpi-value">{formatBRLUnit(clvComparison.userAnnualMargin)}</span>
                <span className="hint-text">Lucro ÷ cartões</span>
              </div>
              <div className="mini-kpi">
                <span className="mini-kpi-label">Cartões retidos (12m)</span>
                <span className="mini-kpi-value">{formatInt(clvComparison.retainedCards)}</span>
                <span className="hint-text">de {formatInt(currentTotals.totalCards)} cartões</span>
              </div>
            </div>

            <div className="chart-box">
              <svg viewBox={`0 0 ${barW} ${barH}`} role="img" aria-label="CLV por cartão por política">
                {[0, 0.5, 1].map((frac) => {
                  const y = 204 - frac * 176;
                  const val = clvMax * frac;
                  return (
                    <g key={frac}>
                      <line x1={64} x2={624} y1={y} y2={y} stroke="#e2e8f0" strokeDasharray="3 3" />
                      <text
                        x={58}
                        y={y + 4}
                        textAnchor="end"
                        fontSize="10"
                        fill="#64748b"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {formatBRLUnit(val)}
                      </text>
                    </g>
                  );
                })}

                {clvComparison.items.map((item, idx) => {
                  const slotW = 552 / clvComparison.items.length;
                  const rectW = Math.min(48, slotW * 0.62);
                  const x = 68 + idx * slotW + (slotW - rectW) / 2;
                  const h = Math.max(2, (item.clvCard / clvMax) * 176);
                  const y = 204 - h;
                  const fill = item.isUser ? '#059669' : '#0f172a';
                  return (
                    <g key={item.label}>
                      <rect x={x} y={y} width={rectW} height={h} rx={4} fill={fill} opacity={item.isUser ? 1 : 0.88} />
                      <text
                        x={x + rectW / 2}
                        y={y - 6}
                        textAnchor="middle"
                        fontSize="10"
                        fontWeight="700"
                        fill={item.isUser ? '#059669' : '#0f172a'}
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {formatBRLUnit(item.clvCard)}
                      </text>
                      <text x={x + rectW / 2} y={224} textAnchor="middle" fontSize="10" fill="#334155">
                        {item.label}
                      </text>
                    </g>
                  );
                })}
              </svg>
              <section className="card">
                <header className="card-head">
                  <div>
                    <h2>Robustez do Ranking de CLV</h2>
                    <p>Vencedora entre as presets padrão em cada cenário e posição de “Sua política”.</p>
                  </div>
                  <span className={`badge ${clvScenarioComparison.stable ? 'badge-pos' : 'badge-rose'}`}>
                    {clvScenarioComparison.stable ? 'Ranking estável' : 'Ranking sensível'}
                  </span>
                </header>
                <div className="table-scroll">
                  <table className="quant-table">
                    <thead>
                      <tr>
                        <th>Cenário</th>
                        <th>Vencedora</th>
                        <th>CLV por cartão</th>
                        <th>Sua política (posição)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {clvScenarioComparison.rows.map((row) => (
                        <tr key={row.key}>
                          <td className="align-left">{row.label}</td>
                          <td className="tabular-nums">{row.winnerLabel}</td>
                          <td className="tabular-nums">{formatBRLUnit(row.winnerClv)}</td>
                          <td className="tabular-nums">#{row.userRank}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          </section>
        )}

        {activeTab === 'evidence' && (
          <>
            <div className="grid-2">
              <section className="card">
                <header className="card-head">
                  <div>
                    <h2>Elasticidade por Perfil de Uso</h2>
                    <p>Arco 0 → 20% e parâmetro γ verdadeiro por +10 pp de reajuste.</p>
                  </div>
                </header>
                <div className="table-scroll">
                  <table className="quant-table">
                    <thead>
                      <tr>
                        <th>Perfil</th>
                        <th>Churn base</th>
                        <th>Churn +20%</th>
                        <th>Elasticidade</th>
                        <th>γ / 10 pp</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.elasticity.map((row) => (
                        <tr key={row.profile}>
                          <td className="align-left">{row.profile}</td>
                          <td>{formatPct(row.churn_base * 100)}</td>
                          <td>{formatPct(row.churn_20 * 100)}</td>
                          <td>{row.elasticity.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                          <td>{row.gamma_true.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="card">
                <header className="card-head">
                  <div>
                    <h2>Causalidade × Observacional</h2>
                    <p>Como viés de seleção distorce a leitura ingênua frente ao piloto randomizado.</p>
                  </div>
                </header>
                <div className="grid-2">
                  <div className="econ-field">
                    <span className="hint-text">Observacional ingênuo</span>
                    <b className="tabular-nums" style={{ fontSize: 22, color: 'var(--accent-rose)' }}>
                      {data.causal_vs_obs.naive_coef.toLocaleString('pt-BR', { minimumFractionDigits: 3 })}
                    </b>
                  </div>
                  <div className="econ-field">
                    <span className="hint-text">Piloto randomizado</span>
                    <b className="tabular-nums" style={{ fontSize: 22, color: 'var(--accent-emerald)' }}>
                      {data.causal_vs_obs.rct_coef.toLocaleString('pt-BR', { minimumFractionDigits: 3 })}
                    </b>
                  </div>
                </div>
              </section>
            </div>

            <div className="grid-2">
              <section className="card">
                <header className="card-head">
                  <div>
                    <h2>Churn por Braço do Piloto (IC 95%)</h2>
                    <p>Amostragem de cartões por braço de reajuste sintético.</p>
                  </div>
                </header>
                <div className="table-scroll">
                  <table className="quant-table">
                    <thead>
                      <tr>
                        <th>Braço</th>
                        <th>N cartões</th>
                        <th>Churn</th>
                        <th>IC 95%</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.arm_churn.map((arm) => (
                        <tr key={arm.arm}>
                          <td className="align-left">{arm.arm}</td>
                          <td>{formatInt(arm.n)}</td>
                          <td>{formatPct(arm.churn * 100)}</td>
                          <td>
                            {formatPct(arm.ci_low * 100)} – {formatPct(arm.ci_high * 100)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="card">
                <header className="card-head">
                  <div>
                    <h2>Recuperação do γ Verdadeiro</h2>
                    <p>Validação interna de recuperação paramétrica por segmento.</p>
                  </div>
                </header>
                <div className="table-scroll">
                  <table className="quant-table">
                    <thead>
                      <tr>
                        <th>Segmento</th>
                        <th>γ real</th>
                        <th>γ est.</th>
                        <th>IC 95%</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.gamma_recovery.map((g) => (
                        <tr key={g.segment}>
                          <td className="align-left">{g.segment}</td>
                          <td>{g.gamma_true.toFixed(2).replace('.', ',')}</td>
                          <td>{g.gamma_est.toFixed(2).replace('.', ',')}</td>
                          <td>
                            {g.ci_low.toFixed(2).replace('.', ',')} – {g.ci_high.toFixed(2).replace('.', ',')}
                          </td>
                          <td>
                            <span className={`badge ${g.ok ? 'badge-pos' : 'badge-rose'}`}>
                              {g.ok ? 'OK' : 'Falha'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>

            <div className="grid-2">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <section className="card">
                <header className="card-head">
                  <div>
                    <h2>Lucro por Política (Bootstrap, IC 95%)</h2>
                    <p>Reamostragem no nível do cliente. A média bootstrap pode diferir do ponto estimado do simulador.</p>
                  </div>
                </header>
                <div className="table-scroll">
                  <table className="quant-table">
                    <thead>
                      <tr>
                        <th>Política</th>
                        <th>Lucro</th>
                        <th>IC 95%</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.policy_ci.map((row) => (
                        <tr key={row.policy}>
                          <td className="align-left">{row.policy}</td>
                          <td>{formatBRLMillions(row.profit_m * 1_000_000)}</td>
                          <td>
                            {formatBRLMillions(row.ci_low_m * 1_000_000)} –{' '}
                            {formatBRLMillions(row.ci_high_m * 1_000_000)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="card">
                <header className="card-head">
                  <div>
                    <h2>Uplift & Série Mensal</h2>
                    <p>Efeito individual (in-sample) e base temporal de engenharia de features.</p>
                  </div>
                </header>
                <p className="hint-text">
                  Série mensal: <b>{formatInt(data.monthly_panel_summary.cards)}</b> cartões ×{' '}
                  <b>{data.monthly_panel_summary.months}</b> meses ({formatInt(data.monthly_panel_summary.rows)}{' '}
                  linhas); AUC exploratória{' '}
                  {data.monthly_panel_summary.auc.toLocaleString('pt-BR', { minimumFractionDigits: 3 })}.
                </p>
                <p className="hint-text" style={{ marginTop: 8 }}>
                  Uplift em <b>{formatInt(data.uplift_summary.clients)}</b> clientes: efeito médio{' '}
                  <b>{data.uplift_summary.mean_effect.toLocaleString('pt-BR', { minimumFractionDigits: 4 })}</b>{' '}
                  (p10 {data.uplift_summary.p10.toLocaleString('pt-BR', { minimumFractionDigits: 4 })} · p90{' '}
                  {data.uplift_summary.p90.toLocaleString('pt-BR', { minimumFractionDigits: 4 })}).
                </p>
                <p className="hint-text" style={{ marginTop: 8 }}>
                  <span className="badge badge-warn" style={{ padding: '2px 8px' }}>Exploratório — in-sample</span>{' '}
                  Limitação: não há split/AUUC/Qini de validação fora da amostra. Trate como indício, não como ganho
                  causal.
                </p>
              </section>
              </div>

              <section className="card">
                <header className="card-head">
                  <div>
                    <h2>Piloto Estendido (40–50%)</h2>
                    <p>
                      Braços fora do suporte principal. Extrapolação da função do gerador: use para explorar
                      cenários, não como evidência. Role a tabela para ver todos os braços.
                    </p>
                  </div>
                </header>
                <div className="table-scroll" style={{ maxHeight: 380, overflowY: 'auto' }}>
                  <table className="quant-table">
                    <thead>
                      <tr>
                        <th>Segmento</th>
                        <th>Braço</th>
                        <th>N cartões</th>
                        <th>Churn</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.extended_pilot.map((row) => (
                        <tr key={`${row.segment}-${row.arm}`}>
                          <td className="align-left">{row.segment}</td>
                          <td>{row.arm}</td>
                          <td>{formatInt(row.n)}</td>
                          <td>{formatPct(row.churn * 100)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          </>
        )}

        {activeTab === 'sources' && (
          <section className="card">
            <header className="card-head">
              <div>
                <h2>Parâmetros e Fontes</h2>
                <p>Separação explícita entre fonte pública, benchmark de mercado e hipótese do modelo.</p>
              </div>
            </header>

            <div className="table-scroll">
              <table className="quant-table">
                <thead>
                  <tr>
                    <th>Parâmetro</th>
                    <th className="align-left">Valor usado</th>
                    <th className="align-left">Fonte</th>
                    <th>Natureza</th>
                  </tr>
                </thead>
                <tbody>
                  {data.sources.map((s) => (
                    <tr key={s.param}>
                      <td className="align-left">{s.param}</td>
                      <td className="align-left">{s.value}</td>
                      <td className="align-left">{s.source}</td>
                      <td>
                        <span
                          className={`badge ${
                            s.nature === 'fonte'
                              ? 'badge-pos'
                              : s.nature === 'hipótese'
                                ? 'badge-warn'
                                : 'badge-mut'
                          }`}
                        >
                          {s.nature}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        <footer className="site-footer">
          <div>
            <b>Limites:</b> Base 100% sintética; intervalos bootstrap não cobrem incerteza de especificação nem validade
            externa; reajustes acima de 30% extrapolam o suporte do piloto.
          </div>
          <div>
            <a href="/manual">Manual completo</a> · <a href="https://github.com/Motonaga-san/modelagem-pricing-cartao" target="_blank" rel="noreferrer">Repositório</a> · Dados: <code>public/lab_data.json</code>
          </div>
        </footer>
      </main>
    </>
  );
}



