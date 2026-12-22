import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { canEdit, getMemberFromRequest, unauthorized, viewOnly } from '@/lib/auth/member';
import { changeTestStatus, TestActionError } from '@/lib/experiments/service';

const Schema = z.object({ action: z.enum(['launch', 'pause', 'resume', 'end', 'archive']) });

/** POST /api/tests/:id/status { action } */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const member = await getMemberFromRequest(req);
  if (!member) return unauthorized();
  if (!canEdit(member)) return viewOnly();

  const id = z.string().uuid().safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: 'Test not found.' }, { status: 404 });
  const body = Schema.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });

  try {
    const test = await changeTestStatus(member, id.data, body.data.action);
    return NextResponse.json({ test });
  } catch (err) {
    if (err instanceof TestActionError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error('Could not change test status:', err);
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}
