"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { MIN_FOR_FREQUENTIST, type ResultRules } from "@/lib/stats/rules";

type NumberKey = Exclude<keyof ResultRules, "method">;

const FIELDS: Array<{ key: NumberKey; label: string; help: string; min: number; max: number; step: number }> = [
  { key: "minVisitors", label: "Visitors per version", help: "Unique visitors every version needs", min: 1, max: 1_000_000, step: 1 },
  { key: "minConversions", label: "Conversions per version", help: "Buyers, or adds to cart until your store's sales are recorded", min: 1, max: 100_000, step: 1 },
  { key: "minDays", label: "Days running", help: "7 covers every day of the week once", min: 1, max: 90, step: 1 },
  { key: "confidence", label: "Confidence for a winner (%)", help: "", min: 80, max: 99.9, step: 0.1 },
  { key: "power", label: "Power (%)", help: "How often a real difference should be found", min: 50, max: 99, step: 1 },
];

const METHODS = [
  { value: "bayesian", label: "Bayesian", help: "Shows the chance that a version beats the original." },
  { value: "frequentist", label: "Frequentist", help: "Shows how unlikely the difference is to be luck, with a t-test. Set the length of the test in advance." },
] as const;

export const describeRules = (r: ResultRules) =>
  `${r.method === "bayesian" ? "Bayesian" : "Frequentist"}, ${r.minVisitors.toLocaleString("en-US")} visitors and ${r.minConversions.toLocaleString("en-US")} conversions per version, ${r.minDays} ${r.minDays === 1 ? "day" : "days"}, ${r.confidence}% confidence${r.method === "frequentist" ? `, ${r.power}% power` : ""}`;

interface Props {
  /** The test these rules are for. Without it, they are the workspace's. */
  testId?: string;
  rules: ResultRules;
  /** Only for a test: whether it has rules of its own, and what it follows otherwise. */
  own?: boolean;
  workspace?: ResultRules;
  canEdit: boolean;
}

export default function RulesForm({ testId, rules, own = true, workspace, canEdit }: Props) {
  const router = useRouter();
  const [custom, setCustom] = useState(own);
  const [values, setValues] = useState(() => Object.fromEntries(FIELDS.map((f) => [f.key, String(rules[f.key])])) as Record<NumberKey, string>);
  const [method, setMethod] = useState(rules.method);
  const frequentist = method === "frequentist";
  const [status, setStatus] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState("");

  async function save(e: FormEvent) {
    e.preventDefault();
    setStatus("saving");
    setError("");
    const next = custom ? { method, ...Object.fromEntries(FIELDS.map((f) => [f.key, Number(values[f.key])])) } : null;
    const res = await fetch(testId ? `/api/tests/${testId}/rules` : "/api/org", {
      method: testId ? "PUT" : "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(testId ? { rules: next } : { resultRules: next }),
    }).catch(() => null);
    if (res?.ok) {
      setStatus("saved");
      router.refresh();
      return;
    }
    setError((await res?.json().catch(() => null))?.error ?? "The rules could not be saved.");
    setStatus("idle");
  }

  return (
    <form onSubmit={save} onChange={() => setStatus("idle")} className="rounded-lg border border-gray-200 bg-white p-6">
      <h2 className="text-sm font-medium text-gray-900">When results count</h2>
      <p className="mt-1 text-sm text-gray-600">
        Lift and certainty stay hidden until a test reaches all of the minimums.{" "}
        {testId ? "A change here applies to this test only." : "Every test follows these unless it has its own, including tests that are running or finished."}
      </p>

      {workspace && (
        <fieldset disabled={!canEdit} className="mt-4 space-y-2 text-sm text-gray-900">
          <legend className="sr-only">Which rules this test follows</legend>
          <label className="flex items-start gap-2">
            <input type="radio" name="rules" checked={!custom} onChange={() => setCustom(false)} className="mt-1" />
            <span>
              Workspace rules
              <span className="block text-xs text-gray-500">{describeRules(workspace)}</span>
            </span>
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="rules" checked={custom} onChange={() => setCustom(true)} /> Own rules for this test
          </label>
        </fieldset>
      )}

      {custom && (
        <fieldset disabled={!canEdit} className="mt-4 space-y-2 text-sm text-gray-900">
          <legend className="mb-2 font-medium text-gray-700">Type of stats</legend>
          {METHODS.map((m) => (
            <label key={m.value} className="flex items-start gap-2">
              <input type="radio" name="method" checked={method === m.value} onChange={() => setMethod(m.value)} className="mt-1" />
              <span>
                {m.label}
                <span className="block text-xs text-gray-500">{m.help}</span>
              </span>
            </label>
          ))}
          <p className="text-xs text-gray-500">Choose before you launch. Picking whichever type shows a winner makes false winners more likely.</p>
        </fieldset>
      )}

      {custom && (
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {FIELDS.filter((f) => f.key !== "power" || frequentist).map((f) => (
            <label key={f.key} className="block text-sm font-medium text-gray-700">
              {f.label}
              <input
                type="number"
                inputMode="decimal"
                min={f.key === "minConversions" && frequentist ? MIN_FOR_FREQUENTIST : f.min}
                max={f.max}
                step={f.step}
                required
                disabled={!canEdit}
                value={values[f.key]}
                onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm font-normal focus:ring-2 focus:ring-blue-500 disabled:bg-gray-50"
              />
              <span className="mt-1 block text-xs font-normal text-gray-500">{f.key === "confidence" ? (frequentist ? "Two-tailed, corrected for several variants" : "Chance of beating the original") : f.help}</span>
            </label>
          ))}
        </div>
      )}

      {canEdit && (
        <button disabled={status === "saving"} className="mt-4 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50">
          {status === "saving" ? "Saving…" : "Save rules"}
        </button>
      )}
      {status === "saved" && <p role="status" className="mt-2 text-sm text-green-600">Saved.</p>}
      {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
    </form>
  );
}
