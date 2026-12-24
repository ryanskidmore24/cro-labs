import { NextRequest, NextResponse } from 'next/server';
import { canEdit, getMemberFromRequest, unauthorized, viewOnly } from '@/lib/auth/member';
import { reconcileOrders } from '@/lib/tracking/reconcile';

export const maxDuration = 60;

/** POST /api/orders/sync — check the last 30 days of orders against Shopify now. */
export async function POST(req: NextRequest) {
  const member = await getMemberFromRequest(req);
  if (!member) return unauthorized();
  if (!canEdit(member)) return viewOnly();

  const result = await reconcileOrders(member.orgId);
  return NextResponse.json(result.error ? { error: result.error } : { result }, { status: result.error ? 502 : 200 });
}
