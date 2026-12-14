import { describe, expect, it } from 'vitest';
import { createDemoState } from './demoData';
import {
  attendanceRecord,
  earlierAttendanceAlerts,
  scheduledOccurrences,
  studentAttendanceView,
} from './selectors';
import { reducer } from './store';

describe('scheduled attendance', () => {
  const date = '2026-11-30';

  it('finds occurrences in schedule order for the selected date', () => {
    const state = createDemoState();
    expect(scheduledOccurrences(state, date).map(({ cls }) => cls.id)).toEqual([
      'math9-rizal',
      'eng9-rizal',
    ]);
    expect(scheduledOccurrences(state, '2026-12-01')).toEqual([]);
  });

  it('orders classes by their schedule entry for that weekday', () => {
    const state = createDemoState();
    state.classes[0].schedules = [
      { weekday: 2, startTime: '07:00', endTime: '07:50' },
      { weekday: 1, startTime: '10:00', endTime: '10:50' },
    ];

    expect(scheduledOccurrences(state, date).map(({ cls }) => cls.id)).toEqual([
      'eng9-rizal',
      'math9-rizal',
    ]);
  });

  it('shows earlier absences and unmarked periods to the next teacher', () => {
    const state = createDemoState();
    const english = state.classes.find((cls) => cls.id === 'eng9-rizal')!;
    const alerts = earlierAttendanceAlerts(state, english, date, '09:00');
    expect(alerts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          student: expect.objectContaining({ id: 's2' }),
          class: expect.objectContaining({ id: 'math9-rizal' }),
          status: 'absent',
        }),
        expect.objectContaining({
          student: expect.objectContaining({ id: 's3' }),
          status: 'tardy',
        }),
      ]),
    );
  });

  it('records the active teacher without changing unrelated attendance', () => {
    const initial = createDemoState();
    const state = reducer(initial, { type: 'setActiveTeacher', teacherId: 't2' });
    const before = attendanceRecord(state, date, 'math9-rizal', 's1', '08:00');
    const next = reducer(state, {
      type: 'setAttendance',
      date,
      classId: 'eng9-rizal',
      studentId: 's1',
      occurrenceStartTime: '09:00',
      status: 'tardy',
    });
    expect(attendanceRecord(next, date, 'eng9-rizal', 's1', '09:00')).toMatchObject({
      status: 'tardy',
      markedByTeacherId: 't2',
    });
    expect(attendanceRecord(next, date, 'math9-rizal', 's1', '08:00')).toEqual(before);
  });

  it('returns only the selected student’s attendance records', () => {
    const state = createDemoState();
    const maria = studentAttendanceView(state, 's2', date);
    const math = maria.find((item) => item.cls.id === 'math9-rizal');
    expect(math?.record).toMatchObject({ studentId: 's2', status: 'absent' });
    expect(maria.every((item) => item.record === undefined || item.record.studentId === 's2')).toBe(true);
  });

  it('keeps two periods of the same class separate on one day', () => {
    let state = createDemoState();
    state.classes[0].schedules.push({ weekday: 1, startTime: '13:00', endTime: '13:50' });
    state = reducer(state, {
      type: 'setAttendance',
      date,
      classId: 'math9-rizal',
      studentId: 's1',
      occurrenceStartTime: '13:00',
      status: 'absent',
    });

    expect(attendanceRecord(state, date, 'math9-rizal', 's1', '08:00')?.status).toBe('present');
    expect(attendanceRecord(state, date, 'math9-rizal', 's1', '13:00')?.status).toBe('absent');
    expect(studentAttendanceView(state, 's1', date)
      .filter((item) => item.cls.id === 'math9-rizal')).toHaveLength(2);
  });
});
