import { describe, expect, it } from 'vitest';
import { readCreative } from '@/lib/ads/meta';
import { compare, readFunnel, shareFromAudience, stepCounter, wholeFunnel } from '@/lib/diagnosis/compare';
import { answer, measuredReasons, messageOf, rowsFor, type Diagnosis } from '@/lib/diagnosis/diagnose';
import { checkedGaps, firstImpression } from '@/lib/diagnosis/promise';
import type { Cell } from '@/lib/diagnosis/visits';
import { readExport } from '@/lib/integrations/clarity-client';

const cell = (sessions: number, steps: [number, number, number, number], change: Partial<Cell> = {}): Cell => ({
  platform: null, adId: null, adGroupId: null, adName: null, channel: 'direct', path: '/a', device: 'mobile', isNew: true,
  sessions, viewed: steps[0], added: steps[1], checkout: steps[2], ordered: steps[3], scrolled: 0, later: 0, revenue: 0, ...change,
});
const normal = cell(5000, [4000, 1000, 600, 300]);
const ad = (id: string, sessions: number, steps: [number, number, number, number], change: Partial<Cell> = {}) =>
  cell(sessions, steps, { platform: 'meta', adId: id, channel: 'paid_social', ...change });

describe('comparing with the normal rate of a page', () => {
  it('names the step where most orders are lost', () => {
    const funnel = readFunnel([ad('1', 1000, [800, 60, 36, 18])], [normal]);
    expect(funnel).toMatchObject({ verdict: 'drop', leak: { key: 'added' } });
    expect(funnel.steps.map((s) => s.verdict)).toEqual(['normal', 'drop', 'normal', 'unclear']);
    // 200 expected, 60 did, and a cart normally leads to an order in 3 of 10
    expect(funnel.leak!.lostOrders).toBeCloseTo(42, 0);
  });

  it('says nothing below 300 visits or 30 expected events, however bad it looks', () => {
    expect(readFunnel([ad('1', 299, [0, 0, 0, 0])], [normal])).toMatchObject({ verdict: 'unclear', unclear: 'few-sessions', leak: null });
    expect(compare([ad('1', 400, [320, 80, 48, 0])], [normal], wholeFunnel)).toMatchObject({ verdict: 'unclear', unclear: 'few-events' });
    expect(compare([ad('1', 520, [416, 104, 62, 0])], [normal], wholeFunnel).verdict).toBe('drop');
  });

  it('says nothing when the page has no normal rate', () => {
    for (const others of [[], [cell(299, [200, 100, 80, 60])], [cell(5000, [4000, 1000, 600, 300], { path: '/other' })]]) {
      expect(readFunnel([ad('1', 1000, [100, 0, 0, 0])], others)).toMatchObject({ verdict: 'unclear', unclear: 'nothing-to-compare' });
    }
  });

  it('does not report a difference that luck or a small gap explains', () => {
    expect(compare([ad('1', 400, [300, 64, 0, 0])], [normal], stepCounter('added')).verdict).toBe('normal');
    const huge = cell(1_000_000, [800_000, 200_000, 0, 0]);
    expect(compare([ad('1', 500_000, [400_000, 95_000, 0, 0])], [huge], stepCounter('added')).verdict).toBe('normal');
  });

  it('compares page by page, so an ad is not blamed for its page', () => {
    const weak = cell(5000, [4000, 200, 100, 50], { path: '/weak' });
    const group = [ad('1', 1000, [800, 40, 20, 10], { path: '/weak' })];
    expect(readFunnel(group, [normal, weak]).verdict).toBe('normal');
  });

  it('does not report an early drop when as many still buy', () => {
    expect(readFunnel([ad('1', 1000, [500, 200, 130, 70])], [normal])).toMatchObject({ leak: null, verdict: 'normal' });
  });

  it('sees when the drop comes from who visits', () => {
    const others = [cell(4000, [4000, 400, 0, 0]), cell(4000, [4000, 1600, 0, 0], { device: 'desktop' })];
    expect(shareFromAudience([ad('1', 1000, [1000, 100, 0, 0])], others, 'added')).toBe(1);
    expect(shareFromAudience([ad('1', 1000, [1000, 25, 0, 0])], others, 'added')).toBeCloseTo(0.67, 1);
  });
});

describe('the answer', () => {
  const words = (id: string, headline: string, angle: string | null = null) =>
    [`meta:${id}`, { platform: 'meta', id, name: `Ad ${id}`, headlines: [headline], bodies: [], angle, adGroupId: null }] as const;
  const build = (cells: Cell[], ads: ReturnType<typeof words>[] = []): Diagnosis => ({
    organizationId: 'x', period: { from: new Date(), to: new Date() }, cells, before: [],
    ads: new Map(ads) as unknown as Diagnosis['ads'],
    messages: new Map(ads.map(([key, a]) => [key, messageOf({ ...a, headlines: [...a.headlines], bodies: [] })!])),
    cost: new Map([['meta:9', { spend: 50, clicks: 3 }]]),
  });

  it('is "not enough data" for a few visits', () => {
    expect(answer(build([normal, ad('1', 40, [0, 0, 0, 0])]))).toMatchObject({ findings: [], judged: 0, unjudged: 1, adSessions: 40 });
  });

  it('judges small ads with the same message together', () => {
    const small = ['1', '2', '3', '4'].map((id) => ad(id, 250, [200, 10, 6, 3]));
    const ads = [words('1', 'Free shipping'), words('2', 'free shipping'), words('3', 'Other words', 'Free delivery'), words('4', 'x', 'free delivery')];
    const { findings } = answer(build([normal, ...small], ads));
    expect(findings.map((f) => [f.view, f.name, f.adCount, f.funnel.sessions])).toEqual([
      ['messages', 'Free shipping', 2, 500], ['messages', 'Free delivery', 2, 500],
    ]);
  });

  it('lists an ad that costs money but brings no recorded visit', () => {
    expect(rowsFor(build([normal], [words('9', 'x')]), 'ads')).toMatchObject([{ key: 'meta:9', spend: 50, funnel: { sessions: 0, verdict: 'unclear' } }]);
  });

  it('gives measured reasons with their sample and the visits behind them', () => {
    const cells = [ad('1', 1000, [800, 20, 12, 6]), ad('1', 1000, [800, 200, 120, 60], { device: 'desktop' })];
    const others = [normal, { ...normal, device: 'desktop' }];
    const reasons = measuredReasons('ads', readFunnel(cells, others), cells, others, (step) => `/visits/${step}`);
    expect(reasons.every((r) => r.label === 'measured' && r.href === '/visits/added' && /\d/.test(r.sample))).toBe(true);
    expect(reasons.map((r) => r.text).join('\n')).toMatch(/The drop is among visitors on phones/);
  });
});

describe('reading ads, pages and Clarity', () => {
  it('finds the words of an ad wherever Meta keeps them', () => {
    expect(readCreative({ object_story_spec: { link_data: { message: 'Body', name: 'Headline', link: 'https://s.example/a', child_attachments: [{ name: 'Card' }] } } }))
      .toMatchObject({ headlines: ['Headline', 'Card'], bodies: ['Body'], link: 'https://s.example/a' });
    expect(readCreative({ asset_feed_spec: { titles: [{ text: 'A' }, { text: 'A' }], link_urls: [{ website_url: 'javascript:alert(1)' }] } }))
      .toMatchObject({ headlines: ['A'], link: null });
    expect(readCreative(undefined)).toEqual({ headlines: [], bodies: [], imageUrl: null, link: null });
  });

  it('reads what a page says first, without scripts, menus or contact details', () => {
    const page = firstImpression(`<title>Board &amp; Co</title><nav>Menu</nav><script>secret()</script>
      <main><h1>The <b>board</b></h1><p>Write to jo@shop.example or +1 (555) 010-9999. Only $699.95</p></main>`);
    expect(page).toEqual({ title: 'Board & Co', headline: 'The board', opening: 'The board Write to [email] or [number]. Only $699.95' });
  });

  it('drops quotes the AI made up', () => {
    const gap = (adQuote: string) => ({ adQuote, problem: 'x' });
    expect(checkedGaps([gap('50% off'), gap('Free returns')], ['Winter sale: 50% OFF today'])).toEqual([gap('50% off')]);
  });

  it('adds up Clarity rows of one page and leaves out bots', () => {
    const totals = readExport([
      { metricName: 'Traffic', information: [{ totalSessionCount: '110', totalBotSessionCount: '10', Url: 'a?1' }, { totalSessionCount: '100', Url: 'a?2' }] },
      { metricName: 'RageClickCount', information: [{ sessionsCount: '100', sessionsWithMetricPercentage: 5, subTotal: '9', Url: 'a?1' }, { sessionsCount: '100', sessionsWithMetricPercentage: 3, subTotal: '4', Url: 'a?2' }] },
      { metricName: 'ScrollDepth', information: [{ averageScrollDepth: 40, Url: 'a?1' }, { averageScrollDepth: 60, Url: 'a?2' }] },
    ], (info) => String(info.Url).split('?')[0]);
    expect(totals.get('a')).toEqual({ sessions: 200, scrollDepth: 50, friction: { rageClicks: { count: 13, sessions: 8 } } });
  });
});
