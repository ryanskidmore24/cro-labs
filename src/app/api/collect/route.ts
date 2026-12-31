import { NextRequest, NextResponse } from 'next/server';
import type { OrgPlan, Prisma } from '@prisma/client';
import { z } from 'zod';
import { admitVisitor } from '@/lib/billing/visitors';
import { prisma } from '@/lib/prisma';
import { isOutsideUS } from '@/lib/net/region';
import { rateLimiter } from '@/lib/net/rate-limit';
import { attribute } from '@/lib/tracking/attribution';
import { LANDING_PARAMS, safePath } from '@/lib/tracking/landing';
import { linkPurchase, purchaseKey, savePixelOrder, TRACKING_ID } from '@/lib/tracking/orders';

const trackingId = z.string().regex(TRACKING_ID);
const text = z.string().max(500);

/** More than this for one order is a mistake or a fake. */
const MAX_ORDER = 100_000;

/** Every kind of event may only carry the details listed for it, so nothing a shopper typed can slip in. */
const DETAILS = {
  PAGE_VIEW: z.object({}),
  SCROLL: z.object({ depth: z.number().int().min(1).max(100) }),
  PRODUCT_VIEW: z.object({ product: text }),
  VARIANT_SELECT: z.object({ product: text, variantId: text }),
  ADD_TO_CART: z.object({ product: text.optional(), variantId: text.optional(), quantity: z.number().int().positive().max(100_000).optional() }),
  CHECKOUT_START: z.object({}),
  PURCHASE: z.object({
    orderId: z.string().regex(/^\d{1,30}$/),
    // Sent by the current pixel. Older copies only name the order.
    total: z.number().min(0).max(MAX_ORDER).optional(),
    currency: z.string().regex(/^[A-Z]{3}$/).optional(),
    test: z.boolean().optional(),
  }),
} as const;

const EventSchema = z
  .object({
    key: z.string().min(1).max(120),
    type: z.enum(Object.keys(DETAILS) as [keyof typeof DETAILS, ...Array<keyof typeof DETAILS>]),
    path: text.nullish(),
    data: z.unknown().optional(),
    /** Milliseconds since it happened. Visitors' clocks are often wrong, so they never send a time. */
    age: z.number().min(0).max(86_400_000),
  })
  .transform((event, ctx) => {
    const data = DETAILS[event.type].safeParse(event.data ?? {});
    if (data.success) return { ...event, data: data.data };
    ctx.addIssue({ code: 'custom', message: `Invalid details for ${event.type}` });
    return z.NEVER;
  });

const BatchSchema = z.object({
  key: z.string().min(1).max(128),
  visitorId: trackingId,
  session: z.object({
    id: trackingId,
    device: z.enum(['mobile', 'tablet', 'desktop']),
    age: z.number().min(0).max(7 * 86_400_000),
    landing: z.object({
      path: text,
      referrer: z.string().max(800).nullable(),
      params: z.partialRecord(z.enum(LANDING_PARAMS), text),
    }),
  }),
  events: z.array(EventSchema).min(1).max(50),
});

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};
const reply = (status: number, body: object) => NextResponse.json(body, { status, headers: CORS });

const withinLimit = rateLimiter(60, 10_000);
const BOTS = /bot\b|crawl|spider|slurp|headless|lighthouse|pingdom|facebookexternalhit/i;

/**
 * POST /api/collect
 *
 * Receives what visitors in the US who allowed analytics do on a store, from the script
 * and from the checkout pixel. Open to anyone who has a store's public key, so
 * amounts from the pixel are checked, and used only while Shopify itself is not connected.
 */
export async function POST(request: NextRequest) {
  if (isOutsideUS(request.headers)) return reply(200, { received: 0 });

  const raw = await request.text();
  if (raw.length > 100_000) return reply(413, { error: 'Too large' });

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return reply(400, { error: 'Invalid JSON body' });
  }
  const parsed = BatchSchema.safeParse(body);
  if (!parsed.success) return reply(400, { error: 'Validation failed', details: parsed.error.issues });
  if (BOTS.test(request.headers.get('user-agent') ?? '')) return reply(200, { received: 0 });

  const { key, visitorId, session, events } = parsed.data;
  if (!withinLimit(`${key}:${visitorId}`)) return reply(429, { error: 'Rate limit exceeded' });

  try {
    const org = await prisma.organization.findUnique({ where: { publicKey: key }, select: { id: true, plan: true } });
    if (!org) return reply(200, { received: 0 }); // same answer as success: don't reveal which keys exist
    const organizationId = org.id;
    const now = Date.now();

    if (!(await touchSession(org, visitorId, session, now))) return reply(200, { received: 0 });

    const { count } = await prisma.trackedEvent.createMany({
      data: events.map((event) => ({
        organizationId,
        sessionId: session.id,
        visitorId,
        // Built here for purchases, so a sender can't occupy another order's key by accident
        key: 'orderId' in event.data ? purchaseKey(event.data.orderId) : `${session.id}:${event.key}`,
        type: event.type,
        path: event.path ? safePath(event.path) : null,
        // A sale's amount belongs to the order, which is the one place it is kept
        data: ('orderId' in event.data ? { orderId: event.data.orderId } : event.data) as Prisma.InputJsonObject,
        occurredAt: new Date(now - event.age),
      })),
      skipDuplicates: true,
    });
    for (const { data, age } of events) {
      if (!('orderId' in data)) continue;
      const { orderId, total, currency, test = false } = data;
      if (total !== undefined && currency) {
        await savePixelOrder(organizationId, { orderId, total, currency, test, placedAt: new Date(now - age) });
      }
      await linkPurchase(organizationId, orderId);
    }
    return reply(200, { received: count });
  } catch (err) {
    console.error('[collect] Could not save:', err);
    return reply(500, { error: 'Failed to record events' });
  }
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: { ...CORS, 'Access-Control-Max-Age': '86400' } });
}

/**
 * Creates the visitor and session if they are new. Returns false if the session belongs
 * to another visitor, or if the plan has no room for another visitor this month.
 */
async function touchSession(
  { id: organizationId, plan }: { id: string; plan: OrgPlan },
  visitorId: string,
  session: z.infer<typeof BatchSchema>['session'],
  now: number,
): Promise<boolean> {
  const { count } = await prisma.session.updateMany({
    where: { organizationId, id: session.id, visitorId },
    data: { lastSeenAt: new Date(now) },
  });
  if (count > 0) return true;
  if (!(await admitVisitor(organizationId, plan, visitorId, new Date(now)))) return false;

  const { count: added } = await prisma.visitor.createMany({ data: { organizationId, id: visitorId }, skipDuplicates: true });
  const { landing } = session;
  await prisma.session.createMany({
    data: {
      organizationId,
      id: session.id,
      visitorId,
      startedAt: new Date(now - session.age),
      lastSeenAt: new Date(now),
      newVisitor: added > 0,
      device: session.device,
      landingPath: safePath(landing.path),
      referrer: landing.referrer,
      ...attribute({ ...landing, params: landing.params as Record<string, string> }),
    },
    skipDuplicates: true,
  });
  return (await prisma.session.count({ where: { organizationId, id: session.id, visitorId } })) > 0;
}
