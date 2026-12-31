import { NextRequest, NextResponse } from 'next/server';
import { resendConfirmation } from '@/lib/auth/confirm-email';
import { getSessionFromRequest, isCurrent } from '@/lib/auth/session';
import { rateLimiter } from '@/lib/net/rate-limit';
import { requestOrigin } from '@/lib/net/request-origin';
import { prisma } from '@/lib/prisma';

/** GET /api/auth/verify-email?token=…: the link in the email. */
export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get('token');
  const user = token ? await prisma.user.findUnique({ where: { verificationToken: token } }) : null;

  // That page sends people on if the link was already used, and offers a new one if not
  if (!user?.verificationTokenExpiresAt || user.verificationTokenExpiresAt < new Date()) {
    return NextResponse.redirect(new URL('/confirm-email?problem=link', requestOrigin(req)));
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { emailVerified: true, verificationToken: null, verificationTokenExpiresAt: null },
  });

  const isNew = Date.now() - user.createdAt.getTime() < 2 * 86_400_000;
  return NextResponse.redirect(new URL(isNew ? '/onboarding' : '/dashboard', requestOrigin(req)));
}

const withinLimit = rateLimiter(5, 3_600_000);

/** POST /api/auth/verify-email: sends the signed-in person another link. */
export async function POST(req: NextRequest) {
  const session = await getSessionFromRequest(req);
  const user = session && (await prisma.user.findUnique({ where: { id: session.userId }, select: { sessionsValidFrom: true } }));
  if (!user || !isCurrent(session, user)) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
  if (!withinLimit(session.userId)) {
    return NextResponse.json({ error: 'That is a lot of emails. Please try again in an hour.' }, { status: 429 });
  }
  try {
    const result = await resendConfirmation(session.userId);
    if (result === 'wait') return NextResponse.json({ error: 'We just sent one. Wait a minute before asking for another.' }, { status: 429 });
    return NextResponse.json({ confirmed: result === 'confirmed' });
  } catch (err) {
    console.error('Could not send the confirmation email:', err);
    return NextResponse.json({ error: 'The email could not be sent. Please try again.' }, { status: 502 });
  }
}
