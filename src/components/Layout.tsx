import { Component, Suspense, useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { Button, Label, Radio, RadioGroup } from 'react-aria-components';
import { Link, Outlet, useLocation, useNavigate } from 'react-router';
import { useStore } from '../data/store';
import { fullName } from '../data/selectors';
import type { Role } from '../data/types';

export function Layout() {
  const {
    state,
    dispatch,
    storageError,
    databaseStatus,
    databaseError,
    databaseWorkspaces,
    databaseWorkspaceId,
    chooseDatabaseWorkspace,
    resolveDatabaseConflict,
  } = useStore();
  const navigate = useNavigate();
  const location = useLocation();
  const role: Role = location.pathname.startsWith('/student')
    ? 'student'
    : location.pathname.startsWith('/principal')
      ? 'principal'
      : 'teacher';
  const mainRef = useRef<HTMLElement>(null);

  const switchRole = (value: string) => {
    const next = value as Role;
    dispatch({ type: 'setRole', role: next });
    navigate(next === 'principal' ? '/principal' : next === 'teacher' ? '/teacher' : '/student');
  };

  const reset = () => {
    if (window.confirm('Reset the demo? All changes you made will be lost.')) {
      dispatch({ type: 'reset' });
      navigate('/teacher');
    }
  };

  return (
    <>
      <a
        className="skip-link"
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          mainRef.current?.focus();
        }}
      >
        Skip to content
      </a>
      <div className="demo-banner" role="note">
        <span>
          <strong>Demo with fake data.</strong> Don't enter real student information.{' '}
          {databaseStatus === 'off'
            ? 'Sign in on the production connection page to save this demo to the development database.'
            : databaseStatus === 'saved'
              ? 'Changes are saved to the development database.'
              : databaseStatus === 'saving'
                ? 'Saving changes to the development database…'
                : databaseStatus === 'loading'
                  ? 'Loading the latest development database copy…'
                  : databaseStatus === 'choose'
                    ? 'Choose the development workspace that should receive these demo changes.'
                      : databaseStatus === 'conflict'
                        ? 'The browser and database copies are different. Choose which copy to keep before saving.'
                        : 'Database saving is unavailable; the browser copy is still kept.'}
        </span>
        {storageError && (
          <span className="warning">
            <strong>Changes are not saved.</strong> Browser storage is blocked or full; reload will lose changes.
          </span>
        )}
        {databaseError && <span className="error-text">{databaseError}</span>}
        {databaseStatus === 'choose' && (
          <label className="field-inline">
            <span>Development workspace</span>
            <select
              value={databaseWorkspaceId}
              onChange={(event) => chooseDatabaseWorkspace(event.target.value)}
            >
              <option value="">Choose a workspace</option>
              {databaseWorkspaces.map((workspace) => (
                <option key={workspace.id} value={workspace.id}>{workspace.name}</option>
              ))}
            </select>
          </label>
        )}
        {databaseStatus === 'conflict' && (
          <span className="button-row">
            <Button className="react-aria-Button small" onPress={() => resolveDatabaseConflict('database')}>
              Use database copy
            </Button>
            <Button className="react-aria-Button small" onPress={() => resolveDatabaseConflict('browser')}>
              Keep browser copy
            </Button>
          </span>
        )}
        <div className="demo-actions">
          <Button className="react-aria-Button small" onPress={reset}>
            Reset demo
          </Button>
          <Link className="small-text" to="/production">
            Test production database
          </Link>
        </div>
      </div>
      <header className="app-header">
        <p className="brand">
          Gradebook <span className="brand-tag">prototype</span>
        </p>
        <div className="view-controls">
          <RadioGroup value={role} onChange={switchRole} orientation="horizontal" className="role-switch">
            <Label>View as</Label>
            <div className="segmented">
              <Radio value="teacher">Teacher</Radio>
              <Radio value="principal">Principal</Radio>
              <Radio value="student">Student</Radio>
            </div>
          </RadioGroup>
          {role === 'teacher' && (
            <label className="student-picker">
              <span>Teacher</span>
              <select
                value={state.activeTeacherId}
                onChange={(e) => dispatch({ type: 'setActiveTeacher', teacherId: e.target.value })}
              >
                {state.teachers.map((teacher) => (
                  <option key={teacher.id} value={teacher.id}>
                    {teacher.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {role === 'student' && (
            <label className="student-picker">
              <span>Student</span>
              <select
                value={state.viewAsStudentId}
                onChange={(e) => dispatch({ type: 'viewAsStudent', studentId: e.target.value })}
              >
                {state.students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {fullName(s)}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      </header>
      <main id="main" ref={mainRef} tabIndex={-1}>
        <RouteErrorBoundary key={location.pathname}>
          <Suspense fallback={<p role="status">Loading page…</p>}>
            <RouteOutlet mainRef={mainRef} />
          </Suspense>
        </RouteErrorBoundary>
      </main>
    </>
  );
}

function RouteOutlet({ mainRef }: { mainRef: RefObject<HTMLElement | null> }) {
  const location = useLocation();
  useEffect(() => {
    mainRef.current?.querySelector<HTMLElement>('h1')?.focus();
  }, [location.pathname, mainRef]);
  return <Outlet />;
}

export class RouteErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <section role="alert">
        <h1 tabIndex={-1}>This page could not be loaded</h1>
        <p>Check your connection, then reload the app.</p>
        <button className="react-aria-Button primary" onClick={() => window.location.reload()}>
          Reload page
        </button>
      </section>
    );
  }
}
