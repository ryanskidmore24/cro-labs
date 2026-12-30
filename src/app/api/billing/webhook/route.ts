import { NextRequest, NextResponse } from 'next/server';
import { OrgPlan } from '@prisma/client';
import { currentPeriodEnd, planOf, stripe } from '@/lib/billing/stripe';
import { prisma } from '@/lib/prisma';
import type Stripe from 'stripe';

function parsePlan(value: string | undefined): OrgPlan | null {
  return value && value in OrgPlan ? (value as OrgPlan) : null;
}

export async function POST(req: NextRequest) {
  const body = await req.text();
  const sig = req.headers.get('stripe-signature') ?? '';
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET ?? '';

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(body, sig, webhookSecret);
  } catch (err) {
    console.error('Webhook signature verification failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Invalid signature' }, { status: 400 });
  }

  try {
    // updateMany: Stripe also reports on accounts that were deleted, and an error would make it try again for days
    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object as Stripe.Checkout.Session;
        const orgId = session.metadata?.orgId;
        const plan = parsePlan(session.metadata?.plan);
        if (orgId && plan && session.subscription) {
          const sub = await stripe.subscriptions.retrieve(session.subscription as string);
          await prisma.organization.updateMany({
            where: { id: orgId },
            data: {
              plan,
              stripeSubscriptionId: sub.id,
              subscriptionStatus: sub.status,
              subscriptionPeriodEnd: currentPeriodEnd(sub),
            },
          });
        }
        break;
      }

      case 'customer.subscription.updated':
      case 'customer.subscription.deleted': {
        const sub = event.data.object as Stripe.Subscription;
        const orgId = sub.metadata?.orgId;
        if (orgId) {
          const isActive = sub.status === 'active' || sub.status === 'trialing';
          await prisma.organization.updateMany({
            where: { id: orgId },
            data: {
              subscriptionStatus: sub.status,
              subscriptionPeriodEnd: currentPeriodEnd(sub),
              plan: isActive ? (planOf(sub) ?? parsePlan(sub.metadata?.plan) ?? 'FREE') : 'FREE',
            },
          });
        }
        break;
      }
    }
  } catch (err) {
    console.error('Webhook handler error:', err);
    return NextResponse.json({ error: 'Webhook handler failed' }, { status: 500 });
  }

  return NextResponse.json({ received: true });
}
