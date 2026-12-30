import { randomBytes, timingSafeEqual } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import type { NextRequest, NextResponse } from 'next/server';
import { canEdit, getMemberFromRequest, type MemberSession } from './member';

/**
 * Protects the "connect Shopify / Google / Meta" round trip.
 *
 * `state` is signed, expires after 10 minutes, and is matched to a one-time
 * cookie in the browser that started the flow. When the provider sends the
 * person back, they must still be signed in to the account that started it.
 */
export type OAuthProvider = 'shopify' | 'google' | 'meta';

const TTL_SECONDS = 600;
const cookieName = (provider: OAuthProvider) => `cro_oauth_${provider}`;

function secret(): Uint8Array {
  const base = process.env.JWT_SECRET;
  if (!base) throw new Error('JWT_SECRET env var is not set');
  // Separate from the session key, so a state value can never be used as a session.
  return new TextEncoder().encode(`${base}:oauth-state`);
}

export async function createOAuthState(provider: OAuthProvider, member: MemberSession, data: Record<string, string> = {}) {
  const nonce = randomBytes(16).toString('hex');
  const state = await new SignJWT({ data, nonce, orgId: member.orgId, userId: member.userId })
    .setProtectedHeader({ alg: 'HS256' })
    .setAudience(provider)
    .setIssuedAt()
    .setExpirationTime(`${TTL_SECONDS}s`)
    .sign(secret());

  return {
    state,
    setCookie(res: NextResponse) {
      res.cookies.set(cookieName(provider), nonce, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: TTL_SECONDS,
        path: `/api/auth/${provider}`,
      });
    },
  };
}

/** Returns who started the flow, or null if anything does not line up. */
export async function verifyOAuthState(
  provider: OAuthProvider,
  req: NextRequest,
): Promise<{ member: MemberSession; data: Record<string, string> } | null> {
  const raw = req.nextUrl.searchParams.get('state');
  const cookie = req.cookies.get(cookieName(provider))?.value;
  if (!raw || !cookie) return null;

  const claims = await jwtVerify(raw, secret(), { audience: provider, algorithms: ['HS256'] }).catch(() => null);
  if (!claims) return null;
  const { nonce, orgId, userId, data } = claims.payload as {
    nonce: string;
    orgId: string;
    userId: string;
    data: Record<string, string>;
  };

  const a = Buffer.from(nonce);
  const b = Buffer.from(cookie);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  const member = await getMemberFromRequest(req);
  if (!member || member.orgId !== orgId || member.userId !== userId || !canEdit(member)) return null;
  return { member, data };
}

export function clearOAuthCookie(provider: OAuthProvider, res: NextResponse): NextResponse {
  res.cookies.set(cookieName(provider), '', { maxAge: 0, path: `/api/auth/${provider}` });
  return res;
}
