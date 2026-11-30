import { describe, expect, it } from 'vitest';
import { createDemoState } from './demoData';
import { reducer } from './store';

describe('behavior referrals', () => {
  it('creates a reported referral with an initial audit event', () => {
    const state = createDemoState();
    const next = reducer(state, {
      type: 'addBehaviorReferral',
      referral: {
        studentId: 's2',
        classId: 'eng9-rizal',
        reportingTeacherId: 't2',
        occurredAt: '2026-11-30T01:00:00.000Z',
        category: 'Disruption',
        location: 'Room 204',
        description: 'Called out repeatedly during instructions.',
        immediateAction: 'Gave a private reminder after class.',
      },
    });

    const referral = next.behaviorReferrals[0];
    expect(referral.stage).toBe('reported');
    expect(referral.guardianContactedAt).toBeNull();
    expect(referral.events).toHaveLength(1);
    expect(referral.events[0]).toMatchObject({
      actorRole: 'teacher',
      actorId: 't2',
      fromStage: null,
      toStage: 'reported',
    });
  });

  it('moves only to the next principal stage and preserves the action history', () => {
    const state = createDemoState();
    const referral = state.behaviorReferrals[0];
    const reviewing = reducer(state, {
      type: 'advanceBehaviorReferral',
      referralId: referral.id,
      note: 'Student reflected on what happened and agreed to the next steps.',
      guardianContacted: true,
    });

    expect(reviewing.behaviorReferrals[0].stage).toBe('action_in_progress');
    expect(reviewing.behaviorReferrals[0].guardianContactedAt).not.toBeNull();
    expect(reviewing.behaviorReferrals[0].events.at(-1)).toMatchObject({
      actorRole: 'principal',
      fromStage: 'principal_review',
      toStage: 'action_in_progress',
      guardianContacted: true,
    });

    const resolved = reducer(reviewing, {
      type: 'advanceBehaviorReferral',
      referralId: referral.id,
      note: 'Follow-up was completed and the behavior has stopped.',
    });
    expect(resolved.behaviorReferrals[0].stage).toBe('resolved');
    expect(resolved.behaviorReferrals[0].events).toHaveLength(referral.events.length + 2);
  });

  it('does not advance a referral without a documented action or after closure', () => {
    let state = createDemoState();
    const id = state.behaviorReferrals[0].id;
    expect(
      reducer(state, { type: 'advanceBehaviorReferral', referralId: id, note: '   ' }),
    ).toBe(state);

    state = reducer(state, {
      type: 'advanceBehaviorReferral',
      referralId: id,
      note: 'Action started.',
    });
    state = reducer(state, {
      type: 'advanceBehaviorReferral',
      referralId: id,
      note: 'Action resolved.',
    });
    state = reducer(state, {
      type: 'advanceBehaviorReferral',
      referralId: id,
      note: 'Case closed.',
    });
    expect(state.behaviorReferrals[0].stage).toBe('closed');
    expect(
      reducer(state, {
        type: 'advanceBehaviorReferral',
        referralId: id,
        note: 'Attempt after closure.',
      }),
    ).toBe(state);
  });
});
