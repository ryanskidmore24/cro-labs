import { NextRequest, NextResponse } from 'next/server';
import { canEdit, getMemberFromRequest, unauthorized, viewOnly } from '@/lib/auth/member';
import { refreshDue, sourceStatus } from '@/lib/diagnosis/refresh';

export const maxDuration = 300;

/** POST /api/diagnosis/refresh — reads the ad accounts, Search Console and Clarity again. Nothing is changed there. */
export async function POST(req: NextRequest) {
  const member = await getMemberFromRequest(req);
  if (!member) return unauthorized();
  if (!canEdit(member)) return viewOnly();
  await refreshDue(member.orgId, true);
  return NextResponse.json({ sources: await sourceStatus(member.orgId) });
}
