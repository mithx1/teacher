import { Link, useParams } from 'react-router';
import { PageHeading, usePageTitle } from '../../components/common';
import { PilotStudentDetails } from '../../components/PilotStudentDetails';
import { classStudents, fullName, getTeacherClass, teacherPeriodGrade } from '../../data/selectors';
import { useStore } from '../../data/store';
import { NotFound } from '../NotFound';

export function StudentProfilePage() {
  const { classId = '', studentId = '' } = useParams();
  const { state, productionMode, databaseStatus, productionSession } = useStore();
  const cls = getTeacherClass(state, classId);
  const student = cls ? classStudents(state, cls).find((item) => item.id === studentId) : undefined;
  usePageTitle(student ? `${fullName(student)} · Student profile` : 'Student profile');
  if (productionMode && databaseStatus === 'loading') return <p role="status">Loading student profile…</p>;
  if (productionMode && databaseStatus === 'choose') return <p>Choose a workspace to view this student profile.</p>;
  if (productionMode && databaseStatus === 'error') return <p role="alert">Workspace data could not be loaded.</p>;
  if (!cls || !student) return <NotFound />;

  return (
    <>
      <p className="breadcrumb">
        <Link to={`/teacher/classes/${cls.id}`}>← {cls.subject} – {cls.section}</Link>
      </p>
      <PageHeading sub={`${cls.subject} – ${cls.section} · ${cls.schoolYear}`}>
        {fullName(student)}
      </PageHeading>
      <dl>
        <dt>Email</dt>
        <dd>{student.email}</dd>
        <dt>Account</dt>
        <dd>{productionMode ? 'Roster only' : student.status === 'active' ? 'Active' : 'Invite sent'}</dd>
      </dl>
      {productionMode && productionSession && (
        <PilotStudentDetails key={`${cls.id}:${student.id}`} session={productionSession} studentId={student.id} classId={cls.id} editable={false} />
      )}
      <section aria-labelledby="student-grades-h">
        <h2 id="student-grades-h">Grades so far</h2>
        <p className="muted small-text">Includes draft scores. Students only see released ones.</p>
        <div className="table-scroll" role="region" aria-labelledby="student-grades-h" tabIndex={0}>
          <table>
            <thead>
              <tr><th scope="col">Grading period</th><th scope="col">Grade so far</th><th scope="col">Descriptor</th></tr>
            </thead>
            <tbody>
              {cls.periods.map((period) => {
                const grade = teacherPeriodGrade(state, cls, period.id, student.id);
                return (
                  <tr key={period.id}>
                    <th scope="row">{period.name}</th>
                    <td>{grade.grade ?? '–'}</td>
                    <td>{grade.descriptor ?? '–'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
