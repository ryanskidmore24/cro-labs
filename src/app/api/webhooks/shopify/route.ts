import { createHmac, timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { parseShopDomain } from '@/lib/integrations/shopify-domain';
import { saveOrder } from '@/lib/tracking/orders';

const date = z.string().transform((s, ctx) => {
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) return parsed;
  ctx.addIssue({ code: 'custom', message: 'Invalid date' });
  return z.NEVER;
});

const OrderSchema = z.object({
  // Not `id`: that is a number too large for JavaScript to hold exactly
  admin_graphql_api_id: z.string().regex(/^gid:\/\/shopify\/Order\/\d+$/),
  name: z.string().max(100),
  created_at: date,
  updated_at: date,
  cancelled_at: date.nullish(),
  test: z.boolean().nullish(),
  financial_status: z.string().max(50).nullish(),
  current_total_price: z.string().regex(/^-?\d+(\.\d+)?$/),
  currency: z.string().max(3),
  note_attributes: z.array(z.object({ name: z.string(), value: z.unknown() })).nullish(),
});

function isFromShopify(body: string, given: string | null, secret: string): boolean {
  const expected = createHmac('sha256', secret).update(body).digest();
  const actual = Buffer.from(given ?? '', 'base64');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** POST /api/webhooks/shopify — new and changed orders, and removal of the app. */
export async function POST(request: NextRequest) {
  const secret = process.env.SHOPIFY_API_SECRET;
  if (!secret) return NextResponse.json({ error: 'Shopify is not configured' }, { status: 500 });

  const body = await request.text();
  if (!isFromShopify(body, request.headers.get('x-shopify-hmac-sha256'), secret)) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
  }

  const shop = parseShopDomain(request.headers.get('x-shopify-shop-domain'));
  const topic = request.headers.get('x-shopify-topic');
  if (!shop) return NextResponse.json({ error: 'Unknown store' }, { status: 400 });
  const connected = { type: 'SHOPIFY' as const, metadata: { path: ['shop'], equals: shop } };

  if (topic === 'app/uninstalled') {
    // An old notice that arrives after the store was connected again must not disconnect it
    const sentAt = new Date(request.headers.get('x-shopify-triggered-at') ?? Date.now());
    await prisma.integration.deleteMany({ where: { ...connected, updatedAt: { lt: sentAt } } });
    return NextResponse.json({ ok: true });
  }
  if (topic !== 'orders/create' && topic !== 'orders/updated') return NextResponse.json({ ok: true });

  let json: unknown = null;
  try {
    json = JSON.parse(body);
  } catch {
    // reported below
  }
  const parsed = OrderSchema.safeParse(json);
  if (!parsed.success) {
    console.error('Shopify sent an order in an unexpected form:', parsed.error.issues.map((i) => i.path.join('.')).join(', '));
    return NextResponse.json({ error: 'Unexpected order format' }, { status: 422 });
  }

  const o = parsed.data;
  const accounts = await prisma.integration.findMany({ where: { ...connected, enabled: true }, select: { organizationId: true } });
  for (const { organizationId } of accounts) {
    // If this fails, the error makes Shopify send the order again
    await saveOrder(organizationId, shop, {
      shopifyId: o.admin_graphql_api_id.split('/').pop()!,
      name: o.name,
      placedAt: o.created_at,
      updatedAt: o.updated_at,
      total: o.current_total_price,
      currency: o.currency,
      financialStatus: o.financial_status ?? null,
      cancelledAt: o.cancelled_at ?? null,
      test: o.test ?? false,
      attributes: (o.note_attributes ?? []).map((a) => ({ key: a.name, value: String(a.value ?? '') })),
    });
  }
  return NextResponse.json({ ok: true });
}
