// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router';
import type { AuthSession } from '../api/auth';
import { SchoolAdminStudentProfilePage } from '../pages/admin/StudentProfilePage';
import { PilotStudentDetails } from './PilotStudentDetails';

const mocks = vi.hoisted(() => ({
  load: vi.fn(),
  list: vi.fn(),
  save: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  removeDocument: vi.fn(),
  download: vi.fn(),
}));

vi.mock('../api/pilotStudents', () => ({
  loadPilotStudentProfile: mocks.load,
  listPilotMedicalRecords: mocks.list,
  savePilotMedicalRecord: mocks.save,
  updatePilotStudentProfile: mocks.update,
  deletePilotMedicalRecord: mocks.remove,
  deletePilotMedicalDocument: mocks.removeDocument,
  downloadPilotMedicalDocument: mocks.download,
}));

const session: AuthSession = { accessToken: 'test', refreshToken: 'test', expiresAt: Date.now() + 60_000 };
vi.mock('../data/store', () => ({
  useStore: () => ({ productionMode: true, productionSession: session, schoolAdmin: true }),
}));

function ProfileRoute() {
  const navigate = useNavigate();
  return <>
    <button onClick={() => navigate('/admin/students/other')}>Next student</button>
    <Routes><Route path="/admin/students/:studentId" element={<SchoolAdminStudentProfilePage />} /></Routes>
  </>;
}

const profile = {
  studentId: 'student', firstName: 'Test', middleName: null, lastName: 'Student',
  email: 'student@example.invalid', birthDate: '2010-01-01', address: 'Synthetic address',
  studentPhone: null, primaryName: 'Contact', primaryRelationship: 'Parent', primaryPhone: '000',
  secondaryName: null, secondaryRelationship: null, secondaryPhone: null,
};

describe('pilot student details', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    mocks.load.mockReset().mockResolvedValue(profile);
    mocks.list.mockReset().mockResolvedValue([
      { id: 'record', kind: 'condition', description: 'Synthetic condition', documents: [{ id: 'document', name: 'test.pdf', type: 'application/pdf' }] },
    ]);
    mocks.save.mockReset().mockResolvedValue('new-record');
    mocks.update.mockReset().mockResolvedValue(profile);
    mocks.remove.mockReset();
    mocks.removeDocument.mockReset().mockResolvedValue(true);
    mocks.download.mockReset();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function render(editable: boolean) {
    await act(async () => root.render(
      <PilotStudentDetails session={session} studentId="student" classId="class" editable={editable} />,
    ));
  }

  it('loads the class-scoped profile read-only for a teacher', async () => {
    await render(false);
    expect(mocks.load).toHaveBeenCalledWith(session, 'student', 'class');
    expect(mocks.list).toHaveBeenCalledWith(session, 'student', 'class');
    expect(container.textContent).toContain('Synthetic address');
    expect(container.textContent).toContain('Synthetic condition');
    expect(container.textContent).toContain('Download test.pdf');
    expect(container.textContent).not.toContain('Save profile');
    expect(container.querySelector('input')).toBeNull();
  });

  it('requires a document for a condition but not an allergy', async () => {
    await render(true);
    const form = [...container.querySelectorAll('form')].find((item) => item.textContent?.includes('Add medical information'))!;
    const description = form.querySelector<HTMLInputElement>('input:not([type="file"])')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(description, 'Synthetic');
      description.dispatchEvent(new Event('input', { bubbles: true }));
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(container.textContent).toContain('Attach a document for this medical condition.');
    expect(mocks.save).not.toHaveBeenCalled();

    await act(async () => {
      const select = form.querySelector('select')!;
      select.value = 'allergy';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await act(async () => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(mocks.save).toHaveBeenCalledWith(session, 'student', {
      id: undefined, kind: 'allergy', description: 'Synthetic',
    });
  });

  it('shows multiple documents and only permits removing one while another remains', async () => {
    mocks.list.mockResolvedValue([{
      id: 'record', kind: 'condition', description: 'Synthetic condition',
      documents: [
        { id: 'first', name: 'first.pdf', type: 'application/pdf' },
        { id: 'second', name: 'second.pdf', type: 'application/pdf' },
      ],
    }]);
    vi.stubGlobal('confirm', vi.fn().mockReturnValue(true));
    await render(true);
    expect(container.textContent).toContain('Download first.pdf');
    expect(container.textContent).toContain('Download second.pdf');
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Edit condition: Synthetic condition"]')!.click());
    expect(container.textContent).toContain('Replace first.pdf');
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Remove document first.pdf"]')!.click());
    expect(mocks.removeDocument).toHaveBeenCalledWith(session, 'student', 'record', 'first');
    expect(container.textContent).not.toContain('Download first.pdf');
    expect(container.querySelector('[aria-label="Remove document second.pdf"]')).toBeNull();
  });

  it('clears an unfinished medical draft when navigating directly to another student', async () => {
    await act(async () => root.render(
      <MemoryRouter initialEntries={['/admin/students/student']}><ProfileRoute /></MemoryRouter>,
    ));
    const form = [...container.querySelectorAll('form')].find((item) => item.textContent?.includes('Add medical information'))!;
    await act(async () => {
      const select = form.querySelector('select')!;
      select.value = 'allergy';
      select.dispatchEvent(new Event('change', { bubbles: true }));
      const description = form.querySelector<HTMLInputElement>('input:not([type="file"])')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(description, 'First student allergy');
      description.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => [...container.querySelectorAll('button')].find((button) => button.textContent === 'Next student')!.click());
    const nextForm = [...container.querySelectorAll('form')].find((item) => item.textContent?.includes('Add medical information'))!;
    expect(nextForm.querySelector('select')!.value).toBe('condition');
    expect(nextForm.querySelector<HTMLInputElement>('input:not([type="file"])')!.value).toBe('');
    expect(mocks.load).toHaveBeenLastCalledWith(session, 'other', undefined);
  });

  it('does not apply an earlier student’s save result to the next student', async () => {
    let finishSave!: (value: typeof profile) => void;
    mocks.update.mockReturnValue(new Promise<typeof profile>((resolve) => { finishSave = resolve; }));
    mocks.load.mockImplementation(async (_session: AuthSession, studentId: string) => ({
      ...profile, studentId, firstName: studentId === 'other' ? 'Second' : 'First',
    }));
    await act(async () => root.render(
      <MemoryRouter initialEntries={['/admin/students/student']}><ProfileRoute /></MemoryRouter>,
    ));
    await act(async () => container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    await act(async () => [...container.querySelectorAll('button')].find((button) => button.textContent === 'Next student')!.click());
    await act(async () => finishSave({ ...profile, firstName: 'First' }));
    expect(container.querySelector<HTMLInputElement>('form input')!.value).toBe('Second');
  });
});
