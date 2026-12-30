import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getMemberFromRequest, unauthorized } from '@/lib/auth/member';

export async function GET(req: NextRequest) {
  const member = await getMemberFromRequest(req);
  if (!member) return unauthorized();

  const signals = await prisma.frictionSignal.findMany({
    where: { organizationId: member.orgId, resolvedAt: null },
    orderBy: [{ severity: 'desc' }, { detectedAt: 'desc' }],
    take: 50,
  });

  const hypotheses = await prisma.hypothesis.findMany({
    where: {
      organizationId: member.orgId,
      OR: signals.map((s) => ({ evidenceData: { path: ['signalId'], equals: s.id } })),
    },
    orderBy: { createdAt: 'desc' },
  });

  return NextResponse.json({
    signals: signals.map((signal) => ({
      ...signal,
      hypotheses: hypotheses
        .filter((h) => (h.evidenceData as { signalId?: string } | null)?.signalId === signal.id)
        .map(({ id, suggestedChange, predictedLift, effort }) => ({ id, suggestedChange, predictedLift, effort })),
    })),
  });
}
