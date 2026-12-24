export {
  calculateBayesianProbability,
  calculateRevenueTest,
  estimateTimeToSignificance,
  checkGuardrails,
} from './bayesian';

export type {
  BayesianResult,
  RevenueTestResult,
  TimeEstimate,
  GuardrailCheck,
  VariantResultSummary,
  TestResultSummary,
  AutoPromotionDecision,
  AutoPromotionConfig,
} from './types';

import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { checkSplit } from './srm';
import {
  calculateBayesianProbability,
  calculateRevenueTest,
  estimateTimeToSignificance,
  checkGuardrails,
} from './bayesian';
import type {
  TestResultSummary,
  VariantResultSummary,
  AutoPromotionConfig,
  AutoPromotionDecision,
} from './types';

// ---------------------------------------------------------------------------
// computeTestResults — counts unique visitors in the DB, runs Bayesian analysis
// ---------------------------------------------------------------------------

interface VariantTotals {
  visitors: number;
  converters: number;
  orders: number;
  revenue: number;
  /** Total spend of each visitor who bought something. */
  revenues: number[];
}

const NO_TOTALS: VariantTotals = { visitors: 0, converters: 0, orders: 0, revenue: 0, revenues: [] };

/**
 * Every number is per unique visitor. Someone who loads the page ten times is
 * one visitor, and someone who converts three times is one conversion. A
 * conversion only counts for a visitor who was recorded seeing that variant.
 */
async function countVisitors(testId: string): Promise<Map<string, VariantTotals>> {
  const rows = await prisma.$queryRaw<Array<VariantTotals & { variantId: string }>>`
    WITH exposed AS (
      SELECT DISTINCT variant_id, visitor_id
      FROM test_events
      WHERE test_id = ${testId}::uuid AND event_type = 'IMPRESSION'
    ), converted AS (
      SELECT variant_id, visitor_id, SUM(revenue) AS revenue, COUNT(revenue) AS orders
      FROM test_events
      WHERE test_id = ${testId}::uuid AND event_type = 'CONVERSION'
      GROUP BY variant_id, visitor_id
    )
    SELECT
      e.variant_id::text AS "variantId",
      COUNT(*)::int AS "visitors",
      COUNT(c.visitor_id)::int AS "converters",
      COALESCE(SUM(c.orders), 0)::int AS "orders",
      COALESCE(SUM(c.revenue), 0)::float8 AS "revenue",
      COALESCE(ARRAY_AGG(c.revenue) FILTER (WHERE c.revenue > 0), '{}') AS "revenues"
    FROM exposed e
    LEFT JOIN converted c ON c.variant_id = e.variant_id AND c.visitor_id = e.visitor_id
    GROUP BY e.variant_id
  `;
  return new Map(rows.map(({ variantId, ...totals }) => [variantId, totals]));
}

/** Average order value, or undefined when nobody has bought. */
const aovOf = (t: VariantTotals): Record<string, number> => (t.orders > 0 ? { AOV: t.revenue / t.orders } : {});

export async function computeTestResults(testId: string): Promise<TestResultSummary> {
  const test = await prisma.test.findUniqueOrThrow({
    where: { id: testId },
    include: {
      variants: { orderBy: [{ isControl: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }] },
      guardrailMetrics: true,
    },
  });
  const totals = await countVisitors(testId);

  const controlVariant = test.variants.find((v) => v.isControl);
  if (!controlVariant) throw new Error(`Test ${testId} has no control variant`);
  const control = totals.get(controlVariant.id) ?? NO_TOTALS;

  const variants: VariantResultSummary[] = test.variants.map((variant) => {
    const t = totals.get(variant.id) ?? NO_TOTALS;
    const comparable = !variant.isControl && control.visitors > 0 && t.visitors > 0;

    return {
      variantId: variant.id,
      variantName: variant.name,
      isControl: variant.isControl,
      impressions: t.visitors,
      conversions: t.converters,
      conversionRate: t.visitors > 0 ? t.converters / t.visitors : 0,
      revenue: t.revenue,
      revenuePerVisitor: t.visitors > 0 ? t.revenue / t.visitors : 0,
      aov: t.orders > 0 ? t.revenue / t.orders : 0,
      bayesian: comparable
        ? calculateBayesianProbability(control.converters, control.visitors, t.converters, t.visitors)
        : null,
      revenueBayesian:
        comparable && control.revenues.length > 0 && t.revenues.length > 0
          ? calculateRevenueTest(control.revenues, t.revenues)
          : null,
    };
  });

  const challenger = variants.find((v) => !v.isControl);

  return {
    testId: test.id,
    testName: test.name,
    status: test.status,
    primaryKpi: test.primaryKpi,
    variants,
    split: checkSplit(
      test.variants.map((v) => ({ visitors: totals.get(v.id)?.visitors ?? 0, weight: v.trafficWeight })),
    ),
    guardrails: checkGuardrails(
      test.guardrailMetrics,
      aovOf(control),
      aovOf((challenger && totals.get(challenger.variantId)) ?? NO_TOTALS),
    ),
    timeEstimate: challenger
      ? estimateTimeToSignificance({
          controlConversions: control.converters,
          controlTrials: control.visitors,
          variantConversions: challenger.conversions,
          variantTrials: challenger.impressions,
          daysRunning: test.startedAt ? Math.max(1, (Date.now() - test.startedAt.getTime()) / 86400000) : 1,
        })
      : null,
  };
}

/** Compute a test's results and save them, one row per variant. */
export async function saveTestResults(testId: string): Promise<TestResultSummary> {
  const summary = await computeTestResults(testId);
  const computedAt = new Date();

  await prisma.$transaction(
    summary.variants.map((v) => {
      const data = {
        impressions: v.impressions,
        conversions: v.conversions,
        revenue: v.revenue,
        aov: v.aov,
        bayesianProbability: v.bayesian?.probabilityOfBeatingControl ?? null,
        // Lift and its interval are stored as percentages: 12.5 means +12.5%.
        liftPercent: v.bayesian ? v.bayesian.expectedLift * 100 : null,
        credibleIntervalLow: v.bayesian ? v.bayesian.liftCI[0] * 100 : null,
        credibleIntervalHigh: v.bayesian ? v.bayesian.liftCI[1] * 100 : null,
        computedAt,
      };
      return prisma.testResult.upsert({
        where: { testId_variantId: { testId, variantId: v.variantId } },
        update: data,
        create: { testId, variantId: v.variantId, ...data },
      });
    }),
  );
  return summary;
}

const RESULTS_MAX_AGE_MS = 15 * 60_000;

/** Bring saved results of an account's running tests up to date, for lists that show many tests. */
export async function refreshRunningResults(organizationId: string): Promise<void> {
  const stale = await prisma.test.findMany({
    where: {
      organizationId,
      status: 'RUNNING',
      results: { none: { computedAt: { gte: new Date(Date.now() - RESULTS_MAX_AGE_MS) } } },
    },
    select: { id: true },
  });
  for (const { id } of stale) {
    await saveTestResults(id).catch((err) => console.error(`Could not refresh results for test ${id}:`, err));
  }
}

/** Prisma `results` argument that picks the best-performing non-control variant. */
export const BEST_VARIANT_RESULT = {
  where: { variant: { isControl: false } },
  orderBy: { bayesianProbability: { sort: 'desc', nulls: 'last' } },
  take: 1,
} satisfies Prisma.TestResultFindManyArgs;

// ---------------------------------------------------------------------------
// shouldAutoPromote — checks if test meets auto-promotion criteria
// ---------------------------------------------------------------------------

export async function shouldAutoPromote(
  testId: string,
  config: AutoPromotionConfig = {},
): Promise<AutoPromotionDecision> {
  const {
    probabilityThreshold = 0.95,
    minSampleSize = 1000,
    minRunDays = 7,
  } = config;

  const results = await computeTestResults(testId);

  // Check minimum run duration
  const test = await prisma.test.findUniqueOrThrow({
    where: { id: testId },
    select: { startedAt: true, status: true },
  });

  if (test.status !== 'RUNNING') {
    return { promote: false, reason: 'Test is not currently running.' };
  }

  if (!test.startedAt) {
    return { promote: false, reason: 'Test has no start date recorded.' };
  }

  const daysRunning = (Date.now() - test.startedAt.getTime()) / 86400000;
  if (daysRunning < minRunDays) {
    return {
      promote: false,
      reason: `Test has only run ${Math.floor(daysRunning)} days; minimum is ${minRunDays}.`,
    };
  }

  // Check minimum sample size
  const totalImpressions = results.variants.reduce(
    (sum, v) => sum + v.impressions,
    0,
  );
  if (totalImpressions < minSampleSize) {
    return {
      promote: false,
      reason: `Total visitors (${totalImpressions}) below minimum (${minSampleSize}).`,
    };
  }

  if (results.split.status === 'mismatch') {
    return { promote: false, reason: 'Visitors did not split between variants as planned, so the results are not reliable.' };
  }

  // Check guardrail violations
  const violations = results.guardrails.filter((g) => g.violated);
  if (violations.length > 0) {
    const violatedNames = violations.map((v) => v.metric).join(', ');
    return {
      promote: false,
      reason: `Guardrail violations detected: ${violatedNames}.`,
    };
  }

  // Check probability threshold for the best variant
  const bestVariant = results.variants
    .filter((v) => !v.isControl && v.bayesian)
    .sort(
      (a, b) =>
        (b.bayesian?.probabilityOfBeatingControl ?? 0) -
        (a.bayesian?.probabilityOfBeatingControl ?? 0),
    )[0];

  if (!bestVariant || !bestVariant.bayesian) {
    return {
      promote: false,
      reason: 'No variant has sufficient data for Bayesian analysis.',
    };
  }

  if (
    bestVariant.bayesian.probabilityOfBeatingControl < probabilityThreshold
  ) {
    return {
      promote: false,
      reason: `Best variant probability (${(bestVariant.bayesian.probabilityOfBeatingControl * 100).toFixed(1)}%) below threshold (${(probabilityThreshold * 100).toFixed(1)}%).`,
    };
  }

  return {
    promote: true,
    reason: `Variant "${bestVariant.variantName}" has ${(bestVariant.bayesian.probabilityOfBeatingControl * 100).toFixed(1)}% probability of beating control with ${totalImpressions} visitors over ${Math.floor(daysRunning)} days. No guardrail violations.`,
  };
}
