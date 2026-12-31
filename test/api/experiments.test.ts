import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { EventType, TestStatus } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { assignVariant } from '@/lib/experiments/bucketing';
import { computeTestResults, shouldAutoPromote } from '@/lib/stats';
import { persistSignals } from '@/lib/ai/friction-detector';
import * as org from '@/app/api/org/route';
import * as rules from '@/app/api/tests/[id]/rules/route';
import * as status from '@/app/api/tests/[id]/status/route';
import * as tests from '@/app/api/tests/route';
import * as variants from '@/app/api/variants/route';
import * as insights from '@/app/api/insights/route';
import * as proxy from '@/app/api/proxy/route';
import * as analyze from '@/app/api/ai/analyze/route';
import * as hypothesis from '@/app/api/ai/hypothesis/route';
import * as events from '@/app/api/snippet/events/route';
import * as snippetTests from '@/app/api/snippet/tests/route';
import { createAccount, createTest, request, resetDatabase, type Account } from '../helpers';

let alice: Account;
let mallory: Account;

beforeEach(async () => {
  await resetDatabase();
  alice = await createAccount('alice');
  mallory = await createAccount('mallory');
});

const act = (as: Account | undefined, id: string, action: string) =>
  status.POST(request(`/api/tests/${id}/status`, { as, json: { action } }), { params: Promise.resolve({ id }) });
const statusOf = async (id: string) => (await prisma.test.findUniqueOrThrow({ where: { id } })).status;

describe('B1: running a test', () => {
  it('goes from draft to launched, paused, resumed, ended and archived', async () => {
    const test = await createTest(alice);
    const steps: Array<[string, TestStatus]> = [
      ['launch', 'RUNNING'], ['pause', 'PAUSED'], ['resume', 'RUNNING'], ['end', 'COMPLETED'], ['archive', 'ARCHIVED'],
    ];
    for (const [action, expected] of steps) {
      expect((await act(alice, test.id, action)).status, action).toBe(200);
      expect(await statusOf(test.id)).toBe(expected);
    }
    const done = await prisma.test.findUniqueOrThrow({ where: { id: test.id }, include: { results: true } });
    expect(done.startedAt).not.toBeNull();
    expect(done.endedAt).not.toBeNull();
    expect(done.results).toHaveLength(2);
    expect(await prisma.auditLog.count({ where: { entityId: test.id } })).toBe(5);
  });

  it('refuses steps that make no sense', async () => {
    const test = await createTest(alice);
    for (const action of ['pause', 'resume', 'end']) expect((await act(alice, test.id, action)).status).toBe(409);
    expect((await act(alice, test.id, 'explode')).status).toBe(400);
    expect((await act(alice, 'not-an-id', 'launch')).status).toBe(404);
  });

  it("is closed to other accounts, viewers and signed-out visitors", async () => {
    const test = await createTest(alice);
    const viewer = await createAccount('viewer', { role: 'VIEWER' });
    const own = await createTest(viewer);
    expect((await act(mallory, test.id, 'launch')).status).toBe(404);
    expect((await act(undefined, test.id, 'launch')).status).toBe(401);
    expect((await act(viewer, own.id, 'launch')).status).toBe(403);
    expect(await statusOf(test.id)).toBe('DRAFT');
  });

  it('refuses a variant with no changes', async () => {
    const test = await createTest(alice);
    await prisma.variant.update({ where: { id: test.variants[1].id }, data: { domChanges: [] } });
    expect((await act(alice, test.id, 'launch')).status).toBe(422);
  });

  it("holds to the plan's limit, even for two launches at once", async () => {
    const free = await createAccount('free', { plan: 'FREE' });
    const [a, b] = [await createTest(free), await createTest(free)];
    const results = await Promise.all([act(free, a.id, 'launch'), act(free, b.id, 'launch')]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 403]);
    const [running, waiting] = results[0].status === 200 ? [a, b] : [b, a];
    await act(free, running.id, 'pause');
    expect((await act(free, waiting.id, 'launch')).status).toBe(200);
    expect((await act(free, running.id, 'resume')).status).toBe(403);
  });

  it('only lists and serves tests of the right account', async () => {
    const test = await createTest(alice);
    await act(alice, test.id, 'launch');
    expect((await (await tests.GET(request('/api/tests', { as: mallory }))).json()).tests).toEqual([]);
    const serve = async (key: string) =>
      (await (await snippetTests.GET(request(`/api/snippet/tests?key=${key}&url=https://shop.example/products/a`))).json()).tests;
    expect(await serve(alice.publicKey)).toHaveLength(1);
    expect(await serve(mallory.publicKey)).toEqual([]);
    await act(alice, test.id, 'pause');
    expect(await serve(alice.publicKey)).toEqual([]);
  });
});

describe('B2, B3: saving from the builder', () => {
  it('updates the variant in place and gives back what was saved', async () => {
    const test = await createTest(alice);
    const domChanges = [{ id: 'c1', action: 'hide', selector: '.banner' }];
    const res = await variants.PUT(
      request('/api/variants', { method: 'PUT', as: alice, json: { testId: test.id, variantId: test.variants[1].id, domChanges } }),
    );
    expect(res.status).toBe(200);
    expect(await prisma.variant.count({ where: { testId: test.id } })).toBe(2);
    const loaded = await (await variants.GET(request(`/api/variants?testId=${test.id}`, { as: alice }))).json();
    expect(loaded).toMatchObject({ editable: true, deviceTarget: 'ALL', variant: { id: test.variants[1].id, domChanges } });
    expect((await variants.GET(request(`/api/variants?testId=${test.id}`, { as: mallory }))).status).toBe(404);
  });

  it('locks variants once visitors may have seen them', async () => {
    const test = await createTest(alice);
    await act(alice, test.id, 'launch');
    const res = await variants.PUT(
      request('/api/variants', { method: 'PUT', as: alice, json: { variantId: test.variants[1].id, domChanges: [] } }),
    );
    expect(res.status).toBe(409);
  });
});

/** Visitors the snippet would put in each variant. */
function visitorsFor(test: Awaited<ReturnType<typeof createTest>>, variantId: string, count: number): string[] {
  const bucketed = { id: test.id, trafficPercent: 100, variants: test.variants.map((v) => ({ id: v.id, weight: v.trafficWeight })) };
  const found: string[] = [];
  for (let i = 0; found.length < count; i++) if (assignVariant(`visitor-${i}`, bucketed)?.id === variantId) found.push(`visitor-${i}`);
  return found;
}

describe('S7: events from storefronts', () => {
  const send = (key: string | undefined, testId: string, variantId: string, visitorId: string, extra = {}) =>
    events.POST(
      request('/api/snippet/events', {
        json: { key, events: [{ testId, variantId, visitorId, sessionId: 's', eventType: 'IMPRESSION', ...extra }] },
      }),
    );

  it('records an event for the variant a visitor really has', async () => {
    const test = await createTest(alice);
    await act(alice, test.id, 'launch');
    const [visitor] = visitorsFor(test, test.variants[1].id, 1);
    const res = await send(alice.publicKey, test.id, test.variants[1].id, visitor);
    expect(await res.json()).toEqual({ received: 1 });
  });

  it('ignores faked events', async () => {
    const test = await createTest(alice);
    const variant = test.variants[1].id;
    const [visitor] = visitorsFor(test, variant, 1);
    const count = async (res: Response) => (await res.json()).received ?? 0;

    expect(await count(await send(alice.publicKey, test.id, variant, visitor)), 'not launched').toBe(0);
    await act(alice, test.id, 'launch');
    expect(await count(await send(undefined, test.id, variant, visitor)), 'no key').toBe(0);
    expect(await count(await send('pk_wrong', test.id, variant, visitor)), 'wrong key').toBe(0);
    expect(await count(await send(mallory.publicKey, test.id, variant, visitor)), "another account's key").toBe(0);
    expect(await count(await send(alice.publicKey, test.id, test.variants[0].id, visitor)), 'wrong variant').toBe(0);
    // Purchases come from Shopify's orders, never from the browser
    expect((await send(alice.publicKey, test.id, variant, visitor, { eventType: 'CONVERSION', revenue: 999 })).status).toBe(400);
    expect(await prisma.testEvent.count()).toBe(0);
  });
});

describe('B6: results', () => {
  async function record(testId: string, variantId: string, eventType: EventType, visitorIds: string[]) {
    await prisma.testEvent.createMany({
      data: visitorIds.map((visitorId) => ({ testId, variantId, visitorId, sessionId: 's', eventType })),
    });
  }
  /** Adds to cart, as the storefront script reports them. */
  async function adds(visitorIds: string[]) {
    const organizationId = alice.orgId;
    const at = new Date();
    const each = visitorIds.map((id) => ({ organizationId, id }));
    await prisma.visitor.createMany({ data: each, skipDuplicates: true });
    await prisma.session.createMany({
      data: each.map(({ id }) => ({ organizationId, id, visitorId: id, startedAt: at, lastSeenAt: at, newVisitor: true, device: 'mobile', landingPath: '/', channel: 'direct' })),
      skipDuplicates: true,
    });
    await prisma.trackedEvent.createMany({
      data: visitorIds.map((id) => ({ organizationId, visitorId: id, sessionId: id, key: randomUUID(), type: 'ADD_TO_CART' as const, occurredAt: at })),
    });
  }
  const people = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}${i}`);

  it('counts people, not page loads or repeat conversions', async () => {
    const test = await createTest(alice, { status: 'RUNNING', startedAt: new Date() });
    const [control, variant] = test.variants;
    for (let i = 0; i < 3; i++) {
      await record(test.id, control.id, 'IMPRESSION', people('c', 100));
      await record(test.id, variant.id, 'IMPRESSION', people('v', 100));
      await adds(people('c', 10));
      await adds(people('v', 20));
    }
    // Converted without ever being recorded as seeing the page
    await adds(people('ghost', 5));

    const results = await computeTestResults(test.id);
    expect(results.variants.map((v) => [v.isControl, v.impressions, v.conversions, v.conversionRate])).toEqual([
      [true, 100, 10, 0.1],
      [false, 100, 20, 0.2],
    ]);
    expect(results.split.status).toBe('ok');
    expect(results.variants[1].bayesian!.probabilityOfBeatingControl).toBeGreaterThan(0.9);
  });

  it('warns about uneven traffic, and blocks promoting such a winner', async () => {
    const test = await createTest(alice, { status: 'RUNNING', startedAt: new Date(Date.now() - 30 * 86_400_000) });
    const [control, variant] = test.variants;
    await record(test.id, control.id, 'IMPRESSION', people('c', 1000));
    await record(test.id, variant.id, 'IMPRESSION', people('v', 700));
    await adds(people('v', 300));
    expect((await computeTestResults(test.id)).split.status).toBe('mismatch');
    expect(await shouldAutoPromote(test.id)).toMatchObject({ promote: false, reason: expect.stringContaining('split') });
  });
});

describe('result rules', () => {
  const RULES = { method: 'frequentist', power: 80, minVisitors: 2000, minConversions: 80, minDays: 14, confidence: 90 };
  const put = (as: Account, id: string, value: unknown) =>
    rules.PUT(request(`/api/tests/${id}/rules`, { as, method: 'PUT', json: { rules: value } }), { params: Promise.resolve({ id }) });

  it('can be set for the workspace by an admin, and for one test by an editor', async () => {
    const patch = (as: Account, resultRules: unknown) => org.PATCH(request('/api/org', { as, method: 'PATCH', json: { resultRules } }));
    expect((await patch(alice, RULES)).status).toBe(200);
    expect((await patch(alice, { ...RULES, minDays: 0 })).status).toBe(400);
    expect((await patch(await createAccount('member', { role: 'MEMBER' }), RULES)).status).toBe(403);
    expect(await prisma.organization.findUnique({ where: { id: alice.orgId } })).toMatchObject({ resultRules: RULES, name: 'alice' });

    const test = await createTest(alice);
    const saved = async () => (await prisma.test.findUnique({ where: { id: test.id } }))!.resultRules;
    expect((await put(alice, test.id, { ...RULES, confidence: 99 })).status).toBe(200);
    expect(await saved()).toEqual({ ...RULES, confidence: 99 });
    expect((await put(alice, test.id, { ...RULES, confidence: 40 })).status).toBe(400);
    expect((await put(await createAccount('viewer', { role: 'VIEWER' }), test.id, null)).status).toBe(403);
    expect((await put(await createAccount('stranger'), test.id, null)).status).toBe(404);
    expect(await saved()).not.toBeNull();
    expect((await put(alice, test.id, null)).status).toBe(200);
    expect(await saved()).toBeNull();
  });
});

describe('S5: page proxy', () => {
  const load = (as: Account | undefined, url: string) =>
    proxy.GET(request(`/api/proxy?url=${encodeURIComponent(url)}`, { as }));

  it('needs an editor, and never loads private addresses', async () => {
    const viewer = await createAccount('viewer', { role: 'VIEWER' });
    expect((await load(undefined, 'https://example.com')).status).toBe(401);
    expect((await load(viewer, 'https://example.com')).status).toBe(403);
    for (const url of ['http://169.254.169.254/latest/meta-data/', 'http://localhost:5432', 'file:///etc/passwd']) {
      const res = await load(alice, url);
      expect(res.status, url).toBe(400);
      expect(res.headers.get('content-security-policy')).toMatch(/^sandbox allow-scripts allow-forms;/);
      expect(res.headers.get('access-control-allow-origin')).toBeNull();
    }
  });

  it('escapes the address in error pages', async () => {
    expect(await (await load(alice, 'http://<script>x</script>')).text()).not.toContain('<script>x');
  });
});

describe('A1, A2: AI analysis', () => {
  const signal = {
    id: 'bounce-/products/a', pageUrl: '/products/a', signalType: 'HIGH_BOUNCE' as const, severity: 'HIGH' as const,
    metric: 0.8, baseline: 0.4, description: 'High bounce', evidencePoints: ['80%'],
  };

  it('saves signals to the account they belong to, and updates them next time', async () => {
    await persistSignals(alice.orgId, [signal]);
    await persistSignals(mallory.orgId, [signal]);
    await persistSignals(alice.orgId, [{ ...signal, metric: 0.9 }]);
    const { signals } = await (await insights.GET(request('/api/insights', { as: alice }))).json();
    expect(signals).toHaveLength(1);
    expect(signals[0]).toMatchObject({ metric: 0.9, organizationId: alice.orgId });
    expect(await prisma.frictionSignal.count()).toBe(2);
  });

  it('says what is missing instead of failing quietly', async () => {
    const res = await analyze.POST(request('/api/ai/analyze', { method: 'POST', as: alice }));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/Connect/);
    expect((await analyze.POST(request('/api/ai/analyze', { method: 'POST' }))).status).toBe(401);
  });

  it("does not write ideas for another account's signal", async () => {
    await persistSignals(alice.orgId, [signal]);
    const { id } = await prisma.frictionSignal.findFirstOrThrow();
    const res = await hypothesis.POST(request('/api/ai/hypothesis', { as: mallory, json: { signalId: id } }));
    expect(res.status).toBe(404);
  });
});
