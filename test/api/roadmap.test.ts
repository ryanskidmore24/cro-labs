import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { loadRoadmap } from '@/lib/roadmap/roadmap';
import * as ask from '@/app/api/ai/query/route';
import * as ideas from '@/app/api/roadmap/ideas/route';
import * as fromIdea from '@/app/api/roadmap/test/route';
import { createAccount, createTest, request, resetDatabase, type Account } from '../helpers';

const PAGE = `<main><div id="shopify-section-template--1__main">Boards for beginners</div><div id="shopify-section-template--1__reviews_aB3dE9">Loved. Ask jo@shop.example</div></main>`;
vi.mock('@/lib/net/safe-fetch', async (original) => ({
  ...(await original<object>()),
  fetchPublicPage: async (url: string) => ({ status: 200, url: new URL(url.replace('boards.myshopify.com', 'boards.example')), locked: false, html: PAGE }),
}));

const fetchMock = vi.fn();
let alice: Account;
let mallory: Account;

beforeEach(async () => {
  await resetDatabase();
  alice = await createAccount('alice');
  mallory = await createAccount('mallory');
  vi.stubGlobal('fetch', fetchMock.mockReset());
  vi.stubEnv('ANTHROPIC_API_KEY', 'k');
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const reply = (answer: object, stop_reason = 'end_turn') => async () =>
  new Response(JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: 'm', content: [{ type: 'text', text: JSON.stringify(answer) }], stop_reason, usage: { input_tokens: 1, output_tokens: 1 } }), { headers: { 'content-type': 'application/json' } });

/** Visits to one page whose furthest step is [none, viewed, added, checkout, ordered]. */
async function visits(as: Account, path: string, reached: number[], change: Partial<Prisma.SessionCreateManyInput> = {}, daysAgo = 1) {
  const at = new Date(Date.now() - daysAgo * 86_400_000);
  const prefix = Math.random();
  const rows = reached.flatMap((n, step) => Array.from({ length: n }, (_, i) => ({ id: `${prefix}-${step}-${i}`, step })));
  const base = { organizationId: as.orgId };
  await prisma.visitor.createMany({ data: rows.map((r) => ({ ...base, id: r.id })) });
  await prisma.session.createMany({ data: rows.map((r) => ({ ...base, id: r.id, visitorId: r.id, startedAt: at, lastSeenAt: at, newVisitor: true, device: 'mobile', landingPath: path, channel: 'direct', ...change })) });
  const types = ['PRODUCT_VIEW', 'ADD_TO_CART', 'CHECKOUT_START'] as const;
  await prisma.trackedEvent.createMany({ data: rows.flatMap((r) => [
    { ...base, sessionId: r.id, visitorId: r.id, key: `${r.id}-p`, type: 'PAGE_VIEW' as const, path, occurredAt: at },
    ...(r.step > 0 ? [{ ...base, sessionId: r.id, visitorId: r.id, key: r.id, type: types[Math.min(r.step, 3) - 1], path, occurredAt: at }] : []),
  ]) });
  await prisma.order.createMany({ data: rows.filter((r) => r.step === 4).map((r) => ({
    ...base, shop: 's', shopifyId: r.id, name: '#1', placedAt: new Date(at.getTime() + 1000), shopifyUpdatedAt: at, total: 50, currency: 'EUR', visitorId: r.id, sessionId: r.id,
  })) });
}
const GOOD = [50, 250, 40, 20, 40]; // 400 visits, 100 of 350 add
const BAD = [50, 340, 4, 2, 4]; // 10 of 350 add

/** /products/bad loses visitors before the cart, for everyone and in every period. */
async function store(as: Account) {
  for (const path of ['/products/a', '/products/b', '/products/c']) await visits(as, path, GOOD);
  await visits(as, '/products/bad', BAD);
  await prisma.integration.create({ data: { organizationId: as.orgId, type: 'SHOPIFY', enabled: true, accessToken: 'x', metadata: { shop: 'boards.myshopify.com' } } });
  // A live database keeps statistics up to date by itself. Without them these queries take 20 times as long.
  await prisma.$executeRaw`ANALYZE`;
}

const idea = { title: 'Move reviews up', change: 'Move the reviews above the description.', why: 'Few add to cart.', effort: 'LOW', sections: ['reviews', 'made_up'], newCode: false, directFix: false };
const write = (as: Account, opportunity = 'added:/products/bad') => ideas.POST(request('/api/roadmap/ideas', { as, json: { opportunity, days: 30 } }));
const patch = (as: Account, json: object) => ideas.PATCH(request('/api/roadmap/ideas', { method: 'PATCH', as, json }));
const make = (as: Account, id: string) => fromIdea.POST(request('/api/roadmap/test', { as, json: { id, days: 30 } }));

describe('the roadmap', () => {
  it('lists the weak page once, with source, page, evidence, revenue and length', async () => {
    await store(alice);
    const { rows, currency } = await loadRoadmap(alice.orgId, 30);
    expect(rows).toHaveLength(1);
    const { opportunity: o, idea, timing } = rows[0];
    expect(idea).toBeNull();
    expect(currency).toBe('EUR');
    expect(o).toMatchObject({ key: 'added:/products/bad', step: 'added', evidence: 1, reasons: [{ label: 'measured' }] });
    // 90 missing adds x normal 60% to checkout x 2/3 to order = 36 orders of 50, in 30 days
    expect(o.lostOrders).toBeCloseTo(36, 0);
    expect(o.revenuePerMonth / (o.lostOrders * 50)).toBeCloseTo(1, 1); // today is not over yet
    expect(o.gapLift).toBeCloseTo(9, 0);
    expect(o.page.rate).toBe(4 / 400);
    expect(o.page.visitorsPerWeek / (400 / (30 / 7))).toBeCloseTo(1, 1);
    expect(timing.weeks).toBeGreaterThan(0);
    expect((await loadRoadmap(mallory.orgId, 30)).rows).toEqual([]);
  });

  it('names the ad when the ad is what loses them, without counting the loss twice', async () => {
    await store(alice);
    await visits(alice, '/products/a', BAD, { platform: 'meta', adId: '7', channel: 'paid_social' });
    const { rows } = await loadRoadmap(alice.orgId, 30);
    const mine = rows.filter((r) => r.opportunity.path === '/products/a');
    expect(mine).toHaveLength(1);
    expect(mine[0].opportunity).toMatchObject({ source: { view: 'ads', key: 'meta:7' }, ads: ['meta:7'] });
  });

  it('stays empty when no page is clearly worse, or there are too few visits', async () => {
    for (const path of ['/products/a', '/products/b', '/products/c']) await visits(alice, path, GOOD);
    await visits(mallory, '/products/a', [5, 5, 0, 0, 0]);
    expect((await loadRoadmap(alice.orgId, 30)).rows).toEqual([]);
    expect((await loadRoadmap(mallory.orgId, 30)).rows).toEqual([]);
  });

  it('gives more priority to a page with proof from customers', async () => {
    await store(alice);
    const before = (await loadRoadmap(alice.orgId, 30)).rows[0].score;
    await prisma.evidence.create({ data: { organizationId: alice.orgId, kind: 'CUSTOMERS', path: '/products/bad', text: 'Which size?', createdById: alice.userId, sampleSize: 1, url: 'https://help.example' } });
    await prisma.evidence.create({ data: { organizationId: alice.orgId, kind: 'AI', path: '/products/bad', text: 'Maybe the photo', sampleSize: 1, url: 'https://boards.example' } });
    const after = (await loadRoadmap(alice.orgId, 30)).rows[0];
    expect(after.opportunity.evidence).toBe(2);
    expect(after.score / before).toBeCloseTo((0.5 + 2 / 6) / (0.5 + 1 / 6));
  });
});

describe('ideas', () => {
  beforeEach(() => store(alice));

  it('keeps only sections the page has, and sends the AI no contact details, tools or advice to obey', async () => {
    fetchMock.mockImplementation(reply({ ideas: [idea] }));
    expect((await write(alice)).status).toBe(200);
    const body = JSON.parse(String(fetchMock.mock.calls[0][1].body));
    expect(body).not.toHaveProperty('tools');
    expect(JSON.stringify(body)).not.toContain('jo@shop.example');
    expect(body.messages[0].content).toContain('Boards for beginners');
    expect((await loadRoadmap(alice.orgId, 30)).rows[0]).toMatchObject({ idea: { title: idea.title, sections: ['reviews'] }, effort: 'LOW' });
  });

  it('replaces open ideas only, and tells the AI about dismissed ones', async () => {
    fetchMock.mockImplementation(reply({ ideas: [idea, { ...idea, title: 'Second' }] }));
    await write(alice);
    const second = await prisma.roadmapIdea.findFirstOrThrow({ where: { title: 'Second' } });
    expect((await patch(alice, { id: second.id, status: 'DISMISSED' })).status).toBe(200);
    fetchMock.mockImplementation(reply({ ideas: [{ ...idea, title: 'Third' }] }));
    await write(alice);
    expect(String(fetchMock.mock.lastCall![1].body)).toContain('Second (dismissed)');
    expect((await loadRoadmap(alice.orgId, 30)).rows.map((r) => r.idea?.title)).toEqual(['Third']);
    expect(await prisma.roadmapIdea.count()).toBe(2);
  });

  it('keeps earlier ideas when the AI declines or the page is no longer weak', async () => {
    fetchMock.mockImplementation(reply({ ideas: [idea] }));
    await write(alice);
    fetchMock.mockImplementation(reply({ ideas: [] }, 'refusal'));
    expect((await write(alice)).status).toBe(502);
    expect((await write(alice, 'added:/products/a')).status).toBe(502);
    expect(await prisma.roadmapIdea.count()).toBe(1);
  });

  it('becomes one draft test on the store\'s own domain, never a running one', async () => {
    fetchMock.mockImplementation(reply({ ideas: [idea] }));
    await write(alice);
    const { id } = await prisma.roadmapIdea.findFirstOrThrow();
    const answers = await Promise.all([make(alice, id), make(alice, id)]);
    expect(answers.map((a) => a.status).sort()).toEqual([201, 409]);
    const tests = await prisma.test.findMany({ include: { variants: true, idea: true } });
    expect(tests).toHaveLength(1);
    expect(tests[0]).toMatchObject({ status: 'DRAFT', startedAt: null, targetUrl: 'https://boards.example/products/bad', idea: { status: 'TESTING' } });
    expect(tests[0].idea!.gapLift).toBeCloseTo(9, 0);
    expect(tests[0].variants.map((v) => v.isControl).sort()).toEqual([false, true]);
  });

  it('is closed to other accounts and to people who may only view', async () => {
    fetchMock.mockImplementation(reply({ ideas: [idea] }));
    await write(alice);
    const { id } = await prisma.roadmapIdea.findFirstOrThrow();
    expect((await patch(mallory, { id, status: 'DISMISSED' })).status).toBe(404);
    expect((await make(mallory, id)).status).toBe(409);
    expect((await write(mallory)).status).toBe(502);
    const viewer = await createAccount('viewer', { role: 'VIEWER' });
    for (const res of [await write(viewer), await patch(viewer, { id, effort: 'HIGH' }), await make(viewer, id)]) expect(res.status).toBe(403);
    expect((await prisma.roadmapIdea.findFirstOrThrow())).toMatchObject({ status: 'OPEN', effort: 'LOW' });
  });
});

describe('finished tests', () => {
  it('change the estimates for the ideas that follow', async () => {
    const test = await createTest(alice, { status: 'COMPLETED', startedAt: new Date(Date.now() - 1e9), endedAt: new Date() });
    await prisma.testResult.create({ data: { testId: test.id, variantId: test.variants[0].id, impressions: 10_000, conversions: 330 } });
    await prisma.testResult.create({ data: { testId: test.id, variantId: test.variants[1].id, impressions: 10_000, conversions: 400, bayesianProbability: 0.99, liftPercent: 20, credibleIntervalLow: 8, credibleIntervalHigh: 33 } });
    await prisma.roadmapIdea.create({ data: { organizationId: alice.orgId, opportunity: 'added:/products/a', title: 'T', change: 'C', why: 'W', effort: 'LOW', sections: [], status: 'TESTING', testId: test.id, gapLift: 0.2 } });
    const { past, learned } = await loadRoadmap(alice.orgId, 30);
    expect(past).toMatchObject([{ outcome: 'won', lift: 0.2, path: '/products/a' }]);
    expect(learned.tests).toBe(1);
    expect(learned.share).toBeGreaterThan(0.33);
    expect((await loadRoadmap(mallory.orgId, 30)).past).toEqual([]);

    // Stricter rules for this one test: no winner any more
    await prisma.test.update({ where: { id: test.id }, data: { resultRules: { minVisitors: 20_000, minConversions: 100, minDays: 7, confidence: 95 } } });
    expect((await loadRoadmap(alice.orgId, 30)).past).toMatchObject([{ outcome: 'not enough data' }]);
  });
});

describe('asking a question', () => {
  const question = (as?: Account) => ask.POST(request('/api/ai/query', { as, json: { query: 'Which page is worst?' } }));

  it('answers from this account\'s totals only, without visitor or order records', async () => {
    await store(alice);
    await visits(mallory, '/products/secret', GOOD);
    fetchMock.mockImplementation(reply({ answer: '/products/bad' }));
    expect(await (await question(alice)).json()).toEqual({ answer: '/products/bad' });
    const sent = String(fetchMock.mock.calls[0][1].body);
    expect(sent).toContain('/products/bad');
    expect(sent).not.toContain('secret');
    // The whole store, step by step, so a question about the cart can be answered
    const { store: whole } = JSON.parse(JSON.parse(sent).messages[0].content.match(/<data>([^]*)<\/data>/)[1]);
    expect(whole.visits).toBe(await prisma.session.count({ where: { organizationId: alice.orgId, startedAt: { gte: new Date(Date.now() - 29 * 86_400_000) } } }));
    expect(whole.steps.map((s: { step: string }) => s.step)).toEqual(['viewed', 'added', 'checkout', 'ordered']);
    expect(whole.steps[1].from).toBe(whole.steps[0].goOn);
    const { visitorId, shopifyId } = await prisma.order.findFirstOrThrow({ where: { organizationId: alice.orgId } });
    for (const id of [visitorId!, shopifyId]) expect(sent).not.toContain(id);
  });

  it('says so when AI is not set up, and needs a login', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    const res = await question(alice);
    expect(res.status).toBe(502);
    expect((await res.json()).error).toMatch(/not set up/);
    expect((await question()).status).toBe(401);
  });
});
