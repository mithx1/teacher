import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import type { AuthSession } from '../../api/auth';
import { loadStudentOfficeNotice } from '../../api/production';
import { Badge, PageHeading, usePageTitle } from '../../components/common';
import { currentPeriodId, studentClasses, studentClassView } from '../../data/selectors';
import { useStore } from '../../data/store';

export function StudentHome() {
  usePageTitle('My grades');
  const { state, productionMode, productionSession } = useStore();
  const student = state.students.find((s) => s.id === state.viewAsStudentId);
  if (!student) return <PageHeading>Choose a student</PageHeading>;
  const classes = studentClasses(state, student.id);

  return (
    <>
      <PageHeading sub="Your released grades and feedback">Hi, {student.firstName}!</PageHeading>
      {productionSession && <OfficeNotice session={productionSession} />}
      {!productionMode && (
        <p>
          <Link to="/student/attendance" className="react-aria-Button">
            View my attendance
          </Link>
        </p>
      )}
      {classes.length === 0 && <p>You're not in any classes yet.</p>}
      <ul className="cards">
        {classes.map((cls) => {
          const periodId = currentPeriodId(state, cls);
          const view = studentClassView(state, student.id, cls, periodId);
          const period = cls.periods.find((p) => p.id === periodId)?.name;
          return (
            <li key={cls.id} className="card">
              <h2>
                <Link to={`/student/classes/${cls.id}`}>
                  {cls.subject} – {cls.section}
                </Link>
              </h2>
              {view.breakdown.grade === null ? (
                <p>
                  {view.releasedCount === 0
                    ? 'No grades released yet.'
                    : 'Released assignments have not been scored yet.'}
                </p>
              ) : (
                <p className="grade-line">
                  {period} so far: <strong className="grade-inline">{view.breakdown.grade}</strong>{' '}
                  <span className="muted">({view.breakdown.descriptor})</span>
                </p>
              )}
              <p className="muted small-text">
                Based on {view.breakdown.countedAssessments} scored assignments out of {view.totalCount} created
              </p>
              {view.newCount > 0 && <Badge tone="new">{view.newCount} new</Badge>}
            </li>
          );
        })}
      </ul>
    </>
  );
}

export function OfficeNotice({ session }: { session: AuthSession }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    let active = true;
    const load = () => {
      if (document.visibilityState === 'hidden') return;
      // The teacher also tells the student in person, so a failed check stays quiet.
      void loadStudentOfficeNotice(session)
        .then((notice) => { if (active) setVisible(notice.goToOffice); })
        .catch(() => undefined);
    };
    load();
    window.addEventListener('focus', load);
    document.addEventListener('visibilitychange', load);
    return () => {
      active = false;
      window.removeEventListener('focus', load);
      document.removeEventListener('visibilitychange', load);
    };
  }, [session]);

  return (
    <div role="status">
      {visible && <p className="note"><strong>Please go to the principal’s office now.</strong></p>}
    </div>
  );
}
