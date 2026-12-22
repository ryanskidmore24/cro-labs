import { applyDomChange, type DomChange } from '@/lib/experiments/dom-changes';
import type { SectionBlock } from './types';

const NOT_SECTIONS = 'script, style, link, meta, noscript, template, base';

/**
 * List the page's sections as they stand after `changes`. The contents of
 * <main> are listed one by one, because themes put all their sections there.
 */
export function listSections(pageHtml: string, changes: DomChange[]): SectionBlock[] {
  // A parsed document is inert: its scripts don't run and its images don't load
  const doc = new DOMParser().parseFromString(pageHtml, 'text/html');
  for (const change of changes) applyDomChange(doc, change);

  const visible = (parent: Element) => Array.from(parent.children).filter((el) => !el.matches(NOT_SECTIONS));
  return visible(doc.body)
    .flatMap((el) => (el.tagName === 'MAIN' && visible(el).length > 0 ? visible(el) : [el]))
    .map((el, i) => ({
      label: labelFor(el, i),
      selector: selectorFor(el),
      isCustomComponent: el.hasAttribute('data-cro-component'),
    }));
}

function labelFor(el: Element, index: number): string {
  const component = el.getAttribute('data-cro-component');
  if (component) return component;
  const tag = el.tagName.toLowerCase();
  const name = el.id || el.getAttribute('role') || el.classList[0];
  if (tag !== 'div' && tag !== 'section') return name ? `${tag} · ${name}` : tag;
  return name || `Section ${index + 1}`;
}

function selectorFor(el: Element): string {
  const { ownerDocument: doc, parentElement: parent } = el;
  if (el.id) {
    const byId = `#${CSS.escape(el.id)}`;
    if (doc.querySelectorAll(byId).length === 1) return byId;
  }
  if (!parent || el === doc.body) return 'body';
  return `${selectorFor(parent)} > :nth-child(${Array.from(parent.children).indexOf(el) + 1})`;
}
