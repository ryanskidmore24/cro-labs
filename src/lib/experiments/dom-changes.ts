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
  return apply(doc, change) !== null;
}

/** Returns the nodes the change added, or null if its element is not on the page. */
function apply(doc: Document, change: DomChange): Node[] | null {
  const el = find(doc, change.selector);
  if (!el) return null;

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
    case 'insert': {
      const fragment = toFragment(doc, change.html);
      const added = Array.from(fragment.childNodes);
      place(fragment, el, change.position);
      return added;
    }
    case 'move': {
      const target = find(doc, change.targetSelector);
      if (!target) return null;
      if (el !== target && !el.contains(target)) place(el, target, change.position);
      break;
    }
    case 'move_sibling':
      if (change.direction === 'up') el.previousElementSibling?.before(el);
      else el.nextElementSibling?.after(el);
      break;
  }
  return [];
}

interface Applied {
  el: HTMLElement;
  parent: Element | null;
  /** How many elements matched the selector before the change. */
  matches: number;
  /** What a text, HTML or attribute change replaced. */
  before: string | null;
  added: Node[];
  repeats: number;
}

/** Stops an endless tug-of-war with a theme script that keeps undoing a change. */
const MAX_REPEATS = 100;

/** Changes that depend on what is around the element, so they need the whole page. */
const NEEDS_WHOLE_PAGE: DomChangeAction[] = ['insert', 'move', 'move_sibling', 'delete', 'replace_html'];

/** Whether the browser is done reading this element, so that nothing more will be added inside it. */
function isParsed(doc: Document, el: Element): boolean {
  if (doc.readyState !== 'loading') return true;
  for (let node: Element | null = el; node; node = node.parentElement) if (node.nextSibling) return true;
  return false;
}

/**
 * Applies a variant's changes and keeps them applied. It can start while the
 * page is still loading, so visitors see as little of the original as possible. Themes redraw parts of the
 * page, for example the title and price when a shopper picks a size, and that
 * brings back the original. Call the returned function after the page changes.
 *
 * Text is only replaced again where the original text is back. Anything else,
 * such as the new size's price, is the store's own update and must stay.
 */
export function createChangeKeeper(doc: Document, changes: DomChange[]): () => void {
  const applied = new Map<DomChange, Applied>();
  let loading = doc.readyState === 'loading';

  function run(change: DomChange): void {
    const el = find(doc, change.selector);
    if (!el || !isParsed(doc, el)) return;
    const first = applied.get(change);
    const state = {
      el,
      parent: el.parentElement,
      matches: count(doc, change.selector),
      before: first ? first.before : replaces(el, change),
      repeats: first ? first.repeats + 1 : 0,
    };
    const added = apply(doc, change);
    if (added) applied.set(change, { ...state, added });
  }

  function refresh(): void {
    if (loading && doc.readyState !== 'loading') {
      loading = false;
      // More matching elements may have arrived since
      for (const [change, state] of applied) state.matches = count(doc, change.selector);
    }
    for (const change of changes) {
      // Later changes may count on this one, so they wait too
      if (loading && NEEDS_WHOLE_PAGE.includes(change.action)) return;
      const state = applied.get(change);
      if (!state || (state.repeats < MAX_REPEATS && wasUndone(doc, change, state))) run(change);
    }
  }

  refresh();
  return refresh;
}

function count(doc: Document, selector: string): number {
  try {
    return doc.querySelectorAll(selector).length;
  } catch {
    return 0;
  }
}

function replaces(el: HTMLElement, change: DomChange): string | null {
  if (change.action === 'modify_text' || change.action === 'replace_html') return el.innerHTML;
  if (change.action === 'set_attribute') return el.getAttribute(change.name);
  return null;
}

function wasUndone(doc: Document, change: DomChange, state: Applied): boolean {
  if (change.action === 'insert') return state.added.length > 0 && state.added.every((node) => !node.isConnected);

  // If the page has fewer or more matches than before, this could be a different
  // element, such as the next item after a deleted one. Leave that alone.
  const redrawn = !state.el.isConnected && count(doc, change.selector) === state.matches;
  const el = state.el.isConnected ? state.el : redrawn ? find(doc, change.selector) : null;
  if (!el) return false;

  switch (change.action) {
    case 'modify_text':
      return el.textContent !== change.value && replaces(el, change) === state.before;
    case 'replace_html':
      return redrawn && replaces(el, change) === state.before;
    case 'set_attribute':
      return el.getAttribute(change.name) !== change.value && replaces(el, change) === state.before;
    case 'restyle':
      return Object.keys(change.styles).every((prop) => !el.style.getPropertyValue(prop));
    case 'hide':
      return el.style.display !== 'none';
    case 'show':
      return el.style.display === 'none';
    case 'move_sibling':
      // Redrawn on its own it is still in its new place. Only undo with its surroundings.
      return redrawn && !state.parent?.isConnected;
    default:
      return redrawn;
  }
}
