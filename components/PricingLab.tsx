"use client";

import React, { useEffect, useMemo, useState } from "react";
import type { LabDataset } from "@/lib/labDataset";
import {
  CLV_SCENARIOS,
  evaluatePolicyTotals,
  zeroPolicy,
  type CategoryName,
  type ClvParams,
  type EconParams,
  type PresetKey,
  type SegmentName,
} from "@/lib/pricingModel";
import { KpiBar } from "./lab/KpiBar";
import { SimulatorTab } from "./lab/SimulatorTab";
import { ClvTab } from "./lab/ClvTab";
import { EvidenceTab } from "./lab/EvidenceTab";
import { SourcesTab } from "./lab/SourcesTab";
import {
  ECON_PRESETS,
  TABS,
  type ActiveTab,
  type EconPresetKey,
  type EconPresetSelection,
  type PresetSelection,
} from "./lab/shared";

export type { ActiveTab, EconPresetKey, EconPresetSelection, PresetSelection } from "./lab/shared";

export default function PricingLab({ data }: { data: LabDataset }) {
  const [activeTab, setActiveTab] = useState<ActiveTab>("simulator");
  const [activePreset, setActivePreset] = useState<PresetSelection>("none");
  const [econPreset, setEconPreset] = useState<EconPresetSelection>("base");
  const [globalSlider, setGlobalSlider] = useState<number>(0);
  const [dMap, setDMap] = useState<Record<string, number>>(() => zeroPolicy(data.cells));
  const [econ, setEcon] = useState<EconParams>({
    ...ECON_PRESETS.base.params,
    priceSensitivity: 1.0,
  });
  const [clv, setClv] = useState<ClvParams>(CLV_SCENARIOS.base.params);

  useEffect(() => {
    const syncFromHash = () => {
      const tab = window.location.hash.replace("#", "");
      if (TABS.some((item) => item.key === tab)) setActiveTab(tab as ActiveTab);
    };
    syncFromHash();
    window.addEventListener("hashchange", syncFromHash);
    return () => window.removeEventListener("hashchange", syncFromHash);
  }, []);

  function selectTab(tab: ActiveTab) {
    setActiveTab(tab);
    if (window.location.hash !== `#${tab}`) {
      window.history.replaceState(null, "", `#${tab}`);
    }
  }

  function onTabKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    let next = index;
    if (event.key === "ArrowRight") next = (index + 1) % TABS.length;
    if (event.key === "ArrowLeft") next = (index - 1 + TABS.length) % TABS.length;
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = TABS.length - 1;
    selectTab(TABS[next].key);
    document.getElementById(`tab-${TABS[next].key}`)?.focus();
  }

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
    if (d === 0) setActivePreset("none");
    else if (d === 10) setActivePreset("unif10");
    else if (d === 20) setActivePreset("unif20");
    else if (d === 30) setActivePreset("unif30");
    else setActivePreset("custom");
  }

  function updateCellD(seg: SegmentName, cat: CategoryName, d: number) {
    setDMap((prev) => ({
      ...prev,
      [`${seg}__${cat}`]: d,
    }));
    setActivePreset("custom");
  }

  function applyEconPreset(key: EconPresetKey) {
    setEconPreset(key);
    setEcon((prev) => ({
      ...prev,
      ...ECON_PRESETS[key].params,
    }));
  }

  function updateEcon(patch: Partial<EconParams>) {
    setEconPreset("custom");
    setEcon((prev) => ({ ...prev, ...patch }));
  }

  return (
    <>
      <KpiBar currentTotals={currentTotals} baselineTotals={baselineTotals} />

      <main className="workspace">
        <header className="hero-header">
          <h1 className="hero-title">Modelagem & Pricing de Cartão</h1>
          <p className="hero-sub">
            <b>Cockpit interativo de decisão e otimização de pricing de anuidades de cartões de crédito</b>, desenvolvido
            sobre uma base sintética de 40 mil cartões. Simule cenários de reajuste e avalie seus impactos sobre receita,
            churn incremental, rentabilidade unitária e Customer Lifetime Value (CLV), integrando receitas de anuidade,
            intercâmbio e crédito rotativo aos custos de recompensas e OPEX. Uma ferramenta de apoio à decisão para
            quantificar trade-offs, identificar pontos ótimos de precificação e maximizar o valor econômico da carteira no
            longo prazo.
          </p>

          <div className="callout-banner">
            <div>
              <b>Nota metodológica:</b> A estratégia de precificação segmentada considera um limite de tolerância de até 3
              pontos percentuais de churn incremental por segmento, enquanto a estratégia uniforme considera esse limite
              para a carteira como um todo. Os resultados são baseados em dados sintéticos e têm finalidade
              demonstrativa, devendo ser validados com dados reais e pilotos controlados antes de sua aplicação.
            </div>
          </div>
        </header>

        <nav className="tabs-bar" aria-label="Seções do laboratório">
          <div className="tabs-list" role="tablist" aria-label="Abas do cockpit">
            {TABS.map((tab, index) => (
              <button
                key={tab.key}
                id={`tab-${tab.key}`}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.key}
                aria-controls={`panel-${tab.key}`}
                tabIndex={activeTab === tab.key ? 0 : -1}
                className={`tab-btn ${activeTab === tab.key ? "is-active" : ""}`}
                onClick={() => selectTab(tab.key)}
                onKeyDown={(event) => onTabKeyDown(event, index)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </nav>

        <div role="tabpanel" id={`panel-${activeTab}`} aria-labelledby={`tab-${activeTab}`} tabIndex={0}>
          {activeTab === "simulator" && (
            <SimulatorTab
              data={data}
              econ={econ}
              dMap={dMap}
              activePreset={activePreset}
              econPreset={econPreset}
              globalSlider={globalSlider}
              isEconModifiedFromBase={isEconModifiedFromBase}
              currentTotals={currentTotals}
              baselineTotals={baselineTotals}
              onApplyPreset={applyPreset}
              onGlobalUniform={applyGlobalUniform}
              onUpdateCellD={updateCellD}
              onApplyEconPreset={applyEconPreset}
              onUpdateEcon={updateEcon}
            />
          )}
          {activeTab === "clv" && (
            <ClvTab data={data} econ={econ} currentTotals={currentTotals} clv={clv} onClvChange={setClv} />
          )}
          {activeTab === "evidence" && <EvidenceTab data={data} />}
          {activeTab === "sources" && <SourcesTab data={data} />}
        </div>

        <footer className="site-footer">
          <div>
            <b>Limites:</b> Base 100% sintética; &ldquo;margem&rdquo; = margem de contribuição de 12 meses (sem perdas, funding,
            tributos, fraude ou custo de capital); contabilidade estática de 12 meses (sem timing intra-anual do churn);
            intervalos bootstrap não cobrem incerteza de especificação nem validade externa; reajustes acima de 30%
            extrapolam o suporte do piloto.
          </div>
          <div>
            <a href="/manual">Manual completo</a> ·{" "}
            <a href="https://github.com/Motonaga-san/modelagem-pricing-cartao" target="_blank" rel="noreferrer">
              Repositório
            </a>{" "}
            · Dados: <code>public/lab_data.json</code>
          </div>
        </footer>
      </main>
    </>
  );
}
