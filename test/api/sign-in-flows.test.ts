import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getIntegrationClient } from '@/lib/integrations';
import { readTokens } from '@/lib/integrations/store';
import * as shopifyStart from '@/app/api/auth/shopify/route';
import * as shopifyCallback from '@/app/api/auth/shopify/callback/route';
import * as googleStart from '@/app/api/auth/google/route';
import * as googleCallback from '@/app/api/auth/google/callback/route';
import * as integrations from '@/app/api/integrations/route';
import * as forgot from '@/app/api/auth/forgot-password/route';
import * as reset from '@/app/api/auth/reset-password/route';
import * as signin from '@/app/api/auth/signin/route';
import * as verifyEmail from '@/app/api/auth/verify-email/route';
import * as acceptInvite from '@/app/api/org/invite/accept/route';
import { createSession } from '@/lib/auth/session';
import * as tests from '@/app/api/tests/route';
import { createAccount, request, resetDatabase, type Account } from '../helpers';

// Work that runs after the reply needs a real server. test/api/tracking.test.ts covers it.
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), after: () => {} }));
vi.mock('@/lib/integrations/google-auth', async (original) => ({
  ...(await original<typeof import('@/lib/integrations/google-auth')>()),
  exchangeGoogleCode: async () => ({
    accessToken: 'ya29.secret',
    refreshToken: '1//secret',
    expiresAt: new Date(Date.now() + 3_600_000),
    scope: 'https://www.googleapis.com/auth/analytics.readonly',
  }),
}));

let alice: Account;
let mallory: Account;
const fetchMock = vi.fn();

beforeEach(async () => {
  await resetDatabase();
  alice = await createAccount('alice');
  mallory = await createAccount('mallory');
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset().mockResolvedValue(Response.json({ access_token: 'shpat_secret', scope: 'read_orders' }));
});
afterEach(() => vi.unstubAllGlobals());

const cookieOf = (res: Response) => (res as NextResponse).cookies.getAll().map((c) => `${c.name}=${c.value}`).join('; ');
const errorOf = (res: Response) => new URL(res.headers.get('location')!).searchParams.get('error');

async function startShopify(as: Account, shop = 'alice.myshopify.com') {
  const res = await shopifyStart.GET(request(`/api/auth/shopify?shop=${shop}`, { as }));
  return { cookie: cookieOf(res), state: new URL(res.headers.get('location')!).searchParams.get('state')! };
}

function shopifyReply(opts: { state: string; shop?: string; as?: Account; cookie?: string; secret?: string }) {
  const params = new URLSearchParams({ code: 'abc', shop: opts.shop ?? 'alice.myshopify.com', state: opts.state, timestamp: '1' });
  params.sort();
  params.set('hmac', createHmac('sha256', opts.secret ?? 'shopify-secret').update(params.toString()).digest('hex'));
  return shopifyCallback.GET(request(`/api/auth/shopify/callback?${params}`, { as: opts.as, cookie: opts.cookie }));
}

describe('S3: connecting Shopify', () => {
  it('stores an encrypted token on the account that started it', async () => {
    const { cookie, state } = await startShopify(alice);
    const res = await shopifyReply({ state, cookie, as: alice });
    expect(errorOf(res)).toBeNull();

    const [saved, ...others] = await prisma.integration.findMany();
    expect(others).toEqual([]);
    expect(saved.organizationId).toBe(alice.orgId);
    expect(JSON.stringify(saved)).not.toContain('shpat_secret');
    expect(readTokens(saved).accessToken).toBe('shpat_secret');
  });

  it.each([
    ['someone else signed in', async () => {
      const { cookie, state } = await startShopify(alice);
      return shopifyReply({ state, cookie, as: mallory });
    }],
    ['nobody signed in', async () => shopifyReply(await startShopify(alice))],
    ['a link opened in another browser', async () => shopifyReply({ state: (await startShopify(alice)).state, as: alice })],
    ["another flow's cookie", async () => {
      const { state } = await startShopify(alice);
      return shopifyReply({ state, cookie: (await startShopify(alice)).cookie, as: alice });
    }],
    ['a different store', async () => shopifyReply({ ...(await startShopify(alice)), shop: 'other.myshopify.com', as: alice })],
    ['a reply not signed by Shopify', async () => shopifyReply({ ...(await startShopify(alice)), as: alice, secret: 'guess' })],
    ['the old unsigned state', async () =>
      shopifyReply({ state: Buffer.from(JSON.stringify({ userId: alice.userId, orgId: alice.orgId })).toString('base64'), as: mallory })],
  ])('refuses %s', async (_, attempt) => {
    const res = await attempt();
    expect(errorOf(res)).toMatch(/^shopify_invalid/);
    expect(await prisma.integration.count()).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('never sends anyone to a domain that is not a Shopify store', async () => {
    const res = await shopifyStart.GET(request('/api/auth/shopify?shop=evil.com%23.myshopify.com', { as: alice }));
    expect(errorOf(res)).toBe('shopify_invalid_shop');
  });

  it('issues a state that is useless as a session', async () => {
    const { state } = await startShopify(alice);
    expect((await tests.GET(request('/api/tests', { cookie: `cro_session=${state}` }))).status).toBe(401);
  });

  it('is not open to view-only members', async () => {
    const viewer = await createAccount('viewer', { role: 'VIEWER' });
    expect((await shopifyStart.GET(request('/api/auth/shopify?shop=a.myshopify.com', { as: viewer }))).status).toBe(403);
  });
});

describe('S3: connecting Google', () => {
  async function start(as: Account) {
    const res = await googleStart.GET(request('/api/auth/google?scope=ga4', { as }));
    return { cookie: cookieOf(res), state: new URL(res.headers.get('location')!).searchParams.get('state')! };
  }

  it('connects the account that started it, and refuses anyone else', async () => {
    const flow = await start(alice);
    const url = `/api/auth/google/callback?code=abc&state=${flow.state}`;
    expect(errorOf(await googleCallback.GET(request(url, { as: mallory, cookie: flow.cookie })))).toBe('invalid_state');
    expect(await prisma.integration.count()).toBe(0);

    expect(errorOf(await googleCallback.GET(request(url, { as: alice, cookie: flow.cookie })))).toBeNull();
    const saved = await prisma.integration.findFirstOrThrow();
    expect(saved.organizationId).toBe(alice.orgId);
    expect(readTokens(saved)).toEqual({ accessToken: 'ya29.secret', refreshToken: '1//secret' });
  });

  it("does not accept a Shopify flow's state", async () => {
    const { state } = await startShopify(alice);
    const res = await googleCallback.GET(
      request(`/api/auth/google/callback?code=abc&state=${state}`, { as: alice, cookie: (await start(alice)).cookie }),
    );
    expect(errorOf(res)).toBe('invalid_state');
  });
});

describe('S4: integrations', () => {
  const connectClarity = (as: Account) =>
    integrations.POST(request('/api/integrations', { as, json: { type: 'CLARITY', metadata: { projectId: 'p1', apiKey: 'clarity-secret' } } }));

  it('never sends a token or key to the browser', async () => {
    expect(await (await connectClarity(alice)).text()).not.toContain('secret');
    const listed = await (await integrations.GET(request('/api/integrations', { as: alice }))).text();
    expect(listed).toContain('p1');
    expect(listed).not.toMatch(/secret|accessToken|refreshToken|v1\./);
  });

  it("can't be seen, used or removed by another account", async () => {
    await connectClarity(alice);
    expect((await (await integrations.GET(request('/api/integrations', { as: mallory }))).json()).integrations).toEqual([]);
    await integrations.DELETE(request('/api/integrations?type=CLARITY', { method: 'DELETE', as: mallory }));
    expect(await prisma.integration.count()).toBe(1);
    await expect(getIntegrationClient('GA4', mallory.orgId)).rejects.toThrow();
  });

  it('deletes the stored key when disconnected', async () => {
    await connectClarity(alice);
    await integrations.DELETE(request('/api/integrations?type=CLARITY', { method: 'DELETE', as: alice }));
    expect(await prisma.integration.count()).toBe(0);
  });

  it("does not let anyone type in a Shopify store, or a Google property before connecting", async () => {
    for (const json of [
      { type: 'SHOPIFY', metadata: { shop: 'evil.com', accessToken: 'x' } },
      { type: 'GA4', metadata: { propertyId: '123' } },
    ]) {
      expect((await integrations.POST(request('/api/integrations', { as: alice, json }))).status).toBeOneOf([400, 409]);
    }
    expect(await prisma.integration.count()).toBe(0);
  });
});

describe('forgotten password', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('says so when the site cannot send email, the same for every address', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('RESEND_API_KEY', '');
    vi.stubEnv('EMAIL_FROM', '');
    const { email } = await prisma.user.findFirstOrThrow({ where: { id: alice.userId } });
    const answers = await Promise.all([email, 'nobody@example.com'].map(async (address) => {
      const res = await forgot.POST(request('/api/auth/forgot-password', { json: { email: address } }));
      return [res.status, await res.json()];
    }));
    expect(answers[0]).toEqual([503, { error: expect.stringMatching(/not set up/) }]);
    expect(answers[1]).toEqual(answers[0]);
    expect(await prisma.user.count({ where: { resetToken: { not: null } } })).toBe(0);
  });

  describe('after a reset', () => {
    const list = (cookie: string) => tests.GET(request('/api/tests', { cookie })).then((r) => r.status);
    /** Someone who signed in a minute ago, on another device. */
    const earlier = async (account: Account) => {
      vi.useFakeTimers({ toFake: ['Date'], now: Date.now() - 60_000 });
      const token = await createSession({ userId: account.userId, orgId: account.orgId, email: account.email, orgRole: 'OWNER' });
      vi.useRealTimers();
      return `cro_session=${token}`;
    };
    const resetPassword = async (account: Account) => {
      await prisma.user.update({ where: { id: account.userId }, data: { resetToken: 'reset', resetTokenExpiresAt: new Date(Date.now() + 60_000) } });
      return reset.POST(request('/api/auth/reset-password', { json: { token: 'reset', password: 'a new password' } }));
    };

    it('signs out every device, and lets the new password in', async () => {
      const [old, other] = [await earlier(alice), await earlier(mallory)];
      expect(await list(old)).toBe(200);
      const res = await resetPassword(alice);
      expect(cookieOf(res)).toBe('cro_session=');
      expect(await list(old)).toBe(401);
      expect(await list(other)).toBe(200);

      const again = await signin.POST(request('/api/auth/signin', { json: { email: alice.email, password: 'a new password' } }));
      expect(await list(cookieOf(again))).toBe(200);
    });

    it('refuses an old sign-in for invites and confirmation emails too', async () => {
      const old = await earlier(alice);
      await resetPassword(alice);
      await prisma.orgInvite.create({
        data: { organizationId: mallory.orgId, email: alice.email, role: 'ADMIN', token: 'invite', expiresAt: new Date(Date.now() + 60_000) },
      });
      expect((await acceptInvite.POST(request('/api/org/invite/accept', { cookie: old, json: { token: 'invite' } }))).status).toBe(401);
      expect((await verifyEmail.POST(request('/api/auth/verify-email', { method: 'POST', cookie: old }))).status).toBe(401);
    });
  });
});
