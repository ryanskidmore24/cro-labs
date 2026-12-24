import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { assignVariant } from '@/lib/experiments/bucketing';

const EventSchema = z.object({
  testId: z.string().uuid(),
  variantId: z.string().uuid(),
  visitorId: z.string().min(1).max(128),
  sessionId: z.string().min(1).max(128),
  eventType: z.enum(['IMPRESSION', 'CLICK', 'CONVERSION', 'FORM_SUBMIT', 'SCROLL', 'CUSTOM']),
  eventData: z
    .record(z.string(), z.unknown())
    .refine((data) => JSON.stringify(data).length <= 4096, 'eventData is too large')
    .optional()
    .nullable(),
  revenue: z.number().finite().nonnegative().optional().nullable(),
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

// Simple in-memory rate limiter
const rateLimitMap = new Map<string, { count: number; resetAt: number }>();
const RATE_LIMIT_WINDOW_MS = 10_000;
const RATE_LIMIT_MAX = 50;

function checkRateLimit(visitorId: string): boolean {
  const now = Date.now();
  const entry = rateLimitMap.get(visitorId);
  if (!entry || now > entry.resetAt) {
    rateLimitMap.set(visitorId, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return true;
  }
  entry.count++;
  return entry.count <= RATE_LIMIT_MAX;
}

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of rateLimitMap) {
    if (now > v.resetAt) rateLimitMap.delete(k);
  }
}, 60_000);

export async function POST(request: NextRequest) {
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
        revenue: event.revenue ?? undefined,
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
    select: { id: true, trafficPercent: true, variants: { select: { id: true, trafficWeight: true } } },
  });
  const byId = new Map(
    tests.map((t) => [t.id, { ...t, variants: t.variants.map((v) => ({ id: v.id, weight: v.trafficWeight })) }]),
  );
  return events.filter((event) => {
    const test = byId.get(event.testId);
    return !!test && assignVariant(event.visitorId, test)?.id === event.variantId;
  });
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
