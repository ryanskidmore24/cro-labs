import { NextRequest, NextResponse } from 'next/server';
import { getGoogleAuthUrl, type GoogleScopeKey } from '@/lib/integrations/google-auth';
import { canEdit, getMemberFromRequest, unauthorized, viewOnly } from '@/lib/auth/member';
import { createOAuthState } from '@/lib/auth/oauth-state';

const SCOPES: Record<string, GoogleScopeKey[]> = {
  ga4: ['GA4'],
  'search-console': ['SEARCH_CONSOLE'],
  ads: ['GOOGLE_ADS'],
  both: ['GA4', 'SEARCH_CONSOLE'],
};

/**
 * GET /api/auth/google?scope=ga4|search-console|ads|both
 *
 * Redirects to Google's consent screen for the signed-in account.
 */
export async function GET(request: NextRequest) {
  const member = await getMemberFromRequest(request);
  if (!member) return unauthorized();
  if (!canEdit(member)) return viewOnly();

  const scopeKeys = SCOPES[request.nextUrl.searchParams.get('scope') ?? 'both'];
  if (!scopeKeys) return NextResponse.json({ error: 'Invalid scope.' }, { status: 400 });

  const { state, setCookie } = await createOAuthState('google', member);
  const res = NextResponse.redirect(getGoogleAuthUrl(scopeKeys, state));
  setCookie(res);
  return res;
}
