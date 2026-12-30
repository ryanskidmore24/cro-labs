"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";

/** Code to paste somewhere else, with a copy button. */
export default function CopyBlock({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="relative">
      <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-gray-900 p-4 pr-24 font-mono text-xs leading-relaxed text-gray-100">
        {text}
      </pre>
      <button
        onClick={copy}
        aria-label={`Copy ${label}`}
        className="absolute right-3 top-3 flex items-center gap-1.5 rounded-md bg-gray-700 px-2.5 py-1.5 text-xs text-white hover:bg-gray-600"
      >
        {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}
