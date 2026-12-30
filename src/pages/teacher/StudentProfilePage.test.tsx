// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDemoState } from '../../data/demoData';
import { teacherPeriodGrade } from '../../data/selectors';
import { StoreProvider } from '../../data/store';
import { ClassPage } from './ClassPage';
import { StudentProfilePage } from './StudentProfilePage';

describe('teacher student profile and grade grid', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    sessionStorage.clear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it('shows a student profile with each period and its teacher grade', async () => {
    const state = createDemoState();
    await act(async () => root.render(
      <StoreProvider initialState={state}>
        <MemoryRouter initialEntries={['/teacher/classes/math9-rizal/students/s1']}>
          <Routes><Route path="/teacher/classes/:classId/students/:studentId" element={<StudentProfilePage />} /></Routes>
        </MemoryRouter>
      </StoreProvider>,
    ));

    expect(container.querySelector('h1')?.textContent).toBe('Juan Miguel Dela Cruz');
    expect(container.textContent).toContain('juan.delacruz@example.com');
    expect(container.textContent).toContain('Active');
    expect(container.textContent).toContain('Includes draft scores');
    const rows = [...container.querySelectorAll('tbody tr')];
    expect(rows).toHaveLength(4);
    expect(rows[0].textContent).toContain(String(teacherPeriodGrade(state, state.classes[0], 'q1', 's1').grade));
    expect(rows[1].textContent).toContain('–');
  });

  it('shows the correct running grade beside a name and updates after a score and period change', async () => {
    const state = createDemoState();
    const secondPeriod = { ...state.assessments[0], id: 'q2-test', periodId: 'q2', title: 'Quarter 2 quiz' };
    state.assessments.push(secondPeriod);
    await act(async () => root.render(
      <StoreProvider initialState={state}>
        <MemoryRouter initialEntries={['/teacher/classes/math9-rizal']}>
          <Routes>
            <Route path="/teacher/classes/:classId" element={<ClassPage />} />
            <Route path="/teacher/classes/:classId/students/:studentId" element={<StudentProfilePage />} />
          </Routes>
        </MemoryRouter>
      </StoreProvider>,
    ));
    const period = container.querySelector<HTMLSelectElement>('#period')!;
    await act(async () => {
      period.value = 'q1';
      period.dispatchEvent(new Event('change', { bubbles: true }));
    });

    const grid = container.querySelector('[aria-label="Scores by student · Quarter 1"]')!;
    const headers = grid.querySelectorAll('thead th');
    expect(headers[0].textContent).toBe('Student');
    expect(headers[1].textContent).toBe('Grade so far');
    const row = [...grid.querySelectorAll('tbody tr')].find((item) => item.textContent?.includes('Dela Cruz'))!;
    const gradeCell = row.querySelector('td')!;
    const initial = teacherPeriodGrade(state, state.classes[0], 'q1', 's1').grade;
    expect(gradeCell.textContent).toBe(String(initial));

    const score = row.querySelector<HTMLInputElement>('input[aria-label^="Quiz 1: Quadratic equations"]')!;
    await act(async () => {
      score.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(score, '0');
      score.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => score.blur());
    expect(gradeCell.textContent).not.toBe(String(initial));
    expect(container.textContent).toContain('Saved Quiz 1: Quadratic equations for Juan Miguel Dela Cruz.');

    await act(async () => {
      period.value = 'q2';
      period.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const secondGrid = container.querySelector('[aria-label="Scores by student · Quarter 2"]')!;
    const secondRow = [...secondGrid.querySelectorAll('tbody tr')].find((item) => item.textContent?.includes('Dela Cruz'))!;
    expect(secondRow.querySelector('td')?.textContent).toBe('–');

    await act(async () => secondRow.querySelector<HTMLAnchorElement>('a')!.click());
    expect(container.querySelector('h1')?.textContent).toBe('Juan Miguel Dela Cruz');
  });
});
