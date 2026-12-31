import Link from "next/link";
import { redirect } from "next/navigation";
import { CheckCircle2, Circle } from "lucide-react";
import CopyBlock from "@/components/ui/CopyBlock";
import { dateTime } from "@/components/traffic/format";
import { getMember } from "@/lib/auth/member";
import { prisma } from "@/lib/prisma";
import { SITE_URL } from "@/lib/site";
import { AD_LINKS } from "@/lib/tracking/ad-links";
import { checkoutPixel } from "@/lib/tracking/pixel";
import { getOrderSource } from "@/lib/tracking/reconcile";

export default async function TrackingSettingsPage() {
  const member = await getMember();
  if (!member) redirect("/login");
  const organizationId = member.orgId;

  const latest = { orderBy: { occurredAt: "desc" }, select: { occurredAt: true } } as const;
  const [org, visit, checkout, purchase, order, source] = await Promise.all([
    prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { publicKey: true } }),
    prisma.trackedEvent.findFirst({ where: { organizationId, type: "PAGE_VIEW" }, ...latest }),
    prisma.trackedEvent.findFirst({ where: { organizationId, type: { in: ["CHECKOUT_START", "PURCHASE"] } }, ...latest }),
    prisma.trackedEvent.findFirst({ where: { organizationId, type: "PURCHASE" }, ...latest }),
    prisma.order.findFirst({ where: { organizationId }, orderBy: { placedAt: "desc" }, select: { placedAt: true } }),
    getOrderSource(organizationId),
  ]);

  const problem = source?.last?.error;
  // Copies of the pixel from before January 2027 name the order but not its amount
  const outdated = !source && !!purchase && (!order || order.placedAt.getTime() < purchase.occurredAt.getTime() - 60_000);
  const pixelText = outdated
    ? "Your pixel is an older copy that doesn't report amounts. Replace its code with the code below"
    : !checkout
      ? "No checkouts recorded yet. Follow the steps below"
      : `Last checkout recorded ${dateTime(checkout.occurredAt)}${!source && order ? `, last sale ${dateTime(order.placedAt)}` : ""}`;

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Tracking</h1>
        <p className="mt-1 text-sm text-gray-500">Two things to set up once, then your ad links.</p>
      </div>

      <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 bg-white">
        <Status done={!!visit} title="Script on your store" text={visit ? `Last visit recorded ${dateTime(visit.occurredAt)}` : "No visits recorded yet"} href="/settings/snippet" action="Install" />
        <Status done={!!checkout && !outdated} title="Checkout pixel" text={pixelText} />
        {source && (
          <Status
            done={!problem}
            title="Shopify orders"
            text={problem ?? (order ? `Connected. Last order ${dateTime(order.placedAt)}` : "Connected. No orders yet")}
            href="/integrations"
            action="Manage"
          />
        )}
      </ul>

      <section className="rounded-lg border border-gray-200 bg-white p-5">
        <h2 className="font-semibold text-gray-900">Checkout pixel</h2>
        <p className="mt-1 text-sm text-gray-600">Records checkouts and sales, and which visit, ad and test version they belong to. Without it there is no revenue.</p>
        <ol className="my-4 list-decimal space-y-1 pl-5 text-sm text-gray-700">
          <li>In Shopify, open Settings → Customer events and choose Add custom pixel. Name it &ldquo;Conversion Path&rdquo;.</li>
          <li>Under Customer privacy, set Permission to Required and select Analytics.</li>
          <li>Replace the sample code with the code below, choose Save, then Connect.</li>
          <li>Place a test order on your store and check that it appears under Traffic.</li>
        </ol>
        <CopyBlock text={checkoutPixel(org.publicKey, SITE_URL)} label="pixel code" />
      </section>

      <section className="rounded-lg border border-gray-200 bg-white p-5">
        <h2 className="font-semibold text-gray-900">Ad links</h2>
        <p className="mt-1 text-sm text-gray-600">Add these to your ads so each visit and order shows the exact ad it came from.</p>
        <div className="mt-4 space-y-5">
          {AD_LINKS.map(({ platform, where, params, note }) => (
            <div key={platform}>
              <h3 className="text-sm font-medium text-gray-900">
                {platform} <span className="font-normal text-gray-500">{where}</span>
              </h3>
              <div className="mt-2"><CopyBlock text={params} label={`${platform} parameters`} /></div>
              <p className="mt-1.5 text-xs text-gray-500">{note}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-lg border border-gray-200 bg-white p-5 text-sm text-gray-600">
        <h2 className="mb-2 font-semibold text-gray-900">Privacy</h2>
        <p>
          On Shopify, nothing is stored or sent until your store&apos;s privacy settings and cookie banner allow analytics, and
          click IDs are kept only if the visitor also allows marketing. Visitors who decline see the original page, not your tests.
          What people type is never recorded, and sales arrive without names, emails or addresses.
        </p>
      </section>
    </div>
  );
}

function Status({ done, title, text, href, action }: { done: boolean; title: string; text: string; href?: string; action?: string }) {
  return (
    <li className="flex items-center gap-4 p-4">
      {done ? <CheckCircle2 size={18} className="shrink-0 text-green-600" aria-label="Working" /> : <Circle size={18} className="shrink-0 text-gray-300" aria-label="Not set up" />}
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-gray-900">{title}</p>
        <p className="text-xs text-gray-500">{text}</p>
      </div>
      {href && <Link href={href} className="text-sm text-blue-600 hover:underline">{action}</Link>}
    </li>
  );
}
