import type { TestStatus } from '@prisma/client';

/** What someone can do to a test, and which statuses each action works from. */
export const TEST_ACTIONS = {
  launch: { from: ['DRAFT', 'QUEUED'], to: 'RUNNING' },
  pause: { from: ['RUNNING'], to: 'PAUSED' },
  resume: { from: ['PAUSED'], to: 'RUNNING' },
  end: { from: ['RUNNING', 'PAUSED'], to: 'COMPLETED' },
  archive: { from: ['DRAFT', 'QUEUED', 'COMPLETED', 'SHIPPED'], to: 'ARCHIVED' },
} as const satisfies Record<string, { from: readonly TestStatus[]; to: TestStatus }>;

export type TestAction = keyof typeof TEST_ACTIONS;

export function allowedActions(status: TestStatus): TestAction[] {
  return (Object.keys(TEST_ACTIONS) as TestAction[]).filter((action) =>
    (TEST_ACTIONS[action].from as readonly TestStatus[]).includes(status),
  );
}

/** Variants can only change before the first visitor sees them. */
export function isEditable(status: TestStatus): boolean {
  return status === 'DRAFT' || status === 'QUEUED';
}
