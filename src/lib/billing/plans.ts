import type { OrgPlan } from '@prisma/client';

/**
 * The one definition of prices and limits. The pricing page, the billing page
 * and the server-side limit checks all read it. `null` means no limit.
 *
 * Changing a price here does not change what Stripe charges. Keep the prices
 * behind STRIPE_*_PRICE_ID in step.
 */
export interface Plan {
  name: string;
  price: number | null;
  description: string;
  activeTests: number | null;
  seats: number | null;
  /** Different visitors recorded in one calendar month (src/lib/billing/visitors.ts). */
  monthlyVisitors: number | null;
  /** Everything that calls an AI model, because each call costs money. */
  ai: boolean;
  features: string[];
}

export const PLANS: Record<OrgPlan, Plan> = {
  FREE: {
    name: 'Free',
    price: 0,
    description: 'Perfect for getting started',
    activeTests: 1,
    seats: 1,
    monthlyVisitors: 5_000,
    ai: false,
    features: ['1 active test', '1 team seat', 'Visual test builder', 'Bayesian results'],
  },
  PRO: {
    name: 'Pro',
    price: 79,
    description: 'For growing ecommerce stores',
    activeTests: 10,
    seats: 3,
    monthlyVisitors: 100_000,
    ai: true,
    features: ['10 active tests', '3 team seats', 'AI test ideas and analysis', 'GA4, Search Console and Clarity connections'],
  },
  TEAM: {
    name: 'Team',
    price: 199,
    description: 'For serious CRO teams',
    activeTests: null,
    seats: 10,
    monthlyVisitors: 500_000,
    ai: true,
    features: ['Everything in Pro', 'Unlimited active tests', '10 team seats'],
  },
  ENTERPRISE: {
    name: 'Enterprise',
    price: null,
    description: 'For large organizations',
    activeTests: null,
    seats: null,
    monthlyVisitors: null,
    ai: true,
    features: ['Everything in Team', 'Unlimited team seats'],
  },
};

/** Plans anyone can sign up for. Enterprise needs a contact address, so pages add it only when one is set. */
export const SELF_SERVE_PLANS = ['FREE', 'PRO', 'TEAM'] as const;
