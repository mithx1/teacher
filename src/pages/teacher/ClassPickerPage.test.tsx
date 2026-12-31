import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createDemoState } from '../../data/demoData';
import { ClassPickerPage } from './ClassPickerPage';

const store = vi.hoisted(() => ({
  databaseStatus: 'saved',
}));

vi.mock('../../data/store', () => ({
  useStore: () => ({
    state: createDemoState(),
    productionMode: true,
    schoolAdmin: false,
    principal: false,
    databaseStatus: store.databaseStatus,
  }),
}));

describe('teacher class picker', () => {
  beforeEach(() => {
    store.databaseStatus = 'saved';
  });

  it.each(['attendance', 'roster'] as const)('links only the teacher’s classes to %s', (destination) => {
    const html = renderToString(
      <MemoryRouter><ClassPickerPage destination={destination} /></MemoryRouter>,
    );
    expect(html).toContain(`/teacher/classes/math9-rizal/${destination}`);
    expect(html).not.toContain(`/teacher/classes/eng9-rizal/${destination}`);
  });

  it('does not show classes while the workspace is loading', () => {
    store.databaseStatus = 'loading';
    const html = renderToString(
      <MemoryRouter><ClassPickerPage destination="roster" /></MemoryRouter>,
    );
    expect(html).toContain('Loading classes');
    expect(html).not.toContain('/teacher/classes/');
  });
});
