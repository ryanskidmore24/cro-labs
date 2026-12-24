import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { canEdit, getMemberFromRequest, unauthorized, viewOnly } from '@/lib/auth/member';
import { prisma } from '@/lib/prisma';

const Schema = z.object({
  platform: z.enum(['meta', 'google']),
  adId: z.string().min(1).max(100),
  angle: z.string().trim().max(80),
});

/** PUT /api/diagnosis/angle — a person's own name for what an ad promises. Kept here only, never sent to the ad platform. */
export async function PUT(req: NextRequest) {
  const member = await getMemberFromRequest(req);
  if (!member) return unauthorized();
  if (!canEdit(member)) return viewOnly();
  const parsed = Schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'An angle can have up to 80 characters.' }, { status: 400 });
  const { platform, adId, angle } = parsed.data;
  const { count } = await prisma.ad.updateMany({ where: { organizationId: member.orgId, platform, id: adId }, data: { angle: angle || null } });
  return count ? NextResponse.json({ success: true }) : NextResponse.json({ error: 'Not found' }, { status: 404 });
}
