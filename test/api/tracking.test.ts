import { createHmac, randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/prisma';
import { readTokens, saveIntegration } from '@/lib/integrations/store';
import { getShopifyAccess } from '@/lib/integrations/shopify-client';
import { computeTestResults, dailyConverters } from '@/lib/stats';
import { recentOrders, trafficReport, trafficTotals, VIEWS, type View } from '@/lib/tracking/report';
import * as collect from '@/app/api/collect/route';
import * as webhook from '@/app/api/webhooks/shopify/route';
import * as sync from '@/app/api/orders/sync/route';
import { createAccount, createTest, request, resetDatabase, type Account } from '../helpers';

const SHOP = 'alice.myshopify.com';
const YESTERDAY = new Date(Date.now() - 86_400_000);
const fetchMock = vi.fn();
let alice: Account;
let mallory: Account;

beforeEach(async () => {
  await resetDatabase();
  alice = await createAccount('alice');
  mallory = await createAccount('mallory');
  vi.stubGlobal('fetch', fetchMock.mockReset());
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const connect = (as: Account, shop = SHOP, expiresAt: Date | null = null) =>
  saveIntegration(as.orgId, 'SHOPIFY', { accessToken: 'shpat_old', refreshToken: 'shprt_old', expiresAt }, { shop });

/** One visit from an ad, as the storefront script sends it. */
function visit(change: { key?: string; visitorId?: string; sessionId?: string; params?: object; events?: object[] } = {}) {
  return {
    key: change.key ?? alice.publicKey,
    visitorId: change.visitorId ?? 'visitor-0001',
    session: {
      id: change.sessionId ?? 'session-0001',
      device: 'mobile',
      age: 5000,
      landing: { path: '/products/board', referrer: null, params: change.params ?? { utm_source: 'meta', utm_medium: 'paid_social', utm_campaign: 'Winter', utm_content: 'Blue board', cid: '11', adid: '1203', fbclid: 'x' } },
    },
    events: change.events ?? [{ key: 'a', type: 'PAGE_VIEW', path: '/products/board', age: 4000 }],
  };
}
const send = (json: object) => collect.POST(request('/api/collect', { json }));

function orderPayload(change: object = {}) {
  return {
    admin_graphql_api_id: 'gid://shopify/Order/820982911946154508',
    name: '#1001',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    cancelled_at: null,
    test: true,
    financial_status: 'paid',
    current_total_price: '699.95',
    currency: 'USD',
    note_attributes: [
      { name: '__cp_visitor', value: 'visitor-0001' },
      { name: '__cp_session', value: 'session-0001' },
      { name: '__cp_ad', value: '1203' },
    ],
    ...change,
  };
}

function fromShopify(payload: object, opts: { topic?: string; secret?: string; shop?: string; triggeredAt?: Date } = {}) {
  const body = JSON.stringify(payload);
  return webhook.POST(
    new NextRequest('http://localhost:3000/api/webhooks/shopify', {
      method: 'POST',
      body,
      headers: {
        'x-shopify-topic': opts.topic ?? 'orders/create',
        'x-shopify-shop-domain': opts.shop ?? SHOP,
        'x-shopify-triggered-at': (opts.triggeredAt ?? new Date()).toISOString(),
        'x-shopify-hmac-sha256': createHmac('sha256', opts.secret ?? 'shopify-secret').update(body).digest('base64'),
      },
    }),
  );
}

describe('recording visits', () => {
  it('stores how the session started once, however often it is sent', async () => {
    expect(await (await send(visit())).json()).toEqual({ received: 1 });
    await send(visit({ params: {}, events: [{ key: 'b', type: 'SCROLL', data: { depth: 50 }, age: 0 }, { key: 'a', type: 'PAGE_VIEW', age: 0 }] }));

    const session = await prisma.session.findFirstOrThrow({ include: { events: { orderBy: { occurredAt: 'asc' } } } });
    expect(session).toMatchObject({ organizationId: alice.orgId, channel: 'paid_social', adId: '1203', campaignId: '11', landingPath: '/products/board', newVisitor: true });
    expect(session.events.map((e) => e.type)).toEqual(['PAGE_VIEW', 'SCROLL']);

    await send(visit({ sessionId: 'session-0002' }));
    expect(await prisma.session.findFirst({ where: { id: 'session-0002' } })).toMatchObject({ newVisitor: false });
  });

  it('refuses details that are not on the list, and impossible amounts', async () => {
    for (const event of [
      { key: 'a', type: 'PURCHASE', data: { orderId: 'x' }, age: 0 },
      { key: 'a', type: 'PURCHASE', data: { orderId: '1', total: -5, currency: 'USD' }, age: 0 },
      { key: 'a', type: 'PURCHASE', data: { orderId: '1', total: 5_000_000, currency: 'USD' }, age: 0 },
      { key: 'a', type: 'PURCHASE', data: { orderId: '1', total: 5, currency: '<b>' }, age: 0 },
      { key: 'a', type: 'SCROLL', data: { depth: 'jo@x.com' }, age: 0 },
      { key: 'a', type: 'REFUND', age: 0 },
    ]) expect((await send(visit({ events: [event] }))).status).toBe(400);

    await send(visit({ events: [{ key: 'a', type: 'ADD_TO_CART', data: { product: 'board', email: 'jo@x.com', revenue: 999 }, age: 0 }] }));
    expect((await prisma.trackedEvent.findFirstOrThrow()).data).toEqual({ product: 'board' });
  });

  it('keeps the furthest step of each visit, in whatever order events arrive', async () => {
    const step = (as = alice) => prisma.session.findFirst({ where: { organizationId: as.orgId, id: 'session-0001' }, select: { reachedStep: true, scrolledHalfway: true } });
    const event = (type: string, data = {}) => ({ key: `${type}${JSON.stringify(data)}`, type, data, age: 0 });
    await send(visit({ key: mallory.publicKey }));
    await send(visit({ events: [event('PAGE_VIEW'), event('SCROLL', { depth: 25 })] }));
    expect(await step()).toEqual({ reachedStep: 0, scrolledHalfway: false });
    await send(visit({ events: [event('PRODUCT_VIEW', { product: 'board' }), event('CHECKOUT_START'), event('SCROLL', { depth: 50 })] }));
    expect(await step()).toEqual({ reachedStep: 3, scrolledHalfway: true });
    await send(visit({ events: [event('ADD_TO_CART'), event('SCROLL', { depth: 10 })] }));
    expect(await step()).toEqual({ reachedStep: 3, scrolledHalfway: true });
    expect(await step(mallory)).toEqual({ reachedStep: 0, scrolledHalfway: false });
  });

  it('keeps accounts and visitors apart', async () => {
    await send(visit());
    // The same IDs under another account are another visitor
    await send(visit({ key: mallory.publicKey }));
    expect(await prisma.session.count({ where: { organizationId: mallory.orgId } })).toBe(1);
    // Someone else's session can't be added to
    expect(await (await send(visit({ visitorId: 'visitor-0002', events: [{ key: 'z', type: 'PAGE_VIEW', age: 0 }] }))).json()).toEqual({ received: 0 });
    expect(await (await send(visit({ key: 'pk_unknown' }))).json()).toEqual({ received: 0 });
    expect(await prisma.trackedEvent.count()).toBe(2);
  });
});

describe('orders from Shopify', () => {
  beforeEach(() => connect(alice));

  it('shows the right ad, session and revenue for an order', async () => {
    await send(visit({ events: [{ key: 'a', type: 'PRODUCT_VIEW', data: { product: 'board' }, age: 0 }, { key: 'b', type: 'ADD_TO_CART', age: 0 }] }));
    expect((await fromShopify(orderPayload())).status).toBe(200);

    const [order] = await recentOrders(alice.orgId, YESTERDAY);
    expect(order).toMatchObject({ shopifyId: '820982911946154508', name: '#1001', total: 699.95, currency: 'USD', test: true });
    expect(order.session).toMatchObject({ id: 'session-0001', adId: '1203', utmContent: 'Blue board' });

    expect(await trafficReport(alice.orgId, 'ads', YESTERDAY)).toEqual([
      { key: '1203', name: 'Blue board', campaign: 'Winter', platform: 'meta', sessions: 1, users: 1, productViews: 1, addsToCart: 1, checkouts: 0, orders: 1, revenue: 699.95, matched: 1, matchedRevenue: 699.95 },
    ]);
    expect(await trafficTotals(alice.orgId, YESTERDAY)).toEqual({ sessions: 1, users: 1, orders: 1, matched: 1, revenue: 699.95, currency: 'USD' });
    expect(await recentOrders(mallory.orgId, YESTERDAY)).toEqual([]);
    expect(await trafficReport(mallory.orgId, 'ads', YESTERDAY)).toEqual([]);
  });

  it('adds up to the same totals in every view, matched or not', async () => {
    await send(visit());
    await fromShopify(orderPayload());
    await fromShopify(orderPayload({ admin_graphql_api_id: 'gid://shopify/Order/2', note_attributes: [], current_total_price: '10.05' }));
    for (const view of Object.keys(VIEWS) as View[]) {
      const rows = await trafficReport(alice.orgId, view, YESTERDAY);
      expect(rows.reduce((sum, r) => sum + r.orders, 0), view).toBe(2);
      expect(rows.reduce((sum, r) => sum + r.revenue, 0), view).toBeCloseTo(710);
      // Rates leave out the order nobody was recorded for
      expect(rows.reduce((sum, r) => sum + r.matched, 0), view).toBe(1);
      expect(rows.reduce((sum, r) => sum + r.matchedRevenue, 0), view).toBeCloseTo(699.95);
      expect(rows.reduce((sum, r) => sum + r.sessions, 0), view).toBe(1);
    }
  });

  it.each(['order first', 'pixel first'])('links a "Buy it now" order through the pixel, %s', async (first) => {
    await send(visit());
    const steps = [
      () => fromShopify(orderPayload({ note_attributes: [] })),
      () => send(visit({ events: [{ key: 'purchase', type: 'PURCHASE', data: { orderId: '820982911946154508' }, age: 0 }] })),
    ];
    if (first === 'pixel first') steps.reverse();
    for (const step of steps) await step();
    expect(await prisma.order.findFirstOrThrow()).toMatchObject({ visitorId: 'visitor-0001', sessionId: 'session-0001', adId: '1203' });
  });

  it('follows refunds, ignores repeats and older updates', async () => {
    const at = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString();
    await fromShopify(orderPayload({ updated_at: at(0) }));
    await fromShopify(orderPayload({ updated_at: at(20), current_total_price: '100.00', financial_status: 'partially_refunded', note_attributes: [] }), { topic: 'orders/updated' });
    await fromShopify(orderPayload({ updated_at: at(10), current_total_price: '500.00' }), { topic: 'orders/updated' });
    const [order, ...others] = await recentOrders(alice.orgId, YESTERDAY);
    expect(others).toEqual([]);
    expect(order).toMatchObject({ total: 100, financialStatus: 'partially_refunded', sessionId: 'session-0001' });

    await fromShopify(orderPayload({ updated_at: at(30), cancelled_at: at(30) }), { topic: 'orders/updated' });
    expect((await trafficTotals(alice.orgId, YESTERDAY)).orders).toBe(0);
  });

  it('accepts nothing that Shopify did not sign, and stores no customer details', async () => {
    expect((await fromShopify(orderPayload(), { secret: 'guess' })).status).toBe(401);
    expect((await fromShopify(orderPayload(), { shop: 'other.myshopify.com' })).status).toBe(200);
    expect(await prisma.order.count()).toBe(0);
    await fromShopify(orderPayload({ email: 'jo@x.com', customer: { first_name: 'Jo' }, note_attributes: [{ name: 'Gift note', value: 'For Jo' }, { name: '__cp_visitor', value: "x'; DROP" }] }));
    expect(JSON.stringify(await prisma.order.findFirstOrThrow())).not.toMatch(/Jo|jo@x|DROP/);
  });

  it('forgets the connection when the app is removed, but not for an old notice', async () => {
    await fromShopify({}, { topic: 'app/uninstalled', triggeredAt: YESTERDAY });
    expect(await prisma.integration.count()).toBe(1);
    await fromShopify({}, { topic: 'app/uninstalled', triggeredAt: new Date(Date.now() + 1000) });
    expect(await prisma.integration.count()).toBe(0);
  });
});

describe('sales from the checkout pixel, without Shopify', () => {
  const sale = (orderId: string, total: number, change: Parameters<typeof visit>[0] = {}) =>
    send(visit({ ...change, events: [{ key: 'purchase', type: 'PURCHASE', data: { orderId, total, currency: 'USD', test: true }, age: 0 }] }));

  it('saves a sale once, with its ad and session, for the right account', async () => {
    await send(visit());
    await sale('501', 49.99);
    await sale('501', 9999, { sessionId: 'session-0002' }); // a repeat can't change the amount
    const [order, ...others] = await recentOrders(alice.orgId, YESTERDAY);
    expect(others).toEqual([]);
    expect(order).toMatchObject({ shopifyId: '501', total: 49.99, currency: 'USD', test: true, adId: '1203', session: { id: 'session-0001' } });
    expect(await trafficTotals(alice.orgId, YESTERDAY)).toMatchObject({ orders: 1, matched: 1, revenue: 49.99 });
    expect(await prisma.order.count({ where: { organizationId: mallory.orgId } })).toBe(0);
    expect((await prisma.trackedEvent.findFirstOrThrow({ where: { type: 'PURCHASE' } })).data).toEqual({ orderId: '501' });
  });

  it('needs an amount, and stops counting after ten orders in one visit', async () => {
    await send(visit({ events: [{ key: 'purchase', type: 'PURCHASE', data: { orderId: '500' }, age: 0 }] }));
    expect(await prisma.order.count()).toBe(0);
    for (let i = 0; i < 12; i++) await sale(String(600 + i), 10);
    expect(await prisma.order.count()).toBe(10);
  });

  it('leaves amounts to Shopify while it is connected, and gives way to it later', async () => {
    await sale('820982911946154508', 5);
    await connect(alice);
    await sale('777', 5);
    expect(await prisma.order.count()).toBe(1);
    await fromShopify(orderPayload({ note_attributes: [] }));
    expect(await recentOrders(alice.orgId, YESTERDAY)).toMatchObject([{ name: '#1001', shop: SHOP, total: 699.95, sessionId: 'session-0001' }]);
  });

  it('makes test results compare purchases', async () => {
    const test = await createTest(alice, { status: 'RUNNING', startedAt: YESTERDAY });
    const variantId = test.variants[1].id;
    await prisma.testEvent.create({ data: { testId: test.id, variantId, visitorId: 'visitor-0001', sessionId: 's', eventType: 'IMPRESSION', createdAt: new Date(Date.now() - 3600_000) } });
    expect((await computeTestResults(test.id)).conversionMetric).toBe('add_to_cart');
    await sale('501', 50);
    const results = await computeTestResults(test.id);
    expect(results.conversionMetric).toBe('purchase');
    expect(results.variants[1]).toMatchObject({ orders: 1, revenue: 50 });
  });
});

/** A fake Shopify that has these orders, two to a page. */
function shopifyHas(orders: Array<{ id: string; total: string; updatedAt?: Date }>) {
  fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
    if (url.endsWith('/oauth/access_token')) return Response.json({ access_token: 'shpat_new', refresh_token: 'shprt_new', expires_in: 3600, scope: 'read_orders' });
    const { query, variables } = JSON.parse(init.body as string);
    if (query.includes('webhookSubscriptionCreate')) return Response.json({ data: { webhookSubscriptionCreate: { userErrors: [] } } });
    const start = Number(variables.after ?? 0);
    const nodes = orders.slice(start, start + 2).map((o) => ({
      legacyResourceId: o.id, name: `#${o.id}`, createdAt: YESTERDAY.toISOString(), updatedAt: (o.updatedAt ?? YESTERDAY).toISOString(),
      cancelledAt: null, test: false, displayFinancialStatus: 'PAID',
      currentTotalPriceSet: { shopMoney: { amount: o.total, currencyCode: 'USD' } }, customAttributes: [],
    }));
    return Response.json({ data: { orders: { nodes, pageInfo: { hasNextPage: start + 2 < orders.length, endCursor: String(start + 2) } } } });
  });
}
const reconcile = async (as: Account) => {
  const res = await sync.POST(request('/api/orders/sync', { method: 'POST', as }));
  return { status: res.status, ...(await res.json()) };
};

describe('A6: matching Shopify', () => {
  it('adds what is missing, corrects what changed and drops what was deleted', async () => {
    await connect(alice);
    shopifyHas([{ id: '1', total: '10.10' }, { id: '2', total: '20.20' }, { id: '3', total: '30.30' }]);
    expect((await reconcile(alice)).result).toMatchObject({ orders: 3, revenue: 60.6, missing: 3, outdated: 0, removed: 0 });
    expect((await reconcile(alice)).result).toMatchObject({ missing: 0, outdated: 0, removed: 0 });

    shopifyHas([{ id: '1', total: '10.10' }, { id: '2', total: '5.00', updatedAt: new Date() }]);
    expect((await reconcile(alice)).result).toMatchObject({ orders: 2, revenue: 15.1, missing: 0, outdated: 1, removed: 1 });
    expect(await trafficTotals(alice.orgId, new Date(Date.now() - 2 * 86_400_000))).toMatchObject({ orders: 2, revenue: 15.1 });
    // Only orders, without customer details, and from the current API
    const asked = fetchMock.mock.calls.map(([url, init]) => url + init.body).join();
    expect(asked).toContain('/admin/api/2026-10/graphql.json');
    expect(asked).not.toMatch(/email|firstName|address/i);
  });

  it('explains a refusal and deletes nothing', async () => {
    await connect(alice);
    await fromShopify(orderPayload());
    fetchMock.mockImplementation(async () => Response.json({ errors: [{ message: 'no', extensions: { code: 'ACCESS_DENIED' } }] }));
    expect(await reconcile(alice)).toMatchObject({ status: 502, error: expect.stringContaining('protected customer data') });
    expect(await prisma.order.count()).toBe(1);
  });

  it('is only for editors of the account', async () => {
    const viewer = await createAccount('viewer', { role: 'VIEWER' });
    expect((await reconcile(viewer)).status).toBe(403);
    expect((await reconcile(mallory)).error).toBe('Connect Shopify first.');
  });
});

describe('Shopify access that expires', () => {
  it('renews once, even for requests at the same moment, and stores the new token encrypted', async () => {
    await connect(alice, SHOP, new Date(Date.now() - 1000));
    shopifyHas([]);
    const all = await Promise.all([1, 2, 3].map(() => getShopifyAccess(alice.orgId)));
    expect(all.map((a) => a?.accessToken)).toEqual(['shpat_new', 'shpat_new', 'shpat_new']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][1].body)).toContain('refresh_token=shprt_old');
    const row = await prisma.integration.findFirstOrThrow();
    expect(readTokens(row)).toEqual({ accessToken: 'shpat_new', refreshToken: 'shprt_new' });
    expect(JSON.stringify(row)).not.toMatch(/shp/);
    expect(row.metadata).toEqual({ shop: SHOP });
  });
});

describe('D2: purchases in test results', () => {
  it('counts orders placed after seeing the variant, on any page', async () => {
    await connect(alice);
    const test = await createTest(alice, { status: 'RUNNING', startedAt: YESTERDAY });
    const seen = (visitorId: string, variantId: string) =>
      prisma.testEvent.create({ data: { testId: test.id, variantId, visitorId, sessionId: 's', eventType: 'IMPRESSION', createdAt: new Date(Date.now() - 3600_000) } });
    await seen('visitor-c001', test.variants[0].id);
    await seen('visitor-v001', test.variants[1].id);
    await seen('visitor-v002', test.variants[1].id);

    const buy = (visitor: string, change: object = {}) =>
      fromShopify(orderPayload({ admin_graphql_api_id: `gid://shopify/Order/${BigInt(`0x${randomUUID().slice(0, 8)}`)}`, note_attributes: [{ name: '__cp_visitor', value: visitor }], current_total_price: '50.00', ...change }));
    await buy('visitor-v001');
    await buy('visitor-v001');
    await buy('visitor-c001', { created_at: YESTERDAY.toISOString() }); // before the test
    await buy('visitor-v002', { cancelled_at: new Date().toISOString() });
    await buy('visitor-x001'); // never in the test

    const results = await computeTestResults(test.id);
    expect(results.conversionMetric).toBe('purchase');
    expect(results.variants.map((v) => [v.impressions, v.conversions, v.orders, v.revenue, v.revenuePerVisitor, v.aov])).toEqual([
      [1, 0, 0, 0, 0, 0],
      [2, 1, 2, 100, 50, 50],
    ]);
    expect(await dailyConverters(test.id, 'purchase')).toMatchObject([{ variantId: test.variants[1].id, visitors: 1 }]);
  });
});
