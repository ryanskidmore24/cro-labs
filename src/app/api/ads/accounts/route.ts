import { after, NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { deleteAds, listAdAccounts } from '@/lib/ads/sync';
import { AD_PLATFORMS, SourceError, type AdPlatform } from '@/lib/ads/types';
import { canEdit, getMemberFromRequest, unauthorized, viewOnly } from '@/lib/auth/member';
import { refreshSource } from '@/lib/diagnosis/refresh';
import { mergeMetadata } from '@/lib/integrations/store';
import { prisma } from '@/lib/prisma';

export const maxDuration = 300;

const Platform = z.enum(Object.keys(AD_PLATFORMS) as [AdPlatform, ...AdPlatform[]]);
const problem = (err: unknown) => {
  if (!(err instanceof SourceError)) console.error('Could not list ad accounts:', err);
  return NextResponse.json({ error: err instanceof SourceError ? err.message : 'The ad accounts could not be loaded. Please try again.' }, { status: 502 });
};

/** GET /api/ads/accounts?platform=meta|google — the ad accounts this sign-in can read. */
export async function GET(req: NextRequest) {
  const member = await getMemberFromRequest(req);
  if (!member) return unauthorized();
  if (!canEdit(member)) return viewOnly();
  const platform = Platform.safeParse(req.nextUrl.searchParams.get('platform'));
  if (!platform.success) return NextResponse.json({ error: 'Unknown platform' }, { status: 400 });

  try {
    const accounts = await listAdAccounts(member.orgId, platform.data);
    return NextResponse.json({ accounts: accounts.map(({ id, name, currency }) => ({ id, name, currency })) });
  } catch (err) {
    return problem(err);
  }
}

/** POST /api/ads/accounts {platform, accountId} — chooses the one account to read, and reads it. */
export async function POST(req: NextRequest) {
  const member = await getMemberFromRequest(req);
  if (!member) return unauthorized();
  if (!canEdit(member)) return viewOnly();
  const parsed = z.object({ platform: Platform, accountId: z.string().regex(/^\d{1,30}$/) }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Choose an ad account.' }, { status: 400 });
  const { platform, accountId } = parsed.data;
  const { type } = AD_PLATFORMS[platform];

  try {
    // Only an account from this sign-in's own list, never whatever ID the browser sends
    const account = (await listAdAccounts(member.orgId, platform)).find((a) => a.id === accountId);
    if (!account) return NextResponse.json({ error: 'This sign-in cannot read that ad account.' }, { status: 400 });

    const before = await prisma.integration.findUnique({ where: { organizationId_type: { organizationId: member.orgId, type } } });
    if ((before?.metadata as { accountId?: string } | null)?.accountId !== accountId) await deleteAds(member.orgId, platform);
    await mergeMetadata(member.orgId, type, {
      accountId, accountName: account.name, currency: account.currency, loginCustomerId: account.loginCustomerId ?? null, refresh: null,
    });
    after(() => refreshSource(member.orgId, type));
    return NextResponse.json({ account: { id: account.id, name: account.name } });
  } catch (err) {
    return problem(err);
  }
}
