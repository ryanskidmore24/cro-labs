import { expect, it } from 'vitest';
import { compareRates, detectableLift, zFor } from '@/lib/stats/frequentist';

const g = (conversions: number, visitors: number) => ({ conversions, visitors });

it('matches reference values worked out separately', () => {
  expect(zFor(0.025)).toBeCloseTo(1.95996, 4);
  expect(zFor(0.0005)).toBeCloseTo(3.29053, 4);
  const cases = [
    [g(500, 10_000), g(570, 10_000), 1, 0.14, 0.014421, 0.282343, 0.0278156],
    [g(500, 10_000), g(560, 10_000), 1, 0.12, -0.003952, 0.260422, 0.0582353],
    [g(500, 10_000), g(560, 10_000), 3, 0.12, -0.029213, 0.293743, 0.1647292],
    [g(100, 2000), g(60, 2100), 1, -0.428571, -0.591085, -0.222771, 0.0004244],
  ] as const;
  for (const [control, variant, comparisons, lift, low, high, p] of cases) {
    const r = compareRates(control, variant, 95, comparisons)!;
    expect(r.lift).toBeCloseTo(lift, 5);
    expect(r.interval![0]).toBeCloseTo(low, 4);
    expect(r.interval![1]).toBeCloseTo(high, 4);
    expect(r.pValue).toBeCloseTo(p, 5);
  }
  expect(detectableLift(g(500, 10_000), 10_000, 95, 80)).toBeCloseTo(0.179836, 4);
});

it('says nothing without conversions or visitors to compare', () => {
  expect(compareRates(g(0, 1000), g(20, 1000), 95)).toBeNull();
  expect(compareRates(g(20, 1000), g(0, 0), 95)).toBeNull();
  expect(compareRates(g(100, 1000), g(100, 1000), 95)).toMatchObject({ lift: 0, pValue: 1 });
  expect(compareRates(g(1, 1000), g(20, 1000), 95)!.interval).toBeNull();
  expect(detectableLift(g(2, 4), 4, 95, 80)).toBeNull();
});

it('calls about 5 in 100 false winners or losers, and finds the detectable lift about 80 times in 100', () => {
  let seed = 7;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const draw = (n: number, rate: number) => { let c = 0; for (let i = 0; i < n; i++) if (random() < rate) c++; return g(c, n); };
  const share = (rate: number) => {
    let hits = 0;
    for (let i = 0; i < 3000; i++) {
      const r = compareRates(draw(2000, 0.1), draw(2000, rate), 95)!;
      const significant = r.pValue < 0.05;
      if (significant) hits++;
      // The interval and the p-value always agree
      if (significant !== (r.interval![0] > 0 || r.interval![1] < 0)) throw new Error('disagree');
    }
    return hits / 3000;
  };
  const same = share(0.1);
  expect(same).toBeGreaterThan(0.038);
  expect(same).toBeLessThan(0.062);
  const better = share(0.1 * (1 + detectableLift(g(200, 2000), 2000, 95, 80)!));
  expect(better).toBeGreaterThan(0.77);
  expect(better).toBeLessThan(0.83);
});
