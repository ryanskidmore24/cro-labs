"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";

export default function ReconcileButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function check() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/orders/sync", { method: "POST" });
      if (!res.ok) setError((await res.json()).error);
      router.refresh();
    } catch {
      setError("Something went wrong. Check your connection and try again.");
    }
    setBusy(false);
  }

  return (
    <div className="text-right">
      <button
        onClick={check}
        disabled={busy}
        className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm hover:bg-gray-50 disabled:opacity-50"
      >
        <RefreshCw size={14} className={busy ? "animate-spin" : ""} /> {busy ? "Checking…" : "Check against Shopify"}
      </button>
      {error && <p role="alert" className="mt-1 max-w-sm text-xs text-red-600">{error}</p>}
    </div>
  );
}
