import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { canEdit, getMemberFromRequest, unauthorized, viewOnly } from '@/lib/auth/member';
import { prisma } from '@/lib/prisma';
import { ResultRulesSchema } from '@/lib/stats/rules';

const Schema = z.object({ rules: ResultRulesSchema.nullable() });

/** PUT /api/tests/:id/rules { rules }: this test's own result rules, or null to follow the workspace. */
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const member = await getMemberFromRequest(req);
  if (!member) return unauthorized();
  if (!canEdit(member)) return viewOnly();

  const id = z.string().uuid().safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: 'Test not found.' }, { status: 404 });
  const body = Schema.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: 'One of these numbers is outside its allowed range.' }, { status: 400 });

  const { rules } = body.data;
  const { count } = await prisma.test.updateMany({
    where: { id: id.data, organizationId: member.orgId },
    data: { resultRules: rules ?? Prisma.DbNull },
  });
  if (count === 0) return NextResponse.json({ error: 'Test not found.' }, { status: 404 });
  await prisma.auditLog.create({
    data: { organizationId: member.orgId, userId: member.userId, action: 'test.rules', entityType: 'test', entityId: id.data, details: { rules } },
  });
  return NextResponse.json({ rules });
}
