import type { Integration, IntegrationType, Prisma } from '@prisma/client';
import { syncAds } from '@/lib/ads/sync';
import { SourceError } from '@/lib/ads/types';
import { freshAccessToken } from '@/lib/integrations';
import { fetchClarity, type ClaritySnapshot } from '@/lib/integrations/clarity-client';
import { getPageQueries } from '@/lib/integrations/search-console-client';
import { mergeMetadata } from '@/lib/integrations/store';
import { prisma } from '@/lib/prisma';
import { safePath } from '@/lib/tracking/landing';

/** Everything the diagnosis reads from outside, and how old it may get. Clarity allows only 10 reads a day, two per refresh. */
const HOUR = 3_600_000;
export const SOURCES = {
  META_ADS: { name: 'Meta Ads', maxAge: 6 * HOUR, minAge: 60_000 },
  GOOGLE_ADS: { name: 'Google Ads', maxAge: 6 * HOUR, minAge: 60_000 },
  SEARCH_CONSOLE: { name: 'Search Console', maxAge: 24 * HOUR, minAge: 60_000 },
  CLARITY: { name: 'Clarity', maxAge: 12 * HOUR, minAge: 6 * HOUR },
} satisfies Partial<Record<IntegrationType, { name: string; maxAge: number; minAge: number }>>;
export type Source = keyof typeof SOURCES;

interface Refresh {
  /** The last attempt. */
  at: string;
  /** The last attempt that worked. */
  ok: string | null;
  error: string | null;
}

export interface SourceStatus extends Partial<Refresh> {
  type: Source;
  name: string;
  accountName: string | null;
  currency: string | null;
}

type Metadata = { refresh?: Refresh | null; accountName?: string; currency?: string; siteUrl?: string; clarity?: ClaritySnapshot };
const metadataOf = (row: Integration) => (row.metadata ?? {}) as unknown as Metadata;

async function saveSearchQueries(organizationId: string, row: Integration) {
  const { siteUrl } = metadataOf(row);
  if (!siteUrl) throw new SourceError('Enter your site’s address for Search Console, under Integrations.');
  const now = Date.now();
  const day = (daysAgo: number) => new Date(now - daysAgo * 86_400_000).toISOString().slice(0, 10);

  let found;
  try {
    found = await getPageQueries(siteUrl, { startDate: day(28), endDate: day(1) }, await freshAccessToken(row));
  } catch (err) {
    const status = (err as { status?: number; code?: number }).status ?? Number((err as { code?: number }).code);
    console.error(`Search Console request failed with status ${status}`);
    throw new SourceError(
      status === 403 || status === 404 || status === 400
        ? 'Search Console refused this site. Check that the site address under Integrations matches the property exactly.'
        : 'Search Console did not answer as expected. Please try again later.',
    );
  }

  // The same page can be listed under http, https and www
  const merged = new Map<string, { path: string; query: string; clicks: number; impressions: number; weighted: number }>();
  for (const r of found) {
    let path: string;
    try { path = safePath(new URL(r.page).pathname); } catch { continue; }
    if (/@/.test(r.query)) continue;
    const key = `${path}\n${r.query}`;
    const seen = merged.get(key) ?? { path, query: r.query, clicks: 0, impressions: 0, weighted: 0 };
    seen.clicks += r.clicks;
    seen.impressions += r.impressions;
    seen.weighted += r.position * r.impressions;
    merged.set(key, seen);
  }
  await prisma.$transaction([
    prisma.searchQueryPage.deleteMany({ where: { organizationId } }),
    prisma.searchQueryPage.createMany({
      data: [...merged.values()].map(({ weighted, ...r }) => ({ organizationId, ...r, position: r.impressions ? weighted / r.impressions : 0 })),
    }),
  ]);
}

/** Reads one source again. What went wrong is kept with the integration and shown on the page. */
export async function refreshSource(organizationId: string, type: Source): Promise<Refresh | null> {
  const row = await prisma.integration.findUnique({ where: { organizationId_type: { organizationId, type } } });
  if (!row?.enabled) return null;
  const last = metadataOf(row).refresh;
  const result: Refresh = { at: new Date().toISOString(), ok: last?.ok ?? null, error: null };
  // Written first, so that two open pages do not both start the same work
  await mergeMetadata(organizationId, type, { refresh: { ...result, error: last?.error ?? null } });

  let extra: Prisma.InputJsonObject = {};
  try {
    if (type === 'META_ADS') await syncAds(organizationId, 'meta', last?.ok ? new Date(last.ok) : null);
    if (type === 'GOOGLE_ADS') await syncAds(organizationId, 'google', last?.ok ? new Date(last.ok) : null);
    if (type === 'SEARCH_CONSOLE') await saveSearchQueries(organizationId, row);
    if (type === 'CLARITY') extra = { clarity: (await fetchClarity(await freshAccessToken(row))) as unknown as Prisma.InputJsonObject };
    result.ok = result.at;
  } catch (err) {
    if (!(err instanceof SourceError)) console.error(`Could not refresh ${type}:`, err instanceof Error ? err.message : 'unknown');
    result.error = err instanceof SourceError ? err.message : `${SOURCES[type].name} could not be read. Please try again later.`;
  }
  await mergeMetadata(organizationId, type, { ...extra, refresh: { ...result } });
  return result;
}

const connected = (organizationId: string) =>
  prisma.integration.findMany({ where: { organizationId, enabled: true, type: { in: Object.keys(SOURCES) as Source[] } } });

/** Refreshes what is due. `now` is for the button: it only skips what was read moments ago. */
export async function refreshDue(organizationId: string, now = false): Promise<void> {
  const due = (await connected(organizationId)).filter((row) => {
    const { maxAge, minAge } = SOURCES[row.type as Source];
    const last = metadataOf(row).refresh;
    return !last || Date.now() - Date.parse(last.at) > (now && !(row.type === 'CLARITY' && last.error) ? minAge : maxAge);
  });
  await Promise.all(due.map((row) => refreshSource(organizationId, row.type as Source)));
}

export async function sourceStatus(organizationId: string): Promise<SourceStatus[]> {
  return (await connected(organizationId)).map((row) => {
    const { refresh, accountName, currency } = metadataOf(row);
    const type = row.type as Source;
    return { type, name: SOURCES[type].name, accountName: accountName ?? null, currency: currency ?? null, ...refresh };
  });
}

/** The last totals from Clarity. Reads them now only if there are none yet, because of its daily limit. */
export async function claritySnapshot(organizationId: string, { fetchIfMissing = false } = {}) {
  const read = async () => {
    const row = await prisma.integration.findUnique({ where: { organizationId_type: { organizationId, type: 'CLARITY' } } });
    const { clarity, refresh } = row?.enabled ? metadataOf(row) : {};
    return clarity ? { ...clarity, at: refresh?.ok ?? null } : null;
  };
  const saved = await read();
  if (saved || !fetchIfMissing) return saved;
  await refreshSource(organizationId, 'CLARITY');
  return read();
}
