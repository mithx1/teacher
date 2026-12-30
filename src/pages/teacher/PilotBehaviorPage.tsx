import { useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { referralCategories } from '../../api/referrals';
import { schoolDateTimeToIso } from '../../api/schoolDate';
import { PageHeading, usePageTitle } from '../../components/common';
import { PilotReferralCase, ReferralFeedback } from '../../components/PilotReferralCase';
import { usePilotReferrals } from '../../components/usePilotReferrals';
import { fullName } from '../../data/selectors';
import { useStore } from '../../data/store';

export function PilotBehaviorPage() {
  usePageTitle('Behavior referrals');
  const { productionSession } = useStore();
  const data = usePilotReferrals(productionSession, 'teacher');
  const open = data.referrals?.filter((item) => item.stage !== 'closed') ?? [];
  const closed = data.referrals?.filter((item) => item.stage === 'closed') ?? [];
  const list = (items: typeof open) => (
    <div className="referral-list">
      {items.map((referral) => (
        <PilotReferralCase
          key={referral.id}
          referral={referral}
          viewer="teacher"
          data={data}
        />
      ))}
    </div>
  );

  return (
    <>
      <PageHeading sub="Only you and the principal can see the reports you submit.">
        Behavior / office referral
      </PageHeading>
      <p className="breadcrumb"><Link to="/teacher">My classes</Link></p>
      <p className="warning">
        Not for emergencies. If anyone is in danger, call for help first. Use synthetic data only.
      </p>
      <ReferralFeedback data={data} />
      <ReferralForm busy={data.busy} onSubmit={data.submit} />
      <section aria-labelledby="open-reports-h">
        <h2 id="open-reports-h">My open reports ({open.length})</h2>
        {!data.referrals && !data.loadError && <p role="status">Loading reports…</p>}
        {data.referrals && open.length === 0 && <p className="muted">You have no open reports.</p>}
        {list(open)}
      </section>
      {closed.length > 0 && (
        <details>
          <summary>Closed reports ({closed.length})</summary>
          <p className="muted small-text">Shows up to 50 of the most recently closed reports.</p>
          {list(closed)}
        </details>
      )}
    </>
  );
}

function ReferralForm({ busy, onSubmit }: {
  busy: boolean;
  onSubmit: ReturnType<typeof usePilotReferrals>['submit'];
}) {
  const { state } = useStore();
  const classes = state.classes.filter((item) => item.teacherId === state.activeTeacherId);
  const [classId, setClassId] = useState('');
  const [studentId, setStudentId] = useState('');
  const [occurredAt, setOccurredAt] = useState('');
  const [category, setCategory] = useState('');
  const [otherCategory, setOtherCategory] = useState('');
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');
  const [immediateAction, setImmediateAction] = useState('');
  const [sendToOffice, setSendToOffice] = useState<boolean | null>(null);
  const referralId = useRef(crypto.randomUUID());
  const selectedClass = classes.find((item) => item.id === classId);
  const students = state.students.filter(
    (item) => item.status === 'active' && selectedClass?.studentIds.includes(item.id),
  );

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!classId || !studentId || !category || !occurredAt || !description.trim() || sendToOffice === null) return;
    const saved = await onSubmit({
      referralId: referralId.current,
      classId,
      studentId,
      category,
      ...(category === 'other' ? { otherCategory: otherCategory.trim() } : {}),
      occurredAt: schoolDateTimeToIso(occurredAt),
      location: location.trim(),
      description: description.trim(),
      immediateAction: immediateAction.trim(),
      sendToOffice,
    });
    if (!saved) return;
    referralId.current = crypto.randomUUID();
    setStudentId('');
    setOccurredAt('');
    setCategory('');
    setOtherCategory('');
    setLocation('');
    setDescription('');
    setImmediateAction('');
    setSendToOffice(null);
  };

  return (
    <section className="form-card" aria-labelledby="new-referral-h">
      <h2 id="new-referral-h">New report</h2>
      <p className="muted small-text">
        Write what you saw and heard. Leave out opinions and diagnoses, and avoid naming other
        students unless it is necessary. A submitted report cannot be edited, but you can add
        information later.
      </p>
      <form onSubmit={(event) => void submit(event)}>
        <fieldset className="referral-form plain-fieldset" disabled={busy}>
          <legend className="sr-only">Report details</legend>
          <div className="field">
            <label htmlFor="referral-class">Class</label>
            <select
              id="referral-class"
              value={classId}
              required
              onChange={(event) => {
                setClassId(event.target.value);
                setStudentId('');
              }}
            >
              <option value="">Select a class</option>
              {classes.map((item) => (
                <option key={item.id} value={item.id}>{item.subject} – {item.section}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="referral-student">Student</label>
            <select
              id="referral-student"
              value={studentId}
              required
              onChange={(event) => setStudentId(event.target.value)}
            >
              <option value="">Select a student</option>
              {students.map((student) => (
                <option key={student.id} value={student.id}>{fullName(student)}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="referral-date">When it happened</label>
            <input
              id="referral-date"
              type="datetime-local"
              value={occurredAt}
              required
              onChange={(event) => setOccurredAt(event.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="referral-category">Behavior type</label>
            <select
              id="referral-category"
              value={category}
              required
              onChange={(event) => setCategory(event.target.value)}
            >
              <option value="">Select a type</option>
              {Object.entries(referralCategories).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </div>
          {category === 'other' && (
            <div className="field">
              <label htmlFor="referral-other-category">Specify behavior type (optional)</label>
              <input
                id="referral-other-category"
                value={otherCategory}
                maxLength={120}
                onChange={(event) => setOtherCategory(event.target.value)}
              />
            </div>
          )}
          <div className="field field-wide">
            <label htmlFor="referral-location">Location</label>
            <input
              id="referral-location"
              value={location}
              required
              pattern=".*\S.*"
              title="Enter a location, not just spaces."
              maxLength={120}
              onChange={(event) => setLocation(event.target.value)}
            />
          </div>
          <div className="field field-wide">
            <label htmlFor="referral-description">What happened?</label>
            <textarea
              id="referral-description"
              rows={4}
              value={description}
              required
              maxLength={4000}
              onChange={(event) => setDescription(event.target.value)}
            />
          </div>
          <div className="field field-wide">
            <label htmlFor="referral-action">Action you already took (optional)</label>
            <textarea
              id="referral-action"
              rows={2}
              value={immediateAction}
              maxLength={2000}
              onChange={(event) => setImmediateAction(event.target.value)}
            />
          </div>
          <fieldset className="field-wide plain-fieldset">
            <legend><strong>Does the student need to go to the office?</strong></legend>
            <label className="checkbox-field">
              <input
                type="radio"
                name="send-to-office"
                required
                checked={sendToOffice === true}
                onChange={() => setSendToOffice(true)}
              />
              Send to office now
            </label>
            <label className="checkbox-field">
              <input
                type="radio"
                name="send-to-office"
                checked={sendToOffice === false}
                onChange={() => setSendToOffice(false)}
              />
              Report only
            </label>
            {sendToOffice && (
              <p className="note">
                Tell the student in person too. They see a notice only if they are signed in, and it
                does not give a reason. For an urgent case, call the office or arrange an escort.
              </p>
            )}
          </fieldset>
          <button className="react-aria-Button primary field-wide" type="submit">
            {busy ? 'Saving…' : sendToOffice ? 'Submit and send to office' : 'Submit report'}
          </button>
        </fieldset>
      </form>
    </section>
  );
}
