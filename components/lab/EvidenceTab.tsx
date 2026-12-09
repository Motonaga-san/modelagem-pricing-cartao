import type { LabDataset } from "@/lib/labDataset";
import { int as formatInt, mi as formatBRLMillions, pctValue as formatPct } from "@/lib/format";

export function EvidenceTab({ data }: { data: LabDataset }) {
  return (
    <>
      <div className="callout-banner">
        <div>
          <b>Leitura de incerteza:</b> AUC do modelo de churn ={" "}
          {data.auc.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}. Células pequenas
          (n &lt; 200):{" "}
          {data.cells
            .filter((cell) => cell.n_cards < 200)
            .map((cell) => `${cell.segment}/${cell.category} (${formatInt(cell.n_cards)})`)
            .join(", ") || "nenhuma"}
          . CIs de bootstrap capturam incerteza amostral sob o gerador, não incerteza de modelo.
        </div>
      </div>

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
                  <th>IC 95% (elasticidade)</th>
                  <th>γ / 10 pp</th>
                </tr>
              </thead>
              <tbody>
                {data.elasticity.map((row) => (
                  <tr key={row.profile}>
                    <td className="align-left">{row.profile}</td>
                    <td>{formatPct(row.churn_base * 100)}</td>
                    <td>{formatPct(row.churn_20 * 100)}</td>
                    <td>{row.elasticity.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                    <td>
                      {row.ci_low === null || row.ci_high === null
                        ? "—"
                        : `${row.ci_low.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} – ${row.ci_high.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                    </td>
                    <td>{row.gamma_true.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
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
              <b className="tabular-nums" style={{ fontSize: 22, color: "var(--accent-rose)" }}>
                {data.causal_vs_obs.naive_coef.toLocaleString("pt-BR", { minimumFractionDigits: 3 })}
              </b>
            </div>
            <div className="econ-field">
              <span className="hint-text">Piloto randomizado</span>
              <b className="tabular-nums" style={{ fontSize: 22, color: "var(--accent-emerald)" }}>
                {data.causal_vs_obs.rct_coef.toLocaleString("pt-BR", { minimumFractionDigits: 3 })}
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
                    <td>{g.gamma_true.toFixed(2).replace(".", ",")}</td>
                    <td>{g.gamma_est.toFixed(2).replace(".", ",")}</td>
                    <td>
                      {g.ci_low.toFixed(2).replace(".", ",")} – {g.ci_high.toFixed(2).replace(".", ",")}
                    </td>
                    <td>
                      <span className={`badge ${g.ok ? "badge-pos" : "badge-rose"}`}>{g.ok ? "OK" : "Falha"}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <div className="grid-2">
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <section className="card">
            <header className="card-head">
              <div>
                <h2>Margem por Política (Bootstrap, IC 95%)</h2>
                <p>
                  Bootstrap paramétrico de churn por célula (Binomial). Captura incerteza amostral; não cobre erro de
                  especificação nem validade externa.
                </p>
              </div>
            </header>
            <div className="table-scroll">
              <table className="quant-table">
                <thead>
                  <tr>
                    <th>Política</th>
                    <th>Margem</th>
                    <th>IC 95%</th>
                  </tr>
                </thead>
                <tbody>
                  {data.policy_ci.map((row) => (
                    <tr key={row.policy}>
                      <td className="align-left">{row.policy}</td>
                      <td>{formatBRLMillions(row.profit_m * 1_000_000)}</td>
                      <td>
                        {formatBRLMillions(row.ci_low_m * 1_000_000)} –{" "}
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
              Série mensal: <b>{formatInt(data.monthly_panel_summary.cards)}</b> cartões ×{" "}
              <b>{data.monthly_panel_summary.months}</b> meses ({formatInt(data.monthly_panel_summary.rows)} linhas);
              AUC exploratória{" "}
              {data.monthly_panel_summary.auc.toLocaleString("pt-BR", { minimumFractionDigits: 3 })}.
            </p>
            <p className="hint-text" style={{ marginTop: 8 }}>
              Uplift em <b>{formatInt(data.uplift_summary.clients)}</b> clientes: efeito médio{" "}
              <b>{data.uplift_summary.mean_effect.toLocaleString("pt-BR", { minimumFractionDigits: 4 })}</b> (p10{" "}
              {data.uplift_summary.p10.toLocaleString("pt-BR", { minimumFractionDigits: 4 })} · p90{" "}
              {data.uplift_summary.p90.toLocaleString("pt-BR", { minimumFractionDigits: 4 })}).
            </p>
            <p className="hint-text" style={{ marginTop: 8 }}>
              <span className="badge badge-warn" style={{ padding: "2px 8px" }}>
                Exploratório — in-sample
              </span>{" "}
              Limitação: não há split/AUUC/Qini de validação fora da amostra. Trate como indício, não como ganho causal.
            </p>
          </section>
        </div>

        <section className="card">
          <header className="card-head">
            <div>
              <h2>Piloto Estendido (40–50%)</h2>
              <p>
                Braços fora do suporte principal. Extrapolação da função do gerador: use para explorar cenários, não
                como evidência. Role a tabela para ver todos os braços.
              </p>
            </div>
          </header>
          <div className="table-scroll" style={{ maxHeight: 380, overflowY: "auto" }}>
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
  );
}
