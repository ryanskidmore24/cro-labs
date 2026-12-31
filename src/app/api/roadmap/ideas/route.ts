import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { SourceError } from '@/lib/ads/types';
import { canEdit, getMemberFromRequest, unauthorized, viewOnly } from '@/lib/auth/member';
import { aiNotIncluded } from '@/lib/billing/ai';
import { rateLimiter } from '@/lib/net/rate-limit';
import { prisma } from '@/lib/prisma';
import { writeIdeas } from '@/lib/roadmap/ideas';

export const maxDuration = 180;

const Write = z.object({ opportunity: z.string().min(3).max(600), days: z.union([z.literal(30), z.literal(90)]) });
const Change = z.object({ id: z.uuid(), effort: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional(), status: z.enum(['DISMISSED', 'DONE']).optional() })
  .refine((c) => c.effort || c.status);
const withinLimit = rateLimiter(20, 10 * 60_000);

/** POST /api/roadmap/ideas — has the AI write ideas for one opportunity. */
export async function POST(req: NextRequest) {
  const member = await getMemberFromRequest(req);
  if (!member) return unauthorized();
  if (!canEdit(member)) return viewOnly();
  const refused = await aiNotIncluded(member.orgId);
  if (refused) return refused;
  const parsed = Write.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Choose something from the roadmap.' }, { status: 400 });
  if (!withinLimit(member.orgId)) return NextResponse.json({ error: 'That is a lot of ideas at once. Please wait a few minutes.' }, { status: 429 });

  try {
    const ideas = await writeIdeas(member.orgId, parsed.data.opportunity, parsed.data.days);
    return NextResponse.json({ ideas: ideas.map(({ id, title }) => ({ id, title })) });
  } catch (err) {
    if (!(err instanceof SourceError)) console.error('Writing ideas failed:', err);
    return NextResponse.json({ error: err instanceof SourceError ? err.message : 'No ideas could be written. Please try again.' }, { status: 502 });
  }
}

/** PATCH /api/roadmap/ideas — corrects the effort of an open idea, dismisses it or marks it done. */
export async function PATCH(req: NextRequest) {
  const member = await getMemberFromRequest(req);
  if (!member) return unauthorized();
  if (!canEdit(member)) return viewOnly();
  const parsed = Change.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Nothing to change.' }, { status: 400 });
  const { id, ...data } = parsed.data;
  const { count } = await prisma.roadmapIdea.updateMany({ where: { id, organizationId: member.orgId, status: 'OPEN' }, data });
  return count ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'This idea was already used or removed.' }, { status: 404 });
}
