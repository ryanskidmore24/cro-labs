import type { NextRequest, NextResponse } from 'next/server';
import type { StoreAccess } from './safe-fetch';

/**
 * Remembers, in the user's own browser, that they unlocked a store. It holds the
 * store's visitor cookie, not the password, and only the page proxy receives it.
 */
const COOKIE = 'cro_store_access';

export function readStoreAccess(req: NextRequest): StoreAccess | null {
  try {
    const { origin, cookie } = JSON.parse(req.cookies.get(COOKIE)?.value ?? '');
    return typeof origin === 'string' && typeof cookie === 'string' ? { origin, cookie } : null;
  } catch {
    return null;
  }
}

export function saveStoreAccess(res: NextResponse, access: StoreAccess): void {
  res.cookies.set(COOKIE, JSON.stringify(access), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/api/proxy',
    maxAge: 60 * 60 * 24,
  });
}
