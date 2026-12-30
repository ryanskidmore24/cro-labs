"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { TestAction } from "@/lib/experiments/lifecycle";

const CONFIRM: Partial<Record<TestAction, string>> = {
  launch: "Launch this test? Visitors to the page will start seeing the variant, and variants can't be edited after this.",
  end: "End this test? It can't be started again.",
  archive: "Archive this test?",
};

/** Launch, pause, resume, end or archive a test, then refresh the page's data. */
export function useTestAction(testId: string) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: TestAction) {
    const question = CONFIRM[action];
    if (question && !window.confirm(question)) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/tests/${testId}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      if (res.ok) router.refresh();
      else setError((await res.json()).error ?? "Something went wrong.");
    } catch {
      setError("Something went wrong. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return { run, busy, error };
}
