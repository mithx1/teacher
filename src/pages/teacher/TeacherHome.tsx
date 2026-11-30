import { Link } from 'react-router';
import { Badge, PageHeading, usePageTitle } from '../../components/common';
import { useStore } from '../../data/store';
import { getTemplate } from '../../grading/templates';

export function TeacherHome() {
  usePageTitle('My classes');
  const { state } = useStore();
  const classes = state.classes.filter((cls) => cls.teacherId === state.activeTeacherId);
  return (
    <>
      <PageHeading sub="School year 2026–2027">My classes</PageHeading>
      <section className="referral-shortcut" aria-labelledby="referrals-h">
        <div>
          <h2 id="referrals-h">Behavior and office referrals</h2>
          <p className="muted">
            Submit a report to the principal and follow only the cases you created.
          </p>
        </div>
        <Link to="/teacher/behavior" className="react-aria-Button primary">
          View or add referral
        </Link>
      </section>
      <ul className="cards">
        {classes.map((c) => {
          const drafts = state.assessments.filter((a) => a.classId === c.id && !a.releasedAt).length;
          return (
            <li key={c.id} className="card">
              <h2>
                <Link to={`/teacher/classes/${c.id}`}>
                  {c.subject} – {c.section}
                </Link>
              </h2>
              <p className="muted">
                {c.studentIds.length} students · {getTemplate(c.schemeId).name}
              </p>
              <p>
                {c.autoRelease ? 'Scores are released automatically' : 'You release scores per assessment'}
              </p>
              {c.schedules.length > 0 && (
                <p className="muted small-text">
                  {c.schedules.map((schedule) => {
                    const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][schedule.weekday];
                    return `${day} ${schedule.startTime} · ${c.room}`;
                  }).join(', ')}
                </p>
              )}
              <Link to={`/teacher/classes/${c.id}/attendance`} className="react-aria-Button">
                Take attendance
              </Link>
              {drafts > 0 && (
                <p>
                  <Badge tone="warn">
                    {drafts} unreleased {drafts === 1 ? 'assessment' : 'assessments'}
                  </Badge>
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
