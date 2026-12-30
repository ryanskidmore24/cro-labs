import { prisma } from '@/lib/prisma';
import { NextRequest, NextResponse } from 'next/server';
import { TestStatus } from '@prisma/client';
import { z } from 'zod';
import { canEdit, getMemberFromRequest, viewOnly } from '@/lib/auth/member';

const CreateTestSchema = z.object({
  name: z.string().min(1),
  targetUrl: z.string().url().regex(/^https?:\/\//i, 'Must start with http:// or https://'),
  description: z.string().optional(),
  hypothesis: z.string().optional(),
  primaryKpi: z.enum(['CVR', 'REVENUE', 'AOV', 'SUBSCRIPTION_RATE', 'CUSTOM']).default('CVR'),
  deviceTarget: z.enum(['ALL', 'MOBILE', 'DESKTOP', 'TABLET']).default('ALL'),
  trafficPercent: z.number().int().min(1).max(100).default(100),
  effortEstimate: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional(),
});

export async function GET(req: NextRequest) {
  const session = await getMemberFromRequest(req);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const status = z.nativeEnum(TestStatus).safeParse(searchParams.get('status'));

  const tests = await prisma.test.findMany({
    where: {
      organizationId: session.orgId,
      ...(status.success ? { status: status.data } : {}),
    },
    include: {
      results: { orderBy: { computedAt: 'desc' }, take: 1 },
      variants: { select: { id: true, name: true, isControl: true } },
      _count: { select: { events: true } },
    },
    orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }],
  });

  return NextResponse.json({ tests });
}

export async function POST(req: NextRequest) {
  const session = await getMemberFromRequest(req);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!canEdit(session)) return viewOnly();

  try {
    const body = await req.json();
    const data = CreateTestSchema.parse(body);

    const test = await prisma.test.create({
      data: {
        organizationId: session.orgId,
        ownerId: session.userId,
        name: data.name,
        targetUrl: data.targetUrl,
        description: data.description || '',
        hypothesis: data.hypothesis || '',
        primaryKpi: data.primaryKpi,
        deviceTarget: data.deviceTarget,
        trafficPercent: data.trafficPercent,
        effortEstimate: data.effortEstimate || 'MEDIUM',
        status: 'DRAFT',
        trafficSplit: { control: 50, variant: 50 },
        audienceFilters: {},
        priority: 0,
        variants: {
          create: [
            { name: 'Control', isControl: true, trafficWeight: 50, domChanges: [] },
            { name: 'Variant A', isControl: false, trafficWeight: 50, domChanges: [] },
          ],
        },
      },
      include: { variants: true },
    });

    return NextResponse.json(test, { status: 201 });
  } catch (e) {
    if (e instanceof z.ZodError) {
      return NextResponse.json({ error: e.issues }, { status: 400 });
    }
    console.error(e);
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
}
