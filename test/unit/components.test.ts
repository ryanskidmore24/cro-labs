import { expect, it } from 'vitest';
import { componentsFor } from '@/components/builder/ComponentLibrary';

it('offers mobile and desktop components only for tests on that device', () => {
  const special = (device: Parameters<typeof componentsFor>[0]) =>
    componentsFor(device).filter((c) => c.device !== 'ALL').map((c) => c.id);
  expect(special('MOBILE')).toEqual(['sticky-cta']);
  expect(special('DESKTOP')).toEqual(['exit-intent']);
  expect(special('ALL')).toEqual([]);
  expect(special('TABLET')).toEqual([]);
  expect(componentsFor('ALL').length).toBeGreaterThan(0);
});
