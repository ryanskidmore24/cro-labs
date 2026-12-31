"use client";

import Link from "next/link";
import { Badge } from "@/components/ui";
import BayesianGauge from "./BayesianGauge";
import { MoreHorizontal, ExternalLink, Pause, Archive } from "lucide-react";
import { useState } from "react";
import type { TestStatus } from "@prisma/client";
import { STATUS_BADGE } from "@/components/tests/status";
import { useTestAction } from "@/components/tests/useTestAction";
import type { Reading } from "@/lib/stats/reading";
import { percent, type ResultRules } from "@/lib/stats/rules";
import { allowedActions } from "@/lib/experiments/lifecycle";

interface TestRowProps {
  id: string;
  name: string;
  status: TestStatus;
  primaryKpi: string;
  /** Null until the test has enough data. */
  reading: (Reading & { method: ResultRules["method"] }) | null;
  /** Whole days since launch, up to the end of the test. */
  days: number | null;
  targetUrl?: string;
}

export default function TestRow({
  id,
  name,
  status,
  primaryKpi,
  reading,
  days,
  targetUrl,
}: TestRowProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  const { run, busy, error } = useTestAction(id);
  const actions = allowedActions(status);

  return (
    <tr className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
      <td className="py-3 px-4">
        <Link href={`/tests/${id}`} className="font-medium text-gray-900 hover:text-blue-600">
          {name}
        </Link>
        <div className="text-xs text-gray-500 truncate max-w-[200px]">{targetUrl}</div>
      </td>
      <td className="py-3 px-4">
        <Badge variant={STATUS_BADGE[status]}>{status}</Badge>
      </td>
      <td className="py-3 px-4 text-sm text-gray-600">{primaryKpi.replace("_", " ")}</td>
      <td className="py-3 px-4">
        {reading?.method === "bayesian" ? (
          <BayesianGauge probability={reading.certainty} size={48} />
        ) : reading ? (
          <span className="text-sm text-gray-900">{percent(reading.certainty)}<span className="block text-xs text-gray-500">confidence</span></span>
        ) : (
          <span className="text-xs text-gray-400">—</span>
        )}
      </td>
      <td className="py-3 px-4">
        {reading ? (
          <span className={reading.lift >= 0 ? "text-green-600 font-medium text-sm" : "text-red-500 font-medium text-sm"}>
            {reading.lift >= 0 ? "+" : ""}
            {(reading.lift * 100).toFixed(1)}%
          </span>
        ) : (
          <span className="text-xs text-gray-400">—</span>
        )}
      </td>
      <td className="py-3 px-4 text-sm text-gray-600">
        {days != null ? `${days}d` : "—"}
      </td>
      <td className="py-3 px-4 relative">
        <button
          onClick={() => setMenuOpen(!menuOpen)}
          aria-label="Test actions"
          className="p-1 rounded hover:bg-gray-200 text-gray-400"
        >
          <MoreHorizontal size={16} />
        </button>
        {menuOpen && (
          <>
            <div className="fixed inset-0 z-10" onClick={() => setMenuOpen(false)} />
            <div className="absolute right-4 top-8 z-20 bg-white border border-gray-200 rounded-lg shadow-lg py-1 w-40">
              <Link
                href={`/tests/${id}`}
                className="flex items-center gap-2 px-3 py-2 text-sm hover:bg-gray-50"
              >
                <ExternalLink size={14} /> View details
              </Link>
              {actions.includes("pause") && (
                <button
                  disabled={busy}
                  onClick={() => run("pause")}
                  className="flex items-center gap-2 px-3 py-2 text-sm hover:bg-gray-50 w-full text-left disabled:opacity-50"
                >
                  <Pause size={14} /> Pause test
                </button>
              )}
              {actions.includes("archive") && (
                <button
                  disabled={busy}
                  onClick={() => run("archive")}
                  className="flex items-center gap-2 px-3 py-2 text-sm text-red-600 hover:bg-red-50 w-full text-left disabled:opacity-50"
                >
                  <Archive size={14} /> Archive
                </button>
              )}
              {error && <p role="alert" className="px-3 py-2 text-xs text-red-600">{error}</p>}
            </div>
          </>
        )}
      </td>
    </tr>
  );
}
