import type { PolicyEvaluation } from "@/lib/pricingModel";
import { mi as formatBRLMillions, pctValue as formatPct } from "@/lib/format";

export function KpiBar({
  currentTotals,
  baselineTotals,
}: {
  currentTotals: PolicyEvaluation;
  baselineTotals: PolicyEvaluation;
}) {
  const deltaProfitM = (currentTotals.profit - baselineTotals.profit) / 1_000_000;
  const deltaRevenueM = (currentTotals.revenue - baselineTotals.revenue) / 1_000_000;
  const deltaTpvM = (currentTotals.tpvRetained - baselineTotals.tpvRetained) / 1_000_000;
  const deltaChurnPp = (currentTotals.churn - baselineTotals.churn) * 100;

  return (
    <div className="sticky-kpi-bar" role="region" aria-label="Indicadores principais em tempo real">
      <div className="sticky-kpi-inner">
        <div className="sticky-kpis-grid">
          <div className="mini-kpi is-accent">
            <span className="mini-kpi-label">Margem de contribuição (12m)</span>
            <div className="mini-kpi-main">
              <span className="mini-kpi-value">{formatBRLMillions(currentTotals.profit)}</span>
              <span
                className={`delta-pill ${
                  deltaProfitM > 0.005 ? "delta-pos" : deltaProfitM < -0.005 ? "delta-neg" : "delta-neutral"
                }`}
              >
                {deltaProfitM >= 0 ? "+" : ""}
                {deltaProfitM.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} mi
              </span>
            </div>
          </div>

          <div className="mini-kpi">
            <span className="mini-kpi-label">Receita esperada</span>
            <div className="mini-kpi-main">
              <span className="mini-kpi-value">{formatBRLMillions(currentTotals.revenue)}</span>
              <span
                className={`delta-pill ${
                  deltaRevenueM > 0.005 ? "delta-pos" : deltaRevenueM < -0.005 ? "delta-neg" : "delta-neutral"
                }`}
              >
                {deltaRevenueM >= 0 ? "+" : ""}
                {deltaRevenueM.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} mi
              </span>
            </div>
          </div>

          <div className="mini-kpi">
            <span className="mini-kpi-label">TPV retido</span>
            <div className="mini-kpi-main">
              <span className="mini-kpi-value">{formatBRLMillions(currentTotals.tpvRetained)}</span>
              <span
                className={`delta-pill ${
                  deltaTpvM > 0.005 ? "delta-pos" : deltaTpvM < -0.005 ? "delta-neg" : "delta-neutral"
                }`}
              >
                {deltaTpvM >= 0 ? "+" : ""}
                {deltaTpvM.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} mi
              </span>
            </div>
          </div>

          <div className="mini-kpi">
            <span className="mini-kpi-label">Churn (12M)</span>
            <div className="mini-kpi-main">
              <span className="mini-kpi-value">{formatPct(currentTotals.churn * 100)}</span>
              <span
                className={`delta-pill ${
                  deltaChurnPp > 3.005 ? "delta-neg" : deltaChurnPp > 0.005 ? "delta-neutral" : "delta-pos"
                }`}
              >
                {deltaChurnPp >= 0 ? "+" : ""}
                {deltaChurnPp.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} pp
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
