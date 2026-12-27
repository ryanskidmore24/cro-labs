import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { SourceError } from '@/lib/ads/types';
import { canEdit, getMemberFromRequest, unauthorized, viewOnly } from '@/lib/auth/member';
import { testFromIdea } from '@/lib/roadmap/ideas';

const Schema = z.object({ id: z.uuid(), days: z.union([z.literal(30), z.literal(90)]) });

/** POST /api/roadmap/test — makes a draft test from an idea. It never launches one. */
export async function POST(req: NextRequest) {
  const member = await getMemberFromRequest(req);
  if (!member) return unauthorized();
  if (!canEdit(member)) return viewOnly();
  const parsed = Schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Choose an idea.' }, { status: 400 });
  try {
    const test = await testFromIdea(member.orgId, member.userId, parsed.data.id, parsed.data.days);
    return NextResponse.json({ id: test.id, url: test.targetUrl }, { status: 201 });
  } catch (err) {
    if (!(err instanceof SourceError)) console.error('Making a test from an idea failed:', err);
    return NextResponse.json({ error: err instanceof SourceError ? err.message : 'The test could not be made. Please try again.' }, { status: err instanceof SourceError ? 409 : 500 });
  }
}
