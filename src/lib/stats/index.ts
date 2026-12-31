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

import { Prisma } from '@prisma/client';
import { progress, rulesFor } from './rules';
import { prisma } from '@/lib/prisma';
import { checkSplit } from './srm';
import {
  calculateBayesianProbability,
  calculateRevenueTest,
  estimateTimeToSignificance,
  checkGuardrails,
} from './bayesian';
import type {
  ConversionMetric,
  TestResultSummary,
  VariantResultSummary,
  AutoPromotionConfig,
  AutoPromotionDecision,
} from './types';

// ---------------------------------------------------------------------------
// computeTestResults — counts unique visitors in the DB, runs Bayesian analysis.
// Someone who loads the page ten times is one visitor, and someone who converts
// three times is one conversion.
// ---------------------------------------------------------------------------

interface VariantTotals {
  visitors: number;
  addedToCart: number;
  purchasers: number;
  orders: number;
  revenue: number;
  /** Total spend of each visitor who bought something. */
  revenues: number[];
}

const NO_TOTALS: VariantTotals = { visitors: 0, addedToCart: 0, purchasers: 0, orders: 0, revenue: 0, revenues: [] };

/**
 * One row per visitor who was shown a variant, with when they first saw it, when
 * they first added to cart after that, and what they bought while the test ran.
 * Purchases come from Shopify's orders, matched through the visitor ID in the cart.
 */
const visitorOutcomes = (testId: string) => Prisma.sql`
  WITH test AS (
    SELECT organization_id, COALESCE(ended_at, 'infinity'::timestamp) AS ended_at FROM tests WHERE id = ${testId}::uuid
  ), exposed AS (
    -- Views and adds are sent separately, so an add can be recorded seconds "before" its view
    SELECT variant_id, visitor_id, MIN(created_at) - interval '10 seconds' AS seen_at
    FROM test_events
    WHERE test_id = ${testId}::uuid AND event_type = 'IMPRESSION'
    GROUP BY variant_id, visitor_id
  )
  SELECT e.variant_id, e.visitor_id, a.added_at, o.bought_at, COALESCE(o.orders, 0) AS orders, o.revenue
  FROM exposed e
  CROSS JOIN test t
  LEFT JOIN LATERAL (
    SELECT MIN(occurred_at) AS added_at FROM tracked_events
    WHERE organization_id = t.organization_id AND visitor_id = e.visitor_id AND type = 'ADD_TO_CART'
      AND occurred_at BETWEEN e.seen_at AND t.ended_at
  ) a ON true
  LEFT JOIN LATERAL (
    SELECT MIN(placed_at) AS bought_at, COUNT(*) AS orders, SUM(total) AS revenue FROM orders
    WHERE organization_id = t.organization_id AND visitor_id = e.visitor_id AND cancelled_at IS NULL
      AND placed_at BETWEEN e.seen_at AND t.ended_at
  ) o ON true
`;

async function countVisitors(testId: string): Promise<Map<string, VariantTotals>> {
  const rows = await prisma.$queryRaw<Array<VariantTotals & { variantId: string }>>`
    SELECT
      variant_id::text AS "variantId",
      COUNT(*)::int AS "visitors",
      COUNT(added_at)::int AS "addedToCart",
      COUNT(bought_at)::int AS "purchasers",
      SUM(orders)::int AS "orders",
      COALESCE(SUM(revenue), 0)::float8 AS "revenue",
      COALESCE(ARRAY_AGG(revenue::float8) FILTER (WHERE revenue > 0), '{}') AS "revenues"
    FROM (${visitorOutcomes(testId)}) outcomes
    GROUP BY variant_id
  `;
  return new Map(rows.map(({ variantId, ...totals }) => [variantId, totals]));
}

/** New converting visitors per day: each visitor counts once, on the day they first converted. */
export function dailyConverters(testId: string, metric: ConversionMetric) {
  const at = metric === 'purchase' ? Prisma.sql`bought_at` : Prisma.sql`added_at`;
  return prisma.$queryRaw<Array<{ day: string; variantId: string; visitors: number }>>`
    SELECT to_char(${at}, 'YYYY-MM-DD') AS "day", variant_id::text AS "variantId", COUNT(*)::int AS "visitors"
    FROM (${visitorOutcomes(testId)}) outcomes
    WHERE ${at} IS NOT NULL
    GROUP BY 1, 2
    ORDER BY 1
  `;
}

/** Everything the results page shows for a finished test, kept once its visitors' data is deleted. */
export interface FinalResults {
  summary: TestResultSummary;
  daily: Awaited<ReturnType<typeof dailyConverters>>;
}

/** Purchases are the better measure, but only once the store's orders reach us. */
export async function conversionMetricFor(organizationId: string): Promise<ConversionMetric> {
  const [connected, order] = await Promise.all([
    prisma.integration.count({ where: { organizationId, type: 'SHOPIFY', enabled: true } }),
    prisma.order.findFirst({ where: { organizationId }, select: { id: true } }),
  ]);
  return connected > 0 || order ? 'purchase' : 'add_to_cart';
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
  const [totals, conversionMetric] = await Promise.all([countVisitors(testId), conversionMetricFor(test.organizationId)]);
  const convertersOf = (t: VariantTotals) => (conversionMetric === 'purchase' ? t.purchasers : t.addedToCart);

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
      conversions: convertersOf(t),
      conversionRate: t.visitors > 0 ? convertersOf(t) / t.visitors : 0,
      addedToCart: t.addedToCart,
      purchasers: t.purchasers,
      orders: t.orders,
      revenue: t.revenue,
      revenuePerVisitor: t.visitors > 0 ? t.revenue / t.visitors : 0,
      aov: t.orders > 0 ? t.revenue / t.orders : 0,
      // With no conversions at all, the numbers would only reflect our starting assumption
      bayesian: comparable && convertersOf(control) + convertersOf(t) > 0
        ? calculateBayesianProbability(convertersOf(control), control.visitors, convertersOf(t), t.visitors)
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
    conversionMetric,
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
          controlConversions: convertersOf(control),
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

/** The best version's saved result, for lists. Null while the test has too little data to say. */
export function bestResult<R extends { impressions: number; conversions: number; bayesianProbability: number | null }>(
  test: { startedAt: Date | null; endedAt: Date | null; resultRules: unknown; results: R[] },
  workspaceRules: unknown,
): R | null {
  if (!progress(rulesFor(test.resultRules, workspaceRules), test, test.results).ready) return null;
  return bestOf(test.results);
}

export function bestOf<R extends { bayesianProbability: number | null }>(results: R[]): R | null {
  return results.reduce<R | null>(
    (best, r) => (r.bayesianProbability !== null && r.bayesianProbability > (best?.bayesianProbability ?? -1) ? r : best),
    null,
  );
}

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
