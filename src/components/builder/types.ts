// ============================================================
// Visual Builder — shared types
// ============================================================

import type { DeviceTarget } from '@prisma/client';
import type { DomChange } from '@/lib/experiments/dom-changes';

export type { DomChange };

/** Every change made in the builder gets an id, so undo can tell changes apart. */
export type BuilderChange = DomChange & { id: string };

// ---- Editor chrome --------------------------------------------------

export type EditorMode = 'live' | 'canvas';

export type DevicePreview = 'mobile' | 'tablet' | 'desktop';

export const DEVICE_WIDTHS: Record<DevicePreview, number> = {
  mobile: 375,
  tablet: 768,
  desktop: 1440,
};

// ---- Element selection ----------------------------------------------

export interface ElementSelection {
  /** The unique CSS selector generated for this element. */
  selector: string;
  /** Tag name, e.g. "DIV", "IMG". */
  tagName: string;
  /** Current inner text. */
  textContent?: string;
  /** Editing the text of an element with child elements would delete them. */
  hasChildElements: boolean;
  /** Current computed / inline styles the panel cares about. */
  styles: Record<string, string>;
  /** Current HTML attributes. */
  attributes: Record<string, string>;
}

// ---- Canvas section blocks ------------------------------------------

export interface SectionBlock {
  /** Human-readable label, e.g. "Header", "Section .hero". */
  label: string;
  /** Finds this section on the page with all changes so far applied. */
  selector: string;
  /** Whether this was inserted from the component library. */
  isCustomComponent: boolean;
}

// ---- Component library ----------------------------------------------

export type ComponentCategory =
  | 'conversion'
  | 'trust'
  | 'urgency'
  | 'navigation'
  | 'content'
  | 'social-proof';

export interface ComponentProp {
  name: string;
  label: string;
  type: 'text' | 'color' | 'select' | 'boolean' | 'datetime';
  defaultValue: string | number | boolean;
  options?: string[]; // for select type
  /** An example, shown while the field is empty. It is never used as the value. */
  placeholder?: string;
  required?: boolean;
  help?: string;
}

export type PropValues = Record<string, string | number | boolean>;

export interface ComponentTemplate {
  id: string;
  name: string;
  description: string;
  category: ComponentCategory;
  /** The only device it makes sense on, or ALL for something that fits the whole site. */
  device: Extract<DeviceTarget, 'ALL' | 'MOBILE' | 'DESKTOP'>;
  placement: 'page-start' | 'page-end' | 'selection';
  /** Why values can't be used, for more than an empty field. */
  check?: (props: PropValues) => string | null;
  /** The HTML for values that are already escaped. Call it through renderComponent. */
  buildHTML: (props: PropValues) => string;
  /** Schema of configurable props. */
  configurableProps: ComponentProp[];
}

