import { prisma } from '@/lib/prisma';
import { readTokens, saveIntegration } from './store';
import type { ShopifyOrder } from '@/lib/tracking/orders';

/** Shopify supports each version for a year. Check the release notes before raising it. */
const API_VERSION = '2026-10';

/** Orders only. No customer scope: nothing here needs names, emails or addresses. */
export const SHOPIFY_SCOPES = ['read_orders'];

export class ShopifyError extends Error {}

const RECONNECT = 'Shopify no longer accepts this connection. Disconnect Shopify under Integrations, then connect it again.';

interface TokenReply {
  access_token: string;
  scope: string;
  expires_in?: number;
  refresh_token?: string;
}

async function requestToken(shop: string, params: Record<string, string>) {
  const res = await fetch(`https://${shop}/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({
      client_id: process.env.SHOPIFY_API_KEY ?? '',
      client_secret: process.env.SHOPIFY_API_SECRET ?? '',
      ...params,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    console.error(`Shopify token request failed with status ${res.status}`);
    // 4xx means the code or refresh token itself was refused. Anything else may work later.
    throw new ShopifyError(res.status < 500 ? RECONNECT : 'Shopify did not answer. Please try again in a few minutes.');
  }
  const token = (await res.json()) as TokenReply;
  return {
    scope: token.scope,
    tokens: {
      accessToken: token.access_token,
      refreshToken: token.refresh_token ?? null,
      expiresAt: token.expires_in ? new Date(Date.now() + token.expires_in * 1000) : null,
    },
  };
}

/** `expiring` asks for a one-hour token plus a refresh token, which Shopify requires from new apps. */
export const exchangeCode = (shop: string, code: string) => requestToken(shop, { code, expiring: '1' });

export interface ShopifyAccess {
  shop: string;
  accessToken: string;
}

/** The account's store and a token that works now, or null if Shopify is not connected. */
export async function getShopifyAccess(organizationId: string): Promise<ShopifyAccess | null> {
  const where = { organizationId_type: { organizationId, type: 'SHOPIFY' as const } };
  const read = async (db: Pick<typeof prisma, 'integration'>) => {
    const row = await db.integration.findUnique({ where });
    const shop = (row?.metadata as { shop?: string } | null)?.shop;
    if (!row?.enabled || !shop) return null;
    const fresh = !row.expiresAt || row.expiresAt.getTime() > Date.now() + 5 * 60_000;
    return { shop, fresh, ...readTokens(row) };
  };

  const current = await read(prisma);
  if (!current || current.fresh) return current && { shop: current.shop, accessToken: current.accessToken };

  // A refresh token is replaced each time it is used, so only one request at a time may use it.
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`shopify-token:${organizationId}`}))`;
      const latest = await read(tx);
      if (!latest) return null;
      if (latest.fresh) return { shop: latest.shop, accessToken: latest.accessToken };
      if (!latest.refreshToken) throw new ShopifyError(RECONNECT);
      const { tokens } = await requestToken(latest.shop, { grant_type: 'refresh_token', refresh_token: latest.refreshToken });
      await saveIntegration(organizationId, 'SHOPIFY', tokens, undefined, tx);
      return { shop: latest.shop, accessToken: tokens.accessToken };
    },
    { timeout: 20_000, maxWait: 15_000 },
  );
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function graphql<T>({ shop, accessToken }: ShopifyAccess, query: string, variables: object): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`https://${shop}/admin/api/${API_VERSION}/graphql.json`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': accessToken },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(20_000),
    });
    if (res.status === 401) throw new ShopifyError(RECONNECT);

    const body = (await res.json().catch(() => ({}))) as {
      data?: T;
      errors?: Array<{ message: string; extensions?: { code?: string } }>;
    };
    const codes = Array.isArray(body.errors) ? body.errors.map((e) => e.extensions?.code) : [];
    if (res.ok && body.data && codes.length === 0) return body.data;
    if (codes.includes('ACCESS_DENIED')) {
      throw new ShopifyError(
        'Shopify refused access to orders. In the Dev Dashboard, open your app, then Settings → Access requests, and turn on protected customer data access.',
      );
    }
    const busy = codes.includes('THROTTLED') || res.status === 429 || res.status >= 500;
    if (!busy || attempt >= 5) {
      console.error(`Shopify request failed with status ${res.status}:`, codes.join(', ') || 'no error code');
      throw new ShopifyError('Shopify did not return the orders. Please try again in a few minutes.');
    }
    await sleep(attempt * 1000);
  }
}

interface OrderNode {
  legacyResourceId: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  cancelledAt: string | null;
  test: boolean;
  displayFinancialStatus: string | null;
  currentTotalPriceSet: { shopMoney: { amount: string; currencyCode: string } };
  customAttributes: Array<{ key: string; value: string | null }>;
}

/** Every order placed since a date, however many there are. */
export async function fetchOrdersSince(access: ShopifyAccess, since: Date): Promise<ShopifyOrder[]> {
  const orders: ShopifyOrder[] = [];
  let after: string | null = null;
  do {
    const data: { orders: { nodes: OrderNode[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } } = await graphql(
      access,
      `query OrdersSince($after: String, $query: String!) {
        orders(first: 100, after: $after, query: $query, sortKey: CREATED_AT) {
          nodes {
            legacyResourceId name createdAt updatedAt cancelledAt test displayFinancialStatus
            currentTotalPriceSet { shopMoney { amount currencyCode } }
            customAttributes { key value }
          }
          pageInfo { hasNextPage endCursor }
        }
      }`,
      { after, query: `created_at:>='${since.toISOString()}'` },
    );
    for (const node of data.orders.nodes) {
      const { amount, currencyCode } = node.currentTotalPriceSet.shopMoney;
      orders.push({
        shopifyId: node.legacyResourceId,
        name: node.name,
        placedAt: new Date(node.createdAt),
        updatedAt: new Date(node.updatedAt),
        total: amount,
        currency: currencyCode,
        financialStatus: node.displayFinancialStatus?.toLowerCase() ?? null,
        cancelledAt: node.cancelledAt ? new Date(node.cancelledAt) : null,
        test: node.test,
        attributes: node.customAttributes,
      });
    }
    after = data.orders.pageInfo.hasNextPage ? data.orders.pageInfo.endCursor : null;
  } while (after);
  return orders;
}

/** The only order fields Shopify sends us. Customer details never reach this app. */
const ORDER_FIELDS = [
  'admin_graphql_api_id', 'name', 'created_at', 'updated_at', 'cancelled_at', 'test',
  'financial_status', 'current_total_price', 'currency', 'note_attributes',
];

/** Asks Shopify to report new and changed orders. Safe to repeat. */
export async function subscribeToOrders(access: ShopifyAccess): Promise<void> {
  const uri = `${process.env.NEXT_PUBLIC_APP_URL}/api/webhooks/shopify`;
  const topics = [
    { topic: 'ORDERS_CREATE', includeFields: ORDER_FIELDS },
    { topic: 'ORDERS_UPDATED', includeFields: ORDER_FIELDS },
    { topic: 'APP_UNINSTALLED', includeFields: ['admin_graphql_api_id'] },
  ];
  for (const { topic, includeFields } of topics) {
    const { webhookSubscriptionCreate: result } = await graphql<{
      webhookSubscriptionCreate: { userErrors: Array<{ message: string }> };
    }>(
      access,
      `mutation Subscribe($topic: WebhookSubscriptionTopic!, $input: WebhookSubscriptionInput!) {
        webhookSubscriptionCreate(topic: $topic, webhookSubscription: $input) { userErrors { message } }
      }`,
      { topic, input: { uri, includeFields } },
    );
    const problem = result.userErrors.find((e) => !/already been taken/i.test(e.message));
    if (problem) throw new ShopifyError(`Shopify would not send order updates: ${problem.message}`);
  }
}
