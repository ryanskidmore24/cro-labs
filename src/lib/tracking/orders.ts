import { prisma } from '@/lib/prisma';

/** Hidden cart attributes. Shopify copies them to the order; the `__` keeps them from the theme and the shopper. */
export const CART_ATTRIBUTES = { visitor: '__cp_visitor', session: '__cp_session', ad: '__cp_ad' } as const;

export interface ShopifyOrder {
  shopifyId: string;
  name: string;
  placedAt: Date;
  updatedAt: Date;
  total: string;
  currency: string;
  financialStatus: string | null;
  cancelledAt: Date | null;
  test: boolean;
  attributes: Array<{ key: string; value: string | null }>;
}

/** The IDs the script put in the cart. Shoppers can edit a cart, so anything of another shape is ignored. */
function readTags(attributes: ShopifyOrder['attributes']) {
  const read = (key: string, shape: RegExp) => {
    const value = attributes.find((a) => a.key === key)?.value ?? '';
    return shape.test(value) ? value : null;
  };
  const visitorId = read(CART_ATTRIBUTES.visitor, TRACKING_ID);
  return {
    visitorId,
    sessionId: visitorId && read(CART_ATTRIBUTES.session, TRACKING_ID),
    adId: read(CART_ATTRIBUTES.ad, /^\d{1,30}$/),
  };
}

export const TRACKING_ID = /^[A-Za-z0-9-]{8,64}$/;

/** Creates or updates an order. Safe to repeat, and an older update never replaces a newer one. */
export async function saveOrder(organizationId: string, shop: string, order: ShopifyOrder): Promise<void> {
  let tags = readTags(order.attributes);
  if (!tags.sessionId) {
    // "Buy it now" skips the cart, so there the checkout pixel is what links the order to its session.
    const purchase = await prisma.trackedEvent.findUnique({
      where: { organizationId_key: { organizationId, key: purchaseKey(order.shopifyId) } },
      select: { visitorId: true, sessionId: true, session: { select: { adId: true } } },
    });
    if (purchase) tags = { visitorId: purchase.visitorId, sessionId: purchase.sessionId, adId: purchase.session.adId };
  }

  await prisma.$executeRaw`
    INSERT INTO orders (id, organization_id, shop, shopify_id, name, placed_at, shopify_updated_at, total, currency,
      financial_status, cancelled_at, test, visitor_id, session_id, ad_id, saved_at)
    VALUES (gen_random_uuid(), ${organizationId}::uuid, ${shop}, ${order.shopifyId}, ${order.name}, ${order.placedAt},
      ${order.updatedAt}, ${order.total}::decimal, ${order.currency}, ${order.financialStatus}, ${order.cancelledAt},
      ${order.test}, ${tags.visitorId}, ${tags.sessionId}, ${tags.adId}, now())
    ON CONFLICT (organization_id, shopify_id) DO UPDATE SET
      name = EXCLUDED.name, shopify_updated_at = EXCLUDED.shopify_updated_at, total = EXCLUDED.total,
      currency = EXCLUDED.currency, financial_status = EXCLUDED.financial_status, cancelled_at = EXCLUDED.cancelled_at,
      visitor_id = COALESCE(orders.visitor_id, EXCLUDED.visitor_id),
      session_id = COALESCE(orders.session_id, EXCLUDED.session_id),
      ad_id = COALESCE(orders.ad_id, EXCLUDED.ad_id)
    WHERE orders.shopify_updated_at <= EXCLUDED.shopify_updated_at
  `;
}

export const purchaseKey = (shopifyOrderId: string) => `purchase:${shopifyOrderId}`;

/** For a purchase the pixel reported after the order itself had arrived. */
export async function linkPurchase(organizationId: string, shopifyId: string): Promise<void> {
  const purchase = await prisma.trackedEvent.findUnique({
    where: { organizationId_key: { organizationId, key: purchaseKey(shopifyId) } },
    select: { visitorId: true, sessionId: true, session: { select: { adId: true } } },
  });
  if (!purchase) return;
  await prisma.order.updateMany({
    where: { organizationId, shopifyId, sessionId: null },
    data: { visitorId: purchase.visitorId, sessionId: purchase.sessionId, adId: purchase.session.adId },
  });
}
