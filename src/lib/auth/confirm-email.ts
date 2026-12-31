import { generateToken } from '@/lib/auth/tokens';
import { sendVerificationEmail } from '@/lib/email';
import { prisma } from '@/lib/prisma';

const LINK_LASTS = 24 * 3_600_000;
const RESEND_AFTER = 60_000;

/** Development and preview copies can't send email, so nobody could get in there. */
export const mustConfirmEmail = () => process.env.NODE_ENV === 'production' && process.env.VERCEL_ENV !== 'preview';

export const newConfirmation = () => ({
  verificationToken: generateToken(),
  verificationTokenExpiresAt: new Date(Date.now() + LINK_LASTS),
});

/** Sends another link. The one before stops working. */
export async function resendConfirmation(userId: string): Promise<'sent' | 'confirmed' | 'wait'> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || user.emailVerified) return 'confirmed';
  const before = user.verificationTokenExpiresAt;
  if (before && Date.now() - (before.getTime() - LINK_LASTS) < RESEND_AFTER) return 'wait';

  const next = newConfirmation();
  // Only if nothing changed meanwhile, so that two clicks send one email
  const { count } = await prisma.user.updateMany({
    where: { id: userId, emailVerified: false, verificationToken: user.verificationToken },
    data: next,
  });
  if (count === 0) return 'wait';
  try {
    await sendVerificationEmail(user.email, user.name ?? '', next.verificationToken);
  } catch (err) {
    // Keep the earlier link, and let them try again right away
    await prisma.user.updateMany({
      where: { id: userId, verificationToken: next.verificationToken },
      data: { verificationToken: user.verificationToken, verificationTokenExpiresAt: before },
    });
    throw err;
  }
  return 'sent';
}
