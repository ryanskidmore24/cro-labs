"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  FlaskConical,
  Lightbulb,
  Megaphone,
  Radar,
  ListOrdered,
  Stethoscope,
  PanelLeft,
  Plug,
  Settings,
  ChevronLeft,
  ChevronRight,
  Bell,
  Menu,
  X,
  Search,
  ListChecks,
  CheckCircle2,
  Archive,
  LogOut,
  Code2,
  Users,
  CreditCard,
} from "lucide-react";

const NAV_ITEMS = [
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  {
    label: "Tests",
    href: "/tests",
    icon: FlaskConical,
    children: [
      { label: "Active", href: "/tests?status=RUNNING", icon: FlaskConical },
      { label: "Backlog", href: "/tests?status=QUEUED", icon: ListChecks },
      { label: "Completed", href: "/tests?status=COMPLETED", icon: CheckCircle2 },
      { label: "Archived", href: "/tests?status=ARCHIVED", icon: Archive },
    ],
  },
  { label: "Traffic", href: "/traffic", icon: Megaphone },
  { label: "Diagnosis", href: "/diagnosis", icon: Stethoscope },
  { label: "Roadmap", href: "/roadmap", icon: ListOrdered },
  { label: "Insights", href: "/insights", icon: Lightbulb },
  { label: "Builder", href: "/builder", icon: PanelLeft },
  { label: "Integrations", href: "/integrations", icon: Plug },
  {
    label: "Settings",
    href: "/settings",
    icon: Settings,
    children: [
      { label: "Snippet", href: "/settings/snippet", icon: Code2 },
      { label: "Tracking", href: "/settings/tracking", icon: Radar },
      { label: "Team", href: "/settings/team", icon: Users },
      { label: "Billing", href: "/settings/billing", icon: CreditCard },
    ],
  },
];

/** The server also warns by email from this share on (src/lib/billing/visitors.ts). */
const WARN_AT = 0.8;

interface UserInfo {
  name: string | null;
  email: string;
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  /** Small screens only: there the menu slides over the page. */
  const [menuOpen, setMenuOpen] = useState(false);
  const [expandedGroup, setExpandedGroup] = useState<string | null>(null);
  const [user, setUser] = useState<UserInfo | null>(null);
  const [visitors, setVisitors] = useState<{ used: number; limit: number | null } | null>(null);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => r.json())
      .then((d) => {
        if (d.user) setUser({ name: d.user.name, email: d.user.email });
        if (d.visitors) setVisitors(d.visitors);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenuOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  function openMenu() {
    setCollapsed(false);
    setMenuOpen(true);
  }

  async function signOut() {
    await fetch("/api/auth/signout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  const isActive = (href: string) => {
    if (href.includes("?")) return pathname === href.split("?")[0];
    return pathname === href || pathname.startsWith(href + "/");
  };

  const initials = user?.name
    ? user.name.split(" ").map((w) => w[0]).join("").toUpperCase().slice(0, 2)
    : user?.email?.[0]?.toUpperCase() ?? "?";

  return (
    <div className="flex h-screen bg-gray-50">
      {menuOpen && (
        <div className="fixed inset-0 z-40 bg-black/50 md:hidden" onClick={() => setMenuOpen(false)} aria-hidden="true" />
      )}

      {/* Sidebar */}
      <aside
        className={`${
          collapsed ? "w-16" : "w-60"
        } ${
          menuOpen ? "fixed inset-y-0 left-0 z-50 md:static md:z-auto" : "max-md:hidden"
        } bg-gray-900 text-white flex flex-col transition-all duration-200 flex-shrink-0`}
      >
        {/* Logo */}
        <div className="flex items-center justify-between h-14 px-4 border-b border-gray-800">
          {!collapsed && (
            <span className="text-lg font-semibold tracking-tight">Conversion Path</span>
          )}
          <button
            onClick={() => setCollapsed(!collapsed)}
            aria-label={collapsed ? "Expand menu" : "Collapse menu"}
            className="max-md:hidden p-1 rounded hover:bg-gray-800 text-gray-400 hover:text-white"
          >
            {collapsed ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
          </button>
          <button onClick={() => setMenuOpen(false)} aria-label="Close menu" className="p-2 -mr-2 text-gray-400 hover:text-white md:hidden">
            <X size={20} />
          </button>
        </div>

        {/* Nav */}
        <nav className="flex-1 py-3 overflow-y-auto">
          {NAV_ITEMS.map((item) => (
            <div key={item.href}>
              {item.children ? (
                <>
                  <button
                    onClick={() =>
                      setExpandedGroup(expandedGroup === item.label ? null : item.label)
                    }
                    className={`flex items-center w-full px-4 py-2.5 text-sm transition-colors ${
                      isActive(item.href)
                        ? "bg-gray-800 text-white"
                        : "text-gray-400 hover:text-white hover:bg-gray-800/50"
                    }`}
                  >
                    <item.icon size={18} className="flex-shrink-0" />
                    {!collapsed && (
                      <span className="ml-3 truncate">{item.label}</span>
                    )}
                  </button>
                  {!collapsed && expandedGroup === item.label && (
                    <div className="ml-4 border-l border-gray-700">
                      {item.children.map((child) => (
                        <Link
                          key={child.href}
                          href={child.href}
                          onClick={() => setMenuOpen(false)}
                          className={`flex items-center px-4 py-2 text-xs transition-colors ${
                            pathname === child.href.split("?")[0]
                              ? "text-white bg-gray-800/50"
                              : "text-gray-500 hover:text-gray-300"
                          }`}
                        >
                          <child.icon size={14} className="flex-shrink-0" />
                          <span className="ml-2">{child.label}</span>
                        </Link>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <Link
                  href={item.href}
                  onClick={() => setMenuOpen(false)}
                  className={`flex items-center px-4 py-2.5 text-sm transition-colors ${
                    isActive(item.href)
                      ? "bg-gray-800 text-white border-r-2 border-blue-500"
                      : "text-gray-400 hover:text-white hover:bg-gray-800/50"
                  }`}
                >
                  <item.icon size={18} className="flex-shrink-0" />
                  {!collapsed && <span className="ml-3 truncate">{item.label}</span>}
                </Link>
              )}
            </div>
          ))}
        </nav>

        {/* User + Sign out */}
        <div className="border-t border-gray-800 p-3 space-y-1">
          {user && !collapsed && (
            <div className="flex items-center gap-2 px-2 py-1">
              <div className="w-7 h-7 bg-blue-600 rounded-full flex items-center justify-center text-white text-xs font-medium flex-shrink-0">
                {initials}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-gray-200 truncate">{user.name || user.email}</p>
                {user.name && (
                  <p className="text-xs text-gray-500 truncate">{user.email}</p>
                )}
              </div>
            </div>
          )}
          <button
            onClick={signOut}
            className="flex items-center w-full px-2 py-2 text-sm text-gray-400 hover:text-white rounded hover:bg-gray-800 transition-colors"
          >
            <LogOut size={18} className="flex-shrink-0" />
            {!collapsed && <span className="ml-3">Sign out</span>}
          </button>
        </div>
      </aside>

      {/* Main */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top bar */}
        <header className="h-14 bg-white border-b border-gray-200 flex items-center justify-between px-4 md:px-6 flex-shrink-0">
          <div className="flex items-center gap-3">
            <button onClick={openMenu} aria-label="Open menu" aria-expanded={menuOpen} className="p-2 -ml-2 text-gray-600 hover:text-gray-900 md:hidden">
              <Menu size={20} />
            </button>
            <span className="font-semibold text-gray-900 md:hidden">Conversion Path</span>
            <div className="relative max-md:hidden">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                placeholder="Search tests, pages, insights..."
                className="pl-9 pr-4 py-1.5 bg-gray-100 rounded-lg text-sm w-72 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white"
              />
            </div>
          </div>
          <div className="flex items-center gap-4">
            <button className="relative p-2 text-gray-500 hover:text-gray-700 rounded-lg hover:bg-gray-100">
              <Bell size={18} />
            </button>
            <div className="w-8 h-8 bg-blue-600 rounded-full flex items-center justify-center text-white text-sm font-medium">
              {initials}
            </div>
          </div>
        </header>

        {/* Content */}
        <main className="flex-1 overflow-y-auto p-4 md:p-6">
          {visitors?.limit && visitors.used >= visitors.limit * WARN_AT && (
            <p role="status" className="mb-6 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              {visitors.used >= visitors.limit
                ? `You reached your plan's ${visitors.limit.toLocaleString("en-US")} visitors for this month. New visitors see your normal store, are left out of tests and are not recorded until the 1st.`
                : `You used ${visitors.used.toLocaleString("en-US")} of your plan's ${visitors.limit.toLocaleString("en-US")} visitors this month. At the limit, new visitors are left out of tests and not recorded.`}{" "}
              <Link href="/settings/billing" className="font-medium underline">See plans</Link>
            </p>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
