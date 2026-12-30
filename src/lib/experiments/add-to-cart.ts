/**
 * Recognizes a real Shopify add-to-cart, and nothing else: newsletter, search
 * and login forms also have submit buttons.
 *
 * This file is bundled into the storefront snippet, so keep it free of imports.
 */

/** Matches /cart/add, /cart/add.js and locale prefixes such as /en-gb/cart/add. */
export function isAddToCartForm(form: Element | null): boolean {
  // getAttribute, because a field named "action" would hide form.action.
  return isAddToCartUrl(form?.getAttribute('action') ?? '');
}

export function isAddToCartUrl(url: string): boolean {
  return /(^|\/)cart\/add(\.js)?\/?([?#]|$)/i.test(url);
}

const BUTTONS = '[name="add"], [data-add-to-cart], .add-to-cart, .btn-add-to-cart';

/**
 * For themes whose add-to-cart button is not in a cart form. Buttons inside one
 * are left to the form's submit event, which only fires once the form is valid.
 */
export function isStandaloneAddToCartClick(target: Element): boolean {
  const button = target.closest(BUTTONS);
  if (!button || button.matches(':disabled, [aria-disabled="true"]')) return false;
  // "Choose options" on a product card only opens a popup. The add happens in there.
  if (button.matches('[aria-haspopup]:not([aria-haspopup="false"])')) return false;
  return !isAddToCartForm(button.closest('form'));
}
