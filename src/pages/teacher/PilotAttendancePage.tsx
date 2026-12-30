import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import {
  clearPilotAttendance,
  deletePilotSchedule,
  loadPilotAttendance,
  markPilotAttendance,
  markPilotUnmarkedPresent,
  savePilotSchedule,
  setPilotRoom,
  type PilotAttendanceStatus,
  type PilotAttendance,
} from '../../api/production';
import { schoolLocalDate } from '../../api/schoolDate';
import { ClassNav, PageHeading, Status, usePageTitle } from '../../components/common';
import { classStudents, fullName, getTeacherClass } from '../../data/selectors';
import { useStore } from '../../data/store';
import { NotFound } from '../NotFound';
import { errorMessage } from '../../api/http';

const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const labels: Record<PilotAttendanceStatus, string> = {
  present: 'Present',
  tardy: 'Tardy',
  absent: 'Absent',
  excused: 'Excused',
};
const attendanceStatuses = ['present', 'tardy', 'absent'] as const;

export function PilotAttendancePage() {
  const { classId = '' } = useParams();
  const { state, productionSession } = useStore();
  const cls = getTeacherClass(state, classId);
  const [date, setDate] = useState(schoolLocalDate);
  const [data, setData] = useState<PilotAttendance | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [room, setRoom] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [editingId, setEditingId] = useState('');
  const [weekday, setWeekday] = useState('1');
  const [startTime, setStartTime] = useState('08:00');
  const [endTime, setEndTime] = useState('09:00');
  usePageTitle(cls ? `Attendance · ${cls.subject} – ${cls.section}` : 'Attendance');

  useEffect(() => {
    let active = true;
    if (!productionSession || !classId || !date) {
      setData(null);
      setLoading(false);
      return () => { active = false; };
    }
    setLoading(true);
    setError('');
    void loadPilotAttendance(productionSession, classId, date).then((result) => {
      if (!active) return;
      setData(result);
      setRoom(result.room);
    }).catch((caught: unknown) => {
      if (active) {
        setData(null);
        setError(errorMessage(caught));
      }
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [productionSession, classId, date]);

  if (!cls) return <NotFound />;
  const students = classStudents(state, cls);
  const matching = data?.schedules.filter((item) => item.weekday === new Date(`${date}T12:00:00`).getDay()) ?? [];
  const selected = matching.find((item) => item.id === selectedId) ?? matching[0];
  const inTerm = Boolean(data && date >= data.termStart && date <= data.termEnd);
  const canEditDate = date === schoolLocalDate();
  const counts: Record<PilotAttendanceStatus | 'not-marked', number> = {
    present: 0,
    tardy: 0,
    absent: 0,
    excused: 0,
    'not-marked': 0,
  };
  students.forEach((student) => {
    const record = data?.records.find((item) => item.scheduleId === selected?.id && item.studentId === student.id);
    counts[record?.status ?? 'not-marked'] += 1;
  });
  const perform = async (operation: () => Promise<unknown>, success: string) => {
    if (!productionSession || busy) return;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await operation();
      try {
        const refreshed = await loadPilotAttendance(productionSession, classId, date);
        setData(refreshed);
        setRoom(refreshed.room);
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
  const resetSchedule = () => {
    setEditingId('');
    setWeekday('1');
    setStartTime('08:00');
    setEndTime('09:00');
  };

  return (
    <>
      <PageHeading sub={`${cls.schoolYear} · ${students.length} students`}>
        Attendance · {cls.subject} – {cls.section}
      </PageHeading>
      <ClassNav classId={cls.id} />
      <p className="note">Synthetic data only. Attendance is visible only for your own classes.</p>
      <Status message={status} />
      {error && <p className="error-text" role="alert">{error}</p>}
      <div className="attendance-toolbar">
        <label className="field-inline">School date
        <input type="date" required max={schoolLocalDate()} value={date} onChange={(event) => setDate(event.target.value)} disabled={busy} />
        </label>
        {selected && <p className="muted">{selected.startTime}–{selected.endTime} · {data?.room || 'Room not set'}</p>}
      </div>
      {!date && <p>Select a school date to load attendance.</p>}
      {loading && <p role="status">Loading attendance…</p>}
      {data && productionSession && !loading && (
        <>
          <section aria-labelledby="roll-heading" className="attendance-rollcall">
            <div className="section-head">
              <div>
                <h2 id="roll-heading">Take attendance</h2>
                {matching.length > 1 && (
                  <label className="field-inline">Class period
                    <select value={selected?.id ?? ''} onChange={(event) => setSelectedId(event.target.value)} disabled={busy}>
                      {matching.map((item) => <option key={item.id} value={item.id}>{item.startTime}–{item.endTime}</option>)}
                    </select>
                  </label>
                )}
              </div>
              <button className="react-aria-Button primary" type="button" disabled={busy || !canEditDate || !inTerm || !data.room || students.length === 0} onClick={() => {
                if (selected) void perform(() => markPilotUnmarkedPresent(productionSession, { classId, scheduleId: selected.id, date }), 'Unmarked students marked present.');
              }}>Mark unmarked present</button>
            </div>
            {!canEditDate && <p className="warning">Attendance is read-only outside today. Email the school admin to request a change.</p>}
            {!inTerm && <p className="warning">Attendance can only be recorded during the class term ({data.termStart} to {data.termEnd}).</p>}
            {matching.length === 0 ? <p>No period is scheduled on this date.</p> : (
              <>
                <dl className="attendance-summary" aria-label="Attendance totals">
                  {([...attendanceStatuses, 'not-marked'] as const).map((value) => (
                    <div key={value} className={`attendance-total ${value}`}>
                      <dt>{value === 'not-marked' ? 'Not marked' : labels[value]}</dt>
                      <dd>{counts[value]}</dd>
                    </div>
                  ))}
                </dl>
                {!data.room && <p className="warning">Set a classroom before recording attendance.</p>}
                <div className="table-scroll attendance-roster" role="region" aria-labelledby="roll-heading" tabIndex={0}>
                  <table className="attendance-table sticky-first">
                    <thead><tr><th scope="col">Student</th><th scope="col">Attendance</th><th scope="col">Last updated</th></tr></thead>
                    <tbody>{students.map((student) => {
                      const record = data.records.find((item) => item.scheduleId === selected?.id && item.studentId === student.id);
                      return <tr key={student.id}>
                        <th scope="row">
                          <Link to={`/teacher/classes/${cls.id}/students/${student.id}`}>{student.lastName}, {student.firstName}</Link>
                        </th>
                        <td>
                          <div className="attendance-controls">
                            <fieldset className="pilot-attendance-options" disabled={busy || !canEditDate || !inTerm || !data.room}>
                              <legend className="sr-only">Attendance for {fullName(student)}</legend>
                              {attendanceStatuses.map((value) => (
                                <label key={value} className={`attendance-choice ${value}${record?.status === value ? ' selected' : ''}`}>
                                  <input type="radio" name={`attendance-${student.id}`} checked={record?.status === value} onChange={() => {
                                    if (selected) void perform(() => markPilotAttendance(productionSession, { classId, scheduleId: selected.id, date, studentId: student.id, status: value }), 'Attendance saved.');
                                  }} /> {labels[value]}{' '}
                                </label>
                              ))}
                            </fieldset>
                            {!record?.status && <span className="muted small-text">Not marked</span>}
                            {record?.status && (
                              <button className="react-aria-Button small" type="button" disabled={busy || !canEditDate || !inTerm} onClick={() => {
                                if (selected) void perform(() => clearPilotAttendance(productionSession, {
                                  classId, scheduleId: selected.id, date, studentId: student.id,
                                }), 'Attendance cleared.');
                              }} aria-label={`Clear attendance for ${fullName(student)}`}>Clear</button>
                            )}
                          </div>
                        </td>
                        <td>{record ? new Date(record.updatedAt).toLocaleString() : '—'}</td>
                      </tr>;
                    })}</tbody>
                  </table>
                </div>
                {students.length === 0 && <p>No students yet. Add them from the Roster tab.</p>}
              </>
            )}
          </section>
          <details className="attendance-settings">
            <summary>Classroom and schedule settings</summary>
            <section aria-labelledby="room-heading">
              <h2 id="room-heading">Class room</h2>
              <form onSubmit={(event) => {
                event.preventDefault();
                void perform(() => setPilotRoom(productionSession, classId, room), 'Room saved.');
              }}>
                <label className="field-inline">
                  Room
                  <input required maxLength={120} value={room} onChange={(event) => setRoom(event.target.value)} disabled={busy || data.roomLocked} />
                  <button className="react-aria-Button" disabled={busy || data.roomLocked}>Save room</button>
                </label>
              </form>
              {data.roomLocked && <p className="muted">The room is locked because attendance has been recorded.</p>}
            </section>

            <section aria-labelledby="schedule-heading">
              <h2 id="schedule-heading">Recurring schedule</h2>
              <p className="muted">Periods with recorded attendance cannot be changed or removed.</p>
              {data.schedules.length === 0 ? <p>No periods scheduled yet.</p> : (
                <ul className="attendance-schedule-list">
                  {data.schedules.map((item) => (
                    <li key={item.id} className="attendance-schedule-row">
                      <span>{days[item.weekday]} <span className="attendance-schedule-time">{item.startTime}–{item.endTime}</span>
                        {item.locked && <span className="muted"> (locked)</span>}
                      </span>
                      {!item.locked && (
                        <div className="attendance-schedule-actions">
                          <button className="react-aria-Button" type="button" disabled={busy} onClick={() => {
                            setEditingId(item.id);
                            setWeekday(String(item.weekday));
                            setStartTime(item.startTime);
                            setEndTime(item.endTime);
                          }}>Edit</button>{' '}
                          <button className="react-aria-Button" type="button" disabled={busy} onClick={() => {
                            void perform(async () => {
                              await deletePilotSchedule(productionSession, classId, item.id);
                              if (editingId === item.id) resetSchedule();
                            }, 'Period removed.');
                          }}>Remove</button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <form onSubmit={(event) => {
                event.preventDefault();
                if (endTime <= startTime) {
                  setError('End time must be after start time.');
                  return;
                }
                const scheduleId = editingId || crypto.randomUUID();
                void perform(async () => {
                  await savePilotSchedule(productionSession, classId, { scheduleId, editing: Boolean(editingId), weekday: Number(weekday), startTime, endTime });
                  resetSchedule();
                }, 'Period saved.');
              }}>
                <h3>{editingId ? 'Edit period' : 'Add period'}</h3>
                <label className="field-inline">Day
                  <select value={weekday} onChange={(event) => setWeekday(event.target.value)} disabled={busy}>
                    {days.map((day, index) => <option key={day} value={index}>{day}</option>)}
                  </select>
                </label>
                <label className="field-inline">Start <input type="time" required value={startTime} onChange={(event) => setStartTime(event.target.value)} disabled={busy} /></label>
                <label className="field-inline">End <input type="time" required value={endTime} onChange={(event) => setEndTime(event.target.value)} disabled={busy} /></label>
                <div className="attendance-schedule-form-actions">
                  <button className="react-aria-Button" disabled={busy}>{editingId ? 'Save period' : 'Add period'}</button>
                  {editingId && <button className="react-aria-Button" type="button" onClick={resetSchedule} disabled={busy}>Cancel</button>}
                </div>
              </form>
            </section>
          </details>
        </>
      )}
    </>
  );
}
