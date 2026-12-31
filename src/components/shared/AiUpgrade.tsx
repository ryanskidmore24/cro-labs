import Link from "next/link";
import { Sparkles } from "lucide-react";

/** In place of an AI feature the plan doesn't include. */
export default function AiUpgrade({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-lg border border-blue-100 bg-blue-50 px-4 py-3 text-sm text-blue-900">
      <Sparkles size={16} className="mt-0.5 shrink-0" />
      <span>{children} <Link href="/settings/billing" className="font-medium underline">See plans</Link></span>
    </p>
  );
}
