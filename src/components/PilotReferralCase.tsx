import { useState, type FormEvent } from 'react';
import {
  isStudentOut,
  referralCategories,
  type PilotReferral,
  type ReferralAction,
} from '../api/referrals';
import { formatSchoolDateTime } from '../api/schoolDate';
import { Badge, Status } from './common';
import type { usePilotReferrals } from './usePilotReferrals';

type Viewer = 'teacher' | 'principal';
type ReferralData = ReturnType<typeof usePilotReferrals>;

const stageLabels: Record<PilotReferral['stage'], string> = {
  submitted: 'Submitted',
  in_review: 'In review',
  follow_up: 'Follow-up',
  closed: 'Closed',
};
const visitLabels: Record<NonNullable<PilotReferral['visit']>, string> = {
  sent: 'On the way to the office',
  arrived: 'In the office',
  returned: 'Returned from the office',
  cancelled: 'Office visit cancelled',
};
const eventLabels: Record<PilotReferral['events'][number]['action'], string> = {
  submitted: 'Report submitted',
  start_review: 'Review started',
  follow_up: 'Follow-up planned',
  close: 'Case closed',
  private_note: 'Private note (principal only)',
  ask_question: 'Question from the principal',
  add_information: 'Information from the teacher',
  mark_arrived: 'Student arrived at the office',
  mark_returned: 'Student returned',
  cancel_visit: 'Office visit cancelled',
};

interface NoteOption {
  action: ReferralAction;
  option: string;
  label: string;
  audience: string;
  submit: string;
}
const teacherSees = 'The reporting teacher will see this.';
const principalNotes: Record<string, NoteOption> = {
  ask_question: {
    action: 'ask_question', option: 'Ask the teacher a question', label: 'Question', audience: teacherSees, submit: 'Send question',
  },
  private_note: {
    action: 'private_note', option: 'Add a private note', label: 'Private note', audience: 'Only the principal can see this.', submit: 'Save private note',
  },
  follow_up: {
    action: 'follow_up', option: 'Plan a follow-up', label: 'What happens next', audience: teacherSees, submit: 'Save follow-up',
  },
  close: {
    action: 'close', option: 'Close the case', label: 'Outcome for the teacher', audience: `${teacherSees} A closed case cannot be reopened.`, submit: 'Close case',
  },
};

function noteOptions(referral: PilotReferral, viewer: Viewer): NoteOption[] {
  if (referral.stage === 'closed') return [];
  if (viewer === 'teacher') {
    return [{
      action: 'add_information',
      option: '',
      label: referral.waitingForTeacher ? 'Answer the principal’s question' : 'Add information',
      audience: 'The principal will see this. It is added to the report and cannot be edited.',
      submit: referral.waitingForTeacher ? 'Send answer' : 'Add information',
    }];
  }
  return [
    principalNotes.ask_question,
    principalNotes.private_note,
    ...(referral.stage === 'in_review' ? [principalNotes.follow_up] : []),
    ...(referral.stage !== 'submitted' && !isStudentOut(referral) ? [principalNotes.close] : []),
  ];
}

interface CaseProps {
  referral: PilotReferral;
  viewer: Viewer;
  data: ReferralData;
}

export function PilotReferralCase({ referral, viewer, data }: CaseProps) {
  const { busy, act, openCases } = data;
  const [open, setOpen] = useState(
    () => openCases.current.has(referral.id) || (viewer === 'teacher' && referral.waitingForTeacher),
  );
  const headingId = `referral-${referral.id}`;
  const outcome = referral.events.find((event) => event.action === 'close')?.note;
  const quickAction = (action: ReferralAction, label: string) => (
    <button
      type="button"
      className="react-aria-Button"
      disabled={busy}
      aria-label={`${label}: ${referral.studentName}`}
      onClick={() => void act(referral, action)}
    >
      {label}
    </button>
  );

  return (
    <article className="referral-card" aria-labelledby={headingId}>
      <h3 id={headingId}>{referral.studentName}</h3>
      <p className="muted small-text">
        {referral.subject} – {referral.section}
        {viewer === 'principal' && ` · Reported by ${referral.teacherName}`}
        {' · '}{formatSchoolDateTime(referral.events[0].occurredAt)}
      </p>
      <div className="badges">
        <Badge tone={referral.stage === 'closed' ? 'released' : 'draft'}>{stageLabels[referral.stage]}</Badge>
        {referral.visit && (
          <Badge tone={isStudentOut(referral) ? 'warn' : 'draft'}>{visitLabels[referral.visit]}</Badge>
        )}
        {referral.waitingForTeacher && (
          <Badge tone="updated">{viewer === 'teacher' ? 'Waiting for your answer' : 'Waiting for teacher'}</Badge>
        )}
      </div>
      {referral.visit === 'sent' && referral.sentAt && (
        <p>Sent {formatSchoolDateTime(referral.sentAt)}. Arrival is not confirmed yet.</p>
      )}
      {outcome && <p><strong>Outcome:</strong> <span className="referral-text">{outcome}</span></p>}
      {referral.stage !== 'closed' && (
        <div className="referral-actions">
          {viewer === 'principal' && referral.visit === 'sent' && quickAction('mark_arrived', 'Mark arrived')}
          {referral.visit === 'arrived' && quickAction('mark_returned', 'Mark returned')}
          {viewer === 'principal' && referral.stage === 'submitted' && quickAction('start_review', 'Start review')}
          {referral.visit === 'sent' && quickAction('cancel_visit', 'Cancel visit')}
        </div>
      )}
      <details
        open={open}
        onToggle={(event) => {
          const next = event.currentTarget.open;
          setOpen(next);
          if (next) openCases.current.add(referral.id);
          else openCases.current.delete(referral.id);
        }}
      >
        <summary>Report and history<span className="sr-only"> for {referral.studentName}</span></summary>
        <dl className="referral-summary">
          <div><dt>Behavior type</dt><dd>{referralCategories[referral.category] ?? referral.category}{referral.category === 'other' && referral.otherCategory ? `: ${referral.otherCategory}` : ''}</dd></div>
          <div><dt>When it happened</dt><dd>{formatSchoolDateTime(referral.occurredAt)}</dd></div>
          {referral.location && <div><dt>Location</dt><dd>{referral.location}</dd></div>}
        </dl>
        <h4>What happened</h4>
        <p className="referral-text">{referral.description}</p>
        {referral.immediateAction && (
          <>
            <h4>Action already taken</h4>
            <p className="referral-text">{referral.immediateAction}</p>
          </>
        )}
        <h4>History</h4>
        <ol className="referral-timeline">
          {referral.events.map((event) => (
            <li key={event.id}>
              <strong>{eventLabels[event.action]}</strong>
              <p className="muted small-text">{event.actorName} · {formatSchoolDateTime(event.occurredAt)}</p>
              {event.note && <p className="referral-text">{event.note}</p>}
            </li>
          ))}
        </ol>
        <NoteForm referral={referral} viewer={viewer} data={data} />
      </details>
    </article>
  );
}

function NoteForm({ referral, viewer, data: { busy, act, drafts } }: CaseProps) {
  const [{ action, note }, setValues] = useState(
    () => drafts.current.get(referral.id) ?? { action: '' as const, note: '' },
  );
  const update = (next: { action: ReferralAction | ''; note: string }) => {
    if (next.note) drafts.current.set(referral.id, next);
    else drafts.current.delete(referral.id);
    setValues(next);
  };
  const options = noteOptions(referral, viewer);
  const selected = viewer === 'teacher'
    ? options[0]
    : options.find((option) => option.action === action);
  if (options.length === 0) return null;
  const id = `note-${referral.id}`;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!selected || !note.trim()) return;
    if (await act(referral, selected.action, note.trim())) update({ action: '', note: '' });
  };

  return (
    <form className="principal-action" onSubmit={(event) => void submit(event)}>
      {viewer === 'principal' && (
        <div className="field">
          <label htmlFor={`${id}-action`}>Next step</label>
          <select
            id={`${id}-action`}
            value={selected?.action ?? ''}
            disabled={busy}
            onChange={(event) => update({ action: event.target.value as ReferralAction | '', note })}
          >
            <option value="">Choose a step</option>
            {options.map((option) => (
              <option key={option.action} value={option.action}>{option.option}</option>
            ))}
          </select>
          {isStudentOut(referral) && (
            <p className="muted small-text">
              The case can be closed after the student returns or the visit is cancelled.
            </p>
          )}
        </div>
      )}
      {selected && (
        <>
          <div className="field">
            <label htmlFor={id}>{selected.label}</label>
            <textarea
              id={id}
              rows={3}
              maxLength={2000}
              required
              value={note}
              disabled={busy}
              aria-describedby={`${id}-audience`}
              onChange={(event) => update({ action, note: event.target.value })}
            />
            <p id={`${id}-audience`} className="muted small-text">{selected.audience}</p>
          </div>
          <button className="react-aria-Button primary" type="submit" disabled={busy}>
            {busy ? 'Saving…' : selected.submit}
          </button>
        </>
      )}
    </form>
  );
}

export function ReferralFeedback({ data }: { data: ReferralData }) {
  return (
    <>
      <div className="referral-feedback">
        <Status message={data.status} />
        {data.actionError && <p className="error-text" role="alert">{data.actionError}</p>}
      </div>
      {data.loadError && (
        <p className="error-text" role="alert">
          {data.referrals ? 'Could not refresh. The cases below may be out of date. ' : ''}{data.loadError}
        </p>
      )}
      <div className="referral-refresh">
        <p className="muted small-text">
          {data.updatedAt ? `Last updated ${formatSchoolDateTime(data.updatedAt)}` : 'Not loaded yet'}
        </p>
        <button
          type="button"
          className="react-aria-Button small"
          disabled={data.busy}
          onClick={() => void data.refresh()}
        >
          Refresh
        </button>
      </div>
    </>
  );
}
