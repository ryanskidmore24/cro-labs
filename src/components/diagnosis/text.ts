import { channelName, count, money, platformName } from "@/components/traffic/format";
import { MIN_EVENTS, MIN_SESSIONS, type Comparison, type Unclear } from "@/lib/diagnosis/compare";
import type { Row, View } from "@/lib/diagnosis/diagnose";
import { STEPS } from "@/lib/diagnosis/visits";

export const PERIODS = [7, 30, 90];
export const daysOf = (value: string | undefined) => (PERIODS.includes(Number(value)) ? Number(value) : 30);

export const percent = (share: number | null) => (share === null ? "—" : `${(share * 100).toFixed(share < 0.1 ? 1 : 0)}%`);

const DEVICES: Record<string, string> = { mobile: "Phone", desktop: "Computer", tablet: "Tablet" };

export function rowName(view: View, row: Pick<Row, "key" | "name">): string {
  if (view === "devices") return DEVICES[row.key] ?? row.key;
  if (view === "visitors") return row.key === "new" ? "New visitors" : "Returning visitors";
  if (view === "channels") return channelName(row.key);
  return row.name ?? row.key.split(":").slice(1).join(":");
}

export const rowDetail = (row: Row) =>
  [platformName(row.platform), row.detail, row.adCount > 1 && `${count(row.adCount)} ads`].filter(Boolean).join(" · ");

const UNCLEAR: Record<Unclear, string> = {
  "few-sessions": `Fewer than ${MIN_SESSIONS} visits`,
  "nothing-to-compare": "Too few other visits to these pages to know what is normal",
  "few-events": `Too few visits reach this step. A normal group this size would have fewer than ${MIN_EVENTS} go on`,
};

export const unclearText = (view: View, reason: Unclear) =>
  view === "landing" && reason === "nothing-to-compare" ? "Too few visits to this page in the period before to know what is normal" : UNCLEAR[reason];

export const stepLabel = (key: string) => STEPS.find((s) => s.key === key)!.label;
export const leftAt = (key: string) => STEPS.find((s) => s.key === key)!.left;

export const detailHref = (view: View, key: string, days: number) => `/diagnosis/detail?${new URLSearchParams({ view, key, days: String(days) })}`;
export const visitsHref = (view: View, key: string, days: number, step: string) =>
  `/diagnosis/visits?${new URLSearchParams({ view, key, days: String(days), step })}`;

export const against = (c: Comparison) => (c.normal === null ? null : `normal ${percent(c.normal)}`);
export { count, money };
