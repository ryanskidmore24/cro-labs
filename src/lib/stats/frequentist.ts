import { chiSquareUpperTail } from './srm';

/** Two-tailed p-value for a z-score. */
const twoTailed = (z: number) => chiSquareUpperTail(z * z, 1);

/** The z-score that leaves `tail` above it, for tails below one half. */
export function zFor(tail: number): number {
  let low = 0;
  let high = 40;
  for (let i = 0; i < 100; i++) {
    const mid = (low + high) / 2;
    if (twoTailed(mid) / 2 > tail) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

/** Šidák: with several variants, the chance that at least one looks this good by luck alone. */
const forAll = (p: number, comparisons: number) => -Math.expm1(comparisons * Math.log1p(-p));
const forEach = (alpha: number, comparisons: number) => -Math.expm1(Math.log1p(-alpha) / comparisons);

export interface Group {
  visitors: number;
  conversions: number;
}

export interface RateTest {
  /** Relative change against the original: 0.1 = +10%. */
  lift: number;
  /** Interval for the lift. Null when the original has too few conversions to give one. */
  interval: [low: number, high: number] | null;
  /** Two-tailed, corrected for the number of variants. */
  pValue: number;
}

/**
 * Two-tailed Welch test on two conversion rates. The interval is Fieller's, so it
 * leaves out 0 exactly when the difference is significant.
 */
export function compareRates(control: Group, variant: Group, confidence: number, comparisons = 1): RateTest | null {
  if (!(control.visitors > 0) || !(variant.visitors > 0) || control.conversions <= 0) return null;
  const a = control.conversions / control.visitors;
  const b = variant.conversions / variant.visitors;
  const va = (a * (1 - a)) / control.visitors;
  const vb = (b * (1 - b)) / variant.visitors;
  if (va + vb <= 0) return null;

  const p = twoTailed((b - a) / Math.sqrt(va + vb));
  const z2 = zFor(forEach(1 - confidence / 100, comparisons) / 2) ** 2;
  const bottom = a * a - z2 * va;
  const root = Math.sqrt(Math.max(0, (a * b) ** 2 - bottom * (b * b - z2 * vb)));
  return {
    lift: b / a - 1,
    interval: bottom > 0 ? [Math.max(0, (a * b - root) / bottom) - 1, (a * b + root) / bottom - 1] : null,
    pValue: p >= 1 ? 1 : forAll(p, comparisons),
  };
}

/** The smallest real improvement this many visitors would usually detect. Null if none would. */
export function detectableLift(control: Group, variantVisitors: number, confidence: number, power: number, comparisons = 1): number | null {
  const a = control.conversions / control.visitors;
  if (!(a > 0) || a >= 1 || !(variantVisitors > 0)) return null;
  const z = zFor(forEach(1 - confidence / 100, comparisons) / 2) + zFor(1 - power / 100);
  const most = 1 / a - 1;
  const detects = (lift: number) => {
    const b = a * (1 + lift);
    return b - a >= z * Math.sqrt((a * (1 - a)) / control.visitors + (b * (1 - b)) / variantVisitors);
  };
  if (!detects(most)) return null;
  let low = 0;
  let high = most;
  for (let i = 0; i < 60; i++) {
    const mid = (low + high) / 2;
    if (detects(mid)) high = mid;
    else low = mid;
  }
  return high;
}
