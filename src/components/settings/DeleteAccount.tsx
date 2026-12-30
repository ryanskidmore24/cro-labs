"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

interface Props {
  what: "workspace" | "login";
  /** What the person has to type: the workspace name or their email address. */
  confirmWith: string;
}

const TEXT = {
  workspace: {
    title: "Delete workspace",
    text: "Deletes this workspace for everyone: tests, results, visits, orders, connections and logins that belong to no other workspace. A paid plan is cancelled. This can't be undone.",
    after: "Then remove the script, the checkout pixel and the app from your store. They stop recording right away, but only you can take them out.",
    type: "Type the workspace name to confirm:",
  },
  login: {
    title: "Delete my login",
    text: "Deletes your name, email address and password, and removes you from every workspace. The workspaces and their tests stay. This can't be undone.",
    after: null,
    type: "Type your email address to confirm:",
  },
};

export default function DeleteAccount({ what, confirmWith }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { title, text, after, type } = TEXT[what];

  async function remove(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await fetch("/api/account", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ what, confirm: typed }),
    }).catch(() => null);
    if (res?.ok) {
      router.push("/");
      router.refresh();
      return;
    }
    const data = await res?.json().catch(() => null);
    setError(data?.error ?? "It could not be deleted. Please try again.");
    setBusy(false);
  }

  return (
    <section className="mt-6 rounded-lg border border-red-200 bg-white p-6">
      <h2 className="text-sm font-medium text-gray-900">{title}</h2>
      <p className="mt-1 text-sm text-gray-600">{text}</p>
      {after && <p className="mt-2 text-sm text-gray-600">{after}</p>}
      {!open ? (
        <button onClick={() => setOpen(true)} className="mt-4 rounded-lg border border-red-300 px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50">
          {title}
        </button>
      ) : (
        <form onSubmit={remove} className="mt-4">
          <label htmlFor="confirm-delete" className="block text-sm text-gray-700">
            {type} <strong className="break-all">{confirmWith}</strong>
          </label>
          <div className="mt-2 flex flex-wrap gap-2">
            <input
              id="confirm-delete"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="off"
              className="min-w-0 flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm focus:ring-2 focus:ring-red-500"
            />
            <button
              disabled={busy || typed.trim() !== confirmWith.trim()}
              className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
            >
              {busy ? "Deleting…" : "Delete for good"}
            </button>
            <button type="button" onClick={() => { setOpen(false); setTyped(""); setError(""); }} disabled={busy} className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50">
              Cancel
            </button>
          </div>
        </form>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
    </section>
  );
}
