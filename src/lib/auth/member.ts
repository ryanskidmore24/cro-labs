import { NextRequest, NextResponse } from 'next/server';
import type { OrgRole } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getSession, getSessionFromRequest, type SessionPayload } from './session';

export interface MemberSession {
  userId: string;
  orgId: string;
  email: string;
  orgRole: OrgRole;
}

/**
 * The session cookie lasts 30 days and only says who someone was when they
 * signed in. Check the membership table every time, so that removing someone
 * from a team or changing their role takes effect immediately.
 */
async function verifyMembership(session: SessionPayload | null): Promise<MemberSession | null> {
  if (!session?.userId || !session.orgId) return null;
  const membership = await prisma.organizationMember.findUnique({
    where: { organizationId_userId: { organizationId: session.orgId, userId: session.userId } },
    select: { role: true },
  });
  if (!membership) return null;
  return { userId: session.userId, orgId: session.orgId, email: session.email, orgRole: membership.role };
}

/** For API routes. */
export async function getMemberFromRequest(req: NextRequest): Promise<MemberSession | null> {
  return verifyMembership(await getSessionFromRequest(req));
}

/** For server-rendered pages. */
export async function getMember(): Promise<MemberSession | null> {
  return verifyMembership(await getSession());
}

/** Viewers can look but not change tests, variants or integrations. */
export function canEdit(member: MemberSession): boolean {
  return member.orgRole !== 'VIEWER';
}

export const unauthorized = () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

export const viewOnly = () =>
  NextResponse.json({ error: 'Your role is view-only. Ask an admin for edit access.' }, { status: 403 });
