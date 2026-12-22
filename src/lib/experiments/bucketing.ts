/**
 * Decides which variant a visitor sees. The storefront snippet uses it to
 * assign visitors, and the events endpoint repeats it to reject events that
 * claim a variant the visitor would never have been given.
 *
 * This file is bundled into the storefront snippet, so keep it free of imports.
 */

/** FNV-1a 32-bit hash with a final mix, so that every bit of the result is well spread. */
export function hash32(str: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  return (hash ^ (hash >>> 16)) >>> 0;
}

export interface BucketedTest<V extends { id: string; weight: number }> {
  id: string;
  trafficPercent: number;
  variants: V[];
}

/** The visitor's variant, or null if they are outside the test's traffic share. */
export function assignVariant<V extends { id: string; weight: number }>(
  visitorId: string,
  test: BucketedTest<V>,
): V | null {
  // Two separate hashes: with one, who gets in would influence which variant they see.
  if (hash32(`traffic:${test.id}:${visitorId}`) % 100 >= test.trafficPercent) return null;

  // The database returns variants in no fixed order. Without sorting, a visitor
  // could switch variants between page loads.
  const variants = [...test.variants].sort((a, b) => (a.id < b.id ? -1 : 1));
  const totalWeight = variants.reduce((sum, v) => sum + v.weight, 0);
  if (totalWeight <= 0) return null;

  let remaining = hash32(`variant:${test.id}:${visitorId}`) % totalWeight;
  for (const variant of variants) {
    remaining -= variant.weight;
    if (remaining < 0) return variant;
  }
  return null;
}
