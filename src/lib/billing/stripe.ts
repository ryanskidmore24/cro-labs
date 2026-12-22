import Stripe from 'stripe';
import type { OrgPlan } from '@prisma/client';

function createStripeClient(): Stripe {
  return new Stripe(process.env.STRIPE_SECRET_KEY ?? 'sk_placeholder', {
    apiVersion: '2026-05-27.dahlia',
  });
}

export const stripe: Stripe = new Proxy({} as Stripe, {
  get(_target, prop) {
    return createStripeClient()[prop as keyof Stripe];
  },
});

export function stripePriceId(plan: OrgPlan): string | undefined {
  switch (plan) {
    case 'PRO':
      return process.env.STRIPE_PRO_PRICE_ID;
    case 'TEAM':
      return process.env.STRIPE_TEAM_PRICE_ID;
    case 'ENTERPRISE':
      return process.env.STRIPE_ENTERPRISE_PRICE_ID;
    case 'FREE':
      return undefined;
  }
}

/** The plan a subscription pays for. Read from its price, because the billing portal can change that later. */
export function planOf(sub: Stripe.Subscription): OrgPlan | null {
  const priceIds = sub.items.data.map((item) => item.price.id);
  return (['ENTERPRISE', 'TEAM', 'PRO'] as const).find((plan) => priceIds.includes(stripePriceId(plan) ?? '')) ?? null;
}

/** Stripe keeps the billing period on the subscription's items, not on the subscription itself. */
export function currentPeriodEnd(sub: Stripe.Subscription): Date | null {
  const ends = sub.items.data.map((item) => item.current_period_end);
  return ends.length > 0 ? new Date(Math.min(...ends) * 1000) : null;
}
