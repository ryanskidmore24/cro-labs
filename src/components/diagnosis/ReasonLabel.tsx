import { LABELS, type Reason } from "@/lib/diagnosis/diagnose";

const STYLE: Record<Reason["label"], string> = {
  measured: "bg-green-100 text-green-800",
  RECORDINGS: "bg-blue-100 text-blue-800",
  CUSTOMERS: "bg-purple-100 text-purple-800",
  AI: "border border-dashed border-amber-500 bg-amber-50 text-amber-800",
};

export default function ReasonLabel({ label }: { label: Reason["label"] }) {
  return <span className={`inline-block whitespace-nowrap rounded px-2 py-0.5 text-xs font-medium ${STYLE[label]}`}>{LABELS[label]}</span>;
}
