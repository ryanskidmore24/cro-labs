import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OrgPlan } from '@prisma/client';

const emails = vi.hoisted(() => [] as Array<{ to: string; subject: string; html: string }>);
const failing = vi.hoisted(() => ({ on: false }));
vi.mock('resend', () => ({
  Resend: class {
    emails = {
      send: async (email: { to: string; subject: string; html: string }) => {
        if (failing.on) return { error: { message: 'down' } };
        emails.push(email);
        return { error: null };
      },
    };
  },
}));

import { POST as collect } from '@/app/api/collect/route';
import { POST as testEvents } from '@/app/api/snippet/events/route';
import { GET as snippetTests } from '@/app/api/snippet/tests/route';
import { POST as signup } from '@/app/api/auth/signup/route';
import { GET as openLink, POST as resend } from '@/app/api/auth/verify-email/route';
import { POST as resetPassword } from '@/app/api/auth/reset-password/route';
import { GET as me } from '@/app/api/auth/me/route';
import { POST as query } from '@/app/api/ai/query/route';
import { POST as analyze } from '@/app/api/ai/analyze/route';
import { POST as hypothesis } from '@/app/api/ai/hypothesis/route';
import { POST as suggest } from '@/app/api/ai/suggest-element/route';
import { POST as ideas } from '@/app/api/roadmap/ideas/route';
import { POST as promise } from '@/app/api/diagnosis/promise/route';
import { PLANS } from '@/lib/billing/plans';
import { admitVisitor, monthOf, visitorUsage } from '@/lib/billing/visitors';
import { assignVariant } from '@/lib/experiments/bucketing';
import { prisma } from '@/lib/prisma';
import { createAccount, createTest, request, resetDatabase, type Account } from '../helpers';

beforeEach(async () => {
  await resetDatabase();
  emails.length = 0;
  failing.on = false;
});
afterEach(() => vi.unstubAllEnvs());

describe('AI by plan', () => {
  const routes = { query, analyze, hypothesis, suggest, ideas, promise };

  it.each(Object.keys(routes) as Array<keyof typeof routes>)('%s is refused on Free and goes on with Pro', async (name) => {
    const free = await createAccount('free', { plan: 'FREE' });
    const refused = await routes[name](request('/api/x', { as: free, json: {} }));
    expect(refused.status).toBe(403);
    expect((await refused.json()).error).toMatch(/Pro and Team/);

    vi.stubEnv('ANTHROPIC_API_KEY', '');
    const pro = await createAccount('pro', { plan: 'PRO' });
    expect((await routes[name](request('/api/x', { as: pro, json: {} }))).status).not.toBe(403);
  });
});

describe('monthly visitors', () => {
  let n = 0;
  const visit = (account: Account, visitorId: string, sessionId = `session-limits-${++n}`) =>
    collect(request('/api/collect', {
      json: {
        key: account.publicKey,
        visitorId,
        session: { id: sessionId, device: 'mobile', age: 0, landing: { path: '/', referrer: null, params: {} } },
        events: [{ key: `event-${++n}`, type: 'PAGE_VIEW', path: '/', age: 0 }],
      },
    })).then(async (res) => (await res.json()).received as number);

  const setUsed = (account: Account, visitors: number, month = monthOf(new Date())) =>
    prisma.visitorMonth.upsert({
      where: { organizationId_month: { organizationId: account.orgId, month } },
      create: { organizationId: account.orgId, month, visitors },
      update: { visitors },
    });
  const used = async (account: Account, plan: OrgPlan = 'FREE') => (await visitorUsage(account.orgId, plan)).used;

  it('counts each visitor once a month', async () => {
    const shop = await createAccount('shop', { plan: 'FREE' });
    await visit(shop, 'visitor-aaaaaaaa', 'session-first-visit');
    await visit(shop, 'visitor-aaaaaaaa', 'session-first-visit');
    await visit(shop, 'visitor-aaaaaaaa', 'session-second-visit');
    await visit(shop, 'visitor-bbbbbbbb');
    expect(await used(shop)).toBe(2);
  });

  it('at the limit, leaves out new visitors and keeps recording those already counted', async () => {
    const shop = await createAccount('shop', { plan: 'FREE' });
    expect(await visit(shop, 'visitor-aaaaaaaa')).toBe(1);
    await setUsed(shop, PLANS.FREE.monthlyVisitors!);

    expect(await visit(shop, 'visitor-newcomer')).toBe(0);
    expect(await prisma.visitor.count({ where: { organizationId: shop.orgId } })).toBe(1);
    expect(await visit(shop, 'visitor-aaaaaaaa')).toBe(1);
    expect(await used(shop)).toBe(PLANS.FREE.monthlyVisitors);

    const tests = await snippetTests(request(`/api/snippet/tests?key=${shop.publicKey}&url=https://shop.example/`));
    expect(await tests.json()).toMatchObject({ full: true });
    // Upgrading makes room at once
    await prisma.organization.update({ where: { id: shop.orgId }, data: { plan: 'PRO' } });
    expect(await visit(shop, 'visitor-newcomer')).toBe(1);
  });

  it('starts again each month, and never limits Enterprise', async () => {
    const shop = await createAccount('shop', { plan: 'FREE' });
    await setUsed(shop, PLANS.FREE.monthlyVisitors!, '2001-01');
    expect(await visit(shop, 'visitor-aaaaaaaa')).toBe(1);

    const big = await createAccount('big', { plan: 'ENTERPRISE' });
    await setUsed(big, 9_000_000);
    expect(await visit(big, 'visitor-aaaaaaaa')).toBe(1);
    expect(await used(big, 'ENTERPRISE')).toBe(9_000_001);
  });

  it('lets no more in than there is room for, even all at once', async () => {
    const shop = await createAccount('shop', { plan: 'FREE' });
    await setUsed(shop, PLANS.FREE.monthlyVisitors! - 3);
    const let_in = await Promise.all(Array.from({ length: 12 }, (_, i) => admitVisitor(shop.orgId, 'FREE', `visitor-${i}`)));
    expect(let_in.filter(Boolean)).toHaveLength(3);
  });

  it('at the limit, test views count only for recorded visitors', async () => {
    const shop = await createAccount('shop', { plan: 'FREE' });
    const test = await createTest(shop, { status: 'RUNNING' });
    await visit(shop, 'visitor-aaaaaaaa');
    await setUsed(shop, PLANS.FREE.monthlyVisitors!);
    const view = async (visitorId: string) => {
      const variants = test.variants.map((v) => ({ id: v.id, weight: v.trafficWeight }));
      const variantId = assignVariant(visitorId, { id: test.id, trafficPercent: 100, variants })!.id;
      const res = await testEvents(request('/api/snippet/events', {
        json: { key: shop.publicKey, events: [{ testId: test.id, variantId, visitorId, sessionId: 's', eventType: 'IMPRESSION' }] },
      }));
      return (await res.json()).received;
    };
    expect(await view('visitor-aaaaaaaa')).toBe(1);
    expect(await view('visitor-newcomer')).toBe(0);
  });

  it('emails the owner once at 80% and once at the limit', async () => {
    vi.stubEnv('RESEND_API_KEY', 're_test');
    vi.stubEnv('EMAIL_FROM', 'Test <test@example.com>');
    const shop = await createAccount('shop', { plan: 'FREE' });
    const limit = PLANS.FREE.monthlyVisitors!;
    for (const start of [limit * 0.8 - 2, limit - 2]) {
      await setUsed(shop, start);
      for (let i = 0; i < 4; i++) await visit(shop, `visitor-${start}-${i}`);
    }
    expect(emails.map((e) => [e.to, /reached/.test(e.subject)])).toEqual([[shop.email, false], [shop.email, true]]);
  });

  it('shows the account what it used', async () => {
    const shop = await createAccount('shop', { plan: 'FREE' });
    await setUsed(shop, 42);
    expect(await (await me(request('/api/auth/me', { as: shop }))).json()).toMatchObject({ visitors: { used: 42, limit: 5_000 } });
  });
});

describe('confirming an email address', () => {
  beforeEach(() => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('RESEND_API_KEY', 're_test');
    vi.stubEnv('EMAIL_FROM', 'Test <test@example.com>');
  });
  const join = async () => {
    const res = await signup(request('/api/auth/signup', { json: { name: 'Jo', email: 'jo@example.com', password: 'long enough' } }));
    const cookie = `cro_session=${res.cookies.get('cro_session')!.value}`;
    return { cookie, canUse: async () => (await me(request('/api/auth/me', { cookie }))).status === 200 };
  };
  const link = () => /verify-email\?token=([^"]+)/.exec(emails.at(-1)!.html)![1];
  const open = async (token: string) => (await openLink(request(`/api/auth/verify-email?token=${token}`))).headers.get('location');
  const sentAMinuteAgo = () => prisma.user.updateMany({ data: { verificationTokenExpiresAt: new Date(Date.now() + 23.9 * 3_600_000) } });

  it('opens the account only after the link was used', async () => {
    const jo = await join();
    expect(emails).toHaveLength(1);
    expect(await jo.canUse()).toBe(false);
    const token = link();
    expect(await open(token)).toMatch(/\/onboarding$/);
    expect(await jo.canUse()).toBe(true);
    expect(await open(token)).toMatch(/\/confirm-email\?problem=link$/);
  });

  it('sends another link, but not twice in a minute, and only the newest works', async () => {
    const jo = await join();
    const first = link();
    const again = () => resend(request('/api/auth/verify-email', { method: 'POST', cookie: jo.cookie }));
    expect((await again()).status).toBe(429);
    await sentAMinuteAgo();
    expect((await again()).status).toBe(200);
    expect(emails).toHaveLength(2);
    expect(await open(first)).toMatch(/problem=link/);
    expect(await jo.canUse()).toBe(false);
    await open(link());
    expect(await jo.canUse()).toBe(true);
  });

  it('keeps the earlier link if the new email could not be sent', async () => {
    const jo = await join();
    const first = link();
    await sentAMinuteAgo();
    failing.on = true;
    expect((await resend(request('/api/auth/verify-email', { method: 'POST', cookie: jo.cookie }))).status).toBe(502);
    await open(first);
    expect(await jo.canUse()).toBe(true);
  });

  it('needs a sign-in to send another link', async () => {
    expect((await resend(request('/api/auth/verify-email', { method: 'POST' }))).status).toBe(401);
  });

  it('counts a password reset as confirmation, because that link was emailed too', async () => {
    await join();
    await prisma.user.updateMany({ data: { resetToken: 'reset', resetTokenExpiresAt: new Date(Date.now() + 60_000) } });
    await resetPassword(request('/api/auth/reset-password', { json: { token: 'reset', password: 'another one' } }));
    expect((await prisma.user.findFirstOrThrow()).emailVerified).toBe(true);
  });

  it('limits how many accounts one address can make', async () => {
    const attempt = () => {
      const req = request('/api/auth/signup', { json: {} });
      req.headers.set('x-real-ip', '203.0.113.7');
      return signup(req);
    };
    for (let i = 0; i < 10; i++) expect((await attempt()).status).toBe(400);
    expect((await attempt()).status).toBe(429);
  });
});
