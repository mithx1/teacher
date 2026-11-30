import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createDemoState } from '../data/demoData';
import { saveProductionState, WorkspaceStateConflictError } from './production';

beforeEach(() => {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
});

describe('workspace state saving', () => {
  it('sends the expected snapshot version with each save', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      state: createDemoState(),
      updatedAt: '2026-12-01T00:00:01.000Z',
    }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await saveProductionState(
      { accessToken: 'access', refreshToken: 'refresh', expiresAt: Date.now() + 3_600_000 },
      'workspace-1',
      createDemoState(),
      '2026-12-01T00:00:00.000Z',
    );

    expect(fetchMock).toHaveBeenCalledWith(
      'https://example.supabase.co/functions/v1/workspace-state',
      expect.objectContaining({
        body: expect.stringContaining('"expectedUpdatedAt":"2026-12-01T00:00:00.000Z"'),
      }),
    );
  });

  it('turns a stale save into a conflict instead of reporting success', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: 'workspace_state_conflict',
    }), { status: 409 })));

    await expect(saveProductionState(
      { accessToken: 'access', refreshToken: 'refresh', expiresAt: Date.now() + 3_600_000 },
      'workspace-1',
      createDemoState(),
      '2026-12-01T00:00:00.000Z',
    )).rejects.toBeInstanceOf(WorkspaceStateConflictError);
  });
});
