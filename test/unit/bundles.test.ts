import { readFileSync } from 'node:fs';
import { buildSync } from 'esbuild';
import { expect, it } from 'vitest';

// The server checks each event against the variant it would have assigned. If the
// snippet stores run was built from older code, the two disagree and events are dropped.
it.each([
  ['snippets/cro-snippet.ts', 'public/snippet.js'],
  ['snippets/editor-frame.ts', 'public/editor-frame.js'],
])('%s is built into %s (if not, run: npm run snippet:build)', (source, built) => {
  const { outputFiles } = buildSync({ entryPoints: [source], bundle: true, minify: true, format: 'iife', target: 'es2020', write: false });
  expect(readFileSync(built, 'utf8') === outputFiles[0].text).toBe(true);
});
