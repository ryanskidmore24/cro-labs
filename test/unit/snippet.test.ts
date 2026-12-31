import { readFileSync } from 'node:fs';
import { JSDOM, type DOMWindow } from 'jsdom';
import { expect, it, vi, describe } from 'vitest';

/** Runs the built script on a small store page, with Shopify's own scripts faked. */
const SCRIPT = readFileSync('public/snippet.js', 'utf8');
const PRODUCT = 'https://shop.example/products/board';

interface Setup {
  url?: string;
  /** Shopify's answer about consent. Null for a site that is not on Shopify. */
  consent?: { analytics: boolean; marketing: boolean } | null;
  keep?: DOMWindow;
  addStatus?: number;
  privacyFails?: boolean;
  outside?: boolean;
  full?: boolean;
  answerFails?: boolean;
}

function open({ url = PRODUCT, consent = { analytics: true, marketing: true }, keep, addStatus = 200, privacyFails, outside, full, answerFails }: Setup = {}) {
  const dom = new JSDOM(
    `<body><h1>Board</h1><form action="/cart/add"><input name="id" value="1"><input type="text" name="note"><button name="add">Add</button></form>
     <script data-key="pk_1" src="https://app.example/snippet.js"></script></body>`,
    { url, runScripts: 'outside-only', pretendToBeVisual: true },
  );
  const w = dom.window;
  if (keep) {
    if (keep.document.cookie) w.document.cookie = `${keep.document.cookie}; path=/`;
    for (let i = 0; i < keep.localStorage.length; i++) w.localStorage.setItem(keep.localStorage.key(i)!, keep.localStorage.getItem(keep.localStorage.key(i)!)!);
  }
  const calls: Array<{ url: string; body: string }> = [];
  w.fetch = vi.fn(async (input: string, init?: RequestInit) => {
    calls.push({ url: String(input), body: String(init?.body ?? '') });
    if (/cart\/add/.test(input)) return Response.json({ variant_id: 2, quantity: 3, handle: 'board' }, { status: addStatus });
    if (answerFails && /snippet\/tests/.test(input)) throw new TypeError('Failed to fetch');
    return Response.json({ tests: [], ...(outside ? { outside } : {}), ...(full ? { full } : {}) });
  }) as unknown as typeof w.fetch;
  const clarity = vi.fn();
  w.clarity = clarity;
  if (consent) {
    w.Shopify = {
      routes: { root: '/' },
      loadFeatures: (_: unknown, done: (e?: unknown) => void) => {
        w.Shopify!.customerPrivacy = { analyticsProcessingAllowed: () => consent.analytics, marketingAllowed: () => consent.marketing };
        done(privacyFails ? new Error('blocked') : undefined);
      },
    };
  }
  w.eval(SCRIPT);

  const settle = () => new Promise((r) => setTimeout(r, 30));
  return {
    w,
    clarity,
    settle,
    /** Everything recorded so far, sent as if the page were closing. */
    async sent() {
      await settle();
      w.dispatchEvent(new w.Event('pagehide'));
      return calls.filter((c) => c.url.endsWith('/api/collect')).map((c) => JSON.parse(c.body));
    },
    cartUpdates: () => calls.filter((c) => c.url.endsWith('cart/update.js')).map((c) => JSON.parse(c.body).attributes),
    decide: (analyticsAllowed: boolean) =>
      w.document.dispatchEvent(new w.CustomEvent('visitorConsentCollected', { detail: { analyticsAllowed, marketingAllowed: analyticsAllowed } })),
  };
}

const typesOf = (batches: Array<{ events: Array<{ type: string }> }>) => batches.flatMap((b) => b.events.map((e) => e.type));

describe('D8: consent', () => {
  it('stores and sends nothing until the visitor agrees, then starts at once', async () => {
    const page = open({ url: `${PRODUCT}?adid=9`, consent: { analytics: false, marketing: false } });
    expect(await page.sent()).toEqual([]);
    expect(page.w.document.cookie).toBe('');
    expect(page.w.localStorage.length).toBe(0);
    expect(page.clarity).not.toHaveBeenCalled();

    page.decide(true);
    const [batch] = await page.sent();
    expect(batch.session.landing.params).toEqual({ adid: '9' });
    expect(typesOf([batch])).toEqual(['PAGE_VIEW', 'PRODUCT_VIEW']);
  });

  it('takes "could not tell" as no', async () => {
    expect(await open({ privacyFails: true }).sent()).toEqual([]);
  });

  it('forgets the visitor when they change their mind', async () => {
    const page = open();
    await page.settle();
    await page.w.fetch('/cart/add.js');
    await page.settle();
    page.decide(false);
    expect(await page.sent()).toEqual([]);
    expect(page.w.document.cookie).toBe('');
    expect(page.w.localStorage.length).toBe(0);
    expect(page.cartUpdates().at(-1)).toEqual({ __cp_visitor: '', __cp_session: '', __cp_ad: '' });
  });

  it('works on sites that are not on Shopify', async () => {
    expect(typesOf(await open({ consent: null }).sent())).toContain('PAGE_VIEW');
  });
});

describe('visitors outside the US', () => {
  it('get no cookie, no storage and no recording, even with consent', async () => {
    const page = open({ outside: true });
    await page.settle();
    await page.w.fetch('/cart/add.js');
    expect(await page.sent()).toEqual([]);
    expect(page.w.document.cookie).toBe('');
    expect(page.w.localStorage.length + page.w.sessionStorage.length).toBe(0);
    expect(page.clarity).not.toHaveBeenCalled();
    expect(page.cartUpdates()).toEqual([]);
  });

  it('get nothing either when we could not find out where they are', async () => {
    const page = open({ answerFails: true });
    expect(await page.sent()).toEqual([]);
    expect(page.w.document.cookie).toBe('');
    expect(page.w.localStorage.length).toBe(0);
  });

  it('are forgotten when they were recorded in the US before', async () => {
    const home = open();
    await home.sent();
    const abroad = open({ outside: true, keep: home.w });
    expect(await abroad.sent()).toEqual([]);
    expect(abroad.w.document.cookie).toBe('');
    expect(abroad.w.localStorage.length).toBe(0);
  });

  it('stay unrecorded when consent is withdrawn before the answer arrives', async () => {
    const page = open();
    page.decide(false);
    expect(await page.sent()).toEqual([]);
    expect(page.w.document.cookie).toBe('');
  });
});

describe("a store at its plan's visitor limit", () => {
  it('stores and records nothing for someone new, on the next page either', async () => {
    const page = open({ full: true });
    expect(await page.sent()).toEqual([]);
    expect(page.w.document.cookie).toBe('');
    expect(page.w.localStorage.length).toBe(0);
    expect(await open({ full: true, keep: page.w }).sent()).toEqual([]);
  });

  it('carries on for someone who was there before', async () => {
    const before = open();
    const [a] = await before.sent();
    const [b] = await open({ full: true, keep: before.w }).sent();
    expect(b.visitorId).toBe(a.visitorId);
  });
});

describe('D5: sessions', () => {
  it('continues on the next page, and starts again after another ad or 30 quiet minutes', async () => {
    const first = open({ url: `${PRODUCT}?adid=1&utm_source=meta` });
    const [a] = await first.sent();
    const second = open({ url: 'https://shop.example/cart', keep: first.w });
    const [b] = await second.sent();
    expect(b.visitorId).toBe(a.visitorId);
    expect(b.session.id).toBe(a.session.id);
    expect(b.session.landing.path).toBe('/products/board');

    const [c] = await open({ url: `${PRODUCT}?adid=2`, keep: second.w }).sent();
    expect(c.visitorId).toBe(a.visitorId);
    expect(c.session.id).not.toBe(a.session.id);
    expect(c.session.landing.params.adid).toBe('2');

    const stored = JSON.parse(second.w.localStorage.getItem('_cro_session')!);
    second.w.localStorage.setItem('_cro_session', JSON.stringify({ ...stored, seenAt: Date.now() - 31 * 60_000 }));
    const [d] = await open({ keep: second.w }).sent();
    expect(d.session.id).not.toBe(a.session.id);
    expect(d.session.landing.params).toEqual({});
  });
});

describe('cart', () => {
  it('counts an accepted add and puts the IDs in the cart', async () => {
    const page = open({ url: `${PRODUCT}?adid=1203` });
    await page.settle();
    await page.w.fetch('/cart/add.js', { method: 'POST' });
    const batches = await page.sent();
    const add = batches.flatMap((b) => b.events).find((e) => e.type === 'ADD_TO_CART');
    expect(add.data).toEqual({ product: 'board', variantId: '2', quantity: 3 });
    expect(page.cartUpdates()).toEqual([{ __cp_visitor: batches[0].visitorId, __cp_session: batches[0].session.id, __cp_ad: '1203' }]);
  });

  it('does not count an add Shopify refused', async () => {
    const page = open({ addStatus: 422 });
    await page.settle();
    await page.w.fetch('/cart/add.js', { method: 'POST' });
    expect(typesOf(await page.sent())).not.toContain('ADD_TO_CART');
    expect(page.cartUpdates()).toEqual([]);
  });

  it('gives the theme the response it asked for, readable as usual', async () => {
    const page = open();
    const res = await page.w.fetch('/cart/add.js', { method: 'POST' });
    expect(await res.json()).toMatchObject({ variant_id: 2 });
  });
});

it('never sends what a visitor typed', async () => {
  const page = open();
  await page.settle();
  const field = page.w.document.querySelector<HTMLInputElement>('[name=note]')!;
  field.value = 'my secret note';
  for (const type of ['input', 'change', 'click']) field.dispatchEvent(new page.w.Event(type, { bubbles: true }));
  await new Promise((r) => setTimeout(r, 450));
  expect(JSON.stringify(await page.sent())).not.toContain('secret');
});

it('labels Clarity recordings with the visitor, session and ad', async () => {
  const page = open({ url: `${PRODUCT}?adid=1203` });
  const [batch] = await page.sent();
  expect(page.clarity).toHaveBeenCalledWith('identify', batch.visitorId, batch.session.id);
  expect(page.clarity).toHaveBeenCalledWith('set', 'ad_id', '1203');
});
