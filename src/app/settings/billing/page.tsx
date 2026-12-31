"use client";

import { useState, useEffect } from "react";
import { CheckCircle2, Zap, Users, Building2, ExternalLink } from "lucide-react";
import { PLANS, SELF_SERVE_PLANS } from "@/lib/billing/plans";
import { CONTACT_EMAIL } from "@/lib/site";

const ICONS = {
  FREE: <Zap size={16} className="text-gray-400" />,
  PRO: <Zap size={16} className="text-blue-600" />,
  TEAM: <Users size={16} className="text-purple-600" />,
  ENTERPRISE: <Building2 size={16} className="text-gray-700" />,
};

export default function BillingPage() {
  const [org, setOrg] = useState<{ plan: keyof typeof PLANS; subscriptionStatus: string | null; subscriptionPeriodEnd: string | null } | null>(null);
  const [visitors, setVisitors] = useState<{ used: number; limit: number | null } | null>(null);
  const [orgRole, setOrgRole] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/auth/me").then(r => r.json()).then(d => {
      if (d.org) setOrg(d.org);
      if (d.visitors) setVisitors(d.visitors);
      if (d.orgRole) setOrgRole(d.orgRole);
    });
  }, []);

  /** Both checkout and the billing portal answer with an address to go to. */
  async function goToStripe(url: string, body: object, label: string) {
    setActionLoading(label);
    setError(null);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (res.ok && data.url) window.location.href = data.url;
      else setError(data.error ?? "Billing is not available right now.");
    } catch {
      setError("Billing is not available right now.");
    } finally {
      setActionLoading(null);
    }
  }

  const currentPlan = org?.plan ?? "FREE";
  const canManage = orgRole === "OWNER" || orgRole === "ADMIN";
  const plans = [...SELF_SERVE_PLANS, ...(CONTACT_EMAIL || currentPlan === "ENTERPRISE" ? (["ENTERPRISE"] as const) : [])].map(
    (key) => ({ key, ...PLANS[key], highlight: key === "PRO" }),
  );

  return (
    <div className="max-w-5xl">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Billing</h1>
          <p className="text-sm text-gray-500 mt-0.5">Manage your plan and billing details</p>
        </div>
        {canManage && currentPlan !== "FREE" && (
          <button
            onClick={() => goToStripe("/api/billing/portal", {}, "portal")}
            disabled={actionLoading !== null}
            className="flex items-center gap-2 px-4 py-2 border border-gray-200 rounded-lg text-sm text-gray-700 hover:bg-gray-50 transition-colors"
          >
            <ExternalLink size={14} /> Manage billing
          </button>
        )}
      </div>

      {error && (
        <p role="alert" className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>
      )}

      {org?.subscriptionStatus && org.subscriptionStatus !== "active" && (
        <div className="mb-6 px-4 py-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-800">
          Your subscription status is <strong>{org.subscriptionStatus}</strong>.
          {org.subscriptionPeriodEnd && ` Access ends ${new Date(org.subscriptionPeriodEnd).toLocaleDateString()}.`}
        </div>
      )}

      {visitors && (
        <p className="mb-6 text-sm text-gray-700">
          <strong className="tabular-nums">{visitors.used.toLocaleString("en-US")}</strong>
          {visitors.limit ? ` of ${visitors.limit.toLocaleString("en-US")}` : ""} visitors recorded this month. The count starts again on the 1st.
        </p>
      )}

      <div className="grid grid-cols-1 md:grid-flow-col md:auto-cols-fr gap-4">
        {plans.map((plan) => {
          const isCurrent = currentPlan === plan.key;
          return (
            <div
              key={plan.key}
              className={`relative bg-white rounded-xl border p-5 flex flex-col ${
                plan.highlight ? "border-blue-500 shadow-md" : "border-gray-200"
              }`}
            >
              {plan.highlight && (
                <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                  <span className="bg-blue-600 text-white text-xs font-semibold px-3 py-1 rounded-full">Most popular</span>
                </div>
              )}
              <div className="mb-4">
                <div className="flex items-center gap-2 mb-1">
                  {ICONS[plan.key]}
                  <span className="font-semibold text-gray-900">{plan.name}</span>
                </div>
                <div className="mt-2">
                  {plan.price === null ? (
                    <span className="text-2xl font-bold text-gray-900">Custom</span>
                  ) : (
                    <>
                      <span className="text-2xl font-bold text-gray-900">${plan.price}</span>
                      <span className="text-sm text-gray-500">/mo</span>
                    </>
                  )}
                </div>
                <p className="text-xs text-gray-500 mt-1">{plan.description}</p>
              </div>

              <ul className="space-y-2 flex-1 mb-5">
                {[plan.monthlyVisitors ? `${plan.monthlyVisitors.toLocaleString("en-US")} visitors a month` : "Unlimited visitors", ...plan.features].map((f) => (
                  <li key={f} className="flex items-start gap-2 text-sm text-gray-600">
                    <CheckCircle2 size={14} className="text-green-500 mt-0.5 flex-shrink-0" />
                    {f}
                  </li>
                ))}
              </ul>

              {isCurrent ? (
                <div className="text-center py-2 text-sm font-medium text-gray-500 border border-gray-200 rounded-lg">
                  Current plan
                </div>
              ) : plan.key === "ENTERPRISE" ? (
                <a
                  href={`mailto:${CONTACT_EMAIL}`}
                  className="text-center py-2 text-sm font-medium text-blue-600 border border-blue-200 rounded-lg hover:bg-blue-50 transition-colors"
                >
                  Contact us
                </a>
              ) : !canManage ? null : currentPlan !== "FREE" || plan.key === "FREE" ? (
                // Existing subscriptions change in Stripe's portal; a second checkout would bill twice
                <p className="text-center py-2 text-xs text-gray-500">
                  {currentPlan === "FREE" ? "" : "Use “Manage billing” to change plan"}
                </p>
              ) : (
                <button
                  onClick={() => goToStripe("/api/billing/checkout", { plan: plan.key }, plan.key)}
                  disabled={actionLoading !== null}
                  className={`py-2 text-sm font-medium rounded-lg transition-colors ${
                    plan.highlight
                      ? "bg-blue-600 text-white hover:bg-blue-700"
                      : "border border-gray-300 text-gray-700 hover:bg-gray-50"
                  } disabled:opacity-50`}
                >
                  {actionLoading === plan.key ? "Redirecting..." : `Upgrade to ${plan.name}`}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
