// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PilotAttendance, SchoolAttendanceClass } from '../../api/production';
import { SchoolAdminAttendancePage } from './AttendancePage';

const mocks = vi.hoisted(() => ({
  clear: vi.fn(),
  loadAttendance: vi.fn(),
  loadClasses: vi.fn(),
  mark: vi.fn(),
}));
const session = { accessToken: 'access', refreshToken: 'refresh', expiresAt: 2_000_000_000_000 };

vi.mock('../../api/production', () => ({
  clearPilotAttendance: mocks.clear,
  loadPilotAttendance: mocks.loadAttendance,
  loadSchoolAttendanceClasses: mocks.loadClasses,
  markPilotAttendance: mocks.mark,
}));
vi.mock('../../data/store', () => ({
  useStore: () => ({
    productionMode: true,
    productionSession: session,
    schoolAdmin: true,
  }),
}));

describe('school admin attendance', () => {
  let container: HTMLDivElement;
  let root: Root;
  const schoolClass: SchoolAttendanceClass = {
    id: 'class-1',
    subject: 'Mathematics 9',
    section: 'Rizal',
    schoolYear: '2026–2027',
    termStart: '2026-06-01',
    termEnd: '2027-03-31',
    teacherName: 'Teacher One',
  };
  const data: PilotAttendance = {
    room: 'Room 1',
    roomLocked: true,
    termStart: schoolClass.termStart,
    termEnd: schoolClass.termEnd,
    schedules: [{ id: 'schedule-1', weekday: 1, startTime: '08:00', endTime: '09:00', locked: true }],
    records: [],
    students: [{ id: 'student-1', firstName: 'Ana', lastName: 'Reyes' }],
  };

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 30, 12));
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    mocks.clear.mockReset().mockResolvedValue({});
    mocks.loadClasses.mockReset().mockResolvedValue([schoolClass]);
    mocks.loadAttendance.mockReset().mockResolvedValue(data);
    mocks.mark.mockReset().mockResolvedValue({});
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(
        <MemoryRouter>
          <SchoolAdminAttendancePage />
        </MemoryRouter>,
      );
      await Promise.resolve();
      await Promise.resolve();
    });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const setInput = async (input: HTMLInputElement, value: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });
  };

  it.each(['2026-11-23', '2026-12-07'])(
    'allows admin amendments for the scheduled date %s',
    async (date) => {
      await vi.waitFor(() => expect(container.querySelector('tbody tr')).not.toBeNull());
      await setInput(container.querySelector<HTMLInputElement>('input[type="date"]')!, date);
      await vi.waitFor(() => expect(mocks.loadAttendance).toHaveBeenCalledWith(session, 'class-1', date));
      const excused = [...container.querySelectorAll<HTMLInputElement>('input[type="radio"]')]
        .find((input) => input.parentElement?.textContent?.includes('Excused'));
      expect(excused).toBeDefined();
      await act(async () => {
        excused!.click();
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(mocks.mark).toHaveBeenCalledWith(session, {
        classId: 'class-1',
        scheduleId: 'schedule-1',
        date,
        studentId: 'student-1',
        status: 'excused',
      });
    },
  );
});
