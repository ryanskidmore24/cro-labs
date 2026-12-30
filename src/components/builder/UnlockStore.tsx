'use client';

import { useState, type FormEvent } from 'react';

/** Asks for the password of a store that isn't open to the public, such as a development store. */
export default function UnlockStore({ targetUrl, onUnlock }: { targetUrl: string; onUnlock: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/proxy/unlock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: targetUrl, password }),
      });
      if (res.ok) return onUnlock();
      setError((await res.json().catch(() => null))?.error ?? 'Something went wrong. Try again.');
    } catch {
      setError('Something went wrong. Try again.');
    }
    setBusy(false);
  }

  return (
    <div className="absolute inset-0 flex items-center justify-center bg-gray-100 p-6">
      <form onSubmit={handleSubmit} className="w-full max-w-sm space-y-3 rounded-lg bg-white p-6 shadow">
        <h2 className="text-base font-semibold text-gray-900">This store is locked</h2>
        <p className="text-sm text-gray-600">
          Enter the store password to edit its pages. In Shopify, it is under Online Store, Preferences.
        </p>
        <label className="block text-sm font-medium text-gray-700">
          Store password
          <input
            type="password"
            autoComplete="off"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
          />
        </label>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <button
          type="submit"
          disabled={busy || !password}
          className="w-full rounded-md bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
        >
          {busy ? 'Opening…' : 'Open store'}
        </button>
      </form>
    </div>
  );
}
