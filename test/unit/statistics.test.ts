import { describe, expect, it } from 'vitest';
import { calculateBayesianProbability, calculateRevenueTest, checkGuardrails } from '@/lib/stats/bayesian';
import { checkSplit, chiSquareUpperTail } from '@/lib/stats/srm';

describe('uneven split check', () => {
  // Critical values from standard chi-square tables
  it.each([
    [3.841, 1, 0.05],
    [6.635, 1, 0.01],
    [10.828, 1, 0.001],
    [5.991, 2, 0.05],
    [7.815, 3, 0.05],
    [16.266, 3, 0.001],
    [9.488, 4, 0.05],
    [11.07, 5, 0.05],
  ])('chi-square %f with %i degrees of freedom gives p=%f', (x, df, p) => {
    expect(chiSquareUpperTail(x, df)).toBeCloseTo(p, 4);
  });

  const check = (a: number, b: number, wa = 50, wb = 50) =>
    checkSplit([{ visitors: a, weight: wa }, { visitors: b, weight: wb }]).status;

  it('warns on a split that chance does not explain', () => {
    expect(check(5000, 4500)).toBe('mismatch');
    expect(check(600, 400)).toBe('mismatch');
    expect(check(100, 0)).toBe('mismatch');
  });

  it('accepts normal variation, and planned uneven splits', () => {
    expect(check(5000, 4900)).toBe('ok');
    expect(check(52, 48)).toBe('ok');
    expect(check(9000, 1000, 90, 10)).toBe('ok');
    expect(check(5000, 5000, 90, 10)).toBe('mismatch');
  });

  it('waits for enough visitors', () => {
    expect(check(0, 0)).toBe('not_enough_data');
    expect(check(7, 1)).toBe('not_enough_data');
  });
});

describe('Bayesian conversion test', () => {
  it('matches the known answer for a clear winner', () => {
    // 10% vs 12% on 5,000 each: z = 3.2, so about 99.93% by the normal approximation
    const r = calculateBayesianProbability(500, 5000, 600, 5000);
    expect(r.probabilityOfBeatingControl).toBeGreaterThan(0.998);
    expect(r.expectedLift).toBeCloseTo(0.2, 1);
    expect(r.liftCI[0]).toBeGreaterThan(0);
    expect(r.liftCI[0]).toBeLessThan(0.2);
    expect(r.liftCI[1]).toBeGreaterThan(0.2);
  });

  it('matches the normal approximation for a close call', () => {
    // 10% vs 11% on 2,000 each: z = 1.032, one-sided p = 0.849
    expect(calculateBayesianProbability(200, 2000, 220, 2000).probabilityOfBeatingControl).toBeCloseTo(0.849, 1);
  });

  it('gives even odds for identical results, and mirrors when swapped', () => {
    expect(calculateBayesianProbability(100, 1000, 100, 1000).probabilityOfBeatingControl).toBeCloseTo(0.5, 1);
    const ab = calculateBayesianProbability(100, 1000, 130, 1000).probabilityOfBeatingControl;
    const ba = calculateBayesianProbability(130, 1000, 100, 1000).probabilityOfBeatingControl;
    expect(ab + ba).toBeCloseTo(1, 1);
  });

  it('copes with no conversions', () => {
    const r = calculateBayesianProbability(0, 100, 0, 100);
    for (const n of [r.probabilityOfBeatingControl, r.expectedLift, ...r.liftCI]) expect(Number.isFinite(n)).toBe(true);
  });
});

describe('revenue test and guardrails', () => {
  it('favors the variant that clearly earns more', () => {
    const spread = (mean: number) => Array.from({ length: 300 }, (_, i) => mean + (i % 21) - 10);
    expect(calculateRevenueTest(spread(50), spread(60)).probabilityVariantWins).toBeGreaterThan(0.99);
  });

  it('does not call a guardrail violated, or passed, without data', () => {
    const [aov] = checkGuardrails([{ metric: 'AOV', operator: 'GTE', threshold: -0.05 }] as never, {}, {});
    expect(aov.currentValue).toBeNull();
    expect(aov.violated).toBe(false);
  });
});
