import { z } from 'zod';

/** What a test must reach before its lift and probability are shown, and when it has a winner. */
export const ResultRulesSchema = z.object({
  minVisitors: z.number().int().min(1).max(1_000_000),
  minConversions: z.number().int().min(1).max(100_000),
  minDays: z.number().int().min(1).max(90),
  confidence: z.number().min(80).max(99.9),
});
export type ResultRules = z.infer<typeof ResultRulesSchema>;

export const DEFAULT_RULES: ResultRules = { minVisitors: 10_000, minConversions: 100, minDays: 7, confidence: 95 };

/** A test's own rules, else the workspace's, else the defaults. */
export function rulesFor(test: unknown, workspace: unknown): ResultRules {
  for (const saved of [test, workspace]) {
    const rules = ResultRulesSchema.safeParse(saved);
    if (rules.success) return rules.data;
  }
  return DEFAULT_RULES;
}

export interface Progress {
  ready: boolean;
  /** The version furthest behind: every version has to reach the minimum. */
  visitors: number;
  conversions: number;
  /** Full days since launch, up to the end of the test. */
  days: number;
}

export function progress(
  rules: ResultRules,
  test: { startedAt: Date | null; endedAt: Date | null },
  versions: Array<{ impressions: number; conversions: number }>,
  now = new Date(),
): Progress {
  const lowest = (key: 'impressions' | 'conversions') => (versions.length > 1 ? Math.min(...versions.map((v) => v[key])) : 0);
  const visitors = lowest('impressions');
  const conversions = lowest('conversions');
  const days = test.startedAt ? Math.floor(((test.endedAt ?? now).getTime() - test.startedAt.getTime()) / 86_400_000) : 0;
  return {
    ready: visitors >= rules.minVisitors && conversions >= rules.minConversions && days >= rules.minDays,
    visitors, conversions, days,
  };
}

export type Verdict = 'won' | 'lost' | 'no clear difference';

/** How the best version did against the original, for a test that is ready. */
export function verdictOf(probability: number | null | undefined, confidence: number): Verdict {
  if (probability == null) return 'no clear difference';
  const needed = confidence / 100;
  // 1 - 0.95 is slightly more than 0.05 in floating point
  return probability >= needed ? 'won' : probability <= 1 - needed + 1e-9 ? 'lost' : 'no clear difference';
}
