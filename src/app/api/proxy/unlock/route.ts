import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { canEdit, getMemberFromRequest, unauthorized, viewOnly } from '@/lib/auth/member';
import { UnsafeUrlError, unlockStore } from '@/lib/net/safe-fetch';
import { saveStoreAccess } from '@/lib/net/store-access';

const Schema = z.object({ url: z.string().max(2048), password: z.string().min(1).max(200) });

/** POST /api/proxy/unlock: open a password-protected store in the builder. */
export async function POST(req: NextRequest) {
  const member = await getMemberFromRequest(req);
  if (!member) return unauthorized();
  if (!canEdit(member)) return viewOnly();

  const parsed = Schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Enter the store password.' }, { status: 400 });

  try {
    const access = await unlockStore(parsed.data.url, parsed.data.password);
    if (!access) return NextResponse.json({ error: 'The store did not accept that password.' }, { status: 403 });
    const res = NextResponse.json({ ok: true });
    saveStoreAccess(res, access);
    return res;
  } catch (err) {
    if (err instanceof UnsafeUrlError) return NextResponse.json({ error: err.message }, { status: 400 });
    console.error('Store unlock error:', err);
    return NextResponse.json({ error: 'The store could not be reached.' }, { status: 502 });
  }
}
