import type { Integration, IntegrationType, Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { decryptSecret, encryptSecret } from '@/lib/crypto/secrets';

/** The only place integration tokens are written or read. They are always encrypted at rest. */

interface Tokens {
  accessToken: string;
  refreshToken?: string | null;
  expiresAt?: Date | null;
}

const ownerOf = (organizationId: string, type: IntegrationType) => `${organizationId}:${type}`;

export async function saveIntegration(
  organizationId: string,
  type: IntegrationType,
  tokens: Tokens,
  metadata?: Prisma.InputJsonObject,
  db: Pick<Prisma.TransactionClient, 'integration'> = prisma,
): Promise<void> {
  const owner = ownerOf(organizationId, type);
  const data = {
    accessToken: encryptSecret(tokens.accessToken, owner),
    refreshToken: tokens.refreshToken ? encryptSecret(tokens.refreshToken, owner) : null,
    expiresAt: tokens.expiresAt ?? null,
    enabled: true,
    ...(metadata ? { metadata } : {}),
  };
  await db.integration.upsert({
    where: { organizationId_type: { organizationId, type } },
    update: data,
    create: { organizationId, type, ...data },
  });
}

export function readTokens(integration: Integration): { accessToken: string; refreshToken: string | null } {
  const owner = ownerOf(integration.organizationId, integration.type);
  return {
    accessToken: decryptSecret(integration.accessToken, owner),
    refreshToken: integration.refreshToken ? decryptSecret(integration.refreshToken, owner) : null,
  };
}

const PUBLIC_METADATA = ['propertyId', 'siteUrl', 'projectId', 'shop'] as const;

/** What the browser may see: never tokens, and only known-safe metadata fields. */
export function toPublicIntegration(integration: Integration) {
  const metadata = (integration.metadata ?? {}) as Record<string, unknown>;
  return {
    type: integration.type,
    enabled: integration.enabled,
    updatedAt: integration.updatedAt,
    metadata: Object.fromEntries(
      PUBLIC_METADATA.filter((k) => typeof metadata[k] === 'string').map((k) => [k, metadata[k]]),
    ),
  };
}
