import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DELETE } from '@/app/api/account/route';
import { POST as stripeWebhook } from '@/app/api/billing/webhook/route';
import { POST as cleanupJob } from '@/app/api/jobs/delete-old-data/route';
import { stripe } from '@/lib/billing/stripe';
import { cutoffDate, deleteOldData } from '@/lib/data/cleanup';
import { prisma } from '@/lib/prisma';
import { computeTestResults, dailyConverters, type FinalResults } from '@/lib/stats';
import { createAccount, createTest, request, resetDatabase, type Account } from '../helpers';

const subscriptions = vi.hoisted(() => ({ retrieve: vi.fn(), cancel: vi.fn() }));
vi.mock('@/lib/billing/stripe', async (original) => ({
  ...(await original<typeof import('@/lib/billing/stripe')>()),
  stripe: { subscriptions, webhooks: { constructEvent: (body: string) => JSON.parse(body) } },
}));

const now = new Date('2026-12-30T12:00:00Z');
const OLD = new Date('2025-11-29T12:00:00Z'); // 13 months and a day ago
const RECENT = new Date('2025-12-01T12:00:00Z');

async function visit(a: Account, id: string, visitorId: string, at: Date) {
  await prisma.visitor.upsert({ where: { organizationId_id: { organizationId: a.orgId, id: visitorId } }, update: {}, create: { organizationId: a.orgId, id: visitorId, firstSeenAt: at } });
  await prisma.session.create({ data: { organizationId: a.orgId, id, visitorId, startedAt: at, lastSeenAt: at, newVisitor: true, device: 'mobile', landingPath: '/', channel: 'direct' } });
  await prisma.trackedEvent.create({ data: { organizationId: a.orgId, sessionId: id, visitorId, key: `${id}-view`, type: 'PAGE_VIEW', path: '/', occurredAt: at } });
}
const order = (a: Account, shopifyId: string, visitorId: string, at: Date) =>
  prisma.order.create({ data: { organizationId: a.orgId, shop: 's.myshopify.com', shopifyId, name: `#${shopifyId}`, placedAt: at, shopifyUpdatedAt: at, total: 50, currency: 'USD', visitorId } });

const counts = async (organizationId: string) => ({
  visits: await prisma.session.count({ where: { organizationId } }),
  visitors: await prisma.visitor.count({ where: { organizationId } }),
  events: await prisma.trackedEvent.count({ where: { organizationId } }),
  orders: await prisma.order.count({ where: { organizationId } }),
  views: await prisma.testEvent.count({ where: { test: { organizationId } } }),
});

beforeEach(async () => {
  await resetDatabase();
  vi.resetAllMocks();
});

describe('deleting old data', () => {
  it('deletes what is older than 13 months and keeps the rest', async () => {
    expect(cutoffDate(now).toISOString()).toBe('2025-11-30T12:00:00.000Z');
    const a = await createAccount('shop');
    await visit(a, 's-old', 'gone', OLD);
    await visit(a, 's-back1', 'returning', OLD);
    await visit(a, 's-back2', 'returning', RECENT);
    await order(a, '1', 'gone', OLD);
    await order(a, '2', 'returning', RECENT);

    expect(await deleteOldData({ now })).toEqual({ accounts: 1, failed: 0, finished: true });
    expect(await counts(a.orgId)).toEqual({ visits: 1, visitors: 1, events: 1, orders: 1, views: 0 });
    expect((await prisma.session.findFirstOrThrow()).id).toBe('s-back2');
    await deleteOldData({ now });
    expect((await counts(a.orgId)).visits).toBe(1);
  });

  it('keeps the results of finished tests, without their visitors', async () => {
    const a = await createAccount('shop');
    const test = await createTest(a, { status: 'COMPLETED', startedAt: OLD, endedAt: RECENT });
    for (const [i, variant] of test.variants.entries()) {
      for (let n = 0; n < 4; n++) {
        await prisma.testEvent.create({ data: { testId: test.id, variantId: variant.id, visitorId: `v${i}-${n}`, sessionId: 's', eventType: 'IMPRESSION', createdAt: OLD } });
      }
    }
    await order(a, '1', 'v1-0', new Date(OLD.getTime() + 60_000));
    const before = await computeTestResults(test.id);
    const daily = await dailyConverters(test.id, 'purchase');
    expect(before.variants[1]).toMatchObject({ impressions: 4, purchasers: 1, revenue: 50 });

    await deleteOldData({ now });
    expect(await counts(a.orgId)).toMatchObject({ orders: 0, views: 0 });
    const kept = async () => (await prisma.test.findUniqueOrThrow({ where: { id: test.id } })).finalResults as unknown as FinalResults;
    expect((await kept()).summary.variants.map((v) => [v.impressions, v.purchasers, v.revenue])).toEqual([[4, 0, 0], [4, 1, 50]]);
    expect((await kept()).daily).toEqual(daily);
    expect(JSON.stringify(await kept())).not.toContain('v1-0');
    await deleteOldData({ now }); // must not overwrite them with nothing
    expect((await kept()).summary.variants[1].impressions).toBe(4);
  });

  it('stops when time runs out and says so', async () => {
    await createAccount('shop');
    expect((await deleteOldData({ now, maxMs: 0 })).finished).toBe(false);
  });

  it('runs only for the scheduler', async () => {
    const a = await createAccount('shop');
    await visit(a, 's-old', 'gone', new Date('2020-01-01'));
    const res = await cleanupJob(request('/api/jobs/delete-old-data', { method: 'POST', json: {} })).catch(() => null);
    expect(res?.ok ?? false).toBe(false);
    expect((await counts(a.orgId)).visits).toBe(1);
  });
});

describe('deleting an account', () => {
  const remove = (as: Account, what: string, confirm: string) => DELETE(request('/api/account', { method: 'DELETE', as, json: { what, confirm } }));
  const join = (userId: string, organizationId: string, role: 'ADMIN' | 'MEMBER' | 'OWNER' = 'MEMBER') => prisma.organizationMember.create({ data: { userId, organizationId, role } });

  it('deletes the workspace, its data and logins used nowhere else, and nothing of other workspaces', async () => {
    const [a, b, helper, both] = [await createAccount('mine'), await createAccount('other'), await createAccount('helper'), await createAccount('both')];
    await prisma.organization.deleteMany({ where: { id: { in: [helper.orgId, both.orgId] } } });
    await join(helper.userId, a.orgId);
    await join(both.userId, a.orgId);
    await join(both.userId, b.orgId);
    await createTest(a, { ownerId: helper.userId });
    // Once a member of the other workspace, and still named as owner of a test there
    const leftBehind = await createTest(b, { ownerId: helper.userId });
    for (const x of [a, b]) {
      await visit(x, 's', 'v', new Date());
      await order(x, '1', 'v', new Date());
    }

    const res = await remove(a, 'workspace', 'mine');
    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie')).toMatch(/cro_session=;/);
    expect(await prisma.organization.count({ where: { id: a.orgId } })).toBe(0);
    expect(await counts(a.orgId)).toEqual({ visits: 0, visitors: 0, events: 0, orders: 0, views: 0 });
    expect((await prisma.user.findMany({ select: { id: true } })).map((u) => u.id).sort()).toEqual([b.userId, both.userId].sort());
    expect(await counts(b.orgId)).toEqual({ visits: 1, visitors: 1, events: 1, orders: 1, views: 0 });
    expect((await prisma.test.findUniqueOrThrow({ where: { id: leftBehind.id } })).ownerId).toBe(b.userId);
    expect((await remove(a, 'workspace', 'mine')).status).toBe(401);
  });

  it('needs the owner and the right name', async () => {
    const a = await createAccount('mine');
    const admin = { ...(await createAccount('admin', { role: 'ADMIN' })) };
    expect((await remove(admin, 'workspace', 'admin')).status).toBe(403);
    expect((await remove(a, 'workspace', 'wrong')).status).toBe(400);
    expect((await remove(a, 'everything', 'mine')).status).toBe(400);
    expect((await DELETE(request('/api/account', { method: 'DELETE', json: { what: 'workspace', confirm: 'mine' } }))).status).toBe(401);
    expect(await prisma.organization.count()).toBe(2);
  });

  it('cancels a paid plan first, and deletes nothing if that fails', async () => {
    const a = await createAccount('paid');
    await prisma.organization.update({ where: { id: a.orgId }, data: { stripeSubscriptionId: 'sub_1' } });
    subscriptions.retrieve.mockResolvedValue({ status: 'active' });
    subscriptions.cancel.mockRejectedValueOnce(new Error('Stripe is down'));
    expect((await remove(a, 'workspace', 'paid')).status).toBe(502);
    expect(await prisma.organization.count()).toBe(1);

    expect((await remove(a, 'workspace', 'paid')).status).toBe(200);
    expect(stripe.subscriptions.cancel).toHaveBeenLastCalledWith('sub_1');
    // Stripe then reports the cancelled plan of an account that is gone
    const body = JSON.stringify({ type: 'customer.subscription.deleted', data: { object: { status: 'canceled', metadata: { orgId: a.orgId }, items: { data: [] } } } });
    expect((await stripeWebhook(new Request('http://x/api/billing/webhook', { method: 'POST', body }) as never)).status).toBe(200);
  });

  it('lets a member delete only their own login, and their tests pass to the owner', async () => {
    const owner = await createAccount('team');
    const member = await createAccount('member', { role: 'MEMBER' });
    await join(member.userId, owner.orgId);
    await join(owner.userId, member.orgId, 'OWNER');
    const test = await createTest(owner, { ownerId: member.userId });
    expect((await remove(member, 'login', 'someone@example.com')).status).toBe(400);
    expect((await remove(owner, 'login', owner.email)).status).toBe(409);

    expect((await remove(member, 'login', member.email.toUpperCase())).status).toBe(200);
    expect(await prisma.user.count({ where: { id: member.userId } })).toBe(0);
    expect(await prisma.organization.count()).toBe(2);
    expect((await prisma.test.findUniqueOrThrow({ where: { id: test.id } })).ownerId).toBe(owner.userId);
  });
});
