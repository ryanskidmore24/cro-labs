import { beforeEach, describe, expect, it, vi } from 'vitest';
import type Stripe from 'stripe';
import { currentPeriodEnd, planOf } from '@/lib/billing/stripe';

const subscription = (price: string) =>
  ({ metadata: { plan: 'PRO' }, items: { data: [{ price: { id: price }, current_period_end: 1_800_000_000 }] } }) as unknown as Stripe.Subscription;

beforeEach(() => {
  vi.stubEnv('STRIPE_PRO_PRICE_ID', 'price_pro');
  vi.stubEnv('STRIPE_TEAM_PRICE_ID', 'price_team');
});

describe('subscriptions', () => {
  it('follow the price paid, which the billing portal can change after checkout', () => {
    expect(planOf(subscription('price_team'))).toBe('TEAM');
    expect(planOf(subscription('price_pro'))).toBe('PRO');
    expect(planOf(subscription('price_other'))).toBeNull();
  });

  it('read the period end from the subscription item', () => {
    expect(currentPeriodEnd(subscription('price_pro'))).toEqual(new Date(1_800_000_000_000));
  });
});
