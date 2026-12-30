/** Where to go after signing in: only a path on this site, never an address someone put in a link. */
export function safeRedirectPath(path: string | null, fallback = '/dashboard'): string {
  return path && /^\/(?![/\\])/.test(path) && !/[\t\r\n]/.test(path) ? path : fallback;
}
