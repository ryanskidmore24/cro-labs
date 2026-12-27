import { createHash } from 'node:crypto';
import type { Ad, Evidence, EvidenceKind } from '@prisma/client';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { MIN_SESSIONS, compare, readFunnel, scrolling, shareFromAudience, stepCounter, sum, type Comparison, type Funnel } from './compare';
import { claritySnapshot } from './refresh';
import { countVisits, STEPS, visitFacts, type Cell, type Period, type StepKey } from './visits';

export const VIEWS = {
  ads: 'Ads',
  adGroups: 'Ad groups',
  messages: 'Messages',
  landing: 'Landing pages',
  devices: 'Devices',
  visitors: 'New or returning',
  channels: 'Channels',
} as const;
export type View = keyof typeof VIEWS;

export const isView = (value: unknown): value is View => typeof value === 'string' && Object.hasOwn(VIEWS, value);

/** The whole of today and the days before it, and the same length of time before that. */
export function periodOf(days: number, now = new Date()): Period & { before: Period } {
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - days + 1));
  return { from, to: now, before: { from: new Date(from.getTime() - (now.getTime() - from.getTime())), to: from } };
}

export const adKey = (platform: string | null, id: string) => `${platform ?? 'other'}:${id}`;

export interface Message {
  key: string;
  name: string;
}

export interface Diagnosis {
  organizationId: string;
  period: Period;
  cells: Cell[];
  before: Cell[];
  ads: Map<string, Ad>;
  /** What each ad says, by the same key as `ads`. */
  messages: Map<string, Message>;
  cost: Map<string, { spend: number; clicks: number }>;
}

export async function loadDiagnosis(organizationId: string, days: number): Promise<Diagnosis> {
  const { before: earlier, ...period } = periodOf(days);
  const [cells, before, ads, cost] = await Promise.all([
    countVisits(organizationId, period),
    countVisits(organizationId, earlier),
    prisma.ad.findMany({ where: { organizationId } }),
    prisma.adDaily.groupBy({
      by: ['platform', 'adId'],
      where: { organizationId, date: { gte: period.from } },
      _sum: { spend: true, clicks: true },
    }),
  ]);
  return {
    organizationId, period, cells, before,
    ads: new Map(ads.map((ad) => [adKey(ad.platform, ad.id), ad])),
    messages: new Map(ads.flatMap((ad) => { const m = messageOf(ad); return m ? [[adKey(ad.platform, ad.id), m]] : []; })),
    cost: new Map(cost.map((c) => [adKey(c.platform, c.adId), { spend: Number(c._sum.spend ?? 0), clicks: c._sum.clicks ?? 0 }])),
  };
}

/** Ads that say the same thing share a key: the angle a person gave them, or else the same words. */
export function messageOf(ad: Pick<Ad, 'angle' | 'headlines' | 'bodies'>): Message | null {
  if (ad.angle) return { key: `angle:${ad.angle.toLowerCase()}`, name: ad.angle };
  const words = [...ad.headlines, ...ad.bodies].map((t) => t.toLowerCase()).sort();
  if (words.length === 0) return null;
  return { key: `text:${createHash('sha256').update(words.join('\n')).digest('hex').slice(0, 16)}`, name: ad.headlines[0] ?? ad.bodies[0] };
}

function keyOf(d: Diagnosis, view: View, c: Cell): string | null {
  switch (view) {
    case 'ads': return c.adId && adKey(c.platform, c.adId);
    case 'adGroups': return c.adGroupId && adKey(c.platform, c.adGroupId);
    case 'messages': return (c.adId && d.messages.get(adKey(c.platform, c.adId))?.key) || null;
    case 'landing': return c.path;
    case 'devices': return c.device;
    case 'visitors': return c.isNew ? 'new' : 'returning';
    case 'channels': return c.channel;
  }
}

export interface Row {
  key: string;
  /** Null when the ad platform has not told us, so only the key is known. */
  name: string | null;
  detail: string | null;
  platform: string | null;
  /** Null when there is no cost to show, such as for a landing page. */
  spend: number | null;
  adCount: number;
  later: number;
  revenue: number;
  funnel: Funnel;
}

function partition(d: Diagnosis, view: View): Map<string, Cell[]> {
  const groups = new Map<string, Cell[]>();
  for (const cell of d.cells) {
    const key = keyOf(d, view, cell);
    if (key === null) continue;
    const list = groups.get(key);
    if (list) list.push(cell);
    else groups.set(key, [cell]);
  }
  return groups;
}

/** A landing page is compared with itself in the period before. Everything else, with the other visitors to the same pages. */
const othersFor = (d: Diagnosis, view: View, key: string, group: Cell[]) =>
  sum(group, 'sessions') < MIN_SESSIONS ? [] // too few to compare, so do not look
  : view === 'landing' ? d.before.filter((c) => c.path === key) : d.cells.filter((c) => keyOf(d, view, c) !== key);

function toRow(d: Diagnosis, view: View, key: string, cells: Cell[], funnel: Funnel): Row {
  const members = [...d.ads].filter(([id, ad]) =>
    view === 'ads' ? id === key
      : view === 'adGroups' ? !!ad.adGroupId && adKey(ad.platform, ad.adGroupId) === key
        : view === 'messages' && d.messages.get(id)?.key === key);
  const ad = members[0]?.[1];
  const costs = members.flatMap(([id]) => d.cost.get(id) ?? []);
  const isAd = view === 'ads' || view === 'adGroups' || view === 'messages';
  return {
    key,
    name: view === 'ads' ? (ad?.name ?? cells[0]?.adName ?? null)
      : view === 'adGroups' ? (ad?.adGroupName ?? null)
        : view === 'messages' ? (d.messages.get(members[0]?.[0])?.name ?? null) : key,
    detail: view === 'ads' ? [ad?.campaignName, ad?.adGroupName].filter(Boolean).join(' › ') || null
      : view === 'adGroups' ? (ad?.campaignName ?? null) : null,
    platform: view === 'ads' || view === 'adGroups' ? key.split(':')[0] : null,
    spend: isAd && costs.length > 0 ? costs.reduce((n, c) => n + c.spend, 0) : null,
    adCount: view === 'ads' ? 1 : members.length,
    later: sum(cells, 'later'),
    revenue: sum(cells, 'revenue'),
    funnel,
  };
}

export function rowsFor(d: Diagnosis, view: View): Row[] {
  const groups = partition(d, view);
  // An ad that costs money but brings no recorded visit belongs in the list too
  if (view === 'ads') for (const [key, { spend }] of d.cost) if (spend > 0 && !groups.has(key)) groups.set(key, []);
  return [...groups]
    .map(([key, cells]) => toRow(d, view, key, cells, readFunnel(cells, othersFor(d, view, key, cells))))
    .sort((a, b) => b.funnel.sessions - a.funnel.sessions || (b.spend ?? 0) - (a.spend ?? 0));
}

export function findRow(d: Diagnosis, view: View, key: string): (Row & { cells: Cell[]; others: Cell[] }) | null {
  const cells = d.cells.filter((c) => keyOf(d, view, c) === key);
  if (cells.length === 0 && !(view === 'ads' && d.ads.has(key))) return null;
  const others = othersFor(d, view, key, cells);
  return { ...toRow(d, view, key, cells, readFunnel(cells, others)), cells, others };
}

export interface Finding extends Row {
  view: 'ads' | 'messages';
}

export interface Answer {
  /** Ads, or groups of small ads with the same message, that clearly lose more visitors than normal. Most lost orders first. */
  findings: Finding[];
  /** How many had enough visits for an answer either way, and how many did not. */
  judged: number;
  unjudged: number;
  adSessions: number;
}

/** "Which ads bring visitors who don't buy, and where do they leave?" */
export function answer(d: Diagnosis): Answer {
  const byAd = partition(d, 'ads');
  const units: Finding[] = [];
  const add = (view: Finding['view'], key: string, cells: Cell[]) =>
    units.push({ view, ...toRow(d, view, key, cells, readFunnel(cells, othersFor(d, view, key, cells))) });

  // Ads too small to judge alone are judged together with every ad that says the same
  const shared = new Set<string>();
  for (const [key, cells] of byAd) {
    const message = d.messages.get(key);
    if (sum(cells, 'sessions') < MIN_SESSIONS && message) shared.add(message.key);
    else add('ads', key, cells);
  }
  const byMessage = partition(d, 'messages');
  for (const key of shared) add('messages', key, byMessage.get(key) ?? []);

  const judged = units.filter((u) => u.funnel.verdict !== 'unclear').length;
  return {
    findings: units.filter((u) => u.funnel.leak).sort((a, b) => b.funnel.leak!.lostOrders - a.funnel.leak!.lostOrders),
    judged,
    unjudged: units.length - judged,
    adSessions: [...byAd.values()].reduce((n, cells) => n + sum(cells, 'sessions'), 0),
  };
}

export interface Split {
  view: View;
  rows: Row[];
}

const SPLITS: Record<View, View[]> = {
  ads: ['landing', 'devices', 'visitors'],
  adGroups: ['ads', 'landing', 'devices', 'visitors'],
  messages: ['ads', 'landing', 'devices', 'visitors'],
  landing: ['channels', 'ads', 'devices', 'visitors'],
  devices: ['landing', 'channels', 'visitors'],
  visitors: ['landing', 'channels', 'devices'],
  channels: ['landing', 'devices', 'visitors'],
};

/** The same group cut by page, device and so on. Each part is compared with the same part of everyone else. */
export function splitsFor(d: Diagnosis, view: View, cells: Cell[], others: Cell[]): Split[] {
  const inside: Diagnosis = { ...d, cells };
  return SPLITS[view].map((by) => ({
    view: by,
    rows: [...partition(inside, by)]
      .map(([key, part]) => {
        const rest = view === 'landing' || by === 'ads'
          ? (view === 'landing' ? cells : d.cells).filter((c) => keyOf(d, by, c) !== key)
          : others.filter((c) => keyOf(d, by, c) === key);
        return toRow(d, by, key, part, readFunnel(part, rest));
      })
      .sort((a, b) => b.funnel.sessions - a.funnel.sessions)
      .slice(0, 10),
  }));
}

// ─── Reasons ───────────────────────────────────────────────────────────────

export const LABELS = {
  measured: 'Measured',
  RECORDINGS: 'Seen in recordings',
  CUSTOMERS: 'Said by customers',
  AI: 'AI guess',
} as const satisfies Record<'measured' | EvidenceKind, string>;

export interface Reason {
  label: keyof typeof LABELS;
  text: string;
  sample: string;
  href: string;
  linkText: string;
  /** Set for notes, which can be removed. */
  evidence?: Evidence;
}

export const percent = (share: number | null) => (share === null ? '—' : `${(share * 100).toFixed(share < 0.1 ? 1 : 0)}%`);
const visits = (n: number) => `${n.toLocaleString('en-US')} ${n === 1 ? 'visit' : 'visits'}`;
const PART: Record<string, string> = { mobile: 'on phones', desktop: 'on computers', tablet: 'on tablets', new: 'who are new', returning: 'who came back' };

/** The pages most of these visits landed on. */
export function mainPaths(cells: Cell[], take = 3): string[] {
  const byPath = new Map<string, number>();
  for (const c of cells) byPath.set(c.path, (byPath.get(c.path) ?? 0) + c.sessions);
  return [...byPath].sort((a, b) => b[1] - a[1]).slice(0, take).map(([path]) => path);
}

/** What our own numbers say. Statements of fact only, with nothing about why. */
export function measuredReasons(view: View, funnel: Funnel, cells: Cell[], others: Cell[], visitsHref: (step: StepKey) => string): Reason[] {
  if (!funnel.leak) return [];
  const { key, lostOrders } = funnel.leak;
  const step = funnel.steps.find((s) => s.key === key)!;
  const { left } = STEPS.find((s) => s.key === key)!;
  const href = visitsHref(key);
  const linkText = 'See the visits that left';
  const than = view === 'landing' ? 'in the period before' : 'for other visitors to the same pages';
  const reasons: Reason[] = [{
    label: 'measured', href, linkText,
    text: `More visitors leave ${left}: ${percent(step.rate)} go on, against ${percent(step.normal)} ${than}. At the normal rate there would be about ${Math.max(1, Math.round(lostOrders))} more orders.`,
    sample: `${visits(step.entered)} at this step`,
  }];

  const audience = view === 'landing' ? null : shareFromAudience(cells, others, key);
  if (audience !== null) {
    reasons.push({
      label: 'measured', href, linkText,
      text: audience >= 0.5
        ? `About ${percent(audience)} of this gap is there because of who visits: others on the same kind of device, new or returning alike, also buy less here.`
        : `Visitors on the same kind of device, new or returning alike, still go on more often when they come from elsewhere. Who visits explains only ${Math.round(audience * 100)}% of the gap.`,
      sample: `${visits(step.entered)} at this step`,
    });
  }

  for (const [field, values] of [['device', ['mobile', 'desktop', 'tablet']], ['isNew', [true, false]]] as const) {
    const parts = values.map((value) => {
      const same = (c: Cell) => c[field] === value;
      return { name: PART[typeof value === 'string' ? value : value ? 'new' : 'returning'], result: compare(cells.filter(same), others.filter(same), stepCounter(key)) };
    });
    const down = parts.filter((p) => p.result.verdict === 'drop');
    const fine = parts.filter((p) => p.result.verdict === 'normal');
    if (down.length !== 1 || fine.length === 0) continue;
    const [{ name, result }] = down;
    reasons.push({
      label: 'measured', href, linkText,
      text: `The drop is among visitors ${name}: ${percent(result.rate)} go on, against a normal ${percent(result.normal)}. Visitors ${fine[0].name} are not clearly below normal.`,
      sample: `${visits(result.entered)} at this step`,
    });
  }

  const scroll = compare(cells, others, scrolling);
  if (scroll.verdict === 'drop') {
    reasons.push({
      label: 'measured', href, linkText,
      text: `Fewer visitors scroll halfway down a page: ${percent(scroll.rate)}, against ${percent(scroll.normal)} ${than}.`,
      sample: visits(scroll.entered),
    });
  }
  return reasons;
}

const FRICTION_TEXT = {
  rageClicks: 'Visitors click the same spot again and again',
  deadClicks: 'Visitors click things that do nothing',
  quickBacks: 'Visitors go to another page and come straight back',
  scriptErrors: 'Visitors run into script errors',
} as const;

/** Reasons from outside our own numbers, for the pages these visits landed on. */
export async function otherReasons(d: Diagnosis, paths: string[], ads: string[]): Promise<Reason[]> {
  const { organizationId } = d;
  const [snapshot, clarity, notes] = await Promise.all([
    claritySnapshot(organizationId),
    prisma.integration.findUnique({ where: { organizationId_type: { organizationId, type: 'CLARITY' } }, select: { metadata: true } }),
    prisma.evidence.findMany({ where: { organizationId, path: { in: paths } }, orderBy: { createdAt: 'desc' }, take: 50 }),
  ]);
  const reasons: Reason[] = [];
  const projectId = (clarity?.metadata as { projectId?: string } | null)?.projectId;

  for (const page of snapshot?.pages ?? []) {
    if (!paths.includes(page.path) || page.sessions < MIN_SESSIONS) continue;
    for (const [name, text] of Object.entries(FRICTION_TEXT) as Array<[keyof typeof FRICTION_TEXT, string]>) {
      const seen = page.friction[name];
      const share = (seen?.sessions ?? 0) / page.sessions;
      const usual = (snapshot!.site.friction[name]?.sessions ?? 0) / Math.max(1, snapshot!.site.sessions);
      if (!seen || seen.sessions < 30 || share < usual * 1.25) continue;
      reasons.push({
        label: 'RECORDINGS',
        text: `${text} on ${page.path}: in ${percent(share)} of recorded visits, against ${percent(usual)} across the store. This counts everyone who saw the page, not only this group.`,
        sample: `${visits(page.sessions)} recorded by Clarity in 3 days`,
        href: `https://clarity.microsoft.com/projects/view/${encodeURIComponent(projectId ?? '')}/dashboard`,
        linkText: 'Open Clarity',
      });
    }
  }

  for (const note of notes) {
    if (note.kind === 'AI' && !ads.includes(adKey(note.platform, note.adId ?? ''))) continue;
    const n = note.sampleSize;
    reasons.push({
      label: note.kind,
      text: note.text,
      sample: note.kind === 'RECORDINGS' ? `${n} ${n === 1 ? 'recording' : 'recordings'} of ${note.path}`
        : note.kind === 'CUSTOMERS' ? `${n} ${n === 1 ? 'customer' : 'customers'} about ${note.path}`
          : `One ad, ${d.ads.get(adKey(note.platform, note.adId ?? ''))?.name ?? note.adId}, compared with ${note.path}`,
      href: note.url,
      linkText: note.kind === 'AI' ? 'Open the page' : 'Open the source',
      evidence: note,
    });
  }
  return reasons;
}

export const adsIn = (cells: Cell[]) => [...new Set(cells.flatMap((c) => (c.adId ? [adKey(c.platform, c.adId)] : [])))];

// ─── The visits behind a number ────────────────────────────────────────────

/** Visits in a group that got as far as the step before this one and no further. */
export async function visitsThatLeft(d: Diagnosis, view: View, key: string, step: StepKey, take = 100) {
  const reached = STEPS.findIndex((s) => s.key === step);
  const pair = (id: string) => {
    const [platform, ...rest] = id.split(':');
    return Prisma.sql`(COALESCE(platform, 'other') = ${platform} AND ad_key = ${rest.join(':')})`;
  };
  const groupId = key.split(':').slice(1).join(':');
  const matching = [...d.messages].filter(([, value]) => value.key === key).map(([id]) => pair(id));
  const where: Record<View, Prisma.Sql> = {
    ads: pair(key),
    adGroups: Prisma.sql`COALESCE(platform, 'other') = ${key.split(':')[0]} AND ad_group_id = ${groupId}`,
    messages: matching.length ? Prisma.sql`(${Prisma.join(matching, ' OR ')})` : Prisma.sql`false`,
    landing: Prisma.sql`landing_path = ${key}`,
    devices: Prisma.sql`device = ${key}`,
    visitors: Prisma.sql`new_visitor = ${key === 'new'}`,
    channels: Prisma.sql`channel = ${key}`,
  };
  return prisma.$queryRaw<Array<{ id: string; startedAt: Date; device: string; path: string; isNew: boolean; later: boolean }>>`
    WITH ${visitFacts(d.organizationId, d.period)}
    SELECT id, started_at AS "startedAt", device, landing_path AS "path", new_visitor AS "isNew", later
    FROM facts WHERE reached = ${reached} AND ${where[view]}
    ORDER BY started_at DESC LIMIT ${take}
  `;
}

export type { Comparison, Funnel };
