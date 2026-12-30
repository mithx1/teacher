// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDemoState } from '../../data/demoData';
import type { DemoState } from '../../data/types';
import { AssessmentPage } from './AssessmentPage';
import { ClassPage } from './ClassPage';
import { StudentProfilePage } from './StudentProfilePage';

const mocks = vi.hoisted(() => ({ save: vi.fn() }));
let state: DemoState;
let productionMode: boolean;
let databaseStatus: 'off' | 'loading' | 'choose' | 'saved' | 'error';

vi.mock('../../data/store', () => ({
  useStore: () => ({ state, productionMode, databaseStatus, dispatch: vi.fn(), productionSession: null }),
}));
vi.mock('./useSaveScore', () => ({ useSaveScore: () => mocks.save }));

describe('opening student profiles', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    state = createDemoState();
    productionMode = false;
    databaseStatus = 'off';
    mocks.save.mockReset().mockResolvedValue(undefined);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  const render = async (path: string) => {
    await act(async () => root.render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/teacher/classes/:classId" element={<ClassPage />} />
          <Route path="/teacher/classes/:classId/assessments/:assessmentId" element={<AssessmentPage />} />
          <Route path="/teacher/classes/:classId/roster" element={<h1>Roster</h1>} />
          <Route path="/teacher/classes/:classId/students/:studentId" element={<StudentProfilePage />} />
        </Routes>
      </MemoryRouter>,
    ));
  };

  const edit = async (input: HTMLInputElement, value: string) => {
    await act(async () => {
      input.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };

  const screens = [
    { name: 'gradebook', path: '/teacher/classes/math9-rizal' },
    { name: 'assignment', path: '/teacher/classes/math9-rizal/assessments/m-quiz1' },
  ];

  function scoreAndLink(screen: string) {
    const link = container.querySelector<HTMLAnchorElement>('a[href="/teacher/classes/math9-rizal/students/s1"]')!;
    const row = link.closest(screen === 'gradebook' ? 'tr' : 'fieldset')!;
    const input = row.querySelector<HTMLInputElement>(
      screen === 'gradebook' ? 'input[aria-label^="Quiz 1: Quadratic equations"]' : 'input',
    )!;
    return { input, link };
  }

  it.each(screens)('keeps an invalid score on the $name page', async ({ name, path }) => {
    await render(path);
    const { input, link } = scoreAndLink(name);
    await edit(input, '21');
    await act(async () => { input.blur(); link.click(); });
    expect(container.textContent).toContain('Fix invalid scores before opening a student profile.');
    expect(input.value).toBe('21');
    expect(container.querySelector('h1')?.textContent).not.toBe('Juan Miguel Dela Cruz');
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it.each(screens)('waits for saves and keeps failed edits on the $name page', async ({ name, path }) => {
    let rejectSave!: (error: Error) => void;
    mocks.save.mockReturnValueOnce(new Promise<void>((_resolve, reject) => { rejectSave = reject; }));
    await render(path);
    const { input, link } = scoreAndLink(name);
    await edit(input, '12');
    await act(async () => { input.blur(); link.click(); });
    expect(container.querySelector('h1')?.textContent).not.toBe('Juan Miguel Dela Cruz');
    expect(mocks.save).toHaveBeenCalledOnce();
    await act(async () => rejectSave(new Error('Save failed')));
    expect(container.textContent).toContain('Save failed');
    expect(input.value).toBe('12');
    await act(async () => link.click());
    expect(container.querySelector('h1')?.textContent).not.toBe('Juan Miguel Dela Cruz');

    await act(async () => { input.focus(); input.blur(); link.click(); });
    expect(mocks.save).toHaveBeenCalledTimes(2);
    expect(container.querySelector('h1')?.textContent).toBe('Juan Miguel Dela Cruz');
  });

  it('waits for a successful save before opening a profile', async () => {
    let finishSave!: () => void;
    mocks.save.mockReturnValueOnce(new Promise<void>((resolve) => { finishSave = resolve; }));
    await render('/teacher/classes/math9-rizal');
    const { input, link } = scoreAndLink('gradebook');
    await edit(input, '12');
    await act(async () => link.click());
    expect(container.querySelector('h1')?.textContent).not.toBe('Juan Miguel Dela Cruz');
    expect(container.textContent).toContain('Saving scores before opening the student profile');
    await act(async () => finishSave());
    expect(container.querySelector('h1')?.textContent).toBe('Juan Miguel Dela Cruz');
  });

  it('does not navigate away from edits made while another score is saving', async () => {
    let finishSave!: () => void;
    mocks.save.mockReturnValueOnce(new Promise<void>((resolve) => { finishSave = resolve; }));
    await render('/teacher/classes/math9-rizal');
    const { input, link } = scoreAndLink('gradebook');
    await edit(input, '12');
    await act(async () => link.click());
    const otherRow = container.querySelector('a[href="/teacher/classes/math9-rizal/students/s2"]')!.closest('tr')!;
    const otherScore = otherRow.querySelector<HTMLInputElement>('input[aria-label^="Quiz 1: Quadratic equations"]')!;
    await edit(otherScore, '11');
    await act(async () => finishSave());
    expect(container.querySelector('h1')?.textContent).not.toBe('Juan Miguel Dela Cruz');
    expect(otherScore.value).toBe('11');
    expect(container.textContent).toContain('Finish saving your changes');
  });

  it('does not redirect after the teacher leaves while a score is saving', async () => {
    let finishSave!: () => void;
    mocks.save.mockReturnValueOnce(new Promise<void>((resolve) => { finishSave = resolve; }));
    await render('/teacher/classes/math9-rizal');
    const { input, link } = scoreAndLink('gradebook');
    await edit(input, '12');
    await act(async () => link.click());
    await act(async () => container.querySelector<HTMLAnchorElement>('a[href="/teacher/classes/math9-rizal/roster"]')!.click());
    expect(container.querySelector('h1')?.textContent).toBe('Roster');
    await act(async () => finishSave());
    expect(container.querySelector('h1')?.textContent).toBe('Roster');
  });

  it('allows opening a profile after undoing a failed score edit', async () => {
    mocks.save.mockRejectedValueOnce(new Error('Save failed'));
    await render('/teacher/classes/math9-rizal');
    const { input, link } = scoreAndLink('gradebook');
    await edit(input, '12');
    await act(async () => { input.blur(); link.click(); });
    expect(container.textContent).toContain('Save failed');
    await edit(input, '16');
    await act(async () => { input.blur(); link.click(); });
    expect(container.querySelector('h1')?.textContent).toBe('Juan Miguel Dela Cruz');
    expect(mocks.save).toHaveBeenCalledOnce();
  });

  it('shows loading and workspace selection before deciding whether a pilot profile exists', async () => {
    productionMode = true;
    databaseStatus = 'loading';
    state = { ...state, classes: [], students: [] };
    const page = () => (
      <MemoryRouter initialEntries={['/teacher/classes/math9-rizal/students/s1']}>
        <Routes><Route path="/teacher/classes/:classId/students/:studentId" element={<StudentProfilePage />} /></Routes>
      </MemoryRouter>
    );
    await act(async () => root.render(page()));
    expect(container.textContent).toContain('Loading student profile');
    expect(container.textContent).not.toContain('Page not found');
    databaseStatus = 'choose';
    await act(async () => root.render(page()));
    expect(container.textContent).toContain('Choose a workspace');
    databaseStatus = 'error';
    await act(async () => root.render(page()));
    expect(container.textContent).toContain('Workspace data could not be loaded');
    expect(container.textContent).not.toContain('Page not found');
    state = createDemoState();
    databaseStatus = 'saved';
    await act(async () => root.render(page()));
    expect(container.querySelector('h1')?.textContent).toBe('Juan Miguel Dela Cruz');
    expect(container.textContent).toContain('Roster only');
  });
});
