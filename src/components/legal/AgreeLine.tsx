import Link from "next/link";
import { showLegal } from "@/lib/legal/details";

/** Sits right above the button it names, so nobody can miss what the button agrees to. */
export default function AgreeLine({ button, usBusiness = false }: { button: string; usBusiness?: boolean }) {
  if (!showLegal) return null;
  return (
    <p className="text-sm text-gray-700">
      By clicking “{button}” you agree to our{" "}
      <Link href="/terms" target="_blank" className="text-blue-700 underline">Terms of Service</Link> and{" "}
      <Link href="/dpa" target="_blank" className="text-blue-700 underline">Data Processing Agreement</Link>, and confirm you have read our{" "}
      <Link href="/privacy" target="_blank" className="text-blue-700 underline">Privacy Policy</Link>{usBusiness && " and that your business is in the United States"}.
    </p>
  );
}
