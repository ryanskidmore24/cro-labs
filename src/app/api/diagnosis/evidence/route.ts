import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { canEdit, getMemberFromRequest, unauthorized, viewOnly } from '@/lib/auth/member';
import { prisma } from '@/lib/prisma';

/** What a person can add. An AI guess can only come from the comparison itself, and "measured" only from the numbers. */
const Schema = z.object({
  kind: z.enum(['RECORDINGS', 'CUSTOMERS']),
  path: z.string().startsWith('/').max(500),
  text: z.string().trim().min(3, 'Write what happened.').max(1000)
    .refine((t) => !/[\w.+-]+@[\w-]+\.\w/.test(t), 'Leave out names and email addresses.'),
  sampleSize: z.number().int().min(1, 'Enter how many.').max(1_000_000),
  url: z.url({ protocol: /^https?$/, error: 'Enter a link to the evidence, starting with https://' }).max(2000),
});

export async function POST(req: NextRequest) {
  const member = await getMemberFromRequest(req);
  if (!member) return unauthorized();
  if (!canEdit(member)) return viewOnly();
  const parsed = Schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid data' }, { status: 400 });
  const { id } = await prisma.evidence.create({ data: { ...parsed.data, organizationId: member.orgId, createdById: member.userId } });
  return NextResponse.json({ id }, { status: 201 });
}

export async function DELETE(req: NextRequest) {
  const member = await getMemberFromRequest(req);
  if (!member) return unauthorized();
  if (!canEdit(member)) return viewOnly();
  const id = z.uuid().safeParse(req.nextUrl.searchParams.get('id'));
  if (!id.success) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const { count } = await prisma.evidence.deleteMany({ where: { id: id.data, organizationId: member.orgId } });
  return count ? NextResponse.json({ success: true }) : NextResponse.json({ error: 'Not found' }, { status: 404 });
}
