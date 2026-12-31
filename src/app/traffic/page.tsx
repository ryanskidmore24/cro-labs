import Link from "next/link";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import ReconcileButton from "@/components/traffic/ReconcileButton";
import { channelName, count, dateTime, money, platformName, sourceOf } from "@/components/traffic/format";
import { canEdit, getMember } from "@/lib/auth/member";
import { getOrderSource, reconcileOrders, type Reconciliation } from "@/lib/tracking/reconcile";
import { recentOrders, trafficReport, trafficTotals, VIEWS, type ReportRow, type View } from "@/lib/tracking/report";

const PERIODS = [1, 7, 30, 90];
const RECHECK_AFTER_MS = 60 * 60_000;

/** The first column, and what the rows without a value are called. */
const KEY_COLUMN: Record<View, { heading: string; none: string }> = {
  ads: { heading: "Ad", none: "No ad ID" },
  campaigns: { heading: "Campaign", none: "No campaign" },
  landing: { heading: "Landing page", none: "Session not recorded" },
  channels: { heading: "Channel", none: "Session not recorded" },
  devices: { heading: "Device", none: "Session not recorded" },
};

export default async function TrafficPage({ searchParams }: { searchParams: Promise<{ view?: string; days?: string }> }) {
  const member = await getMember();
  if (!member) redirect("/login");

  const params = await searchParams;
  const view: View = params.view && Object.hasOwn(VIEWS, params.view) ? (params.view as View) : "ads";
  const days = PERIODS.includes(Number(params.days)) ? Number(params.days) : 30;
  const since = new Date(new Date().getTime() - days * 86_400_000);

  const [rows, totals, orders, source] = await Promise.all([
    trafficReport(member.orgId, view, since),
    trafficTotals(member.orgId, since),
    recentOrders(member.orgId, since),
    getOrderSource(member.orgId),
  ]);

  // Webhooks bring orders in as they happen. This catches any that never arrived.
  if (source && (!source.last || new Date().getTime() - Date.parse(source.last.at) > RECHECK_AFTER_MS)) {
    after(() => reconcileOrders(member.orgId));
  }

  const link = (change: { view?: View; days?: number }) => `/traffic?${new URLSearchParams({ view, days: String(days), ...stringify(change) })}`;
  const { heading, none } = KEY_COLUMN[view];
  const showCampaign = view === "ads";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Traffic</h1>
          <p className="mt-0.5 text-sm text-gray-500">{source ? "Visits that allowed analytics, and every order from Shopify" : "Visits and sales that allowed analytics"}</p>
        </div>
        <nav aria-label="Period" className="flex rounded-lg border border-gray-200 bg-white p-0.5 text-sm">
          {PERIODS.map((d) => (
            <Link
              key={d}
              href={link({ days: d })}
              aria-current={d === days ? "page" : undefined}
              className={`rounded-md px-3 py-1.5 ${d === days ? "bg-gray-900 text-white" : "text-gray-600 hover:text-gray-900"}`}
            >
              {d === 1 ? "24 hours" : `${d} days`}
            </Link>
          ))}
        </nav>
      </div>

      <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Tile label="Sessions" value={count(totals.sessions)} />
        <Tile label="Users" value={count(totals.users)} note="Different browsers" />
        <Tile label="Orders" value={count(totals.orders)} />
        <Tile label="CVR" value={totals.sessions > 0 ? `${((totals.matched / totals.sessions) * 100).toFixed(2)}%` : "—"} note="Matched orders per session" />
        <Tile label="Revenue" value={money(totals.revenue, totals.currency)} note={source ? "Includes tax and shipping, less refunds" : "Includes tax and shipping. Refunds are not taken off"} />
        <Tile label="AOV" value={totals.orders > 0 ? money(totals.revenue / totals.orders, totals.currency) : "—"} note="Revenue per order" />
        {source && (
          <Tile
            label="Orders matched to a session"
            value={totals.orders > 0 ? `${Math.round((totals.matched / totals.orders) * 100)}%` : "—"}
            note="The rest declined analytics or were not placed in the online store"
          />
        )}
      </dl>

      <section className="rounded-lg border border-gray-200 bg-white">
        <nav aria-label="Group by" className="flex gap-1 overflow-x-auto border-b border-gray-200 px-2">
          {(Object.entries(VIEWS) as Array<[View, string]>).map(([key, label]) => (
            <Link
              key={key}
              href={link({ view: key })}
              aria-current={key === view ? "page" : undefined}
              className={`whitespace-nowrap border-b-2 px-3 py-3 text-sm font-medium ${
                key === view ? "border-blue-600 text-blue-600" : "border-transparent text-gray-500 hover:text-gray-700"
              }`}
            >
              {label}
            </Link>
          ))}
        </nav>
        {rows.length === 0 ? (
          <p className="p-6 text-sm text-gray-500">
            No visits yet in this period. <Link href="/settings/tracking" className="text-blue-600 hover:underline">Check your tracking setup</Link>
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-100 text-xs uppercase tracking-wider text-gray-500">
                  <Th left>{heading}</Th>
                  {showCampaign && <Th left>Campaign</Th>}
                  <Th>Sessions</Th>
                  <Th>Users</Th>
                  <Th>Product views</Th>
                  <Th>Added to cart</Th>
                  <Th>Checkouts</Th>
                  <Th>Orders</Th>
                  <Th>CVR</Th>
                  <Th>Revenue</Th>
                  <Th>AOV</Th>
                  <Th>Revenue / session</Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.key ?? "none"} className="border-b border-gray-50">
                    <td className="max-w-xs px-4 py-3">
                      <RowName row={row} view={view} none={none} />
                    </td>
                    {showCampaign && <td className="max-w-[14rem] truncate px-4 py-3 text-gray-600">{(row.key && row.campaign) || "—"}</td>}
                    <Td>{count(row.sessions)}</Td>
                    <Td>{count(row.users)}</Td>
                    <Td>{count(row.productViews)}</Td>
                    <Td>{count(row.addsToCart)}</Td>
                    <Td>{count(row.checkouts)}</Td>
                    <Td>{count(row.orders)}</Td>
                    <Td>{row.sessions > 0 ? `${((row.matched / row.sessions) * 100).toFixed(2)}%` : "—"}</Td>
                    <Td strong>{money(row.revenue, totals.currency)}</Td>
                    <Td>{row.orders > 0 ? money(row.revenue / row.orders, totals.currency) : "—"}</Td>
                    <Td>{row.sessions > 0 ? money(row.matchedRevenue / row.sessions, totals.currency) : "—"}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
            {totals.matched < totals.orders && (
              <p className="p-4 text-xs text-gray-500">CVR and revenue per session count only orders matched to a session. Orders and revenue count them all.</p>
            )}
          </div>
        )}
      </section>

      <section className="rounded-lg border border-gray-200 bg-white">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-gray-100 p-4">
          <div>
            <h2 className="font-semibold text-gray-900">Orders</h2>
            {source ? (
              <CheckResult last={source.last} />
            ) : (
              <p className="mt-1 max-w-2xl text-xs text-gray-500">
                As the <Link href="/settings/tracking" className="text-blue-600 hover:underline">checkout pixel</Link> saw them. Expect fewer than Shopify shows: shoppers who decline analytics are missing, and refunds, cancellations and later changes are not included.
              </p>
            )}
          </div>
          {source && canEdit(member) && <ReconcileButton />}
        </div>
        {orders.length === 0 ? (
          <p className="p-6 text-sm text-gray-500">No orders in this period.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-100 text-xs uppercase tracking-wider text-gray-500">
                  <Th left>Order</Th>
                  <Th left>Placed</Th>
                  <Th left>Source</Th>
                  <Th left>Ad</Th>
                  <Th left>Landing page</Th>
                  <Th>Revenue</Th>
                  <Th left>Session</Th>
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o.id} className="border-b border-gray-50">
                    <td className="whitespace-nowrap px-4 py-3 font-medium text-gray-900">
                      {o.name}
                      {o.test && <Tag>Test</Tag>}
                      {o.cancelledAt && <Tag>Cancelled</Tag>}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-gray-600">{dateTime(o.placedAt)}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-gray-600">{o.session ? sourceOf(o.session) : "Not recorded"}</td>
                    <td className="max-w-[16rem] px-4 py-3">
                      <AdName id={o.session?.adId ?? o.adId} name={o.session?.utmContent ?? null} />
                    </td>
                    <td className="max-w-[16rem] truncate px-4 py-3 text-gray-600">{o.session?.landingPath ?? "—"}</td>
                    <td className={`px-4 py-3 text-right tabular-nums ${o.cancelledAt ? "text-gray-400 line-through" : "font-medium text-gray-900"}`}>
                      {money(o.total, o.currency)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      {o.session ? (
                        <Link href={`/traffic/sessions/${o.session.id}`} className="text-blue-600 hover:underline">View session</Link>
                      ) : (
                        <span className="text-gray-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {source && days > 30 && <p className="p-4 text-xs text-gray-500">Orders placed more than 30 days before you connected Shopify are not included.</p>}
            {orders.length === 50 && <p className="p-4 text-xs text-gray-500">Showing the latest 50 orders. The totals above include all of them.</p>}
          </div>
        )}
      </section>
    </div>
  );
}

const stringify = (o: object) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v)]));

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-lg border border-gray-200 bg-white p-4">
      <dt className="text-sm text-gray-500">{label}</dt>
      <dd className="mt-1 text-2xl font-bold tabular-nums text-gray-900">{value}</dd>
      {note && <dd className="mt-1 text-xs text-gray-500">{note}</dd>}
    </div>
  );
}

const Th = ({ children, left }: { children: React.ReactNode; left?: boolean }) => (
  <th className={`whitespace-nowrap px-4 py-3 font-medium ${left ? "text-left" : "text-right"}`}>{children}</th>
);

const Td = ({ children, strong }: { children: React.ReactNode; strong?: boolean }) => (
  <td className={`whitespace-nowrap px-4 py-3 text-right tabular-nums ${strong ? "font-medium text-gray-900" : "text-gray-600"}`}>{children}</td>
);

const Tag = ({ children }: { children: React.ReactNode }) => (
  <span className="ml-2 rounded bg-gray-100 px-1.5 py-0.5 text-xs font-normal text-gray-600">{children}</span>
);

function AdName({ id, name, platform }: { id: string | null | undefined; name: string | null; platform?: string | null }) {
  if (!id) return <span className="text-gray-400">—</span>;
  const label = name && name !== id ? name : null;
  return (
    <>
      <span className="block truncate font-medium text-gray-900" title={label ?? id}>{label ?? id}</span>
      <span className="block truncate text-xs text-gray-500">{[platformName(platform ?? null), label && id].filter(Boolean).join(" · ")}</span>
    </>
  );
}

function RowName({ row, view, none }: { row: ReportRow; view: View; none: string }) {
  if (!row.key) return <span className="text-gray-500">{none}</span>;
  if (view === "ads" || view === "campaigns") return <AdName id={row.key} name={row.name} platform={row.platform} />;
  return (
    <span className="block truncate font-medium text-gray-900" title={row.key}>
      {view === "channels" ? channelName(row.key) : view === "devices" ? row.key[0].toUpperCase() + row.key.slice(1) : row.key}
    </span>
  );
}

function CheckResult({ last }: { last: Reconciliation | null }) {
  if (!last) return <p className="mt-1 text-xs text-gray-500">Checking your orders against Shopify. Refresh in a minute.</p>;
  if (last.error) {
    return (
      <p role="alert" className="mt-1 flex max-w-xl items-start gap-1.5 text-xs text-red-700">
        <AlertTriangle size={14} className="shrink-0" /> {last.error}
      </p>
    );
  }
  const fixed = [
    last.missing && `${last.missing} missing`,
    last.outdated && `${last.outdated} out of date`,
    last.removed && `${last.removed} deleted in Shopify`,
  ].filter(Boolean);
  return (
    <p className="mt-1 flex items-start gap-1.5 text-xs text-gray-600">
      <CheckCircle2 size={14} className="shrink-0 text-green-600" />
      Matches Shopify for the last {last.days} days, checked {dateTime(new Date(last.at))}: {count(last.orders)} {last.orders === 1 ? "order" : "orders"}.
      {fixed.length > 0 && ` Corrected ${fixed.join(", ")}.`}
    </p>
  );
}
