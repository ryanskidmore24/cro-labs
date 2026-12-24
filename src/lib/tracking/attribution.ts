import { CLICK_IDS, WITHHELD, type Landing } from './landing';

/** Works out where a visit came from. The rules live here so the script on stores stays small. */

type Platform = 'meta' | 'google' | 'tiktok' | 'microsoft';

export const CHANNELS = {
  paid_social: 'Paid social',
  paid_search: 'Paid search',
  paid_other: 'Other paid',
  email: 'Email',
  sms: 'SMS',
  affiliate: 'Affiliate',
  organic_search: 'Organic search',
  organic_social: 'Organic social',
  ai_assistant: 'AI assistants',
  referral: 'Referral',
  other_campaign: 'Other tagged links',
  direct: 'Direct',
} as const;
export type Channel = keyof typeof CHANNELS;

const SEARCH = /(^|\.)(google|bing|duckduckgo|ecosia|qwant|startpage|baidu|naver)\.[a-z.]+$|(^|\.)(search\.yahoo|search\.brave)\.com$|(^|\.)yandex\.[a-z]+$/;
const SOCIAL = /(^|\.)(facebook|instagram|threads|tiktok|pinterest|reddit|linkedin|youtube|snapchat|twitter|x)\.(com|net)$|^(t\.co|lnkd\.in|pin\.it|youtu\.be)$/;
const ASSISTANT = /(^|\.)(chatgpt|perplexity|claude|openai)\.(com|ai)$|^(gemini\.google|copilot\.microsoft)\.com$/;

const SOURCES: Array<[RegExp, Platform]> = [
  [/^(meta|facebook|fb|instagram|ig|threads|msg|an)$/, 'meta'],
  [/^(google|adwords|youtube)$/, 'google'],
  [/^tiktok$/, 'tiktok'],
  [/^(bing|microsoft)$/, 'microsoft'],
];

const id = (value: string | undefined) => (value && /^\d{1,30}$/.test(value) ? value : null);

export function attribute({ referrer, params: p }: Landing) {
  const source = p.utm_source?.toLowerCase() ?? '';
  const medium = p.utm_medium?.toLowerCase() ?? '';
  const host = referrer?.split('/')[0].toLowerCase() ?? '';

  // Facebook adds fbclid to every link, paid or not, so it says "Meta" but not "ad".
  const adClick: Platform | null = p.gclid || p.gbraid || p.wbraid ? 'google' : p.ttclid ? 'tiktok' : p.msclkid ? 'microsoft' : null;
  const platform = adClick ?? SOURCES.find(([name]) => name.test(source))?.[1] ?? (p.fbclid ? 'meta' : null);
  const paid = !!adClick || !!id(p.adid) || /^(cpc|ppc|cpm|cpv|paid|paid[-_ ]?\w+|\w+[-_ ]paid|display)$/.test(medium);

  let channel: Channel;
  if (paid) {
    if (platform === 'meta' || platform === 'tiktok' || /social/.test(medium)) channel = 'paid_social';
    else if (platform === 'google' || platform === 'microsoft') channel = /^[du]$|^ytv$|^vp$/.test(p.net ?? '') ? 'paid_other' : 'paid_search';
    else channel = /search/.test(medium) ? 'paid_search' : 'paid_other';
  } else if (/^(sms|text)$/.test(medium)) channel = 'sms';
  else if (/^e-?mail$/.test(medium) || /^(klaviyo|mailchimp|omnisend)$/.test(source)) channel = 'email';
  else if (/^affiliates?$/.test(medium)) channel = 'affiliate';
  else if (ASSISTANT.test(host) || ASSISTANT.test(source)) channel = 'ai_assistant';
  else if (medium === 'organic' || (!source && SEARCH.test(host))) channel = 'organic_search';
  else if (/social/.test(medium) || platform === 'meta' || platform === 'tiktok' || (!source && SOCIAL.test(host))) channel = 'organic_social';
  else if (source || medium || p.utm_campaign) channel = 'other_campaign';
  else channel = host ? 'referral' : 'direct';

  // Google's suggested tags carry its campaign and ad IDs in utm_campaign and utm_content.
  const google = paid && platform === 'google';
  const clickIds = CLICK_IDS.filter((name) => p[name] && p[name] !== WITHHELD).map((name) => [name, p[name]] as const);

  return {
    channel,
    platform: paid || p.fbclid ? platform : null,
    utmSource: p.utm_source ?? null,
    utmMedium: p.utm_medium ?? null,
    utmCampaign: p.utm_campaign ?? null,
    utmContent: p.utm_content ?? null,
    utmTerm: p.utm_term ?? null,
    campaignId: id(p.cid) ?? (google ? id(p.utm_campaign) : null),
    adGroupId: id(p.asid) ?? id(p.agid),
    adId: id(p.adid) ?? (google ? id(p.utm_content) : null),
    placement: p.plc ?? null,
    matchType: p.mt ?? null,
    network: p.net ?? null,
    clickIds: clickIds.length > 0 ? Object.fromEntries(clickIds) : undefined,
  };
}
