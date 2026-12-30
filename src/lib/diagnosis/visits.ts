import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';

/**
 * The steps towards an order. A visit that reached a later step counts for the
 * ones before it, so "Buy it now" does not look like a visitor lost at the cart.
 */
export const STEPS = [
  { key: 'viewed', label: 'Viewed a product', left: 'before viewing a product' },
  { key: 'added', label: 'Added to cart', left: 'before adding to cart' },
  { key: 'checkout', label: 'Started checkout', left: 'in the cart, before checkout' },
  { key: 'ordered', label: 'Ordered', left: 'during checkout' },
] as const;
export type StepKey = (typeof STEPS)[number]['key'];

/** Visits that arrived the same way, on the same page, counted together. */
export interface Cell {
  platform: string | null;
  /** Google Performance Max sends no ad ID, so its campaign stands in, as "campaign:<id>". */
  adId: string | null;
  adGroupId: string | null;
  adName: string | null;
  channel: string;
  path: string;
  device: string;
  isNew: boolean;
  sessions: number;
  viewed: number;
  added: number;
  checkout: number;
  ordered: number;
  /** Scrolled at least halfway down a page. */
  scrolled: number;
  /** Did not order in this visit, but the same visitor did in a later one within 7 days. */
  later: number;
  revenue: number;
}

export interface Period {
  from: Date;
  to: Date;
}

export const AD_KEY = Prisma.sql`COALESCE(s.ad_id, CASE WHEN s.platform = 'google' AND s.campaign_id IS NOT NULL THEN 'campaign:' || s.campaign_id END)`;

/** The furthest step of every visit that started in the period. Used for the counts and for the list of visits behind them. */
export const visitFacts = (organizationId: string, { from, to }: Period) => {
  const org = Prisma.sql`${organizationId}::uuid`;
  // Looks up each visit's events and orders by index. Joining the two as lists instead can take
  // minutes when the database's own size estimates are out of date, such as after a busy day.
  return Prisma.sql`
    facts AS (
      SELECT s.*, ${AD_KEY} AS ad_key,
        CASE WHEN o.revenue IS NOT NULL THEN 4 WHEN e.checkout THEN 3 WHEN e.added THEN 2 WHEN e.viewed THEN 1 ELSE 0 END AS reached,
        COALESCE(e.scrolled, false) AS scrolled,
        COALESCE(o.revenue, 0) AS revenue,
        o.revenue IS NULL AND EXISTS (
          SELECT 1 FROM orders l WHERE l.organization_id = ${org} AND l.visitor_id = s.visitor_id AND l.cancelled_at IS NULL
            AND l.placed_at > s.started_at AND l.placed_at < s.started_at + interval '7 days'
        ) AS later
      FROM sessions s
      LEFT JOIN LATERAL (
        SELECT
          bool_or(t.type = 'PRODUCT_VIEW') AS viewed,
          bool_or(t.type = 'ADD_TO_CART') AS added,
          bool_or(t.type = 'CHECKOUT_START') AS checkout,
          bool_or(t.type = 'SCROLL' AND (t.data->>'depth') ~ '^[0-9]+$' AND (t.data->>'depth')::int >= 50) AS scrolled
        FROM tracked_events t WHERE t.organization_id = ${org} AND t.session_id = s.id
      ) e ON true
      LEFT JOIN LATERAL (
        SELECT SUM(total) AS revenue FROM orders WHERE organization_id = ${org} AND session_id = s.id AND cancelled_at IS NULL
      ) o ON true
      WHERE s.organization_id = ${org} AND s.started_at >= ${from} AND s.started_at < ${to}
    )`;
};

export function countVisits(organizationId: string, period: Period): Promise<Cell[]> {
  return prisma.$queryRaw<Cell[]>`
    WITH ${visitFacts(organizationId, period)}
    SELECT platform, ad_key AS "adId", ad_group_id AS "adGroupId", MAX(utm_content) AS "adName", channel,
      landing_path AS "path", device, new_visitor AS "isNew",
      COUNT(*)::int AS "sessions",
      COUNT(*) FILTER (WHERE reached >= 1)::int AS "viewed",
      COUNT(*) FILTER (WHERE reached >= 2)::int AS "added",
      COUNT(*) FILTER (WHERE reached >= 3)::int AS "checkout",
      COUNT(*) FILTER (WHERE reached >= 4)::int AS "ordered",
      COUNT(*) FILTER (WHERE scrolled)::int AS "scrolled",
      COUNT(*) FILTER (WHERE later)::int AS "later",
      SUM(revenue)::float8 AS "revenue"
    FROM facts GROUP BY 1, 2, 3, 5, 6, 7, 8
  `;
}
