import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getSessionFromRequest, createSession, isCurrent, setSessionCookie } from '@/lib/auth/session';
import { hashPassword } from '@/lib/auth/password';

const Schema = z.object({
  token: z.string().min(1),
  name: z.string().min(1).optional(),
  password: z.string().min(8).optional(),
});

export async function POST(req: NextRequest) {
  const parsed = Schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid data' }, { status: 400 });

  const { token, name, password } = parsed.data;

  const invite = await prisma.orgInvite.findUnique({ where: { token } });
  if (!invite || invite.expiresAt < new Date()) {
    return NextResponse.json({ error: 'Invite link is invalid or has expired.' }, { status: 400 });
  }

  const session = await getSessionFromRequest(req);
  let userId: string;

  const existingUser = await prisma.user.findUnique({ where: { email: invite.email } });

  if (existingUser) {
    // The link alone is not enough to sign in as someone who already has an account.
    if (session?.userId !== existingUser.id || !isCurrent(session, existingUser)) {
      return NextResponse.json(
        { error: `Sign in as ${invite.email} to accept this invite.`, signInRequired: true },
        { status: 401 },
      );
    }
    userId = existingUser.id;
    // The invite went to their address, so it confirms that too
    if (!existingUser.emailVerified) await prisma.user.update({ where: { id: userId }, data: { emailVerified: true } });
  } else {
    // Create account for new user
    if (!name || !password) {
      return NextResponse.json({ error: 'Name and password are required for new accounts.' }, { status: 400 });
    }
    const passwordHash = await hashPassword(password);
    const newUser = await prisma.user.create({
      data: { email: invite.email, name, passwordHash, emailVerified: true },
    });
    userId = newUser.id;
  }

  // Someone who is already a member keeps their current role
  const membership = await prisma.organizationMember.upsert({
    where: { organizationId_userId: { organizationId: invite.organizationId, userId } },
    update: {},
    create: { organizationId: invite.organizationId, userId, role: invite.role },
  });

  // Delete the invite
  await prisma.orgInvite.delete({ where: { token } });

  // Issue a session for the invited user
  const jwtToken = await createSession({
    userId,
    orgId: invite.organizationId,
    email: invite.email,
    orgRole: membership.role,
  });

  const response = NextResponse.json({ ok: true });
  setSessionCookie(response, jwtToken);
  return response;
}
