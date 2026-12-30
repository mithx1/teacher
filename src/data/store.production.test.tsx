// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StoreProvider, useStore } from './store';

const session = { accessToken: 'access', refreshToken: 'refresh', expiresAt: 2_000_000_000_000 };
const mocks = vi.hoisted(() => ({
  loadProfile: vi.fn(),
  loadWorkspaces: vi.fn(),
}));

vi.mock('../api/auth', () => ({
  AUTH_SESSION_CHANGE_EVENT: 'auth-change',
  loadAuthSession: () => session,
}));
vi.mock('../api/production', () => ({
  loadProductionProfile: mocks.loadProfile,
  loadProductionWorkspaces: mocks.loadWorkspaces,
  loadTeacherWorkspace: vi.fn(),
  teacherWorkspaceToState: vi.fn(),
}));

function StoreStatus() {
  const { databaseStatus, schoolAdmin, principal } = useStore();
  return <p>{databaseStatus}:{String(schoolAdmin)}:{String(principal)}</p>;
}

describe('production school roles', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    mocks.loadProfile.mockReset().mockResolvedValue({
      id: 'admin',
      displayName: 'School Admin',
      email: 'admin@example.invalid',
      isSchoolAdmin: true,
      isStudent: false,
    });
    mocks.loadWorkspaces.mockReset().mockResolvedValue([]);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it('opens an admin-only account without requiring a teacher workspace', async () => {
    await act(async () => {
      root.render(<StoreProvider><StoreStatus /></StoreProvider>);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.textContent).toBe('admin:true:false');
  });

  it('opens principal access even though sign-up created a teacher workspace', async () => {
    mocks.loadWorkspaces.mockResolvedValue([{ id: 'workspace-1', name: 'Principal workspace' }]);
    mocks.loadProfile.mockResolvedValue({
      id: 'principal',
      displayName: 'Principal',
      email: 'principal@example.invalid',
      isSchoolAdmin: false,
      isPrincipal: true,
      isStudent: false,
    });
    await act(async () => {
      root.render(<StoreProvider><StoreStatus /></StoreProvider>);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.textContent).toBe('principal:false:true');
  });
});
