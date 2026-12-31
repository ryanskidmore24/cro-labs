import Link from "next/link";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { AlertTriangle } from "lucide-react";
import { RefreshButton } from "@/components/diagnosis/actions";
import FunnelTable from "@/components/diagnosis/FunnelTable";
import PeriodNav from "@/components/diagnosis/PeriodNav";
import ReasonLabel from "@/components/diagnosis/ReasonLabel";
import { count, daysOf, detailHref, leftAt, money, percent, rowDetail, rowName, visitsHref } from "@/components/diagnosis/text";
import { dateTime } from "@/components/traffic/format";
import { canEdit, getMember } from "@/lib/auth/member";
import { MIN_EVENTS, MIN_SESSIONS } from "@/lib/diagnosis/compare";
import { answer, isView, loadDiagnosis, rowsFor, VIEWS, type Answer, type Finding, type View } from "@/lib/diagnosis/diagnose";
import { refreshDue, sourceStatus, type SourceStatus } from "@/lib/diagnosis/refresh";
import { hasOrders } from "@/lib/tracking/orders";

export const maxDuration = 300;

const SHOWN = 100;

export default async function DiagnosisPage({ searchParams }: { searchParams: Promise<{ view?: string; days?: string }> }) {
  const member = await getMember();
  if (!member) redirect("/login");
  const params = await searchParams;
  const view: View = isView(params.view) ? params.view : "ads";
  const days = daysOf(params.days);

  const [data, sources, orders] = await Promise.all([
    loadDiagnosis(member.orgId, days), sourceStatus(member.orgId), hasOrders(member.orgId),
  ]);
  after(() => refreshDue(member.orgId));

  const result = answer(data);
  const rows = rowsFor(data, view);
  const ads = sources.filter((s) => s.type === "META_ADS" || s.type === "GOOGLE_ADS");
  const currency = currencyOf(sources);
  const href = (change: { view?: View; days?: number }) => `/diagnosis?${new URLSearchParams({ view: change.view ?? view, days: String(change.days ?? days) })}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Diagnosis</h1>
          <p className="mt-0.5 text-sm text-gray-500">Which visitors don&apos;t buy, where they leave, and what shows it</p>
        </div>
        <div className="flex flex-wrap items-start gap-3">
          {sources.length > 0 && canEdit(member) && <RefreshButton />}
          <PeriodNav days={days} href={(d) => href({ days: d })} />
        </div>
      </div>

      {!orders && (
        <Notice><Link href="/settings/tracking" className="font-medium underline">Set up the checkout pixel</Link> first. Without orders, every visitor looks like one who did not buy.</Notice>
      )}
      <Sources ads={ads} problems={sources.filter((s) => s.error)} />

      <section className="rounded-lg border border-gray-200 bg-white">
        <h2 className="border-b border-gray-100 p-4 font-semibold text-gray-900">Ads that bring visitors who don&apos;t buy</h2>
        <AnswerCard result={result} days={days} currency={currency} />
      </section>

      <section className="rounded-lg border border-gray-200 bg-white">
        <nav aria-label="Group by" className="flex gap-1 overflow-x-auto border-b border-gray-200 px-2">
          {(Object.entries(VIEWS) as Array<[View, string]>).map(([key, label]) => (
            <Link
              key={key}
              href={href({ view: key })}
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
          <p className="p-6 text-sm text-gray-500">{EMPTY[view] ?? "No visits in this period."}</p>
        ) : (
          <>
            <FunnelTable view={view} rows={rows.slice(0, SHOWN)} days={days} currency={currency} />
            {rows.length > SHOWN && <p className="p-4 text-xs text-gray-500">Showing the {SHOWN} with the most visits, out of {count(rows.length)}.</p>}
          </>
        )}
        <p className="border-t border-gray-100 p-4 text-xs text-gray-500">
          Each step shows how many of the visits that got that far went on.{" "}
          {view === "landing"
            ? `Normal is what the same page did in the ${days} days before.`
            : "Normal is what other visitors to the same landing pages did."}{" "}
          A step is marked red only with at least {MIN_SESSIONS} visits, where {MIN_EVENTS} or more should have gone on, and when luck is an unlikely cause (about 1 in 100).
        </p>
      </section>
    </div>
  );
}

const EMPTY: Partial<Record<View, string>> = {
  ads: "No visit in this period came with an ad ID. Check that your ads use the link settings under Settings → Tracking.",
  adGroups: "No visit in this period came with an ad set or ad group ID. Check that your ads use the link settings under Settings → Tracking.",
  messages: "The words of your ads are not known yet. Connect Meta Ads or Google Ads under Integrations.",
};

/** Only when every connected ad account uses the same one. Adding up two currencies would be wrong. */
function currencyOf(sources: SourceStatus[]): string | null {
  const all = new Set(sources.flatMap((s) => s.currency ?? []));
  return all.size === 1 ? [...all][0] : null;
}

const Notice = ({ children }: { children: React.ReactNode }) => (
  <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
    <AlertTriangle size={16} className="mt-0.5 shrink-0" /> <span>{children}</span>
  </p>
);

function Sources({ ads, problems }: { ads: SourceStatus[]; problems: SourceStatus[] }) {
  return (
    <>
      {ads.length === 0 && (
        <Notice><Link href="/integrations" className="font-medium underline">Connect Meta Ads or Google Ads</Link> to see each ad&apos;s name, words and cost. It only reads them.</Notice>
      )}
      {problems.map((s) => <Notice key={s.type}><strong className="font-medium">{s.name}:</strong> {s.error}</Notice>)}
      {ads.some((s) => s.ok) && (
        <p className="text-xs text-gray-500">
          {ads.filter((s) => s.ok).map((s) => `${s.name}: ${s.accountName ?? "account"}, read ${dateTime(new Date(s.ok!))}`).join(" · ")}
        </p>
      )}
    </>
  );
}

function AnswerCard({ result, days, currency }: { result: Answer; days: number; currency: string | null }) {
  const { findings, judged, unjudged, adSessions } = result;
  if (judged === 0) {
    return (
      <div className="p-6">
        <p className="font-medium text-gray-900">Not enough data</p>
        <p className="mt-1 max-w-2xl text-sm text-gray-600">
          {adSessions === 0
            ? `No visit in the last ${days} days came with an ad ID.`
            : `Your ads brought ${count(adSessions)} recorded ${adSessions === 1 ? "visit" : "visits"} in the last ${days} days. An ad, or a group of ads with the same message, needs about ${MIN_SESSIONS} before a drop can be told from luck, and its landing pages need as many other visits to show what is normal.`}
        </p>
      </div>
    );
  }
  return (
    <>
      {findings.length === 0 ? (
        <p className="p-6 text-sm text-gray-700">
          None. {judged === 1 ? "The one ad or message" : `The ${count(judged)} ads or messages`} with enough visits {judged === 1 ? "is" : "are"} not clearly below normal for {judged === 1 ? "its" : "their"} landing pages.
        </p>
      ) : (
        <ol className="divide-y divide-gray-100">{findings.map((f) => <Item key={`${f.view}${f.key}`} finding={f} days={days} currency={currency} />)}</ol>
      )}
      {unjudged > 0 && (
        <p className="border-t border-gray-100 px-4 py-3 text-xs text-gray-500">
          Not enough data for {count(unjudged)} more {unjudged === 1 ? "ad or message" : "ads or messages"}.
        </p>
      )}
    </>
  );
}

function Item({ finding: f, days, currency }: { finding: Finding; days: number; currency: string | null }) {
  const leak = f.funnel.leak!;
  const step = f.funnel.steps.find((s) => s.key === leak.key)!;
  const { overall } = f.funnel;
  return (
    <li className="p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <div className="min-w-0">
          <Link href={detailHref(f.view, f.key, days)} className="font-medium text-blue-600 hover:underline">{rowName(f.view, f)}</Link>
          <span className="ml-2 text-xs text-gray-500">{[f.view === "messages" && "Message", rowDetail(f)].filter(Boolean).join(" · ")}</span>
        </div>
        <p className="text-sm tabular-nums text-gray-600">
          {f.spend !== null && `${money(f.spend, currency)} spent · `}
          {count(f.funnel.sessions)} visits · {count(f.funnel.steps[3].passed)} {f.funnel.steps[3].passed === 1 ? "order" : "orders"}
          {f.later > 0 && ` · ${count(f.later)} bought later`}
        </p>
      </div>
      <p className="mt-2 flex flex-wrap items-baseline gap-2 text-sm text-gray-800">
        <ReasonLabel label="measured" />
        <span>
          Visitors leave <strong>{leftAt(leak.key)}</strong>: {percent(step.rate)} go on, normal is {percent(step.normal)}.
          {overall.expected !== null && ` ${percent(overall.rate)} of visits end in an order, normal is ${percent(overall.normal)}.`}{" "}
          <Link href={visitsHref(f.view, f.key, days, leak.key)} className="text-blue-600 hover:underline">{count(step.entered)} visits at this step</Link>
        </span>
      </p>
    </li>
  );
}
