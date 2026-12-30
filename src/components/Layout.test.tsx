// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDemoState } from '../data/demoData';
import { Layout } from './Layout';

const dispatch = vi.hoisted(() => vi.fn());
vi.mock('../data/store', () => ({
  useStore: () => ({
    state: createDemoState(),
    dispatch,
    productionMode: false,
    databaseStatus: 'idle',
    databaseWorkspaces: [],
  }),
}));

describe('layout navigation', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    dispatch.mockReset();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(
      <MemoryRouter initialEntries={['/student']}>
        <Routes>
          <Route element={<Layout />}>
            <Route path="/student" element={<h1 tabIndex={-1}>Student home</h1>} />
            <Route path="/teacher" element={<h1 tabIndex={-1}>Teacher home</h1>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    ));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const toggle = () => container.querySelector<HTMLButtonElement>('.menu-toggle')!;
  const menu = () => container.querySelector<HTMLElement>('#app-navigation')!;
  const reset = () => [...container.querySelectorAll('button')]
    .find((button) => button.textContent === 'Reset demo')!;

  it('opens and closes navigation with the toggle', async () => {
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(menu().classList.contains('is-open')).toBe(false);

    await act(async () => toggle().click());
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(toggle().getAttribute('aria-label')).toBe('Close navigation menu');
    expect(menu().classList.contains('is-open')).toBe(true);

    await act(async () => toggle().click());
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(menu().classList.contains('is-open')).toBe(false);
  });

  it('closes navigation and returns home after a confirmed reset', async () => {
    vi.stubGlobal('confirm', vi.fn(() => true));
    await act(async () => toggle().click());
    await act(async () => reset().click());

    expect(dispatch).toHaveBeenCalledWith({ type: 'reset' });
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(menu().classList.contains('is-open')).toBe(false);
    expect(container.querySelector('h1')?.textContent).toBe('Teacher home');
  });

  it('leaves the menu and current page unchanged when reset is cancelled', async () => {
    vi.stubGlobal('confirm', vi.fn(() => false));
    await act(async () => toggle().click());
    await act(async () => reset().click());

    expect(dispatch).not.toHaveBeenCalled();
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(menu().classList.contains('is-open')).toBe(true);
    expect(container.querySelector('h1')?.textContent).toBe('Student home');
  });
});
