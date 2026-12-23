import { useEffect, useState } from 'react';
import {
  clearPilotAttendance,
  loadPilotAttendance,
  loadSchoolAttendanceClasses,
  markPilotAttendance,
  type PilotAttendance,
  type PilotAttendanceStatus,
  type SchoolAttendanceClass,
} from '../../api/production';
import { schoolLocalDate } from '../../api/schoolDate';
import { PageHeading, Status, usePageTitle } from '../../components/common';
import { useStore } from '../../data/store';
import { errorMessage } from '../../api/http';
import { NotFound } from '../NotFound';

const statuses = ['present', 'tardy', 'absent', 'excused'] as const;
const labels: Record<PilotAttendanceStatus, string> = {
  present: 'Present',
  tardy: 'Tardy',
  absent: 'Absent',
  excused: 'Excused',
};

export function SchoolAdminAttendancePage() {
  const { productionMode, productionSession, schoolAdmin } = useStore();
  const activeSession = productionSession;
  const [classes, setClasses] = useState<SchoolAttendanceClass[]>([]);
  const [classId, setClassId] = useState('');
  const [date, setDate] = useState(schoolLocalDate);
  const [data, setData] = useState<PilotAttendance | null>(null);
  const [loadingClasses, setLoadingClasses] = useState(true);
  const [loadingAttendance, setLoadingAttendance] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [selectedId, setSelectedId] = useState('');
  usePageTitle('School admin attendance');

  useEffect(() => {
    let active = true;
    if (!productionMode || !productionSession || !schoolAdmin) {
      setLoadingClasses(false);
      return () => { active = false; };
    }
    setLoadingClasses(true);
    setError('');
    void loadSchoolAttendanceClasses(productionSession).then((result) => {
      if (!active) return;
      setClasses(result);
      setClassId((current) => current || result[0]?.id || '');
    }).catch((caught: unknown) => {
      if (active) setError(errorMessage(caught));
    }).finally(() => {
      if (active) setLoadingClasses(false);
    });
    return () => { active = false; };
  }, [productionMode, productionSession, schoolAdmin]);

  useEffect(() => {
    let active = true;
    if (!productionSession || !classId || !date || !schoolAdmin) {
      setData(null);
      setLoadingAttendance(false);
      return () => { active = false; };
    }
    setLoadingAttendance(true);
    setError('');
    void loadPilotAttendance(productionSession, classId, date).then((result) => {
      if (active) setData(result);
    }).catch((caught: unknown) => {
      if (active) {
        setData(null);
        setError(errorMessage(caught));
      }
    }).finally(() => {
      if (active) setLoadingAttendance(false);
    });
    return () => { active = false; };
  }, [productionSession, classId, date, schoolAdmin]);

  if (!productionMode || !schoolAdmin) return <NotFound />;
  const selectedClass = classes.find((item) => item.id === classId);
  const matching = data?.schedules.filter(
    (item) => item.weekday === new Date(`${date}T12:00:00`).getDay(),
  ) ?? [];
  const selected = matching.find((item) => item.id === selectedId) ?? matching[0];
  const inTerm = Boolean(selectedClass && date >= selectedClass.termStart && date <= selectedClass.termEnd);
  const counts: Record<PilotAttendanceStatus | 'not-marked', number> = {
    present: 0,
    tardy: 0,
    absent: 0,
    excused: 0,
    'not-marked': 0,
  };
  data?.students.forEach((student) => {
    const record = data.records.find((item) => item.scheduleId === selected?.id && item.studentId === student.id);
    counts[record?.status ?? 'not-marked'] += 1;
  });

  const perform = async (operation: () => Promise<unknown>, success: string) => {
    if (!productionSession || !selectedClass || busy) return;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await operation();
      try {
        setData(await loadPilotAttendance(productionSession, selectedClass.id, date));
        setStatus(success);
      } catch {
        setData(null);
        setError('The change was saved, but attendance could not be reloaded. Refresh the page to check it.');
      }
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeading sub="Synthetic data only · one pilot school">
        School admin · Attendance
      </PageHeading>
      <p className="note">You can amend attendance for any scheduled date within the class term.</p>
      <Status message={status} />
      {error && <p className="error-text" role="alert">{error}</p>}
      {loadingClasses ? <p role="status">Loading school classes…</p> : classes.length === 0 ? (
        <p>No classes are available for this school.</p>
      ) : (
        <>
          <div className="attendance-toolbar">
            <label className="field-inline">Class
              <select value={classId} onChange={(event) => {
                setClassId(event.target.value);
                setSelectedId('');
              }} disabled={busy}>
                {classes.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.subject} – {item.section} · {item.teacherName}
                  </option>
                ))}
              </select>
            </label>
            <label className="field-inline">School date
              <input
                type="date"
                required
                min={selectedClass?.termStart}
                max={selectedClass?.termEnd}
                value={date}
                onChange={(event) => setDate(event.target.value)}
                disabled={busy}
              />
            </label>
            {selected && <p className="muted">{selected.startTime}–{selected.endTime} · {data?.room || 'Room not set'}</p>}
          </div>
          {loadingAttendance && <p role="status">Loading attendance…</p>}
          {!loadingAttendance && data && selectedClass && (
            <section aria-labelledby="admin-roll-heading" className="attendance-rollcall">
              <div className="section-head">
                <div>
                  <h2 id="admin-roll-heading">{selectedClass.subject} – {selectedClass.section}</h2>
                  <p className="muted">{selectedClass.schoolYear} · {selectedClass.teacherName}</p>
                  {matching.length > 1 && (
                    <label className="field-inline">Class period
                      <select value={selected?.id ?? ''} onChange={(event) => setSelectedId(event.target.value)} disabled={busy}>
                        {matching.map((item) => (
                          <option key={item.id} value={item.id}>{item.startTime}–{item.endTime}</option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
              </div>
              {!inTerm && <p className="warning">Admin edits are limited to the class term ({selectedClass.termStart} to {selectedClass.termEnd}).</p>}
              {matching.length === 0 ? <p>No period is scheduled on this date.</p> : (
                <>
                  <dl className="attendance-summary" aria-label="Attendance totals">
                    {([...statuses, 'not-marked'] as const).map((value) => (
                      <div key={value} className={`attendance-total ${value}`}>
                        <dt>{value === 'not-marked' ? 'Not marked' : labels[value]}</dt>
                        <dd>{counts[value]}</dd>
                      </div>
                    ))}
                  </dl>
                  {!data.room && <p className="warning">The class needs a room before attendance can be recorded.</p>}
                  <div className="table-scroll attendance-roster" role="region" aria-labelledby="admin-roll-heading" tabIndex={0}>
                    <table className="attendance-table sticky-first">
                      <thead><tr><th scope="col">Student</th><th scope="col">Attendance</th><th scope="col">Last updated</th></tr></thead>
                      <tbody>{data.students.map((student) => {
                        const record = data.records.find((item) => item.scheduleId === selected?.id && item.studentId === student.id);
                        const studentName = `${student.firstName} ${student.lastName}`.trim();
                        return <tr key={student.id}>
                          <th scope="row">{studentName}</th>
                          <td>
                            <div className="attendance-controls">
                              <fieldset className="pilot-attendance-options" disabled={busy || !inTerm || !data.room}>
                                <legend className="sr-only">Attendance for {studentName}</legend>
                                {statuses.map((value) => (
                                  <label key={value} className={`attendance-choice ${value}${record?.status === value ? ' selected' : ''}`}>
                                    <input
                                      type="radio"
                                      name={`admin-attendance-${student.id}`}
                                      checked={record?.status === value}
                                      onChange={() => {
                                        if (selected && activeSession) void perform(() => markPilotAttendance(activeSession, {
                                          classId: selectedClass.id,
                                          scheduleId: selected.id,
                                          date,
                                          studentId: student.id,
                                          status: value,
                                        }), 'Attendance amended.');
                                      }}
                                    /> {labels[value]}{' '}
                                  </label>
                                ))}
                              </fieldset>
                              {!record?.status && <span className="muted small-text">Not marked</span>}
                              {record?.status && (
                                <button
                                  className="react-aria-Button small"
                                  type="button"
                                  disabled={busy || !inTerm}
                                  onClick={() => {
                                    if (selected && activeSession) void perform(() => clearPilotAttendance(activeSession, {
                                      classId: selectedClass.id,
                                      scheduleId: selected.id,
                                      date,
                                      studentId: student.id,
                                    }), 'Attendance cleared.');
                                  }}
                                  aria-label={`Clear attendance for ${studentName}`}
                                >Clear</button>
                              )}
                            </div>
                          </td>
                          <td>{record ? new Date(record.updatedAt).toLocaleString() : '—'}</td>
                        </tr>;
                      })}</tbody>
                    </table>
                  </div>
                  {data.students.length === 0 && <p>No active students are enrolled in this class.</p>}
                </>
              )}
            </section>
          )}
        </>
      )}
    </>
  );
}
