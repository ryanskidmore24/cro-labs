/**
 * Sample ratio mismatch: did visitors split between variants the way the test
 * was set up? If not, something is broken (a variant that fails to load, bots,
 * tracking loss) and the results can't be trusted, however good they look.
 */
export interface SplitCheck {
  /** `not_enough_data` until every variant is expected to have at least 5 visitors. */
  status: 'ok' | 'mismatch' | 'not_enough_data';
  pValue: number | null;
}

/** Results are checked repeatedly while a test runs, so use a strict threshold to avoid false alarms. */
const MISMATCH_P = 0.001;

export function checkSplit(groups: Array<{ visitors: number; weight: number }>): SplitCheck {
  const total = groups.reduce((sum, g) => sum + g.visitors, 0);
  const totalWeight = groups.reduce((sum, g) => sum + g.weight, 0);
  const expected = groups.map((g) => (totalWeight > 0 ? (total * g.weight) / totalWeight : 0));
  if (groups.length < 2 || expected.some((e) => e < 5)) return { status: 'not_enough_data', pValue: null };

  const chiSquare = groups.reduce((sum, g, i) => sum + (g.visitors - expected[i]) ** 2 / expected[i], 0);
  const pValue = chiSquareUpperTail(chiSquare, groups.length - 1);
  return { status: pValue < MISMATCH_P ? 'mismatch' : 'ok', pValue };
}

/** P(X > x) for a chi-square distribution with a whole number of degrees of freedom. */
export function chiSquareUpperTail(x: number, df: number): number {
  if (x <= 0) return 1;
  const half = x / 2;
  // Closed form, built up two degrees of freedom at a time.
  let term: number;
  let p: number;
  let k: number;
  if (df % 2 === 0) {
    term = Math.exp(-half);
    p = term;
    k = 2;
  } else {
    p = erfc(Math.sqrt(half));
    term = Math.sqrt(half / Math.PI) * 2 * Math.exp(-half);
    k = 1;
    if (df === 1) return p;
    p += term;
    k = 3;
  }
  while (k < df) {
    term *= half / (k / 2);
    p += term;
    k += 2;
  }
  return Math.min(1, p);
}

/** Complementary error function (Numerical Recipes, relative error below 1.2e-7). */
function erfc(z: number): number {
  const t = 1 / (1 + 0.5 * z);
  const poly = [1.00002368, 0.37409196, 0.09678418, -0.18628806, 0.27886807, -1.13520398, 1.48851587, -0.82215223, 0.17087277];
  const sum = poly.reduceRight((acc, c) => acc * t + c, 0);
  return t * Math.exp(-z * z - 1.26551223 + t * sum);
}
