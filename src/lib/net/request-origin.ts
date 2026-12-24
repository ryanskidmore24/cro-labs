import type { NextRequest } from 'next/server';

/**
 * The address the browser used to reach this app.
 *
 * On hosts that put a proxy in front of the app, `req.url` holds the app's
 * internal address (such as localhost:10000), which nobody outside can open.
 */
export function requestOrigin(req: NextRequest): string {
  const first = (name: string) => req.headers.get(name)?.split(',')[0].trim();
  const host = first('x-forwarded-host') || first('host');
  const protocol = first('x-forwarded-proto') || req.nextUrl.protocol.replace(':', '');
  try {
    return host && /^https?$/.test(protocol) ? new URL(`${protocol}://${host}`).origin : req.nextUrl.origin;
  } catch {
    return req.nextUrl.origin;
  }
}
