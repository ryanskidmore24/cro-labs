import type { TestStatus } from "@prisma/client";
import type { BadgeProps } from "@/components/ui";

export const STATUS_BADGE: Record<TestStatus, BadgeProps["variant"]> = {
  DRAFT: "neutral",
  QUEUED: "info",
  RUNNING: "warning",
  PAUSED: "neutral",
  COMPLETED: "success",
  SHIPPED: "success",
  ARCHIVED: "neutral",
};

/** Days from launch to the end of the test, or to now while it runs. Null before launch. */
export function daysRunning(test: { startedAt: Date | null; endedAt: Date | null }): number | null {
  if (!test.startedAt) return null;
  const end = test.endedAt ?? new Date();
  return Math.ceil((end.getTime() - test.startedAt.getTime()) / 86_400_000);
}
