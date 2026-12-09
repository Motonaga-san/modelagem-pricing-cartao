"use client";

import { useMemo } from "react";
import type { LabDataset } from "@/lib/labDataset";
import {
  brl0 as formatBRLUnit,
  int as formatInt,
  mi as formatBRLMillions,
  pctValue as formatPct,
} from "@/lib/format";
import {
  CLV_SCENARIOS,
  computeClvPerCard,
  effectiveClvRetention,
  evaluatePolicyTotals,
  type ClvParams,
  type ClvScenarioKey,
  type EconParams,
  type PolicyEvaluation,
} from "@/lib/pricingModel";
import { POLICY_PRESET_LABELS, PRESET_KEYS, sliderTrackStyle } from "./shared";

export function ClvTab({
  data,
  econ,
  currentTotals,
  clv,
  onClvChange,
}: {
  data: LabDataset;
  econ: EconParams;
  currentTotals: PolicyEvaluation;
  clv: ClvParams;
  onClvChange: (update: ClvParams | ((prev: ClvParams) => ClvParams)) => void;
}) {
  const clvComparison = useMemo(() => {
    const items = PRESET_KEYS.map((k) => {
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
      label: "Sua política",
      clvCard: userClvCard,
      retentionPct: (1 - currentTotals.churn) * 100,
      annualMargin: currentTotals.profit / (currentTotals.totalCards || 1),
      isUser: true,
    });

    return {
      items,
      userClvCard,
      userTotalClv: userClvCard * currentTotals.totalCards,
      userAnnualMargin: currentTotals.profit / (currentTotals.totalCards || 1),
      retainedCards: currentTotals.retained,
      effectiveRetention: effectiveClvRetention(1 - currentTotals.churn, clv) * 100,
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
      winnerLabel: rows[0]?.winnerLabel ?? "—",
    };
  }, [data.cells, econ, currentTotals]);

  function applyClvScenario(key: ClvScenarioKey) {
    onClvChange(CLV_SCENARIOS[key].params);
  }

  function isClvScenarioActive(key: ClvScenarioKey): boolean {
    return (Object.keys(CLV_SCENARIOS[key].params) as Array<keyof ClvParams>).every(
      (prop) => clv[prop] === CLV_SCENARIOS[key].params[prop]
    );
  }

  const barW = 600;
  const barH = 230;
  const clvMax = Math.max(2200, ...clvComparison.items.map((i) => i.clvCard)) * 1.1;

  return (
    <section className="card">
      <header className="card-head">
        <div>
          <h2>Valor do Cliente no Longo Prazo (CLV)</h2>
          <p>
            Projete o valor econômico da carteira ao longo do tempo, considerando margens recorrentes, oportunidades de
            vendas adicionais (cross-sell), custo de capital e despesas de aquisição e reposição de clientes. Avalie
            como as estratégias de precificação influenciam a geração de valor sustentável no longo prazo.
          </p>
        </div>
        <div className="btn-group">
          <button
            type="button"
            className={`btn ${clv.mode === "policy" ? "is-active" : ""}`}
            onClick={() => onClvChange((p) => ({ ...p, mode: "policy" }))}
          >
            Retenção da política
          </button>
          <button
            type="button"
            className={`btn ${clv.mode === "manual" ? "is-active" : ""}`}
            onClick={() => onClvChange((p) => ({ ...p, mode: "manual" }))}
          >
            Retenção manual
          </button>
        </div>
      </header>

      <div className="scenario-bar">
        <div>
          <span className="scenario-label">Análise de Cenários e Sustentabilidade dos Resultados</span>
          <p className="hint-text">
            Compare cenários conservador, base e otimista, considerando diferentes premissas de custo de capital,
            oportunidades de cross-sell, reposição de clientes e retenção. Avalie se a estratégia de precificação
            mantém sua atratividade e geração de valor mesmo diante de condições econômicas e comportamentais menos
            favoráveis.
          </p>
        </div>
        <div className="btn-group">
          {(Object.keys(CLV_SCENARIOS) as ClvScenarioKey[]).map((key) => (
            <button
              key={key}
              type="button"
              className={`btn ${isClvScenarioActive(key) ? "is-active" : ""}`}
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
            aria-label="Taxa de desconto anual"
            className="quant-slider"
            style={sliderTrackStyle(clv.discountRate, 6, 18)}
            onChange={(e) => onClvChange((p) => ({ ...p, discountRate: Number(e.target.value) }))}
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
            aria-label="Margem de cross-sell anual"
            className="quant-slider"
            style={sliderTrackStyle(clv.crossSellMargin, 0, 120)}
            onChange={(e) => onClvChange((p) => ({ ...p, crossSellMargin: Number(e.target.value) }))}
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
            aria-label="Custo de reposição"
            className="quant-slider"
            style={sliderTrackStyle(clv.replacementCost, 0, 300)}
            onChange={(e) => onClvChange((p) => ({ ...p, replacementCost: Number(e.target.value) }))}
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
            aria-label="Horizonte de projeção em anos"
            className="quant-slider"
            style={sliderTrackStyle(clv.horizonYears, 3, 7)}
            onChange={(e) => onClvChange((p) => ({ ...p, horizonYears: Number(e.target.value) }))}
          />
        </div>

        {clv.mode === "manual" && (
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
              aria-label="Retenção anual manual"
              className="quant-slider"
              style={sliderTrackStyle(clv.manualRetention, 60, 99)}
              onChange={(e) => onClvChange((p) => ({ ...p, manualRetention: Number(e.target.value) }))}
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
          <span className="hint-text">Margem ÷ cartões</span>
        </div>
        <div className="mini-kpi">
          <span className="mini-kpi-label">Cartões retidos (12m)</span>
          <span className="mini-kpi-value">{formatInt(clvComparison.retainedCards)}</span>
          <span className="hint-text">de {formatInt(currentTotals.totalCards)} cartões</span>
        </div>
      </div>

      <div className="grid-2">
        <section className="card">
          <header className="card-head">
            <div>
              <h2>CLV por Cartão por Política (12m)</h2>
              <p>Comparação de CLV por cartão entre as presets de política e “Sua política”.</p>
            </div>
          </header>
          <div className="chart-box">
            <svg viewBox={`0 0 ${barW} ${barH}`} role="img" aria-label="CLV por cartão por política">
              {[0, 0.5, 1].map((frac) => {
                const y = 184 - frac * 160;
                const val = clvMax * frac;
                return (
                  <g key={frac}>
                    <line x1={58} x2={560} y1={y} y2={y} stroke="#e2e8f0" strokeDasharray="3 3" />
                    <text
                      x={52}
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
                const n = clvComparison.items.length;
                const slotW = 502 / n;
                const rectW = Math.min(44, slotW * 0.62);
                const x = 58 + idx * slotW + (slotW - rectW) / 2;
                const h = Math.max(2, (item.clvCard / clvMax) * 160);
                const y = 184 - h;
                const fill = item.isUser ? "#cc092f" : "#9a9da1";
                return (
                  <g key={item.label}>
                    <rect x={x} y={y} width={rectW} height={h} rx={4} fill={fill} opacity={item.isUser ? 1 : 0.88} />
                    <text
                      x={x + rectW / 2}
                      y={y - 6}
                      textAnchor="middle"
                      fontSize="11"
                      fontWeight="700"
                      fill={item.isUser ? "#cc092f" : "#252525"}
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {formatBRLUnit(item.clvCard)}
                    </text>
                    <text x={x + rectW / 2} y={204} textAnchor="middle" fontSize="10.5" fill="#334155" fontWeight="600">
                      {item.label}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </section>

        <section className="card">
          <header className="card-head">
            <div>
              <h2>Robustez do Ranking de CLV</h2>
              <p>Vencedora entre as presets padrão em cada cenário e posição de “Sua política”.</p>
            </div>
            <span className={`badge ${clvScenarioComparison.stable ? "badge-pos" : "badge-rose"}`}>
              {clvScenarioComparison.stable ? "Ranking estável" : "Ranking sensível"}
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
  );
}
