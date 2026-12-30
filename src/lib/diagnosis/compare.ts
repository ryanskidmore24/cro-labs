import { STEPS, type Cell, type StepKey } from './visits';

/**
 * Compares a group of visits with what is normal for the same landing pages.
 *
 * "Normal" is what the other visitors to those pages do. A group that landed on
 * several pages is compared page by page, so an ad is never blamed for being
 * sent to a page that sells less.
 */

/** Below these, a drop is not reported however large it looks. */
export const MIN_SESSIONS = 300;
export const MIN_EVENTS = 30;
/** Strict enough that all four steps together flag a normal ad about once in a hundred. */
const Z = 2.81;
/** A real but tiny difference is not worth anyone's time. */
const MIN_DROP = 0.1;

export type Verdict = 'drop' | 'normal' | 'unclear';
/** Why there is no verdict. */
export type Unclear = 'few-sessions' | 'nothing-to-compare' | 'few-events';

export interface Comparison {
  verdict: Verdict;
  unclear: Unclear | null;
  /** Visits that got as far as this step, and how many went on. Only on pages with a normal rate, once there is one. */
  entered: number;
  passed: number;
  rate: number | null;
  normal: number | null;
  /** How many would have gone on at the normal rate. */
  expected: number | null;
}

type Counter = (cell: Cell) => { entered: number; passed: number };

const previous: Record<StepKey, 'sessions' | StepKey> = { viewed: 'sessions', added: 'viewed', checkout: 'added', ordered: 'checkout' };
export const stepCounter = (step: StepKey): Counter => (c) => ({ entered: c[previous[step]], passed: c[step] });
export const wholeFunnel: Counter = (c) => ({ entered: c.sessions, passed: c.ordered });
export const scrolling: Counter = (c) => ({ entered: c.sessions, passed: c.scrolled });

export const sum = (cells: Cell[], field: 'sessions' | 'scrolled' | 'later' | 'revenue' | StepKey) => cells.reduce((n, c) => n + c[field], 0);

interface Tally { sessions: number; entered: number; passed: number }
function tally(cells: Cell[], count: Counter, keyOf: (c: Cell) => string): Map<string, Tally> {
  const map = new Map<string, Tally>();
  for (const cell of cells) {
    const key = keyOf(cell);
    const t = map.get(key) ?? { sessions: 0, entered: 0, passed: 0 };
    const { entered, passed } = count(cell);
    t.sessions += cell.sessions;
    t.entered += entered;
    t.passed += passed;
    map.set(key, t);
  }
  return map;
}

export function compare(group: Cell[], others: Cell[], count: Counter): Comparison {
  const all = [...tally(group, count, () => '').values()][0] ?? { sessions: 0, entered: 0, passed: 0 };
  const unclear = (reason: Unclear, t: Tally = all, expected: number | null = null): Comparison => ({
    verdict: 'unclear', unclear: reason, entered: t.entered, passed: t.passed,
    rate: t.entered ? t.passed / t.entered : null, normal: expected !== null && t.entered ? expected / t.entered : null, expected,
  });
  if (all.sessions < MIN_SESSIONS) return unclear('few-sessions');

  const normal = tally(others, count, (c) => c.path);
  const used: Tally = { sessions: 0, entered: 0, passed: 0 };
  let expected = 0;
  let doubt = 0; // how unsure the normal rate itself is
  for (const [path, t] of tally(group, count, (c) => c.path)) {
    const n = normal.get(path);
    if (!n || n.sessions < MIN_SESSIONS || n.entered < MIN_EVENTS) continue;
    const rate = n.passed / n.entered;
    used.sessions += t.sessions;
    used.entered += t.entered;
    used.passed += t.passed;
    expected += t.entered * rate;
    doubt += (t.entered ** 2 * rate * (1 - rate)) / n.entered;
  }
  if (used.sessions < MIN_SESSIONS) return unclear(used.sessions === 0 || all.sessions - used.sessions > used.sessions ? 'nothing-to-compare' : 'few-sessions');
  if (expected < MIN_EVENTS || used.entered === 0) return unclear('few-events', used, expected);

  const p = expected / used.entered;
  const spread = Math.sqrt(used.entered * p * (1 - p) + doubt);
  const isDrop = expected - used.passed > Z * spread && used.passed < expected * (1 - MIN_DROP);
  return {
    verdict: isDrop ? 'drop' : 'normal', unclear: null, entered: used.entered, passed: used.passed,
    rate: used.passed / used.entered, normal: p, expected,
  };
}

export interface Funnel {
  sessions: number;
  steps: Array<Comparison & { key: StepKey }>;
  /** Orders per visit against normal. */
  overall: Comparison;
  verdict: Verdict;
  unclear: Unclear | null;
  /** The step where most orders are lost, if any step is a clear drop. */
  leak: { key: StepKey; lostOrders: number } | null;
}

export function readFunnel(group: Cell[], others: Cell[]): Funnel {
  const steps = STEPS.map(({ key }) => ({ key, ...compare(group, others, stepCounter(key)) }));
  const overall = compare(group, others, wholeFunnel);

  // What a visitor lost at a step was worth: the normal chance that they would have gone on to order
  let leak: Funnel['leak'] = null;
  steps.forEach((step, i) => {
    if (step.verdict !== 'drop') return;
    const rest = steps.slice(i + 1).reduce((share, s) => share * (s.normal ?? s.rate ?? 0), 1);
    const lostOrders = (step.expected! - step.passed) * rest;
    if (!leak || lostOrders > leak.lostOrders) leak = { key: step.key, lostOrders };
  });
  // Losing the merely curious early is fine if as many still buy
  if (overall.expected !== null && overall.passed >= overall.expected) leak = null;

  const judged = steps.some((s) => s.verdict !== 'unclear');
  return {
    sessions: sum(group, 'sessions'), steps, overall, leak,
    verdict: leak ? 'drop' : judged ? 'normal' : 'unclear',
    unclear: judged ? null : steps[0].unclear,
  };
}

/**
 * How much of a drop comes from who the visitors are, not from the ad: compares
 * with visitors on the same device, new or returning alike. 0 = none, 1 = all.
 */
export function shareFromAudience(group: Cell[], others: Cell[], step: StepKey): number | null {
  const count = stepCounter(step);
  const byPath = tally(others, count, (c) => c.path);
  const kindOf = (c: Cell) => `${c.path}\n${c.device}\n${c.isNew}`;
  const byKind = tally(others, count, kindOf);
  let plain = 0;
  let alike = 0;
  let passed = 0;
  let entered = 0;
  let matched = 0;
  for (const [kind, t] of tally(group, count, kindOf)) {
    const page = byPath.get(kind.split('\n')[0]);
    if (!page || page.sessions < MIN_SESSIONS || page.entered < MIN_EVENTS) continue;
    const pageRate = page.passed / page.entered;
    const same = byKind.get(kind);
    const enough = !!same && same.entered >= MIN_EVENTS;
    plain += t.entered * pageRate;
    alike += t.entered * (enough ? same.passed / same.entered : pageRate);
    passed += t.passed;
    entered += t.entered;
    if (enough) matched += t.entered;
  }
  if (plain <= passed || matched < entered * 0.8) return null;
  return Math.min(1, Math.max(0, (plain - alike) / (plain - passed)));
}
