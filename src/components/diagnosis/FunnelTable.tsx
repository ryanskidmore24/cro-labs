import Link from "next/link";
import type { Comparison, Funnel } from "@/lib/diagnosis/compare";
import type { Row, View } from "@/lib/diagnosis/diagnose";
import { STEPS } from "@/lib/diagnosis/visits";
import { against, count, detailHref, leftAt, money, percent, rowDetail, rowName, unclearText } from "./text";

/** One line per ad, page, device and so on: how many went on at each step, and what is normal. */
export default function FunnelTable({ view, rows, days, currency, link = true }: {
  view: View; rows: Row[]; days: number; currency: string | null; link?: boolean;
}) {
  const showSpend = rows.some((r) => r.spend !== null);
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-gray-100 text-xs uppercase tracking-wider text-gray-500">
            <Th left>{HEADING[view]}</Th>
            <Th left>Result</Th>
            {showSpend && <Th>Spend</Th>}
            <Th>Visits</Th>
            {STEPS.map((s) => <Th key={s.key}>{s.label}</Th>)}
            <Th>Orders per visit</Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className="border-b border-gray-50 align-top">
              <td className="max-w-60 px-4 py-3">
                {link ? (
                  <Link href={detailHref(view, row.key, days)} className="block truncate font-medium text-blue-600 hover:underline" title={rowName(view, row)}>
                    {rowName(view, row)}
                  </Link>
                ) : (
                  <span className="block truncate font-medium text-gray-900" title={rowName(view, row)}>{rowName(view, row)}</span>
                )}
                {rowDetail(row) && <span className="block truncate text-xs text-gray-500" title={rowDetail(row)}>{rowDetail(row)}</span>}
              </td>
              <td className="min-w-44 max-w-56 px-3 py-3"><Result view={view} funnel={row.funnel} spend={row.spend} /></td>
              {showSpend && <Td>{row.spend === null ? "—" : money(row.spend, currency)}</Td>}
              <Td>{count(row.funnel.sessions)}</Td>
              {row.funnel.steps.map((s) => <Step key={s.key} view={view} step={s} />)}
              <Step view={view} step={row.funnel.overall} />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const HEADING: Record<View, string> = {
  ads: "Ad", adGroups: "Ad set or ad group", messages: "Message", landing: "Landing page",
  devices: "Device", visitors: "Visitor", channels: "Channel",
};

function Step({ view, step }: { view: View; step: Comparison }) {
  const drop = step.verdict === "drop";
  return (
    <td
      className={`whitespace-nowrap px-3 py-3 text-right tabular-nums ${drop ? "bg-red-50" : ""}`}
      title={step.unclear ? `Not enough data: ${unclearText(view, step.unclear)}.` : `${count(step.passed)} of ${count(step.entered)}`}
    >
      <span className={drop ? "font-semibold text-red-700" : step.verdict === "normal" ? "text-gray-900" : "text-gray-400"}>
        {percent(step.rate)}{drop && <span className="sr-only"> (below normal)</span>}
      </span>
      <span className="block text-xs text-gray-500">{against(step) ?? " "}</span>
    </td>
  );
}

export function Result({ view, funnel, spend }: { view: View; funnel: Funnel; spend?: number | null }) {
  if (funnel.leak) return <span className="font-medium text-red-700">Leaves {leftAt(funnel.leak.key)}</span>;
  if (funnel.verdict === "normal") return <span className="text-gray-700">No clear drop</span>;
  if (funnel.sessions === 0 && spend) return <span className="text-amber-700">Costs money, but no visit was recorded. Check its link.</span>;
  return (
    <span className="text-gray-500">
      Not enough data
      {funnel.unclear && <span className="block text-xs">{unclearText(view, funnel.unclear)}</span>}
    </span>
  );
}

const Th = ({ children, left }: { children: React.ReactNode; left?: boolean }) => (
  <th className={`px-3 py-3 first:pl-4 align-bottom font-medium ${left ? "text-left" : "text-right"}`}>{children}</th>
);
const Td = ({ children }: { children: React.ReactNode }) => (
  <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-gray-700">{children}</td>
);
