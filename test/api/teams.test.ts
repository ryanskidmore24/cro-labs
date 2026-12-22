import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/prisma';
import * as members from '@/app/api/org/members/route';
import * as invite from '@/app/api/org/invite/route';
import * as accept from '@/app/api/org/invite/accept/route';
import * as tests from '@/app/api/tests/route';
import { createAccount, request, resetDatabase, type Account } from '../helpers';

const { sendInviteEmail } = vi.hoisted(() => ({ sendInviteEmail: vi.fn() }));
vi.mock('@/lib/email', () => ({ sendInviteEmail }));

let alice: Account;
let mallory: Account;

beforeEach(async () => {
  await resetDatabase();
  sendInviteEmail.mockReset().mockResolvedValue(undefined);
  alice = await createAccount('alice');
  mallory = await createAccount('mallory');
});

/** Invite someone and return the token from the email. */
async function inviteToken(as: Account, email: string) {
  const res = await invite.POST(request('/api/org/invite', { as, json: { email } }));
  expect(res.status).toBe(200);
  return sendInviteEmail.mock.lastCall![3] as string;
}

const change = (as: Account, method: 'PATCH' | 'DELETE', userId: string) =>
  members[method](request('/api/org/members', { method, as, json: { userId, role: 'VIEWER' } }));

async function addMember(to: Account, name: string, role: 'ADMIN' | 'MEMBER' | 'VIEWER') {
  const person = await createAccount(name);
  await prisma.organizationMember.create({ data: { organizationId: to.orgId, userId: person.userId, role } });
  return person;
}

describe('S6: team', () => {
  it("can't be changed from another account", async () => {
    const bob = await addMember(alice, 'bob', 'MEMBER');
    for (const method of ['PATCH', 'DELETE'] as const) {
      expect((await change(mallory, method, bob.userId)).status).toBe(404);
    }
    const membership = await prisma.organizationMember.findFirstOrThrow({ where: { organizationId: alice.orgId, userId: bob.userId } });
    expect(membership.role).toBe('MEMBER');
  });

  it("can't demote or remove the owner", async () => {
    const admin = await createAccount('admin', { role: 'ADMIN' });
    const owner = await createAccount('owner');
    await prisma.organizationMember.create({ data: { organizationId: admin.orgId, userId: owner.userId, role: 'OWNER' } });
    for (const method of ['PATCH', 'DELETE'] as const) {
      expect((await change(admin, method, owner.userId)).status).toBe(404);
    }
  });

  it('shuts out a removed member at once, even with an old session', async () => {
    expect((await tests.GET(request('/api/tests', { as: mallory }))).status).toBe(200);
    await prisma.organizationMember.deleteMany({ where: { userId: mallory.userId } });
    expect((await tests.GET(request('/api/tests', { as: mallory }))).status).toBe(401);
  });

  it('never lists invite links', async () => {
    const token = await inviteToken(alice, 'new@example.com');
    const listed = await (await members.GET(request('/api/org/members', { as: alice }))).text();
    expect(listed).toContain('new@example.com');
    expect(listed).not.toContain(token);
  });

  it('only lets the invited person use an invite for an existing account', async () => {
    const bob = await createAccount('bob');
    const token = await inviteToken(alice, bob.email);
    for (const as of [undefined, mallory]) {
      const res = await accept.POST(request('/api/org/invite/accept', { as, json: { token } }));
      expect(res.status).toBe(401);
      expect(res.headers.get('set-cookie')).toBeNull();
    }
    expect((await accept.POST(request('/api/org/invite/accept', { as: bob, json: { token } }))).status).toBe(200);
    expect(await prisma.organizationMember.count({ where: { organizationId: alice.orgId, userId: bob.userId } })).toBe(1);
  });

  it('lets a new person create an account from an invite, once', async () => {
    const token = await inviteToken(alice, 'new@example.com');
    const join = () =>
      accept.POST(request('/api/org/invite/accept', { json: { token, name: 'New', password: 'long-enough-1' } }));
    expect((await join()).status).toBe(200);
    expect((await join()).status).toBe(400);
  });

  it("enforces the plan's seats, counting open invites", async () => {
    const pro = await createAccount('pro', { plan: 'PRO' });
    await inviteToken(pro, 'one@example.com');
    await inviteToken(pro, 'two@example.com');
    const res = await invite.POST(request('/api/org/invite', { as: pro, json: { email: 'three@example.com' } }));
    expect(res.status).toBe(403);
  });
});
