import { describe, expect, it } from 'vitest';
import { createDemoState } from './demoData';
import { studentClassView } from './selectors';
import { isValidDemoState, persistDemoState, reducer } from './store';

describe('demo store', () => {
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
});
