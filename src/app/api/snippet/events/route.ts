import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { countedVisitors, isFull, visitorUsage } from '@/lib/billing/visitors';
import { prisma } from '@/lib/prisma';
import { isOutsideUS } from '@/lib/net/region';
import { rateLimiter } from '@/lib/net/rate-limit';
import { assignVariant } from '@/lib/experiments/bucketing';

const EventSchema = z.object({
  testId: z.string().uuid(),
  variantId: z.string().uuid(),
  visitorId: z.string().min(1).max(128),
  sessionId: z.string().min(1).max(128),
  eventType: z.enum(['IMPRESSION', 'CLICK', 'FORM_SUBMIT']),
  eventData: z
    .record(z.string(), z.unknown())
    .refine((data) => JSON.stringify(data).length <= 4096, 'eventData is too large')
    .optional()
    .nullable(),
  pageUrl: z.string().max(2048).optional().nullable(),
  device: z.string().max(32).optional().nullable(),
  source: z.string().max(128).optional().nullable(),
  timestamp: z.number().optional(),
});

const BatchSchema = z.object({
  events: z.array(EventSchema).min(1).max(100),
  key: z.string().min(1).max(128),
});

type EventInput = z.infer<typeof EventSchema>;

const checkRateLimit = rateLimiter(50, 10_000);

export async function POST(request: NextRequest) {
  if (isOutsideUS(request.headers)) return NextResponse.json({ received: 0 }, { headers: corsHeaders() });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400, headers: corsHeaders() });
  }

  const parsed = BatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', details: parsed.error.issues },
      { status: 400, headers: corsHeaders() },
    );
  }

  const { events, key } = parsed.data;

  const visitorIds = new Set(events.map((e) => e.visitorId));
  for (const vid of visitorIds) {
    if (!checkRateLimit(vid)) {
      return NextResponse.json({ error: 'Rate limit exceeded' }, { status: 429, headers: corsHeaders() });
    }
  }

  try {
    const deduped = deduplicateEvents(await keepGenuineEvents(key, events));
    if (deduped.length === 0) {
      return NextResponse.json({ received: 0 }, { status: 200, headers: corsHeaders() });
    }

    const result = await prisma.testEvent.createMany({
      data: deduped.map((event) => ({
        testId: event.testId,
        variantId: event.variantId,
        visitorId: event.visitorId,
        sessionId: event.sessionId,
        eventType: event.eventType,
        eventData: (event.eventData as Prisma.InputJsonObject | null) ?? undefined,
        pageUrl: event.pageUrl ?? undefined,
        device: event.device ?? undefined,
        source: event.source ?? undefined,
      })),
    });

    return NextResponse.json({ received: result.count }, { status: 200, headers: corsHeaders() });
  } catch (err) {
    console.error('[snippet/events] Insert error:', err);
    return NextResponse.json({ error: 'Failed to record events' }, { status: 500, headers: corsHeaders() });
  }
}

export async function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: { ...corsHeaders(), 'Access-Control-Max-Age': '86400' },
  });
}

function corsHeaders(): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
}

/**
 * Keep only events for this account's running tests, with the variant that
 * visitor is really assigned. The account key is public, so someone determined
 * can still invent visitors, but they can't touch other accounts, invent
 * variants, or steer invented visitors into the variant they want to win.
 */
async function keepGenuineEvents(key: string, events: EventInput[]): Promise<EventInput[]> {
  const tests = await prisma.test.findMany({
    where: {
      id: { in: [...new Set(events.map((e) => e.testId))] },
      status: 'RUNNING',
      organization: { publicKey: key },
    },
    select: { id: true, trafficPercent: true, organization: { select: { id: true, plan: true } }, variants: { select: { id: true, trafficWeight: true } } },
  });
  const byId = new Map(
    tests.map((t) => [t.id, { ...t, variants: t.variants.map((v) => ({ id: v.id, weight: v.trafficWeight })) }]),
  );
  const genuine = events.filter((event) => {
    const test = byId.get(event.testId);
    return !!test && assignVariant(event.visitorId, test)?.id === event.variantId;
  });
  if (genuine.length === 0) return genuine;

  // Over the plan's limit, only visitors whose visits are recorded too. Others would lower every conversion rate.
  const { id, plan } = tests[0].organization;
  if (!isFull(await visitorUsage(id, plan))) return genuine;
  const counted = await countedVisitors(id, [...new Set(genuine.map((e) => e.visitorId))]);
  return genuine.filter((e) => counted.has(e.visitorId));
}

function deduplicateEvents(events: EventInput[]): EventInput[] {
  const seen = new Set<string>();
  const result: EventInput[] = [];
  for (const event of events) {
    if (event.eventType === 'IMPRESSION' || event.eventType === 'FORM_SUBMIT') {
      const key = `${event.testId}:${event.variantId}:${event.visitorId}:${event.eventType}`;
      if (seen.has(key)) continue;
      seen.add(key);
    }
    result.push(event);
  }
  return result;
}
