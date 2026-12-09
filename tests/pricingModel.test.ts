import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { CellData, ClvParams, EconParams, PresetKey } from '../lib/pricingModel';
import { buildLabDataset } from '../lib/labDataset';
import {
  MAX_CELL_GUARDRAIL_PP,
  computeClvPerCard,
  effectiveClvRetention,
  evaluateCell,
  evaluatePolicyTotals,
  guardrailReport,
  interpolateSeries,
  zeroPolicy,
} from '../lib/pricingModel';

const readJson = (relative: string): any =>
  JSON.parse(readFileSync(resolve(process.cwd(), relative), 'utf8'));

const raw = readJson('public/lab_data.json');
const reference = readJson('scripts/reference_numbers.json');
const data = buildLabDataset(raw);
const baseEcon: EconParams = {
  interchange: raw.meta.assumptions.interchange * 100,
  revolvingMargin: raw.meta.assumptions.revolve_net_monthly * 100,
  opexPerCard: raw.meta.assumptions.opex_year,
  rewardsMultiplier: 100,
  feeLevel: 100,
  priceSensitivity: 1,
};

const GRID = [0, 10, 20, 30];
const DS = Array.from({ length: 31 }, (_, i) => i);
const NAME_TO_PRESET: Record<string, PresetKey> = {
  'Sem reajuste': 'none',
  'Uniforme +10%': 'unif10',
  'Uniforme +20%': 'unif20',
  'Uniforme +30%': 'unif30',
  'Segmentada (ótima)': 'seg_opt',
  'Segmentada (churn +3pp máx.)': 'seg_guardrail',
};
const expectedPolicyProfits: Record<string, number> = Object.fromEntries(
  reference.policies.map((p: { name: string; profit: number }) => [p.name, p.profit]),
);
const expectedPolicyChurn: Record<string, number> = Object.fromEntries(
  reference.policies.map((p: { name: string; churn: number }) => [p.name, p.churn]),
);

const relErr = (value: number, ref: number): number => Math.abs(value - ref) / Math.abs(ref);
const close = (actual: number, expected: number, digits = 6): void => {
  expect(Math.abs(actual - expected)).toBeLessThan(10 ** -digits);
};

const mapFor = (preset: PresetKey): Record<string, number> => {
  const map: Record<string, number> = {};
  for (const cell of data.cells) {
    map[`${cell.segment}__${cell.category}`] = cell.preset_d[preset];
  }
  return map;
};

const cloneRaw = (): any => JSON.parse(JSON.stringify(raw));

describe('pricing model', () => {
  describe('interpolation', () => {
    it('interpola nós, ponto médio e clampa fora do intervalo', () => {
      const xs = [0, 10, 20];
      const ys = [100, 200, 300];
      expect(interpolateSeries(xs, ys, 0)).toBe(100);
      expect(interpolateSeries(xs, ys, 15)).toBe(250);
      expect(interpolateSeries(xs, ys, 20)).toBe(300);
      expect(interpolateSeries(xs, ys, -5)).toBe(100);
      expect(interpolateSeries(xs, ys, 100)).toBe(300);
    });

    it('rejeita tamanhos inconsistentes', () => {
      expect(() => interpolateSeries([0, 1], [100], 0)).toThrow();
    });
  });

  describe('cells', () => {
    it('reproduz churn base em d = 0 e identidade receita - custo', () => {
      const cell = data.cells[0];
      const res = evaluateCell(cell, 0, baseEcon);
      close(res.churn, cell.churn_base, 6);
      expect(res.retained).toBeGreaterThan(0);
      expect(res.retained).toBeLessThanOrEqual(cell.n_cards);
      close(res.profit, res.revenue - res.cost, 6);
    });

    it('mantém churn entre 0 e 0,99 para d de 0 a 30', () => {
      for (const cell of data.cells) {
        for (const d of DS) {
          const res = evaluateCell(cell, d, baseEcon);
          expect(res.churn).toBeGreaterThanOrEqual(0);
          expect(res.churn).toBeLessThanOrEqual(0.99);
          expect(res.retained).toBeGreaterThanOrEqual(0);
        }
      }
    });

    it('churn é estritamente crescente com d (sem platôs)', () => {
      for (const cell of data.cells) {
        let prev = -1;
        for (const d of DS) {
          const churn = evaluateCell(cell, d, baseEcon).churn;
          expect(churn).toBeGreaterThan(prev + 1e-12);
          prev = churn;
        }
      }
    });

    it('não há almoço grátis nos antigos nós 5/15/25', () => {
      for (const cell of data.cells) {
        for (const d of [5, 15, 25]) {
          const churn = evaluateCell(cell, d, baseEcon).churn;
          const churnPrev = evaluateCell(cell, d - 5, baseEcon).churn;
          expect(churn).toBeGreaterThan(churnPrev + 1e-9);
        }
      }
    });

    it('maior sensibilidade não reduz churn incremental', () => {
      const sens2 = { ...baseEcon, priceSensitivity: 2 };
      for (const cell of data.cells) {
        const base = evaluateCell(cell, 15, baseEcon).churn;
        const high = evaluateCell(cell, 15, sens2).churn;
        expect(high).toBeGreaterThanOrEqual(base - 1e-9);
      }
    });
  });

  describe('policy totals', () => {
    it('reproduz os lucros de referência das políticas', () => {
      for (const [name, profit] of Object.entries(expectedPolicyProfits)) {
        const preset = NAME_TO_PRESET[name];
        const tot = evaluatePolicyTotals(data.cells, mapFor(preset), baseEcon);
        expect(relErr(tot.profit, profit)).toBeLessThan(1e-9);
        close(tot.churn, expectedPolicyChurn[name], 7);
      }
    });

    it('decomposição de receita e custo é consistente', () => {
      const t = evaluatePolicyTotals(data.cells, mapFor('unif20'), baseEcon);
      close(t.revenue, t.feeRev + t.interchangeRev + t.interestRev, 4);
      close(t.cost, t.rewardsCost + t.opexCost, 4);
      close(t.profit, t.revenue - t.cost, 4);
    });

    it('uniforme +30 rompe o guardrail agregado e por célula', () => {
      const rep = guardrailReport(data.cells, mapFor('unif30'), baseEcon);
      expect(rep.breaches.length).toBeGreaterThan(0);
      expect(rep.aggregateBreached).toBe(true);
    });

    it('uniforme +25 não empata com +20 (não há nó duplicado)', () => {
      const map20 = mapFor('unif20');
      const map25: Record<string, number> = {};
      for (const cell of data.cells) map25[`${cell.segment}__${cell.category}`] = 25;
      const t20 = evaluatePolicyTotals(data.cells, map20, baseEcon);
      const t25 = evaluatePolicyTotals(data.cells, map25, baseEcon);
      expect(t25.churn).toBeGreaterThan(t20.churn + 0.01);
      expect(t25.profit).toBeGreaterThan(t20.profit);
    });
  });

  describe('guardrail', () => {
    it('zero política não tem violação', () => {
      const rep = guardrailReport(data.cells, zeroPolicy(data.cells), baseEcon);
      expect(rep.breaches.length).toBe(0);
      close(rep.maxCellDeltaPp, 0, 6);
      close(rep.aggregateDeltaPp, 0, 6);
      expect(rep.aggregateBreached).toBe(false);
    });

    it('preset seg_guardrail respeita o limite por célula na economia base', () => {
      const rep = guardrailReport(data.cells, mapFor('seg_guardrail'), baseEcon);
      expect(rep.breaches.length).toBe(0);
      expect(rep.maxCellDeltaPp).toBeLessThanOrEqual(MAX_CELL_GUARDRAIL_PP + 1e-6);
    });

    it('sensibilidade alta viola o limite por célula', () => {
      const sens2 = { ...baseEcon, priceSensitivity: 2 };
      const rep = guardrailReport(data.cells, mapFor('seg_guardrail'), sens2);
      expect(rep.breaches.length).toBeGreaterThan(0);
      expect(rep.maxCellDeltaPp).toBeGreaterThan(MAX_CELL_GUARDRAIL_PP);
    });
  });

  describe('CLV', () => {
    const clvBase: ClvParams = {
      mode: 'policy',
      manualRetention: 92,
      discountRate: 12,
      crossSellMargin: 60,
      replacementCost: 150,
      horizonYears: 5,
      retentionStressPp: 0,
    };

    it('horizonte 1 sem desconto e sem reposição paga fluxo do ano 1', () => {
      const clv = { ...clvBase, discountRate: 0, replacementCost: 0, horizonYears: 1, crossSellMargin: 0 };
      close(computeClvPerCard(100, 1, 0.9, clv), 100, 6);
    });

    it('retentão maior aumenta CLV; desconto maior reduz CLV', () => {
      const sameMargin = 1000;
      const cards = 100;
      const high = computeClvPerCard(sameMargin, cards, 0.95, clvBase);
      const low = computeClvPerCard(sameMargin, cards, 0.80, clvBase);
      expect(high).toBeGreaterThan(low);

      const discLow = { ...clvBase, discountRate: 6 };
      const discHigh = { ...clvBase, discountRate: 18 };
      expect(computeClvPerCard(sameMargin, cards, 0.90, discLow)).toBeGreaterThan(
        computeClvPerCard(sameMargin, cards, 0.90, discHigh),
      );
    });

    it('stress de retenção reduz CLV', () => {
      const base = computeClvPerCard(1000, 100, 0.90, clvBase);
      const stressed = computeClvPerCard(1000, 100, 0.90, { ...clvBase, retentionStressPp: 2 });
      expect(stressed).toBeLessThan(base);
    });

    it('efetiva retenção respeita stress e clampeia', () => {
      close(effectiveClvRetention(0.90, { ...clvBase, retentionStressPp: 2 }), 0.88, 6);
      close(effectiveClvRetention(0.99, { ...clvBase, retentionStressPp: 10 }), 0.89, 6);
      close(effectiveClvRetention(0.01, { ...clvBase, retentionStressPp: -10 }), 0.11, 6);
    });
  });

  describe('dataset adapter', () => {
    it('tem 12 células, grade de 4 braços e total de cartões coerente', () => {
      expect(data.cells.length).toBe(12);
      expect(data.grid).toEqual(GRID);
      const sum = data.cells.reduce((acc: number, c: CellData) => acc + c.n_cards, 0);
      close(sum, data.total_cards, 6);
      expect(data.integrity.dropped_duplicate_points).toBe(36);
    });

    it('curvas têm tamanhos iguais, nós autoritativos e presets dentro do suporte', () => {
      for (const cell of data.cells) {
        expect(cell.curve_d).toEqual(GRID);
        expect(cell.curve_d.length).toBe(cell.curve_churn.length);
        expect(cell.curve_d.length).toBe(cell.curve_fee?.length);
        for (const key of Object.keys(cell.preset_d)) {
          const d = cell.preset_d[key as keyof typeof cell.preset_d];
          expect(d).toBeGreaterThanOrEqual(0);
          expect(d).toBeLessThanOrEqual(30);
        }
      }
    });

    it('churn em d = 0 reproduz churn_base da célula', () => {
      for (const cell of data.cells) {
        const res = evaluateCell(cell, 0, baseEcon);
        close(res.churn, cell.churn_base, 6);
      }
    });

    it('expõe CIs de elasticidade e URLs de fontes', () => {
      for (const row of data.elasticity) {
        expect(row.ci_low).not.toBeNull();
        expect(row.ci_high).not.toBeNull();
        expect(row.ci_low!).toBeLessThan(row.ci_high!);
      }
      expect(data.sources.some((s) => s.url.startsWith('https://'))).toBe(true);
      expect(data.sources.filter((s) => s.nature === 'hipótese').every((s) => s.url === '')).toBe(true);
    });

    it('CIs de lucro contêm os pontos de referência', () => {
      const byName = Object.fromEntries(reference.policies.map((p: any) => [p.name, p.profit]));
      for (const row of data.policy_ci) {
        const point = byName[row.policy];
        expect(point).toBeDefined();
        expect(row.ci_low_m * 1_000_000).toBeLessThanOrEqual(point + 1);
        expect(row.ci_high_m * 1_000_000).toBeGreaterThanOrEqual(point - 1);
      }
    });

    it('rejeita dataset sem grade autoritativa', () => {
      const bad = cloneRaw();
      bad.meta.grid = [0, 5, 10, 15, 20, 25, 30];
      expect(() => buildLabDataset(bad)).not.toThrow();
      bad.meta.grid = [5, 10, 20, 30];
      expect(() => buildLabDataset(bad)).toThrow(/meta\.grid/);
    });

    it('rejeita platô/artefato e célula sem preset', () => {
      const plateau = cloneRaw();
      plateau.cells[0].points[1].retained = plateau.cells[0].points[0].retained;
      expect(() => buildLabDataset(plateau)).toThrow(/estritamente decrescente/);

      const missingPreset = cloneRaw();
      delete missingPreset.presets.unif20;
      missingPreset.policies = missingPreset.policies.filter(
        (p: { name: string }) => !/uniforme.*20/i.test(p.name),
      );
      expect(() => buildLabDataset(missingPreset)).toThrow(/presets\.unif20/);
    });

    it('rejeita números inválidos e total de cartões incoerente', () => {
      const negative = cloneRaw();
      negative.cells[0].points[0].fee_base = -1;
      expect(() => buildLabDataset(negative)).toThrow(/fee_base/);

      const mismatch = cloneRaw();
      mismatch.meta.n_cards = 1;
      expect(() => buildLabDataset(mismatch)).toThrow(/meta\.n_cards/);
    });

    it('zeroPolicy zera todas as células', () => {
      const zero = zeroPolicy(data.cells);
      expect(Object.keys(zero).length).toBe(data.cells.length);
      for (const cell of data.cells) {
        expect(zero[`${cell.segment}__${cell.category}`]).toBe(0);
      }
    });
  });
});
