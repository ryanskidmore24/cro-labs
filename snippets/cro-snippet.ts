/**
 * The script that runs on a store. It
 *   1. waits for the visitor's privacy choice before it stores or sends anything
 *   2. shows running tests, assigning each visitor the same variant every time
 *   3. records visits: where they came from, pages, products and accepted adds to cart
 *   4. puts the visitor, session and ad IDs in the cart, so they reach the order
 *   5. tags the store's Clarity recordings with the same IDs
 *
 *   <script src="https://your-domain.com/snippet.js" data-key="pk_xxxxxxxxxxxx" async></script>
 *
 * It never reads what visitors type. Purchases come from the checkout pixel and
 * from Shopify itself, because this script does not run at checkout.
 */

import { assignVariant, hash32 } from '../src/lib/experiments/bucketing';
import { createChangeKeeper, type DomChange } from '../src/lib/experiments/dom-changes';
import { isAddToCartForm, isAddToCartUrl, isStandaloneAddToCartClick } from '../src/lib/experiments/add-to-cart';
import { campaignKey, readLanding, safePath, type Landing } from '../src/lib/tracking/landing';

interface CROConfig {
  apiUrl: string;
  orgKey: string;
}

interface Variant {
  id: string;
  name: string;
  isControl: boolean;
  weight: number;
  domChanges: DomChange[];
  cssChanges: string | null;
  jsChanges: string | null;
}

interface Test {
  id: string;
  name: string;
  trafficPercent: number;
  variants: Variant[];
}

interface Assignment {
  test: Test;
  variant: Variant;
}

/** Kept in localStorage. The checkout pixel reads it too, so keep both in step (src/lib/tracking/pixel.ts). */
interface StoredSession {
  id: string;
  visitorId: string;
  startedAt: number;
  seenAt: number;
  /** Which ad click or tagged link it started with. */
  campaign: number;
  device: string;
  landing: Landing;
}

interface PrivacyApi {
  analyticsProcessingAllowed(): boolean;
  marketingAllowed(): boolean;
}

interface CartLine {
  variant_id?: number;
  quantity?: number;
  handle?: string;
  items?: CartLine[];
}

declare global {
  interface Window {
    __CRO_INITIALIZED?: boolean;
    __CRO_CONFIG?: CROConfig;
    Shopify?: {
      designMode?: boolean;
      routes?: { root?: string };
      customerPrivacy?: PrivacyApi;
      loadFeatures?: (features: Array<{ name: string; version: string }>, done: (error?: unknown) => void) => void;
    };
    clarity?: (...args: unknown[]) => void;
  }
}

(function () {
  'use strict';

  if (window.__CRO_INITIALIZED) return;
  window.__CRO_INITIALIZED = true;

  // The builder, the theme editor and other previews show the store in a frame. Those are not visits.
  if (window.top !== window.self || window.Shopify?.designMode) return;

  const config = readConfig();
  if (!config) return;

  const VISITOR_COOKIE = '_cro_vid';
  const SESSION_KEY = '_cro_session';
  const CART_KEY = '_cro_cart';
  const PENDING_ADD_KEY = '_cro_adding';
  const SESSION_TIMEOUT = 30 * 60_000;

  const originalFetch = window.fetch.bind(window);
  const device = detectDevice();
  const answer = loadTests();

  /** What was shown on this page, once decided. */
  let assignments: Promise<Assignment[]> | null = null;
  /** Null until the visitor allows analytics, and again if they withdraw it. */
  let session: StoredSession | null = null;
  let recording = false;
  let keepClickIds = false;

  // -----------------------------------------------------------------------
  // Consent
  // -----------------------------------------------------------------------

  /**
   * On Shopify, follow the store's own privacy settings and cookie banner. If
   * they can't be read, treat that as "no". Other sites have no such settings.
   */
  function watchConsent(decide: (analytics: boolean, marketing: boolean) => void): void {
    let asked = false;
    const ask = (): boolean => {
      const shopify = window.Shopify;
      if (asked || !shopify?.loadFeatures) return asked;
      asked = true;
      shopify.loadFeatures([{ name: 'consent-tracking-api', version: '1.0' }], (error) => {
        const privacy = shopify.customerPrivacy;
        if (error || !privacy) decide(false, false);
        else decide(privacy.analyticsProcessingAllowed(), privacy.marketingAllowed());
      });
      return true;
    };
    document.addEventListener('visitorConsentCollected', (e) => {
      const choice = (e as CustomEvent<{ analyticsAllowed?: boolean; marketingAllowed?: boolean }>).detail;
      decide(!!choice?.analyticsAllowed, !!choice?.marketingAllowed);
    });

    if (ask()) return;
    whenParsed(() => {
      if (ask()) return;
      if (!window.Shopify) decide(true, true);
      else window.addEventListener('load', ask);
    });
  }

  function start(marketing: boolean): void {
    keepClickIds = marketing;
    if (session) return;
    let visitorId = getCookie(VISITOR_COOKIE);
    if (!visitorId) {
      visitorId = newId();
      setCookie(VISITOR_COOKIE, visitorId, 365);
    }
    const { current, isNew } = openSession(visitorId);
    session = current;

    assignments ??= showVariants(visitorId);
    void assignments.then((shown) => {
      if (!session) return;
      for (const a of shown) queueTestEvent(a, 'IMPRESSION');
      tagClarity(session, shown);
    });

    // A cart from an earlier session still carries that session's ad
    if (isNew && readStore('localStorage', CART_KEY)) tagCart();
    finishPendingAdd();
    track('PAGE_VIEW');
    if (recording) return;
    recording = true;
    whenParsed(() => {
      watchProduct();
      watchScroll();
    });
    watchClicksAndForms();
    watchCartRequests();
  }

  function stop(): void {
    const hadCart = readStore('localStorage', CART_KEY);
    session = null;
    queue.length = 0;
    testQueue.length = 0;
    setCookie(VISITOR_COOKIE, '', -1);
    for (const key of [SESSION_KEY, CART_KEY]) removeStore('localStorage', key);
    removeStore('sessionStorage', PENDING_ADD_KEY);
    if (hadCart) updateCart({ __cp_visitor: '', __cp_session: '', __cp_ad: '' });
  }

  // -----------------------------------------------------------------------
  // Visitors and sessions
  // -----------------------------------------------------------------------

  /** Continues the visit, or starts one after 30 quiet minutes or a click on another ad or tagged link. */
  function openSession(visitorId: string): { current: StoredSession; isNew: boolean } {
    const now = Date.now();
    const clicked = campaignKey(location.href);
    const campaign = clicked ? hash32(clicked) : 0;
    const last = readStore<StoredSession>('localStorage', SESSION_KEY);
    if (
      last?.id && last.visitorId === visitorId && last.landing &&
      now - last.seenAt < SESSION_TIMEOUT &&
      (!campaign || campaign === last.campaign)
    ) {
      return { current: { ...last, seenAt: now }, isNew: false };
    }
    const landing = readLanding(location.href, document.referrer, keepClickIds);
    return { current: { id: newId(), visitorId, startedAt: now, seenAt: now, campaign, device, landing }, isNew: true };
  }

  function newId(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(12));
    return Date.now().toString(36) + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }

  function detectDevice(): string {
    const ua = navigator.userAgent;
    // iPads say they are Macs, but Macs have no touch screen
    if (/Tablet|iPad/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'tablet';
    if (/Android/i.test(ua) && !/Mobile/i.test(ua)) return 'tablet';
    return /Mobi|Android/i.test(ua) ? 'mobile' : 'desktop';
  }

  // -----------------------------------------------------------------------
  // Tests
  // -----------------------------------------------------------------------

  /**
   * The tests for this page, and whether the visitor is outside the US, where nothing may run. Null if we could not find out.
   * `full` means the store's plan has no room for new visitors this month.
   */
  async function loadTests(): Promise<{ tests: Test[]; outside: boolean | null; full: boolean }> {
    const nothing = { tests: [], outside: null, full: false };
    const CACHE_KEY = '_cro_tests';
    const cached = readStore<{ path: string; ts: number; tests: Test[]; full?: boolean }>('sessionStorage', CACHE_KEY);
    // Tests are matched to a page, so a cached list is only good for that page
    if (cached && cached.path === location.pathname && Date.now() - cached.ts < 60_000) return { tests: cached.tests, outside: false, full: !!cached.full };
    try {
      const query = new URLSearchParams({ key: config!.orgKey, url: location.origin + location.pathname, device });
      const resp = await originalFetch(`${config!.apiUrl}/api/snippet/tests?${query}`);
      if (!resp.ok) return nothing;
      const { tests = [], outside = false, full = false }: { tests?: Test[]; outside?: boolean; full?: boolean } = await resp.json();
      if (outside) return { tests: [], outside, full }; // and store nothing in their browser
      writeStore('sessionStorage', CACHE_KEY, { tests, full, path: location.pathname, ts: Date.now() });
      return { tests, outside, full };
    } catch {
      return nothing;
    }
  }

  async function showVariants(visitorId: string): Promise<Assignment[]> {
    const shown: Assignment[] = [];
    for (const test of applyMutualExclusion(visitorId, (await answer).tests)) {
      const variant = assignVariant(visitorId, test);
      if (!variant) continue;
      if (!variant.isControl) applyVariantChanges(variant);
      shown.push({ test, variant });
    }
    return shown;
  }

  /** If several tests target this page, the visitor always gets the same one of them. */
  function applyMutualExclusion(visitorId: string, tests: Test[]): Test[] {
    if (tests.length <= 1) return tests;

    // Use visitor hash to deterministically pick which test the visitor enters
    const hash = hash32(visitorId + ':exclusion:' + tests.map(t => t.id).sort().join(','));
    const idx = hash % tests.length;
    return [tests[idx]];
  }

  function applyVariantChanges(variant: Variant): void {
    // Apply CSS changes via a <style> tag
    if (variant.cssChanges) {
      const style = document.createElement('style');
      style.setAttribute('data-cro-variant', variant.id);
      style.textContent = variant.cssChanges;
      (document.head || document.documentElement).appendChild(style);
    }

    // Themes add and redraw parts of the page after it loads, so keep watching
    const refresh = createChangeKeeper(document, variant.domChanges);
    const observer = new MutationObserver(() => {
      refresh();
      observer.takeRecords(); // our own edits
    });
    whenParsed(refresh);
    observer.observe(document.documentElement, { childList: true, characterData: true, subtree: true });

    const { jsChanges } = variant;
    if (jsChanges) {
      whenParsed(() => {
        try {
          new Function(jsChanges)();
        } catch (err) {
          console.warn('[CRO] JS change error:', err);
        }
      });
    }
  }

  // -----------------------------------------------------------------------
  // Sending
  // -----------------------------------------------------------------------

  interface TrackedEvent { key: string; type: string; path: string; data?: object; at: number }
  interface TestEvent { testId: string; variantId: string; visitorId: string; sessionId: string; eventType: string; eventData?: object; pageUrl: string; device: string }

  const queue: TrackedEvent[] = [];
  const testQueue: TestEvent[] = [];
  let flushTimer = 0;

  /** The visit to record under. A tab left open for a while starts a new one. */
  function currentSession(): StoredSession | null {
    if (session && Date.now() - session.seenAt > SESSION_TIMEOUT) {
      flush();
      session = openSession(session.visitorId).current;
    }
    return session;
  }

  function track(type: string, data?: object): void {
    if (!currentSession()) return;
    queue.push({ key: newId(), type, path: safePath(location.pathname), data, at: Date.now() });
    touch();
  }

  function queueTestEvent({ test, variant }: Assignment, eventType: string, eventData?: object): void {
    const session = currentSession();
    if (!session) return;
    testQueue.push({
      testId: test.id,
      variantId: variant.id,
      visitorId: session.visitorId,
      sessionId: session.id,
      eventType,
      eventData,
      pageUrl: location.origin + safePath(location.pathname),
      device,
    });
    touch();
  }

  function touch(): void {
    if (session) {
      session.seenAt = Date.now();
      writeStore('localStorage', SESSION_KEY, session);
    }
    if (queue.length + testQueue.length >= 50) flush();
    else flushTimer ||= window.setTimeout(flush, 2000);
  }

  function flush(): void {
    clearTimeout(flushTimer);
    flushTimer = 0;
    if (!config || !session) return;
    const now = Date.now();
    const events = queue.splice(0, 50).map(({ at, ...event }) => ({ ...event, age: clampAge(now - at) }));
    if (events.length > 0) {
      const { id, visitorId, startedAt, landing } = session;
      // Every batch says how the session started, in case the first one never arrived
      send('/api/collect', {
        key: config.orgKey,
        visitorId,
        session: { id, device: session.device, landing, age: clampAge(now - startedAt) },
        events,
      });
    }
    const testEvents = testQueue.splice(0, 50);
    if (testEvents.length > 0) send('/api/snippet/events', { key: config.orgKey, events: testEvents });
  }

  function clampAge(ms: number): number {
    return Math.min(Math.max(0, ms), 86_400_000);
  }

  function send(path: string, body: object): void {
    // `keepalive` lets the request finish while the page unloads. Not sendBeacon:
    // it always sends credentials, which browsers refuse for a cross-site endpoint
    // open to any origin. Plain text avoids a preflight request.
    originalFetch(config!.apiUrl + path, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify(body),
      credentials: 'omit',
      keepalive: true,
    }).catch(() => {});
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
  });
  window.addEventListener('pagehide', flush);

  // -----------------------------------------------------------------------
  // What visitors do
  // -----------------------------------------------------------------------

  function productHandle(): string | undefined {
    return /\/products\/([^/?#]+)/.exec(location.pathname)?.[1];
  }

  function selectedVariant(): string | undefined {
    const field = document.querySelector<HTMLInputElement>('form[action*="/cart/add"] [name="id"]');
    return new URLSearchParams(location.search).get('variant') || field?.value || undefined;
  }

  function watchProduct(): void {
    const product = productHandle();
    if (!product) return;
    track('PRODUCT_VIEW', { product });

    let last = selectedVariant();
    let timer = 0;
    // Themes update the address or the hidden field a moment after the choice
    const check = () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        const variantId = selectedVariant();
        if (variantId && variantId !== last) track('VARIANT_SELECT', { product, variantId });
        last = variantId;
      }, 400);
    };
    document.addEventListener('change', check, true);
    document.addEventListener('click', check, true);
  }

  function watchScroll(): void {
    const milestones = [25, 50, 75, 100];
    let waiting = false;
    window.addEventListener('scroll', () => {
      if (waiting) return;
      waiting = true;
      requestAnimationFrame(() => {
        waiting = false;
        const height = Math.max(document.body.scrollHeight, document.documentElement.scrollHeight) - window.innerHeight;
        if (height <= 0) return;
        const depth = Math.round((window.scrollY / height) * 100);
        while (milestones.length > 0 && depth >= milestones[0]) track('SCROLL', { depth: milestones.shift() });
      });
    }, { passive: true });
  }

  function watchClicksAndForms(): void {
    const forTests = (eventType: string, eventData: object) =>
      void assignments?.then((shown) => shown.forEach((a) => queueTestEvent(a, eventType, eventData)));

    document.addEventListener('click', (e) => {
      const target = e.target;
      if (!(target instanceof Element)) return;
      // Only the wording of buttons and links, never of fields or account pages
      const control = target.closest<HTMLElement>('a, button, summary');
      const isPrivate = safePath(location.pathname) !== location.pathname;
      const text = isPrivate ? '' : control?.innerText?.trim().slice(0, 100) ?? '';
      forTests('CLICK', { selector: buildSelector(target), text, tagName: target.tagName });
      // Elsewhere there is no cart response to go by, so the click has to do
      if (!window.Shopify && isStandaloneAddToCartClick(target)) track('ADD_TO_CART', { product: productHandle() });
    }, { capture: true, passive: true });

    document.addEventListener('submit', (e) => {
      const form = e.target as HTMLFormElement;
      forTests('FORM_SUBMIT', { formAction: (form.getAttribute('action') ?? '').split('?')[0], formId: form.getAttribute('id') });
      if (!window.Shopify && isAddToCartForm(form)) track('ADD_TO_CART', { product: productHandle() });
    }, { capture: true });
  }

  // -----------------------------------------------------------------------
  // Shopify cart
  // -----------------------------------------------------------------------

  function accepted(lines: CartLine[]): void {
    if (!session) return;
    for (const line of lines) {
      track('ADD_TO_CART', {
        product: line.handle ?? productHandle(),
        variantId: line.variant_id ? String(line.variant_id) : undefined,
        quantity: line.quantity && line.quantity > 0 ? line.quantity : undefined,
      });
    }
    tagCart();
  }

  /** Counts an add only when Shopify accepts it. Sold-out items and errors don't count. */
  function watchCartRequests(): void {
    if (!window.Shopify) return;

    const report = (body: unknown) => {
      const added = (body ?? {}) as CartLine;
      accepted(added.items?.length ? added.items : [added]);
    };

    const themeFetch = window.fetch;
    window.fetch = function (this: unknown, ...args: Parameters<typeof fetch>) {
      const response = themeFetch.apply(this as Window, args);
      const [input] = args;
      if (isAddToCartUrl(typeof input === 'object' && 'url' in input ? input.url : String(input))) {
        response
          .then((res) => {
            if (res.ok) return res.clone().json().catch(() => null).then(report);
          })
          .catch(() => {});
      }
      return response;
    };

    const themeOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, ...args: unknown[]) {
      if (isAddToCartUrl(String(args[1]))) {
        this.addEventListener('load', () => {
          if (this.status < 200 || this.status > 299) return;
          let body: unknown = null;
          try {
            body = typeof this.response === 'string' ? JSON.parse(this.response) : this.response;
          } catch {
            // not JSON, but accepted
          }
          report(body);
        });
      }
      return (themeOpen as (...a: unknown[]) => void).apply(this, args);
    } as typeof themeOpen;

    // Without a theme script the form opens a new page, so check the cart there.
    window.addEventListener('submit', (e) => {
      const form = e.target as HTMLFormElement;
      if (e.defaultPrevented || !session || !isAddToCartForm(form)) return;
      const fields = new FormData(form, e.submitter);
      writeStore('sessionStorage', PENDING_ADD_KEY, {
        variantId: Number(fields.get('id')),
        quantity: Number(fields.get('quantity') ?? 1),
        product: productHandle(),
        at: Date.now(),
      });
    });
  }

  function finishPendingAdd(): void {
    const pending = readStore<{ variantId: number; quantity: number; product?: string; at: number }>('sessionStorage', PENDING_ADD_KEY);
    removeStore('sessionStorage', PENDING_ADD_KEY);
    if (!pending || Date.now() - pending.at > 60_000) return;
    originalFetch(shopRoot() + 'cart.js')
      .then((res) => res.json())
      .then((cart: CartLine) => {
        if (cart.items?.some((line) => line.variant_id === pending.variantId)) {
          accepted([{ variant_id: pending.variantId, quantity: pending.quantity, handle: pending.product }]);
        }
      })
      .catch(() => {});
  }

  function shopRoot(): string {
    return window.Shopify?.routes?.root ?? '/';
  }

  /** The names must match CART_ATTRIBUTES in src/lib/tracking/orders.ts. */
  function tagCart(): void {
    if (!session) return;
    writeStore('localStorage', CART_KEY, 1);
    const { adid, utm_content: content } = session.landing.params;
    const ad = [adid, content].find((v) => v && /^\d+$/.test(v)) ?? '';
    updateCart({ __cp_visitor: session.visitorId, __cp_session: session.id, __cp_ad: ad });
  }

  function updateCart(attributes: Record<string, string>): void {
    originalFetch(shopRoot() + 'cart/update.js', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ attributes }),
      keepalive: true,
    }).catch(() => {});
  }

  // -----------------------------------------------------------------------
  // Clarity
  // -----------------------------------------------------------------------

  /** Clarity masks typed text itself. This only adds labels to filter recordings by. */
  function tagClarity({ visitorId, id, landing }: StoredSession, shown: Assignment[], tries = 20): void {
    const { clarity } = window;
    if (!clarity) {
      if (tries > 0) setTimeout(() => tagClarity({ visitorId, id, landing } as StoredSession, shown, tries - 1), 500);
      return;
    }
    if (!session) return;
    clarity('identify', visitorId, id);
    clarity('set', 'visitor_id', visitorId);
    const ad = landing.params.adid ?? landing.params.utm_content;
    if (ad) clarity('set', 'ad_id', ad.slice(0, 255));
    for (const { test, variant } of shown) clarity('set', `test: ${test.name}`.slice(0, 255), variant.name.slice(0, 255));
  }

  // -----------------------------------------------------------------------
  // Helpers
  // -----------------------------------------------------------------------

  function whenParsed(run: () => void): void {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
    else run();
  }

  function setCookie(name: string, value: string, days: number): void {
    const expires = new Date(Date.now() + days * 86_400_000).toUTCString();
    document.cookie = `${name}=${value}; expires=${expires}; path=/; SameSite=Lax`;
  }

  function getCookie(name: string): string | null {
    return new RegExp('(?:^|; )' + name + '=([^;]+)').exec(document.cookie)?.[1] ?? null;
  }

  // Storage can be full or switched off. Tracking then works for one page at a time.
  function readStore<T = unknown>(store: 'localStorage' | 'sessionStorage', key: string): T | null {
    try {
      return JSON.parse(window[store].getItem(key) ?? 'null') as T | null;
    } catch {
      return null;
    }
  }

  function writeStore(store: 'localStorage' | 'sessionStorage', key: string, value: unknown): void {
    try {
      window[store].setItem(key, JSON.stringify(value));
    } catch {
      // ignore
    }
  }

  function removeStore(store: 'localStorage' | 'sessionStorage', key: string): void {
    try {
      window[store].removeItem(key);
    } catch {
      // ignore
    }
  }

  function buildSelector(el: Element): string {
    if (el.id) return '#' + el.id;

    let selector = el.tagName.toLowerCase();
    if (el.className && typeof el.className === 'string') {
      const classes = el.className.trim().split(/\s+/).slice(0, 3);
      if (classes.length > 0 && classes[0]) {
        selector += '.' + classes.join('.');
      }
    }

    return selector;
  }

  function readConfig(): CROConfig | null {
    const winConfig = window.__CRO_CONFIG;
    if (winConfig && winConfig.apiUrl && winConfig.orgKey) {
      return { apiUrl: winConfig.apiUrl, orgKey: winConfig.orgKey };
    }

    // Read from script tag: <script src="..." data-key="pk_xxx" data-api="https://...">
    // data-api is optional — defaults to the script src origin
    const scripts = document.querySelectorAll<HTMLScriptElement>('script[data-key]');
    for (let i = 0; i < scripts.length; i++) {
      const script = scripts[i];
      const orgKey = script.getAttribute('data-key');
      if (!orgKey) continue;
      const dataApi = script.getAttribute('data-api');
      const apiUrl = dataApi || (script.src ? new URL(script.src).origin : location.origin);
      window.__CRO_CONFIG = { apiUrl, orgKey };
      return { apiUrl, orgKey };
    }

    return null;
  }
  // -----------------------------------------------------------------------
  // Start
  // -----------------------------------------------------------------------

  // A returning visitor allowed analytics before, so show their variant right
  // away. Nothing is recorded until their choice is confirmed below.
  const known = getCookie(VISITOR_COOKIE);
  if (known) assignments = showVariants(known);

  let allowed = false;
  watchConsent((analytics, marketing) => {
    allowed = analytics;
    if (!analytics) return stop();
    // Someone new gets a cookie only once we know they are in the US. The server
    // checks every message again, so a returning visitor needs no wait.
    if (known) start(marketing);
    void answer.then(({ outside, full }) => {
      if (outside) stop();
      else if (allowed && outside === false && (known || !full)) start(marketing);
    });
  });
})();
