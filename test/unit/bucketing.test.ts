import { describe, expect, it } from 'vitest';
import { assignVariant } from '@/lib/experiments/bucketing';
import { checkSplit } from '@/lib/stats/srm';

const variants = (...weights: number[]) => weights.map((weight, i) => ({ id: `variant-${i}`, weight }));
const visitors = Array.from({ length: 40_000 }, (_, i) => `lx${(i * 7919).toString(36)}v${i}`);

function split(trafficPercent: number, weights: number[], ids = visitors) {
  const test = { id: 'test-1', trafficPercent, variants: variants(...weights) };
  const counts = weights.map(() => 0);
  for (const id of ids) {
    const v = assignVariant(id, test);
    if (v) counts[test.variants.indexOf(v)]++;
  }
  return counts;
}

describe('bucketing', () => {
  it.each([
    [100, [50, 50]],
    [100, [90, 10]],
    [100, [1, 1]],
    [50, [50, 50, 50]],
    // Regression: with a single hash, low traffic and many variants gave a lopsided split
    [5, [50, 50, 50, 50]],
  ])('splits %i%% of traffic over weights %j as planned', (percent, weights) => {
    const counts = split(percent, weights);
    const total = counts.reduce((a, b) => a + b);
    expect(total / visitors.length).toBeCloseTo(percent / 100, 1);
    expect(checkSplit(counts.map((visitors, i) => ({ visitors, weight: weights[i] }))).status).toBe('ok');
  });

  it('gives a visitor the same variant every time, whatever order the variants arrive in', () => {
    const test = { id: 'test-1', trafficPercent: 100, variants: variants(50, 50, 50) };
    const reversed = { ...test, variants: [...test.variants].reverse() };
    for (const id of visitors.slice(0, 500)) {
      expect(assignVariant(id, reversed)?.id).toBe(assignVariant(id, test)?.id);
    }
  });

  it('assigns independently between tests', () => {
    const a = { id: 'test-a', trafficPercent: 100, variants: variants(50, 50) };
    const inVariantOfA = visitors.filter((id) => assignVariant(id, a)?.id === 'variant-1');
    const counts = split(100, [50, 50], inVariantOfA);
    expect(checkSplit(counts.map((visitors) => ({ visitors, weight: 50 }))).status).toBe('ok');
  });

  it('assigns nobody when no traffic or no weight is set', () => {
    expect(split(0, [50, 50])).toEqual([0, 0]);
    expect(split(100, [0, 0])).toEqual([0, 0]);
  });
});
