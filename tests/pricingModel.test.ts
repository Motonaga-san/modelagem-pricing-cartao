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
  interpolateChurn,
  interpolateSeries,
  zeroPolicy,
} from '../lib/pricingModel';

const raw = JSON.parse(readFileSync(resolve(process.cwd(), 'public/lab_data.json'), 'utf8'));
const data = buildLabDataset(raw);
const baseEcon: EconParams = {
  interchange: raw.meta.assumptions.interchange * 100,
  revolvingMargin: raw.meta.assumptions.revolve_net_monthly * 100,
  opexPerCard: raw.meta.assumptions.opex_year,
  rewardsMultiplier: 100,
  feeLevel: 100,
  priceSensitivity: 1,
};

const relErr = (value: number, ref: number): number => Math.abs(value - ref) / Math.abs(ref);
const close = (actual: number, expected: number, digits = 6): void => {
  expect(Math.abs(actual - expected)).toBeLessThan(10 ** -digits);
};

const expectedPolicyProfits: Record<string, number> = {
  'Sem reajuste': 22_970_927,
  'Uniforme +10%': 24_274_158,
  'Uniforme +20%': 25_262_357,
  'Uniforme +30%': 25_629_491,
  'Segmentada (ótima)': 26_130_952,
  'Segmentada (churn +3pp máx.)': 25_834_563,
};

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
        for (const d of [0, 5, 10, 15, 20, 25, 30]) {
          const res = evaluateCell(cell, d, baseEcon);
          expect(res.churn).toBeGreaterThanOrEqual(0);
          expect(res.churn).toBeLessThanOrEqual(0.99);
          expect(res.retained).toBeGreaterThanOrEqual(0);
        }
      }
    });

    it('churn é não decrescente com d', () => {
      const ds = [0, 5, 10, 15, 20, 25, 30];
      for (const cell of data.cells) {
        let prev = -1;
        for (const d of ds) {
          const churn = evaluateCell(cell, d, baseEcon).churn;
          expect(churn).toBeGreaterThanOrEqual(prev - 1e-9);
          prev = churn;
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
      const zero = zeroPolicy(data.cells);
      const base = evaluatePolicyTotals(data.cells, zero, baseEcon);
      expect(relErr(base.profit, expectedPolicyProfits['Sem reajuste'])).toBeLessThan(0.0005);

      for (const preset of Object.keys(expectedPolicyProfits)) {
        if (preset === 'Sem reajuste') continue;
        const key = preset as keyof typeof expectedPolicyProfits;
        const map: Record<string, number> = {};
        for (const cell of data.cells) {
          const mapKey: PresetKey = key === 'Sem reajuste' ? 'none' : key === 'Uniforme +10%' ? 'unif10' : key === 'Uniforme +20%' ? 'unif20' : key === 'Uniforme +30%' ? 'unif30' : key === 'Segmentada (ótima)' ? 'seg_opt' : 'seg_guardrail';
          map[`${cell.segment}__${cell.category}`] = cell.preset_d[mapKey] ?? 0;
        }
        const tot = evaluatePolicyTotals(data.cells, map, baseEcon);
        expect(relErr(tot.profit, expectedPolicyProfits[key])).toBeLessThan(0.0005);
      }
    });

    it('decomposição de receita e custo é consistente', () => {
      const map: Record<string, number> = {};
      for (const cell of data.cells) map[`${cell.segment}__${cell.category}`] = 20;
      const t = evaluatePolicyTotals(data.cells, map, baseEcon);
      close(t.revenue, t.feeRev + t.interchangeRev + t.interestRev, 4);
      close(t.cost, t.rewardsCost + t.opexCost, 4);
      close(t.profit, t.revenue - t.cost, 4);
    });

    it('uniforme +30 rompe o guardrail agregado e por célula', () => {
      const map: Record<string, number> = {};
      for (const cell of data.cells) map[`${cell.segment}__${cell.category}`] = 30;
      const rep = guardrailReport(data.cells, map, baseEcon);
      expect(rep.breaches.length).toBeGreaterThan(0);
      expect(rep.aggregateBreached).toBe(true);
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
      const map: Record<string, number> = {};
      for (const cell of data.cells) {
        map[`${cell.segment}__${cell.category}`] = cell.preset_d['seg_guardrail'] ?? 0;
      }
      const rep = guardrailReport(data.cells, map, baseEcon);
      expect(rep.breaches.length).toBe(0);
      expect(rep.maxCellDeltaPp).toBeLessThanOrEqual(MAX_CELL_GUARDRAIL_PP + 1e-6);
    });

    it('sensibilidade alta viola por célula sem necessariamente romper o agregado', () => {
      const map: Record<string, number> = {};
      for (const cell of data.cells) {
        map[`${cell.segment}__${cell.category}`] = cell.preset_d['seg_guardrail'] ?? 0;
      }
      const sens2 = { ...baseEcon, priceSensitivity: 2 };
      const rep = guardrailReport(data.cells, map, sens2);
      expect(rep.breaches.length).toBeGreaterThan(0);
      expect(rep.aggregateBreached).toBe(false);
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
    it('tem 12 células e total de cartões coerente', () => {
      expect(data.cells.length).toBe(12);
      const sum = data.cells.reduce((acc: number, c: CellData) => acc + c.n_cards, 0);
      expect(sum).toBe(data.total_cards);
    });

    it('curvas têm tamanhos iguais e presets dentro do suporte', () => {
      for (const cell of data.cells) {
        expect(cell.curve_d.length).toBe(cell.curve_churn.length);
        expect(cell.curve_d.length).toBeGreaterThan(0);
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

    it('zeroPolicy zera todas as células', () => {
      const zero = zeroPolicy(data.cells);
      expect(Object.keys(zero).length).toBe(data.cells.length);
      for (const cell of data.cells) {
        expect(zero[`${cell.segment}__${cell.category}`]).toBe(0);
      }
    });
  });
});







