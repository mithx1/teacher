import { useState } from 'react';
import { Button, Label, Radio, RadioGroup } from 'react-aria-components';
import { Link, useParams } from 'react-router';
import { Badge, ClassNav, PageHeading, Status, usePageTitle } from '../../components/common';
import {
  attendanceRecord,
  classStudents,
  earlierAttendanceAlerts,
  getClass,
  scheduledClasses,
} from '../../data/selectors';
import { useStore } from '../../data/store';
import type { AttendanceStatus } from '../../data/types';
import { fullName } from '../../data/selectors';
import { NotFound } from '../NotFound';

const DEMO_TODAY = '2026-11-30';
const labels: Record<AttendanceStatus | 'not-marked', string> = {
  present: 'Present',
  tardy: 'Tardy',
  absent: 'Absent',
  'not-marked': 'Not marked',
};

export function AttendancePage() {
  const { classId = '' } = useParams();
  const { state, dispatch } = useStore();
  const cls = getClass(state, classId);
  const [date, setDate] = useState(DEMO_TODAY);
  const [status, setStatus] = useState('');
  usePageTitle(cls ? `Attendance · ${cls.subject} – ${cls.section}` : 'Attendance');
  if (!cls) return <NotFound />;

  const students = classStudents(state, cls);
  const scheduleDate = new Date(`${date}T12:00:00`);
  const schedule = cls.schedules.find((item) => item.weekday === scheduleDate.getDay());
  const daySchedule = scheduledClasses(state, date);
  const alerts = earlierAttendanceAlerts(state, cls, date);
  const teacher = state.teachers.find((item) => item.id === state.activeTeacherId);

  const setAttendance = (studentId: string, next: AttendanceStatus) => {
    dispatch({ type: 'setAttendance', date, classId: cls.id, studentId, status: next });
    setStatus('Attendance saved.');
  };

  return (
    <>
      <PageHeading sub={`${cls.schoolYear} · ${students.length} students`}>
        Attendance · {cls.subject} – {cls.section}
      </PageHeading>
      <ClassNav classId={cls.id} />

      <div className="toolbar">
        <label className="field-inline" htmlFor="attendance-date">
          <span>School date</span>
          <input id="attendance-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
        </label>
        <p className="muted">
          Checking as <strong>{teacher?.name ?? 'Teacher'}</strong>
        </p>
      </div>
      <Status message={status} />

      <section aria-labelledby="schedule-h" className="attendance-layout">
        <div>
          <h2 id="schedule-h">Section schedule</h2>
          <p className="muted small-text">The schedule determines which class students are expected to enter.</p>
          {daySchedule.length === 0 ? (
            <p className="note">No classes are scheduled for this section on the selected date.</p>
          ) : (
            <ol className="schedule-list">
              {daySchedule.map((scheduledClass) => {
                const classSchedule = scheduledClass.schedules.find(
                  (item) => item.weekday === scheduleDate.getDay(),
                )!;
                const classTeacher = state.teachers.find(
                  (item) => item.id === scheduledClass.teacherId,
                );
                return (
                  <li key={scheduledClass.id} className={scheduledClass.id === cls.id ? 'schedule-current' : ''}>
                    <span className="schedule-time">
                      {classSchedule.startTime}–{classSchedule.endTime}
                    </span>
                    <span>
                      <strong>{scheduledClass.subject}</strong>
                      <span className="muted small-text block">
                        {scheduledClass.room} · {classTeacher?.name}
                      </span>
                    </span>
                    {scheduledClass.id === cls.id && <Badge tone="released">Selected</Badge>}
                  </li>
                );
              })}
            </ol>
          )}
        </div>

        <aside aria-labelledby="alerts-h" className="attendance-alerts">
          <h2 id="alerts-h">Earlier-period follow-up</h2>
          <p className="muted small-text">
            Attendance left by other teachers is shared for the same scheduled students.
          </p>
          {alerts.length === 0 ? (
            <p className="note">No earlier attendance concerns to follow up.</p>
          ) : (
            <ul className="alert-list">
              {alerts.map((alert) => (
                <li key={`${alert.class.id}:${alert.student.id}`} className="warning">
                  <strong>{fullName(alert.student)}</strong>
                  <span>
                    {' '}
                    — {labels[alert.status]} in {alert.class.subject}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </section>

      <section aria-labelledby="roll-h">
        <div className="section-head">
          <div>
            <h2 id="roll-h">Period roll call</h2>
            {schedule ? (
              <p className="muted">
                {schedule.startTime}–{schedule.endTime} · {cls.room}
              </p>
            ) : (
              <p className="warning">This class has no period scheduled on the selected date.</p>
            )}
          </div>
          <Button
            className="react-aria-Button"
            isDisabled={!schedule || students.length === 0}
            onPress={() => {
              dispatch({
                type: 'setAllAttendance',
                date,
                classId: cls.id,
                studentIds: students.map((student) => student.id),
                status: 'present',
              });
              setStatus(`Marked ${students.length} students present.`);
            }}
          >
            Mark all present
          </Button>
        </div>

        <div className="table-scroll" role="region" aria-labelledby="roll-h" tabIndex={0}>
          <table className="attendance-table">
            <thead>
              <tr>
                <th scope="col">Student</th>
                <th scope="col">Expected location</th>
                <th scope="col">Attendance</th>
                <th scope="col">Checked by</th>
              </tr>
            </thead>
            <tbody>
              {students.map((student) => {
                const record = attendanceRecord(state, date, cls.id, student.id);
                const markedBy = state.teachers.find(
                  (item) => item.id === record?.markedByTeacherId,
                )?.name;
                return (
                  <tr key={student.id}>
                    <th scope="row">
                      {student.lastName}, {student.firstName}
                    </th>
                    <td>
                      {schedule ? (
                        <>
                          {cls.room}
                          <span className="muted small-text block">{cls.subject}</span>
                        </>
                      ) : (
                        'No scheduled class'
                      )}
                    </td>
                    <td>
                      <RadioGroup
                        className="attendance-options"
                        value={record?.status ?? ''}
                        onChange={(value) => setAttendance(student.id, value as AttendanceStatus)}
                        isDisabled={!schedule}
                        aria-label={`Attendance for ${fullName(student)}`}
                      >
                        <Label className="sr-only">Attendance for {fullName(student)}</Label>
                        {(['present', 'tardy', 'absent'] as const).map((value) => (
                          <Radio key={value} value={value} className={`attendance-option ${value}`}>
                            {labels[value]}
                          </Radio>
                        ))}
                      </RadioGroup>
                      {!record && <span className="muted small-text">Not marked</span>}
                    </td>
                    <td>{markedBy ?? '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {students.length === 0 && <p>No students yet. Add them from the Roster tab.</p>}
      </section>

      <p className="muted small-text">
        <Link to="/teacher">Back to classes</Link>
      </p>
    </>
  );
}
