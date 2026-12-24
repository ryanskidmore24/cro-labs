import { z } from 'zod';
import type { DomChange } from './dom-changes';

const id = z.string().max(64).optional();
const selector = z.string().trim().min(1).max(2000);
const html = z.string().max(100_000);
const text = z.string().max(20_000);
const position = z.enum(['before', 'after', 'prepend', 'append']);
const base = { id, selector };

export const DomChangeSchema: z.ZodType<DomChange> = z.discriminatedUnion('action', [
  z.object({ ...base, action: z.literal('modify_text'), value: text }).strict(),
  z.object({ ...base, action: z.literal('replace_html'), html }).strict(),
  z
    .object({
      ...base,
      action: z.literal('set_attribute'),
      name: z.string().regex(/^[a-zA-Z_][\w.:-]{0,99}$/, 'Not a valid attribute name'),
      value: text,
    })
    .strict(),
  z
    .object({
      ...base,
      action: z.literal('restyle'),
      styles: z.record(z.string().regex(/^-{0,2}[a-z][a-z0-9-]*$/i, 'Not a valid CSS property'), z.string().max(2000)),
    })
    .strict(),
  z.object({ ...base, action: z.literal('add_class'), value: text }).strict(),
  z.object({ ...base, action: z.literal('remove_class'), value: text }).strict(),
  z.object({ ...base, action: z.literal('hide') }).strict(),
  z.object({ ...base, action: z.literal('show') }).strict(),
  z.object({ ...base, action: z.literal('delete') }).strict(),
  z.object({ ...base, action: z.literal('insert'), html, position }).strict(),
  z.object({ ...base, action: z.literal('move'), targetSelector: selector, position }).strict(),
  z.object({ ...base, action: z.literal('move_sibling'), direction: z.enum(['up', 'down']) }).strict(),
]);

export const DomChangesSchema = z.array(DomChangeSchema).max(500);
