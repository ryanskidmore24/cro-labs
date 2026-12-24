import { NextRequest, NextResponse } from 'next/server';
import { IntegrationType } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { deleteAds } from '@/lib/ads/sync';
import { canEdit, getMemberFromRequest, unauthorized, viewOnly } from '@/lib/auth/member';
import { saveIntegration, toPublicIntegration } from '@/lib/integrations/store';

export async function GET(req: NextRequest) {
  const member = await getMemberFromRequest(req);
  if (!member) return unauthorized();

  const integrations = await prisma.integration.findMany({
    where: { organizationId: member.orgId },
    orderBy: { type: 'asc' },
  });
  return NextResponse.json({ integrations: integrations.map(toPublicIntegration) });
}

/**
 * The settings a person types in by hand. Shopify is not here: its store
 * domain comes from the sign-in flow, because its token is sent to that domain.
 */
const SaveSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('CLARITY'),
    metadata: z.object({ projectId: z.string().trim().regex(/^[\w-]{1,64}$/), apiKey: z.string().trim().min(1).max(4000) }),
  }),
  z.object({
    type: z.literal('GA4'),
    metadata: z.object({ propertyId: z.string().trim().regex(/^\d{1,20}$/, 'The property ID is a number') }),
  }),
  z.object({
    type: z.literal('SEARCH_CONSOLE'),
    metadata: z.object({ siteUrl: z.string().trim().min(1).max(500) }),
  }),
]);

export async function POST(req: NextRequest) {
  const member = await getMemberFromRequest(req);
  if (!member) return unauthorized();
  if (!canEdit(member)) return viewOnly();

  const parsed = SaveSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid data' }, { status: 400 });
  }
  const { type } = parsed.data;
  const where = { organizationId_type: { organizationId: member.orgId, type } };

  if (parsed.data.type === 'CLARITY') {
    const { apiKey, projectId } = parsed.data.metadata;
    await saveIntegration(member.orgId, type, { accessToken: apiKey }, { projectId });
  } else {
    // Google integrations are created by the sign-in flow. This only adds which property or site to read.
    const existing = await prisma.integration.findUnique({ where });
    if (!existing?.enabled) {
      return NextResponse.json({ error: 'Connect your Google account first.' }, { status: 409 });
    }
    await prisma.integration.update({
      where,
      data: { metadata: { ...((existing.metadata as object | null) ?? {}), ...parsed.data.metadata } },
    });
  }

  return NextResponse.json({ integration: toPublicIntegration(await prisma.integration.findUniqueOrThrow({ where })) });
}

/** Disconnecting deletes the stored tokens and what was read with them; it does not just hide them. */
export async function DELETE(req: NextRequest) {
  const member = await getMemberFromRequest(req);
  if (!member) return unauthorized();
  if (!canEdit(member)) return viewOnly();

  const type = z.nativeEnum(IntegrationType).safeParse(req.nextUrl.searchParams.get('type'));
  if (!type.success) return NextResponse.json({ error: 'Unknown integration' }, { status: 400 });

  await prisma.integration.deleteMany({ where: { organizationId: member.orgId, type: type.data } });
  if (type.data === 'META_ADS') await deleteAds(member.orgId, 'meta');
  if (type.data === 'GOOGLE_ADS') await deleteAds(member.orgId, 'google');
  if (type.data === 'SEARCH_CONSOLE') await prisma.searchQueryPage.deleteMany({ where: { organizationId: member.orgId } });
  return NextResponse.json({ success: true });
}
