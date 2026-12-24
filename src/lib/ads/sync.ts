import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { freshAccessToken } from '@/lib/integrations';
import { fetchGoogleAds, listGoogleAccounts } from './google';
import { fetchMetaAds, listMetaAccounts } from './meta';
import { AD_PLATFORMS, SourceError, type AdAccount, type AdDay, type AdPlatform } from './types';

/** Both platforms correct recent days after the fact, so those are read again every time. */
const RECHECK_DAYS = 28;
const FIRST_SYNC_DAYS = 90;

const CLIENTS = {
  meta: { list: listMetaAccounts, fetch: fetchMetaAds },
  google: { list: listGoogleAccounts, fetch: fetchGoogleAds },
};

async function connection(organizationId: string, platform: AdPlatform) {
  const { type, name } = AD_PLATFORMS[platform];
  const integration = await prisma.integration.findUnique({ where: { organizationId_type: { organizationId, type } } });
  if (!integration?.enabled) throw new SourceError(`Connect ${name} first.`);
  return integration;
}

export async function listAdAccounts(organizationId: string, platform: AdPlatform): Promise<AdAccount[]> {
  return CLIENTS[platform].list(await freshAccessToken(await connection(organizationId, platform)));
}

/** Remove what was read from an ad account, when it is disconnected or swapped for another. */
export const deleteAds = (organizationId: string, platform: AdPlatform) =>
  prisma.$transaction([
    prisma.adDaily.deleteMany({ where: { organizationId, platform } }),
    prisma.ad.deleteMany({ where: { organizationId, platform } }),
  ]);

/** An ad can appear in two ad groups. Its days are added together. */
function perAdAndDay(days: AdDay[]): AdDay[] {
  const merged = new Map<string, AdDay>();
  for (const d of days) {
    const key = `${d.adId} ${d.date}`;
    const seen = merged.get(key);
    if (seen) {
      seen.spend += d.spend;
      seen.impressions += d.impressions;
      seen.clicks += d.clicks;
    } else merged.set(key, { ...d });
  }
  return [...merged.values()];
}

/** Copies ads and their daily cost from the platform. It never sends anything back. */
export async function syncAds(organizationId: string, platform: AdPlatform, lastSuccess: Date | null): Promise<void> {
  const integration = await connection(organizationId, platform);
  const { accountId, accountName, currency, loginCustomerId } = (integration.metadata ?? {}) as Record<string, string | undefined>;
  if (!accountId) throw new SourceError('Choose which ad account to read, under Integrations.');

  const today = new Date(new Date().toISOString().slice(0, 10));
  const missed = lastSuccess ? Math.ceil((today.getTime() - lastSuccess.getTime()) / 86_400_000) : Infinity;
  const days = Math.min(FIRST_SYNC_DAYS, RECHECK_DAYS + Math.max(0, missed));
  const since = new Date(today.getTime() - days * 86_400_000);

  const account = { id: accountId, name: accountName ?? accountId, currency: currency ?? 'USD', loginCustomerId };
  const data = await CLIENTS[platform].fetch(await freshAccessToken(integration), account, since, today);

  for (let i = 0; i < data.ads.length; i += 200) {
    await prisma.$transaction(
      data.ads.slice(i, i + 200).map(({ id, ...ad }) =>
        prisma.ad.upsert({
          where: { organizationId_platform_id: { organizationId, platform, id } },
          update: ad,
          create: { organizationId, platform, id, ...ad },
        }),
      ),
    );
  }
  await prisma.$transaction([
    prisma.adDaily.deleteMany({ where: { organizationId, platform, date: { gte: since } } }),
    prisma.adDaily.createMany({
      data: perAdAndDay(data.days).map((d) => ({
        ...d, organizationId, platform, date: new Date(d.date), spend: new Prisma.Decimal(d.spend.toFixed(4)),
      })),
    }),
  ]);
}
