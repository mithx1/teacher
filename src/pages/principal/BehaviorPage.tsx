import { useState } from 'react';
import { Button } from 'react-aria-components';
import {
  BehaviorReferralDetails,
  referralStageLabels,
} from '../../components/BehaviorReferralDetails';
import { Badge, PageHeading, Status, usePageTitle } from '../../components/common';
import { useStore } from '../../data/store';
import type { BehaviorReferralStage } from '../../data/types';

const nextStageLabels: Record<Exclude<BehaviorReferralStage, 'closed'>, string> = {
  reported: 'Start principal review',
  principal_review: 'Record action and start follow-up',
  action_in_progress: 'Mark resolved',
  resolved: 'Close referral',
};

export function PrincipalBehaviorPage() {
  usePageTitle('Principal referrals');
  const { state, dispatch } = useStore();
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [guardianContact, setGuardianContact] = useState<Record<string, boolean>>({});
  const [status, setStatus] = useState('');
  const active = state.behaviorReferrals.filter((item) => item.stage !== 'closed');

  return (
    <>
      <PageHeading sub="One school-wide principal queue for the prototype">
        Behavior referrals
      </PageHeading>
      <div className="principal-summary">
        <Badge tone="warn">
          {state.behaviorReferrals.filter((item) => item.stage === 'reported').length} new
        </Badge>
        <p className="muted">
          Review the report, speak with the student, document the action, and move the case to the next stage.
          Teachers who submitted each report can see the progress.
        </p>
      </div>
      <Status message={status} />

      {state.behaviorReferrals.length === 0 ? (
        <p className="note">No referrals have been submitted yet.</p>
      ) : (
        <div className="referral-list">
          {state.behaviorReferrals.map((referral) => (
            <BehaviorReferralDetails key={referral.id} referral={referral}>
              {referral.stage !== 'closed' && (
                <div className="principal-action">
                  <h3>Principal action</h3>
                  <label className="field" htmlFor={`note-${referral.id}`}>
                    <span>
                      Document the conversation or action
                    </span>
                    <textarea
                      id={`note-${referral.id}`}
                      rows={3}
                      value={notes[referral.id] ?? ''}
                      onChange={(event) =>
                        setNotes((current) => ({ ...current, [referral.id]: event.target.value }))
                      }
                      required
                      placeholder="Record facts, the student's account, decision, and follow-up."
                    />
                  </label>
                  {referral.stage === 'principal_review' && (
                    <label className="checkbox-field">
                      <input
                        type="checkbox"
                        checked={guardianContact[referral.id] ?? false}
                        onChange={(event) =>
                          setGuardianContact((current) => ({
                            ...current,
                            [referral.id]: event.target.checked,
                          }))
                        }
                      />
                      <span>
                        Parent or guardian has been contacted
                        <small className="muted block">
                          This records contact only; no message is sent by the prototype.
                        </small>
                      </span>
                    </label>
                  )}
                  <Button
                    className="react-aria-Button primary"
                    isDisabled={!notes[referral.id]?.trim()}
                    onPress={() => {
                      const note = notes[referral.id]?.trim() ?? '';
                      if (!note) return;
                      dispatch({
                        type: 'advanceBehaviorReferral',
                        referralId: referral.id,
                        note,
                        guardianContacted: guardianContact[referral.id],
                      });
                      setNotes((current) => ({ ...current, [referral.id]: '' }));
                      setStatus(
                        `${referralStageLabels[referral.stage]} updated. The reporting teacher can now see the progress.`,
                      );
                    }}
                  >
                    {nextStageLabels[referral.stage as Exclude<BehaviorReferralStage, 'closed'>]}
                  </Button>
                </div>
              )}
            </BehaviorReferralDetails>
          ))}
        </div>
      )}
      {active.length === 0 && state.behaviorReferrals.length > 0 && (
        <p className="note">All referrals are closed. Their history remains available above.</p>
      )}
    </>
  );
}
