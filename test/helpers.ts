import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import type { OrgPlan, OrgRole, Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { createSession } from '@/lib/auth/session';

export async function resetDatabase() {
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "organizations", "users" CASCADE');
}

export interface Account {
  orgId: string;
  userId: string;
  email: string;
  publicKey: string;
  cookie: string;
}

export async function createAccount(
  name: string,
  opts: { role?: OrgRole; plan?: OrgPlan } = {},
): Promise<Account> {
  const role = opts.role ?? 'OWNER';
  const email = `${name}-${randomUUID()}@example.com`;
  const org = await prisma.organization.create({
    data: { name, slug: `${name}-${randomUUID()}`, publicKey: `pk_${randomUUID()}`, plan: opts.plan ?? 'TEAM' },
  });
  const user = await prisma.user.create({ data: { email, name, emailVerified: true } });
  await prisma.organizationMember.create({ data: { organizationId: org.id, userId: user.id, role } });
  const token = await createSession({ userId: user.id, orgId: org.id, email, orgRole: role });
  return { orgId: org.id, userId: user.id, email, publicKey: org.publicKey, cookie: `cro_session=${token}` };
}

export async function createTest(account: Account, data: Partial<Prisma.TestUncheckedCreateInput> = {}) {
  return prisma.test.create({
    data: {
      organizationId: account.orgId,
      ownerId: account.userId,
      name: 'Headline test',
      primaryKpi: 'CVR',
      targetUrl: 'https://shop.example/products/a',
      variants: {
        create: [
          { name: 'Control', isControl: true, domChanges: [] },
          {
            name: 'Variant A',
            domChanges: [{ action: 'modify_text', selector: 'h1', value: 'New headline' }],
          },
        ],
      },
      ...data,
    },
    include: { variants: { orderBy: { isControl: 'desc' } } },
  });
}

export function request(
  path: string,
  opts: { method?: string; as?: Account; json?: unknown; cookie?: string } = {},
): NextRequest {
  const cookie = [opts.as?.cookie, opts.cookie].filter(Boolean).join('; ');
  return new NextRequest(`http://localhost:3000${path}`, {
    method: opts.method ?? (opts.json === undefined ? 'GET' : 'POST'),
    headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: opts.json === undefined ? undefined : JSON.stringify(opts.json),
  });
}
