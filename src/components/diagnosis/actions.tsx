"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw, Sparkles, Trash2 } from "lucide-react";

export const secondary = "inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm hover:bg-gray-50 disabled:opacity-50";
const field = "w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500";

/** Sends one change, shows why if it was refused, and reloads the page's data. */
export function useSend() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function send(url: string, method: string, body?: object): Promise<boolean> {
    setBusy(true);
    setError(null);
    let ok = false;
    try {
      const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
      ok = res.ok;
      if (!ok) setError((await res.json()).error ?? "That did not work. Please try again.");
      router.refresh();
    } catch {
      setError("Something went wrong. Check your connection and try again.");
    }
    setBusy(false);
    return ok;
  }
  return { send, busy, error };
}

export const Problem = ({ text }: { text: string | null }) => (text ? <p role="alert" className="mt-1 max-w-sm text-xs text-red-600">{text}</p> : null);

export function RefreshButton() {
  const { send, busy, error } = useSend();
  return (
    <div>
      <button onClick={() => send("/api/diagnosis/refresh", "POST")} disabled={busy} className={secondary}>
        <RefreshCw size={14} className={busy ? "animate-spin" : ""} /> {busy ? "Reading…" : "Read ads again"}
      </button>
      <Problem text={error} />
    </div>
  );
}

export function CompareButton({ platform, adId, path, again }: { platform: string; adId: string; path: string; again: boolean }) {
  const { send, busy, error } = useSend();
  return (
    <div>
      <button onClick={() => send("/api/diagnosis/promise", "POST", { platform, adId, path })} disabled={busy} className={secondary}>
        <Sparkles size={14} /> {busy ? "Comparing…" : again ? "Compare again" : "Compare with the page"}
      </button>
      <Problem text={error} />
    </div>
  );
}

export function RemoveNote({ id }: { id: string }) {
  const { send, busy, error } = useSend();
  return (
    <>
      <button
        onClick={() => confirm("Remove this reason?") && send(`/api/diagnosis/evidence?id=${id}`, "DELETE")}
        disabled={busy}
        aria-label="Remove this reason"
        className="text-gray-400 hover:text-red-600 disabled:opacity-50"
      >
        <Trash2 size={14} />
      </button>
      <Problem text={error} />
    </>
  );
}

export function AngleField({ platform, adId, angle }: { platform: string; adId: string; angle: string | null }) {
  const { send, busy, error } = useSend();
  const [value, setValue] = useState(angle ?? "");
  return (
    <form onSubmit={(e) => { e.preventDefault(); void send("/api/diagnosis/angle", "PUT", { platform, adId, angle: value }); }}>
      <label htmlFor="angle" className="block text-xs font-medium text-gray-700">Angle</label>
      <p className="mb-1 text-xs text-gray-500">Ads with the same angle are judged together while each is too small. Empty means by their words.</p>
      <div className="flex gap-2">
        <input id="angle" value={value} onChange={(e) => setValue(e.target.value)} maxLength={80} placeholder="e.g. Free shipping" className={field} />
        <button disabled={busy || value.trim() === (angle ?? "")} className={secondary}>Save</button>
      </div>
      <Problem text={error} />
    </form>
  );
}

const KINDS = {
  RECORDINGS: { label: "Seen in recordings", text: "What happened in the recordings?", sample: "Recordings that showed it" },
  CUSTOMERS: { label: "Said by customers", text: "What did customers say?", sample: "Customers who said it" },
} as const;

export function AddReason({ paths }: { paths: string[] }) {
  const { send, busy, error } = useSend();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<keyof typeof KINDS>("RECORDINGS");

  if (!open) return <button onClick={() => setOpen(true)} className={secondary}>Add a reason</button>;

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const saved = await send("/api/diagnosis/evidence", "POST", {
      kind, path: data.get("path"), text: data.get("text"), sampleSize: Number(data.get("sampleSize")), url: data.get("url"),
    });
    if (saved) setOpen(false);
  }

  return (
    <form onSubmit={save} className="space-y-3 rounded-lg border border-gray-200 bg-gray-50 p-4">
      <fieldset className="flex gap-4 text-sm">
        <legend className="sr-only">Where it comes from</legend>
        {(Object.keys(KINDS) as Array<keyof typeof KINDS>).map((k) => (
          <label key={k} className="flex items-center gap-1.5">
            <input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} /> {KINDS[k].label}
          </label>
        ))}
      </fieldset>
      <label className="block text-xs font-medium text-gray-700">
        {KINDS[kind].text}
        <textarea name="text" required minLength={3} maxLength={1000} rows={2} className={`mt-1 font-normal ${field}`} />
        <span className="font-normal text-gray-500">Leave out names, emails and addresses.</span>
      </label>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block text-xs font-medium text-gray-700">
          Landing page
          <select name="path" className={`mt-1 font-normal ${field}`}>{paths.map((p) => <option key={p}>{p}</option>)}</select>
        </label>
        <label className="block text-xs font-medium text-gray-700">
          {KINDS[kind].sample}
          <input name="sampleSize" type="number" required min={1} className={`mt-1 font-normal ${field}`} />
        </label>
        <label className="block text-xs font-medium text-gray-700">
          Link to the evidence
          <input name="url" type="url" required placeholder="https://" className={`mt-1 font-normal ${field}`} />
        </label>
      </div>
      <Problem text={error} />
      <div className="flex gap-2">
        <button disabled={busy} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50">Save</button>
        <button type="button" onClick={() => setOpen(false)} className={secondary}>Cancel</button>
      </div>
    </form>
  );
}
