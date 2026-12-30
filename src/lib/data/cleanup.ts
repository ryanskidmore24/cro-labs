import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { computeTestResults, dailyConverters, type FinalResults } from '@/lib/stats';
import { RETENTION_MONTHS } from './retention';

const BATCH = 5_000;
const DAY = 86_400_000;

export function cutoffDate(now = new Date()): Date {
  const cutoff = new Date(now);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - RETENTION_MONTHS);
  return cutoff;
}

/** Deletes in small steps, so that recording new visits never has to wait. False if time ran out first. */
async function inBatches(deadline: number, step: () => Promise<number>): Promise<boolean> {
  while (Date.now() < deadline) {
    if ((await step()) < BATCH) return true;
  }
  return false;
}

/** Deletes an account's visits, visitors, test views and orders from before a date. Safe to repeat. */
export async function deleteShopperData(organizationId: string, before: Date, deadline: number): Promise<boolean> {
  // Deleting a visit also deletes what happened in it
  return (
    (await inBatches(deadline, () => prisma.$executeRaw`
      DELETE FROM sessions WHERE organization_id = ${organizationId}::uuid AND id IN (
        SELECT id FROM sessions WHERE organization_id = ${organizationId}::uuid AND started_at < ${before} LIMIT ${BATCH})`)) &&
    (await inBatches(deadline, () => prisma.$executeRaw`
      DELETE FROM visitors WHERE organization_id = ${organizationId}::uuid AND id IN (
        SELECT v.id FROM visitors v WHERE v.organization_id = ${organizationId}::uuid AND v.first_seen_at < ${before}
          AND NOT EXISTS (SELECT 1 FROM sessions s WHERE s.organization_id = v.organization_id AND s.visitor_id = v.id)
        LIMIT ${BATCH})`)) &&
    (await inBatches(deadline, () => prisma.$executeRaw`
      DELETE FROM test_events WHERE id IN (
        SELECT e.id FROM test_events e JOIN tests t ON t.id = e.test_id
        WHERE t.organization_id = ${organizationId}::uuid AND e.created_at < ${before} LIMIT ${BATCH})`)) &&
    (await inBatches(deadline, () => prisma.$executeRaw`
      DELETE FROM orders WHERE id IN (
        SELECT id FROM orders WHERE organization_id = ${organizationId}::uuid AND placed_at < ${before} LIMIT ${BATCH})`))
  );
}

/** A finished test's results are counted from visitors, so keep the totals before those visitors go. */
async function keepFinalResults(organizationId: string, before: Date): Promise<void> {
  const tests = await prisma.test.findMany({
    where: { organizationId, startedAt: { lt: before }, endedAt: { not: null } },
    select: { id: true, finalResults: true },
  });
  for (const { id, finalResults } of tests) {
    if (finalResults) continue;
    const summary = await computeTestResults(id);
    const kept: FinalResults = { summary, daily: await dailyConverters(id, summary.conversionMetric) };
    await prisma.test.update({ where: { id }, data: { finalResults: kept as unknown as Prisma.InputJsonObject } });
  }
}

/** The daily job. What does not fit in the time is deleted the next day. */
export async function deleteOldData({ now = new Date(), maxMs = 240_000 } = {}): Promise<{ accounts: number; failed: number; finished: boolean }> {
  const deadline = Date.now() + maxMs;
  const before = cutoffDate(now);
  await prisma.orgInvite.deleteMany({ where: { expiresAt: { lt: new Date(now.getTime() - 30 * DAY) } } });

  const accounts = await prisma.organization.findMany({ select: { id: true } });
  let failed = 0;
  let finished = true;
  for (const { id } of accounts) {
    if (Date.now() >= deadline) {
      finished = false;
      break;
    }
    try {
      await keepFinalResults(id, before);
      if (!(await deleteShopperData(id, before, deadline))) finished = false;
    } catch (err) {
      // One account's problem must not keep the others' old data
      failed++;
      console.error(`Could not delete old data of account ${id}:`, err);
    }
  }
  return { accounts: accounts.length, failed, finished };
}
