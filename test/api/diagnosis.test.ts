import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Prisma } from '@prisma/client';
import { fetchGoogleAds, listGoogleAccounts } from '@/lib/ads/google';
import { syncAds } from '@/lib/ads/sync';
import { prisma } from '@/lib/prisma';
import { answer, findRow, loadDiagnosis, otherReasons, rowsFor, visitsThatLeft } from '@/lib/diagnosis/diagnose';
import { refreshDue, refreshSource, sourceStatus } from '@/lib/diagnosis/refresh';
import { saveIntegration } from '@/lib/integrations/store';
import * as accounts from '@/app/api/ads/accounts/route';
import * as angle from '@/app/api/diagnosis/angle/route';
import * as evidence from '@/app/api/diagnosis/evidence/route';
import * as promise from '@/app/api/diagnosis/promise/route';
import * as integrations from '@/app/api/integrations/route';
import * as metaStart from '@/app/api/auth/meta/route';
import * as metaCallback from '@/app/api/auth/meta/callback/route';
import { createAccount, request, resetDatabase, type Account } from '../helpers';

vi.mock('@/lib/net/safe-fetch', async (original) => ({
  ...(await original<object>()),
  fetchPublicPage: async (url: string) => ({ status: 200, url: new URL(url), locked: false, html: '<main><h1>Our boards</h1>Ask jo@shop.example</main>' }),
}));
vi.mock('next/server', async (original) => ({ ...(await original<object>()), after: (task: () => unknown) => void task }));

const fetchMock = vi.fn();
const logged = vi.fn();
let alice: Account;
let mallory: Account;
const NOW = Date.now();
const today = new Date(NOW).toISOString().slice(0, 10);

beforeEach(async () => {
  await resetDatabase();
  alice = await createAccount('alice');
  mallory = await createAccount('mallory');
  vi.stubGlobal('fetch', fetchMock.mockReset());
  vi.stubEnv('META_APP_ID', 'app');
  vi.stubEnv('META_APP_SECRET', 'meta-secret');
  vi.spyOn(console, 'error').mockImplementation(logged.mockReset());
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** Visits whose furthest step is given as [none, viewed, added, checkout, ordered]. */
async function visits(as: Account, reached: number[], change: Partial<Prisma.SessionCreateManyInput> = {}, prefix = `${Math.random()}`) {
  const startedAt = new Date(NOW - 3_600_000);
  const rows = reached.flatMap((n, step) => Array.from({ length: n }, (_, i) => ({ id: `${prefix}-${step}-${i}`, step })));
  await prisma.visitor.createMany({ data: rows.map((r) => ({ organizationId: as.orgId, id: r.id })) });
  await prisma.session.createMany({
    data: rows.map((r) => ({
      organizationId: as.orgId, id: r.id, visitorId: r.id, startedAt, lastSeenAt: startedAt, newVisitor: true, device: 'mobile', landingPath: '/a', channel: 'direct', ...change,
    })),
  });
  const types = ['PRODUCT_VIEW', 'ADD_TO_CART', 'CHECKOUT_START'] as const;
  await prisma.trackedEvent.createMany({
    // Only the furthest event: earlier steps must be implied
    data: rows.filter((r) => r.step > 0).map((r) => ({ organizationId: as.orgId, sessionId: r.id, visitorId: r.id, key: r.id, type: types[Math.min(r.step, 3) - 1], occurredAt: startedAt })),
  });
  await prisma.order.createMany({
    data: rows.filter((r) => r.step === 4).map((r) => ({
      organizationId: as.orgId, shop: 's', shopifyId: r.id, name: '#1', placedAt: startedAt, shopifyUpdatedAt: startedAt, total: 10, currency: 'USD', visitorId: r.id, sessionId: r.id,
    })),
  });
}
const NORMAL = [100, 300, 40, 20, 40]; // 500 visits: 80% view, 25% of those add
const fromAd = (adId: string) => ({ platform: 'meta', adId, channel: 'paid_social' });

describe('the diagnosis', () => {
  it('finds the ad whose visitors leave, the step, and the visits behind it', async () => {
    await visits(alice, NORMAL);
    await visits(alice, [100, 390, 5, 3, 2], fromAd('1203'));
    await visits(alice, [5, 5, 0, 0, 0], fromAd('77'));
    const d = await loadDiagnosis(alice.orgId, 30);

    const { findings, judged, unjudged } = answer(d);
    expect({ judged, unjudged }).toEqual({ judged: 1, unjudged: 1 });
    expect(findings).toMatchObject([{ view: 'ads', key: 'meta:1203', funnel: { sessions: 500, leak: { key: 'added' } } }]);
    expect(findings[0].funnel.steps[1]).toMatchObject({ entered: 400, passed: 10, normal: 100 / 405 });

    const left = await visitsThatLeft(d, 'ads', 'meta:1203', 'added', 1000);
    expect(left).toHaveLength(390);
    expect(rowsFor(d, 'channels').map((r) => [r.key, r.funnel.verdict])).toEqual([['paid_social', 'drop'], ['direct', 'normal']]);
  });

  it('counts a purchase in a later visit, but not as an order in this one', async () => {
    await visits(alice, [0, 2], fromAd('1'), 'v');
    await prisma.order.create({
      data: { organizationId: alice.orgId, shop: 's', shopifyId: 'late', name: '#2', placedAt: new Date(NOW), shopifyUpdatedAt: new Date(NOW), total: 5, currency: 'USD', visitorId: 'v-1-0', sessionId: 'another' },
    });
    expect(findRow(await loadDiagnosis(alice.orgId, 7), 'ads', 'meta:1')).toMatchObject({ later: 1, revenue: 0, funnel: { steps: [{}, {}, {}, { passed: 0 }] } });
  });

  it('compares a landing page with itself in the period before', async () => {
    const before = new Date(NOW - 10 * 86_400_000);
    await visits(alice, NORMAL, { startedAt: before });
    await visits(alice, [100, 390, 5, 3, 2]);
    expect(rowsFor(await loadDiagnosis(alice.orgId, 7), 'landing')).toMatchObject([{ key: '/a', funnel: { leak: { key: 'added' } } }]);
  });

  it("never reads another account's visits, ads or notes", async () => {
    await visits(alice, NORMAL);
    await visits(alice, [100, 390, 5, 3, 2], fromAd('1203'));
    await prisma.evidence.create({ data: { organizationId: alice.orgId, kind: 'CUSTOMERS', path: '/a', text: 'x', sampleSize: 1, url: 'https://e.example' } });
    const d = await loadDiagnosis(mallory.orgId, 30);
    expect([d.cells.length, d.ads.size, d.cost.size]).toEqual([0, 0, 0]);
    expect(findRow(d, 'ads', 'meta:1203')).toBeNull();
    expect(await visitsThatLeft(d, 'ads', 'meta:1203', 'added')).toEqual([]);
    expect(await otherReasons(d, ['/a'], [])).toEqual([]);
  });
});

const connectMeta = (as: Account, metadata: Prisma.InputJsonObject = { accountId: '5', accountName: 'Boards', currency: 'EUR' }) =>
  saveIntegration(as.orgId, 'META_ADS', { accessToken: 'meta-token' }, metadata);

/** Meta's answers, for one ad with one day of cost. */
function meta(spend = '12.34') {
  fetchMock.mockImplementation(async (input: string) => {
    const url = new URL(input);
    if (url.pathname.endsWith('/me/adaccounts')) return json({ data: [{ account_id: '5', name: 'Boards', currency: 'EUR' }] });
    if (url.pathname.endsWith('/insights')) {
      const range = JSON.parse(url.searchParams.get('time_range')!);
      if (range.until !== today) return json({ data: [] });
      if (!url.searchParams.has('after')) return json({ data: [], paging: { next: 'https://x?access_token=leak', cursors: { after: 'c1' } } });
      return json({ data: [{ ad_id: '1203', ad_name: 'Blue', adset_id: '7', adset_name: 'Set', campaign_id: '11', campaign_name: 'Winter', date_start: today, spend, impressions: '1000', inline_link_clicks: '20' }] });
    }
    return json({ 1203: { id: '1203', effective_status: 'ACTIVE', creative: { object_story_spec: { link_data: { message: 'Free shipping today', name: 'The board', link: 'https://shop.example/a' } } } } });
  });
}

describe('ad accounts', () => {
  it('copies ads and cost from Meta, only reads, and updates rather than doubles', async () => {
    await connectMeta(alice);
    meta();
    await refreshSource(alice.orgId, 'META_ADS');
    await angle.PUT(request('/api/diagnosis/angle', { method: 'PUT', as: alice, json: { platform: 'meta', adId: '1203', angle: 'Shipping' } }));
    meta('15');
    await refreshSource(alice.orgId, 'META_ADS');

    expect(await prisma.ad.findMany()).toMatchObject([{ id: '1203', name: 'Blue', campaignName: 'Winter', headlines: ['The board'], bodies: ['Free shipping today'], angle: 'Shipping' }]);
    const days = await prisma.adDaily.findMany();
    expect(days.map((d) => [d.adId, Number(d.spend), d.clicks])).toEqual([['1203', 15, 20]]);
    expect(fetchMock.mock.calls.every(([, init]) => !init.method || init.method === 'GET')).toBe(true);
    expect(fetchMock.mock.calls.some(([url]) => url.includes('meta-token'))).toBe(false);
    expect(await sourceStatus(alice.orgId)).toMatchObject([{ type: 'META_ADS', error: null, accountName: 'Boards' }]);
  });

  it('shows a refused connection in plain words and keeps what was read', async () => {
    await connectMeta(alice);
    meta();
    await refreshSource(alice.orgId, 'META_ADS');
    fetchMock.mockImplementation(async () => json({ error: { code: 190, message: 'token meta-token expired' } }, 400));
    await refreshSource(alice.orgId, 'META_ADS');
    const [status] = await sourceStatus(alice.orgId);
    expect(status.error).toMatch(/connect it again/);
    expect(status.ok).not.toBeNull();
    expect(await prisma.adDaily.count()).toBe(1);
    expect(JSON.stringify(logged.mock.calls)).not.toContain('meta-token');
  });

  it('reads again only when it is due', async () => {
    await connectMeta(alice);
    meta();
    await refreshDue(alice.orgId);
    const calls = fetchMock.mock.calls.length;
    await refreshDue(alice.orgId);
    await refreshDue(alice.orgId, true);
    expect(fetchMock.mock.calls.length).toBe(calls);
  });

  it('only accepts an account from the sign-in itself, and removes the data on disconnect', async () => {
    await connectMeta(alice, {});
    meta();
    const choose = (accountId: string, as = alice) => accounts.POST(request('/api/ads/accounts', { as, json: { platform: 'meta', accountId } }));
    expect((await choose('999')).status).toBe(400);
    expect((await choose('5', mallory)).status).toBe(502);
    expect((await choose('5')).status).toBe(200);
    await syncAds(alice.orgId, 'meta', null);
    expect(await prisma.ad.count()).toBe(1);

    await integrations.DELETE(request('/api/integrations?type=META_ADS', { method: 'DELETE', as: mallory }));
    expect(await prisma.ad.count()).toBe(1);
    await integrations.DELETE(request('/api/integrations?type=META_ADS', { method: 'DELETE', as: alice }));
    expect([await prisma.ad.count(), await prisma.adDaily.count()]).toEqual([0, 0]);
  });

  it('signs in with Meta only for the browser and account that started it', async () => {
    const start = await metaStart.GET(request('/api/auth/meta', { as: alice }));
    const to = new URL(start.headers.get('location')!);
    expect(to.searchParams.get('scope')).toBe('ads_read');
    const state = to.searchParams.get('state')!;
    const cookie = start.headers.get('set-cookie')!.split(';')[0];
    fetchMock.mockImplementation(async (url: string) => json({ access_token: url.includes('fb_exchange_token') ? 'long' : 'short', expires_in: 5_000_000 }));
    const back = (as: Account, c?: string) => metaCallback.GET(request(`/api/auth/meta/callback?code=x&state=${state}`, { as, cookie: c }));

    expect((await back(mallory, cookie)).headers.get('location')).toContain('error=');
    expect((await back(alice)).headers.get('location')).toContain('error=');
    expect((await back(alice, cookie)).headers.get('location')).toContain('success=meta');
    const saved = await prisma.integration.findFirstOrThrow();
    expect(saved).toMatchObject({ organizationId: alice.orgId, type: 'META_ADS' });
    expect(saved.accessToken).not.toContain('long');
  });

  it('reads Google ads through a manager account, and Performance Max by campaign', async () => {
    const queries: string[] = [];
    fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
      if (url.endsWith(':listAccessibleCustomers')) return json({ resourceNames: ['customers/1', 'customers/2'] });
      if (url.includes('customers/2/')) return json({ error: { details: [{ errors: [{ errorCode: { authorizationError: 'CUSTOMER_NOT_ENABLED' } }] }] } }, 403);
      const { query } = JSON.parse(String(init.body));
      queries.push(url);
      if (query.includes('FROM customer_client')) return json({ results: [{ customerClient: { id: '33', descriptiveName: 'Boards', currencyCode: 'USD' } }] });
      expect((init.headers as Record<string, string>)['login-customer-id']).toBe('1');
      const metrics = { segments: { date: today }, metrics: { costMicros: '2500000', impressions: '10', clicks: '2' } };
      if (query.includes('FROM ad_group_ad')) {
        return json({ results: [{ campaign: { id: '8', name: 'Search' }, adGroup: { id: '9', name: 'Boards' }, adGroupAd: { status: 'ENABLED', ad: { id: '44', finalUrls: ['https://s.example/a'], responsiveSearchAd: { headlines: [{ text: 'Buy boards' }], descriptions: [{ text: 'Fast' }] } } }, ...metrics }] });
      }
      if (query.includes('FROM campaign')) return json({ results: [{ campaign: { id: '55', name: 'PMax', status: 'ENABLED' }, ...metrics }] });
      if (query.includes('asset_group_asset.field_type')) return json({ results: [{ campaign: { id: '55' }, assetGroupAsset: { fieldType: 'HEADLINE' }, asset: { textAsset: { text: 'All boards' } } }] });
      return json({});
    });
    const [account, ...rest] = await listGoogleAccounts('t');
    expect(rest).toEqual([]);
    expect(account).toMatchObject({ id: '33', loginCustomerId: '1' });
    const data = await fetchGoogleAds('t', account, new Date(today), new Date(today));
    expect(data.ads).toMatchObject([{ id: '44', name: 'Buy boards', adGroupId: '9' }, { id: 'campaign:55', name: 'PMax', headlines: ['All boards'] }]);
    expect(data.days).toMatchObject([{ adId: '44', spend: 2.5 }, { adId: 'campaign:55', spend: 2.5 }]);
    expect(queries.every((url) => url.endsWith('googleAds:search'))).toBe(true);
  });
});

describe('reasons people add', () => {
  const note = { kind: 'RECORDINGS', path: '/a', text: 'They look for the size chart', sampleSize: 6, url: 'https://clarity.microsoft.com/player/1' };
  const add = (change: object = {}, as = alice) => evidence.POST(request('/api/diagnosis/evidence', { as, json: { ...note, ...change } }));

  it('need a sample size, a link and no personal details, and can never claim to be measured or AI', async () => {
    for (const bad of [{ kind: 'AI' }, { kind: 'measured' }, { sampleSize: 0 }, { url: 'javascript:alert(1)' }, { url: '' }, { text: 'jo@shop.com said so' }]) {
      expect((await add(bad)).status).toBe(400);
    }
    expect((await add()).status).toBe(201);
    const [reason] = await otherReasons(await loadDiagnosis(alice.orgId, 30), ['/a'], []);
    expect(reason).toMatchObject({ label: 'RECORDINGS', sample: '6 recordings of /a', href: note.url });
  });

  it('are refused for viewers and other accounts', async () => {
    const viewer = await createAccount('viewer', { role: 'VIEWER' });
    expect((await add({}, viewer)).status).toBe(403);
    const { id } = await (await add()).json();
    expect((await evidence.DELETE(request(`/api/diagnosis/evidence?id=${id}`, { method: 'DELETE', as: mallory }))).status).toBe(404);
    expect(await prisma.evidence.count()).toBe(1);
  });

  it('shows an AI guess only for its own ad, and refuses to compare what is not known', async () => {
    await prisma.evidence.create({ data: { organizationId: alice.orgId, kind: 'AI', platform: 'meta', adId: '1', path: '/a', text: 'guess', sampleSize: 1, url: 'https://s.example/a' } });
    const d = await loadDiagnosis(alice.orgId, 30);
    expect(await otherReasons(d, ['/a'], ['meta:2'])).toEqual([]);
    expect(await otherReasons(d, ['/a'], ['meta:1'])).toMatchObject([{ label: 'AI' }]);
    const res = await promise.POST(request('/api/diagnosis/promise', { as: mallory, json: { platform: 'meta', adId: '1', path: '/a' } }));
    expect(res.status).toBe(502);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('comparing an ad with its page', () => {
  const compareAd = () => promise.POST(request('/api/diagnosis/promise', { as: alice, json: { platform: 'meta', adId: '1', path: '/a' } }));
  const reply = (stop_reason: string, answer: object) =>
    json({ id: 'm', type: 'message', role: 'assistant', model: 'm', content: [{ type: 'text', text: JSON.stringify(answer) }], stop_reason, usage: { input_tokens: 1, output_tokens: 1 } });
  const guess = {
    promise: 'Free shipping', match: 'missing', summary: 'The page opens with boards, not shipping.',
    gaps: [{ adQuote: 'Free shipping', problem: 'Not mentioned' }, { adQuote: 'Half price', problem: 'Made up' }],
  };
  beforeEach(async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'k');
    await prisma.ad.create({ data: { organizationId: alice.orgId, platform: 'meta', id: '1', headlines: ['Free shipping on boards'], bodies: [], link: 'https://shop.example/a?x=1' } });
  });

  it('stores one checked guess per ad and page, and sends no contact details or tools', async () => {
    fetchMock.mockImplementation(async () => reply('end_turn', guess));
    expect((await compareAd()).status).toBe(200);
    expect((await compareAd()).status).toBe(200);
    const [saved, ...more] = await prisma.evidence.findMany();
    expect(more).toEqual([]);
    expect(saved).toMatchObject({ kind: 'AI', url: 'https://shop.example/a?x=1', detail: { gaps: [{ adQuote: 'Free shipping' }], headline: 'Our boards' } });
    expect((saved.detail as { gaps: unknown[] }).gaps).toHaveLength(1);

    const body = String(fetchMock.mock.calls[0][1].body);
    expect(body).not.toContain('jo@shop.example');
    expect(JSON.parse(body)).not.toHaveProperty('tools');
  });

  it('stores nothing when the model declines', async () => {
    fetchMock.mockImplementation(async () => reply('refusal', guess));
    expect((await compareAd()).status).toBe(502);
    expect(await prisma.evidence.count()).toBe(0);
  });
});
