import { prisma } from '@/lib/prisma';
import { fetchOrdersSince, getShopifyAccess, ShopifyError, subscribeToOrders } from '@/lib/integrations/shopify-client';
import { saveOrder } from './orders';

const DAYS = 30;

export interface Reconciliation {
  at: string;
  days: number;
  /** What Shopify has for the period. */
  orders: number;
  revenue: number;
  /** What was wrong here and has been put right. */
  missing: number;
  outdated: number;
  removed: number;
  /** Set when the check could not be done. */
  error?: string;
}

/**
 * Compares the last 30 days of orders with Shopify and fixes any difference.
 * Shopify does not promise to deliver every update, so this is what keeps the
 * numbers right.
 */
export async function reconcileOrders(organizationId: string): Promise<Reconciliation> {
  const startedAt = new Date();
  const result: Reconciliation = { at: startedAt.toISOString(), days: DAYS, orders: 0, revenue: 0, missing: 0, outdated: 0, removed: 0 };

  try {
    const access = await getShopifyAccess(organizationId);
    if (!access) throw new ShopifyError('Connect Shopify first.');
    const { shop } = access;
    const since = new Date(startedAt.getTime() - DAYS * 86_400_000);

    await subscribeToOrders(access);
    const orders = await fetchOrdersSince(access, since);
    const saved = await prisma.order.findMany({
      where: { organizationId, shop, placedAt: { gte: since } },
      select: { shopifyId: true, shopifyUpdatedAt: true, total: true, savedAt: true },
    });
    const byId = new Map(saved.map((o) => [o.shopifyId, o]));

    for (const order of orders) {
      const ours = byId.get(order.shopifyId);
      if (!ours) result.missing++;
      else if (ours.shopifyUpdatedAt < order.updatedAt) result.outdated++;
      else continue;
      await saveOrder(organizationId, shop, order);
    }

    // Deleted in Shopify. An order saved after this check began may just be too new for the list.
    const inShopify = new Set(orders.map((o) => o.shopifyId));
    const deleted = saved.filter((o) => !inShopify.has(o.shopifyId) && o.savedAt < startedAt).map((o) => o.shopifyId);
    if (deleted.length > 0) {
      ({ count: result.removed } = await prisma.order.deleteMany({ where: { organizationId, shop, shopifyId: { in: deleted } } }));
    }

    const kept = orders.filter((o) => !o.cancelledAt);
    result.orders = kept.length;
    result.revenue = Math.round(kept.reduce((sum, o) => sum + Number(o.total), 0) * 100) / 100;
  } catch (err) {
    if (!(err instanceof ShopifyError)) console.error('Could not reconcile orders:', err);
    result.error = err instanceof ShopifyError ? err.message : 'The check did not finish. Please try again in a few minutes.';
  }

  await prisma.$executeRaw`
    UPDATE integrations SET metadata = COALESCE(metadata, '{}'::jsonb) || ${JSON.stringify({ reconciliation: result })}::jsonb
    WHERE organization_id = ${organizationId}::uuid AND type = 'SHOPIFY'
  `;
  return result;
}

/** The connected store and the outcome of its last check, or null if Shopify is not connected. */
export async function getOrderSource(organizationId: string): Promise<{ shop: string; last: Reconciliation | null } | null> {
  const row = await prisma.integration.findUnique({ where: { organizationId_type: { organizationId, type: 'SHOPIFY' } } });
  const metadata = row?.metadata as { shop?: string; reconciliation?: Reconciliation } | null | undefined;
  return row?.enabled && metadata?.shop ? { shop: metadata.shop, last: metadata.reconciliation ?? null } : null;
}
