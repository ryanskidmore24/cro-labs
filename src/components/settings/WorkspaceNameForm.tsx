"use client";

import { useState, type FormEvent } from "react";

export default function WorkspaceNameForm({ name: savedName, canEdit }: { name: string; canEdit: boolean }) {
  const [name, setName] = useState(savedName);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");

  async function save(e: FormEvent) {
    e.preventDefault();
    setStatus("saving");
    const res = await fetch("/api/org", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    }).catch(() => null);
    setStatus(res?.ok ? "saved" : "error");
  }

  return (
    <form onSubmit={save} className="rounded-lg border border-gray-200 bg-white p-6">
      <label htmlFor="workspace-name" className="block text-sm font-medium text-gray-700 mb-1">
        Workspace name
      </label>
      <div className="flex gap-2">
        <input
          id="workspace-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          disabled={!canEdit}
          maxLength={100}
          required
          className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 disabled:bg-gray-50"
        />
        {canEdit && (
          <button
            disabled={status === "saving" || !name.trim()}
            className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
          >
            {status === "saving" ? "Saving…" : "Save"}
          </button>
        )}
      </div>
      {status === "saved" && <p role="status" className="mt-2 text-sm text-green-600">Saved.</p>}
      {status === "error" && <p role="alert" className="mt-2 text-sm text-red-600">The name could not be saved.</p>}
    </form>
  );
}
