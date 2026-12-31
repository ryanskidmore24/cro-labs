import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { PLANS } from './plans';

export async function hasAi(organizationId: string): Promise<boolean> {
  const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { plan: true } });
  return !!org && PLANS[org.plan].ai;
}

/** For API routes that call an AI model: the answer to send if the plan doesn't include that, or null to go on. */
export async function aiNotIncluded(organizationId: string): Promise<NextResponse | null> {
  if (await hasAi(organizationId)) return null;
  return NextResponse.json(
    { error: 'AI is part of the Pro and Team plans. An owner or admin can upgrade under Settings → Billing.' },
    { status: 403 },
  );
}
