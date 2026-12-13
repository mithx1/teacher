import { refreshAuthSession, type AuthSession } from './auth';
import type { DemoState } from '../data/types';

export interface ProductionProfile {
  id: string;
  displayName: string;
  email: string;
}

export interface ProductionStudent {
  id: string;
  displayName: string;
}

export interface ProductionAssessment {
  id: string;
  title: string;
  maxPoints: number;
  releasedAt: string | null;
}

export interface ProductionClass {
  id: string;
  subject: string;
  section: string;
  students: ProductionStudent[];
  assessments: ProductionAssessment[];
}

export interface ProductionWorkspace {
  id: string;
  name: string;
  classes: ProductionClass[];
}

export interface SavedScore {
  assessmentId: string;
  studentUserId: string;
  points: number | null;
  comment: string;
  updatedAfterReleaseAt: string | null;
  updatedAt: string;
}

export interface ProductionStateSnapshot {
  state: DemoState;
  updatedAt: string;
}

export class WorkspaceStateConflictError extends Error {
  constructor() {
    super('The database copy changed in another tab. Reload one copy before saving again.');
    this.name = 'WorkspaceStateConflictError';
  }
}

const endpoint = (name: string) => {
  const url = import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/, '');
  if (!url) throw new Error('Production connection is not configured.');
  return `${url}/functions/v1/${name}`;
};

async function request<T>(
  session: AuthSession,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const refreshed = await refreshAuthSession(session);
  const response = await fetch(endpoint(path), {
    ...init,
    headers: {
      authorization: `Bearer ${refreshed.accessToken}`,
      ...init.headers,
    },
  });
  if (!response.ok) {
    const error = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(error?.error ?? `Request failed with status ${response.status}.`);
  }
  return response.json() as Promise<T>;
}

export const loadProductionProfile = (session: AuthSession) =>
  request<ProductionProfile>(session, 'me');

export const loadProductionWorkspaces = (session: AuthSession) =>
  request<ProductionWorkspace[]>(session, 'workspaces');

export const saveProductionScore = (
  session: AuthSession,
  input: {
    assessmentId: string;
    studentUserId: string;
    points: number | null;
    comment: string;
    note: string;
  },
) =>
  request<SavedScore>(session, 'save-score', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });

export const loadProductionState = (session: AuthSession, workspaceId: string) =>
  request<ProductionStateSnapshot | null>(
    session,
    `workspace-state?workspaceId=${encodeURIComponent(workspaceId)}`,
  );

export const saveProductionState = (
  session: AuthSession,
  workspaceId: string,
  state: DemoState,
  expectedUpdatedAt: string | null,
) =>
  request<ProductionStateSnapshot>(session, 'workspace-state', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ workspaceId, state, expectedUpdatedAt }),
  }).catch((error: unknown) => {
    if (error instanceof Error && error.message === 'workspace_state_conflict') {
      throw new WorkspaceStateConflictError();
    }
    throw error;
  });
