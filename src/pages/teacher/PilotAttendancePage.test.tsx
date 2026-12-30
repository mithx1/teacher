// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDemoState } from '../../data/demoData';
import type { PilotAttendance, PilotAttendanceStatus } from '../../api/production';
import { PilotAttendancePage } from './PilotAttendancePage';

const session = { accessToken: 'access', refreshToken: 'refresh', expiresAt: 2_000_000_000_000 };
vi.mock('../../data/store', async () => {
  const { createDemoState } = await import('../../data/demoData');
  return {
    useStore: () => ({
      state: createDemoState(),
      productionMode: true,
      productionSession: session,
    }),
  };
});

describe('teacher pilot attendance', () => {
  let container: HTMLDivElement;
  let root: Root;
  let data: PilotAttendance;
  let actions: Array<Record<string, unknown>>;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 30, 12));
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    data = {
      room: '',
      roomLocked: false,
      termStart: '2026-06-01',
      termEnd: '2027-03-31',
      schedules: [],
      records: [],
      students: [],
    };
    actions = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      const input = JSON.parse(String(init.body)) as Record<string, unknown>;
      actions.push(input);
      switch (input.action) {
        case 'setAttendanceRoom':
          data.room = String(input.room);
          break;
        case 'saveAttendanceSchedule':
          data.schedules.push({
            id: String(input.scheduleId),
            weekday: Number(input.weekday),
            startTime: String(input.startTime),
            endTime: String(input.endTime),
            locked: false,
          });
          break;
        case 'deleteAttendanceSchedule':
          data.schedules = data.schedules.filter((item) => item.id !== input.scheduleId);
          break;
        case 'markAttendance':
          data.roomLocked = true;
          data.schedules[0].locked = true;
          data.records = [{
            scheduleId: String(input.scheduleId),
            studentId: String(input.studentId),
            status: input.status as PilotAttendanceStatus,
            updatedByUserId: 't1',
            updatedAt: '2026-11-30T12:00:00Z',
          }];
          break;
        case 'clearAttendance':
          data.records[0].status = null;
          break;
      }
      return new Response(JSON.stringify(input.action === 'loadAttendance' ? data : {}), { status: 200 });
    }));
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/teacher/classes/math9-rizal/attendance']}>
          <Routes>
            <Route path="/teacher/classes/:classId/attendance" element={<PilotAttendancePage />} />
          </Routes>
        </MemoryRouter>,
      );
    });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  const button = (text: string) => {
    const found = [...container.querySelectorAll('button')].find((item) => item.textContent?.includes(text));
    if (!found) throw new Error(`Missing button: ${text}`);
    return found;
  };
  const setInput = async (input: HTMLInputElement, value: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };
  const submit = async (form: HTMLFormElement) => {
    await act(async () => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  };

  it('saves a room and period, marks a student, and clears the mark without unlocking', async () => {
    const settings = container.querySelector<HTMLDetailsElement>('.attendance-settings')!;
    settings.open = true;
    const roomSection = container.querySelector('[aria-labelledby="room-heading"]')!;
    await setInput(roomSection.querySelector('input')!, 'Room 1');
    await submit(roomSection.querySelector('form')!);
    const scheduleSection = container.querySelector('[aria-labelledby="schedule-heading"]')!;
    await submit(scheduleSection.querySelector('form')!);
    expect(container.textContent).toContain('Monday 08:00–09:00');
    expect(actions.find((item) => item.action === 'saveAttendanceSchedule')).toMatchObject({
      editing: false, weekday: 1, startTime: '08:00', endTime: '09:00',
    });

    const student = createDemoState().students.find((item) => item.id === 's1')!;
    const row = [...container.querySelectorAll('tbody tr')].find((item) => item.textContent?.includes(student.lastName))!;
    expect(row.querySelector('a')?.getAttribute('href')).toBe('/teacher/classes/math9-rizal/students/s1');
    await act(async () => row.querySelector<HTMLInputElement>('input[type="radio"]')?.click());
    expect(actions.find((item) => item.action === 'markAttendance')).toMatchObject({
      studentId: student.id, status: 'present', date: '2026-11-30',
    });
    expect(container.textContent).not.toContain('Excused');
    expect(container.querySelector('.attendance-total.present dd')?.textContent).toBe('1');
    expect(container.textContent).toContain('(locked)');
    await act(async () => button('Clear').click());
    expect(actions.find((item) => item.action === 'clearAttendance')).toMatchObject({ studentId: student.id });
    expect(container.textContent).toContain('Not marked');
    expect(container.querySelector('.attendance-total.present dd')?.textContent).toBe('0');
    const total = [...container.querySelectorAll('.attendance-total dd')]
      .reduce((sum, item) => sum + Number(item.textContent), 0);
    expect(total).toBe(container.querySelectorAll('tbody tr').length);
    expect(container.textContent).toContain('(locked)');
  });

  it('closes the edit form after removing the period being edited', async () => {
    container.querySelector<HTMLDetailsElement>('.attendance-settings')!.open = true;
    const scheduleSection = container.querySelector('[aria-labelledby="schedule-heading"]')!;
    await submit(scheduleSection.querySelector('form')!);
    await act(async () => button('Edit').click());
    expect(container.textContent).toContain('Edit period');
    await act(async () => button('Remove').click());
    expect(container.textContent).toContain('Add period');
    expect(container.textContent).not.toContain('Edit period');
  });

  it('disables marking outside the class term', async () => {
    container.querySelector<HTMLDetailsElement>('.attendance-settings')!.open = true;
    const roomSection = container.querySelector('[aria-labelledby="room-heading"]')!;
    await setInput(roomSection.querySelector('input')!, 'Room 1');
    await submit(roomSection.querySelector('form')!);
    const scheduleSection = container.querySelector('[aria-labelledby="schedule-heading"]')!;
    await submit(scheduleSection.querySelector('form')!);
    await setInput(container.querySelector<HTMLInputElement>('input[type="date"]')!, '2027-04-05');
    expect(container.textContent).toContain('Attendance can only be recorded during the class term');
    expect(button('Mark unmarked present').disabled).toBe(true);
    expect(container.querySelector<HTMLFieldSetElement>('tbody fieldset')?.disabled).toBe(true);
  });

  it.each(['2026-11-23', '2026-12-07'])(
    'keeps teacher attendance read-only on %s',
    async (date) => {
      container.querySelector<HTMLDetailsElement>('.attendance-settings')!.open = true;
      const roomSection = container.querySelector('[aria-labelledby="room-heading"]')!;
      await setInput(roomSection.querySelector('input')!, 'Room 1');
      await submit(roomSection.querySelector('form')!);
      const scheduleSection = container.querySelector('[aria-labelledby="schedule-heading"]')!;
      await submit(scheduleSection.querySelector('form')!);
      const student = createDemoState().students.find((item) => item.id === 's1')!;
      const row = [...container.querySelectorAll('tbody tr')].find((item) => item.textContent?.includes(student.lastName))!;
      await act(async () => row.querySelector<HTMLInputElement>('input[type="radio"]')?.click());
      await setInput(container.querySelector<HTMLInputElement>('input[type="date"]')!, date);

      expect(container.textContent).toContain('Attendance is read-only outside today');
      expect(button('Mark unmarked present').disabled).toBe(true);
      expect(container.querySelector<HTMLFieldSetElement>('tbody fieldset')?.disabled).toBe(true);
      expect(container.querySelector<HTMLButtonElement>('button[aria-label^="Clear attendance"]')?.disabled).toBe(true);
    },
  );
});
