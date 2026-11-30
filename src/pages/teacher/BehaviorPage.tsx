import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { BehaviorReferralDetails } from '../../components/BehaviorReferralDetails';
import { PageHeading, Status, usePageTitle } from '../../components/common';
import { fullName } from '../../data/selectors';
import { useStore } from '../../data/store';

const categories = [
  'Disruption',
  'Defiance or non-compliance',
  'Bullying or harassment',
  'Fighting or physical aggression',
  'Damage to property',
  'Safety concern',
  'Repeated rule-breaking',
  'Other',
];

export function TeacherBehaviorPage() {
  usePageTitle('Behavior referrals');
  const { state, dispatch } = useStore();
  const teacherId = state.activeTeacherId;
  const teacherClasses = state.classes.filter((item) => item.teacherId === teacherId);
  const [classId, setClassId] = useState(teacherClasses[0]?.id ?? '');
  const [studentId, setStudentId] = useState(
    state.classes.find((item) => item.id === teacherClasses[0]?.id)?.studentIds[0] ?? '',
  );
  const [reportingTeacherId, setReportingTeacherId] = useState(teacherId);
  const [occurredAt, setOccurredAt] = useState('2026-11-30T13:30');
  const [category, setCategory] = useState(categories[0]);
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');
  const [immediateAction, setImmediateAction] = useState('');
  const [status, setStatus] = useState('');
  const selectedClass = state.classes.find((item) => item.id === classId);
  const students = useMemo(
    () => state.students.filter((item) => selectedClass?.studentIds.includes(item.id)),
    [selectedClass, state.students],
  );
  const referrals = state.behaviorReferrals.filter((item) => item.reportingTeacherId === teacherId);

  useEffect(() => {
    const firstClass = state.classes.find((item) => item.teacherId === teacherId);
    setReportingTeacherId(teacherId);
    setClassId(firstClass?.id ?? '');
    setStudentId(firstClass?.studentIds[0] ?? '');
    setLocation(firstClass?.room ?? '');
  }, [teacherId, state.classes]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!classId || !studentId || !reportingTeacherId || !occurredAt || !description.trim()) return;
    dispatch({
      type: 'addBehaviorReferral',
      referral: {
        classId,
        studentId,
        reportingTeacherId,
        occurredAt: new Date(occurredAt).toISOString(),
        category,
        location: location.trim(),
        description: description.trim(),
        immediateAction: immediateAction.trim(),
      },
    });
    setDescription('');
    setImmediateAction('');
    setStatus('Referral submitted. The principal can now review it, and progress will appear here.');
  };

  return (
    <>
      <PageHeading sub="Only referrals you created are shown here.">
        Behavior / office referral
      </PageHeading>
      <p className="breadcrumb">
        <Link to="/teacher">My classes</Link>
      </p>
      <Status message={status} />

      <section className="form-card" aria-labelledby="new-referral-h">
        <h2 id="new-referral-h">Add a report</h2>
        <p className="muted small-text">
          Record factual, observable behavior. Do not include diagnoses or unrelated personal information.
        </p>
        <form onSubmit={submit} className="referral-form">
          <div className="field">
            <label htmlFor="referral-class">Class</label>
            <select
              id="referral-class"
              value={classId}
              onChange={(event) => {
                const nextClass = state.classes.find((item) => item.id === event.target.value);
                setClassId(event.target.value);
                setStudentId(nextClass?.studentIds[0] ?? '');
                setLocation(nextClass?.room ?? '');
              }}
              required
            >
              <option value="" disabled>Select a class</option>
              {teacherClasses.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.subject} – {item.section}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="referral-student">Student</label>
            <select
              id="referral-student"
              value={studentId}
              onChange={(event) => setStudentId(event.target.value)}
              required
            >
              <option value="" disabled>Select a student</option>
              {students.map((student) => (
                <option key={student.id} value={student.id}>
                  {fullName(student)}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="referral-teacher">Reporting teacher</label>
            <select
              id="referral-teacher"
              value={reportingTeacherId}
              onChange={(event) =>
                dispatch({ type: 'setActiveTeacher', teacherId: event.target.value })
              }
              required
            >
              {state.teachers.map((teacher) => (
                <option key={teacher.id} value={teacher.id}>
                  {teacher.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="referral-date">Date and time of offence</label>
            <input
              id="referral-date"
              type="datetime-local"
              value={occurredAt}
              onChange={(event) => setOccurredAt(event.target.value)}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="referral-category">Behavior type</label>
            <select
              id="referral-category"
              value={category}
              onChange={(event) => setCategory(event.target.value)}
              required
            >
              {categories.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="referral-location">Location</label>
            <input
              id="referral-location"
              value={location}
              onChange={(event) => setLocation(event.target.value)}
              placeholder="e.g. Room 204 or school canteen"
            />
          </div>
          <div className="field field-wide">
            <label htmlFor="referral-description">What happened?</label>
            <textarea
              id="referral-description"
              rows={4}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              required
              placeholder="Describe the observable behavior and relevant context."
            />
          </div>
          <div className="field field-wide">
            <label htmlFor="referral-action">Immediate action taken by teacher</label>
            <textarea
              id="referral-action"
              rows={3}
              value={immediateAction}
              onChange={(event) => setImmediateAction(event.target.value)}
              placeholder="What did you do or say immediately after the incident?"
            />
          </div>
          <button className="react-aria-Button primary field-wide" type="submit">
            Submit to principal
          </button>
        </form>
      </section>

      <section aria-labelledby="my-referrals-h">
        <h2 id="my-referrals-h">My reports ({referrals.length})</h2>
        {referrals.length === 0 ? (
          <p className="note">You have not submitted any behavior referrals in this demo.</p>
        ) : (
          <div className="referral-list">
            {referrals.map((referral) => (
              <BehaviorReferralDetails key={referral.id} referral={referral} />
            ))}
          </div>
        )}
      </section>
    </>
  );
}
