"use client";

import { useCallback, useEffect, useState, type ComponentProps } from "react";
import { useRouter } from "next/navigation";
import InsightCard from "@/components/dashboard/InsightCard";
import { Brain, Search, Loader2, Sparkles, RefreshCw } from "lucide-react";

type Signal = Omit<ComponentProps<typeof InsightCard>, "onGenerateHypotheses" | "onCreateTest">;

/** Send a request and return its data, or throw an Error with a message to show. */
async function request<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(
    url,
    body === undefined
      ? undefined
      : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
  );
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error ?? "Something went wrong. Please try again.");
  return data;
}

const messageOf = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong.");

export default function InsightsPage() {
  const router = useRouter();
  const [signals, setSignals] = useState<Signal[]>([]);
  const [loading, setLoading] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [query, setQuery] = useState("");
  const [queryResult, setQueryResult] = useState<string | null>(null);
  const [querying, setQuerying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadSignals = useCallback(
    () =>
      request<{ signals: Signal[] }>("/api/insights")
        .then((data) => setSignals(data.signals))
        .catch((err) => setError(messageOf(err)))
        .finally(() => setLoading(false)),
    [],
  );

  useEffect(() => {
    void loadSignals();
  }, [loadSignals]);

  async function runFullAnalysis() {
    setAnalyzing(true);
    setError(null);
    setNotice(null);
    try {
      const { signalCount, warnings } = await request<{ signalCount: number; warnings: string[] }>("/api/ai/analyze", {});
      setNotice([`Analysis finished: ${signalCount} friction signals found.`, ...warnings].join(" "));
      await loadSignals();
    } catch (err) {
      setError(messageOf(err));
    }
    setAnalyzing(false);
  }

  async function handleGenerateHypotheses(signalId: string) {
    setError(null);
    try {
      const { hypotheses } = await request<Pick<Signal, "hypotheses">>("/api/ai/hypothesis", { signalId });
      setSignals((prev) => prev.map((s) => (s.id === signalId ? { ...s, hypotheses } : s)));
    } catch (err) {
      setError(messageOf(err));
    }
  }

  function handleCreateTest(hypothesisId: string) {
    router.push(`/tests/new?hypothesisId=${hypothesisId}`);
  }

  async function handleQuery() {
    if (!query.trim()) return;
    setQuerying(true);
    setQueryResult(null);
    try {
      setQueryResult((await request<{ answer: string }>("/api/ai/query", { query })).answer);
    } catch (err) {
      setQueryResult(messageOf(err));
    }
    setQuerying(false);
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">AI Insights</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            AI-detected friction signals and test suggestions
          </p>
        </div>
        <button
          onClick={runFullAnalysis}
          disabled={analyzing}
          className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
        >
          {analyzing ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
          {analyzing ? "Analyzing..." : "Run Full Analysis"}
        </button>
      </div>

      {error && (
        <p role="alert" className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>
      )}
      {notice && (
        <p role="status" className="mb-6 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">{notice}</p>
      )}

      {/* Natural Language Query */}
      <div className="bg-white rounded-lg border border-gray-200 p-4 mb-6">
        <div className="flex items-center gap-2 mb-2">
          <Sparkles size={16} className="text-blue-500" />
          <span className="text-sm font-medium text-gray-700">Ask about your store data</span>
        </div>
        <div className="flex gap-2">
          <div className="flex-1 relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleQuery()}
              placeholder="e.g., What page has the highest mobile drop-off this week?"
              className="w-full pl-9 pr-4 py-2.5 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            />
          </div>
          <button
            onClick={handleQuery}
            disabled={querying || !query.trim()}
            className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-40"
          >
            {querying ? <Loader2 size={16} className="animate-spin" /> : "Ask"}
          </button>
        </div>
        {queryResult && (
          <div className="mt-3 p-3 bg-blue-50 border border-blue-100 rounded-lg text-sm text-gray-800 whitespace-pre-wrap">
            {queryResult}
          </div>
        )}
      </div>

      {/* Friction Signals */}
      {loading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 size={24} className="animate-spin text-gray-400" />
        </div>
      ) : signals.length > 0 ? (
        <div className="space-y-3">
          {signals.map((signal) => (
            <InsightCard
              key={signal.id}
              {...signal}
              onGenerateHypotheses={handleGenerateHypotheses}
              onCreateTest={handleCreateTest}
            />
          ))}
        </div>
      ) : (
        <div className="bg-white rounded-lg border border-gray-200 p-12 text-center">
          <Brain size={48} className="mx-auto text-gray-300 mb-4" />
          <h3 className="text-lg font-medium text-gray-700 mb-2">No friction signals yet</h3>
          <p className="text-sm text-gray-500 mb-4 max-w-md mx-auto">
            Connect your integrations (GA4, Clarity, Search Console) and run a full analysis
            to detect friction points on your store.
          </p>
          <button
            onClick={runFullAnalysis}
            disabled={analyzing}
            className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700"
          >
            Run First Analysis
          </button>
        </div>
      )}
    </div>
  );
}
