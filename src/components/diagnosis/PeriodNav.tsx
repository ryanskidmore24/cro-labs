import Link from "next/link";
import { PERIODS } from "./text";

export default function PeriodNav({ days, href, periods = PERIODS }: { days: number; periods?: number[]; href: (days: number) => string }) {
  return (
    <nav aria-label="Period" className="flex rounded-lg border border-gray-200 bg-white p-0.5 text-sm">
      {periods.map((d) => (
        <Link
          key={d}
          href={href(d)}
          aria-current={d === days ? "page" : undefined}
          className={`rounded-md px-3 py-1.5 ${d === days ? "bg-gray-900 text-white" : "text-gray-600 hover:text-gray-900"}`}
        >
          {d} days
        </Link>
      ))}
    </nav>
  );
}
