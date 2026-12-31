import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { SourceError } from '@/lib/ads/types';
import { canEdit, getMemberFromRequest, unauthorized, viewOnly } from '@/lib/auth/member';
import { aiNotIncluded } from '@/lib/billing/ai';
import { comparePromise } from '@/lib/diagnosis/promise';

export const maxDuration = 120;

const Schema = z.object({
  platform: z.enum(['meta', 'google']),
  adId: z.string().min(1).max(100),
  path: z.string().startsWith('/').max(500),
});

/** POST /api/diagnosis/promise — asks the AI whether a landing page opens with what the ad promised. */
export async function POST(req: NextRequest) {
  const member = await getMemberFromRequest(req);
  if (!member) return unauthorized();
  if (!canEdit(member)) return viewOnly();
  const refused = await aiNotIncluded(member.orgId);
  if (refused) return refused;
  const parsed = Schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Choose an ad and a page.' }, { status: 400 });

  try {
    const { platform, adId, path } = parsed.data;
    const { id } = await comparePromise(member.orgId, platform, adId, path, member.userId);
    return NextResponse.json({ id });
  } catch (err) {
    if (!(err instanceof SourceError)) console.error('Promise comparison failed:', err);
    return NextResponse.json({ error: err instanceof SourceError ? err.message : 'The comparison did not finish. Please try again.' }, { status: 502 });
  }
}
