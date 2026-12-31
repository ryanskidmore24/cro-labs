import type { EffortEstimate, RoadmapIdea } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { loadDiagnosis, type Diagnosis } from '@/lib/diagnosis/diagnose';
import { bestOf } from '@/lib/stats';
import { progress, rulesFor, verdictOf, type Verdict } from '@/lib/stats/rules';
import { priority, shareWonBack, timing, type Timing } from './estimate';
import { findOpportunities, type Opportunity } from './opportunities';

export interface PastTest {
  id: string;
  name: string;
  path: string | null;
  hypothesis: string | null;
  endedAt: Date | null;
  visitors: number;
  conversions: number;
  /** Relative change of the best version against the original. 0.1 = +10%. */
  lift: number | null;
  low: number | null;
  high: number | null;
  probability: number | null;
  /** Too little data by the test's own rules: then its lift only counts, lightly, for estimates. */
  outcome: Verdict | 'not enough data';
  gapLift: number | null;
}

/** Every test that ran to its end, with its saved result. New ideas and estimates build on these. */
export async function pastTests(organizationId: string): Promise<PastTest[]> {
  const tests = await prisma.test.findMany({
    where: { organizationId, endedAt: { not: null }, startedAt: { not: null } },
    include: { idea: { select: { gapLift: true } }, results: true, organization: { select: { resultRules: true } } },
    orderBy: { endedAt: 'desc' },
    take: 100,
  });
  return tests.map((t) => {
    const best = bestOf(t.results);
    const rules = rulesFor(t.resultRules, t.organization.resultRules);
    const { ready } = progress(rules, t, t.results);
    let path: string | null = null;
    try { path = t.targetUrl && new URL(t.targetUrl).pathname; } catch { /* an old test without a full address */ }
    const share = (value: number | null | undefined) => (value == null ? null : value / 100);
    return {
      id: t.id, name: t.name, path, hypothesis: t.hypothesis, endedAt: t.endedAt,
      visitors: t.results.reduce((n, r) => n + r.impressions, 0),
      conversions: t.results.reduce((n, r) => n + r.conversions, 0),
      lift: share(best?.liftPercent), low: share(best?.credibleIntervalLow), high: share(best?.credibleIntervalHigh),
      probability: best?.bayesianProbability ?? null, outcome: ready ? verdictOf(best?.bayesianProbability, rules.confidence) : 'not enough data', gapLift: t.idea?.gapLift ?? null,
    };
  });
}

export interface RoadmapRow {
  opportunity: Opportunity;
  /** Null while nobody has written an idea for it. */
  idea: RoadmapIdea | null;
  effort: EffortEstimate;
  score: number;
  timing: Timing;
}

export interface Roadmap {
  diagnosis: Diagnosis;
  rows: RoadmapRow[];
  /** Ideas being tested or already done. */
  started: Array<RoadmapIdea & { test: { name: string; status: string } | null }>;
  past: PastTest[];
  learned: { share: number; tests: number };
  sessions: number;
  currency: string | null;
}

export async function loadRoadmap(organizationId: string, days: number): Promise<Roadmap> {
  const [diagnosis, ideas, past, lastOrder] = await Promise.all([
    loadDiagnosis(organizationId, days),
    prisma.roadmapIdea.findMany({ where: { organizationId, status: { not: 'DISMISSED' } }, include: { test: { select: { name: true, status: true } } }, orderBy: { createdAt: 'desc' } }),
    pastTests(organizationId),
    prisma.order.findFirst({ where: { organizationId }, orderBy: { placedAt: 'desc' }, select: { currency: true } }),
  ]);
  const opportunities = await findOpportunities(diagnosis, days);
  const learned = shareWonBack(past.flatMap((t) => (t.gapLift !== null && t.lift !== null ? [{ gapLift: t.gapLift, lift: t.lift, conversions: t.conversions }] : [])));

  const rows = opportunities.flatMap((o) => {
    const open = ideas.filter((i) => i.opportunity === o.key && i.status === 'OPEN');
    return (open.length ? open : [null]).map((idea): RoadmapRow => {
      const effort = idea?.effort ?? 'MEDIUM';
      return {
        opportunity: o, idea, effort, score: priority(o.revenuePerMonth, o.evidence, effort),
        timing: timing({ ...o.page, gapLift: o.gapLift ?? 0, share: learned.share, evidence: o.evidence }),
      };
    });
  });
  return {
    diagnosis, past, learned,
    rows: rows.sort((a, b) => b.score - a.score),
    started: ideas.filter((i) => i.status === 'TESTING' || i.status === 'DONE'),
    sessions: diagnosis.cells.reduce((n, c) => n + c.sessions, 0),
    currency: lastOrder?.currency ?? null,
  };
}
