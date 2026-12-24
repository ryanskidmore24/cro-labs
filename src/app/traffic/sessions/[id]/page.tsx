import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { TrackedEventType } from "@prisma/client";
import { ChevronRight } from "lucide-react";
import { dateTime, money, sourceOf } from "@/components/traffic/format";
import { getMember } from "@/lib/auth/member";
import { prisma } from "@/lib/prisma";

const EVENT_NAMES: Record<TrackedEventType, string> = {
  PAGE_VIEW: "Viewed page",
  SCROLL: "Scrolled",
  PRODUCT_VIEW: "Viewed product",
  VARIANT_SELECT: "Chose an option",
  ADD_TO_CART: "Added to cart",
  CHECKOUT_START: "Started checkout",
  PURCHASE: "Bought",
};

export default async function SessionPage({ params }: { params: Promise<{ id: string }> }) {
  const member = await getMember();
  if (!member) redirect("/login");
  const organizationId = member.orgId;
  const { id } = await params;

  const session = await prisma.session.findUnique({ where: { organizationId_id: { organizationId, id } } });
  if (!session) notFound();

  const [events, orders, tests] = await Promise.all([
    prisma.trackedEvent.findMany({ where: { organizationId, sessionId: id }, orderBy: { occurredAt: "asc" }, take: 500 }),
    prisma.order.findMany({ where: { organizationId, sessionId: id }, orderBy: { placedAt: "asc" } }),
    prisma.testEvent.findMany({
      where: { visitorId: session.visitorId, eventType: "IMPRESSION", test: { organizationId } },
      distinct: ["testId"],
      select: { testId: true, test: { select: { name: true } }, variant: { select: { name: true } } },
    }),
  ]);

  const facts: Array<[string, string | null]> = [
    ["Source", sourceOf(session)],
    ["Landing page", session.landingPath],
    ["Referrer", session.referrer],
    ["Campaign", withId(session.utmCampaign, session.campaignId)],
    ["Ad set or ad group", session.adGroupId],
    ["Ad", withId(session.utmContent, session.adId)],
    ["Term", session.utmTerm],
    ["Placement", session.placement],
    ["Click IDs", session.clickIds ? Object.keys(session.clickIds).join(", ") : null],
    ["Device", session.device],
    ["Visitor", `${session.newVisitor ? "New" : "Returning"} · ${session.visitorId}`],
  ];

  return (
    <div className="max-w-5xl">
      <p className="mb-1 flex items-center gap-2 text-sm text-gray-500">
        <Link href="/traffic" className="hover:text-blue-600">Traffic</Link>
        <ChevronRight size={14} /> Session
      </p>
      <h1 className="mb-6 text-2xl font-bold text-gray-900">{dateTime(session.startedAt)}</h1>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="self-start rounded-lg border border-gray-200 bg-white p-5">
          <h2 className="mb-3 font-semibold text-gray-900">How it started</h2>
          <dl className="space-y-2 text-sm">
            {facts.filter(([, value]) => value).map(([label, value]) => (
              <div key={label} className="flex gap-4">
                <dt className="w-36 shrink-0 text-gray-500">{label}</dt>
                <dd className="min-w-0 break-words text-gray-900">{value}</dd>
              </div>
            ))}
            {tests.map((t) => (
              <div key={t.testId} className="flex gap-4">
                <dt className="w-36 shrink-0 text-gray-500">Test</dt>
                <dd className="min-w-0 break-words text-gray-900">
                  <Link href={`/tests/${t.testId}`} className="text-blue-600 hover:underline">{t.test.name}</Link>: {t.variant.name}
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="rounded-lg border border-gray-200 bg-white p-5">
          <h2 className="mb-3 font-semibold text-gray-900">What happened</h2>
          <ol className="space-y-2 text-sm">
            {events.map((e) => (
              <li key={e.id} className="flex gap-4">
                <time dateTime={e.occurredAt.toISOString()} className="w-20 shrink-0 tabular-nums text-gray-500">
                  {e.occurredAt.toISOString().slice(11, 19)}
                </time>
                <span className="min-w-0">
                  <span className="font-medium text-gray-900">{EVENT_NAMES[e.type]}</span>{" "}
                  <span className="break-words text-gray-500">{detail(e.type, e.data, e.path)}</span>
                </span>
              </li>
            ))}
          </ol>
          {orders.map((o) => (
            <p key={o.id} className="mt-4 rounded-lg bg-green-50 p-3 text-sm text-green-900">
              Order {o.name}: {money(Number(o.total), o.currency)}
              {o.cancelledAt && " (cancelled)"}
            </p>
          ))}
        </section>
      </div>
    </div>
  );
}

const withId = (name: string | null, id: string | null) => (name && id && name !== id ? `${name} (${id})` : (name ?? id));

function detail(type: TrackedEventType, data: unknown, path: string | null): string | null {
  const d = (data ?? {}) as { depth?: number; product?: string; variantId?: string; quantity?: number };
  if (type === "PAGE_VIEW") return path;
  if (type === "SCROLL") return `${d.depth}%`;
  if (type === "PURCHASE" || type === "CHECKOUT_START") return null;
  return [d.product, d.variantId && `option ${d.variantId}`, d.quantity && d.quantity > 1 && `× ${d.quantity}`].filter(Boolean).join(", ");
}
