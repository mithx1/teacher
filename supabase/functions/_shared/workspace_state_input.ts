import { isValidDemoState } from '../../../src/data/demoStateValidation.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface WorkspaceStateInput {
  workspaceId: string;
  state: Record<string, unknown>;
  expectedUpdatedAt: string | null;
}

export const isWorkspaceStateInput = (value: unknown): value is WorkspaceStateInput => {
  if (!value || typeof value !== 'object') return false;
  const input = value as Record<string, unknown>;
  const state = input.state;
  if (
    typeof input.workspaceId !== 'string' ||
    !UUID.test(input.workspaceId) ||
    !state ||
    typeof state !== 'object' ||
    Array.isArray(state) ||
    !(
      input.expectedUpdatedAt === null ||
      typeof input.expectedUpdatedAt === 'string' &&
      !Number.isNaN(Date.parse(input.expectedUpdatedAt))
    )
  ) return false;
  const encoded = JSON.stringify(state);
  return (
    isValidDemoState(state) &&
    new TextEncoder().encode(encoded).length <= 1_048_576
  );
};
