import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { SourceError } from '@/lib/ads/types';
import { getMemberFromRequest, unauthorized } from '@/lib/auth/member';
import { aiNotIncluded } from '@/lib/billing/ai';
import { rateLimiter } from '@/lib/net/rate-limit';
import { askAboutStore } from '@/lib/roadmap/ask';

export const maxDuration = 120;

const Schema = z.object({ query: z.string().trim().min(3).max(1000) });
const withinLimit = rateLimiter(20, 10 * 60_000);

/** POST /api/ai/query — answers a question from the account's own numbers. */
export async function POST(req: NextRequest) {
  const member = await getMemberFromRequest(req);
  if (!member) return unauthorized();
  const refused = await aiNotIncluded(member.orgId);
  if (refused) return refused;
  const parsed = Schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Write a question first.' }, { status: 400 });
  if (!withinLimit(member.orgId)) return NextResponse.json({ error: 'That is a lot of questions at once. Please wait a few minutes.' }, { status: 429 });
  try {
    return NextResponse.json({ answer: await askAboutStore(member.orgId, parsed.data.query) });
  } catch (err) {
    if (!(err instanceof SourceError)) console.error('Query failed:', err);
    return NextResponse.json({ error: err instanceof SourceError ? err.message : 'That question could not be answered. Please try again.' }, { status: 502 });
  }
}
