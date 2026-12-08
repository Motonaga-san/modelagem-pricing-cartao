"use client";

import { useEffect, useMemo, useState } from "react";
import type { LabData } from "@/lib/types";
import {
  clv,
  defaultEcon,
  evalPolicy,
  cellEvals,
  keyOf,
  policyFromDef,
  zeroPolicy,
  type Econ,
  type Policy,
} from "@/lib/model";
import { brl0, brl2, mi, num, pct, ppSigned, signed } from "@/lib/format";
import { Badge, Card, Delta, NumberField, Slider, Stat } from "./ui";
import { BarChart, LineChart } from "./charts";

const REPO_URL = "https://github.com/Motonaga-san/modelagem-pricing-cartao";
const LIVE_URL = "https://modelagem-pricing-cartao.vercel.app";
const PALETTE = ["#28734f", "#b07a24", "#cc092f", "#4a6fa5", "#7a5ea8", "#2f8f83"];

const range = (a: number, b: number, step: number) => {
  const out: number[] = [];
  for (let v = a; v <= b + 1e-9; v += step) out.push(Number(v.toFixed(4)));
  return out;
};

const shortLabel = (name: string) =>
  name
    .replace("Segmentada (churn +3pp máx.)", "Seg. +3pp")
    .replace("Segmentada (ótima)", "Seg. ótima")
    .replace("Uniforme ", "Unif. ")
    .replace("Sem reajuste", "Sem reajuste");

export default function PricingLab() {
  const [data, setData] = useState<LabData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/lab_data.json")
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d: LabData) => alive && setData(d))
      .catch((e) => alive && setError(String(e)));
    return () => {
      alive = false;
    };
  }, []);

  if (error) {
    return (
      <main className="wrap">
        <div className="card">
          <h1>Falha ao carregar os dados</h1>
          <p className="muted">Não foi possível carregar <code>lab_data.json</code>: {error}</p>
          <p className="muted small">Rode <code>python scripts/export_lab_data.py</code> para gerar o arquivo.</p>
        </div>
      </main>
    );
  }
  if (!data) {
    return (
      <main className="wrap">
        <div className="card loading">Carregando laboratório…</div>
      </main>
    );
  }
  return <Lab data={data} />;
}

function Lab({ data }: { data: LabData }) {
  const baseEcon = useMemo(() => defaultEcon(data), [data]);
  const [econ, setEcon] = useState<Econ>(baseEcon);
  const [sensitivity, setSensitivity] = useState(1);
  const [policy, setPolicy] = useState<Policy>(() => zeroPolicy(data));
  const [presetName, setPresetName] = useState("Sem reajuste");
  const [globalD, setGlobalD] = useState(0);
  const [clvCfg, setClvCfg] = useState({ discount: 0.12, crossSell: 60, replacement: 150, horizon: 5 });
  const [retentionMode, setRetentionMode] = useState<"policy" | "manual">("policy");
  const [manualRetention, setManualRetention] = useState(0.9);

  const zero = useMemo(() => zeroPolicy(data), [data]);
  const baseTotals = useMemo(() => evalPolicy(data, zero, econ, sensitivity), [data, zero, econ, sensitivity]);
  const currentTotals = useMemo(() => evalPolicy(data, policy, econ, sensitivity), [data, policy, econ, sensitivity]);
  const currentCells = useMemo(() => cellEvals(data, policy, econ, sensitivity), [data, policy, econ, sensitivity]);
  const baseCells = useMemo(() => cellEvals(data, zero, econ, sensitivity), [data, zero, econ, sensitivity]);

  const presetResults = useMemo(
    () =>
      data.policies.map((p) => ({
        name: p.name,
        totals: evalPolicy(data, policyFromDef(p), econ, sensitivity),
      })),
    [data, econ, sensitivity],
  );

  const uniformCurve = useMemo(() => {
    return range(0, 30, 2.5).map((d) => {
      const p: Policy = {};
      for (const c of data.cells) p[keyOf(c.segment, c.category)] = d;
      const t = evalPolicy(data, p, econ, sensitivity);
      return { d, profit: t.profit, churn: t.churn };
    });
  }, [data, econ, sensitivity]);

  const segmentRows = useMemo(() => {
    return data.segments.map((seg) => {
      const cells = currentCells.filter((c) => c.segment === seg);
      const base = baseCells.filter((c) => c.segment === seg);
      const n = cells.reduce((s, c) => s + c.n_cards, 0);
      const retained = cells.reduce((s, c) => s + c.retained, 0);
      const profit = cells.reduce((s, c) => s + c.profit, 0);
      const baseProfit = base.reduce((s, c) => s + c.profit, 0);
      return { seg, n, churn: n ? 1 - retained / n : 0, profit, deltaProfit: profit - baseProfit };
    });
  }, [data, currentCells, baseCells]);

  const retention = retentionMode === "policy" && currentTotals.n_cards > 0
    ? currentTotals.retained / currentTotals.n_cards
    : manualRetention;
  const marginPerCard = currentTotals.n_cards > 0 ? currentTotals.profit / currentTotals.n_cards : 0;
  const clvPerCard = clv(marginPerCard, retention, clvCfg.discount, clvCfg.crossSell, clvCfg.replacement, clvCfg.horizon);

  const clvByPolicy = useMemo(() => {
    return presetResults.map((p) => {
      const margin = p.totals.n_cards > 0 ? p.totals.profit / p.totals.n_cards : 0;
      const ret = p.totals.n_cards > 0 ? p.totals.retained / p.totals.n_cards : 0;
      return {
        name: p.name,
        value: clv(margin, ret, clvCfg.discount, clvCfg.crossSell, clvCfg.replacement, clvCfg.horizon),
      };
    });
  }, [presetResults, clvCfg]);

  function applyPreset(name: string) {
    const def = data.policies.find((p) => p.name === name);
    if (!def) return;
    setPolicy({ ...zero, ...def.by_segment });
    setPresetName(name);
    setGlobalD(0);
  }

  function setCell(seg: string, cat: string, d: number) {
    setPolicy((prev) => ({ ...prev, [keyOf(seg, cat)]: d }));
    setPresetName("Personalizada");
  }

  function applyAll(d: number) {
    const p: Policy = {};
    for (const c of data.cells) p[keyOf(c.segment, c.category)] = d;
    setPolicy(p);
    setGlobalD(d);
    setPresetName(d === 0 ? "Sem reajuste" : "Personalizada");
  }

  const profitDelta = currentTotals.profit - baseTotals.profit;
  const revenueDelta = currentTotals.revenue - baseTotals.revenue;
  const tpvDelta = currentTotals.tpv - baseTotals.tpv;
  const churnDelta = currentTotals.churn - baseTotals.churn;

  const barItems = [
    ...presetResults.map((p) => ({
      label: shortLabel(p.name),
      value: p.totals.profit,
      sub: pct(p.totals.churn, 1),
    })),
    { label: "Sua política", value: currentTotals.profit, highlight: true, sub: pct(currentTotals.churn, 1) },
  ];

  const clvBarItems = [
    ...clvByPolicy.map((p) => ({ label: shortLabel(p.name), value: p.value })),
    { label: "Sua política", value: clvPerCard, highlight: true },
  ];

  return (
    <main className="wrap">
      <header className="hero">
        <div className="hero-top">
          <Badge tone="warn">Base 100% sintética</Badge>
          <Badge tone="mut">AUC {num(data.meta.auc, 2)}</Badge>
          <Badge tone="mut">{brl0(data.meta.n_cards)} cartões</Badge>
          <a className="btn hero-link" href="/manual">
            Manual das variáveis →
          </a>
        </div>
        <h1>Modelagem &amp; Pricing de Cartão</h1>
        <p className="sub">
          Laboratório interativo: altere parâmetros econômicos, reajustes por segmento, sensibilidade ao preço e
          cenários de CLV para ver o efeito em receita, lucro, TPV e churn em 12 meses. Os dados vêm do piloto
          randomizado sintético e do modelo de churn do projeto de anuidade.
        </p>
      </header>

      <Card
        title="Recomendação em uma linha"
        subtitle="Política segmentada com limite de churn tende a equilibrar lucro e retenção melhor que o reajuste uniforme."
        right={<Badge tone="pos">guardrail de churn</Badge>}
      >
        <p className="muted small callout">
          Use a política <b>“Segmentada (churn +3pp máx.)”</b> como referência. Ela costuma capturar a maior parte do
          ganho de lucro do ótimo irrestrito, com bem menos churn. Trate tudo aqui como <b>metodologia e cenário</b>,
          não como recomendação comercial para carteira real.
        </p>
      </Card>

      <div className="kpis">
        <Stat
          label="Lucro esperado (12m)"
          value={mi(currentTotals.profit)}
          accent
          foot={<Delta value={profitDelta} format={(v) => mi(v)} />}
        />
        <Stat
          label="Receita esperada"
          value={mi(currentTotals.revenue)}
          foot={<Delta value={revenueDelta} format={(v) => mi(v)} />}
        />
        <Stat
          label="TPV retido"
          value={mi(currentTotals.tpv)}
          foot={<Delta value={tpvDelta} format={(v) => mi(v)} />}
        />
        <Stat
          label="Churn 12 meses"
          value={pct(currentTotals.churn)}
          foot={<Delta value={churnDelta} format={(v) => ppSigned(v)} invert />}
        />
      </div>

      <Card
        title="Sua política de reajuste"
        subtitle="Ajuste por segmento e categoria (0–30%, suporte do piloto). As linhas mostram o efeito ao vivo."
        right={
          <div className="btns">
            {data.policies.map((p) => (
              <button
                key={p.name}
                className={presetName === p.name ? "btn active" : "btn"}
                onClick={() => applyPreset(p.name)}
                type="button"
              >
                {shortLabel(p.name)}
              </button>
            ))}
          </div>
        }
      >
        <div className="global-row">
          <Slider
            label="Aplicar a todos os segmentos"
            value={globalD}
            min={0}
            max={30}
            step={1}
            onChange={applyAll}
            display={`${globalD}%`}
            hint="Define um reajuste uniforme em todos os cartões; depois refine célula a célula."
          />
        </div>

        <div className="table-wrap">
          <table className="grid-table">
            <thead>
              <tr>
                <th>Segmento</th>
                <th>Cartões</th>
                {data.categories.map((c) => (
                  <th key={c}>{c}</th>
                ))}
                <th>Churn</th>
                <th>Δ lucro</th>
              </tr>
            </thead>
            <tbody>
              {segmentRows.map((row) => (
                <tr key={row.seg}>
                  <td className="left">{row.seg}</td>
                  <td>{brl0(row.n)}</td>
                  {data.categories.map((cat) => {
                    const d = policy[keyOf(row.seg, cat)] ?? 0;
                    return (
                      <td key={cat}>
                        <div className="cell-slider">
                          <input
                            type="range"
                            min={0}
                            max={30}
                            step={1}
                            value={d}
                            onChange={(e) => setCell(row.seg, cat, Number(e.target.value))}
                            aria-label={`Reajuste ${row.seg} ${cat}`}
                          />
                          <b>{d}%</b>
                        </div>
                      </td>
                    );
                  })}
                  <td>{pct(row.churn)}</td>
                  <td>
                    <span className={row.deltaProfit >= 0 ? "pos" : "neg"}>{signed(row.deltaProfit / 1e6, 2)} mi</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted tiny">
          Reajuste limitado a 0–30%: o piloto sintético não testou acima disso. Presets usam a base pré-calculada;
          qualquer ajuste manual entra como “Personalizada”.
        </p>
      </Card>

      <div className="grid2">
        <Card title="Lucro esperado por política" subtitle="R$ milhões no horizonte de 12 meses; barras comparam presets com sua simulação.">
          <BarChart
            items={barItems}
            valueFormat={(v) => (v / 1e6).toFixed(2)}
            ariaLabel="Lucro por política"
          />
          <p className="muted tiny">Rótulo de baixo de cada barra: churn 12m estimado da política.</p>
        </Card>
        <Card title="Curva de lucro e churn" subtitle="Se você aplicasse o mesmo reajuste (eixo X) a todos os segmentos, com os parâmetros econômicos atuais.">
          <LineChart
            x={uniformCurve.map((p) => p.d)}
            series={[
              { label: "Lucro", color: PALETTE[0], values: uniformCurve.map((p) => p.profit), axis: "left" },
              { label: "Churn 12m", color: PALETTE[2], values: uniformCurve.map((p) => p.churn), axis: "right" },
            ]}
            leftFormat={(v) => (v / 1e6).toFixed(1) + "M"}
            rightFormat={(v) => (v * 100).toFixed(0) + "%"}
            xFormat={(v) => v + "%"}
            ariaLabel="Curva de lucro e churn por reajuste uniforme"
          />
        </Card>
      </div>

      <Card
        title="Parâmetros econômicos"
        subtitle="Mude as premissas de receita e custo e veja o lucro de todas as políticas se mover. Não é preciso recarregar."
        right={
          <div className="btns">
            <button type="button" className="btn" onClick={() => setEcon(baseEcon)}>
              Base (BCB 1,71%)
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => setEcon({ interchange: 0.014, revolveNet: 0.006, opexYear: 220, rewardsMult: 1.1, feeMult: 1 })}
            >
              Conservador
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => setEcon({ interchange: 0.012, revolveNet: 0.005, opexYear: 240, rewardsMult: 1.25, feeMult: 0.95 })}
            >
              Estresse
            </button>
          </div>
        }
      >
        <div className="econ-grid">
          <NumberField
            label="Intercâmbio (TIC crédito)"
            value={Number((econ.interchange * 100).toFixed(4))}
            onChange={(v) => setEcon((e) => ({ ...e, interchange: v / 100 }))}
            min={0}
            max={4}
            step={0.01}
            suffix="% do TPV"
            hint="Base: 1,71% (BCB, 2S2025). É proxy de receita; varia por MCC e parcelamento."
          />
          <NumberField
            label="Margem líquida do rotativo"
            value={Number((econ.revolveNet * 100).toFixed(3))}
            onChange={(v) => setEcon((e) => ({ ...e, revolveNet: v / 100 }))}
            min={0}
            max={5}
            step={0.05}
            suffix="% a.m."
            hint="Hipótese. Não é a taxa cobrada do cliente; é margem após funding e perdas."
          />
          <NumberField
            label="Opex por cartão"
            value={econ.opexYear}
            onChange={(v) => setEcon((e) => ({ ...e, opexYear: v }))}
            min={0}
            max={600}
            step={10}
            suffix="R$/ano"
            hint="Custo fixo anual por cartão ativo. Hipótese de projeto."
          />
          <NumberField
            label="Custo de recompensas"
            value={Number((econ.rewardsMult * 100).toFixed(0))}
            onChange={(v) => setEcon((e) => ({ ...e, rewardsMult: v / 100 }))}
            min={0}
            max={200}
            step={5}
            suffix="% do custo base"
            hint="Base Gold 0,20% · Platinum 0,50% · Black 0,90% do TPV."
          />
          <NumberField
            label="Nível de anuidade"
            value={Number((econ.feeMult * 100).toFixed(0))}
            onChange={(v) => setEcon((e) => ({ ...e, feeMult: v / 100 }))}
            min={50}
            max={150}
            step={5}
            suffix="% da anuidade base"
            hint="Base Gold R$300 · Platinum R$600 · Black R$1.200 (cenário sintético)."
          />
          <Slider
            label="Sensibilidade ao preço"
            value={sensitivity}
            min={0.5}
            max={2}
            step={0.1}
            onChange={setSensitivity}
            display={`${sensitivity.toFixed(1)}×`}
            hint="Multiplica o churn incremental de cada reajuste. 1,0× = modelo de churn do piloto."
          />
        </div>
        <div className="split">
          <span>
            <Badge tone="pos">Receita de intercâmbio</Badge> {mi(currentTotals.interchange_rev)}
          </span>
          <span>
            <Badge tone="accent">Receita de rotativo</Badge> {mi(currentTotals.interest_rev)}
          </span>
          <span>
            <Badge tone="warn">Custo de recompensas</Badge> {mi(currentTotals.rewards_cost)}
          </span>
          <span>
            <Badge tone="mut">Opex total</Badge> {mi(currentTotals.opex_cost)}
          </span>
          <span>
            <Badge tone="pos">Anuidade</Badge> {mi(currentTotals.fee_rev)}
          </span>
        </div>
      </Card>

      <div className="grid2">
        <Card title="Elasticidade por perfil de uso" subtitle="Elasticidade-preço da retenção (arco 0→20%) e parâmetro γ verdadeiro por 10 pp.">
          <div className="table-wrap">
            <table className="grid-table">
              <thead>
                <tr>
                  <th>Perfil</th>
                  <th>Churn base</th>
                  <th>Churn +20%</th>
                  <th>Elasticidade</th>
                  <th>γ / 10pp</th>
                </tr>
              </thead>
              <tbody>
                {data.elasticity.map((e) => (
                  <tr key={e.behavior_segment}>
                    <td className="left">{e.behavior_segment}</td>
                    <td>{pct(e.churn_base)}</td>
                    <td>{pct(e.churn_20pct)}</td>
                    <td>{num(e.elasticity_retention, 2)}</td>
                    <td>{num(e.gamma_true_per_10pp_Platinum, 2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted tiny">
            Multiplicadores por categoria: Gold ×{num(data.meta.category_multiplier.Gold, 2)} · Platinum ×
            {num(data.meta.category_multiplier.Platinum, 2)} · Black ×{num(data.meta.category_multiplier.Black, 2)}.
            A não linearidade do gerador tem expoente {num(data.meta.nonlinearity_exponent, 2)}.
          </p>
        </Card>

        <Card title="Causalidade × observacional" subtitle="Por que a leitura ingênua de uma base observacional distorce a elasticidade.">
          <div className="two-cols">
            <div>
              <span className="muted small">Coeficiente observacional ingênuo</span>
              <b className="big-neg">{num(data.advanced.observational.naive_logit_per_10pp, 3)}</b>
            </div>
            <div>
              <span className="muted small">Ajustado no piloto randomizado</span>
              <b className="big-pos">{num(data.advanced.observational.randomized_adjusted_logit_per_10pp, 3)}</b>
            </div>
          </div>
          <p className="muted tiny">{data.advanced.observational.note}</p>
        </Card>
      </div>

      <Card title="Evidência estatística" subtitle="Bootstrap, recuperação do parâmetro, piloto estendido, uplift e série mensal — tudo condicionado ao gerador sintético.">
        <div className="grid2">
          <div>
            <h3>Churn por braço (IC 95%)</h3>
            <div className="table-wrap">
              <table className="grid-table">
                <thead>
                  <tr>
                    <th>Braço</th>
                    <th>N</th>
                    <th>Churn</th>
                    <th>IC 95%</th>
                  </tr>
                </thead>
                <tbody>
                  {data.advanced.bootstrap.churn_by_arm.map((r) => (
                    <tr key={r.arm}>
                      <td className="left">+{r.arm}%</td>
                      <td>{brl0(r.n)}</td>
                      <td>{pct(r.churn)}</td>
                      <td>
                        {pct(r.ci_low)} – {pct(r.ci_high)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div>
            <h3>Recuperação do γ verdadeiro</h3>
            <div className="table-wrap">
              <table className="grid-table">
                <thead>
                  <tr>
                    <th>Segmento</th>
                    <th>γ verdadeiro</th>
                    <th>γ estimado</th>
                    <th>IC 95%</th>
                    <th>OK</th>
                  </tr>
                </thead>
                <tbody>
                  {data.advanced.bootstrap.gamma_recovery.map((r) => (
                    <tr key={r.segment}>
                      <td className="left">{r.segment}</td>
                      <td>{num(r.gamma_true, 2)}</td>
                      <td>{num(r.gamma_est, 2)}</td>
                      <td>
                        {num(r.ci_low, 2)} – {num(r.ci_high, 2)}
                      </td>
                      <td>{r.recovered ? <Badge tone="pos">✓</Badge> : <Badge tone="neg">✗</Badge>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div className="grid2">
          <div>
            <h3>Lucro por política (IC 95%)</h3>
            <div className="table-wrap">
              <table className="grid-table">
                <thead>
                  <tr>
                    <th>Política</th>
                    <th>Lucro</th>
                    <th>IC 95%</th>
                  </tr>
                </thead>
                <tbody>
                  {data.advanced.bootstrap.policy_profit.map((r) => (
                    <tr key={r.policy}>
                      <td className="left">{r.policy}</td>
                      <td>{mi(r.profit)}</td>
                      <td>
                        {mi(r.ci_low)} – {mi(r.ci_high)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div>
            <h3>Piloto estendido (40–50% é extrapolação sintética)</h3>
            <details>
              <summary className="small">Ver tabela de churn por segmento e braço</summary>
              <div className="table-wrap">
                <table className="grid-table">
                  <thead>
                    <tr>
                      <th>Segmento</th>
                      <th>Braço</th>
                      <th>N</th>
                      <th>Churn</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.advanced.extended_pilot.results.map((r) => (
                      <tr key={`${r.behavior_segment}-${r.extended_arm}`}>
                        <td className="left">{r.behavior_segment}</td>
                        <td>+{r.extended_arm}%</td>
                        <td>{brl0(r.n)}</td>
                        <td>{pct(r.churn_rate)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </div>
        </div>

        <div className="split">
          <span>
            <Badge tone="mut">Série mensal</Badge> {brl0(data.advanced.monthly.n_cards)} cartões ×{" "}
            {data.advanced.monthly.months} meses · {brl0(data.advanced.monthly.rows)} linhas · AUC{" "}
            {num(data.advanced.monthly.monthly_churn_model_auc, 3)}
          </span>
          <span>
            <Badge tone="mut">Uplift</Badge> {brl0(data.advanced.uplift.n)} clientes · efeito médio{" "}
            {num(data.advanced.uplift.mean_uplift_10pp, 4)} · p10 {num(data.advanced.uplift.p10, 4)} · p90{" "}
            {num(data.advanced.uplift.p90, 4)}
          </span>
        </div>
        <p className="muted tiny">{data.advanced.uplift.policy_comparison.warning}</p>
      </Card>

      <Card
        title="CLV de 5 anos (cenário)"
        subtitle="Valor do cliente ao longo do tempo. Retenção vem da política; desconto, cross-sell e reposição são hipóteses ajustáveis."
        right={
          <div className="btns">
            <button
              type="button"
              className={retentionMode === "policy" ? "btn active" : "btn"}
              onClick={() => setRetentionMode("policy")}
            >
              Retenção da política
            </button>
            <button
              type="button"
              className={retentionMode === "manual" ? "btn active" : "btn"}
              onClick={() => setRetentionMode("manual")}
            >
              Retenção manual
            </button>
          </div>
        }
      >
        <div className="econ-grid">
          {retentionMode === "manual" && (
            <Slider
              label="Retenção anual"
              value={Number((manualRetention * 100).toFixed(0))}
              min={60}
              max={99}
              step={1}
              onChange={(v) => setManualRetention(v / 100)}
              display={pct(manualRetention)}
            />
          )}
          <Slider
            label="Taxa de desconto"
            value={Number((clvCfg.discount * 100).toFixed(0))}
            min={6}
            max={18}
            step={1}
            onChange={(v) => setClvCfg((c) => ({ ...c, discount: v / 100 }))}
            display={pct(clvCfg.discount, 0)}
          />
          <Slider
            label="Margem de cross-sell"
            value={clvCfg.crossSell}
            min={0}
            max={120}
            step={10}
            onChange={(v) => setClvCfg((c) => ({ ...c, crossSell: v }))}
            display={`${brl0(clvCfg.crossSell)}/ano`}
          />
          <Slider
            label="Custo de reposição"
            value={clvCfg.replacement}
            min={0}
            max={300}
            step={25}
            onChange={(v) => setClvCfg((c) => ({ ...c, replacement: v }))}
            display={brl0(clvCfg.replacement)}
          />
          <Slider
            label="Horizonte"
            value={clvCfg.horizon}
            min={3}
            max={7}
            step={1}
            onChange={(v) => setClvCfg((c) => ({ ...c, horizon: v }))}
            display={`${clvCfg.horizon} anos`}
          />
        </div>

        <div className="kpis">
          <Stat label="CLV por cartão" value={brl0(clvPerCard)} accent foot={<span className="muted tiny">retenção {pct(retention)}</span>} />
          <Stat label="CLV total da carteira" value={mi(clvPerCard * currentTotals.n_cards)} foot={<span className="muted tiny">{brl0(currentTotals.n_cards)} cartões</span>} />
          <Stat label="Margem anual por cartão" value={brl0(marginPerCard)} foot={<span className="muted tiny">lucro da política ÷ cartões</span>} />
          <Stat label="Cartões retidos" value={brl0(currentTotals.retained)} foot={<span className="muted tiny">de {brl0(currentTotals.n_cards)}</span>} />
        </div>

        <BarChart
          items={clvBarItems}
          valueFormat={(v) => brl0(v)}
          height={250}
          ariaLabel="CLV por cartão por política"
        />
        <p className="muted tiny">
          Retenção, desconto, cross-sell e custo de reposição são hipóteses. A ordenação entre políticas pode mudar
          conforme o cenário — teste os controles acima.
        </p>
      </Card>

      <Card title="Parâmetros e fontes" subtitle="Separação explícita entre fonte pública, benchmark e hipótese do projeto.">
        <div className="table-wrap">
          <table className="grid-table sources">
            <thead>
              <tr>
                <th>Parâmetro</th>
                <th>Valor usado</th>
                <th>Fonte</th>
                <th>Natureza</th>
              </tr>
            </thead>
            <tbody>
              {data.sources.map((s) => (
                <tr key={s.param}>
                  <td className="left">{s.param}</td>
                  <td className="left">{s.value}</td>
                  <td className="left">{s.source}</td>
                  <td>
                    <Badge tone={s.kind === "fonte" ? "pos" : s.kind === "hipótese" ? "warn" : "mut"}>{s.kind}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted tiny">
          Referências completas em <code>docs/fontes_parametros.md</code>. Regra: valores de mercado não substituem
          dados internos do emissor (funding, perdas, tributos, fraude, atendimento, custo de capital).
        </p>
      </Card>

      <footer className="foot">
        <p>
          <b>Limites:</b> base inteiramente sintética; intervalos bootstrap não cobrem incerteza de especificação nem
          validade externa; uplift é exploratório e in-sample; CLV depende de hipóteses; reajustes 40–50% extrapolam a
          função do gerador. Não use para decisão comercial real sem recalibrar com dados internos e um piloto
          controlado.
        </p>
        <p className="small">
          Site: <a href={LIVE_URL} target="_blank" rel="noreferrer">{LIVE_URL.replace("https://", "")}</a>
          {" · "}Manual: <a href="/manual">/manual</a>
          {" · "}Repositório: <a href={REPO_URL} target="_blank" rel="noreferrer">{REPO_URL.replace("https://", "")}</a>
          {" · "}Dados: <code>public/lab_data.json</code> · Pipeline: <code>scripts/export_lab_data.py</code>
        </p>
      </footer>
    </main>
  );
}
