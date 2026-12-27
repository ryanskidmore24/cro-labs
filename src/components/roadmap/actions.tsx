"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FlaskConical, Sparkles } from "lucide-react";
import { Problem, secondary, useSend } from "@/components/diagnosis/actions";

const quiet = "text-xs text-gray-500 underline hover:text-gray-800 disabled:opacity-50";

export function WriteIdeas({ opportunity, days, again }: { opportunity: string; days: number; again: boolean }) {
  const { send, busy, error } = useSend();
  const write = () => {
    if (!again || confirm("Replace the ideas listed here for this page and step? Ideas you are testing stay.")) void send("/api/roadmap/ideas", "POST", { opportunity, days });
  };
  return (
    <div>
      <button onClick={write} disabled={busy} className={again ? quiet : secondary}>
        {!again && <Sparkles size={14} />} {busy ? "Writing, about a minute…" : again ? "Write other ideas" : "Write test ideas"}
      </button>
      <Problem text={error} />
    </div>
  );
}

export function IdeaActions({ id, days, directFix }: { id: string; days: number; directFix: boolean }) {
  const router = useRouter();
  const { send, busy, error } = useSend();
  const [making, setMaking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function makeTest() {
    setMaking(true);
    setProblem(null);
    try {
      const res = await fetch("/api/roadmap/test", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, days }) });
      const data = await res.json();
      if (res.ok) return router.push(`/builder?testId=${data.id}&url=${encodeURIComponent(data.url)}`);
      setProblem(data.error);
    } catch {
      setProblem("Something went wrong. Check your connection and try again.");
    }
    setMaking(false);
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        {!directFix && (
          <button onClick={makeTest} disabled={making || busy} className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50">
            <FlaskConical size={14} /> {making ? "Making a draft…" : "Build this test"}
          </button>
        )}
        <button onClick={() => send("/api/roadmap/ideas", "PATCH", { id, status: "DONE" })} disabled={making || busy} className={directFix ? secondary : quiet}>
          {directFix ? "Mark as fixed" : "Done without a test"}
        </button>
        <button onClick={() => confirm("Dismiss this idea? The AI will not suggest it again.") && send("/api/roadmap/ideas", "PATCH", { id, status: "DISMISSED" })} disabled={making || busy} className={quiet}>
          Dismiss
        </button>
      </div>
      <Problem text={problem ?? error} />
    </div>
  );
}

export function EffortPicker({ id, effort }: { id: string; effort: string }) {
  const { send, busy, error } = useSend();
  return (
    <>
      <select
        aria-label="Effort"
        value={effort}
        disabled={busy}
        onChange={(e) => send("/api/roadmap/ideas", "PATCH", { id, effort: e.target.value })}
        className="rounded-md border border-gray-200 bg-white px-2 py-1 text-sm disabled:opacity-50"
      >
        <option value="LOW">Low</option>
        <option value="MEDIUM">Medium</option>
        <option value="HIGH">High</option>
      </select>
      <Problem text={error} />
    </>
  );
}

export function AskBox() {
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function ask(e: React.FormEvent) {
    e.preventDefault();
    if (!question.trim()) return;
    setBusy(true);
    setAnswer(null);
    setError(null);
    try {
      const res = await fetch("/api/ai/query", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query: question }) });
      const data = await res.json();
      if (res.ok) setAnswer(data.answer);
      else setError(data.error);
    } catch {
      setError("Something went wrong. Check your connection and try again.");
    }
    setBusy(false);
  }

  return (
    <section className="rounded-lg border border-gray-200 bg-white p-4">
      <form onSubmit={ask} className="flex flex-wrap gap-2">
        <label htmlFor="ask" className="w-full text-sm font-medium text-gray-700">Ask about your store&apos;s last 30 days</label>
        <input
          id="ask"
          value={question}
          maxLength={1000}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="e.g. Which ad brings phone visitors who never add to cart?"
          className="min-w-0 flex-1 basis-60 rounded-md border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <button disabled={busy || !question.trim()} className={secondary}>{busy ? "Reading your numbers…" : "Ask"}</button>
      </form>
      <Problem text={error} />
      {answer && (
        <div role="status" className="mt-3 rounded-lg bg-gray-50 p-3 text-sm text-gray-800">
          <p className="whitespace-pre-wrap">{answer}</p>
          <p className="mt-2 text-xs text-gray-500">Written by AI from your totals. Check a number in Traffic or Diagnosis before you act on it.</p>
        </div>
      )}
    </section>
  );
}
