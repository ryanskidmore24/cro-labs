/**
 * The one format for variant changes. The visual builder writes it, the API
 * validates it (dom-change-schema.ts), and the storefront snippet and the
 * builder preview both apply it with the function below.
 *
 * This file is bundled into the storefront snippet, so keep it free of imports.
 */

export type Placement = 'before' | 'after' | 'prepend' | 'append';

export type DomChange = { id?: string; selector: string } & (
  | { action: 'modify_text'; value: string }
  | { action: 'replace_html'; html: string }
  | { action: 'set_attribute'; name: string; value: string }
  /** CSS property names in kebab-case, e.g. { 'font-size': '18px' }. */
  | { action: 'restyle'; styles: Record<string, string> }
  | { action: 'add_class' | 'remove_class'; value: string }
  | { action: 'hide' | 'show' | 'delete' }
  /** Insert `html` relative to `selector`. */
  | { action: 'insert'; html: string; position: Placement }
  /** Move `selector` relative to `targetSelector`. */
  | { action: 'move'; targetSelector: string; position: Placement }
  /** Swap `selector` with the sibling before or after it. */
  | { action: 'move_sibling'; direction: 'up' | 'down' }
);

export type DomChangeAction = DomChange['action'];

function find(doc: Document, selector: string): HTMLElement | null {
  try {
    return doc.querySelector<HTMLElement>(selector);
  } catch {
    return null; // invalid selector
  }
}

/** Parse HTML so that any <script> in it runs, which insertAdjacentHTML never does. */
function toFragment(doc: Document, html: string): DocumentFragment {
  const template = doc.createElement('template');
  template.innerHTML = html;
  const fragment = doc.importNode(template.content, true);
  fragment.querySelectorAll('script').forEach((inert) => {
    const script = doc.createElement('script');
    for (const attr of Array.from(inert.attributes)) script.setAttribute(attr.name, attr.value);
    script.textContent = inert.textContent;
    inert.replaceWith(script);
  });
  return fragment;
}

function place(node: Node, target: Element, position: Placement): void {
  if (position === 'before') target.before(node);
  else if (position === 'after') target.after(node);
  else if (position === 'prepend') target.prepend(node);
  else target.append(node);
}

/** Apply one change. Returns false if its element is not on the page (yet). */
export function applyDomChange(doc: Document, change: DomChange): boolean {
  const el = find(doc, change.selector);
  if (!el) return false;

  switch (change.action) {
    case 'modify_text':
      el.textContent = change.value;
      break;
    case 'replace_html':
      el.replaceChildren(toFragment(doc, change.html));
      break;
    case 'set_attribute':
      el.setAttribute(change.name, change.value);
      break;
    case 'restyle':
      for (const [prop, raw] of Object.entries(change.styles)) {
        const important = /\s*!important\s*$/i;
        el.style.setProperty(prop, raw.replace(important, ''), important.test(raw) ? 'important' : '');
      }
      break;
    case 'add_class':
      el.classList.add(...change.value.split(/\s+/).filter(Boolean));
      break;
    case 'remove_class':
      el.classList.remove(...change.value.split(/\s+/).filter(Boolean));
      break;
    case 'hide':
      el.style.setProperty('display', 'none', 'important');
      break;
    case 'show':
      el.style.removeProperty('display');
      break;
    case 'delete':
      el.remove();
      break;
    case 'insert':
      place(toFragment(doc, change.html), el, change.position);
      break;
    case 'move': {
      const target = find(doc, change.targetSelector);
      if (!target) return false;
      if (el !== target && !el.contains(target)) place(el, target, change.position);
      break;
    }
    case 'move_sibling':
      if (change.direction === 'up') el.previousElementSibling?.before(el);
      else el.nextElementSibling?.after(el);
      break;
  }
  return true;
}
