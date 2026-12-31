"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function ConfirmEmailActions() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function resend() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/auth/verify-email", { method: "POST" });
      const data = await res.json();
      if (data.confirmed) return router.refresh();
      setMessage(res.ok ? { ok: true, text: "Sent. Only the newest link works." } : { ok: false, text: data.error });
    } catch {
      setMessage({ ok: false, text: "Something went wrong. Please try again." });
    } finally {
      setBusy(false);
    }
  }

  async function signOut(to: string) {
    await fetch("/api/auth/signout", { method: "POST" });
    router.push(to);
    router.refresh();
  }

  return (
    <>
      <button
        onClick={resend}
        disabled={busy}
        className="mt-5 w-full py-2.5 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50 transition-colors"
      >
        {busy ? "Sending..." : "Send the email again"}
      </button>
      {message && <p role="status" className={`mt-3 text-sm ${message.ok ? "text-green-700" : "text-red-700"}`}>{message.text}</p>}
      <p className="mt-4 text-center text-xs text-gray-500">
        Wrong address?{" "}
        <button onClick={() => signOut("/signup")} className="font-medium text-blue-600 hover:underline">Sign up again</button>
        {" · "}
        <button onClick={() => signOut("/login")} className="font-medium text-blue-600 hover:underline">Sign out</button>
      </p>
    </>
  );
}
