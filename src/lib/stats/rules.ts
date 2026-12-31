import { z } from 'zod';

/** With fewer conversions than this per version, a frequentist test's p-value can't be trusted. */
export const MIN_FOR_FREQUENTIST = 10;

/** What a test must reach before its lift and probability are shown, and when it has a winner. */
export const ResultRulesSchema = z.object({
  method: z.enum(['bayesian', 'frequentist']).default('bayesian'),
  minVisitors: z.number().int().min(1).max(1_000_000),
  minConversions: z.number().int().min(1).max(100_000),
  minDays: z.number().int().min(1).max(90),
  confidence: z.number().min(80).max(99.9),
  /** Frequentist only: how often a real difference should be found. */
  power: z.number().min(50).max(99).default(80),
}).refine((r) => r.method === 'bayesian' || r.minConversions >= MIN_FOR_FREQUENTIST);
export type ResultRules = z.infer<typeof ResultRulesSchema>;

export const DEFAULT_RULES: ResultRules = { method: 'bayesian', minVisitors: 10_000, minConversions: 100, minDays: 7, confidence: 95, power: 80 };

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

/** A share as text. Never rounds up to 100%, because no test is certain. */
export const percent = (share: number) => (share > 0.999 ? '>99.9%' : `${(share * 100).toFixed(1)}%`);

/** How a version did against the original. */
export type Verdict = 'won' | 'lost' | 'no clear difference';
