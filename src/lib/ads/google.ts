import { day, SourceError, unique, webLink, type AdAccount, type AdData, type AdDay, type AdRecord } from './types';

/**
 * Google supports each version for about a year. Check the release notes before raising it.
 * There is no developer token: since September 2026 access belongs to the Google Cloud project behind the sign-in.
 */
const API = 'https://googleads.googleapis.com/v26';

/** Performance Max has no ads with IDs of their own, so its campaign stands in for one. */
export const campaignAsAd = (campaignId: string) => `campaign:${campaignId}`;

async function call<T>(path: string, token: string, init: { query?: string; pageToken?: string; login?: string } = {}): Promise<T> {
  const res = await fetch(`${API}/${path}`, {
    method: init.query ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(init.login ? { 'login-customer-id': init.login } : {}),
    },
    body: init.query ? JSON.stringify({ query: init.query, pageToken: init.pageToken }) : undefined,
    signal: AbortSignal.timeout(60_000),
  });
  if (res.ok) return (await res.json()) as T;

  const text = await res.text().catch(() => '');
  const reasons = [...text.matchAll(/"\w+Error":\s*"(\w+)"/g)].map((m) => m[1]).join(', ');
  console.error(`Google Ads request failed with status ${res.status} ${reasons}`);
  if (res.status === 401) throw new SourceError('Google no longer accepts this connection. Disconnect Google Ads under Integrations, then connect it again.');
  if (res.status === 403) {
    throw new SourceError('Google refused access. Check that you can open this ad account, and that the Google Ads API is on with Explorer access or higher for this app’s Google Cloud project.');
  }
  if (res.status === 429) throw new SourceError('Google limits how often ads can be read. Try again in an hour.');
  throw new SourceError('Google Ads did not answer as expected. Please try again in a few minutes.');
}

/** The search endpoint can only read. Nothing in this file calls one that writes. */
async function search<T>(token: string, customerId: string, query: string, login?: string): Promise<T[]> {
  const rows: T[] = [];
  let pageToken: string | undefined;
  do {
    const page = await call<{ results?: T[]; nextPageToken?: string }>(`customers/${customerId}/googleAds:search`, token, { query, pageToken, login });
    rows.push(...(page.results ?? []));
    pageToken = page.nextPageToken;
  } while (pageToken);
  return rows;
}

export async function listGoogleAccounts(token: string): Promise<AdAccount[]> {
  const { resourceNames = [] } = await call<{ resourceNames?: string[] }>('customers:listAccessibleCustomers', token);
  const accounts = new Map<string, AdAccount>();
  let refused: unknown;
  for (const root of resourceNames.map((r) => r.replace('customers/', ''))) {
    try {
      // An account lists itself, and a manager account lists everything below it
      const rows = await search<{ customerClient: { id: string; descriptiveName?: string; currencyCode?: string } }>(
        token, root,
        `SELECT customer_client.id, customer_client.descriptive_name, customer_client.currency_code
         FROM customer_client WHERE customer_client.manager = FALSE AND customer_client.status = 'ENABLED'`,
        root,
      );
      for (const { customerClient: c } of rows) {
        const direct = c.id === root;
        if (!accounts.has(c.id) || direct) {
          accounts.set(c.id, { id: c.id, name: c.descriptiveName || c.id, currency: c.currencyCode ?? 'USD', loginCustomerId: root });
        }
      }
    } catch (err) {
      // Closed accounts stay in Google's list but cannot be read. Only a problem if none can.
      refused = err;
    }
  }
  if (accounts.size === 0 && refused) throw refused;
  return [...accounts.values()];
}

type Texts = Array<{ text?: string }>;
interface GoogleAd {
  id: string;
  name?: string;
  finalUrls?: string[];
  responsiveSearchAd?: { headlines?: Texts; descriptions?: Texts };
  responsiveDisplayAd?: { headlines?: Texts; longHeadline?: { text?: string }; descriptions?: Texts };
  demandGenMultiAssetAd?: { headlines?: Texts; descriptions?: Texts };
  expandedTextAd?: { headlinePart1?: string; headlinePart2?: string; headlinePart3?: string; description?: string; description2?: string };
}
interface Row {
  campaign: { id: string; name?: string; status?: string };
  adGroup?: { id: string; name?: string };
  adGroupAd?: { status?: string; ad: GoogleAd };
  assetGroup?: { finalUrls?: string[] };
  assetGroupAsset?: { fieldType?: string };
  asset?: { textAsset?: { text?: string } };
  segments?: { date: string };
  metrics?: { costMicros?: string; impressions?: string; clicks?: string };
}

const texts = (list?: Texts) => (list ?? []).map((t) => t.text);

export async function fetchGoogleAds(token: string, account: AdAccount, since: Date, until: Date): Promise<AdData> {
  const find = (query: string) => search<Row>(token, account.id, query, account.loginCustomerId);
  const period = `segments.date BETWEEN '${day(since)}' AND '${day(until)}' AND metrics.impressions > 0`;
  const metrics = 'segments.date, metrics.cost_micros, metrics.impressions, metrics.clicks';
  const pmax = "campaign.advertising_channel_type = 'PERFORMANCE_MAX'";

  const [ads, adDays, pmaxDays, pmaxPages, pmaxTexts] = await Promise.all([
    find(`SELECT campaign.id, campaign.name, ad_group.id, ad_group.name, ad_group_ad.status, ad_group_ad.ad.id, ad_group_ad.ad.name,
      ad_group_ad.ad.final_urls, ad_group_ad.ad.responsive_search_ad.headlines, ad_group_ad.ad.responsive_search_ad.descriptions,
      ad_group_ad.ad.responsive_display_ad.headlines, ad_group_ad.ad.responsive_display_ad.long_headline, ad_group_ad.ad.responsive_display_ad.descriptions,
      ad_group_ad.ad.demand_gen_multi_asset_ad.headlines, ad_group_ad.ad.demand_gen_multi_asset_ad.descriptions,
      ad_group_ad.ad.expanded_text_ad.headline_part1, ad_group_ad.ad.expanded_text_ad.headline_part2, ad_group_ad.ad.expanded_text_ad.headline_part3,
      ad_group_ad.ad.expanded_text_ad.description, ad_group_ad.ad.expanded_text_ad.description2
      FROM ad_group_ad WHERE ${period}`),
    find(`SELECT campaign.id, ad_group_ad.ad.id, ${metrics} FROM ad_group_ad WHERE ${period}`),
    find(`SELECT campaign.id, campaign.name, campaign.status, ${metrics} FROM campaign WHERE ${pmax} AND ${period}`),
    find(`SELECT campaign.id, asset_group.final_urls FROM asset_group WHERE ${pmax} AND asset_group.status = 'ENABLED'`),
    find(`SELECT campaign.id, asset_group_asset.field_type, asset.text_asset.text FROM asset_group_asset
      WHERE ${pmax} AND asset_group_asset.status = 'ENABLED' AND asset_group_asset.field_type IN ('HEADLINE', 'LONG_HEADLINE', 'DESCRIPTION')`),
  ]);

  const records = new Map<string, AdRecord>();
  for (const { campaign, adGroup, adGroupAd } of ads) {
    const { ad, status } = adGroupAd!;
    const { responsiveSearchAd: rsa, responsiveDisplayAd: rda, demandGenMultiAssetAd: dg, expandedTextAd: eta } = ad;
    const headlines = unique([
      ...texts(rsa?.headlines), ...texts(rda?.headlines), rda?.longHeadline?.text, ...texts(dg?.headlines),
      eta?.headlinePart1, eta?.headlinePart2, eta?.headlinePart3,
    ]);
    records.set(ad.id, {
      id: ad.id,
      name: ad.name || headlines[0] || null,
      status: status ?? null,
      campaignId: campaign.id,
      campaignName: campaign.name ?? null,
      adGroupId: adGroup?.id ?? null,
      adGroupName: adGroup?.name ?? null,
      headlines,
      bodies: unique([...texts(rsa?.descriptions), ...texts(rda?.descriptions), ...texts(dg?.descriptions), eta?.description, eta?.description2]),
      imageUrl: null,
      link: webLink(ad.finalUrls?.[0]),
    });
  }
  for (const { campaign } of pmaxDays) {
    const id = campaignAsAd(campaign.id);
    if (records.has(id)) continue;
    const own = pmaxTexts.filter((r) => r.campaign.id === campaign.id);
    const isBody = (r: Row) => r.assetGroupAsset?.fieldType === 'DESCRIPTION';
    records.set(id, {
      id,
      name: campaign.name ?? null,
      status: campaign.status ?? null,
      campaignId: campaign.id,
      campaignName: campaign.name ?? null,
      adGroupId: null,
      adGroupName: null,
      headlines: unique(own.filter((r) => !isBody(r)).map((r) => r.asset?.textAsset?.text)),
      bodies: unique(own.filter(isBody).map((r) => r.asset?.textAsset?.text)),
      imageUrl: null,
      link: webLink(pmaxPages.find((r) => r.campaign.id === campaign.id)?.assetGroup?.finalUrls?.[0]),
    });
  }

  const toDay = (adId: string, { segments, metrics: m }: Row): AdDay => ({
    adId,
    date: segments!.date,
    spend: Number(m?.costMicros ?? 0) / 1_000_000,
    impressions: Number(m?.impressions ?? 0),
    clicks: Number(m?.clicks ?? 0),
  });
  return {
    ads: [...records.values()],
    days: [...adDays.map((r) => toDay(r.adGroupAd!.ad.id, r)), ...pmaxDays.map((r) => toDay(campaignAsAd(r.campaign.id), r))],
  };
}
