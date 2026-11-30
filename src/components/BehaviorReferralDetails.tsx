import type { BehaviorReferral, BehaviorReferralStage } from '../data/types';
import { useStore } from '../data/store';
import { fullName } from '../data/selectors';
import { Badge } from './common';

export const referralStageLabels: Record<BehaviorReferralStage, string> = {
  reported: 'Reported',
  principal_review: 'Principal review',
  action_in_progress: 'Action in progress',
  resolved: 'Resolved',
  closed: 'Closed',
};

export function BehaviorReferralDetails({
  referral,
  children,
}: {
  referral: BehaviorReferral;
  children?: React.ReactNode;
}) {
  const { state } = useStore();
  const student = state.students.find((item) => item.id === referral.studentId);
  const teacher = state.teachers.find((item) => item.id === referral.reportingTeacherId);
  const cls = state.classes.find((item) => item.id === referral.classId);
  const tone = referral.stage === 'closed' ? 'released' : referral.stage === 'reported' ? 'warn' : 'new';

  return (
    <article className="referral-card">
      <div className="result-head">
        <div>
          <h2>{student ? fullName(student) : 'Student'}</h2>
          <p className="muted small-text">
            {cls ? `${cls.subject} – ${cls.section}` : 'Class'} · Reported by {teacher?.name ?? 'teacher'}
          </p>
        </div>
        <Badge tone={tone}>{referralStageLabels[referral.stage]}</Badge>
      </div>

      <dl className="referral-summary">
        <div>
          <dt>Offence date and time</dt>
          <dd>{new Date(referral.occurredAt).toLocaleString()}</dd>
        </div>
        <div>
          <dt>Behavior</dt>
          <dd>{referral.category}</dd>
        </div>
        <div>
          <dt>Location</dt>
          <dd>{referral.location || 'Not recorded'}</dd>
        </div>
      </dl>
      <p>
        <strong>What happened:</strong> {referral.description}
      </p>
      <p>
        <strong>Immediate teacher action:</strong> {referral.immediateAction || 'Not recorded'}
      </p>
      {referral.guardianContactedAt && (
        <p className="note">
          Parent or guardian contact recorded on{' '}
          {new Date(referral.guardianContactedAt).toLocaleString()}.
        </p>
      )}

      <details open>
        <summary>Current document and progress history ({referral.events.length})</summary>
        <ol className="referral-timeline">
          {[...referral.events].reverse().map((event) => {
            const actor =
              event.actorRole === 'principal'
                ? 'Principal'
                : state.teachers.find((item) => item.id === event.actorId)?.name ?? 'Teacher';
            return (
              <li key={event.id}>
                <strong>{referralStageLabels[event.toStage]}</strong>
                <span className="muted small-text block">
                  {new Date(event.occurredAt).toLocaleString()} · {actor}
                </span>
                <p>{event.note}</p>
                {event.guardianContacted && <Badge tone="released">Guardian contact recorded</Badge>}
              </li>
            );
          })}
        </ol>
      </details>
      {children}
    </article>
  );
}
