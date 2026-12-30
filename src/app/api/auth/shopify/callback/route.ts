import { createHmac, timingSafeEqual } from 'node:crypto';
import { after, NextRequest, NextResponse } from 'next/server';
import { clearOAuthCookie, verifyOAuthState } from '@/lib/auth/oauth-state';
import { exchangeCode } from '@/lib/integrations/shopify-client';
import { parseShopDomain } from '@/lib/integrations/shopify-domain';
import { saveIntegration } from '@/lib/integrations/store';
import { reconcileOrders } from '@/lib/tracking/reconcile';

export const maxDuration = 60;

function hasValidHmac(params: URLSearchParams, secret: string): boolean {
  const given = Buffer.from(params.get('hmac') ?? '', 'hex');
  const rest = new URLSearchParams([...params.entries()].filter(([k]) => k !== 'hmac'));
  rest.sort();
  const expected = createHmac('sha256', secret).update(rest.toString()).digest();
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * GET /api/auth/shopify/callback?code=…&shop=…&state=…&hmac=…
 *
 * Checks that the reply came from Shopify, for the store and account that
 * started the flow, then exchanges the code for an access token and stores it.
 */
export async function GET(request: NextRequest) {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';
  const finish = (query: string) =>
    clearOAuthCookie('shopify', NextResponse.redirect(`${appUrl}/integrations?${query}`));

  const params = request.nextUrl.searchParams;
  const secret = process.env.SHOPIFY_API_SECRET;
  if (!secret) return finish('error=shopify_not_configured');
  if (!hasValidHmac(params, secret)) return finish('error=shopify_invalid_hmac');

  const flow = await verifyOAuthState('shopify', request);
  const shop = parseShopDomain(params.get('shop'));
  if (!flow || !shop || shop !== flow.data.shop) return finish('error=shopify_invalid_state');

  const code = params.get('code');
  if (!code) return finish('error=shopify_missing_params');

  try {
    const { tokens, scope } = await exchangeCode(shop, code);
    await saveIntegration(flow.member.orgId, 'SHOPIFY', tokens, { shop, scope });
    // Bring in recent orders and ask for new ones. A problem here is saved and shown on the Traffic page.
    after(() => reconcileOrders(flow.member.orgId));
    return finish(`success=shopify&shop=${encodeURIComponent(shop)}`);
  } catch (err) {
    console.error('Shopify OAuth callback error:', err);
    return finish('error=shopify_callback_failed');
  }
}
