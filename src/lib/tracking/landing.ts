/**
 * What the storefront script reads from the address a visitor arrived on. Only
 * the parameters below ever leave the browser: links from email tools can carry
 * names and addresses in the rest.
 *
 * This file is bundled into the storefront snippet, so keep it free of imports.
 */

export const CLICK_IDS = ['gclid', 'gbraid', 'wbraid', 'fbclid', 'ttclid', 'msclkid'] as const;

const AD_PARAMS = [
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term',
  'cid', 'asid', 'agid', 'adid', 'plc', 'mt', 'net',
] as const;

export const LANDING_PARAMS = [...AD_PARAMS, ...CLICK_IDS] as const;

/** Stands in for a click ID the visitor has not allowed us to keep. */
export const WITHHELD = '-';

export interface Landing {
  path: string;
  /** The site the visitor came from, without its query. Null for direct visits. */
  referrer: string | null;
  params: Record<string, string>;
}

/** The path, cut short where the rest could identify a customer or an order. */
export function safePath(pathname: string): string {
  const cut = /^(.*?\/(?:account|orders|checkouts?|password))(?:\/|$)/i.exec(pathname);
  return (cut ? cut[1] : pathname).slice(0, 500);
}

export function readLanding(href: string, referrer: string, keepClickIds: boolean): Landing {
  const url = new URL(href);
  const params: Record<string, string> = {};
  for (const name of LANDING_PARAMS) {
    const value = url.searchParams.get(name)?.trim();
    // An ad platform that did not fill in its own placeholder sends it as is
    if (!value || /^(\{.*\}|__\w+__)$/.test(value)) continue;
    const isClickId = (CLICK_IDS as readonly string[]).includes(name);
    // An email address in a campaign tag is a mistake, and not ours to keep
    if (/@|%40/.test(value)) continue;
    params[name] = isClickId && !keepClickIds ? WITHHELD : value.slice(0, 500);
  }

  let from: string | null = null;
  try {
    const source = new URL(referrer);
    if (/^https?:$/.test(source.protocol) && source.host !== url.host) from = source.host + safePath(source.pathname);
  } catch {
    // no referrer
  }
  return { path: safePath(url.pathname), referrer: from, params };
}

/** Identifies the ad click or tagged link in an address, or '' if there is none. */
export function campaignKey(href: string): string {
  const search = new URL(href).searchParams;
  return LANDING_PARAMS.map((name) => search.get(name) ?? '').join('|').replace(/^\|*$/, '');
}
