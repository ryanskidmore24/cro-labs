import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';

/**
 * Where visits and orders came from. Sessions count in the period they started,
 * orders in the period they were placed, so orders add up to Shopify's own list.
 */
export const VIEWS = {
  ads: 'Ads',
  campaigns: 'Campaigns',
  landing: 'Landing pages',
  channels: 'Channels',
  devices: 'Devices',
} as const;
export type View = keyof typeof VIEWS;

/** An ad known only from the cart still counts for that ad. */
const KEYS: Record<View, Prisma.Sql> = {
  ads: Prisma.sql`COALESCE(s.ad_id, o_ad_id)`,
  campaigns: Prisma.sql`COALESCE(s.campaign_id, s.utm_campaign)`,
  landing: Prisma.sql`s.landing_path`,
  channels: Prisma.sql`s.channel`,
  devices: Prisma.sql`s.device`,
};

export interface ReportRow {
  /** Null for everything that has no such value, such as visits that did not come from a tagged ad. */
  key: string | null;
  name: string | null;
  campaign: string | null;
  platform: string | null;
  sessions: number;
  /** Different browsers. Someone who uses two devices counts twice. */
  users: number;
  productViews: number;
  addsToCart: number;
  checkouts: number;
  orders: number;
  revenue: number;
  /** Orders and revenue linked to a recorded session: the only ones that may be divided by sessions. */
  matched: number;
  matchedRevenue: number;
}

export function trafficReport(organizationId: string, view: View, since: Date): Promise<ReportRow[]> {
  const org = Prisma.sql`${organizationId}::uuid`;
  return prisma.$queryRaw<ReportRow[]>`
    WITH facts AS (
      SELECT s.*, NULL::text AS o_ad_id, 1 AS n_sessions, 0 AS n_orders, 0::numeric AS amount,
        EXISTS (SELECT 1 FROM tracked_events e WHERE e.organization_id = s.organization_id AND e.session_id = s.id AND e.type = 'PRODUCT_VIEW') AS viewed,
        EXISTS (SELECT 1 FROM tracked_events e WHERE e.organization_id = s.organization_id AND e.session_id = s.id AND e.type = 'ADD_TO_CART') AS added,
        EXISTS (SELECT 1 FROM tracked_events e WHERE e.organization_id = s.organization_id AND e.session_id = s.id AND e.type = 'CHECKOUT_START') AS checkout
      FROM sessions s
      WHERE s.organization_id = ${org} AND s.started_at >= ${since}
      UNION ALL
      SELECT s.*, o.ad_id, 0, 1, o.total, false, false, false
      FROM orders o
      LEFT JOIN sessions s ON s.organization_id = o.organization_id AND s.id = o.session_id
      WHERE o.organization_id = ${org} AND o.placed_at >= ${since} AND o.cancelled_at IS NULL
    )
    SELECT
      ${KEYS[view]} AS "key",
      ${view === 'ads' ? Prisma.sql`MAX(s.utm_content)` : view === 'campaigns' ? Prisma.sql`MAX(s.utm_campaign)` : Prisma.sql`NULL`} AS "name",
      MAX(s.utm_campaign) AS "campaign",
      MAX(s.platform) AS "platform",
      SUM(n_sessions)::int AS "sessions",
      COUNT(DISTINCT s.visitor_id) FILTER (WHERE n_sessions = 1)::int AS "users",
      COUNT(*) FILTER (WHERE viewed)::int AS "productViews",
      COUNT(*) FILTER (WHERE added)::int AS "addsToCart",
      COUNT(*) FILTER (WHERE checkout)::int AS "checkouts",
      SUM(n_orders)::int AS "orders",
      SUM(amount)::float8 AS "revenue",
      COUNT(s.id) FILTER (WHERE n_orders = 1)::int AS "matched",
      COALESCE(SUM(amount) FILTER (WHERE s.id IS NOT NULL), 0)::float8 AS "matchedRevenue"
    FROM facts s
    GROUP BY 1
    ORDER BY (${KEYS[view]}) IS NULL, "revenue" DESC, "sessions" DESC
    LIMIT 200
  `;
}

export interface Totals {
  sessions: number;
  users: number;
  orders: number;
  /** Orders linked to a recorded session. */
  matched: number;
  revenue: number;
  currency: string | null;
}

export async function trafficTotals(organizationId: string, since: Date): Promise<Totals> {
  const org = Prisma.sql`${organizationId}::uuid`;
  const [totals] = await prisma.$queryRaw<Totals[]>`
    SELECT
      (SELECT COUNT(*)::int FROM sessions WHERE organization_id = ${org} AND started_at >= ${since}) AS "sessions",
      (SELECT COUNT(DISTINCT visitor_id)::int FROM sessions WHERE organization_id = ${org} AND started_at >= ${since}) AS "users",
      COUNT(*)::int AS "orders",
      COUNT(s.id)::int AS "matched",
      COALESCE(SUM(o.total), 0)::float8 AS "revenue",
      MAX(o.currency) AS "currency"
    FROM orders o
    LEFT JOIN sessions s ON s.organization_id = o.organization_id AND s.id = o.session_id
    WHERE o.organization_id = ${org} AND o.placed_at >= ${since} AND o.cancelled_at IS NULL
  `;
  return totals;
}

export async function recentOrders(organizationId: string, since: Date, take = 50) {
  const orders = await prisma.order.findMany({
    where: { organizationId, placedAt: { gte: since } },
    orderBy: { placedAt: 'desc' },
    take,
  });
  const sessions = await prisma.session.findMany({
    where: { organizationId, id: { in: orders.flatMap((o) => o.sessionId ?? []) } },
  });
  const byId = new Map(sessions.map((s) => [s.id, s]));
  return orders.map((order) => ({ ...order, total: Number(order.total), session: byId.get(order.sessionId ?? '') ?? null }));
}
