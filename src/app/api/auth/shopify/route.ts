import { NextRequest, NextResponse } from 'next/server';
import { canEdit, getMemberFromRequest, unauthorized, viewOnly } from '@/lib/auth/member';
import { createOAuthState } from '@/lib/auth/oauth-state';
import { parseShopDomain } from '@/lib/integrations/shopify-domain';

const SHOPIFY_SCOPES = ['read_orders', 'read_products', 'read_customers'].join(',');

/**
 * GET /api/auth/shopify?shop=<mystore.myshopify.com>
 *
 * Redirects to Shopify's OAuth authorize URL for the signed-in account.
 */
export async function GET(request: NextRequest) {
  const member = await getMemberFromRequest(request);
  if (!member) return unauthorized();
  if (!canEdit(member)) return viewOnly();

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';

  const shop = parseShopDomain(request.nextUrl.searchParams.get('shop'));
  if (!shop) return NextResponse.redirect(`${appUrl}/integrations?error=shopify_invalid_shop`);

  const apiKey = process.env.SHOPIFY_API_KEY;
  if (!apiKey) return NextResponse.redirect(`${appUrl}/integrations?error=shopify_not_configured`);

  const { state, setCookie } = await createOAuthState('shopify', member, { shop });

  const installUrl = new URL(`https://${shop}/admin/oauth/authorize`);
  installUrl.searchParams.set('client_id', apiKey);
  installUrl.searchParams.set('scope', SHOPIFY_SCOPES);
  installUrl.searchParams.set('redirect_uri', `${appUrl}/api/auth/shopify/callback`);
  installUrl.searchParams.set('state', state);

  const res = NextResponse.redirect(installUrl.toString());
  setCookie(res);
  return res;
}
