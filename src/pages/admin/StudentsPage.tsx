import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { errorMessage } from '../../api/http';
import { enrollPilotStudent, importPilotStudents, listPilotStudents, type PilotStudentSummary } from '../../api/pilotStudents';
import { loadSchoolAttendanceClasses, type SchoolAttendanceClass } from '../../api/production';
import { PageHeading, usePageTitle } from '../../components/common';
import { parseRoster, validateRoster } from '../../data/rosterImport';
import { useStore } from '../../data/store';
import { NotFound } from '../NotFound';

export function SchoolAdminStudentsPage() {
  const { productionMode, productionSession, schoolAdmin } = useStore();
  const [students, setStudents] = useState<PilotStudentSummary[]>([]);
  const [classes, setClasses] = useState<SchoolAttendanceClass[]>([]);
  const [classId, setClassId] = useState('');
  const [filter, setFilter] = useState('');
  const [studentId, setStudentId] = useState('');
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  usePageTitle('School students');

  useEffect(() => {
    let active = true;
    if (!productionMode || !productionSession || !schoolAdmin) return () => { active = false; };
    setLoading(true);
    setError('');
    void Promise.all([listPilotStudents(productionSession), loadSchoolAttendanceClasses(productionSession)])
      .then(([nextStudents, nextClasses]) => {
        if (!active) return;
        setStudents(nextStudents);
        setClasses(nextClasses);
        setClassId((current) => current || nextClasses[0]?.id || '');
        setLoaded(true);
      })
      .catch((caught: unknown) => { if (active) setError(errorMessage(caught)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [productionMode, productionSession, schoolAdmin]);

  if (!productionMode || !schoolAdmin || !productionSession) return <NotFound />;
  const session = productionSession;
  const rows = validateRoster(parseRoster(text, []), students.map((student) => student.email), true);
  const displayed = filter ? students.filter((student) => student.classIds.includes(filter)) : students;

  async function perform(operation: () => Promise<unknown>, message: string) {
    setBusy(true);
    setError('');
    setStatus('');
    let saved = false;
    try {
      await operation();
      saved = true;
      const next = await listPilotStudents(session);
      setStudents(next);
      setStatus(message);
      return true;
    } catch (caught) {
      setError(saved ? `The change was saved, but the list could not be refreshed. ${errorMessage(caught)}` : errorMessage(caught));
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeading sub="Synthetic student data only.">School students</PageHeading>
      {loading && <p role="status">Loading students…</p>}
      {error && <p role="alert" className="error-text">{error}</p>}
      {status && <p role="status">{status}</p>}
      {!loading && loaded && (
        <>
          <label className="field">
            Filter by class
            <select value={filter} onChange={(event) => setFilter(event.target.value)}>
              <option value="">All school students</option>
              {classes.map((item) => <option key={item.id} value={item.id}>{item.subject} – {item.section} · {item.teacherName}</option>)}
            </select>
          </label>
          <div className="table-scroll" role="region" aria-label="School students" tabIndex={0}>
            <table>
              <thead><tr><th scope="col">Student</th><th scope="col">Email</th><th scope="col">Profile</th></tr></thead>
              <tbody>
                {displayed.map((student) => (
                  <tr key={student.id}>
                    <th scope="row"><Link to={`/admin/students/${student.id}`}>{student.lastName}, {student.firstName} {student.middleName}</Link></th>
                    <td>{student.email}</td>
                    <td>{student.complete ? 'Complete' : 'Incomplete'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {displayed.length === 0 && <p>No students found.</p>}
          <section aria-labelledby="student-enrollment">
            <h2 id="student-enrollment">Add students to a class</h2>
            <label className="field">Class
              <select value={classId} onChange={(event) => setClassId(event.target.value)}>
                <option value="">Choose a class</option>
                {classes.map((item) => <option key={item.id} value={item.id}>{item.subject} – {item.section} · {item.teacherName}</option>)}
              </select>
            </label>
            <form onSubmit={(event) => {
              event.preventDefault();
              if (classId && studentId) void perform(() => enrollPilotStudent(session, classId, studentId), 'Student added to the class.');
            }}>
              <label className="field">Existing student
                <select value={studentId} onChange={(event) => setStudentId(event.target.value)}>
                  <option value="">Choose an existing student</option>
                  {students.map((student) => <option key={student.id} value={student.id}>{student.lastName}, {student.firstName} · {student.email}</option>)}
                </select>
              </label>
              <button type="submit" className="react-aria-Button" disabled={busy || !classId || !studentId}>Add existing student</button>
            </form>
            <h3>Import new students</h3>
            <p>Paste first name, optional middle name, last name and test email as CSV or spreadsheet rows. Existing students must be selected above.</p>
            <form onSubmit={(event) => {
              event.preventDefault();
              if (!classId || rows.length === 0 || rows.some((row) => row.errors.length)) return;
              void perform(
                () => importPilotStudents(session, classId, rows.map(({ firstName, middleName, lastName, email }) => ({ firstName, middleName, lastName, email }))),
                'Students imported. Complete their profiles before saving details.',
              ).then((saved) => { if (saved) setText(''); });
            }}>
              <label className="field">New student rows
                <textarea rows={5} value={text} onChange={(event) => setText(event.target.value)} />
              </label>
              {rows.filter((row) => row.errors.length).map((row) => (
                <p className="error-text" key={row.line}>Row {row.line}: {row.errors.join('; ')}</p>
              ))}
              <button type="submit" className="react-aria-Button primary" disabled={busy || !classId || rows.length === 0 || rows.some((row) => row.errors.length)}>Import students</button>
            </form>
          </section>
        </>
      )}
    </>
  );
}
