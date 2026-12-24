import { NextRequest, NextResponse } from 'next/server';
import { exchangeMetaCode } from '@/lib/ads/meta';
import { clearOAuthCookie, verifyOAuthState } from '@/lib/auth/oauth-state';
import { saveIntegration } from '@/lib/integrations/store';

/** GET /api/auth/meta/callback?code=…&state=… — stores the Meta token for the account that started the flow. */
export async function GET(request: NextRequest) {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';
  const finish = (query: string) => clearOAuthCookie('meta', NextResponse.redirect(`${appUrl}/integrations?${query}`));

  const params = request.nextUrl.searchParams;
  const flow = await verifyOAuthState('meta', request);
  if (!flow) return finish('error=invalid_state');
  if (params.get('error')) return finish('error=access_denied');
  const code = params.get('code');
  if (!code) return finish('error=missing_code_or_state');

  try {
    await saveIntegration(flow.member.orgId, 'META_ADS', await exchangeMetaCode(code));
    return finish('success=meta');
  } catch {
    // Already logged, without the address, where it went wrong
    return finish('error=token_exchange_failed');
  }
}
