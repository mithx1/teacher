import { describe, expect, it } from 'vitest';
import { createDemoState } from './demoData';
import { attendanceRecord, earlierAttendanceAlerts, scheduledClasses, studentAttendanceView } from './selectors';
import { reducer } from './store';

describe('scheduled attendance', () => {
  const date = '2026-11-30';

  it('finds classes in schedule order for the selected date', () => {
    const state = createDemoState();
    expect(scheduledClasses(state, date).map((cls) => cls.id)).toEqual([
      'math9-rizal',
      'eng9-rizal',
    ]);
    expect(scheduledClasses(state, '2026-12-01')).toEqual([]);
  });

  it('orders classes by their schedule entry for that weekday', () => {
    const state = createDemoState();
    state.classes[0].schedules = [
      { weekday: 2, startTime: '07:00', endTime: '07:50' },
      { weekday: 1, startTime: '10:00', endTime: '10:50' },
    ];

    expect(scheduledClasses(state, date).map((cls) => cls.id)).toEqual([
      'eng9-rizal',
      'math9-rizal',
    ]);
  });

  it('shows earlier absences and unmarked periods to the next teacher', () => {
    const state = createDemoState();
    const english = state.classes.find((cls) => cls.id === 'eng9-rizal')!;
    const alerts = earlierAttendanceAlerts(state, english, date);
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
    const state = createDemoState();
    const before = attendanceRecord(state, date, 'math9-rizal', 's1');
    const next = reducer(state, {
      type: 'setAttendance',
      date,
      classId: 'eng9-rizal',
      studentId: 's1',
      status: 'tardy',
    });
    expect(attendanceRecord(next, date, 'eng9-rizal', 's1')).toMatchObject({
      status: 'tardy',
      markedByTeacherId: 't2',
    });
    expect(attendanceRecord(next, date, 'math9-rizal', 's1')).toEqual(before);
  });

  it('returns only the selected student’s attendance records', () => {
    const state = createDemoState();
    const maria = studentAttendanceView(state, 's2', date);
    const math = maria.find((item) => item.cls.id === 'math9-rizal');
    expect(math?.record).toMatchObject({ studentId: 's2', status: 'absent' });
    expect(maria.every((item) => item.record === undefined || item.record.studentId === 's2')).toBe(true);
  });
});
