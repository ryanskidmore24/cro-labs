import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import NavBar from "@/components/shared/NavBar";
import { LEGAL_DATE, legalComplete, showLegal } from "@/lib/legal/details";

export interface Section {
  title: string;
  body: ReactNode;
}

/** A detail that is still missing, marked so that nobody overlooks it. */
export function Detail({ value, name }: { value: string | null; name: string }) {
  return value ? <>{value}</> : <mark className="bg-yellow-200 px-1">[{name}]</mark>;
}

export function List({ items }: { items: ReactNode[] }) {
  return (
    <ul className="list-disc space-y-1.5 pl-5">
      {items.map((item, i) => <li key={i}>{item}</li>)}
    </ul>
  );
}

export function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[32rem] border-collapse text-left text-sm">
        <thead>
          <tr>{head.map((h) => <th key={h} scope="col" className="border-b border-gray-300 py-2 pr-4 font-semibold text-gray-900">{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>{row.map((cell, j) => <td key={j} className="border-b border-gray-200 py-2 pr-4 align-top">{cell}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function LegalPage({ title, intro, sections }: { title: string; intro: ReactNode; sections: Section[] }) {
  if (!showLegal) notFound();
  return (
    <div className="min-h-screen bg-white">
      <NavBar />
      <main className="mx-auto max-w-3xl px-6 py-12">
        {!legalComplete && (
          <p role="note" className="mb-8 rounded-lg border border-yellow-300 bg-yellow-50 px-4 py-3 text-sm text-yellow-900">
            Draft for legal review. The live site does not show this page until the marked details are filled in.
          </p>
        )}
        <h1 className="text-3xl font-bold text-gray-900">{title}</h1>
        <p className="mt-2 text-sm text-gray-500">Effective {LEGAL_DATE}</p>
        <div className="mt-6 space-y-3 leading-relaxed text-gray-700">{intro}</div>
        {sections.map((s, i) => (
          <section key={s.title} className="mt-10">
            <h2 className="mb-3 text-xl font-semibold text-gray-900">{i + 1}. {s.title}</h2>
            <div className="space-y-3 leading-relaxed text-gray-700">{s.body}</div>
          </section>
        ))}
        <p className="mt-12 flex flex-wrap gap-x-6 gap-y-2 border-t border-gray-200 pt-6 text-sm text-blue-700">
          <Link href="/privacy" className="underline">Privacy Policy</Link>
          <Link href="/terms" className="underline">Terms of Service</Link>
          <Link href="/dpa" className="underline">Data Processing Agreement</Link>
        </p>
      </main>
    </div>
  );
}
