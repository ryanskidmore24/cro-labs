"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  BarChart3,
  Search,
  MousePointerClick,
  ShoppingBag,
  CheckCircle2,
  XCircle,
  Loader2,
  ExternalLink,
  Unplug,
  ChevronDown,
  Megaphone,
} from "lucide-react";

interface Connection {
  type: string;
  enabled: boolean;
  updatedAt: string;
  metadata: { propertyId?: string; siteUrl?: string; projectId?: string; shop?: string; accountId?: string; accountName?: string };
}

/** Reasons a sign-in flow can come back with, in plain words. */
const CONNECT_ERRORS: Record<string, string> = {
  access_denied: "The connection was cancelled.",
  invalid_state: "The connection expired or was started in another browser. Please try again.",
  shopify_invalid_state: "The connection expired or was started in another browser. Please try again.",
  shopify_invalid_shop: "Enter your store's myshopify.com address, for example your-store.myshopify.com.",
  meta_not_configured: "Meta Ads is not set up on this server yet.",
  shopify_not_configured: "Shopify is not set up on this server yet.",
};

interface IntegrationDef {
  type: string;
  name: string;
  description: string;
  icon: React.ElementType;
  color: string;
  connectUrl?: string;
  oAuth?: boolean;
  /** Set for ad platforms: after signing in, choose one account from the list. */
  adPlatform?: "meta" | "google";
  fields?: { key: string; label: string; placeholder: string; help?: string }[];
  setupSteps?: { text: string; link?: { label: string; url: string } }[];
}

const INTEGRATIONS: IntegrationDef[] = [
  {
    type: "GA4",
    name: "Google Analytics 4",
    description: "Track user navigation, funnels, traffic sources, and conversion data",
    icon: BarChart3,
    color: "bg-orange-500",
    connectUrl: "/api/auth/google?scope=ga4",
    oAuth: true,
    fields: [{ key: "propertyId", label: "GA4 Property ID", placeholder: "e.g., 123456789", help: "Found in GA4 → Admin → Property Settings" }],
  },
  {
    type: "SEARCH_CONSOLE",
    name: "Google Search Console",
    description: "See search queries, impressions, clicks, and keyword rankings",
    icon: Search,
    color: "bg-blue-500",
    connectUrl: "/api/auth/google?scope=search-console",
    oAuth: true,
    fields: [{ key: "siteUrl", label: "Site URL", placeholder: "e.g., https://your-store.com" }],
  },
  {
    type: "CLARITY",
    name: "Microsoft Clarity",
    description: "How often visitors get stuck on each page: rage clicks, dead clicks and scroll depth",
    icon: MousePointerClick,
    color: "bg-purple-500",
    oAuth: false,
    fields: [
      { key: "projectId", label: "Project ID", placeholder: "e.g., abc123def456", help: "Clarity Dashboard → Settings → Overview" },
      { key: "apiKey", label: "API token", placeholder: "Your Clarity API token", help: "Clarity → Settings → Data Export → Generate new API token" },
    ],
    setupSteps: [
      { text: "Go to Clarity and sign in or create a free account", link: { label: "clarity.microsoft.com", url: "https://clarity.microsoft.com" } },
      { text: "Create a new project for your store and install the tracking snippet" },
      { text: "In your project, go to Settings → Overview and copy your Project ID" },
      { text: "Go to Settings → Data Export, generate a new API token, and paste both below" },
    ],
  },
  {
    // Sales come from the checkout pixel. Shown only to stores that connected before.
    type: "SHOPIFY",
    name: "Shopify",
    description: "Orders and revenue, matched to the ad and session they came from",
    icon: ShoppingBag,
    color: "bg-green-600",
    connectUrl: "/api/auth/shopify",
    oAuth: true,
  },
  {
    type: "META_ADS",
    name: "Meta Ads",
    description: "Names, words, pictures and cost of your ads. Read only.",
    icon: Megaphone,
    color: "bg-blue-600",
    connectUrl: "/api/auth/meta",
    oAuth: true,
    adPlatform: "meta",
  },
  {
    type: "GOOGLE_ADS",
    name: "Google Ads",
    description: "Names, words and cost of your ads. This app only reads them.",
    icon: Megaphone,
    color: "bg-yellow-500",
    connectUrl: "/api/auth/google?scope=ads",
    oAuth: true,
    adPlatform: "google",
  },
];

function Integrations() {
  const params = useSearchParams();
  const connectError = params.get("error");
  const [connections, setConnections] = useState<Record<string, Connection>>({});
  const [loading, setLoading] = useState(true);
  const [expandedForm, setExpandedForm] = useState<string | null>(null);
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(
    connectError && (CONNECT_ERRORS[connectError] ?? "The connection failed. Please try again."),
  );

  const loadConnections = useCallback(
    () =>
      fetch("/api/integrations")
        .then((res) => res.json())
        .then((data: { integrations: Connection[] }) =>
          setConnections(Object.fromEntries(data.integrations.map((c) => [c.type, c]))),
        )
        .catch(() => setError("Your integrations could not be loaded."))
        .finally(() => setLoading(false)),
    [],
  );

  useEffect(() => {
    void loadConnections();
  }, [loadConnections]);

  function handleConnect(integration: IntegrationDef) {
    if (!integration.oAuth) {
      setExpandedForm(expandedForm === integration.type ? null : integration.type);
      return;
    }
    const url = new URL(integration.connectUrl!, window.location.origin);
    if (integration.type === "SHOPIFY") {
      const shop = prompt("Enter your Shopify store domain (e.g., your-store.myshopify.com):");
      if (!shop) return;
      url.searchParams.set("shop", shop);
    }
    window.location.assign(url);
  }

  /** Send a change and show the reason if it was refused. */
  async function send(url: string, init: RequestInit): Promise<boolean> {
    setError(null);
    try {
      const res = await fetch(url, init);
      if (!res.ok) setError((await res.json()).error ?? "That change was refused.");
      else await loadConnections();
      return res.ok;
    } catch {
      setError("Something went wrong. Check your connection and try again.");
      return false;
    }
  }

  async function handleSaveManual(integration: IntegrationDef) {
    const metadata: Record<string, string> = {};
    for (const field of integration.fields || []) {
      const val = formValues[`${integration.type}.${field.key}`] || "";
      if (!val.trim()) { setError(`Please enter your ${field.label}.`); return; }
      metadata[field.key] = val.trim();
    }
    setSaving(true);
    const saved = await send("/api/integrations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: integration.type, metadata }),
    });
    setSaving(false);
    if (saved) {
      setExpandedForm(null);
      setFormValues({});
    }
  }

  async function handleDisconnect(type: string) {
    if (!confirm(type.endsWith("_ADS") ? "Disconnect? The ads, costs and angles saved here are removed. Nothing changes in your ad account." : "Disconnect this integration?")) return;
    await send(`/api/integrations?type=${type}`, { method: "DELETE" });
  }

  if (loading) return (
    <div className="flex items-center justify-center h-48">
      <Loader2 size={24} className="animate-spin text-gray-400" />
    </div>
  );

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900">Integrations</h1>
        <p className="text-sm text-gray-500 mt-0.5">
          Connect your data sources to power AI analysis and test tracking
        </p>
      </div>

      {error && (
        <p role="alert" className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {INTEGRATIONS.filter((i) => i.type !== "SHOPIFY" || connections.SHOPIFY?.enabled).map((integration) => {
          const conn = connections[integration.type];
          const connected = !!conn?.enabled;
          const values: Record<string, string | undefined> = conn?.metadata ?? {};
          // Google connects first, then asks which property or site to read
          const needsSettings = connected && !!integration.fields?.some((f) => f.key !== "apiKey" && !values[f.key]);
          const needsAccount = connected && !!integration.adPlatform && !values.accountId;
          const isExpanded = expandedForm === integration.type || needsSettings || needsAccount;
          const Icon = integration.icon;

          return (
            <div key={integration.type} className="bg-white rounded-lg border border-gray-200 overflow-hidden">
              <div className="p-5">
                <div className="flex items-start justify-between mb-3">
                  <div className="flex items-center gap-3">
                    <div className={`w-10 h-10 ${integration.color} rounded-lg flex items-center justify-center flex-shrink-0`}>
                      <Icon size={20} className="text-white" />
                    </div>
                    <div>
                      <h3 className="font-semibold text-gray-900">{integration.name}</h3>
                      <p className="text-xs text-gray-500">{integration.description}</p>
                    </div>
                  </div>
                  {connected
                    ? <CheckCircle2 size={18} className="text-green-500 flex-shrink-0" />
                    : <XCircle size={18} className="text-gray-300 flex-shrink-0" />
                  }
                </div>

                {connected && (
                  <div className="text-xs text-gray-500 mb-3 bg-gray-50 rounded p-2">
                    Connected {conn.updatedAt ? new Date(conn.updatedAt).toLocaleDateString() : ""}
                    {conn.metadata.propertyId && ` · Property: ${conn.metadata.propertyId}`}
                    {conn.metadata.siteUrl && ` · Site: ${conn.metadata.siteUrl}`}
                    {conn.metadata.shop && ` · Store: ${conn.metadata.shop}`}
                    {conn.metadata.projectId && ` · Project: ${conn.metadata.projectId}`}
                    {conn.metadata.accountId && ` · Ad account: ${conn.metadata.accountName ?? conn.metadata.accountId}`}
                  </div>
                )}

                <div className="flex gap-2">
                  {connected ? (
                    <>
                      {(integration.fields || integration.adPlatform) && (
                        <button
                          onClick={() => setExpandedForm(isExpanded ? null : integration.type)}
                          className="px-3 py-1.5 text-xs font-medium border border-gray-200 rounded-md hover:bg-gray-50"
                        >
                          {integration.adPlatform ? "Change ad account" : "Change settings"}
                        </button>
                      )}
                      <button
                        onClick={() => handleDisconnect(integration.type)}
                        className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-red-600 border border-red-200 rounded-md hover:bg-red-50"
                      >
                        <Unplug size={12} /> Disconnect
                      </button>
                    </>
                  ) : (
                    <button
                      onClick={() => handleConnect(integration)}
                      className="flex items-center gap-1.5 px-4 py-2 bg-blue-600 text-white rounded-md text-sm font-medium hover:bg-blue-700"
                    >
                      Connect
                      {!integration.oAuth && <ChevronDown size={14} className={`transition-transform ${isExpanded ? "rotate-180" : ""}`} />}
                    </button>
                  )}
                </div>
              </div>

              {isExpanded && connected && integration.adPlatform && (
                <AdAccountPicker
                  platform={integration.adPlatform}
                  current={values.accountId}
                  onSaved={() => { setExpandedForm(null); void loadConnections(); }}
                />
              )}

              {isExpanded && !integration.adPlatform && (
                <div className="border-t border-gray-100 bg-gray-50 p-5">
                  {!connected && integration.setupSteps && (
                    <div className="mb-4">
                      <p className="text-xs font-semibold text-gray-700 uppercase tracking-wide mb-2">How to connect</p>
                      <ol className="space-y-1.5">
                        {integration.setupSteps.map((step, i) => (
                          <li key={i} className="flex gap-2 text-xs text-gray-600">
                            <span className="w-4 h-4 bg-blue-100 text-blue-700 rounded-full flex items-center justify-center font-semibold flex-shrink-0 mt-0.5">{i + 1}</span>
                            <span>
                              {step.text}
                              {step.link && (
                                <a href={step.link.url} target="_blank" rel="noopener noreferrer" className="ml-1 text-blue-600 hover:underline inline-flex items-center gap-0.5">
                                  {step.link.label} <ExternalLink size={10} />
                                </a>
                              )}
                            </span>
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}
                  <div className="space-y-3">
                    {integration.fields?.map((field) => (
                      <div key={field.key}>
                        <label className="block text-xs font-medium text-gray-700 mb-1">
                          {field.label}
                          {field.help && (
                            <span className="ml-1 text-gray-400 font-normal">— {field.help}</span>
                          )}
                        </label>
                        <input
                          type={field.key === "apiKey" ? "password" : "text"}
                          autoComplete="off"
                          placeholder={values[field.key] ?? field.placeholder}
                          value={formValues[`${integration.type}.${field.key}`] ?? ""}
                          onChange={(e) => setFormValues((v) => ({ ...v, [`${integration.type}.${field.key}`]: e.target.value }))}
                          className="w-full px-3 py-2 text-sm border border-gray-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
                        />
                      </div>
                    ))}
                  </div>
                  <div className="flex gap-2 mt-4">
                    <button
                      onClick={() => handleSaveManual(integration)}
                      disabled={saving}
                      className="flex items-center gap-1.5 px-4 py-2 bg-blue-600 text-white rounded-md text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
                    >
                      {saving ? <Loader2 size={14} className="animate-spin" /> : null}
                      {connected ? "Save" : "Save & Connect"}
                    </button>
                    <button
                      onClick={() => setExpandedForm(null)}
                      className="px-4 py-2 text-sm text-gray-600 border border-gray-200 rounded-md hover:bg-gray-100"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function AdAccountPicker({ platform, current, onSaved }: { platform: "meta" | "google"; current?: string; onSaved: () => void }) {
  const [accounts, setAccounts] = useState<Array<{ id: string; name: string; currency: string }> | null>(null);
  const [chosen, setChosen] = useState(current ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let left = false;
    fetch(`/api/ads/accounts?platform=${platform}`)
      .then(async (res) => {
        const data = await res.json();
        if (left) return;
        if (res.ok) setAccounts(data.accounts);
        else setError(data.error ?? "The ad accounts could not be loaded.");
      })
      .catch(() => !left && setError("The ad accounts could not be loaded. Please try again."));
    return () => { left = true; };
  }, [platform]);

  async function save() {
    setSaving(true);
    setError(null);
    const res = await fetch("/api/ads/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ platform, accountId: chosen }),
    }).catch(() => null);
    setSaving(false);
    if (res?.ok) onSaved();
    else setError((await res?.json().catch(() => null))?.error ?? "That did not work. Please try again.");
  }

  return (
    <div className="border-t border-gray-100 bg-gray-50 p-5">
      {error && <p role="alert" className="mb-3 text-sm text-red-700">{error}</p>}
      {!accounts && !error && <p className="text-sm text-gray-500">Loading your ad accounts…</p>}
      {accounts?.length === 0 && <p className="text-sm text-gray-600">This sign-in has no ad account to read.</p>}
      {accounts && accounts.length > 0 && (
        <>
          <label className="mb-1 block text-xs font-medium text-gray-700" htmlFor={`account-${platform}`}>Ad account to read</label>
          <select
            id={`account-${platform}`}
            value={chosen}
            onChange={(e) => setChosen(e.target.value)}
            className="w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-sm"
          >
            <option value="" disabled>Choose the account for this store</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.id}, {a.currency})</option>)}
          </select>
          {current && chosen !== current && <p className="mt-2 text-xs text-gray-600">The ads, costs and angles from the current account will be removed here.</p>}
          <button
            onClick={save}
            disabled={saving || !chosen || chosen === current}
            className="mt-3 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {saving ? "Saving…" : "Read this account"}
          </button>
        </>
      )}
    </div>
  );
}

export default function IntegrationsPage() {
  return (
    <Suspense>
      <Integrations />
    </Suspense>
  );
}
