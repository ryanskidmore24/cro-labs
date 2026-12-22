"use client";

import { useState } from "react";
import Link from "next/link";
import { FlaskConical, Menu, X } from "lucide-react";

interface NavLink { label: string; href: string; external?: boolean; }
interface NavBarProps { links?: NavLink[]; }

const DEFAULT_LINKS: NavLink[] = [
  { label: "Pricing", href: "/pricing" },
  { label: "Features", href: "/#features" },
  { label: "How it works", href: "/#how-it-works" },
];

export default function NavBar({ links = DEFAULT_LINKS }: NavBarProps) {
  const [open, setOpen] = useState(false);
  return (
    <nav className="border-b border-gray-100 sticky top-0 bg-white/90 backdrop-blur-sm z-50">
      <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2">
          <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center">
            <FlaskConical size={18} className="text-white" />
          </div>
          <span className="font-bold text-gray-900 text-lg">Conversion Path</span>
        </Link>
        <div className="hidden md:flex items-center gap-8 text-sm text-gray-600">
          {links.map((l) => l.external
            ? <a key={l.label} href={l.href} className="hover:text-gray-900 transition-colors">{l.label}</a>
            : <Link key={l.label} href={l.href} className="hover:text-gray-900 transition-colors">{l.label}</Link>
          )}
        </div>
        <div className="hidden md:flex items-center gap-3">
          <Link href="/login" className="text-sm text-gray-600 hover:text-gray-900 transition-colors">Sign in</Link>
          <Link href="/signup" className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 transition-colors">Get started free</Link>
        </div>
        <button onClick={() => setOpen(!open)} className="md:hidden p-2 rounded-lg text-gray-600 hover:bg-gray-100 transition-colors" aria-label="Toggle menu">
          {open ? <X size={20} /> : <Menu size={20} />}
        </button>
      </div>
      {open && (
        <div className="md:hidden border-t border-gray-100 bg-white px-6 py-4 space-y-1">
          {links.map((l) => l.external
            ? <a key={l.label} href={l.href} onClick={() => setOpen(false)} className="block py-2.5 text-sm text-gray-700 hover:text-gray-900">{l.label}</a>
            : <Link key={l.label} href={l.href} onClick={() => setOpen(false)} className="block py-2.5 text-sm text-gray-700 hover:text-gray-900">{l.label}</Link>
          )}
          <div className="pt-3 border-t border-gray-100 flex flex-col gap-2">
            <Link href="/login" onClick={() => setOpen(false)} className="block py-2.5 text-sm text-gray-700">Sign in</Link>
            <Link href="/signup" onClick={() => setOpen(false)} className="block text-center py-2.5 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700">Get started free</Link>
          </div>
        </div>
      )}
    </nav>
  );
}
