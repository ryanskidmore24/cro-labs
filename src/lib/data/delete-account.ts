import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { stripe } from '@/lib/billing/stripe';
import type { MemberSession } from '@/lib/auth/member';
import { deleteShopperData } from './cleanup';

/** A problem to show to the person, with the HTTP status to send it with. */
export class DeleteAccountError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/** Tests need an owner, so tests in other workspaces pass to that workspace's owner first. */
async function deleteUsers(tx: Prisma.TransactionClient, userIds: string[]): Promise<void> {
  if (userIds.length === 0) return;
  const tests = await tx.test.findMany({ where: { ownerId: { in: userIds } }, distinct: ['organizationId'], select: { organizationId: true } });
  for (const { organizationId } of tests) {
    const owner = await tx.organizationMember.findFirstOrThrow({ where: { organizationId, role: 'OWNER', userId: { notIn: userIds } } });
    await tx.test.updateMany({ where: { organizationId, ownerId: { in: userIds } }, data: { ownerId: owner.userId } });
  }
  await tx.user.deleteMany({ where: { id: { in: userIds } } });
}

/** Deletes the login of someone who does not own a workspace. The workspaces stay. */
export async function deleteLogin(member: MemberSession): Promise<void> {
  const owned = await prisma.organizationMember.findFirst({
    where: { userId: member.userId, role: 'OWNER' },
    select: { organization: { select: { name: true } } },
  });
  if (owned) throw new DeleteAccountError(`You own the workspace "${owned.organization.name}". Delete that workspace first.`, 409);
  await prisma.$transaction((tx) => deleteUsers(tx, [member.userId]));
}

async function endSubscription(subscriptionId: string): Promise<void> {
  try {
    const { status } = await stripe.subscriptions.retrieve(subscriptionId);
    if (status !== 'canceled' && status !== 'incomplete_expired') await stripe.subscriptions.cancel(subscriptionId);
  } catch (err) {
    console.error('Could not cancel the subscription of an account being deleted:', err instanceof Error ? err.message : err);
    throw new DeleteAccountError('Your subscription could not be cancelled, so nothing was deleted. Please try again.', 502);
  }
}

/** Deletes a workspace with everything in it, and the logins of members who are in no other workspace. */
export async function deleteWorkspace(organizationId: string, maxMs = 200_000): Promise<void> {
  const org = await prisma.organization.findUniqueOrThrow({
    where: { id: organizationId },
    select: { stripeSubscriptionId: true, members: { select: { userId: true } } },
  });
  if (org.stripeSubscriptionId) await endSubscription(org.stripeSubscriptionId);

  // A busy store has far more visits than one delete can take
  if (!(await deleteShopperData(organizationId, new Date(Date.now() + 86_400_000), Date.now() + maxMs))) {
    throw new DeleteAccountError('There is a lot to delete and it is not finished yet. Please press delete again to continue.', 503);
  }

  await prisma.$transaction(async (tx) => {
    await tx.organization.delete({ where: { id: organizationId } });
    const left = await tx.user.findMany({
      where: { id: { in: org.members.map((m) => m.userId) }, memberships: { none: {} } },
      select: { id: true },
    });
    await deleteUsers(tx, left.map((u) => u.id));
  }, { timeout: 60_000 });
}
