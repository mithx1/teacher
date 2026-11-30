import { useState } from 'react';
import { Link } from 'react-router';
import { PageHeading, usePageTitle } from '../../components/common';
import { studentAttendanceView } from '../../data/selectors';
import { useStore } from '../../data/store';
import { NotFound } from '../NotFound';

const DEMO_TODAY = '2026-11-30';
const statusLabel = {
  present: 'Present',
  tardy: 'Tardy',
  absent: 'Absent',
};

export function StudentAttendancePage() {
  const { state } = useStore();
  const student = state.students.find((item) => item.id === state.viewAsStudentId);
  const [date, setDate] = useState(DEMO_TODAY);
  usePageTitle('My attendance');
  if (!student) return <NotFound />;

  const items = studentAttendanceView(state, student.id, date);

  return (
    <>
      <p className="breadcrumb">
        <Link to="/student">← My grades</Link>
      </p>
      <PageHeading sub="Your schedule and recorded attendance for each period">
        My attendance
      </PageHeading>

      <label className="field-inline" htmlFor="student-attendance-date">
        <span>School date</span>
        <input
          id="student-attendance-date"
          type="date"
          value={date}
          onChange={(event) => setDate(event.target.value)}
        />
      </label>

      {items.length === 0 ? (
        <p className="note">You have no scheduled classes on the selected date.</p>
      ) : (
        <ul className="student-schedule">
          {items.map(({ cls, startTime, endTime, room, teacherName, record }) => (
            <li key={`${cls.id}:${startTime}`} className="grade-card">
              <div className="result-head">
                <div>
                  <h2>
                    <Link to={`/student/classes/${cls.id}`}>
                      {cls.subject} – {cls.section}
                    </Link>
                  </h2>
                  <p className="muted">
                    {startTime}–{endTime} · {room} · {teacherName}
                  </p>
                </div>
                <span className={`attendance-status ${record?.status ?? 'not-marked'}`}>
                  {record ? statusLabel[record.status] : 'Not marked'}
                </span>
              </div>
              <p className="small-text">
                {record
                  ? `Attendance recorded by ${state.teachers.find((teacher) => teacher.id === record.markedByTeacherId)?.name ?? 'your teacher'}.`
                  : 'Your teacher has not recorded attendance for this period yet.'}
              </p>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
