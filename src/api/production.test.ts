import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createProductionAssessment, loadProductionProfile, teacherWorkspaceToState } from './production';

beforeEach(() => {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
  vi.unstubAllGlobals();
});

describe('production errors', () => {
  it('explains when an email belongs to an unlinked roster entry', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ error: 'account_invite_required' }),
      { status: 403 },
    )));

    await expect(loadProductionProfile({
      accessToken: 'access',
      refreshToken: 'refresh',
      expiresAt: Date.now() + 3_600_000,
    })).rejects.toThrow('already belongs to a roster entry');
  });

  it('explains how to recover from an operation target conflict', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ error: 'operation_target_mismatch' }),
      { status: 409 },
    )));

    await expect(createProductionAssessment({
      accessToken: 'access',
      refreshToken: 'refresh',
      expiresAt: Date.now() + 3_600_000,
    }, {
      operationId: 'operation',
      classId: 'class',
      periodId: 'period',
      title: 'Quiz',
      categoryId: 'ww',
      maxPoints: 20,
    })).rejects.toThrow('Refresh the page and check for the earlier change');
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
