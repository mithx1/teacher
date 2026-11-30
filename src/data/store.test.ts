import { describe, expect, it } from 'vitest';
import { createDemoState } from './demoData';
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

  it('rejects malformed persisted demo state', () => {
    expect(isValidDemoState({ version: 3 })).toBe(false);
    expect(isValidDemoState({ ...createDemoState(), classes: null })).toBe(false);
    expect(isValidDemoState({
      ...createDemoState(),
      classes: [{ ...createDemoState().classes[0], schemeId: 'unknown' }],
    })).toBe(false);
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
