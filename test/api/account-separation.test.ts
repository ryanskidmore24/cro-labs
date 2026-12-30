import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import * as variants from '@/app/api/variants/route';
import * as insights from '@/app/api/insights/route';
import { createAccount, createTest, request, resetDatabase, type Account } from '../helpers';

let alice: Account;
let mallory: Account;

beforeEach(async () => {
  await resetDatabase();
  alice = await createAccount('alice');
  mallory = await createAccount('mallory');
});

describe('S1: variants', () => {
  it('cannot be changed by another account, by any method or id combination', async () => {
    const test = await createTest(alice);
    const own = await createTest(mallory);
    const target = test.variants[1];
    const handlers = variants as unknown as Record<string, (r: ReturnType<typeof request>) => Promise<Response>>;

    for (const method of ['POST', 'PUT']) {
      if (!handlers[method]) continue;
      for (const testId of [test.id, own.id]) {
        const res = await handlers[method](
          request('/api/variants', {
            method,
            as: mallory,
            json: { testId, variantId: target.id, domChanges: [], jsChanges: 'steal()' },
          }),
        );
        expect(res.status, `${method} with test ${testId}`).toBeOneOf([400, 404]);
      }
    }

    const after = await prisma.variant.findUniqueOrThrow({ where: { id: target.id } });
    expect(after).toEqual(target);
  });

  it("cannot be added to another account's test", async () => {
    const test = await createTest(alice);
    const res = await variants.POST(
      request('/api/variants', { as: mallory, json: { testId: test.id, domChanges: [], jsChanges: 'steal()' } }),
    );
    expect(res.status).toBe(404);
    expect(await prisma.variant.count({ where: { testId: test.id } })).toBe(2);
  });

  it('cannot be changed without signing in', async () => {
    const test = await createTest(alice);
    const res = await variants.POST(request('/api/variants', { json: { testId: test.id, domChanges: [] } }));
    expect(res.status).toBe(401);
  });
});

describe('S2: insights', () => {
  it("only returns the signed-in account's signals", async () => {
    for (const a of [alice, mallory]) {
      await prisma.frictionSignal.create({
        data: { organizationId: a.orgId, pageUrl: `/${a.orgId}`, signalType: 'HIGH_BOUNCE', severity: 'HIGH', metric: 0.8, baseline: 0.4 },
      });
    }
    const res = await insights.GET(request('/api/insights', { as: mallory }));
    const body = await res.json();
    expect(body.signals.map((s: { pageUrl: string }) => s.pageUrl)).toEqual([`/${mallory.orgId}`]);
  });

  it('requires signing in', async () => {
    expect((await insights.GET(request('/api/insights'))).status).toBe(401);
  });
});
