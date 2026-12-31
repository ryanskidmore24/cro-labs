import { expect, it } from 'vitest';
import { bestResult } from '@/lib/stats';
import { DEFAULT_RULES, progress, rulesFor, verdictOf } from '@/lib/stats/rules';

const DAY = 86_400_000;
const now = new Date('2027-01-31T12:00:00Z');
const ago = (days: number) => new Date(now.getTime() - days * DAY);
const rules = { minVisitors: 1000, minConversions: 50, minDays: 7, confidence: 95 };
const v = (impressions: number, conversions: number, bayesianProbability: number | null = null) => ({ impressions, conversions, bayesianProbability });

it('is ready only when every version and the running time reach the minimums', () => {
  const at = (days: number, ...versions: ReturnType<typeof v>[]) => progress(rules, { startedAt: ago(days), endedAt: null }, versions, now);
  expect(at(7, v(1000, 50), v(1200, 70))).toEqual({ ready: true, visitors: 1000, conversions: 50, days: 7 });
  expect(at(6.99, v(1000, 50), v(1200, 70)).ready).toBe(false);
  expect(at(7, v(999, 50), v(9000, 70)).ready).toBe(false);
  expect(at(7, v(1000, 49), v(1200, 700)).ready).toBe(false);
  expect(at(30).ready).toBe(false);
  expect(progress(rules, { startedAt: null, endedAt: null }, [v(1000, 50), v(1000, 50)], now).ready).toBe(false);
  // The clock stops when the test ends
  expect(progress(rules, { startedAt: ago(30), endedAt: ago(27) }, [v(1000, 50), v(1000, 50)], now)).toMatchObject({ ready: false, days: 3 });
});

it("follows the test's rules, then the workspace's, then the defaults", () => {
  const own = { ...rules, minDays: 14 };
  expect(rulesFor(own, rules)).toEqual(own);
  expect(rulesFor(null, rules)).toEqual(rules);
  expect(rulesFor(null, null)).toEqual(DEFAULT_RULES);
  expect(rulesFor({ minVisitors: 'many' }, rules)).toEqual(rules);
});

it('calls a winner or loser at the chosen confidence', () => {
  expect([0.95, 0.94, 0.05, 0.06, null].map((p) => verdictOf(p, 95))).toEqual(['won', 'no clear difference', 'lost', 'no clear difference', 'no clear difference']);
  expect(verdictOf(0.95, 99)).toBe('no clear difference');
});

it('gives lists nothing until then', () => {
  const test = { startedAt: ago(400), endedAt: ago(380), resultRules: null, results: [v(1000, 50), v(1000, 80, 0.99)] };
  expect(bestResult(test, rules)?.bayesianProbability).toBe(0.99);
  expect(bestResult(test, null)).toBeNull();
});
