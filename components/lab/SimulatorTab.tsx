"use client";

import { useMemo, useState } from "react";
import type { LabDataset } from "@/lib/labDataset";
import { int as formatInt, mi as formatBRLMillions, pctValue as formatPct } from "@/lib/format";
import {
  evaluateCell,
  evaluatePolicyTotals,
  guardrailReport,
  type CategoryName,
  type EconParams,
  type PolicyEvaluation,
  type PresetKey,
  type SegmentName,
} from "@/lib/pricingModel";
import {
  CATEGORIES,
  ECON_PRESETS,
  POLICY_PRESET_LABELS,
  PRESET_KEYS,
  SEGMENTS,
  cellHeatBg,
  sliderTrackStyle,
  type EconPresetKey,
  type EconPresetSelection,
  type PresetSelection,
} from "./shared";

export interface SimulatorTabProps {
  data: LabDataset;
  econ: EconParams;
  dMap: Record<string, number>;
  activePreset: PresetSelection;
  econPreset: EconPresetSelection;
  globalSlider: number;
  isEconModifiedFromBase: boolean;
  currentTotals: PolicyEvaluation;
  baselineTotals: PolicyEvaluation;
  onApplyPreset: (preset: PresetKey) => void;
  onGlobalUniform: (d: number) => void;
  onUpdateCellD: (seg: SegmentName, cat: CategoryName, d: number) => void;
  onApplyEconPreset: (key: EconPresetKey) => void;
  onUpdateEcon: (patch: Partial<EconParams>) => void;
}

export function SimulatorTab({
  data,
  econ,
  dMap,
  activePreset,
  econPreset,
  globalSlider,
  isEconModifiedFromBase,
  currentTotals,
  baselineTotals,
  onApplyPreset,
  onGlobalUniform,
  onUpdateCellD,
  onApplyEconPreset,
  onUpdateEcon,
}: SimulatorTabProps) {
  const [hoveredBar, setHoveredBar] = useState<{ label: string; profitM: number; churnPct: number } | null>(null);
  const [hoveredCurve, setHoveredCurve] = useState<{ d: number; profitM: number; churnPct: number } | null>(null);
  const [copyState, setCopyState] = useState<"idle" | "ok" | "error">("idle");

  async function copyScenario() {
    const payload = {
      kind: "pricing-scenario",
      generated_at: new Date().toISOString(),
      policy: dMap,
      econ,
      summary: {
        margin_12m: currentTotals.profit,
        revenue: currentTotals.revenue,
        tpv_retained: currentTotals.tpvRetained,
        churn: currentTotals.churn,
      },
    };
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      setCopyState("ok");
    } catch {
      setCopyState("error");
    }
    window.setTimeout(() => setCopyState("idle"), 2200);
  }

  const guardrail = useMemo(() => guardrailReport(data.cells, dMap, econ), [data.cells, dMap, econ]);

  const segmentRows = useMemo(() => {
    return SEGMENTS.map((seg) => {
      const segCells = data.cells.filter((c) => c.segment === seg);
      let cards = 0;
      let baseProfit = 0;
      let polProfit = 0;
      let retained = 0;

      const byCat: Record<CategoryName, number> = { Gold: 0, Platinum: 0, Black: 0 };
      for (const cat of CATEGORIES) {
        byCat[cat] = dMap[`${seg}__${cat}`] ?? 0;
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
    const bars = PRESET_KEYS.map((k) => {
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
      key: "none",
      label: "Sua política",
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
      pts.push({ d, profitM: tot.profit / 1_000_000, churnPct: tot.churn * 100 });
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

  const showBaseCurve = isEconModifiedFromBase || Math.abs(econ.priceSensitivity - 1) > 0.001;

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

  const barW = 640;
  const barH = 250;
  const maxBarVal = Math.max(26.5, ...policyComparisonBars.map((b) => b.profitM)) * 1.08;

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

  const profitPolyline = curveCoords.map((c) => `${c.x},${c.yProfit}`).join(" ");
  const churnPolyline = curveCoords.map((c) => `${c.x},${c.yChurn}`).join(" ");
  const baseProfitPolyline = baseCurveCoords.map((c) => `${c.x},${c.yProfit}`).join(" ");
  const profitAreaPath =
    curveCoords.length > 0
      ? `M ${curveCoords[0].x},200 L ${curveCoords.map((c) => `${c.x},${c.yProfit}`).join(" L ")} L ${
          curveCoords[curveCoords.length - 1].x
        },200 Z`
      : "";

  return (
    <>
      <section className="card">
        <header className="card-head">
          <div>
            <h2>Estratégia de Reajuste da Anuidade</h2>
            <p>
              Defina os percentuais de reajuste por perfil de cliente e categoria de cartão. Explore cenários de 0% a
              30% e acompanhe, em tempo real, os impactos sobre receita, retenção e rentabilidade da carteira. Curvas
              estimadas nos braços 0/10/20/30% com interpolação linear; 5/15/25% não são pontos observados.
            </p>
          </div>
          <div className="btn-group">
            {(Object.keys(POLICY_PRESET_LABELS) as PresetKey[]).map((key) => (
              <button
                key={key}
                type="button"
                className={`btn ${activePreset === key ? "is-active" : ""}`}
                onClick={() => onApplyPreset(key)}
              >
                {POLICY_PRESET_LABELS[key]}
              </button>
            ))}
            <button type="button" className="btn" onClick={copyScenario} aria-live="polite">
              {copyState === "ok" ? "Cenário copiado" : copyState === "error" ? "Falha ao copiar" : "Copiar cenário"}
            </button>
          </div>
        </header>

        {isEconModifiedFromBase && (activePreset === "seg_opt" || activePreset === "seg_guardrail") && (
          <div className="callout-banner" style={{ background: "#fffbeb", borderColor: "#fde68a", color: "#92400e" }}>
            <span>
              <b>Atenção:</b> Os presets otimizados foram calculados sob a economia base. Reaplique ou ajuste célula a
              célula para refletir as premissas econômicas atuais.
            </span>
          </div>
        )}

        <div className="callout-banner">
          <div>
            <b>Nota metodológica:</b> As 12 células combinam 4 perfis de comportamento de uso (<b>Viajante</b>: alta
            movimentação e TPV; <b>Revolver</b>: saldo rotativo e juros; <b>Baixo uso</b>: baixa atividade e risco de
            churn; <b>Transacionador</b>: uso regular de compras) com 3 categorias de cartão e anuidades base (
            <b>Gold</b>: R$ 300; <b>Platinum</b>: R$ 600; <b>Black</b>: R$ 1.200). Cada slider define o percentual de
            reajuste (0% a 30%) aplicado à anuidade base da célula correspondente.
          </div>
        </div>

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
            onChange={(e) => onGlobalUniform(Number(e.target.value))}
          />
        </div>

        <div className="table-scroll">
          <table className="quant-table">
            <thead>
              <tr>
                <th>Segmento</th>
                <th>Cartões</th>
                <th>Gold</th>
                <th>Platinum</th>
                <th>Black</th>
                <th>Churn</th>
                <th>Δ Margem</th>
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
                      <td key={cat} style={{ padding: "6px 8px" }}>
                        <div
                          className="cell-heatmap"
                          style={{ backgroundColor: cellHeatBg(dVal), border: "1px solid #e2e8f0" }}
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
                            onChange={(e) => onUpdateCellD(row.seg, cat, Number(e.target.value))}
                          />
                        </div>
                      </td>
                    );
                  })}
                  <td>{formatPct(row.churn * 100)}</td>
                  <td>
                    <span
                      className={`delta-pill ${
                        row.deltaProfit > 5000 ? "delta-pos" : row.deltaProfit < -5000 ? "delta-neg" : "delta-neutral"
                      }`}
                    >
                      {row.deltaProfit >= 0 ? "+" : ""}
                      {(row.deltaProfit / 1_000_000).toLocaleString("pt-BR", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}{" "}
                      mi
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="guardrail-panel">
          <span className={`badge ${guardrail.breaches.length ? "badge-rose" : "badge-pos"}`}>
            Guardrail por célula (≤ +3 pp):{" "}
            {guardrail.breaches.length === 0
              ? "sem violações"
              : `${guardrail.breaches.length} de ${guardrail.byCell.length} acima`}
          </span>
          <span className={`badge ${guardrail.aggregateBreached ? "badge-rose" : "badge-pos"}`}>
            Guardrail agregado (≤ +3 pp): {guardrail.aggregateDeltaPp >= 0 ? "+" : ""}
            {guardrail.aggregateDeltaPp.toFixed(2)} pp · máx célula {guardrail.maxCellDeltaPp.toFixed(2)} pp
          </span>
        </div>
      </section>

      <div className="grid-2">
        <section className="card">
          <header className="card-head">
            <div>
              <h2>Margem de Contribuição por Política (12m)</h2>
              <p>Comparação em R$ milhões com churn 12m estimado na base de cada barra.</p>
            </div>
          </header>

          <div className="chart-box">
            {hoveredBar && (
              <div className="chart-tooltip">
                <div className="chart-tooltip-title">{hoveredBar.label}</div>
                <div className="chart-tooltip-row">
                  <span>Margem 12m:</span>
                  <b>
                    R${" "}
                    {hoveredBar.profitM.toLocaleString("pt-BR", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}{" "}
                    mi
                  </b>
                </div>
                <div className="chart-tooltip-row">
                  <span>Churn est.:</span>
                  <b>{formatPct(hoveredBar.churnPct)}</b>
                </div>
              </div>
            )}

            <svg viewBox={`0 0 ${barW} ${barH}`} role="img" aria-label="Margem de contribuição por política">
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
                      {tickVal.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mi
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
                const fill = bar.isUser ? "#cc092f" : "#9a9da1";

                return (
                  <g
                    key={bar.label}
                    onMouseEnter={() =>
                      setHoveredBar({ label: bar.label, profitM: bar.profitM, churnPct: bar.churnPct })
                    }
                    onMouseLeave={() => setHoveredBar(null)}
                    style={{ cursor: "pointer" }}
                  >
                    <rect x={x} y={y} width={rectW} height={h} rx={4} fill={fill} opacity={bar.isUser ? 1 : 0.88} />
                    <text
                      x={x + rectW / 2}
                      y={y - 6}
                      textAnchor="middle"
                      fontSize="13"
                      fontWeight="700"
                      fill={bar.isUser ? "#cc092f" : "#252525"}
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {bar.profitM.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </text>
                    <text x={x + rectW / 2} y={220} textAnchor="middle" fontSize="12" fill="#334155" fontWeight="600">
                      {bar.label}
                    </text>
                    <text
                      x={x + rectW / 2}
                      y={234}
                      textAnchor="middle"
                      fontSize="11"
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
              <span className="legend-swatch" style={{ background: "#9a9da1" }} /> Presets de referência
            </span>
            <span className="legend-item">
              <span className="legend-swatch" style={{ background: "#cc092f" }} /> Sua política simulada
            </span>
          </div>
        </section>

        <section className="card">
          <header className="card-head">
            <div>
              <h2>Impacto do Reajuste na Rentabilidade e Retenção</h2>
              <p>
                Compare diferentes níveis de reajuste uniforme da anuidade, de 0% a 30%, e avalie seus efeitos sobre a
                rentabilidade e a retenção de clientes. A linha de referência indica a margem da carteira no cenário
                atual, permitindo comparar os ganhos potenciais de cada estratégia.
              </p>
            </div>
          </header>

          {uniformMarker ? (
            <p className="hint-text curve-status">
              Cenário atual: <b style={{ color: "#059669" }}>{formatBRLMillions(uniformMarker.profitM * 1_000_000)}</b>{" "}
              · churn <b style={{ color: "#e11d48" }}>{formatPct(uniformMarker.churnPct)}</b>
            </p>
          ) : (
            <p className="hint-text curve-status">
              Política atual não é uniforme — a curva mostra o cenário uniforme e não responde aos sliders da matriz.
            </p>
          )}

          <div className="chart-box">
            {hoveredCurve && (
              <div className="chart-tooltip">
                <div className="chart-tooltip-title">Reajuste uniforme: +{hoveredCurve.d}%</div>
                <div className="chart-tooltip-row">
                  <span>Margem:</span>
                  <b>
                    R${" "}
                    {hoveredCurve.profitM.toLocaleString("pt-BR", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}{" "}
                    mi
                  </b>
                </div>
                <div className="chart-tooltip-row">
                  <span>Churn 12m:</span>
                  <b>{formatPct(hoveredCurve.churnPct)}</b>
                </div>
              </div>
            )}

            <svg viewBox={`0 0 ${cvW} ${cvH}`} role="img" aria-label="Curva de margem e churn por reajuste uniforme">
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
                      fontSize="12.5"
                      fill="#059669"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {pTick.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mi
                    </text>
                    <text
                      x={586}
                      y={y + 3.5}
                      textAnchor="start"
                      fontSize="12.5"
                      fill="#e11d48"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {Math.round(cTick)}%
                    </text>
                  </g>
                );
              })}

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
                      <text x={578} y={yGuard - 4} textAnchor="end" fontSize="12" fontWeight="600" fill="#d97706">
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
                  style={{ cursor: "pointer" }}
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
                    +{uniformMarker.d.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%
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
              <span className="legend-swatch" style={{ background: "#059669" }} /> Margem (eixo esquerdo)
            </span>
            <span className="legend-item">
              <span className="legend-swatch" style={{ background: "#e11d48" }} /> Churn 12m (eixo direito)
            </span>
            {showBaseCurve && (
              <span className="legend-item">
                <span
                  className="legend-swatch"
                  style={{ background: "transparent", border: "1.5px dashed #94a3b8", boxSizing: "border-box" }}
                />{" "}
                Margem base (premissas iniciais)
              </span>
            )}
            <span className="legend-item">
              <span className="legend-swatch" style={{ background: "#d97706" }} /> Teto agregado +3 pp
            </span>
          </div>
        </section>
      </div>

      <section className="card">
        <header className="card-head">
          <div>
            <h2>Premissas Econômicas e Cenários de Sensibilidade</h2>
            <p>
              Ajuste as premissas de receitas, custos e comportamento dos clientes para avaliar diferentes cenários
              econômicos e seus impactos sobre a rentabilidade da carteira. Teste a robustez dos resultados diante de
              mudanças nas condições de mercado.
            </p>
          </div>
          <div className="btn-group">
            {(Object.keys(ECON_PRESETS) as EconPresetKey[]).map((key) => (
              <button
                key={key}
                type="button"
                className={`btn ${econPreset === key ? "is-active" : ""}`}
                onClick={() => onApplyEconPreset(key)}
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
                onChange={(e) => onUpdateEcon({ interchange: Number(e.target.value) })}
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
                onChange={(e) => onUpdateEcon({ revolvingMargin: Number(e.target.value) })}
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
                onChange={(e) => onUpdateEcon({ opexPerCard: Number(e.target.value) })}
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
                onChange={(e) => onUpdateEcon({ rewardsMultiplier: Number(e.target.value) })}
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
                onChange={(e) => onUpdateEcon({ feeLevel: Number(e.target.value) })}
              />
              <span className="econ-unit">% base</span>
            </div>
          </label>

          <div className="econ-field">
            <div className="range-top">
              <span>Sensibilidade ao preço</span>
              <span className="range-val">
                {econ.priceSensitivity.toLocaleString("pt-BR", { minimumFractionDigits: 1 })}×
              </span>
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
              onChange={(e) => onUpdateEcon({ priceSensitivity: Number(e.target.value) })}
            />
          </div>
        </div>

        <div className="decomp-strip">
          <span className="decomp-chip">
            <span className="badge badge-pos" style={{ padding: "2px 8px" }}>
              Intercâmbio
            </span>
            <b>{formatBRLMillions(currentTotals.interchangeRev)}</b>
          </span>
          <span className="decomp-chip">
            <span className="badge badge-mut" style={{ padding: "2px 8px" }}>
              Rotativo
            </span>
            <b>{formatBRLMillions(currentTotals.interestRev)}</b>
          </span>
          <span className="decomp-chip">
            <span className="badge badge-pos" style={{ padding: "2px 8px" }}>
              Anuidade
            </span>
            <b>{formatBRLMillions(currentTotals.feeRev)}</b>
          </span>
          <span className="decomp-chip">
            <span className="badge badge-warn" style={{ padding: "2px 8px" }}>
              Recompensas
            </span>
            <b>-{formatBRLMillions(currentTotals.rewardsCost)}</b>
          </span>
          <span className="decomp-chip">
            <span className="badge badge-rose" style={{ padding: "2px 8px" }}>
              Opex
            </span>
            <b>-{formatBRLMillions(currentTotals.opexCost)}</b>
          </span>
        </div>
      </section>
    </>
  );
}
