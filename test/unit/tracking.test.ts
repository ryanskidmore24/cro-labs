import { describe, expect, it, vi } from 'vitest';
import { attribute } from '@/lib/tracking/attribution';
import { AD_LINKS } from '@/lib/tracking/ad-links';
import { campaignKey, readLanding, safePath } from '@/lib/tracking/landing';
import { checkoutPixel } from '@/lib/tracking/pixel';

const visit = (query: string, referrer = '', keepClickIds = true) =>
  attribute(readLanding(`https://shop.example/products/a${query}`, referrer, keepClickIds));

/** What a platform turns its template into. */
const fill = (platform: string, values: Record<string, string>) =>
  '?' + AD_LINKS.find((l) => l.platform === platform)!.params.replace(/\{\{[\w.]+\}\}|\{\w+\}|__[A-Z_0-9]+?__/g, (macro) => encodeURIComponent(values[macro] ?? 'x'));

describe('where a visit came from', () => {
  it('reads the ad from our own link templates', () => {
    expect(
      visit(fill('Meta', { '{{ad.id}}': '1203', '{{ad.name}}': 'Blue & board', '{{campaign.id}}': '11', '{{adset.id}}': '22' }) + '&fbclid=abc'),
    ).toMatchObject({ channel: 'paid_social', platform: 'meta', adId: '1203', campaignId: '11', adGroupId: '22', utmContent: 'Blue & board', clickIds: { fbclid: 'abc' } });
    expect(
      visit(fill('Google', { '{creative}': '77', '{campaignid}': '88', '{adgroupid}': '99', '{network}': 'g' }) + '&gclid=G'),
    ).toMatchObject({ channel: 'paid_search', platform: 'google', adId: '77', campaignId: '88', adGroupId: '99' });
    expect(
      visit(fill('TikTok', { __CID__: '5', __AID__: '6', __CAMPAIGN_ID__: '7' }) + '&ttclid=T'),
    ).toMatchObject({ channel: 'paid_social', platform: 'tiktok', adId: '5', adGroupId: '6', campaignId: '7' });
  });

  it.each([
    ['', '', 'direct'],
    ['', 'https://www.google.co.uk/', 'organic_search'],
    ['', 'https://l.instagram.com/?u=x', 'organic_social'],
    ['', 'https://chatgpt.com/', 'ai_assistant'],
    ['?utm_source=chatgpt.com', '', 'ai_assistant'],
    ['', 'https://blog.example/post', 'referral'],
    ['', 'https://shop.example/cart', 'direct'],
    ['?gclid=x', 'https://www.google.com/', 'paid_search'],
    ['?gclid=x&net=ytv', '', 'paid_other'],
    ['?fbclid=x', 'https://m.facebook.com/', 'organic_social'],
    ['?utm_source=facebook&utm_medium=cpc', '', 'paid_social'],
    ['?utm_source=klaviyo&utm_medium=email', '', 'email'],
    ['?utm_source=klaviyo&utm_medium=sms', '', 'sms'],
    ['?utm_source=partner&utm_medium=affiliate', '', 'affiliate'],
    ['?utm_source=google&utm_medium=organic', '', 'organic_search'],
    ['?utm_source=flyer', '', 'other_campaign'],
  ])('%s from "%s" is %s', (query, referrer, channel) => {
    expect(visit(query, referrer).channel).toBe(channel);
  });

  it('ignores placeholders the platform did not fill in', () => {
    expect(visit('?utm_source=meta&adid={{ad.id}}&utm_content=__CID_NAME__')).toMatchObject({ adId: null, utmContent: null });
  });

  it('keeps no click ID without marketing consent, but still knows it was an ad', () => {
    expect(visit('?gclid=secret', '', false)).toMatchObject({ channel: 'paid_search', platform: 'google', clickIds: undefined });
    expect(JSON.stringify(readLanding('https://shop.example/?gclid=secret', '', false))).not.toContain('secret');
  });
});

describe('what leaves the browser', () => {
  it('drops everything in an address that could identify a person', () => {
    const landing = readLanding('https://shop.example/a?email=jo@x.com&utm_term=jo@x.com&utm_source=mail&token=1#x', 'https://mail.example/inbox?q=jo', true);
    expect(landing).toEqual({ path: '/a', referrer: 'mail.example/inbox', params: { utm_source: 'mail' } });
  });

  it.each([
    ['/account/reset/123/abc', '/account'],
    ['/en-gb/account', '/en-gb/account'],
    ['/123/orders/9f8e7d/authenticate', '/123/orders'],
    ['/checkouts/cn/abc', '/checkouts'],
    ['/products/accountant-mug', '/products/accountant-mug'],
  ])('shortens %s to %s', (path, safe) => expect(safePath(path)).toBe(safe));

  it('sees a new campaign only when the tags change', () => {
    expect(campaignKey('https://shop.example/?variant=1')).toBe('');
    expect(campaignKey('https://shop.example/a?adid=1')).toBe(campaignKey('https://shop.example/b?x=2&adid=1'));
    expect(campaignKey('https://shop.example/?adid=1')).not.toBe(campaignKey('https://shop.example/?adid=2'));
  });
});

describe('checkout pixel', () => {
  const saved = { id: 'session-1', visitorId: 'visitor-1', startedAt: 0, device: 'mobile', landing: { path: '/', referrer: null, params: {} } };

  /** Runs the code as Shopify would, and returns what it sent after a purchase. */
  async function buy(allowed: boolean, stored: object | null) {
    const handlers: Record<string, (event: object) => void> = {};
    const fetchMock = vi.fn();
    new Function('analytics', 'browser', 'init', 'api', 'fetch', checkoutPixel('pk_1', 'https://app.example'))(
      { subscribe: (name: string, fn: (event: object) => void) => (handlers[name] = fn) },
      { localStorage: { getItem: async () => stored && JSON.stringify(stored) } },
      { customerPrivacy: { analyticsProcessingAllowed: allowed } },
      { customerPrivacy: { subscribe: () => {} } },
      fetchMock,
    );
    handlers.checkout_started({ data: { checkout: { token: 'tok' } } });
    handlers.checkout_completed({ data: { checkout: { email: 'jo@x.com', order: { id: 'gid://shopify/Order/123' }, totalPrice: { amount: 5.5, currencyCode: 'USD' }, transactions: [{ gateway: 'bogus', amount: 5.5 }], billingAddress: { city: 'Provo' } } } });
    await new Promise((r) => setTimeout(r, 0));
    return fetchMock.mock.calls.map(([url, init]) => ({ url, body: init.body as string }));
  }

  it('reports the order for the session, with its amount but no customer details', async () => {
    const [started, bought] = await buy(true, saved);
    expect(started.url).toBe('https://app.example/api/collect');
    expect(JSON.parse(bought.body)).toMatchObject({ key: 'pk_1', visitorId: 'visitor-1', session: { id: 'session-1' }, events: [{ type: 'PURCHASE', data: { orderId: '123', total: 5.5, currency: 'USD', test: true } }] });
    expect(bought.body).not.toMatch(/jo@x|Provo/);
  });

  it('sends nothing without consent or without a session', async () => {
    expect(await buy(false, saved)).toEqual([]);
    expect(await buy(true, null)).toEqual([]);
  });
});
