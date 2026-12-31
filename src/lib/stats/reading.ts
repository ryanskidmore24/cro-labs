import { compareRates, detectableLift } from './frequentist';
import type { ResultRules, Verdict } from './rules';
import type { VariantResultSummary } from './types';

/** What every version's counts say, whichever method the test uses. Lifts are shares: 0.1 = +10%. */
export interface Version {
  id: string;
  isControl: boolean;
  impressions: number;
  conversions: number;
  bayesian: { probability: number; lift: number; low: number; high: number } | null;
}

export interface Reading {
  id: string;
  lift: number;
  low: number | null;
  high: number | null;
  /** Bayesian: the chance of beating the original. Frequentist: the confidence that the two differ. 0 to 1. */
  certainty: number;
  verdict: Verdict;
}

export const fromSummary = (v: VariantResultSummary): Version => ({
  id: v.variantId, isControl: v.isControl, impressions: v.impressions, conversions: v.conversions,
  bayesian: v.bayesian && { probability: v.bayesian.probabilityOfBeatingControl, lift: v.bayesian.expectedLift, low: v.bayesian.liftCI[0], high: v.bayesian.liftCI[1] },
});

/** Prisma `results` argument that loads what `fromSaved` needs. */
export const SAVED_RESULTS = { include: { variant: { select: { isControl: true } } } } as const;

export interface SavedResult {
  variantId: string;
  impressions: number;
  conversions: number;
  bayesianProbability: number | null;
  liftPercent: number | null;
  credibleIntervalLow: number | null;
  credibleIntervalHigh: number | null;
  variant: { isControl: boolean };
}

export const fromSaved = (r: SavedResult): Version => ({
  id: r.variantId, isControl: r.variant.isControl, impressions: r.impressions, conversions: r.conversions,
  bayesian: r.bayesianProbability === null || r.liftPercent === null ? null : {
    probability: r.bayesianProbability, lift: r.liftPercent / 100, low: (r.credibleIntervalLow ?? r.liftPercent) / 100, high: (r.credibleIntervalHigh ?? r.liftPercent) / 100,
  },
});

const group = (v: Version) => ({ visitors: v.impressions, conversions: v.conversions });

/** One reading per variant that can be compared with the original. */
export function readings(rules: ResultRules, versions: Version[]): Reading[] {
  const needed = rules.confidence / 100;
  const variants = versions.filter((v) => !v.isControl);

  if (rules.method === 'bayesian') {
    return variants.flatMap(({ id, bayesian: b }) => b ? [{
      id, lift: b.lift, low: b.low, high: b.high, certainty: b.probability,
      // 1 - 0.95 is slightly more than 0.05 in floating point
      verdict: b.probability >= needed ? 'won' as const : b.probability <= 1 - needed + 1e-9 ? 'lost' as const : 'no clear difference' as const,
    }] : []);
  }

  const control = versions.find((v) => v.isControl);
  return variants.flatMap((v) => {
    const test = control && compareRates(group(control), group(v), rules.confidence, variants.length);
    if (!test) return [];
    const certainty = 1 - test.pValue;
    return [{
      id: v.id, lift: test.lift, low: test.interval?.[0] ?? null, high: test.interval?.[1] ?? null, certainty,
      verdict: certainty < needed ? 'no clear difference' as const : test.lift > 0 ? 'won' as const : 'lost' as const,
    }];
  });
}

/** The version to show first: a winner if there is one, then the most promising. */
export function bestReading(rules: ResultRules, versions: Version[]): Reading | null {
  const score = (r: Reading) => (rules.method === 'bayesian' ? r.certainty : r.lift);
  return readings(rules, versions).reduce<Reading | null>((best, r) => {
    if (!best) return r;
    const wins = Number(r.verdict === 'won') - Number(best.verdict === 'won');
    return wins > 0 || (wins === 0 && score(r) > score(best)) ? r : best;
  }, null);
}

/** The smallest improvement that every variant had enough visitors to detect. */
export function detectable(rules: ResultRules, versions: Version[]): number | null {
  const control = versions.find((v) => v.isControl);
  const variants = versions.filter((v) => !v.isControl);
  if (!control || variants.length === 0) return null;
  return detectableLift(group(control), Math.min(...variants.map((v) => v.impressions)), rules.confidence, rules.power, variants.length);
}
