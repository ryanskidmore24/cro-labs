import { JSDOM } from 'jsdom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { componentsFor, CRO_COMPONENTS, placeFor, problemWith, renderComponent } from '@/components/builder/templates';
import type { PropValues } from '@/components/builder/types';
import { applyDomChange } from '@/lib/experiments/dom-changes';

const template = (id: string) => CRO_COMPONENTS.find((c) => c.id === id)!;
const defaults = (id: string): PropValues => Object.fromEntries(template(id).configurableProps.map((p) => [p.name, p.defaultValue]));
const filled = (id: string, values: PropValues = {}): PropValues => ({
  ...Object.fromEntries(template(id).configurableProps.map((p) => [p.name, p.defaultValue || (p.required ? `Some ${p.name}` : p.defaultValue)])), ...values,
});

/** A store page with the component on it, its scripts running. */
function page(id: string, values: PropValues, body = '<main></main>') {
  const { window } = new JSDOM(`<!doctype html><body>${body}</body>`, { url: 'https://shop.example/products/a', runScripts: 'dangerously', pretendToBeVisual: true });
  applyDomChange(window.document, { action: 'insert', html: renderComponent(template(id), filled(id, values)), ...placeFor(template(id)) });
  return { window, $: (s: string) => window.document.querySelector<HTMLElement>(s)! };
}

afterEach(() => vi.useRealTimers());

it('offers mobile and desktop components only for tests on that device', () => {
  const special = (device: Parameters<typeof componentsFor>[0]) =>
    componentsFor(device).filter((c) => c.device !== 'ALL').map((c) => c.id);
  expect(special('MOBILE')).toEqual(['sticky-cta']);
  expect(special('DESKTOP')).toEqual(['exit-intent']);
  expect(special('ALL')).toEqual([]);
  expect(special('TABLET')).toEqual([]);
});

it('starts claims empty, and can only be added once they are filled in', () => {
  const ready = CRO_COMPONENTS.filter((c) => problemWith(c, defaults(c.id)) === null).map((c) => c.id);
  expect(ready).toEqual(['sticky-cta']);
  const check = (id: string, values: PropValues) => problemWith(template(id), filled(id, values));
  expect(check('testimonial-carousel', { quote: '  ' })).toContain('Review');
  expect(check('testimonial-carousel', {})).toBeNull();
  expect(check('faq-accordion', { q2: 'Why?' })).toContain('answer');
  expect(check('countdown-timer', { endsAt: '2020-01-01T10:00' })).toContain('future');
  expect(check('exit-intent', { action: 'Open a page', target: '/collections/sale' })).toBeNull();
  for (const target of ['javascript:alert(1)', '//evil.example', 'sale']) expect(check('exit-intent', { action: 'Open a page', target }), target).toContain('https://');
});

it('shows typed text exactly, whatever is in it', () => {
  const text = `5 < 6 & "so" it's </script><img src=x onerror=alert(1)>`;
  for (const { id, configurableProps } of CRO_COMPONENTS) {
    const typed = Object.fromEntries(configurableProps.filter((p) => p.type === 'text').map((p) => [p.name, text]));
    const { window } = page(id, { ...typed, ...(id === 'countdown-timer' && { endsAt: '2999-01-01T10:00' }) });
    expect(window.document.body.textContent, id).toContain(text);
    expect(window.document.querySelector('img'), id).toBeNull();
  }
});

describe('sticky bar', () => {
  const FORM = '<main><form action="/cart/add"><button type="submit" name="add">Add</button></form></main>';
  /** The page's button, at a place on the screen. jsdom has no layout. */
  function sticky(top: number, disabled = false, body = FORM) {
    const at = page('sticky-cta', {}, body);
    const own = at.$('[name=add]') as HTMLButtonElement;
    own.getClientRects = () => [{}] as unknown as DOMRectList;
    own.getBoundingClientRect = () => ({ top, bottom: top + 40 }) as DOMRect;
    own.disabled = disabled;
    at.window.dispatchEvent(new at.window.Event('scroll'));
    const submit = vi.fn((e: Event) => e.preventDefault());
    own.closest('form')?.addEventListener('submit', submit);
    return { bar: at.$('[data-cp-part=sticky]'), submit };
  }

  it("presses the page's own button, and shows only when that is out of view", () => {
    const { bar, submit } = sticky(-500);
    expect(bar.style.display).toBe('block');
    bar.querySelector('button')!.click();
    expect(submit).toHaveBeenCalledOnce();
    expect(sticky(2000).bar.style.display).toBe('block');
    expect(sticky(100).bar.style.display).toBe('none');
  });

  it('stays away when the product is sold out or the page has no product', () => {
    expect(sticky(-500, true).bar.style.display).toBe('none');
    expect(page('sticky-cta', {}).$('[data-cp-part=sticky]').style.display).toBe('none');
  });
});

describe('exit overlay', () => {
  const leave = (window: JSDOM['window'], clientY: number) => window.document.dispatchEvent(new window.MouseEvent('mouseout', { clientY, bubbles: true }));

  it('appears once, when the mouse leaves the top, and closes', () => {
    const { window, $ } = page('exit-intent', { target: 'WELCOME10' });
    const box = $('[data-cp-part=exit]');
    leave(window, 300);
    expect(box.style.display).toBe('none');
    leave(window, -2);
    expect(box.style.display).toBe('flex');
    window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }));
    expect(box.style.display).toBe('none');
    leave(window, -2);
    expect(box.style.display).toBe('none');
  });

  it('copies the code or opens the page', async () => {
    const { window, $ } = page('exit-intent', { target: 'WELCOME10' });
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(window.navigator, 'clipboard', { value: { writeText } });
    $('[data-cp-copy]').click();
    await new Promise((r) => setTimeout(r));
    expect(writeText).toHaveBeenCalledWith('WELCOME10');
    expect($('[data-cp-copy]').textContent).toBe('Copied');
    expect(page('exit-intent', { action: 'Open a page', target: '/collections/sale' }).$('[data-cp-part=exit] a').getAttribute('href')).toBe('/collections/sale');
  });
});

it('counts down to the same moment for everyone, then disappears', () => {
  const inPage = (ms: number) => page('countdown-timer', { endsAt: new Date(Date.now() + ms).toISOString() });
  const running = inPage(26 * 3_600_000 + 500);
  expect(running.$('[data-cp-clock]').textContent).toMatch(/^1d 2h 0m [01]s$/);
  expect(running.$('[data-cp-part=countdown]').style.display).toBe('block');
  expect(inPage(-1000).$('[data-cp-part=countdown]').style.display).toBe('none');
});

it('keeps a closed banner closed', () => {
  const { $ } = page('announcement-banner', {});
  $('[data-cp-part=banner] button').click();
  expect($('[data-cp-part=banner]').style.display).toBe('none');
});
