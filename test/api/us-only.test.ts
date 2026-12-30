import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { POST as signup } from '@/app/api/auth/signup/route';
import { POST as collect } from '@/app/api/collect/route';
import { POST as testEvents } from '@/app/api/snippet/events/route';
import { GET as snippetTests } from '@/app/api/snippet/tests/route';
import { assignVariant } from '@/lib/experiments/bucketing';
import { prisma } from '@/lib/prisma';
import { createAccount, createTest, request, resetDatabase } from '../helpers';

beforeEach(async () => {
  await resetDatabase();
  vi.stubEnv('VERCEL', '1');
});
afterEach(() => vi.unstubAllEnvs());

function from(country: string | null, path: string, json?: unknown) {
  const req = request(path, json === undefined ? {} : { json });
  if (country) req.headers.set('x-vercel-ip-country', country);
  return req;
}

it('records visits, shows tests and counts test views in the US only', async () => {
  const a = await createAccount('shop');
  const test = await createTest(a, { status: 'RUNNING', startedAt: new Date() });
  const visitorId = 'visitor-12345';
  const variantId = assignVariant(visitorId, { id: test.id, trafficPercent: 100, variants: test.variants.map((v) => ({ id: v.id, weight: v.trafficWeight })) })!.id;
  const visit = (id: string) => ({
    key: a.publicKey, visitorId, session: { id, device: 'mobile', age: 0, landing: { path: '/', referrer: null, params: {} } },
    events: [{ key: 'v', type: 'PAGE_VIEW', path: '/', age: 0 }],
  });
  const view = { key: a.publicKey, events: [{ testId: test.id, variantId, visitorId, sessionId: 's', eventType: 'IMPRESSION' }] };
  const list = `/api/snippet/tests?key=${a.publicKey}&url=${encodeURIComponent(test.targetUrl!)}`;

  for (const country of ['DE', 'GB', 'CA', null]) {
    expect(await (await collect(from(country, '/api/collect', visit('session-abroad')))).json()).toEqual({ received: 0 });
    expect(await (await testEvents(from(country, '/api/snippet/events', view))).json()).toEqual({ received: 0 });
    const res = await snippetTests(from(country, list));
    expect(await res.json()).toEqual({ tests: [], outside: true });
    expect(res.headers.get('vary')).toBe('X-Vercel-IP-Country');
  }
  expect([await prisma.visitor.count(), await prisma.session.count(), await prisma.testEvent.count()]).toEqual([0, 0, 0]);

  for (const [i, country] of ['US', 'PR'].entries()) {
    expect(await (await collect(from(country, '/api/collect', visit(`session-home-${i}`)))).json()).toEqual({ received: 1 });
    const res = await snippetTests(from(country, list));
    expect((await res.json()).tests).toHaveLength(1);
    expect(res.headers.get('vary')).toBe('X-Vercel-IP-Country');
  }
  expect(await (await testEvents(from('US', '/api/snippet/events', view))).json()).toEqual({ received: 1 });
});

it('takes sign-ups from the US only', async () => {
  const who = { name: 'Jane', email: 'jane@example.com', password: 'long-enough-1' };
  const res = await signup(from('FR', '/api/auth/signup', who));
  expect(res.status).toBe(403);
  expect((await res.json()).error).toMatch(/United States/);
  expect(await prisma.user.count()).toBe(0);
  expect((await signup(from('US', '/api/auth/signup', who))).status).toBe(201);
});
