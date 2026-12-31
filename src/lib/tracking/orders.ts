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
      shop = EXCLUDED.shop, test = EXCLUDED.test, placed_at = EXCLUDED.placed_at, name = EXCLUDED.name, shopify_updated_at = EXCLUDED.shopify_updated_at, total = EXCLUDED.total,
      currency = EXCLUDED.currency, financial_status = EXCLUDED.financial_status, cancelled_at = EXCLUDED.cancelled_at,
      visitor_id = COALESCE(orders.visitor_id, EXCLUDED.visitor_id),
      session_id = COALESCE(orders.session_id, EXCLUDED.session_id),
      ad_id = COALESCE(orders.ad_id, EXCLUDED.ad_id)
    WHERE orders.shopify_updated_at <= EXCLUDED.shopify_updated_at
  `;
}

export const purchaseKey = (shopifyOrderId: string) => `purchase:${shopifyOrderId}`;

/** Stands in for the shop's address on orders that only the checkout pixel reported. */
const FROM_PIXEL = 'checkout-pixel';
const MAX_ORDERS_PER_SESSION = 10;

/**
 * Saves a sale as the checkout pixel reported it, for stores that have not connected
 * Shopify. Repeats change nothing. Its age is set to the beginning of time, so that
 * Shopify's own version replaces it if the store connects later.
 */
export async function savePixelOrder(
  organizationId: string,
  sale: { orderId: string; total: number; currency: string; test: boolean; placedAt: Date },
): Promise<void> {
  const [connected, purchase] = await Promise.all([
    prisma.integration.count({ where: { organizationId, type: 'SHOPIFY', enabled: true } }),
    prisma.trackedEvent.findUnique({
      where: { organizationId_key: { organizationId, key: purchaseKey(sale.orderId) } },
      select: { sessionId: true },
    }),
  ]);
  if (connected > 0 || !purchase) return;
  if ((await prisma.order.count({ where: { organizationId, sessionId: purchase.sessionId } })) >= MAX_ORDERS_PER_SESSION) return;

  await prisma.order.createMany({
    data: {
      organizationId,
      shop: FROM_PIXEL,
      shopifyId: sale.orderId,
      name: `Order ${sale.orderId}`,
      placedAt: sale.placedAt,
      shopifyUpdatedAt: new Date(0),
      total: sale.total,
      currency: sale.currency,
      test: sale.test,
    },
    skipDuplicates: true,
  });
}

/** Whether sales reach us at all, from Shopify or from the checkout pixel. */
export async function hasOrders(organizationId: string): Promise<boolean> {
  const [connected, order] = await Promise.all([
    prisma.integration.count({ where: { organizationId, type: 'SHOPIFY', enabled: true } }),
    prisma.order.findFirst({ where: { organizationId }, select: { id: true } }),
  ]);
  return connected > 0 || order !== null;
}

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
