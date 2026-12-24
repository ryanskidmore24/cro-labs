/** Shown to the person as is, so it must say what to do and never hold a token or an address with one in it. */
export class SourceError extends Error {}

export const AD_PLATFORMS = {
  meta: { type: 'META_ADS', name: 'Meta Ads' },
  google: { type: 'GOOGLE_ADS', name: 'Google Ads' },
} as const;
export type AdPlatform = keyof typeof AD_PLATFORMS;

export interface AdAccount {
  id: string;
  name: string;
  currency: string;
  /** Google only: the manager account that gives access to this one. */
  loginCustomerId?: string;
}

export interface AdRecord {
  id: string;
  name: string | null;
  status: string | null;
  campaignId: string | null;
  campaignName: string | null;
  adGroupId: string | null;
  adGroupName: string | null;
  headlines: string[];
  bodies: string[];
  imageUrl: string | null;
  link: string | null;
}

export interface AdDay {
  adId: string;
  /** YYYY-MM-DD, in the ad account's time zone. */
  date: string;
  spend: number;
  impressions: number;
  clicks: number;
}

export interface AdData {
  ads: AdRecord[];
  days: AdDay[];
}

export const unique = (texts: Array<string | null | undefined>) => [
  ...new Set(texts.map((t) => t?.trim()).filter((t): t is string => !!t)),
];

export const webLink = (url: unknown) => (typeof url === 'string' && /^https?:\/\//i.test(url) ? url : null);

export const day = (date: Date) => date.toISOString().slice(0, 10);
