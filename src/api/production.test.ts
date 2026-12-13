import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createDemoState } from '../data/demoData';
import {
  saveProductionState,
  teacherWorkspaceToState,
  WorkspaceStateConflictError,
} from './production';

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

describe('teacher workspace mapping', () => {
  it('maps normalized records into the existing teacher read models', () => {
    const state = teacherWorkspaceToState({
      workspaceId: 'workspace-1',
      name: 'Teacher workspace',
      teacher: { id: 'teacher-1', displayName: 'Test Teacher', email: 'teacher@example.com' },
      classes: [{
        id: 'class-1',
        subject: 'Mathematics 9',
        section: 'Test',
        schoolYear: '2026–2027',
        schemeId: 'deped-jhs-math-sci',
        autoRelease: false,
        periods: [{ id: 'period-1', name: 'Quarter 1' }],
        students: [{
          id: 'student-1',
          firstName: 'Synthetic',
          lastName: 'Student',
          email: 'synthetic@example.com',
          status: 'active',
        }],
        assessments: [{
          id: 'assessment-1',
          periodId: 'period-1',
          title: 'Quiz 1',
          categoryId: 'ww',
          maxPoints: 20,
          createdAt: '2026-12-01T00:00:00.000Z',
          releasedAt: null,
          scores: [{
            studentId: 'student-1',
            points: 18,
            comment: 'Good work',
            updatedAt: '2026-12-02T00:00:00.000Z',
            updatedAfterReleaseAt: null,
          }],
        }],
      }],
    });

    expect(state.activeTeacherId).toBe('teacher-1');
    expect(state.classes[0]).toMatchObject({
      id: 'class-1',
      studentIds: ['student-1'],
      teacherId: 'teacher-1',
    });
    expect(state.scores['assessment-1:student-1']).toMatchObject({
      points: 18,
      comment: 'Good work',
    });
  });
});
