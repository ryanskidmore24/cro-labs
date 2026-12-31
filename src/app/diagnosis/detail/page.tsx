import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ChevronRight, ExternalLink } from "lucide-react";
import { AddReason, AngleField, CompareButton, RemoveNote } from "@/components/diagnosis/actions";
import FunnelTable, { Result } from "@/components/diagnosis/FunnelTable";
import PeriodNav from "@/components/diagnosis/PeriodNav";
import ReasonLabel from "@/components/diagnosis/ReasonLabel";
import { against, count, daysOf, detailHref, leftAt, money, percent, rowDetail, rowName, stepLabel, unclearText, visitsHref } from "@/components/diagnosis/text";
import { canEdit, getMember } from "@/lib/auth/member";
import { hasAi } from "@/lib/billing/ai";
import AiUpgrade from "@/components/shared/AiUpgrade";
import { adsIn, findRow, isView, loadDiagnosis, mainPaths, measuredReasons, otherReasons, splitsFor, VIEWS, type Reason } from "@/lib/diagnosis/diagnose";
import type { PromiseComparison } from "@/lib/diagnosis/promise";
import { sourceStatus } from "@/lib/diagnosis/refresh";
import { prisma } from "@/lib/prisma";

const MATCH: Record<PromiseComparison["match"], string> = {
  clear: "The page seems to open with what the ad promises",
  partly: "The page seems to deliver only part of the promise at first",
  missing: "The page does not seem to open with the promise",
  unknown: "The AI could not tell from the page's opening text",
};

export default async function DetailPage({ searchParams }: { searchParams: Promise<{ view?: string; key?: string; days?: string }> }) {
  const member = await getMember();
  if (!member) redirect("/login");
  const { view, key, days: asked } = await searchParams;
  const days = daysOf(asked);
  if (!isView(view) || !key) notFound();

  const data = await loadDiagnosis(member.orgId, days);
  const row = findRow(data, view, key);
  if (!row) notFound();
  const { cells, others, funnel } = row;
  const paths = mainPaths(cells);
  const ad = view === "ads" ? data.ads.get(key) : undefined;
  const editor = canEdit(member);
  const ai = await hasAi(member.orgId);

  const [external, queries, sources] = await Promise.all([
    otherReasons(data, paths, adsIn(cells)),
    view === "landing"
      ? prisma.searchQueryPage.findMany({ where: { organizationId: member.orgId, path: key }, orderBy: [{ clicks: "desc" }, { impressions: "desc" }], take: 20 })
      : [],
    sourceStatus(member.orgId),
  ]);
  const reasons = [...measuredReasons(view, funnel, cells, others, (step) => visitsHref(view, key, days, step)), ...external];
  const currencies = new Set(sources.flatMap((s) => s.currency ?? []));
  const currency = currencies.size === 1 ? [...currencies][0] : null;
  const guess = external.find((r) => r.label === "AI" && r.evidence?.path === paths[0] && ad && r.evidence.adId === ad.id)?.evidence;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="mb-1 flex items-center gap-2 text-sm text-gray-500">
            <Link href={`/diagnosis?${new URLSearchParams({ view, days: String(days) })}`} className="hover:text-blue-600">Diagnosis</Link>
            <ChevronRight size={14} /> {VIEWS[view]}
          </p>
          <h1 className="break-words text-2xl font-bold text-gray-900">{rowName(view, row)}</h1>
          <p className="mt-0.5 text-sm text-gray-500">
            {[rowDetail(row), row.spend !== null && `${money(row.spend, currency)} spent`, `${count(funnel.sessions)} visits`, `${count(funnel.steps[3].passed)} orders`,
              row.later > 0 && `${count(row.later)} more bought in a later visit within 7 days`].filter(Boolean).join(" · ")}
          </p>
        </div>
        <PeriodNav days={days} href={(d) => detailHref(view, key, d)} />
      </div>

      <section className="rounded-lg border border-gray-200 bg-white p-4">
        <h2 className="mb-1 font-semibold text-gray-900">Where they leave</h2>
        <p className="mb-4 text-sm"><Result view={view} funnel={funnel} spend={row.spend} /></p>
        <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {funnel.steps.map((s) => (
            <li key={s.key} className={`rounded-lg border p-3 ${s.verdict === "drop" ? "border-red-200 bg-red-50" : "border-gray-200"}`}>
              <p className="text-sm text-gray-600">{stepLabel(s.key)}</p>
              <p className={`text-2xl font-bold tabular-nums ${s.verdict === "drop" ? "text-red-700" : s.verdict === "normal" ? "text-gray-900" : "text-gray-400"}`}>{percent(s.rate)}</p>
              <p className="text-xs text-gray-600">{[`${count(s.passed)} of ${count(s.entered)}`, against(s)].filter(Boolean).join(" · ")}</p>
              {s.unclear && <p className="mt-1 text-xs text-gray-500">Not enough data. {unclearText(view, s.unclear)}.</p>}
              {s.entered > s.passed && (
                <Link href={visitsHref(view, key, days, s.key)} className="mt-1 inline-block text-xs text-blue-600 hover:underline">Who left {leftAt(s.key)}</Link>
              )}
            </li>
          ))}
        </ol>
      </section>

      <section className="rounded-lg border border-gray-200 bg-white p-4">
        <h2 className="mb-3 font-semibold text-gray-900">Reasons and evidence</h2>
        {reasons.length === 0 ? (
          <p className="text-sm text-gray-600">
            {funnel.verdict === "unclear" ? "Not enough data to name a reason." : "No reason recorded. There is no clear drop to explain."}
          </p>
        ) : (
          <ul className="divide-y divide-gray-100">{reasons.map((r, i) => <ReasonItem key={r.evidence?.id ?? i} reason={r} editor={editor} />)}</ul>
        )}
        {editor && paths.length > 0 && <div className="mt-4"><AddReason paths={paths} /></div>}
      </section>

      {ad && (
        <section className="grid gap-6 rounded-lg border border-gray-200 bg-white p-4 lg:grid-cols-2">
          <div>
            <h2 className="mb-3 font-semibold text-gray-900">What the ad says</h2>
            <div className="flex gap-4">
              {/* eslint-disable-next-line @next/next/no-img-element -- served by the ad platform, from addresses that expire */}
              {ad.imageUrl && <img src={ad.imageUrl} alt="The ad's picture" referrerPolicy="no-referrer" className="h-28 w-28 shrink-0 rounded-lg object-cover" />}
              <div className="min-w-0 space-y-2 text-sm">
                {ad.headlines.slice(0, 5).map((t) => <p key={t} className="font-medium text-gray-900">{t}</p>)}
                {ad.bodies.slice(0, 4).map((t) => <p key={t} className="whitespace-pre-line text-gray-600">{t}</p>)}
                {ad.headlines.length + ad.bodies.length === 0 && <p className="text-gray-500">The ad platform gave no text for this ad.</p>}
              </div>
            </div>
            {editor && <div className="mt-4"><AngleField platform={ad.platform} adId={ad.id} angle={ad.angle} /></div>}
          </div>
          <div>
            <h2 className="mb-3 font-semibold text-gray-900">What {paths[0] ?? "the landing page"} says first</h2>
            {guess ? <Guess detail={guess.detail as unknown as PromiseComparison & { headline: string }} text={guess.text} /> : (
              <p className="mb-3 text-sm text-gray-600">Not compared yet. An AI model reads the ad&apos;s words and the page&apos;s opening text. It does not see pictures.</p>
            )}
            {editor && paths[0] && (ai
              ? <CompareButton platform={ad.platform} adId={ad.id} path={paths[0]} again={!!guess} />
              : <AiUpgrade>On Pro and Team, AI checks whether the page keeps what the ad promises.</AiUpgrade>)}
          </div>
        </section>
      )}

      {view === "landing" && (
        <section className="rounded-lg border border-gray-200 bg-white p-4">
          <h2 className="font-semibold text-gray-900">Google searches that led here</h2>
          <p className="mb-3 text-xs text-gray-500">From Search Console, last 28 days. These are totals: Google does not say which visitor searched for what, and leaves out rare searches.</p>
          {queries.length === 0 ? (
            <p className="text-sm text-gray-600">
              {sources.some((s) => s.type === "SEARCH_CONSOLE" && s.ok) ? "Google reports no searches for this page." : <><Link href="/integrations" className="text-blue-600 hover:underline">Connect Search Console</Link> to see them.</>}
            </p>
          ) : (
            <div className="overflow-x-auto"><table className="w-full max-w-2xl text-sm">
              <thead><tr className="border-b border-gray-100 text-left text-xs text-gray-500"><th className="py-2 font-medium">Search</th><th className="py-2 text-right font-medium">Clicks</th><th className="py-2 text-right font-medium">Times shown</th><th className="py-2 text-right font-medium">Average position</th></tr></thead>
              <tbody>{queries.map((q) => (
                <tr key={q.query} className="border-b border-gray-50 tabular-nums"><td className="py-2 text-gray-900">{q.query}</td><td className="py-2 text-right">{count(q.clicks)}</td><td className="py-2 text-right">{count(q.impressions)}</td><td className="py-2 text-right">{q.position.toFixed(1)}</td></tr>
              ))}</tbody>
            </table></div>
          )}
        </section>
      )}

      {splitsFor(data, view, cells, others).filter((s) => s.rows.length > 0).map((split) => (
        <section key={split.view} className="rounded-lg border border-gray-200 bg-white">
          <h2 className="border-b border-gray-100 p-4 font-semibold text-gray-900">By {SPLIT_TITLE[split.view]}</h2>
          <FunnelTable view={split.view} rows={split.rows} days={days} currency={currency} link={split.view !== "devices" && split.view !== "visitors"} />
        </section>
      ))}
    </div>
  );
}

const SPLIT_TITLE = {
  ads: "ad", adGroups: "ad group", messages: "message", landing: "landing page", devices: "device", visitors: "new or returning visitor", channels: "channel",
} as const;

function ReasonItem({ reason: r, editor }: { reason: Reason; editor: boolean }) {
  return (
    <li className="flex flex-col gap-2 py-3 text-sm sm:flex-row sm:gap-4">
      <div className="w-40 shrink-0"><ReasonLabel label={r.label} /></div>
      <div className="min-w-0 flex-1">
        <p className={r.label === "AI" ? "italic text-gray-700" : "text-gray-900"}>{r.text}</p>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-gray-500">
          <span>{r.sample}</span>
          {r.href.startsWith("/") ? (
            <Link href={r.href} className="text-blue-600 hover:underline">{r.linkText}</Link>
          ) : (
            <a href={r.href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-blue-600 hover:underline">{r.linkText} <ExternalLink size={11} /></a>
          )}
          {r.evidence && editor && <RemoveNote id={r.evidence.id} />}
        </p>
      </div>
    </li>
  );
}

function Guess({ detail, text }: { detail: PromiseComparison & { headline: string }; text: string }) {
  return (
    <div className="mb-3 space-y-2 text-sm">
      {detail.headline && <p className="font-medium text-gray-900">{detail.headline}</p>}
      <p><ReasonLabel label="AI" /> <span className="italic text-gray-700">{MATCH[detail.match]}. {text}</span></p>
      {detail.gaps.length > 0 && (
        <ul className="space-y-1 text-gray-600">
          {detail.gaps.map((g) => <li key={g.adQuote}>The ad says “{g.adQuote}”. <span className="italic">{g.problem}</span></li>)}
        </ul>
      )}
    </div>
  );
}
