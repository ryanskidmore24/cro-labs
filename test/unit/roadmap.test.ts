import { describe, expect, it } from 'vitest';
import { liftWithin, priority, shareWonBack, STARTING_SHARE, timing, visitorsPerVersion, weeksNeeded } from '@/lib/roadmap/estimate';
import { sectionsOf } from '@/lib/roadmap/ideas';
import { kindOf } from '@/lib/roadmap/opportunities';

describe('test length', () => {
  it('needs about 80,000 visitors per version for +10% on a 2% conversion rate', () => {
    expect(visitorsPerVersion(0.02, 0.1)).toBeGreaterThan(79_000);
    expect(visitorsPerVersion(0.02, 0.1)).toBeLessThan(82_000);
  });

  it('rounds up to whole weeks and gives none where nothing can be estimated', () => {
    expect(weeksNeeded(0.02, 0.1, 40_000)).toBe(5);
    expect(weeksNeeded(0.02, 1, 1e9)).toBe(1);
    expect(weeksNeeded(0, 0.1, 1000)).toBeNull();
    expect(weeksNeeded(0.02, 0, 1000)).toBeNull();
    expect(weeksNeeded(0.02, 0.1, 0)).toBeNull();
    expect(visitorsPerVersion(0.6, 1)).toBeNull();
  });

  it('finds the smallest lift that fits, consistent with the length', () => {
    const lift = liftWithin(6, 0.02, 10_000)!;
    expect(weeksNeeded(0.02, lift, 10_000)).toBe(6);
    expect(weeksNeeded(0.02, lift * 0.95, 10_000)).toBe(7);
    expect(liftWithin(6, 0.02, 1)).toBeGreaterThan(10); // far more than any change can do
  });

  it('says what to do when a test would take longer than six weeks', () => {
    const base = { rate: 0.02, share: 0.33, evidence: 1 };
    expect(timing({ ...base, gapLift: 0.5, visitorsPerWeek: 20_000 }).advice).toBeNull();
    expect(timing({ ...base, gapLift: 0.5, visitorsPerWeek: 5000 }).advice).toMatch(/bolder change/);
    expect(timing({ ...base, gapLift: 0.1, visitorsPerWeek: 500 }).advice).toMatch(/all similar pages/);
    expect(timing({ ...base, gapLift: 0.1, visitorsPerWeek: 500, evidence: 2 }).advice).toMatch(/directly/);
    expect(timing({ ...base, gapLift: 0, visitorsPerWeek: 500 })).toMatchObject({ weeks: null, advice: expect.stringMatching(/Too few orders/) });
  });
});

describe('ranking', () => {
  it('follows revenue × (0.5 + evidence ÷ 6) ÷ effort', () => {
    expect(priority(6000, 3, 'LOW')).toBe(6000);
    expect(priority(6000, 0, 'LOW')).toBe(3000);
    expect(priority(6000, 3, 'HIGH')).toBe(2000);
  });
});

describe('learning from finished tests', () => {
  it('starts cautious and moves towards what tests show', () => {
    expect(shareWonBack([])).toEqual({ share: STARTING_SHARE, tests: 0 });
    const won = { gapLift: 0.2, lift: 0.2, conversions: 1000 };
    const one = shareWonBack([won]).share;
    expect(one).toBeGreaterThan(STARTING_SHARE);
    expect(shareWonBack(Array(20).fill(won)).share).toBeGreaterThan(0.8);
    expect(shareWonBack([{ ...won, conversions: 5 }]).share).toBeLessThan(one);
    expect(shareWonBack(Array(50).fill({ ...won, lift: -0.2 })).share).toBe(0.05);
    expect(shareWonBack([{ ...won, gapLift: 0 }]).tests).toBe(0);
  });
});

describe('reading a page', () => {
  it('names the theme sections without their generated ids', () => {
    const html = `<div id="shopify-section-sections--12__header" class="shopify-section"><p>Menu</p></div>
      <section id="shopify-section-template--5678__image_banner_aB3dE9" class="shopify-section"><script>x</script><h2>Boards</h2> jo@shop.example</section>
      <div id="shopify-section-template--5678__main"></div><div id="shopify-section-social">Follow</div>
      <div id="shopify-section-template--5678__rich_text_abcdef"></div>`;
    expect(sectionsOf(html)).toEqual([
      { name: 'header', text: 'Menu' }, { name: 'image_banner', text: 'Boards [email]' }, { name: 'main', text: '' }, { name: 'social', text: 'Follow' }, { name: 'rich_text_abcdef', text: '' },
    ]);
    expect(sectionsOf('<div id="shopify-section">')).toEqual([]);
  });

  it('groups pages by template, whatever the market or collection', () => {
    expect(['/', '/en-gb', '/products/a', '/de/products/a', '/collections/x/products/a', '/collections/x', '/pages/about'].map(kindOf))
      .toEqual(['home', 'home', 'products', 'products', 'products', 'collections', 'pages']);
  });
});
