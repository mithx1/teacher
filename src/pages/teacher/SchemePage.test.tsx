// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDemoState } from '../../data/demoData';
import type { DemoState } from '../../data/types';
import { SchemePage } from './SchemePage';

let state: DemoState;
vi.mock('../../data/store', () => ({
  useStore: () => ({ state, dispatch: vi.fn(), productionMode: false }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('grading scheme page', () => {
  it('handles a class appearing and disappearing after workspace loads', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    state = createDemoState();
    const classes = state.classes;
    state = { ...state, classes: [] };
    const container = document.createElement('div');
    const root = createRoot(container);
    const page = () => (
      <MemoryRouter initialEntries={['/teacher/classes/math9-rizal/scheme']}>
        <Routes>
          <Route path="/teacher/classes/:classId/scheme" element={<SchemePage />} />
        </Routes>
      </MemoryRouter>
    );

    await act(async () => root.render(page()));
    expect(container.textContent).toContain('Page not found');
    state = { ...state, classes };
    await act(async () => root.render(page()));
    expect(container.textContent).toContain('Change grading scheme');
    state = { ...state, classes: [] };
    await act(async () => root.render(page()));
    expect(container.textContent).toContain('Page not found');
    await act(async () => root.unmount());
  });
});
