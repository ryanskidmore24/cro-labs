"use client";

import { useState } from "react";
import Link from "next/link";
import type { TestStatus } from "@prisma/client";
import { Badge } from "@/components/ui";
import { STATUS_BADGE } from "@/components/tests/status";
import { useTestAction } from "@/components/tests/useTestAction";
import { allowedActions, isEditable, type TestAction } from "@/lib/experiments/lifecycle";
import type { TestResultSummary } from "@/lib/stats/types";
import { bestReading, detectable, fromSummary, readings, type Reading } from "@/lib/stats/reading";
import { percent, type Progress, type ResultRules, type Verdict } from "@/lib/stats/rules";
import RulesForm from "@/components/tests/RulesForm";
import BayesianGauge from "@/components/dashboard/BayesianGauge";
import {
  Play,
  Pause,
  Archive,
  Square,
  PanelLeft,
  ChevronRight,
  CheckCircle2,
  XCircle,
  HelpCircle,
  AlertTriangle,
  Clock,
  TrendingUp,
  TrendingDown,
  type LucideIcon,
} from "lucide-react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";

interface TestDetailClientProps {
  test: {
    id: string;
    name: string;
    status: TestStatus;
    targetUrl: string;
    hypothesis: string | null;
    primaryKpi: string;
    deviceTarget: string;
    trafficPercent: number;
    effortEstimate: string | null;
    ownerName: string | null;
    createdAt: string;
    startedAt: string | null;
    endedAt: string | null;
    variants: Array<{
      id: string;
      name: string;
      isControl: boolean;
      trafficWeight: number;
      changes: Array<{ action: string; selector: string }>;
    }>;
  };
  /** Null until the test has been launched. */
  results: TestResultSummary | null;
  daily: Array<{ day: string; variantId: string; visitors: number }>;
  rules: { current: ResultRules; own: boolean; workspace: ResultRules };
  progress: Progress;
  canEdit: boolean;
}

const ACTIONS: Record<TestAction, { label: string; icon: LucideIcon; className: string }> = {
  launch: { label: "Launch", icon: Play, className: "bg-green-600 text-white hover:bg-green-700" },
  resume: { label: "Resume", icon: Play, className: "bg-green-600 text-white hover:bg-green-700" },
  pause: { label: "Pause", icon: Pause, className: "border border-gray-200 hover:bg-gray-50" },
  end: { label: "End test", icon: Square, className: "border border-gray-200 hover:bg-gray-50" },
  archive: { label: "Archive", icon: Archive, className: "border border-gray-200 hover:bg-gray-50" },
};

const LINE_COLORS = ["#3b82f6", "#8b5cf6", "#f59e0b"];

const signed = (percent: number) => `${percent >= 0 ? "+" : ""}${percent.toFixed(2)}%`;

export default function TestDetailClient({ test, results, daily, rules, progress, canEdit }: TestDetailClientProps) {
  const [activeTab, setActiveTab] = useState<"results" | "variants" | "settings" | "history">("results");
  const { run, busy, error } = useTestAction(test.id);

  const variantResults = results?.variants ?? [];
  const versions = variantResults.map(fromSummary);
  const read = new Map(readings(rules.current, versions).map((r) => [r.id, r]));
  const best = bestReading(rules.current, versions);
  const bestName = variantResults.find((v) => v.variantId === best?.id)?.variantName;
  const bayesian = rules.current.method === "bayesian";
  const smallest = bayesian ? null : detectable(rules.current, versions);
  const totalVisitors = variantResults.reduce((sum, v) => sum + v.impressions, 0);
  const totalConverters = variantResults.reduce((sum, v) => sum + v.conversions, 0);

  const chartData = [...new Set(daily.map((d) => d.day))].map((date) => ({
    date,
    ...Object.fromEntries(
      test.variants.map((v) => [v.id, daily.find((d) => d.day === date && d.variantId === v.id)?.visitors ?? 0]),
    ),
  }));

  const builderUrl = (variantId?: string) =>
    `/builder?${new URLSearchParams({ testId: test.id, url: test.targetUrl, ...(variantId && { variantId }) })}`;

  const tabs = [
    { key: "results", label: "Results" },
    { key: "variants", label: "Variants" },
    { key: "settings", label: "Settings" },
    { key: "history", label: "History" },
  ] as const;

  return (
    <div>
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div>
          <div className="flex items-center gap-2 text-sm text-gray-500 mb-1">
            <Link href="/tests" className="hover:text-blue-600">Tests</Link>
            <ChevronRight size={14} />
            <span className="text-gray-700">{test.name}</span>
          </div>
          <h1 className="text-2xl font-bold text-gray-900">{test.name}</h1>
          <div className="flex items-center gap-3 mt-2">
            <Badge variant={STATUS_BADGE[test.status]}>{test.status}</Badge>
            <span className="text-sm text-gray-500">{test.targetUrl}</span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {canEdit &&
            allowedActions(test.status).map((action) => {
              const { label, icon: Icon, className } = ACTIONS[action];
              return (
                <button
                  key={action}
                  disabled={busy}
                  onClick={() => run(action)}
                  className={`flex items-center gap-1 px-3 py-2 rounded-lg text-sm disabled:opacity-50 ${className}`}
                >
                  <Icon size={14} /> {label}
                </button>
              );
            })}
          <Link
            href={builderUrl()}
            className="flex items-center gap-1 px-3 py-2 bg-blue-600 text-white rounded-lg text-sm hover:bg-blue-700"
          >
            <PanelLeft size={14} /> {canEdit && isEditable(test.status) ? "Edit in Builder" : "View in Builder"}
          </Link>
        </div>
      </div>

      {error && (
        <p role="alert" className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </p>
      )}

      {/* Tabs */}
      <div className="flex gap-1 mb-6 border-b border-gray-200">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
              activeTab === tab.key
                ? "border-blue-600 text-blue-600"
                : "border-transparent text-gray-500 hover:text-gray-700"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Results Tab */}
      {activeTab === "results" && (
        <div className="space-y-6">
          {!results && (
            <p className="bg-white rounded-lg border border-gray-200 p-6 text-sm text-gray-500">
              Results appear here once the test is launched.
            </p>
          )}

          {results?.split.status === "mismatch" && (
            <div role="alert" className="flex gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
              <AlertTriangle size={18} className="mt-0.5 shrink-0" />
              <div>
                <p className="font-semibold">Traffic is not splitting as planned. Don&apos;t trust these results.</p>
                <p className="mt-1">
                  A split this uneven would happen by chance less than once in 1,000 tests. Something is usually broken: a
                  variant that fails to load, a redirect, or bots. Find the cause before acting on this test.
                </p>
              </div>
            </div>
          )}

          {results && !progress.ready && (
            <TooEarly
              rules={rules.current}
              progress={progress}
              converts={results.conversionMetric === "purchase" ? "Buyers" : "Visitors who added to cart"}
              ended={test.endedAt !== null}
              onChangeRules={canEdit ? () => setActiveTab("settings") : undefined}
            />
          )}

          {results && progress.ready && results.split.status !== "mismatch" && (
            <div>
              <VerdictLine verdict={best?.verdict ?? "no clear difference"} name={bestName} confidence={rules.current.confidence} ended={test.endedAt !== null} />
              {!bayesian && (
                <p className="mt-2 text-xs text-gray-500">
                  {smallest === null
                    ? "This test has too few visitors to detect any improvement reliably."
                    : `With this many visitors, a real improvement of ${signed(smallest * 100)} or more is found ${rules.current.power}% of the time. A smaller one can easily be missed.`}
                  {test.endedAt === null && " Stop when you planned to, not at the first winner: checking often and stopping early makes false winners more likely."}
                </p>
              )}
            </div>
          )}

          {/* Summary Cards */}
          {best && progress.ready && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="bg-white rounded-lg border border-gray-200 p-5 flex items-center gap-4">
                {bayesian && <BayesianGauge probability={best.certainty} size={80} />}
                <div>
                  <div className="text-sm text-gray-500">{bayesian ? "Chance of beating control" : "Confidence of a difference"}</div>
                  <div className={bayesian ? "text-lg font-bold text-gray-900" : "text-2xl font-bold text-gray-900"}>{percent(best.certainty)}</div>
                  <div className="text-xs text-gray-400">
                    {bestName}{!bayesian && `, p-value ${1 - best.certainty < 0.001 ? "below 0.001" : (1 - best.certainty).toFixed(3)}`}
                  </div>
                </div>
              </div>
              <div className="bg-white rounded-lg border border-gray-200 p-5">
                <div className="text-sm text-gray-500 mb-1">Conversion Lift</div>
                <div className="flex items-center gap-2">
                  {best.lift >= 0 ? (
                    <TrendingUp size={20} className="text-green-500" />
                  ) : (
                    <TrendingDown size={20} className="text-red-500" />
                  )}
                  <span className={`text-2xl font-bold ${best.lift >= 0 ? "text-green-600" : "text-red-600"}`}>
                    {signed(best.lift * 100)}
                  </span>
                </div>
                <div className="text-xs text-gray-400 mt-1">
                  {best.low === null || best.high === null
                    ? "Too few conversions for an interval"
                    : `${bayesian ? 95 : rules.current.confidence}% interval: ${signed(best.low * 100)} to ${signed(best.high * 100)}`}
                </div>
              </div>
              <div className="bg-white rounded-lg border border-gray-200 p-5">
                <div className="text-sm text-gray-500 mb-1">Unique visitors</div>
                <div className="text-2xl font-bold text-gray-900">{totalVisitors.toLocaleString("en-US")}</div>
                <div className="text-xs text-gray-400 mt-1">{totalConverters.toLocaleString("en-US")} {results?.conversionMetric === "purchase" ? "bought" : "added to cart"}</div>
              </div>
            </div>
          )}

          {/* Metrics Table */}
          {results && (
            <div className="overflow-x-auto bg-white rounded-lg border border-gray-200">
              <div className="p-4 border-b border-gray-100">
                <h3 className="font-semibold text-gray-900">Variant Comparison</h3>
                <p className="mt-1 text-xs text-gray-500">
                  {results.conversionMetric === "purchase"
                    ? "Each visitor counts once. Results compare visitors who bought, using the sales recorded on your store."
                    : "Each visitor counts once. Results compare adds to cart. Once the checkout pixel records a sale, they compare purchases instead."}
                </p>
              </div>
              <div className="overflow-x-auto"><table className="w-full">
                <thead>
                  <tr className="text-xs text-gray-500 uppercase tracking-wider border-b border-gray-100">
                    <th className="text-left py-3 px-4">Variant</th>
                    <th className="text-right py-3 px-4">Visitors</th>
                    <th className="text-right py-3 px-4">Added to cart</th>
                    <th className="text-right py-3 px-4">Bought</th>
                    <th className="text-right py-3 px-4">CVR</th>
                    <th className="text-right py-3 px-4">Orders</th>
                    <th className="text-right py-3 px-4">AOV</th>
                    <th className="text-right py-3 px-4">Revenue / visitor</th>
                    {progress.ready && <th className="text-right py-3 px-4">Lift</th>}
                    {progress.ready && <th className="text-right py-3 px-4">{bayesian ? "Probability" : "Confidence"}</th>}
                  </tr>
                </thead>
                <tbody>
                  {variantResults.map((v) => (
                    <tr key={v.variantId} className="border-b border-gray-50">
                      <td className="py-3 px-4">
                        <span className="font-medium text-gray-900">{v.variantName}</span>
                        {v.isControl && (
                          <span className="ml-2 text-xs bg-gray-100 text-gray-500 px-1.5 py-0.5 rounded">Control</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right text-sm">{v.impressions.toLocaleString("en-US")}</td>
                      <td className="py-3 px-4 text-right text-sm">{v.addedToCart.toLocaleString("en-US")}</td>
                      <td className="py-3 px-4 text-right text-sm">{v.purchasers.toLocaleString("en-US")}</td>
                      <td className="py-3 px-4 text-right text-sm font-medium">{(v.conversionRate * 100).toFixed(2)}%</td>
                      <td className="py-3 px-4 text-right text-sm">{v.orders.toLocaleString("en-US")}</td>
                      <td className="py-3 px-4 text-right text-sm">{v.orders > 0 ? v.aov.toFixed(2) : "—"}</td>
                      <td className="py-3 px-4 text-right text-sm">{v.orders > 0 ? v.revenuePerVisitor.toFixed(2) : "—"}</td>
                      {progress.ready && <ReadingCells reading={read.get(v.variantId)} />}
                    </tr>
                  ))}
                </tbody>
              </table></div>
            </div>
          )}

          {/* Conversion Chart */}
          {chartData.length > 0 && (
            <div className="bg-white rounded-lg border border-gray-200 p-4">
              <h3 className="font-semibold text-gray-900 mb-4">New converting visitors per day</h3>
              <ResponsiveContainer width="100%" height={300}>
                <LineChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                  <XAxis dataKey="date" tick={{ fontSize: 12 }} />
                  <YAxis tick={{ fontSize: 12 }} />
                  <Tooltip />
                  <Legend />
                  {test.variants.map((v, i) => (
                    <Line
                      key={v.id}
                      type="monotone"
                      dataKey={v.id}
                      name={v.name}
                      stroke={v.isControl ? "#9ca3af" : LINE_COLORS[(i - 1) % LINE_COLORS.length]}
                      strokeWidth={2}
                      dot={false}
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}

          {/* Guardrails */}
          {results && results.guardrails.length > 0 && (
            <div className="bg-white rounded-lg border border-gray-200 p-4">
              <h3 className="font-semibold text-gray-900 mb-3">Guardrail Metrics</h3>
              <div className="space-y-2">
                {results.guardrails.map((g) => (
                  <div key={g.metric} className="flex items-center justify-between py-2 px-3 bg-gray-50 rounded-lg">
                    <span className="text-sm text-gray-700">{g.metric.replace(/_/g, " ")}</span>
                    <div className="flex items-center gap-2 text-sm text-gray-500">
                      {g.currentValue === null ? "No data yet" : `${signed(g.currentValue * 100)} vs control`}
                      {g.currentValue === null ? (
                        <HelpCircle size={16} className="text-gray-400" />
                      ) : g.violated ? (
                        <XCircle size={16} className="text-red-500" />
                      ) : (
                        <CheckCircle2 size={16} className="text-green-500" />
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Variants Tab */}
      {activeTab === "variants" && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {test.variants.map((v) => (
            <div key={v.id} className="bg-white rounded-lg border border-gray-200 p-4">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <span className="font-medium text-gray-900">{v.name}</span>
                  {v.isControl && (
                    <Badge variant="neutral" size="sm" className="ml-2">Control</Badge>
                  )}
                </div>
                <span className="text-sm text-gray-500">{v.trafficWeight}% traffic</span>
              </div>
              {v.changes.length > 0 ? (
                <div className="space-y-2">
                  <p className="text-xs text-gray-500 uppercase tracking-wider">
                    {v.changes.length} change(s)
                  </p>
                  {v.changes.slice(0, 5).map((change, i) => (
                    <div key={i} className="text-xs bg-gray-50 rounded p-2 font-mono text-gray-600">
                      {change.action}: {change.selector}
                    </div>
                  ))}
                  {v.changes.length > 5 && (
                    <p className="text-xs text-gray-400">+{v.changes.length - 5} more</p>
                  )}
                </div>
              ) : (
                <p className="text-sm text-gray-400">
                  {v.isControl ? "Original page (no changes)" : "No changes defined yet"}
                </p>
              )}
              {!v.isControl && (
                <Link
                  href={builderUrl(v.id)}
                  className="mt-3 inline-flex items-center gap-1 text-sm text-blue-600 hover:underline"
                >
                  <PanelLeft size={14} /> {canEdit && isEditable(test.status) ? "Edit in Builder" : "View in Builder"}
                </Link>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Settings Tab */}
      {activeTab === "settings" && (
        <div className="max-w-2xl space-y-6">
        <div className="bg-white rounded-lg border border-gray-200 p-6">
          <h3 className="font-semibold text-gray-900 mb-4">Test Configuration</h3>
          <div className="space-y-4 text-sm">
            <div>
              <label className="text-gray-500 block mb-1">Hypothesis</label>
              <p className="text-gray-900 italic">{test.hypothesis || "—"}</p>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-gray-500 block mb-1">Primary KPI</label>
                <p className="font-medium">{test.primaryKpi.replace(/_/g, " ")}</p>
              </div>
              <div>
                <label className="text-gray-500 block mb-1">Device Target</label>
                <p className="font-medium">{test.deviceTarget}</p>
              </div>
              <div>
                <label className="text-gray-500 block mb-1">Traffic Allocation</label>
                <p className="font-medium">{test.trafficPercent}%</p>
              </div>
              <div>
                <label className="text-gray-500 block mb-1">Effort Estimate</label>
                <p className="font-medium">{test.effortEstimate || "—"}</p>
              </div>
            </div>
          </div>
        </div>
        <RulesForm testId={test.id} rules={rules.current} own={rules.own} workspace={rules.workspace} canEdit={canEdit} />
        </div>
      )}

      {/* History Tab */}
      {activeTab === "history" && (
        <div className="bg-white rounded-lg border border-gray-200 p-6">
          <h3 className="font-semibold text-gray-900 mb-4">Test History</h3>
          <div className="space-y-3">
            <div className="flex items-center gap-3 text-sm">
              <Clock size={14} className="text-gray-400" />
              <span className="text-gray-500">Created</span>
              <span className="text-gray-900">
                {new Date(test.createdAt).toLocaleDateString("en-US", { timeZone: "UTC" })} by {test.ownerName ?? "Unknown"}
              </span>
            </div>
            {test.startedAt && (
              <div className="flex items-center gap-3 text-sm">
                <Play size={14} className="text-green-500" />
                <span className="text-gray-500">Started</span>
                <span className="text-gray-900">{new Date(test.startedAt).toLocaleDateString("en-US", { timeZone: "UTC" })}</span>
              </div>
            )}
            {test.endedAt && (
              <div className="flex items-center gap-3 text-sm">
                <CheckCircle2 size={14} className="text-blue-500" />
                <span className="text-gray-500">Ended</span>
                <span className="text-gray-900">{new Date(test.endedAt).toLocaleDateString("en-US", { timeZone: "UTC" })}</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function TooEarly({ rules, progress, converts, ended, onChangeRules }: { rules: ResultRules; progress: Progress; converts: string; ended: boolean; onChangeRules?: () => void }) {
  const rows = [
    { label: "Visitors per version", have: progress.visitors, need: rules.minVisitors },
    { label: `${converts} per version`, have: progress.conversions, need: rules.minConversions },
    { label: "Full days running", have: progress.days, need: rules.minDays },
  ];
  return (
    <section className="rounded-lg border border-gray-200 bg-white p-5">
      <h3 className="font-semibold text-gray-900">{ended ? "Ended without enough data" : "Too early to tell"}</h3>
      <p className="mt-1 text-sm text-gray-600">
        {ended ? "Its lift and certainty are hidden, because this test ended before it reached its minimums." : "Lift and certainty appear once this test reaches all of its minimums."}
      </p>
      <dl className="mt-4 grid gap-4 sm:grid-cols-3">
        {rows.map(({ label, have, need }) => (
          <div key={label}>
            <dt className="text-xs text-gray-500">{label}</dt>
            <dd className="mt-1 text-sm font-medium tabular-nums text-gray-900">
              {have.toLocaleString("en-US")}{have >= need ? ` (needed ${need.toLocaleString("en-US")})` : ` of ${need.toLocaleString("en-US")}`}
              {have >= need && <CheckCircle2 size={14} aria-label="reached" className="ml-1.5 inline text-green-600" />}
            </dd>
            <dd aria-hidden className="mt-2 h-1.5 overflow-hidden rounded-full bg-gray-100">
              <div className={`h-full ${have >= need ? "bg-green-600" : "bg-blue-600"}`} style={{ width: `${Math.min(100, (have / need) * 100)}%` }} />
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-4 text-xs text-gray-500">
        The version with the fewest counts.{" "}
        {onChangeRules && <button onClick={onChangeRules} className="text-blue-600 hover:underline">Change the minimums</button>}
      </p>
    </section>
  );
}

function ReadingCells({ reading }: { reading: Reading | undefined }) {
  return (
    <>
      <td className="py-3 px-4 text-right text-sm">
        {reading ? <span className={reading.lift >= 0 ? "text-green-600" : "text-red-500"}>{signed(reading.lift * 100)}</span> : "—"}
      </td>
      <td className="py-3 px-4 text-right text-sm">{reading ? percent(reading.certainty) : "—"}</td>
    </>
  );
}

function VerdictLine({ verdict, name, confidence, ended }: { verdict: Verdict; name?: string; confidence: number; ended: boolean }) {
  const text = {
    won: `${name} ${ended ? "beat" : "beats"} the original at ${confidence}% confidence.`,
    lost: `The original ${ended ? "beat" : "beats"} ${name} at ${confidence}% confidence.`,
    "no clear difference": `No clear difference at ${confidence}% confidence${ended ? "" : " so far"}.`,
  }[verdict];
  const color = { won: "border-green-200 bg-green-50 text-green-800", lost: "border-red-200 bg-red-50 text-red-800", "no clear difference": "border-gray-200 bg-white text-gray-900" }[verdict];
  return <p className={`rounded-lg border p-4 text-sm font-medium ${color}`}>{text}</p>;
}
