import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { canEdit, getMemberFromRequest, unauthorized, viewOnly } from '@/lib/auth/member';
import { DomChangesSchema } from '@/lib/experiments/dom-change-schema';
import { isEditable } from '@/lib/experiments/lifecycle';

const notFound = () => NextResponse.json({ error: 'Test or variant not found.' }, { status: 404 });

const locked = () =>
  NextResponse.json(
    { error: 'This test has already started. Changing a variant now would mix two versions in one result.' },
    { status: 409 },
  );

const invalid = (error: z.ZodError) =>
  NextResponse.json({ error: 'The changes could not be saved: invalid data.', details: error.issues }, { status: 400 });

/**
 * GET /api/variants?testId=…[&variantId=…]
 * The variant to open in the builder. Without variantId, the test's first
 * non-control variant.
 */
export async function GET(req: NextRequest) {
  const member = await getMemberFromRequest(req);
  if (!member) return unauthorized();

  const query = z
    .object({ testId: z.string().uuid(), variantId: z.string().uuid().optional() })
    .safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!query.success) return notFound();

  const variant = await prisma.variant.findFirst({
    where: {
      id: query.data.variantId,
      isControl: false,
      test: { id: query.data.testId, organizationId: member.orgId },
    },
    orderBy: { createdAt: 'asc' },
    include: { test: { select: { name: true, status: true, deviceTarget: true } } },
  });
  if (!variant) return notFound();

  const { test, ...rest } = variant;
  return NextResponse.json({ variant: rest, testName: test.name, deviceTarget: test.deviceTarget, editable: isEditable(test.status) && canEdit(member) });
}

const UpdateSchema = z.object({
  variantId: z.string().uuid(),
  testId: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(100).optional(),
  domChanges: DomChangesSchema.optional(),
  cssChanges: z.string().max(200_000).optional(),
  jsChanges: z.string().max(200_000).optional(),
});

/** PUT /api/variants: change an existing variant. Fields left out are kept. */
export async function PUT(req: NextRequest) {
  const member = await getMemberFromRequest(req);
  if (!member) return unauthorized();
  if (!canEdit(member)) return viewOnly();

  const parsed = UpdateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error);
  const { variantId, testId, ...data } = parsed.data;

  const variant = await prisma.variant.findFirst({
    where: { id: variantId, isControl: false, test: { id: testId, organizationId: member.orgId } },
    select: { test: { select: { status: true } } },
  });
  if (!variant) return notFound();
  if (!isEditable(variant.test.status)) return locked();

  return NextResponse.json(await prisma.variant.update({ where: { id: variantId }, data }));
}

// Strict, so that a request meant for PUT is refused instead of adding a stray variant.
const CreateSchema = z
  .object({
    testId: z.string().uuid(),
    name: z.string().trim().min(1).max(100).default('Variant'),
    domChanges: DomChangesSchema.default([]),
    cssChanges: z.string().max(200_000).optional(),
    jsChanges: z.string().max(200_000).optional(),
  })
  .strict();

/** POST /api/variants: add another variant. To change one, use PUT. */
export async function POST(req: NextRequest) {
  const member = await getMemberFromRequest(req);
  if (!member) return unauthorized();
  if (!canEdit(member)) return viewOnly();

  const parsed = CreateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error);

  const test = await prisma.test.findFirst({
    where: { id: parsed.data.testId, organizationId: member.orgId },
    select: { status: true },
  });
  if (!test) return notFound();
  if (!isEditable(test.status)) return locked();

  const variant = await prisma.variant.create({ data: { ...parsed.data, isControl: false, trafficWeight: 50 } });
  return NextResponse.json(variant, { status: 201 });
}
