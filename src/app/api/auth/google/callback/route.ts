import { NextRequest, NextResponse } from 'next/server';
import type { IntegrationType } from '@prisma/client';
import { clearOAuthCookie, verifyOAuthState } from '@/lib/auth/oauth-state';
import { exchangeGoogleCode } from '@/lib/integrations/google-auth';
import { saveIntegration } from '@/lib/integrations/store';

/**
 * GET /api/auth/google/callback?code=…&state=…
 *
 * Stores the Google tokens for the account that started the flow.
 */
export async function GET(request: NextRequest) {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';
  const finish = (query: string) =>
    clearOAuthCookie('google', NextResponse.redirect(`${appUrl}/integrations?${query}`));

  const params = request.nextUrl.searchParams;
  const error = params.get('error');
  if (error) return finish(`error=${encodeURIComponent(error)}`);

  const flow = await verifyOAuthState('google', request);
  if (!flow) return finish('error=invalid_state');

  const code = params.get('code');
  if (!code) return finish('error=missing_code_or_state');

  try {
    const tokens = await exchangeGoogleCode(code);
    const types: IntegrationType[] = [];
    if (tokens.scope.includes('analytics.readonly')) types.push('GA4');
    if (tokens.scope.includes('webmasters.readonly')) types.push('SEARCH_CONSOLE');
    if (tokens.scope.includes('auth/adwords')) types.push('GOOGLE_ADS');

    for (const type of types) await saveIntegration(flow.member.orgId, type, tokens);
    return finish(`success=google&types=${types.join(',')}`);
  } catch (err) {
    console.error('Google OAuth callback error:', err);
    return finish('error=token_exchange_failed');
  }
}
