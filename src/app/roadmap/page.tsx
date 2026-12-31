import Link from "next/link";
import { redirect } from "next/navigation";
import AiUpgrade from "@/components/shared/AiUpgrade";
import PeriodNav from "@/components/diagnosis/PeriodNav";
import ReasonLabel from "@/components/diagnosis/ReasonLabel";
import { count, detailHref, leftAt, money, percent, rowName } from "@/components/diagnosis/text";
import { AskBox, EffortPicker, IdeaActions, WriteIdeas } from "@/components/roadmap/actions";
import { canEdit, getMember } from "@/lib/auth/member";
import { hasAi } from "@/lib/billing/ai";
import { MIN_SESSIONS } from "@/lib/diagnosis/compare";
import { hasOrders } from "@/lib/tracking/orders";
import { MAX_WEEKS } from "@/lib/roadmap/estimate";
import { loadRoadmap, type PastTest, type Roadmap, type RoadmapRow } from "@/lib/roadmap/roadmap";

export const maxDuration = 300;

const PERIODS = [30, 90];
const EFFORT = { LOW: "Low", MEDIUM: "Medium", HIGH: "High" };
const DEVICE = { MOBILE: "Phones only", DESKTOP: "Computers only", TABLET: "Tablets only", ALL: null };

export default async function RoadmapPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const member = await getMember();
  if (!member) redirect("/login");
  const asked = Number((await searchParams).days);
  const days = PERIODS.includes(asked) ? asked : 30;
  const [roadmap, orders, ai] = await Promise.all([loadRoadmap(member.orgId, days), hasOrders(member.orgId), hasAi(member.orgId)]);
  const editor = canEdit(member);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Roadmap</h1>
          <p className="mt-0.5 text-sm text-gray-500">What to test next, ranked by the orders you lose, the evidence and the work</p>
        </div>
        <PeriodNav days={days} periods={PERIODS} href={(d) => `/roadmap?days=${d}`} />
      </div>

      {!orders && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <Link href="/settings/tracking" className="font-medium underline">Set up the checkout pixel</Link> first. Without orders there is no lost revenue to rank by.
        </p>
      )}
      {ai ? <AskBox /> : <AiUpgrade>On Pro and Team, AI writes test ideas for the pages below and answers questions about your store.</AiUpgrade>}

      <section className="rounded-lg border border-gray-200 bg-white">
        {roadmap.rows.length === 0 ? <Empty sessions={roadmap.sessions} days={days} /> : (
          <ol className="divide-y divide-gray-100">
            {roadmap.rows.map((row, i) => (
              <Item
                key={row.idea?.id ?? row.opportunity.key}
                row={row}
                rank={i + 1}
                days={days}
                currency={roadmap.currency}
                editor={editor}
                ai={ai}
                first={roadmap.rows.findIndex((r) => r.opportunity.key === row.opportunity.key) === i}
              />
            ))}
          </ol>
        )}
        {roadmap.rows.length > 0 && <HowRanked learned={roadmap.learned} />}
      </section>

      <Started ideas={roadmap.started} />
      <Past tests={roadmap.past} />
    </div>
  );
}

const Fact = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div>
    <dt className="text-xs text-gray-500">{label}</dt>
    <dd className="mt-0.5 text-sm text-gray-900">{children}</dd>
  </div>
);

function Item({ row, rank, days, currency, editor, ai, first }: {
  row: RoadmapRow; rank: number; days: number; currency: string | null; editor: boolean; ai: boolean; first: boolean;
}) {
  const { opportunity: o, idea, timing } = row;
  const source = (s: { view: typeof o.source.view; key: string; name: string | null }) => (
    <Link href={detailHref(s.view, s.key, days)} className="text-blue-600 hover:underline">
      {s.view === "landing" ? "All visitors who land here" : rowName(s.view, s)}
    </Link>
  );
  return (
    <li className="flex gap-4 p-4">
      <span className="w-6 shrink-0 text-lg font-bold tabular-nums text-gray-400">{rank}</span>
      <div className="min-w-0 flex-1 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
          <h2 className="font-semibold text-gray-900">{idea?.title ?? `Visitors leave ${leftAt(o.step)} on ${o.path}`}</h2>
          <p className="text-sm tabular-nums text-gray-700">
            up to <strong>{money(Math.round(o.revenuePerMonth), currency).replace(/[.,]00(?=\D*$)/, "")}</strong> a month at stake
          </p>
        </div>

        {idea && (
          <div className="space-y-1 text-sm text-gray-800">
            <p>{idea.change}</p>
            <p className="text-gray-600"><ReasonLabel label="AI" /> {idea.why}</p>
          </div>
        )}

        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
          <Fact label="Traffic source">
            {source(o.source)}
            {o.also.length > 0 && <span className="text-gray-500"> · also {o.also.slice(0, 3).map((s, i) => <span key={s.view + s.key}>{i > 0 && ", "}{source(s)}</span>)}</span>}
          </Fact>
          <Fact label="Page">
            <span className="break-all">{o.path}</span>
            {DEVICE[o.device] && <span className="text-gray-500"> · {DEVICE[o.device]}</span>}
          </Fact>
          <Fact label="Estimated test length">
            {timing.weeks === null ? "Unknown" : (
              <span className={timing.weeks > MAX_WEEKS ? "font-medium text-amber-800" : ""}>
                {timing.weeks > 104 ? "More than 2 years" : `About ${timing.weeks} ${timing.weeks === 1 ? "week" : "weeks"}`}
              </span>
            )}
            <span className="text-gray-500"> · {count(Math.round(o.page.visitorsPerWeek))} visitors a week</span>
          </Fact>
          <Fact label="Sections it would use">
            {!idea ? "Known once there is an idea" : idea.sections.length > 0 ? idea.sections.join(", ") : "None of the sections found"}
            {idea?.newCode && <span className="text-gray-500"> · needs new code</span>}
          </Fact>
          <Fact label="Effort">{idea && editor ? <EffortPicker id={idea.id} effort={idea.effort} /> : idea ? EFFORT[idea.effort] : "Medium, until there is an idea"}</Fact>
          <Fact label="Strength of evidence">{o.evidence} of 3</Fact>
        </dl>

        {timing.advice && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{timing.advice}</p>}
        {idea?.directFix && <p className="rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-900">The AI thinks this is broken. Check it, and if so repair it without a test.</p>}

        <details open={!idea} className="text-sm">
          <summary className="cursor-pointer text-gray-600 hover:text-gray-900">Evidence ({o.reasons.length})</summary>
          <ul className="mt-2 space-y-2">
            {o.reasons.map((r, i) => (
              <li key={i} className="flex flex-wrap items-baseline gap-2 text-gray-800">
                <ReasonLabel label={r.label} />
                <span className="min-w-0 flex-1 basis-60">
                  {r.text} {r.sample && <span className="text-gray-500">{r.sample}. </span>}
                  {r.href && <Link href={r.href} className="text-blue-600 hover:underline">{r.linkText ?? "See it"}</Link>}
                </span>
              </li>
            ))}
          </ul>
        </details>

        {editor && (
          <div className="flex flex-wrap items-center gap-4">
            {idea && <IdeaActions id={idea.id} days={days} directFix={idea.directFix} />}
            {first && ai && <WriteIdeas opportunity={o.key} days={days} again={!!idea} />}
          </div>
        )}
      </div>
    </li>
  );
}

function Empty({ sessions, days }: { sessions: number; days: number }) {
  return (
    <div className="p-6 text-sm text-gray-700">
      <p className="font-medium text-gray-900">{sessions < MIN_SESSIONS ? "Not enough data" : "No page is clearly below normal"}</p>
      <p className="mt-1 max-w-2xl">
        {sessions === 0 ? `No visits were recorded in the last ${days} days.` : `${count(sessions)} ${sessions === 1 ? "visit was" : "visits were"} recorded in the last ${days} days.`}{" "}
        A page gets on this list when it has at least {MIN_SESSIONS} visits and clearly loses more of them than normal: than other visitors to that page, than similar pages, or than the period before.
      </p>
    </div>
  );
}

const HowRanked = ({ learned }: { learned: Roadmap["learned"] }) => (
  <p className="border-t border-gray-100 p-4 text-xs text-gray-500">
    Ranked by revenue at stake × (0.5 + evidence ÷ 6) ÷ effort (low 1, medium 2, high 3). Revenue at stake is what the page would add if its whole gap to normal closed, so it is a ceiling and not a forecast.
    Pages can share the same lost orders, so do not add them up. The test length assumes a change wins back {percent(learned.share)} of the gap,{" "}
    {learned.tests === 0
      ? "a cautious starting point until your own tests finish."
      : `based on ${count(learned.tests)} finished ${learned.tests === 1 ? "test" : "tests"} of yours and a cautious starting point.`}{" "}
    It counts everyone who sees the page, at 95% confidence and 80% power.
  </p>
);

function Started({ ideas }: { ideas: Roadmap["started"] }) {
  if (ideas.length === 0) return null;
  return (
    <section className="rounded-lg border border-gray-200 bg-white p-4">
      <h2 className="mb-2 font-semibold text-gray-900">In progress and done</h2>
      <ul className="space-y-1 text-sm">
        {ideas.map((i) => (
          <li key={i.id}>
            {i.testId ? <Link href={`/tests/${i.testId}`} className="text-blue-600 hover:underline">{i.title}</Link> : i.title}
            <span className="text-gray-500"> · {i.test ? i.test.status.toLowerCase() : i.status === "DONE" ? "done without a test" : "its test was deleted"}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

const lift = (value: number) => `${value > 0 ? "+" : ""}${(value * 100).toFixed(1)}%`;

function Past({ tests }: { tests: PastTest[] }) {
  return (
    <section className="rounded-lg border border-gray-200 bg-white p-4">
      <h2 className="font-semibold text-gray-900">What your tests taught</h2>
      <p className="mb-3 text-xs text-gray-500">New ideas and test lengths build on these results.</p>
      {tests.length === 0 ? <p className="text-sm text-gray-600">No test has finished yet.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-100 text-left text-xs text-gray-500">
                <th className="py-2 pr-4 font-medium">Test</th><th className="py-2 pr-4 font-medium">Page</th><th className="py-2 pr-4 font-medium">Result</th>
                <th className="py-2 pr-4 text-right font-medium">Change</th><th className="py-2 pr-4 text-right font-medium">Likely between</th><th className="py-2 text-right font-medium">Visitors</th>
              </tr>
            </thead>
            <tbody>
              {tests.map((t) => (
                <tr key={t.id} className="border-b border-gray-50 tabular-nums">
                  <td className="py-2 pr-4"><Link href={`/tests/${t.id}`} className="text-blue-600 hover:underline">{t.name}</Link></td>
                  <td className="py-2 pr-4 text-gray-600">{t.path ?? "—"}</td>
                  <td className="py-2 pr-4 first-letter:uppercase">{t.outcome}</td>
                  <td className="py-2 pr-4 text-right">{t.lift === null || t.outcome === "not enough data" ? "—" : lift(t.lift)}</td>
                  <td className="py-2 pr-4 text-right">{t.low === null || t.high === null || t.outcome === "not enough data" ? "—" : `${lift(t.low)} and ${lift(t.high)}`}</td>
                  <td className="py-2 text-right">{count(t.visitors)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
