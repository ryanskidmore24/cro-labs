/** Returns the normalized domain, or null unless it is a real `store.myshopify.com` address. */
export function parseShopDomain(input: string | null | undefined): string | null {
  const shop = input?.trim().toLowerCase() ?? '';
  return /^[a-z0-9][a-z0-9-]{0,99}\.myshopify\.com$/.test(shop) ? shop : null;
}
