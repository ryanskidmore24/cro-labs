import type { Session } from "@prisma/client";
import { CHANNELS, type Channel } from "@/lib/tracking/attribution";

export const count = (n: number) => n.toLocaleString("en-US");

export const money = (amount: number, currency: string | null) =>
  currency ? new Intl.NumberFormat("en-US", { style: "currency", currency }).format(amount) : count(amount);

export const dateTime = (date: Date) =>
  `${date.toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" })} UTC`;

export const channelName = (channel: string) => CHANNELS[channel as Channel] ?? channel;

const PLATFORMS: Record<string, string> = { meta: "Meta", google: "Google", tiktok: "TikTok", microsoft: "Microsoft" };
export const platformName = (platform: string | null) => (platform ? (PLATFORMS[platform] ?? platform) : null);

/** One line on where a visit came from, most specific first. */
export const sourceOf = (s: Pick<Session, "channel" | "platform" | "utmSource" | "referrer">) =>
  [channelName(s.channel), platformName(s.platform) ?? s.utmSource ?? s.referrer?.split("/")[0]].filter(Boolean).join(" · ");
