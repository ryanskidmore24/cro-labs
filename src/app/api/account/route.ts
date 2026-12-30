import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getMemberFromRequest, unauthorized } from '@/lib/auth/member';
import { clearSessionCookie } from '@/lib/auth/session';
import { DeleteAccountError, deleteLogin, deleteWorkspace } from '@/lib/data/delete-account';
import { prisma } from '@/lib/prisma';

export const maxDuration = 300;

const Schema = z.object({ what: z.enum(['workspace', 'login']), confirm: z.string() });

/**
 * DELETE /api/account. Owners delete the workspace, everyone else only their own
 * login. "confirm" is the workspace name or email address, typed by the person.
 */
export async function DELETE(req: NextRequest) {
  const member = await getMemberFromRequest(req);
  if (!member) return unauthorized();

  const parsed = Schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid data' }, { status: 400 });
  const { what, confirm } = parsed.data;

  try {
    if (what === 'workspace') {
      if (member.orgRole !== 'OWNER') return NextResponse.json({ error: 'Only the owner can delete the workspace.' }, { status: 403 });
      const org = await prisma.organization.findUniqueOrThrow({ where: { id: member.orgId }, select: { name: true } });
      if (confirm.trim() !== org.name.trim()) return NextResponse.json({ error: 'That is not the name of this workspace.' }, { status: 400 });
      await deleteWorkspace(member.orgId);
    } else {
      if (confirm.trim().toLowerCase() !== member.email.toLowerCase()) return NextResponse.json({ error: 'That is not your email address.' }, { status: 400 });
      await deleteLogin(member);
    }
  } catch (err) {
    if (err instanceof DeleteAccountError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error('Deleting an account failed:', err);
    return NextResponse.json({ error: 'It could not be deleted. Please try again.' }, { status: 500 });
  }

  const response = NextResponse.json({ ok: true });
  clearSessionCookie(response);
  return response;
}
