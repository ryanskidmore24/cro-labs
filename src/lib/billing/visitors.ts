import type { OrgPlan } from '@prisma/client';
import { canSendEmail, sendVisitorLimitEmail } from '@/lib/email';
import { prisma } from '@/lib/prisma';
import { PLANS } from './plans';

/** From this share of the limit on, the account is warned. */
export const WARN_AT = 0.8;

/** Months are calendar months in UTC. */
export const monthOf = (now: Date) => now.toISOString().slice(0, 7);
export const monthStart = (now: Date) => new Date(`${monthOf(now)}-01T00:00:00Z`);

export interface VisitorUsage {
  used: number;
  /** Null for no limit. */
  limit: number | null;
}

export async function visitorUsage(organizationId: string, plan: OrgPlan, now = new Date()): Promise<VisitorUsage> {
  const row = await prisma.visitorMonth.findUnique({
    where: { organizationId_month: { organizationId, month: monthOf(now) } },
    select: { visitors: true },
  });
  return { used: row?.visitors ?? 0, limit: PLANS[plan].monthlyVisitors };
}

export const isFull = ({ used, limit }: VisitorUsage) => limit !== null && used >= limit;

/** Which of these visitors were already counted this month. */
export async function countedVisitors(organizationId: string, visitorIds: string[], now = new Date()): Promise<Set<string>> {
  const rows = await prisma.session.findMany({
    where: { organizationId, visitorId: { in: visitorIds }, startedAt: { gte: monthStart(now) } },
    select: { visitorId: true },
    distinct: ['visitorId'],
  });
  return new Set(rows.map((r) => r.visitorId));
}

/**
 * Counts a visitor whose visit is about to be saved. False if the plan's limit is
 * reached and this is someone new, whose visit must then not be saved.
 */
export async function admitVisitor(organizationId: string, plan: OrgPlan, visitorId: string, now = new Date()): Promise<boolean> {
  if ((await countedVisitors(organizationId, [visitorId], now)).size > 0) return true;

  const limit = PLANS[plan].monthlyVisitors;
  // One statement, so that many visitors at once can't pass the limit together
  const [row] = await prisma.$queryRaw<Array<{ visitors: number }>>`
    INSERT INTO visitor_months AS m (organization_id, month, visitors)
    VALUES (${organizationId}::uuid, ${monthOf(now)}, 1)
    ON CONFLICT (organization_id, month) DO UPDATE SET visitors = m.visitors + 1
    WHERE ${limit}::int IS NULL OR m.visitors < ${limit}::int
    RETURNING visitors`;
  if (!row) return false;

  // Every count comes up once, so each of these is sent once a month
  if (limit !== null && (row.visitors === Math.ceil(limit * WARN_AT) || row.visitors === limit)) {
    await warnOwners(organizationId, plan, row.visitors, limit);
  }
  return true;
}

async function warnOwners(organizationId: string, plan: OrgPlan, used: number, limit: number): Promise<void> {
  if (!canSendEmail()) return;
  try {
    const owners = await prisma.organizationMember.findMany({
      where: { organizationId, role: 'OWNER' },
      select: { user: { select: { email: true } }, organization: { select: { name: true } } },
    });
    for (const { user, organization } of owners) {
      await sendVisitorLimitEmail(user.email, { orgName: organization.name, planName: PLANS[plan].name, used, limit });
    }
  } catch (err) {
    console.error('Could not send the visitor limit email:', err);
  }
}
