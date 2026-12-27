import type { DeviceTarget } from '@prisma/client';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { MIN_SESSIONS, readFunnel, sum, type Funnel } from '@/lib/diagnosis/compare';
import { adsIn, answer, findRow, mainPaths, measuredReasons, otherReasons, percent, type Diagnosis, type Reason, type View } from '@/lib/diagnosis/diagnose';
import { detailHref, visitsHref } from '@/lib/diagnosis/links';
import { STEPS, type Cell, type StepKey } from '@/lib/diagnosis/visits';

/**
 * Finds pages that clearly lose more orders than normal, and for whom. Each page
 * and step is listed once: the ads, channels and devices that lose visitors there
 * are the same lost orders seen from different sides, so adding them would count
 * them twice.
 */
export interface Opportunity {
  /** Stays the same from day to day, so ideas stay attached. */
  key: string;
  path: string;
  step: StepKey;
  source: { view: View; key: string; name: string | null };
  /** Others that lose clearly more than normal at the same place. */
  also: Array<{ view: View; key: string; name: string | null }>;
  ads: string[];
  device: DeviceTarget;
  funnel: Funnel;
  lostOrders: number;
  /** If the whole gap closed. */
  revenuePerMonth: number;
  /** How much more the page would sell if the whole gap closed. Null without orders to compare with. */
  gapLift: number | null;
  page: { visitorsPerWeek: number; rate: number };
  reasons: Reason[];
  /** One point each for our own numbers, recordings and customers. AI guesses count for nothing. */
  evidence: number;
}

interface Candidate {
  path: string;
  step: StepKey;
  view: View;
  key: string;
  name: string | null;
  /** The more closely it says who is lost, the better. */
  detail: number;
  /** What the group was compared with. */
  against: 'same page' | 'before' | 'similar pages';
  cells: Cell[];
  others: Cell[];
  funnel: Funnel;
  lost: number;
}

/** Pages built from the same template: all products, all collections and so on. */
export function kindOf(path: string): string {
  const parts = path.split('/').filter(Boolean);
  if (/^[a-z]{2}(-[a-z]{2})?$/i.test(parts[0] ?? '')) parts.shift(); // language or market
  if (parts.length === 0) return 'home';
  return parts.includes('products') ? 'products' : parts[0].toLowerCase();
}

/** Visits to similar pages, counted as if they were one page. Null when there are too few pages to call it normal. */
function similarPages(cells: Cell[], path: string): Cell[] | null {
  const kind = kindOf(path);
  const others = cells.filter((c) => c.path !== path && kindOf(c.path) === kind);
  const visits = new Map<string, number>();
  for (const c of others) visits.set(c.path, (visits.get(c.path) ?? 0) + c.sessions);
  if ([...visits.values()].filter((n) => n >= MIN_SESSIONS).length < 2) return null;
  return others.map((c) => ({ ...c, path }));
}

const DETAIL: Record<View, number> = { ads: 4, messages: 4, adGroups: 4, channels: 3, devices: 2, visitors: 2, landing: 1 };

export function candidates(d: Diagnosis): Candidate[] {
  const found: Candidate[] = [];
  const check = (c: Omit<Candidate, 'funnel' | 'step' | 'lost' | 'detail'>, only?: Set<StepKey>) => {
    const funnel = readFunnel(c.cells, c.others);
    if (funnel.leak && (!only || only.has(funnel.leak.key))) found.push({ ...c, funnel, detail: DETAIL[c.view], step: funnel.leak.key, lost: funnel.leak.lostOrders });
  };

  for (const { view, key, name } of answer(d).findings) {
    const row = findRow(d, view, key)!;
    for (const path of mainPaths(row.cells)) {
      const here = (c: Cell) => c.path === path;
      check({ path, view, key, name, against: 'same page', cells: row.cells.filter(here), others: row.others.filter(here) });
    }
  }

  const byPath = new Map<string, Cell[]>();
  for (const c of d.cells) byPath.set(c.path, [...(byPath.get(c.path) ?? []), c]);
  for (const [path, cells] of byPath) {
    if (sum(cells, 'sessions') < MIN_SESSIONS) continue;
    check({ path, view: 'landing', key: path, name: null, against: 'before', cells, others: d.before.filter((c) => c.path === path) });
    const similar = similarPages(d.cells, path);
    if (!similar) continue;
    check({ path, view: 'landing', key: path, name: null, against: 'similar pages', cells, others: similar });
    // Splits only say who a drop is about. Looking for drops in every split of every page would find some by luck.
    const steps = new Set(found.filter((c) => c.path === path).map((c) => c.step));
    if (steps.size === 0) continue;
    // The same kind of visitor on both sides, so that phones are not blamed for being phones
    const part = (view: View, of: (c: Cell) => string) => {
      for (const key of new Set(cells.map(of))) {
        check({ path, view, key, name: null, against: 'similar pages', cells: cells.filter((c) => of(c) === key), others: similar.filter((c) => of(c) === key) }, steps);
      }
    };
    part('devices', (c) => c.device);
    part('channels', (c) => c.channel);
    part('visitors', (c) => (c.isNew ? 'new' : 'returning'));
  }
  return found;
}

/** One per page and step: the closest description that still covers at least half of the lost orders. */
export function strongest(found: Candidate[]): Array<Candidate & { also: Candidate[] }> {
  const places = new Map<string, Candidate[]>();
  for (const c of found) places.set(`${c.step}:${c.path}`, [...(places.get(`${c.step}:${c.path}`) ?? []), c]);
  return [...places.values()].map((list) => {
    const most = Math.max(...list.map((c) => c.lost));
    const [best] = list.filter((c) => c.lost >= most / 2).sort((a, b) => b.detail - a.detail || b.lost - a.lost);
    const seen = new Set([`${best.view}:${best.key}`, `landing:${best.path}`]);
    const also = list.filter((c) => !seen.has(`${c.view}:${c.key}`) && seen.add(`${c.view}:${c.key}`));
    return { ...best, also };
  });
}

/** Everyone who saw a page, by any route, and how many of them bought. That is who a test on the page counts. */
async function pageVisitors(d: Diagnosis, paths: string[]) {
  const org = Prisma.sql`${d.organizationId}::uuid`;
  return prisma.$queryRaw<Array<{ path: string; device: string; visitors: number; buyers: number }>>`
    WITH seen AS (
      SELECT p.path, s.device, s.visitor_id, MIN(s.started_at) AS since
      FROM sessions s
      JOIN LATERAL (
        SELECT DISTINCT t.path FROM tracked_events t
        WHERE t.organization_id = ${org} AND t.session_id = s.id AND t.type = 'PAGE_VIEW' AND t.path = ANY(${paths})
      ) p ON true
      WHERE s.organization_id = ${org} AND s.started_at >= ${d.period.from} AND s.started_at < ${d.period.to}
      GROUP BY 1, 2, 3
    )
    SELECT path, device, COUNT(*)::int AS "visitors",
      COUNT(*) FILTER (WHERE EXISTS (
        SELECT 1 FROM orders o WHERE o.organization_id = ${org} AND o.visitor_id = seen.visitor_id AND o.cancelled_at IS NULL AND o.placed_at >= seen.since
      ))::int AS "buyers"
    FROM seen GROUP BY 1, 2
  `;
}

const DEVICE: Record<string, DeviceTarget> = { mobile: 'MOBILE', desktop: 'DESKTOP', tablet: 'TABLET' };

function headline(c: Candidate, days: number): Reason {
  const step = c.funnel.steps.find((s) => s.key === c.step)!;
  return {
    label: 'measured',
    text: `More visitors leave ${STEPS.find((s) => s.key === c.step)!.left}: ${percent(step.rate)} go on, against ${percent(step.normal)} on similar pages. Some of that can be the product itself and not the page.`,
    sample: `${step.entered.toLocaleString('en-US')} visits at this step`,
    href: detailHref('landing', c.path, days),
    linkText: 'See this page',
  };
}

/** Beyond these, each one is worth too little to plan for. */
const MOST = 25;

export async function findOpportunities(d: Diagnosis, days: number): Promise<Opportunity[]> {
  const list = strongest(candidates(d)).sort((a, b) => b.lost - a.lost).slice(0, MOST);
  if (list.length === 0) return [];
  const seen = await pageVisitors(d, [...new Set(list.map((c) => c.path))]);
  const storeOrders = sum(d.cells, 'ordered');
  const storeAov = storeOrders > 0 ? sum(d.cells, 'revenue') / storeOrders : 0;
  const weeks = (d.period.to.getTime() - d.period.from.getTime()) / (7 * 86_400_000);

  return Promise.all(list.map(async (c): Promise<Opportunity> => {
    const device = c.view === 'devices' ? (DEVICE[c.key] ?? 'ALL') : 'ALL';
    const rows = seen.filter((r) => r.path === c.path && (device === 'ALL' || r.device === c.key));
    const visitors = rows.reduce((n, r) => n + r.visitors, 0);
    const buyers = rows.reduce((n, r) => n + r.buyers, 0);
    const pageCells = d.cells.filter((x) => x.path === c.path);
    const orders = sum(pageCells, 'ordered');
    const aov = orders >= 30 ? sum(pageCells, 'revenue') / orders : storeAov;
    const ads = c.view === 'ads' ? [c.key] : c.view === 'messages' ? adsIn(c.cells) : [];

    const reasons = [
      ...(c.against === 'similar pages' ? [headline(c, days)] : measuredReasons(c.view, c.funnel, c.cells, c.others, (step) => visitsHref(c.view, c.key, days, step))),
      ...(await otherReasons(d, [c.path], ads)),
    ];
    const kinds = new Set(reasons.map((r) => r.label));
    return {
      key: `${c.step}:${c.path}`, path: c.path, step: c.step, device, funnel: c.funnel, lostOrders: c.lost, ads, reasons,
      source: { view: c.view, key: c.key, name: c.name },
      also: c.also.map(({ view, key, name }) => ({ view, key, name })),
      revenuePerMonth: (c.lost * aov * (30 / 7)) / weeks,
      gapLift: buyers > 0 ? c.lost / buyers : null,
      page: { visitorsPerWeek: visitors / weeks, rate: visitors > 0 ? buyers / visitors : 0 },
      evidence: (['measured', 'RECORDINGS', 'CUSTOMERS'] as const).filter((k) => kinds.has(k)).length,
    };
  }));
}
