/**
 * CRO Platform — Client-side Snippet
 *
 * Lightweight script for Shopify Liquid themes. Handles:
 *   1. Visitor/session identification via first-party cookies
 *   2. Fetching active tests from the platform API
 *   3. Deterministic variant assignment (hash-based)
 *   4. DOM manipulation to apply variant changes
 *   5. Automatic event tracking (impressions, clicks, scrolls, conversions)
 *
 * Install via a single script tag:
 *   <script src="https://your-domain.com/snippet.js" data-key="pk_xxxxxxxxxxxx" async></script>
 *
 * No external dependencies. Target: < 15KB minified+gzipped.
 */

import { assignVariant, hash32 } from '../src/lib/experiments/bucketing';
import { applyDomChange, type DomChange } from '../src/lib/experiments/dom-changes';
import { isAddToCartForm, isStandaloneAddToCartClick } from '../src/lib/experiments/add-to-cart';

// ---------------------------------------------------------------------------
// Types (stripped at compile time)
// ---------------------------------------------------------------------------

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

interface CROTrackEvent {
  testId: string;
  variantId: string;
  visitorId: string;
  sessionId: string;
  eventType: 'IMPRESSION' | 'CLICK' | 'CONVERSION' | 'FORM_SUBMIT' | 'SCROLL' | 'CUSTOM';
  eventData?: Record<string, unknown> | null;
  revenue?: number | null;
  pageUrl?: string | null;
  device?: string | null;
  source?: string | null;
  timestamp?: number;
}

interface VariantAssignment {
  testId: string;
  variantId: string;
}

// ---------------------------------------------------------------------------
// IIFE — the entire snippet runs inside an immediately-invoked function
// ---------------------------------------------------------------------------

declare global {
  interface Window {
    __CRO_INITIALIZED?: boolean;
    __CRO_CONFIG?: CROConfig;
    Shopify?: { checkout?: { total_price?: string } };
  }
}

(function () {
  'use strict';

  // Prevent double initialization
  if (window.__CRO_INITIALIZED) return;
  window.__CRO_INITIALIZED = true;

  // -----------------------------------------------------------------------
  // Configuration
  // -----------------------------------------------------------------------

  const config = readConfig();
  if (!config) return; // silently bail if misconfigured

  // -----------------------------------------------------------------------
  // Cookie helpers
  // -----------------------------------------------------------------------

  function setCookie(name: string, value: string, days?: number): void {
    let expires = '';
    if (days) {
      const d = new Date();
      d.setTime(d.getTime() + days * 86400000);
      expires = '; expires=' + d.toUTCString();
    }
    document.cookie = name + '=' + encodeURIComponent(value) + expires + '; path=/; SameSite=Lax';
  }

  function getCookie(name: string): string | null {
    const match = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
    return match ? decodeURIComponent(match[1]) : null;
  }

  // -----------------------------------------------------------------------
  // ID generation
  // -----------------------------------------------------------------------

  function generateId(): string {
    // Compact unique ID: timestamp base36 + random chars
    const ts = Date.now().toString(36);
    const rand = Math.random().toString(36).substring(2, 10);
    return ts + rand;
  }

  // -----------------------------------------------------------------------
  // Visitor & session IDs
  // -----------------------------------------------------------------------

  let visitorId = getCookie('_cro_vid');
  if (!visitorId) {
    visitorId = generateId();
    setCookie('_cro_vid', visitorId, 365);
  }

  let sessionId = getCookie('_cro_sid');
  if (!sessionId) {
    sessionId = generateId();
    // Session cookie — no explicit expiry, expires when browser closes
    setCookie('_cro_sid', sessionId);
  }

  // -----------------------------------------------------------------------
  // Device detection
  // -----------------------------------------------------------------------

  function detectDevice(): string {
    const ua = navigator.userAgent;
    if (/Mobi|Android/i.test(ua)) return 'mobile';
    if (/Tablet|iPad/i.test(ua)) return 'tablet';
    return 'desktop';
  }

  const device = detectDevice();

  // -----------------------------------------------------------------------
  // Mutual exclusion: if multiple tests target same page, pick one
  // -----------------------------------------------------------------------

  function applyMutualExclusion(tests: Test[]): Test[] {
    if (tests.length <= 1) return tests;

    // Use visitor hash to deterministically pick which test the visitor enters
    const hash = hash32(visitorId! + ':exclusion:' + tests.map(t => t.id).sort().join(','));
    const idx = hash % tests.length;
    return [tests[idx]];
  }

  // -----------------------------------------------------------------------
  // DOM change application
  // -----------------------------------------------------------------------

  /**
   * Apply all DOM changes for a variant. For elements not yet in the DOM,
   * set up a MutationObserver to retry.
   */
  function applyVariantChanges(variant: Variant): void {
    let pendingChanges: DomChange[] = [];

    // Apply CSS changes via a <style> tag
    if (variant.cssChanges) {
      const style = document.createElement('style');
      style.setAttribute('data-cro-variant', variant.id);
      style.textContent = variant.cssChanges;
      (document.head || document.documentElement).appendChild(style);
    }

    // Apply in order, keeping back any whose element isn't on the page yet
    const applyPending = (): void => {
      pendingChanges = pendingChanges.filter((change) => !applyDomChange(document, change));
    };
    pendingChanges = variant.domChanges;
    applyPending();

    // Watch for pending elements via MutationObserver
    if (pendingChanges.length > 0) {
      const observer = new MutationObserver(() => {
        applyPending();
        if (pendingChanges.length === 0) observer.disconnect();
      });

      observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
      });

      // Safety timeout: stop watching after 10 seconds
      setTimeout(() => observer.disconnect(), 10000);
    }

    // Execute JS changes (if any)
    if (variant.jsChanges) {
      try {
        const fn = new Function(variant.jsChanges);
        fn();
      } catch (err) {
        console.warn('[CRO] JS change error:', err);
      }
    }
  }

  // -----------------------------------------------------------------------
  // Event tracking
  // -----------------------------------------------------------------------

  const eventQueue: CROTrackEvent[] = [];
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  const FLUSH_INTERVAL = 2000;
  const MAX_BATCH_SIZE = 50;

  function queueEvent(event: Omit<CROTrackEvent, 'visitorId' | 'sessionId' | 'device' | 'pageUrl' | 'timestamp'>): void {
    eventQueue.push({
      ...event,
      visitorId: visitorId!,
      sessionId: sessionId!,
      device,
      pageUrl: location.href,
      timestamp: Date.now(),
    });

    if (eventQueue.length >= MAX_BATCH_SIZE) {
      flushEvents();
    } else if (!flushTimer) {
      flushTimer = setTimeout(flushEvents, FLUSH_INTERVAL);
    }
  }

  function flushEvents(): void {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }

    if (!config || eventQueue.length === 0) return;

    const batch = eventQueue.splice(0, MAX_BATCH_SIZE);
    const payload = JSON.stringify({
      events: batch,
      key: config.orgKey,
    });

    // `keepalive` lets the request finish while the page unloads. Not sendBeacon:
    // it always sends credentials, which browsers refuse for a cross-site endpoint
    // open to any origin. Plain text avoids a preflight request.
    fetch(config.apiUrl + '/api/snippet/events', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: payload,
      credentials: 'omit',
      keepalive: true,
    }).catch(() => {
      // Silently fail — do not block the merchant's site
    });
  }

  // Flush on page hide / unload
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushEvents();
  });
  window.addEventListener('pagehide', flushEvents);

  // -----------------------------------------------------------------------
  // Scroll depth tracking
  // -----------------------------------------------------------------------

  function setupScrollTracking(assignments: VariantAssignment[]): void {
    const milestones = [25, 50, 75, 100];
    const fired = new Set<number>();

    function checkScroll(): void {
      const scrollTop = window.scrollY || document.documentElement.scrollTop;
      const docHeight = Math.max(
        document.body.scrollHeight,
        document.documentElement.scrollHeight,
      ) - window.innerHeight;

      if (docHeight <= 0) return;

      const pct = Math.round((scrollTop / docHeight) * 100);

      for (const milestone of milestones) {
        if (pct >= milestone && !fired.has(milestone)) {
          fired.add(milestone);
          for (const a of assignments) {
            queueEvent({
              testId: a.testId,
              variantId: a.variantId,
              eventType: 'SCROLL',
              eventData: { depth: milestone },
            });
          }
        }
      }
    }

    let scrollRaf = 0;
    window.addEventListener('scroll', () => {
      if (scrollRaf) return;
      scrollRaf = requestAnimationFrame(() => {
        checkScroll();
        scrollRaf = 0;
      });
    }, { passive: true });
  }

  // -----------------------------------------------------------------------
  // Click & form tracking (delegated)
  // -----------------------------------------------------------------------

  function setupClickTracking(assignments: VariantAssignment[]): void {
    document.addEventListener('click', (e: MouseEvent) => {
      const target = e.target as Element;
      if (!target) return;

      const selector = buildSelector(target);

      for (const a of assignments) {
        queueEvent({
          testId: a.testId,
          variantId: a.variantId,
          eventType: 'CLICK',
          eventData: {
            selector,
            text: (target as HTMLElement).innerText?.substring(0, 100) || '',
            tagName: target.tagName,
          },
        });
      }

      if (isStandaloneAddToCartClick(target)) trackAddToCart(assignments);
    }, { capture: true, passive: true });
  }

  function trackAddToCart(assignments: VariantAssignment[]): void {
    for (const a of assignments) {
      queueEvent({
        testId: a.testId,
        variantId: a.variantId,
        eventType: 'CONVERSION',
        eventData: { type: 'add_to_cart' },
      });
    }
  }

  function setupFormTracking(assignments: VariantAssignment[]): void {
    document.addEventListener('submit', (e: Event) => {
      const form = e.target as HTMLFormElement;
      if (!form) return;

      if (isAddToCartForm(form)) trackAddToCart(assignments);

      const action = form.getAttribute('action') || '';
      for (const a of assignments) {
        queueEvent({
          testId: a.testId,
          variantId: a.variantId,
          eventType: 'FORM_SUBMIT',
          eventData: {
            formAction: action,
            formId: form.id || null,
          },
        });
      }
    }, { capture: true });
  }

  // -----------------------------------------------------------------------
  // Shopify-specific detection
  // -----------------------------------------------------------------------

  function isThankYouPage(): boolean {
    return /\/thank[-_]?you/i.test(location.pathname) ||
      /\/orders\/[^/]+\/confirm/i.test(location.pathname) ||
      location.pathname.includes('/checkouts/') && location.pathname.includes('/thank_you');
  }

  // -----------------------------------------------------------------------
  // Selector builder (for click tracking)
  // -----------------------------------------------------------------------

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

  // -----------------------------------------------------------------------
  // Read config from script tag attributes
  // -----------------------------------------------------------------------

  function readConfig(): CROConfig | null {
    // Check window.__CRO_CONFIG first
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
  // Session storage cache for test config
  // -----------------------------------------------------------------------

  const CACHE_KEY = '_cro_tests';
  const CACHE_TTL = 60000; // 60 seconds

  function getCachedTests(): Test[] | null {
    try {
      const raw = sessionStorage.getItem(CACHE_KEY);
      if (!raw) return null;
      const cached = JSON.parse(raw);
      // Tests are matched to a page, so a cached list is only good for that page
      if (cached.path !== location.pathname || Date.now() - cached.ts > CACHE_TTL) {
        sessionStorage.removeItem(CACHE_KEY);
        return null;
      }
      return cached.tests;
    } catch {
      return null;
    }
  }

  function setCachedTests(tests: Test[]): void {
    try {
      sessionStorage.setItem(CACHE_KEY, JSON.stringify({ tests, path: location.pathname, ts: Date.now() }));
    } catch {
      // sessionStorage full or disabled — ignore
    }
  }

  // -----------------------------------------------------------------------
  // Main initialization
  // -----------------------------------------------------------------------

  async function init(): Promise<void> {
    if (!config) return;
    try {
      // Fetch tests (from cache or API)
      let tests = getCachedTests();
      if (!tests) {
        const url =
          config.apiUrl +
          '/api/snippet/tests?' +
          'key=' + encodeURIComponent(config.orgKey) +
          '&url=' + encodeURIComponent(location.origin + location.pathname) +
          '&device=' + encodeURIComponent(device);

        const resp = await fetch(url);
        if (!resp.ok) return;
        const data = await resp.json();
        tests = data.tests || [];
        setCachedTests(tests!);
      }

      if (!tests || tests.length === 0) return;

      // Apply mutual exclusion
      tests = applyMutualExclusion(tests);

      const assignments: VariantAssignment[] = [];

      for (const test of tests) {
        // The same visitor always gets the same variant, so nothing needs storing
        const variant = assignVariant(visitorId!, test);
        if (!variant) continue;

        // Apply DOM changes (skip for control — it sees the original page)
        if (!variant.isControl) {
          applyVariantChanges(variant);
        }

        assignments.push({ testId: test.id, variantId: variant.id });

        // Track impression
        queueEvent({
          testId: test.id,
          variantId: variant.id,
          eventType: 'IMPRESSION',
        });
      }

      if (assignments.length === 0) return;

      // Set up event tracking
      setupClickTracking(assignments);
      setupFormTracking(assignments);
      setupScrollTracking(assignments);

      // Check if this is a Shopify thank-you page (conversion)
      if (isThankYouPage()) {
        // Try to extract order value from Shopify's checkout object
        const total = window.Shopify?.checkout?.total_price;
        const revenue = total ? parseFloat(total) : null;

        for (const a of assignments) {
          queueEvent({
            testId: a.testId,
            variantId: a.variantId,
            eventType: 'CONVERSION',
            eventData: { type: 'purchase' },
            revenue: revenue ? revenue / 100 : null, // Shopify stores price in cents
          });
        }
      }
    } catch (err) {
      // Never throw — do not break the merchant's site
      if (typeof console !== 'undefined') {
        console.warn('[CRO] Initialization error:', err);
      }
    }
  }

  // -----------------------------------------------------------------------
  // Start as early as possible
  // -----------------------------------------------------------------------

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    // DOM already ready — run immediately
    init();
  }
})();
