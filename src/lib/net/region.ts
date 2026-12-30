/** The United States with its territories, which have country codes of their own. */
const UNITED_STATES = new Set(['US', 'PR', 'GU', 'VI', 'AS', 'MP']);

/**
 * Conversion Path is offered in the United States only. Vercel works out the
 * country from the IP address and overwrites whatever a sender claims. A place
 * it can't tell counts as abroad. Off Vercel, in development, there is no answer.
 */
export function isOutsideUS(headers: Headers): boolean {
  if (!process.env.VERCEL) return false;
  return !UNITED_STATES.has(headers.get('x-vercel-ip-country') ?? '');
}
