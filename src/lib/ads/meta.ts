import { createHmac } from 'node:crypto';
import { day, SourceError, unique, webLink, type AdAccount, type AdData, type AdRecord } from './types';

/** Meta supports each version for about two years. Check the changelog before raising it. */
const VERSION = 'v27.0';
const GRAPH = `https://graph.facebook.com/${VERSION}`;
const SCOPE = 'ads_read';

/** Long date ranges make Meta give up on large accounts, so ask for them in pieces. */
const DAYS_PER_REQUEST = 15;
const RECONNECT = 'Meta no longer accepts this connection. Disconnect Meta Ads under Integrations, then connect it again.';

export const metaConfigured = () => !!process.env.META_APP_ID && !!process.env.META_APP_SECRET;

const redirectUri = () => `${process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'}/api/auth/meta/callback`;

export function metaAuthUrl(state: string): string {
  return `https://www.facebook.com/${VERSION}/dialog/oauth?${new URLSearchParams({
    client_id: process.env.META_APP_ID ?? '',
    redirect_uri: redirectUri(),
    response_type: 'code',
    scope: SCOPE,
    state,
  })}`;
}

interface GraphError {
  error?: { code?: number };
}

/** Only GET requests: this file has no way to change an ad. Addresses and replies are never logged, as they can hold tokens. */
async function graph<T>(path: string, params: Record<string, string>, token?: string): Promise<T> {
  const query = new URLSearchParams(params);
  if (token) query.set('appsecret_proof', createHmac('sha256', process.env.META_APP_SECRET ?? '').update(token).digest('hex'));
  const res = await fetch(`${GRAPH}/${path}?${query}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    signal: AbortSignal.timeout(60_000),
  });
  const body = (await res.json().catch(() => ({}))) as T & GraphError;
  if (res.ok && !body.error) return body;

  const code = body.error?.code;
  console.error(`Meta request for ${path.replace(/act_\d+/, 'account')} failed with status ${res.status}, code ${code}`);
  if (code === 190 || code === 102) throw new SourceError(RECONNECT);
  if (code === 10 || code === 3 || (code && code >= 200 && code < 300)) {
    throw new SourceError('Meta refused access to this ad account. Check that you can open it in Ads Manager, and that this app may read ads.');
  }
  if ([4, 17, 32, 613].includes(code ?? 0) || (code && code >= 80000 && code <= 80014)) {
    throw new SourceError('Meta limits how often this account can be read. Try again in an hour.');
  }
  throw new SourceError('Meta did not answer as expected. Please try again in a few minutes.');
}

async function pages<T>(path: string, params: Record<string, string>, token: string): Promise<T[]> {
  const rows: T[] = [];
  let after: string | undefined;
  do {
    const page = await graph<{ data?: T[]; paging?: { next?: string; cursors?: { after?: string } } }>(
      path, after ? { ...params, after } : params, token,
    );
    rows.push(...(page.data ?? []));
    after = page.paging?.next ? page.paging.cursors?.after : undefined;
  } while (after);
  return rows;
}

/** Swaps the one-time code for a token that lasts about 60 days. */
export async function exchangeMetaCode(code: string) {
  const app = { client_id: process.env.META_APP_ID ?? '', client_secret: process.env.META_APP_SECRET ?? '' };
  type Token = { access_token: string; expires_in?: number };
  const short = await graph<Token>('oauth/access_token', { ...app, redirect_uri: redirectUri(), code });
  const long = await graph<Token>('oauth/access_token', { ...app, grant_type: 'fb_exchange_token', fb_exchange_token: short.access_token });
  return {
    accessToken: long.access_token,
    refreshToken: null,
    expiresAt: long.expires_in ? new Date(Date.now() + long.expires_in * 1000) : null,
  };
}

export async function listMetaAccounts(token: string): Promise<AdAccount[]> {
  const rows = await pages<{ account_id: string; name?: string; currency: string }>(
    'me/adaccounts', { fields: 'account_id,name,currency', limit: '200' }, token,
  );
  return rows.map((a) => ({ id: a.account_id, name: a.name || a.account_id, currency: a.currency }));
}

interface Insight {
  ad_id: string;
  ad_name?: string;
  adset_id?: string;
  adset_name?: string;
  campaign_id?: string;
  campaign_name?: string;
  date_start: string;
  spend?: string;
  impressions?: string;
  inline_link_clicks?: string;
}

interface Card { name?: string; description?: string; link?: string; picture?: string }
interface Creative {
  title?: string;
  body?: string;
  link_url?: string;
  image_url?: string;
  thumbnail_url?: string;
  object_story_spec?: {
    link_data?: Card & { message?: string; child_attachments?: Card[] };
    video_data?: { title?: string; message?: string; link_description?: string; image_url?: string; call_to_action?: { value?: { link?: string } } };
  };
  asset_feed_spec?: {
    titles?: Array<{ text?: string }>;
    bodies?: Array<{ text?: string }>;
    descriptions?: Array<{ text?: string }>;
    link_urls?: Array<{ website_url?: string }>;
  };
}

/** The same words live in different places depending on how the ad was made. */
export function readCreative(c: Creative = {}): Pick<AdRecord, 'headlines' | 'bodies' | 'imageUrl' | 'link'> {
  const link = c.object_story_spec?.link_data;
  const video = c.object_story_spec?.video_data;
  const cards = link?.child_attachments ?? [];
  const feed = c.asset_feed_spec;
  return {
    headlines: unique([c.title, link?.name, video?.title, ...cards.map((x) => x.name), ...(feed?.titles ?? []).map((x) => x.text)]),
    bodies: unique([
      c.body, link?.message, video?.message, ...(feed?.bodies ?? []).map((x) => x.text),
      link?.description, video?.link_description, ...cards.map((x) => x.description), ...(feed?.descriptions ?? []).map((x) => x.text),
    ]),
    imageUrl: webLink(c.image_url ?? video?.image_url ?? link?.picture ?? cards[0]?.picture ?? c.thumbnail_url),
    link: webLink(link?.link ?? cards[0]?.link ?? video?.call_to_action?.value?.link ?? feed?.link_urls?.[0]?.website_url ?? c.link_url),
  };
}

export async function fetchMetaAds(token: string, account: AdAccount, since: Date, until: Date): Promise<AdData> {
  const insights: Insight[] = [];
  for (let from = since; from <= until; from = new Date(from.getTime() + DAYS_PER_REQUEST * 86_400_000)) {
    const to = new Date(Math.min(from.getTime() + (DAYS_PER_REQUEST - 1) * 86_400_000, until.getTime()));
    insights.push(...(await pages<Insight>(`act_${account.id}/insights`, {
      level: 'ad',
      time_increment: '1',
      time_range: JSON.stringify({ since: day(from), until: day(to) }),
      fields: 'ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,spend,impressions,inline_link_clicks',
      limit: '500',
    }, token)));
  }

  // Newest names win, as rows come oldest first
  const latest = new Map(insights.map((i) => [i.ad_id, i]));
  const details = new Map<string, { effective_status?: string; creative?: Creative }>();
  const ids = [...latest.keys()];
  for (let i = 0; i < ids.length; i += 50) {
    const found = await graph<Record<string, { effective_status?: string; creative?: Creative }>>('', {
      ids: ids.slice(i, i + 50).join(','),
      fields: 'effective_status,creative{title,body,link_url,image_url,thumbnail_url,object_story_spec,asset_feed_spec}',
    }, token);
    for (const [id, ad] of Object.entries(found)) details.set(id, ad);
  }

  return {
    ads: ids.map((id) => {
      const i = latest.get(id)!;
      return {
        id,
        name: i.ad_name ?? null,
        status: details.get(id)?.effective_status ?? null,
        campaignId: i.campaign_id ?? null,
        campaignName: i.campaign_name ?? null,
        adGroupId: i.adset_id ?? null,
        adGroupName: i.adset_name ?? null,
        ...readCreative(details.get(id)?.creative),
      };
    }),
    days: insights.map((i) => ({
      adId: i.ad_id,
      date: i.date_start,
      spend: Number(i.spend ?? 0),
      impressions: Number(i.impressions ?? 0),
      clicks: Number(i.inline_link_clicks ?? 0),
    })),
  };
}
