import { SourceError } from "@/lib/ads/types";
import { safePath } from "@/lib/tracking/landing";

/**
 * Clarity's Data Export API: totals for the last 1 to 3 days, 10 requests per
 * project per day. It has no access to single recordings or heatmaps.
 * https://learn.microsoft.com/en-us/clarity/setup-and-installation/clarity-data-export-api
 */
const ENDPOINT = "https://www.clarity.ms/export-data/api/v1/project-live-insights";
export const CLARITY_DAYS = 3;

const FRICTION = {
  RageClickCount: "rageClicks",
  DeadClickCount: "deadClicks",
  QuickbackClick: "quickBacks",
  ExcessiveScroll: "excessiveScrolls",
  ScriptErrorCount: "scriptErrors",
  ErrorClickCount: "errorClicks",
} as const;
export type Friction = (typeof FRICTION)[keyof typeof FRICTION];

export interface ClarityTotals {
  sessions: number;
  /** Percent of the page, 0 to 100. */
  scrollDepth: number | null;
  /** How often it happened, and in how many sessions. */
  friction: Partial<Record<Friction, { count: number; sessions: number }>>;
}
export type ClarityPage = ClarityTotals & { path: string };

export interface ClaritySnapshot {
  site: ClarityTotals;
  pages: ClarityPage[];
}

type Info = Record<string, unknown>;
type Export = Array<{ metricName?: string; information?: Info[] }>;

async function request(apiKey: string, dimension?: "URL"): Promise<Export> {
  const url = new URL(ENDPOINT);
  url.searchParams.set("numOfDays", String(CLARITY_DAYS));
  if (dimension) url.searchParams.set("dimension1", dimension);
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
    signal: AbortSignal.timeout(30_000),
  });
  if (res.status === 401 || res.status === 403) {
    throw new SourceError("Clarity refused the token. In Clarity, open Settings → Data Export, create a new token and save it under Integrations.");
  }
  if (res.status === 429) throw new SourceError("Clarity allows 10 reads a day and they are used up. It will be read again tomorrow.");
  const body: unknown = res.ok ? await res.json().catch(() => null) : null;
  if (!Array.isArray(body)) {
    console.error(`Clarity export failed with status ${res.status}`);
    throw new SourceError("Clarity did not answer as expected. Please try again later.");
  }
  return body as Export;
}

/** Clarity sends most numbers as text. */
const number = (value: unknown) => {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/** Combine the rows of one page, as each address with its own query is a row. */
export function readExport(data: Export, keyOf: (info: Info) => string | null): Map<string, ClarityTotals> {
  const totals = new Map<string, ClarityTotals & { scrollWeight: number }>();
  const of = (key: string) => {
    if (!totals.has(key)) totals.set(key, { sessions: 0, scrollDepth: null, friction: {}, scrollWeight: 0 });
    return totals.get(key)!;
  };
  const sizes = new Map<Info[string], number>();
  const rows = (name: string) => (data.find((m) => m.metricName?.replace(/\s/g, "") === name)?.information ?? [])
    .flatMap((info) => { const key = keyOf(info); return key === null ? [] : [{ info, key }]; });

  for (const { info, key } of rows("Traffic")) {
    const people = Math.max(0, number(info.totalSessionCount) - number(info.totalBotSessionCount));
    of(key).sessions += people;
    sizes.set(info.Url ?? info.URL, people);
  }
  for (const [metric, name] of Object.entries(FRICTION)) {
    for (const { info, key } of rows(metric)) {
      const seen = (of(key).friction[name] ??= { count: 0, sessions: 0 });
      seen.count += number(info.subTotal);
      seen.sessions += Math.round((number(info.sessionsCount) * number(info.sessionsWithMetricPercentage)) / 100);
    }
  }
  for (const { info, key } of rows("ScrollDepth")) {
    const page = of(key);
    const weight = Math.max(1, sizes.get(info.Url ?? info.URL) ?? 1);
    page.scrollDepth = ((page.scrollDepth ?? 0) * page.scrollWeight + number(info.averageScrollDepth) * weight) / (page.scrollWeight + weight);
    page.scrollWeight += weight;
  }
  return new Map([...totals].map(([key, { sessions, scrollDepth, friction }]) => [key, { sessions, scrollDepth, friction }]));
}

function pathOf(info: Info): string | null {
  try {
    return safePath(new URL(String(info.Url ?? info.URL)).pathname);
  } catch {
    return null;
  }
}

/** Two of the day's ten requests: the whole site, then each page. */
export async function fetchClarity(apiKey: string): Promise<ClaritySnapshot> {
  const [site, pages] = await Promise.all([request(apiKey), request(apiKey, "URL")]);
  return {
    site: readExport(site, () => "site").get("site") ?? { sessions: 0, scrollDepth: null, friction: {} },
    pages: [...readExport(pages, pathOf)]
      .map(([path, totals]) => ({ path, ...totals }))
      .sort((a, b) => b.sessions - a.sessions)
      .slice(0, 300),
  };
}

// ─── The shape the older Insights analysis reads ───────────────────────────

export interface SmartEvent {
  eventType: "rage_click" | "dead_click" | "excessive_scroll" | "quick_back" | "error_click";
  pageUrl: string;
  count: number;
  affectedSessions: number;
}

export interface DashboardMetrics {
  totalSessions: number;
  /** 0 to 1 */
  scrollDepthAvg: number | null;
  rageClicks: number;
  deadClicks: number;
  excessiveScrolls: number;
  quickBacks: number;
  errorClicks: number;
}

const EVENT_TYPES = [
  ["rageClicks", "rage_click"], ["deadClicks", "dead_click"], ["excessiveScrolls", "excessive_scroll"],
  ["quickBacks", "quick_back"], ["errorClicks", "error_click"],
] as const;

export function toInsightsInput({ site, pages }: ClaritySnapshot): { smartEvents: SmartEvent[]; dashboardMetrics: DashboardMetrics } {
  const total = (name: Friction) => site.friction[name]?.count ?? 0;
  return {
    smartEvents: pages.flatMap((page) =>
      EVENT_TYPES.flatMap(([name, eventType]) => {
        const seen = page.friction[name];
        return seen?.count ? [{ eventType, pageUrl: page.path, count: seen.count, affectedSessions: seen.sessions }] : [];
      }),
    ),
    dashboardMetrics: {
      totalSessions: site.sessions,
      scrollDepthAvg: site.scrollDepth === null ? null : site.scrollDepth / 100,
      rageClicks: total("rageClicks"),
      deadClicks: total("deadClicks"),
      excessiveScrolls: total("excessiveScrolls"),
      quickBacks: total("quickBacks"),
      errorClicks: total("errorClicks"),
    },
  };
}
