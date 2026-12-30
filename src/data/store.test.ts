import { describe, expect, it } from 'vitest';
import { createDemoState } from './demoData';
import { formatDate, studentClassView } from './selectors';
import { isValidDemoState, persistDemoState, reducer } from './store';
import { copyTemplate } from '../grading/templates';

describe('demo store', () => {
  it('changes and validates a class grading scheme', () => {
    const state = createDemoState();
    const scheme = copyTemplate('deped-jhs-lang');
    scheme.categories[0].weight = 35;
    scheme.categories[1].weight = 45;
    scheme.categories[2].weight = 20;

    const next = reducer(state, {
      type: 'setGradingScheme',
      classId: state.classes[0].id,
      schemeId: 'deped-jhs-lang',
      override: scheme,
    });

    expect(next.classes[0].schemeId).toBe('deped-jhs-lang');
    expect(next.classes[0].schemeOverride?.categories[0].weight).toBe(35);
    expect(isValidDemoState(next)).toBe(true);

    scheme.categories[0].weight = 10;
    expect(() => reducer(state, {
      type: 'setGradingScheme',
      classId: state.classes[0].id,
      schemeId: 'deped-jhs-lang',
      override: scheme,
    })).toThrow();
  });
  it('releases a draft score automatically and marks later changes', () => {
    const state = createDemoState();
    state.classes[0].autoRelease = true;

    const released = reducer(state, {
      type: 'setScore',
      assessmentId: 'm-seat1',
      studentId: 's1',
      points: 9,
      comment: 'Good work',
    });
    expect(released.assessments.find((assessment) => assessment.id === 'm-seat1')?.releasedAt).not.toBeNull();
    expect(released.scores['m-seat1:s1'].updatedAfterReleaseAt).toBeNull();

    const changed = reducer(released, {
      type: 'setScore',
      assessmentId: 'm-seat1',
      studentId: 's1',
      points: 10,
      comment: 'Good work',
    });
    expect(changed.scores['m-seat1:s1'].updatedAfterReleaseAt).not.toBeNull();
  });

  it('does not mark the first score as updated after manual release', () => {
    const state = createDemoState();
    state.assessments.find((assessment) => assessment.id === 'm-seat1')!.releasedAt =
      '2026-12-15T08:00:00.000Z';
    delete state.scores['m-seat1:s1'];

    const next = reducer(state, {
      type: 'setScore',
      assessmentId: 'm-seat1',
      studentId: 's1',
      points: 9,
      comment: 'Initial score',
    });

    expect(next.scores['m-seat1:s1'].updatedAfterReleaseAt).toBeNull();
  });

  it('uses server state when a stale tab saves a score', () => {
    const state = createDemoState();
    const next = reducer(state, {
      type: 'setScore',
      assessmentId: 'm-seat1',
      studentId: 's1',
      points: 9,
      comment: '',
      serverState: {
        releasedAt: '2026-12-15T08:00:00.000Z',
        updatedAt: '2026-12-15T08:00:01.000Z',
        updatedAfterReleaseAt: '2026-12-15T08:00:01.000Z',
      },
    });

    expect(next.assessments.find((assessment) => assessment.id === 'm-seat1')?.releasedAt)
      .toBe('2026-12-15T08:00:00.000Z');
    expect(next.scores['m-seat1:s1'].updatedAfterReleaseAt)
      .toBe('2026-12-15T08:00:01.000Z');
  });

  it('keeps a canonical null correction marker from the server', () => {
    const state = createDemoState();
    state.assessments.find((assessment) => assessment.id === 'm-seat1')!.releasedAt =
      '2026-12-15T08:00:00.000Z';
    const next = reducer(state, {
      type: 'setScore',
      assessmentId: 'm-seat1',
      studentId: 's1',
      points: 9,
      comment: 'Initial save',
      serverState: {
        releasedAt: '2026-12-15T08:00:00.000Z',
        updatedAt: '2026-12-15T08:00:01.000Z',
        updatedAfterReleaseAt: null,
      },
    });

    expect(next.scores['m-seat1:s1'].updatedAfterReleaseAt).toBeNull();
  });

  it('rejects malformed persisted demo state', () => {
    expect(isValidDemoState({ version: 3 })).toBe(false);
    expect(isValidDemoState({ ...createDemoState(), classes: null })).toBe(false);
    expect(isValidDemoState({
      ...createDemoState(),
      classes: [{ ...createDemoState().classes[0], schemeId: 'unknown' }],
    })).toBe(false);
  });

  it('rejects comments that persisted state cannot reload', () => {
    const state = createDemoState();
    const next = reducer(state, {
      type: 'setScore',
      assessmentId: 'm-quiz1',
      studentId: 's1',
      points: 16,
      comment: 'x'.repeat(2001),
    });

    expect(next).toBe(state);
    expect(isValidDemoState(next)).toBe(true);
  });

  it('rejects scores outside the assessment range and for unenrolled students', () => {
    const state = createDemoState();
    const action = {
      type: 'setScore' as const,
      assessmentId: 'm-quiz1',
      studentId: 's1',
      points: 999,
      comment: '',
    };
    for (const points of [999, -1, NaN, Infinity]) {
      expect(() => reducer(state, { ...action, points })).toThrow('Score is outside the assessment range.');
    }
    expect(() => reducer(state, { ...action, studentId: 'missing', points: 0 }))
      .toThrow('student who is not enrolled');
    expect(isValidDemoState(reducer(state, { ...action, points: 0 }))).toBe(true);
    expect(isValidDemoState(reducer(state, { ...action, points: null }))).toBe(true);
  });

  it('rejects impossible attendance dates without rejecting leap days', () => {
    const state = createDemoState();
    const record = Object.values(state.attendance)[0];
    const withDate = (date: string) => ({
      ...state,
      attendance: { [`${date}:${record.classId}:${record.studentId}`]: { ...record, date, occurrenceStartTime: undefined } },
    });

    expect(isValidDemoState(withDate('2026-02-31'))).toBe(false);
    expect(isValidDemoState(withDate('2025-02-29'))).toBe(false);
    expect(isValidDemoState(withDate('2024-02-29'))).toBe(true);
  });

  it('reports a failed localStorage write', () => {
    const state = createDemoState();
    const storage = {
      setItem: () => {
        throw new Error('Storage full');
      },
    };
    expect(persistDemoState(state, storage)).toBe(false);
  });

  it('reports only scored released work in the student grade context', () => {
    const state = createDemoState();
    const classRoom = state.classes[0];
    state.assessments.find((assessment) => assessment.id === 'm-seat1')!.releasedAt = '2026-11-30T00:00:00.000Z';
    delete state.scores['m-seat1:s1'];

    const view = studentClassView(state, 's1', classRoom, 'q1');

    expect(view.releasedCount).toBe(4);
    expect(view.breakdown.countedAssessments).toBe(3);
  });

  it('rejects malformed nested state before it reaches the UI', () => {
    const state = createDemoState();
    expect(isValidDemoState({
      ...state,
      classes: [{ ...state.classes[0], periods: [] }],
    })).toBe(false);
    expect(isValidDemoState({
      ...state,
      scores: {
        ...state.scores,
        'm-quiz1:s1': { ...state.scores['m-quiz1:s1'], points: 999 },
      },
    })).toBe(false);
  });

  it('formats timestamps in the Philippine school time zone', () => {
    expect(formatDate('2026-12-31T00:30:00.000Z')).toBe('Dec 31, 2026');
  });
});
