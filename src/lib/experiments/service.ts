import type { Test } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import type { MemberSession } from '@/lib/auth/member';
import { PLANS } from '@/lib/billing/plans';
import { saveTestResults } from '@/lib/stats';
import { TEST_ACTIONS, type TestAction } from './lifecycle';

/** A problem to show to the person, with the HTTP status to send it with. */
export class TestActionError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Launch, pause, resume, end or archive one of the signed-in account's tests. */
export async function changeTestStatus(member: MemberSession, testId: string, action: TestAction): Promise<Test> {
  const { from, to } = TEST_ACTIONS[action];

  const updated = await prisma.$transaction(async (tx) => {
    // Lock the account, so two launches at once can't both slip under the plan limit.
    await tx.$queryRaw`SELECT id FROM organizations WHERE id = ${member.orgId}::uuid FOR UPDATE`;

    const test = await tx.test.findFirst({
      where: { id: testId, organizationId: member.orgId },
      include: { variants: true, organization: { select: { plan: true } } },
    });
    if (!test) throw new TestActionError('Test not found.', 404);
    if (!(from as readonly string[]).includes(test.status)) {
      throw new TestActionError(`A ${test.status.toLowerCase()} test can't be changed with "${action}".`, 409);
    }

    if (action === 'launch') {
      const challengers = test.variants.filter((v) => !v.isControl);
      if (challengers.length === 0 || challengers.length === test.variants.length) {
        throw new TestActionError('A test needs a control and at least one variant.', 422);
      }
      const empty = challengers.find(
        (v) => !(v.domChanges as unknown[] | null)?.length && !v.cssChanges?.trim() && !v.jsChanges?.trim(),
      );
      if (empty) {
        throw new TestActionError(`"${empty.name}" has no changes yet. Edit it in the builder before launching.`, 422);
      }
    }

    if (to === 'RUNNING') {
      const plan = PLANS[test.organization.plan];
      const running = await tx.test.count({ where: { organizationId: member.orgId, status: 'RUNNING' } });
      if (plan.activeTests !== null && running >= plan.activeTests) {
        throw new TestActionError(
          `Your ${plan.name} plan allows ${plan.activeTests} active test${plan.activeTests === 1 ? '' : 's'} at a time. ` +
            'End or pause one, or upgrade.',
          403,
        );
      }
    }

    await tx.auditLog.create({
      data: {
        organizationId: member.orgId,
        userId: member.userId,
        action: `test.${action}`,
        entityType: 'test',
        entityId: testId,
        details: { from: test.status, to },
      },
    });
    return tx.test.update({
      where: { id: testId },
      data: {
        status: to,
        ...(action === 'launch' ? { startedAt: new Date() } : {}),
        ...(action === 'end' ? { endedAt: new Date() } : {}),
      },
    });
  });

  if (action === 'pause' || action === 'end') await saveTestResults(testId);
  return updated;
}
