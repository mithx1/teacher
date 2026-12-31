// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SchoolAdminStudentsPage } from './StudentsPage';

const mocks = vi.hoisted(() => ({ list: vi.fn(), classes: vi.fn(), enroll: vi.fn(), import: vi.fn() }));
const session = { accessToken: 'test', refreshToken: 'test', expiresAt: Date.now() + 60_000 };
vi.mock('../../data/store', () => ({
  useStore: () => ({ productionMode: true, productionSession: session, schoolAdmin: true }),
}));
vi.mock('../../api/pilotStudents', () => ({
  listPilotStudents: mocks.list, enrollPilotStudent: mocks.enroll, importPilotStudents: mocks.import,
}));
vi.mock('../../api/production', () => ({ loadSchoolAttendanceClasses: mocks.classes }));

describe('school student management', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    mocks.list.mockReset().mockResolvedValue([
      { id: 'student', firstName: 'Test', middleName: null, lastName: 'Student', email: 'student@example.invalid', complete: false, classIds: ['class-1'] },
    ]);
    mocks.classes.mockReset().mockResolvedValue([
      { id: 'class-1', subject: 'Math', section: 'One', teacherName: 'Teacher' },
      { id: 'class-2', subject: 'Science', section: 'Two', teacherName: 'Teacher' },
    ]);
    mocks.enroll.mockReset().mockResolvedValue(null);
    mocks.import.mockReset().mockResolvedValue(['new-student']);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(<MemoryRouter><SchoolAdminStudentsPage /></MemoryRouter>));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it('filters the school list by class and explicitly enrolls an existing student', async () => {
    expect(container.textContent).toContain('Incomplete');
    const selects = container.querySelectorAll<HTMLSelectElement>('select');
    await act(async () => {
      selects[0].value = 'class-2';
      selects[0].dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(container.textContent).toContain('No students found.');
    await act(async () => {
      selects[1].value = 'class-2';
      selects[1].dispatchEvent(new Event('change', { bubbles: true }));
      selects[2].value = 'student';
      selects[2].dispatchEvent(new Event('change', { bubbles: true }));
    });
    await act(async () => container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(mocks.enroll).toHaveBeenCalledWith(session, 'class-2', 'student');
  });

  it('imports synthetic roster rows into the selected class', async () => {
    const textarea = container.querySelector('textarea')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(
        textarea, 'New,Student,new@example.invalid',
      );
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const form = textarea.closest('form')!;
    await act(async () => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(mocks.import).toHaveBeenCalledWith(session, 'class-1', [
      { firstName: 'New', middleName: '', lastName: 'Student', email: 'new@example.invalid' },
    ]);
  });
});
