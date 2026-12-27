import type { EffortEstimate } from '@prisma/client';

/** The arithmetic behind the ranking. Nothing here is guessed by an AI. */

export const MAX_WEEKS = 6;

/**
 * Before any test has finished, assume a change wins back this much of the gap.
 * It is a cautious starting point, not a measurement, and is shown as an assumption.
 */
export const STARTING_SHARE = 0.33;
/** How many finished tests it takes for their results to count as much as the starting point. */
const STARTING_WEIGHT = 5;

/** Visitors each version needs to detect this relative improvement: 95% confidence, 80% power. */
export function visitorsPerVersion(rate: number, lift: number): number | null {
  const better = rate * (1 + lift);
  if (!(rate > 0) || !(lift > 0) || better >= 1) return null;
  return Math.ceil(((1.96 + 0.8416) ** 2 * (rate * (1 - rate) + better * (1 - better))) / (better - rate) ** 2);
}

/** Two versions, half the visitors each. Always whole weeks, because weekdays and weekends differ. */
export function weeksNeeded(rate: number, lift: number, visitorsPerWeek: number): number | null {
  const n = visitorsPerVersion(rate, lift);
  return n === null || visitorsPerWeek <= 0 ? null : Math.max(1, Math.ceil((2 * n) / visitorsPerWeek));
}

/** The smallest improvement a test can detect in this many weeks. */
export function liftWithin(weeks: number, rate: number, visitorsPerWeek: number): number | null {
  if (!(rate > 0) || rate >= 1) return null;
  let low = 0;
  let high = 1 / rate - 1;
  for (let i = 0; i < 50; i++) {
    const lift = (low + high) / 2;
    if (((visitorsPerVersion(rate, lift) ?? Infinity) * 2) / visitorsPerWeek <= weeks) high = lift;
    else low = lift;
  }
  return high >= (1 / rate - 1) * 0.999 ? null : high;
}

export interface Finished {
  /** What closing the whole gap would have added, and what the test showed. 0.1 = +10%. */
  gapLift: number;
  lift: number;
  conversions: number;
}

/** What share of a gap a change is likely to win back, learned from finished tests. */
export function shareWonBack(finished: Finished[]): { share: number; tests: number } {
  let total = STARTING_SHARE * STARTING_WEIGHT;
  let weight = STARTING_WEIGHT;
  const usable = finished.filter((f) => f.gapLift > 0);
  for (const f of usable) {
    const trust = Math.min(1, f.conversions / 200); // small tests say little
    total += trust * Math.min(1.5, Math.max(-0.5, f.lift / f.gapLift));
    weight += trust;
  }
  return { share: Math.min(1, Math.max(0.05, total / weight)), tests: usable.length };
}

const EFFORT_WEIGHT: Record<EffortEstimate, number> = { LOW: 1, MEDIUM: 2, HIGH: 3 };

/** Revenue at stake × (0.5 + evidence ÷ 6) ÷ effort. Evidence runs from 0 to 3. */
export const priority = (revenuePerMonth: number, evidence: number, effort: EffortEstimate) =>
  (revenuePerMonth * (0.5 + evidence / 6)) / EFFORT_WEIGHT[effort];

export interface Timing {
  weeks: number | null;
  /** Set when a test would take too long, with what to do instead. */
  advice: string | null;
}

export function timing(p: { rate: number; gapLift: number; share: number; visitorsPerWeek: number; evidence: number }): Timing {
  const weeks = weeksNeeded(p.rate, Math.min(1, p.gapLift * p.share), p.visitorsPerWeek);
  if (weeks === null) return { weeks: null, advice: 'Too few orders from this page to estimate how long a test would take.' };
  if (weeks <= MAX_WEEKS) return { weeks, advice: null };
  const needed = liftWithin(MAX_WEEKS, p.rate, p.visitorsPerWeek);
  if (needed !== null && needed <= p.gapLift) {
    return { weeks, advice: `Make a bolder change: to finish in ${MAX_WEEKS} weeks it must win back ${Math.ceil((needed / p.gapLift) * 100)}% of the gap.` };
  }
  return {
    weeks,
    advice: p.evidence >= 2
      ? 'Too few visitors for a test here. The evidence is strong enough to make the change directly and watch the numbers.'
      : 'Too few visitors for a test on this page alone. Test the same change on all similar pages at once.',
  };
}
