import { NextRequest, NextResponse } from 'next/server';
import { redirect } from 'next/navigation';
import type { OrgRole } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getSession, getSessionFromRequest, isCurrent, type SessionPayload } from './session';

export interface MemberSession {
  userId: string;
  orgId: string;
  email: string;
  orgRole: OrgRole;
}

/**
 * The session cookie lasts 30 days and only says who someone was when they
 * signed in. Check the membership table every time, so that removing someone
 * from a team, changing their role or resetting a password takes effect immediately.
 *
 * Someone who has not confirmed their email address is not a member yet.
 */
async function verifyMembership(session: SessionPayload | null): Promise<MemberSession | 'unconfirmed' | null> {
  if (!session?.userId || !session.orgId) return null;
  const membership = await prisma.organizationMember.findUnique({
    where: { organizationId_userId: { organizationId: session.orgId, userId: session.userId } },
    select: { role: true, user: { select: { emailVerified: true, sessionsValidFrom: true } } },
  });
  if (!membership || !isCurrent(session, membership.user)) return null;
  if (!membership.user.emailVerified) return 'unconfirmed';
  return { userId: session.userId, orgId: session.orgId, email: session.email, orgRole: membership.role };
}

/** For API routes. */
export async function getMemberFromRequest(req: NextRequest): Promise<MemberSession | null> {
  const member = await verifyMembership(await getSessionFromRequest(req));
  return member === 'unconfirmed' ? null : member;
}

/** For server-rendered pages. Sends people who have not confirmed their email address to the page that asks for it. */
export async function getMember(): Promise<MemberSession | null> {
  const member = await verifyMembership(await getSession());
  if (member === 'unconfirmed') redirect('/confirm-email');
  return member;
}

/** Viewers can look but not change tests, variants or integrations. */
export function canEdit(member: MemberSession): boolean {
  return member.orgRole !== 'VIEWER';
}

export const unauthorized = () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

export const viewOnly = () =>
  NextResponse.json({ error: 'Your role is view-only. Ask an admin for edit access.' }, { status: 403 });
