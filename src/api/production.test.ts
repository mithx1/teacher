import { beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadPilotMedicalDocument, savePilotMedicalRecord } from './pilotStudents';
import {
  createProductionAssessment,
  loadPilotAttendance,
  loadSchoolAttendanceClasses,
  loadProductionProfile,
  loadTeacherWorkspace,
  markPilotAttendance,
  markProductionStudentReadState,
  studentWorkspaceToState,
  teacherWorkspaceToState,
} from './production';

beforeEach(() => {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
  vi.unstubAllGlobals();
});

describe('production errors', () => {
  const session = {
    accessToken: 'access',
    refreshToken: 'refresh',
    expiresAt: Date.now() + 3_600_000,
  };
  const assessmentInput = {
    operationId: 'operation',
    classId: 'class',
    periodId: 'period',
    title: 'Quiz',
    categoryId: 'ww',
    maxPoints: 20,
  };

  it('coalesces concurrent duplicate reads', async () => {
    const response = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      id: 'user-1',
      displayName: 'Teacher',
      email: 'teacher@example.com',
      isSchoolAdmin: false,
      isStudent: false,
    }), { status: 200 }));
    vi.stubGlobal('fetch', response);
    const session = {
      accessToken: 'access',
      refreshToken: 'refresh',
      expiresAt: Date.now() + 3_600_000,
    };

    await Promise.all([loadProductionProfile(session), loadProductionProfile(session)]);

    expect(response).toHaveBeenCalledTimes(1);
  });

  it('explains temporary rate limits without retrying', async () => {
    const response = vi.fn().mockResolvedValue(new Response('', {
      status: 429,
      headers: { 'retry-after': '30' },
    }));
    vi.stubGlobal('fetch', response);

    await expect(loadProductionProfile({
      accessToken: 'access',
      refreshToken: 'refresh',
      expiresAt: Date.now() + 3_600_000,
    })).rejects.toThrow('Try again in 30 seconds');
    expect(response).toHaveBeenCalledTimes(1);
  });

  it('starts a new workspace read after a write even if an earlier read is pending', async () => {
    let finishFirst!: (response: Response) => void;
    const firstResponse = new Promise<Response>((resolve) => { finishFirst = resolve; });
    const fetchMock = vi.fn()
      .mockReturnValueOnce(firstResponse)
      .mockResolvedValueOnce(new Response('{}', { status: 200 }))
      .mockResolvedValueOnce(new Response('{"name":"new"}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const first = loadTeacherWorkspace(session, 'workspace');
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await createProductionAssessment(session, assessmentInput);
    const second = await loadTeacherWorkspace(session, 'workspace');
    finishFirst(new Response('{"name":"old"}', { status: 200 }));

    expect(second.name).toBe('new');
    expect((await first).name).toBe('old');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it.each(['network', 'server'])(
    'warns that a write may have succeeded after a %s failure',
    async (failure) => {
      const fetchMock = failure === 'network'
        ? vi.fn().mockRejectedValue(new Error('Connection lost'))
        : vi.fn().mockResolvedValue(new Response('{"error":"internal_error"}', { status: 500 }));
      vi.stubGlobal('fetch', fetchMock);

      await expect(createProductionAssessment(session, assessmentInput))
        .rejects.toThrow('refresh and check before trying again');
      expect(fetchMock).toHaveBeenCalledTimes(1);
    },
  );

  it('warns of an unknown write outcome when the request times out', async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal('fetch', vi.fn((_input: RequestInfo | URL, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        })));
      const request = createProductionAssessment(session, assessmentInput);
      const assertion = expect(request).rejects.toThrow('refresh and check before trying again');
      await vi.advanceTimersByTimeAsync(15_000);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(['upload', 'download'])('allows a slow document %s to finish', async (operation) => {
    vi.useFakeTimers();
    try {
      const fetchMock = vi.fn((_input: RequestInfo | URL, init: RequestInit) =>
        new Promise<Response>((resolve, reject) => {
          const body = '{"name":"test.pdf","type":"application/pdf","data":"JVBERi0="}';
          if (operation === 'upload') {
            setTimeout(() => resolve(new Response(body)), 30_000);
            init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
          } else {
            resolve(new Response(new ReadableStream<Uint8Array>({
              start(controller) {
                const timer = setTimeout(() => {
                  controller.enqueue(new TextEncoder().encode(body));
                  controller.close();
                }, 30_000);
                init.signal?.addEventListener('abort', () => {
                  clearTimeout(timer);
                  controller.error(new Error('aborted'));
                });
              },
            })));
          }
        }));
      vi.stubGlobal('fetch', fetchMock);
      const pending = operation === 'upload'
        ? savePilotMedicalRecord(session, 'student', { kind: 'condition', description: 'Test', fileName: 'test.pdf', fileType: 'application/pdf', data: 'A'.repeat(6_990_508) })
        : downloadPilotMedicalDocument(session, 'student', 'record', 'document');
      const assertion = expect(pending).resolves.toBeDefined();
      await vi.advanceTimersByTimeAsync(30_000);
      await assertion;
      if (operation === 'upload') {
        expect(JSON.parse(String(fetchMock.mock.calls[0][1].body)).record.data).toHaveLength(6_990_508);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('still times out a stalled document upload with an uncertain outcome', async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal('fetch', vi.fn((_input: RequestInfo | URL, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        })));
      const pending = savePilotMedicalRecord(session, 'student', {
        kind: 'condition', description: 'Test', fileName: 'test.pdf', fileType: 'application/pdf', data: 'JVBERi0=',
      });
      const assertion = expect(pending).rejects.toThrow('refresh and check before trying again');
      await vi.advanceTimersByTimeAsync(120_000);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });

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

  it('sends date-scoped attendance reads without reporting them as uncertain writes', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('Connection lost'));
    vi.stubGlobal('fetch', fetchMock);
    await expect(loadPilotAttendance(session, 'class', '2026-11-30')).rejects.toThrow('Connection lost');
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(JSON.parse(String(init.body))).toEqual({
      action: 'loadAttendance', classId: 'class', date: '2026-11-30',
    });
  });

  it('reports server-enforced attendance locks', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ error: 'attendance_locked' }), { status: 409 },
    )));
    await expect(markPilotAttendance(session, {
      classId: 'class', scheduleId: 'schedule', date: '2026-11-30',
      studentId: 'student', status: 'absent',
    })).rejects.toThrow('cannot be changed after attendance has been recorded');
  });

  it('loads the school-wide attendance class list through the authenticated API', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('[]', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(loadSchoolAttendanceClasses(session)).resolves.toEqual([]);
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(JSON.parse(String(init.body))).toEqual({ action: 'listSchoolAttendanceClasses' });
  });

  it('explains the teacher-only-today restriction returned by the server', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ error: 'attendance_date_not_today' }), { status: 422 },
    )));
    await expect(markPilotAttendance(session, {
      classId: 'class', scheduleId: 'schedule', date: '2026-11-23',
      studentId: 'student', status: 'absent',
    })).rejects.toThrow('only change attendance for today');
  });

  it('marks only the supplied student assessments seen', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify([
      { assessmentId: 'assessment-1', seenAt: '2026-12-30T00:00:00Z' },
    ]), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(markProductionStudentReadState(session, ['assessment-1'])).resolves.toEqual([
      { assessmentId: 'assessment-1', seenAt: '2026-12-30T00:00:00Z' },
    ]);
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(JSON.parse(String(init.body))).toEqual({ assessmentIds: ['assessment-1'] });
  });
});

describe('teacher workspace mapping', () => {
  it('maps released student records without retaining draft assessments', () => {
    const state = studentWorkspaceToState({
      student: {
        id: 'student-1',
        displayName: 'Ana Reyes',
        email: 'ana@example.invalid',
        firstName: 'Ana',
        middleName: null,
        lastName: 'Reyes',
      },
      classes: [{
        id: 'class-1',
        subject: 'Mathematics 9',
        section: 'Rizal',
        schoolYear: '2026-2027',
        schemeId: 'deped-jhs-math-sci',
        periods: [{ id: 'period-1', name: 'Quarter 1' }],
        assessments: [{
          id: 'assessment-1',
          periodId: 'period-1',
          title: 'Quiz 1',
          categoryId: 'ww',
          maxPoints: 20,
          createdAt: '2026-07-01T00:00:00Z',
          releasedAt: '2026-07-02T00:00:00Z',
          seenAt: '2026-07-03T00:00:00Z',
          score: {
            points: 18,
            comment: 'Good work',
            updatedAt: '2026-07-02T00:00:00Z',
            updatedAfterReleaseAt: null,
          },
        }],
      }],
    });

    expect(state.role).toBe('student');
    expect(state.viewAsStudentId).toBe('student-1');
    expect(state.assessments).toHaveLength(1);
    expect(state.assessments[0].title).toBe('Quiz 1');
    expect(state.seen['student-1']['assessment-1']).toBe('2026-07-03T00:00:00Z');
  });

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
