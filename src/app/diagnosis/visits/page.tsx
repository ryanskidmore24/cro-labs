import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { count, daysOf, detailHref, leftAt, rowName } from "@/components/diagnosis/text";
import { dateTime } from "@/components/traffic/format";
import { getMember } from "@/lib/auth/member";
import { findRow, isView, loadDiagnosis, visitsThatLeft } from "@/lib/diagnosis/diagnose";
import { STEPS } from "@/lib/diagnosis/visits";

/** The recorded visits behind a measured number. */
export default async function VisitsPage({ searchParams }: { searchParams: Promise<{ view?: string; key?: string; days?: string; step?: string }> }) {
  const member = await getMember();
  if (!member) redirect("/login");
  const { view, key, days: asked, step: stepKey } = await searchParams;
  const days = daysOf(asked);
  const step = STEPS.find((s) => s.key === stepKey)?.key;
  if (!isView(view) || !key || !step) notFound();

  const data = await loadDiagnosis(member.orgId, days);
  const row = findRow(data, view, key);
  if (!row) notFound();
  const visits = await visitsThatLeft(data, view, key, step);

  return (
    <div className="max-w-5xl">
      <p className="mb-1 flex items-center gap-2 text-sm text-gray-500">
        <Link href="/diagnosis" className="hover:text-blue-600">Diagnosis</Link>
        <ChevronRight size={14} />
        <Link href={detailHref(view, key, days)} className="truncate hover:text-blue-600">{rowName(view, row)}</Link>
      </p>
      <h1 className="text-2xl font-bold text-gray-900">Visits that left {leftAt(step)}</h1>
      <p className="mb-6 mt-0.5 text-sm text-gray-500">
        {visits.length === 100 ? "The latest 100" : count(visits.length)}, in the last {days} days
      </p>
      <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-gray-100 text-left text-xs text-gray-500">{["Started", "Landing page", "Device", "Visitor", ""].map((h, i) => <th key={i} className="px-4 py-3 font-medium">{h}</th>)}</tr></thead>
          <tbody>
            {visits.map((v) => (
              <tr key={v.id} className="border-b border-gray-50">
                <td className="whitespace-nowrap px-4 py-3">{dateTime(v.startedAt)}</td>
                <td className="max-w-xs truncate px-4 py-3 text-gray-600">{v.path}</td>
                <td className="px-4 py-3 text-gray-600">{v.device}</td>
                <td className="px-4 py-3 text-gray-600">{v.isNew ? "New" : "Returning"}{v.later && " · bought later"}</td>
                <td className="whitespace-nowrap px-4 py-3"><Link href={`/traffic/sessions/${v.id}`} className="text-blue-600 hover:underline">View visit</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
