import { NextRequest, NextResponse } from 'next/server';
import { metaAuthUrl, metaConfigured } from '@/lib/ads/meta';
import { canEdit, getMemberFromRequest, unauthorized, viewOnly } from '@/lib/auth/member';
import { createOAuthState } from '@/lib/auth/oauth-state';

/** GET /api/auth/meta — asks Meta for permission to read ads. */
export async function GET(request: NextRequest) {
  const member = await getMemberFromRequest(request);
  if (!member) return unauthorized();
  if (!canEdit(member)) return viewOnly();
  if (!metaConfigured()) {
    return NextResponse.redirect(`${process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'}/integrations?error=meta_not_configured`);
  }

  const { state, setCookie } = await createOAuthState('meta', member);
  const res = NextResponse.redirect(metaAuthUrl(state));
  setCookie(res);
  return res;
}
