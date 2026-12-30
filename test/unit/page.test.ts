// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isAddToCartForm, isStandaloneAddToCartClick } from '@/lib/experiments/add-to-cart';
import { DomChangesSchema } from '@/lib/experiments/dom-change-schema';
import { applyDomChange, createChangeKeeper, type DomChange } from '@/lib/experiments/dom-changes';
import { listSections } from '@/components/builder/sections';

// jsdom has no CSS.escape. The ids below need no escaping.
vi.stubGlobal('CSS', { escape: (s: string) => s });

const PAGE = `
  <header id="top">Shop</header>
  <main id="main"><section id="hero"><h1 class="title old">Old</h1></section><section class="b">B</section><section class="c">C</section></main>
  <footer>Foot</footer>`;

const apply = (...changes: DomChange[]) => changes.map((c) => applyDomChange(document, c));
const $ = (selector: string) => document.querySelector<HTMLElement>(selector)!;
const order = () => Array.from($('#main').children, (el) => el.id || el.className);

beforeEach(() => {
  document.body.innerHTML = PAGE;
});

describe('variant changes', () => {
  it('edits text, attributes, styles and classes', () => {
    apply(
      { action: 'modify_text', selector: 'h1', value: '<b>New</b>' },
      { action: 'set_attribute', selector: 'h1', name: 'title', value: 'Hi' },
      { action: 'restyle', selector: 'h1', styles: { 'font-size': '20px', color: 'red !important' } },
      { action: 'add_class', selector: 'h1', value: 'x y' },
      { action: 'remove_class', selector: 'h1', value: 'old' },
    );
    expect($('h1').textContent).toBe('<b>New</b>');
    expect($('h1').title).toBe('Hi');
    expect($('h1').style.fontSize).toBe('20px');
    expect($('h1').style.getPropertyPriority('color')).toBe('important');
    expect($('h1').className).toBe('title x y');
  });

  it('hides, shows and deletes', () => {
    apply({ action: 'hide', selector: '#hero' });
    expect($('#hero').style.display).toBe('none');
    apply({ action: 'show', selector: '#hero' }, { action: 'delete', selector: 'footer' });
    expect($('#hero').style.display).toBe('');
    expect($('footer')).toBeNull();
  });

  it('moves elements up, down and next to others', () => {
    apply({ action: 'move_sibling', selector: '.c', direction: 'up' });
    expect(order()).toEqual(['hero', 'c', 'b']);
    apply({ action: 'move_sibling', selector: '#hero', direction: 'up' });
    expect(order()).toEqual(['hero', 'c', 'b']);
    apply({ action: 'move', selector: '#hero', targetSelector: '.b', position: 'after' });
    expect(order()).toEqual(['c', 'b', 'hero']);
  });

  it('inserts HTML in each position, with scripts that can run', () => {
    apply(
      { action: 'insert', selector: '.b', html: '<p class="before"></p>', position: 'before' },
      { action: 'insert', selector: '.b', html: '<p class="after"></p><script>1</script>', position: 'after' },
    );
    expect(order().slice(0, 4)).toEqual(['hero', 'before', 'b', 'after']);
    expect($('#main script').textContent).toBe('1');
  });

  it('reports a missing element or invalid selector, so the snippet can retry', () => {
    expect(apply({ action: 'hide', selector: '#later' }, { action: 'hide', selector: '>>' })).toEqual([false, false]);
  });

  it('refuses the old formats and unknown actions when saving', () => {
    expect(DomChangesSchema.safeParse([{ action: 'modify', selector: 'h1', newValue: 'x' }]).success).toBe(false);
    expect(DomChangesSchema.safeParse([{ action: 'explode', selector: 'h1' }]).success).toBe(false);
    expect(DomChangesSchema.safeParse([{ id: '1', action: 'hide', selector: 'h1' }]).success).toBe(true);
  });
});

describe('section list in the builder', () => {
  it('uses selectors that find the same sections after earlier changes', () => {
    const changes: DomChange[] = [{ action: 'move', selector: '#hero', targetSelector: '.c', position: 'after' }];
    const sections = listSections(PAGE, changes);
    apply(...changes);
    expect(sections.map((s) => $(s.selector).id || $(s.selector).className || $(s.selector).tagName)).toEqual([
      'top', 'b', 'c', 'hero', 'FOOTER',
    ]);
  });
});

describe('keeping changes when the theme redraws', () => {
  /** What themes do when a shopper picks a size: swap in fresh HTML from the server. */
  const redraw = (selector: string, html = PRODUCT) => ($(selector).innerHTML = html);
  const PRODUCT = '<h1>Widget</h1><p class="price">$20</p><ul><li>One</li><li>Two</li></ul>';
  const keep = (...changes: DomChange[]) => createChangeKeeper(document, changes);

  beforeEach(() => {
    document.body.innerHTML = `<main id="p">${PRODUCT}</main>`;
  });

  it('puts text, styles, attributes, insertions and moves back', () => {
    const refresh = keep(
      { action: 'modify_text', selector: 'h1', value: 'Better' },
      { action: 'restyle', selector: 'h1', styles: { color: 'red' } },
      { action: 'set_attribute', selector: 'h1', name: 'title', value: 'T' },
      { action: 'insert', selector: 'h1', html: '<b>New</b>', position: 'after' },
      { action: 'move', selector: 'ul', targetSelector: 'h1', position: 'before' },
      { action: 'hide', selector: '.price' },
    );
    const changed = $('#p').innerHTML;
    expect(changed).toContain('Better');
    redraw('#p');
    refresh();
    expect($('#p').innerHTML).toBe(changed);
    refresh();
    expect($('#p').innerHTML).toBe(changed);
  });

  it("never overwrites the store's own update, such as another size's price", () => {
    const refresh = keep({ action: 'modify_text', selector: '.price', value: '$20, free shipping' });
    redraw('#p', PRODUCT.replace('$20', '$30'));
    refresh();
    expect($('.price').textContent).toBe('$30');
    $('.price').textContent = '$20';
    refresh();
    expect($('.price').textContent).toBe('$20, free shipping');
  });

  it('deletes an element again only when that element is back', () => {
    const refresh = keep({ action: 'delete', selector: 'li' });
    refresh();
    expect($('ul').textContent).toBe('Two');
    redraw('#p');
    refresh();
    expect($('ul').textContent).toBe('Two');
  });

  it('swaps siblings again only if their surroundings were redrawn', () => {
    const refresh = keep({ action: 'move_sibling', selector: '.price', direction: 'up' });
    const first = () => $('#p').firstElementChild!.tagName;
    expect(first()).toBe('P');
    $('.price').outerHTML = '<p class="price">$20</p>';
    refresh();
    expect(first()).toBe('P');
  });

  it('applies a change once its element appears', () => {
    const refresh = keep({ action: 'modify_text', selector: '.late', value: 'Hi' });
    $('#p').insertAdjacentHTML('beforeend', '<i class="late">x</i>');
    refresh();
    expect($('.late').textContent).toBe('Hi');
  });
});

describe('add-to-cart detection', () => {
  const form = (action: string) => {
    document.body.innerHTML = `<form action="${action}"><input name="action"><button type="submit" name="add">Go</button></form>`;
    return $('form');
  };

  it.each(['/cart/add', '/cart/add.js', '/en-gb/cart/add', 'https://shop.example/cart/add?x=1'])('counts %s', (action) => {
    expect(isAddToCartForm(form(action))).toBe(true);
  });

  it.each(['/contact#newsletter', '/search', '/account/login', '/cart', '/cart/address', ''])('ignores %s', (action) => {
    expect(isAddToCartForm(form(action))).toBe(false);
  });

  it('counts a cart form once, not on both click and submit', () => {
    form('/cart/add');
    expect(isStandaloneAddToCartClick($('button'))).toBe(false);
  });

  it('counts a themed button outside a form, but no other submit button', () => {
    document.body.innerHTML = `<button class="add-to-cart"><span>Add</span></button>
      <form action="/contact"><button type="submit" id="n">Subscribe</button></form>
      <button class="add-to-cart" id="sold" disabled>Sold out</button>`;
    expect(isStandaloneAddToCartClick($('span'))).toBe(true);
    expect(isStandaloneAddToCartClick($('#n'))).toBe(false);
    expect(isStandaloneAddToCartClick($('#sold'))).toBe(false);
  });

  // Markup from Dawn, Shopify's reference theme (snippets/card-product.liquid)
  it("follows Dawn's product cards", () => {
    document.body.innerHTML = `<modal-opener><button id="choose" type="submit" name="add" aria-haspopup="dialog"
        data-product-url="/products/a">Choose options</button></modal-opener>
      <product-form><form action="/cart/add" data-type="add-to-cart-form">
        <button id="quick" type="submit" name="add" aria-haspopup="dialog">Add to cart</button></form></product-form>`;
    // Only opens a popup: nothing is in the cart yet
    expect(isStandaloneAddToCartClick($('#choose'))).toBe(false);
    // Counted by its form's submit event, not by the click
    expect(isStandaloneAddToCartClick($('#quick'))).toBe(false);
    expect(isAddToCartForm($('#quick').closest('form'))).toBe(true);
  });
});
