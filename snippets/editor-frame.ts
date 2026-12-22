/**
 * Runs inside the builder's preview of the store page. Applies changes with the
 * same code as the storefront snippet and, in edit mode, lets the person click
 * an element to select it.
 *
 * Built to public/editor-frame.js with `npm run snippet:build`.
 */
import { applyDomChange, type DomChange } from '../src/lib/experiments/dom-changes';

const script = document.currentScript as HTMLScriptElement | null;
const editing = script?.dataset.mode !== 'preview';

const initial = document.getElementById('cro-initial-changes')?.textContent;
if (initial) {
  for (const change of JSON.parse(initial) as DomChange[]) applyDomChange(document, change);
}

if (editing) {
  const OUTLINE_HOVER = '2px solid #3b82f6';
  const OUTLINE_SELECTED = '2px solid #2563eb';
  let hovered: HTMLElement | null = null;
  let selected: HTMLElement | null = null;

  const isRoot = (el: Element) => el === document.body || el === document.documentElement;

  const getSelector = (start: Element): string => {
    const parts: string[] = [];
    for (let el: Element | null = start; el; el = el.parentElement) {
      if (el.id && document.querySelectorAll('#' + CSS.escape(el.id)).length === 1) {
        parts.unshift('#' + CSS.escape(el.id));
        break;
      }
      const { tagName, parentElement } = el;
      let part = tagName.toLowerCase();
      if (typeof el.className === 'string') {
        part += el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((c) => '.' + CSS.escape(c)).join('');
      }
      const siblings = parentElement ? Array.from(parentElement.children).filter((c) => c.tagName === tagName) : [];
      if (siblings.length > 1) part += `:nth-of-type(${siblings.indexOf(el) + 1})`;
      parts.unshift(part);
    }
    return parts.join(' > ');
  };

  const STYLE_KEYS = [
    'fontSize', 'fontWeight', 'color', 'backgroundColor', 'padding', 'margin', 'borderRadius', 'border', 'boxShadow',
    'opacity', 'display', 'flexDirection', 'justifyContent', 'alignItems', 'gap', 'width', 'height', 'maxWidth',
    'position', 'zIndex',
  ] as const;

  const select = (el: HTMLElement) => {
    if (selected) selected.style.outline = '';
    if (hovered) hovered.style.outline = '';
    selected = el;
    const computed = getComputedStyle(el);
    window.parent.postMessage(
      {
        type: 'element-selected',
        selector: getSelector(el),
        tagName: el.tagName,
        textContent: (el.textContent || '').trim(),
        hasChildElements: el.childElementCount > 0,
        styles: Object.fromEntries(STYLE_KEYS.map((k) => [k, computed[k] || ''])),
        attributes: Object.fromEntries(Array.from(el.attributes, (a) => [a.name, a.value])),
      },
      '*', // the frame is sandboxed, so it can't know the parent's address
    );
    el.style.outline = OUTLINE_SELECTED;
  };

  document.addEventListener(
    'mouseover',
    (e) => {
      const el = e.target as HTMLElement;
      if (isRoot(el)) return;
      if (hovered && hovered !== selected) hovered.style.outline = '';
      hovered = el;
      if (el !== selected) el.style.outline = OUTLINE_HOVER;
    },
    true,
  );
  document.addEventListener('mouseout', () => {
    if (hovered && hovered !== selected) hovered.style.outline = '';
  }, true);

  document.addEventListener(
    'click',
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!isRoot(e.target as Element)) select(e.target as HTMLElement);
    },
    true,
  );
  document.addEventListener('submit', (e) => e.preventDefault(), true);

  window.addEventListener('message', (e) => {
    if (e.source !== window.parent || e.data?.type !== 'apply-change') return;
    applyDomChange(document, e.data.change);
    // The change may have moved, altered or removed the selected element
    if (selected?.isConnected) select(selected);
    else if (selected) {
      selected = null;
      window.parent.postMessage({ type: 'selection-cleared' }, '*');
    }
  });

  window.parent.postMessage({ type: 'ready' }, '*');
}
